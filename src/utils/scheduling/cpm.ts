/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code — deterministic Critical Path Method on working days.
 *
 * Workflow adapted from Open Planner Studio (LGPL-3.0, https://github.com/OpenAEC-Foundation/open-planner-studio):
 * relationship types FS/SS/FF/SF with lags in working or elapsed time, soft "start no earlier than"
 * constraints, a status (data) date that pushes remaining work, actual dates pinning progressed
 * tasks, WBS summaries rolled up from their children. The OPS solver itself (minute-based,
 * convention profiles) is NOT used; this is an independent day-granular implementation.
 *
 * Conventions:
 *  - A task of D working days starting S finishes on the D-th working day (inclusive).
 *  - A milestone (D = 0) sits at the start of its day: an FS successor may start the same day.
 *  - Lag: WORKTIME = working days of the predecessor calendar; ELAPSEDTIME = calendar days.
 *  - Dependencies to/from summary tasks are ignored (warning) — link the leaf tasks.
 */

import type { ConstructionTask, TaskDependency, WorkCalendar } from '../../types/index.ts';
import { WorkCalendarEngine, SEVEN_DAY_CALENDAR, addCalendarDays } from './calendar.ts';

export interface ScheduledTask {
  id: string;
  wbs: string;
  level: number;
  isSummary: boolean;
  isMilestone: boolean;
  duration: number;
  es: string;
  ef: string;
  ls: string;
  lf: string;
  /** Working days; null for completed tasks. */
  totalFloat: number | null;
  freeFloat: number | null;
  critical: boolean;
  /** Remaining working days at the status date (null if not applicable). */
  remaining: number | null;
  drivingPredecessorId?: string;
  calendarId: string;
}

export interface ScheduleIssue {
  code:
    | 'CYCLE'
    | 'WBS_CYCLE'
    | 'UNKNOWN_PREDECESSOR'
    | 'SUMMARY_LINK_IGNORED'
    | 'UNKNOWN_CALENDAR'
    | 'ACTUAL_FINISH_BEFORE_START'
    | 'ACTUAL_AFTER_STATUS_DATE'
    | 'NO_PROJECT_START';
  taskIds: string[];
}

export interface ScheduleResult {
  ok: boolean;
  errors: ScheduleIssue[];
  warnings: ScheduleIssue[];
  tasks: Map<string, ScheduledTask>;
  /** All task ids in WBS display order. */
  order: string[];
  childrenOf: Map<string | null, string[]>;
  projectStart: string;
  projectFinish: string | null;
  durationDays: number;
  criticalPath: string[];
}

export interface ScheduleInput {
  tasks: ConstructionTask[];
  projectStart: string;
  statusDate?: string;
  calendars?: WorkCalendar[];
  defaultCalendarId?: string;
}

export function taskDependencies(t: ConstructionTask): TaskDependency[] {
  if (Array.isArray(t.dependencies)) return t.dependencies;
  return (t.predecessorIds || []).map((p) => ({ predecessorId: p, type: 'FS' as const, lagDays: 0 }));
}

/** WBS tree: children by parent (null = root), sorted by sortIndex then code. */
export function buildWbs(tasks: ConstructionTask[]): { childrenOf: Map<string | null, string[]>; order: string[]; wbs: Map<string, string>; level: Map<string, number>; cycle: string[] } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const childrenOf = new Map<string | null, string[]>();
  for (const t of tasks) {
    const p = t.parentId && byId.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    childrenOf.set(p, [...(childrenOf.get(p) || []), t.id]);
  }
  const cmp = (a: string, b: string) => {
    const ta = byId.get(a)!;
    const tb = byId.get(b)!;
    return (ta.sortIndex ?? 1e9) - (tb.sortIndex ?? 1e9) || ta.code.localeCompare(tb.code, undefined, { numeric: true });
  };
  for (const [k, v] of childrenOf) childrenOf.set(k, [...v].sort(cmp));
  const order: string[] = [];
  const wbs = new Map<string, string>();
  const level = new Map<string, number>();
  const visit = (parent: string | null, prefix: string, depth: number) => {
    (childrenOf.get(parent) || []).forEach((id, i) => {
      if (wbs.has(id)) return;
      const code = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      wbs.set(id, code);
      level.set(id, depth);
      order.push(id);
      visit(id, code, depth + 1);
    });
  };
  visit(null, '', 0);
  const cycle = tasks.filter((t) => !wbs.has(t.id)).map((t) => t.id);
  return { childrenOf, order, wbs, level, cycle };
}

export function computeCpmSchedule(input: ScheduleInput): ScheduleResult {
  const errors: ScheduleIssue[] = [];
  const warnings: ScheduleIssue[] = [];
  const tasks = input.tasks;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const { childrenOf, order, wbs, level, cycle } = buildWbs(tasks);
  const empty: ScheduleResult = { ok: false, errors, warnings, tasks: new Map(), order, childrenOf, projectStart: input.projectStart, projectFinish: null, durationDays: 0, criticalPath: [] };
  if (!input.projectStart) {
    errors.push({ code: 'NO_PROJECT_START', taskIds: [] });
    return empty;
  }
  if (cycle.length) {
    errors.push({ code: 'WBS_CYCLE', taskIds: cycle });
    return empty;
  }

  // Calendars
  const cals = new Map<string, WorkCalendarEngine>();
  for (const c of input.calendars || []) {
    try {
      cals.set(c.id, new WorkCalendarEngine(c));
    } catch {
      /* invalid calendar (no working day) → treated as unknown */
    }
  }
  const defaultEng = (input.defaultCalendarId && cals.get(input.defaultCalendarId)) || new WorkCalendarEngine(SEVEN_DAY_CALENDAR);
  const calOf = (t: ConstructionTask): WorkCalendarEngine => {
    if (!t.calendarId) return defaultEng;
    const c = cals.get(t.calendarId);
    if (!c) {
      warnings.push({ code: 'UNKNOWN_CALENDAR', taskIds: [t.id] });
      return defaultEng;
    }
    return c;
  };

  const isSummary = (id: string) => (childrenOf.get(id) || []).length > 0 || !!byId.get(id)?.wbsGroup;
  const leaves = tasks.filter((t) => !isSummary(t.id));
  const leafIds = new Set(leaves.map((t) => t.id));
  const dur = (t: ConstructionTask) => (t.isMilestone ? 0 : Math.max(0, Math.round(t.durationDays || 0)));
  const isMs = (t: ConstructionTask) => dur(t) === 0;

  // Dependencies among leaves
  type Edge = { from: string; to: string; dep: TaskDependency };
  const edges: Edge[] = [];
  for (const t of tasks) {
    for (const d of taskDependencies(t)) {
      if (!byId.has(d.predecessorId)) {
        warnings.push({ code: 'UNKNOWN_PREDECESSOR', taskIds: [t.id] });
        continue;
      }
      if (!leafIds.has(t.id) || !leafIds.has(d.predecessorId)) {
        warnings.push({ code: 'SUMMARY_LINK_IGNORED', taskIds: [d.predecessorId, t.id] });
        continue;
      }
      if (d.predecessorId === t.id) continue;
      edges.push({ from: d.predecessorId, to: t.id, dep: d });
    }
  }
  const preds = new Map<string, Edge[]>();
  const succs = new Map<string, Edge[]>();
  for (const e of edges) {
    preds.set(e.to, [...(preds.get(e.to) || []), e]);
    succs.set(e.from, [...(succs.get(e.from) || []), e]);
  }

  // Topological order (Kahn)
  const indeg = new Map(leaves.map((t) => [t.id, (preds.get(t.id) || []).length]));
  const queue = leaves.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  const topo: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    topo.push(id);
    for (const e of succs.get(id) || []) {
      indeg.set(e.to, indeg.get(e.to)! - 1);
      if (indeg.get(e.to) === 0) queue.push(e.to);
    }
  }
  if (topo.length !== leaves.length) {
    errors.push({ code: 'CYCLE', taskIds: leaves.filter((t) => !topo.includes(t.id)).map((t) => t.id) });
    return empty;
  }

  for (const t of tasks) {
    if (t.actualStart && t.actualFinish && t.actualFinish < t.actualStart) errors.push({ code: 'ACTUAL_FINISH_BEFORE_START', taskIds: [t.id] });
    if (input.statusDate && ((t.actualStart && t.actualStart > input.statusDate) || (t.actualFinish && t.actualFinish > input.statusDate))) {
      warnings.push({ code: 'ACTUAL_AFTER_STATUS_DATE', taskIds: [t.id] });
    }
  }
  if (errors.length) return empty;

  const shift = (eng: WorkCalendarEngine, date: string, dep: TaskDependency, extra = 0) =>
    dep.lagUnit === 'ELAPSEDTIME' ? addCalendarDays(date, dep.lagDays + extra) : eng.addWorkdays(date, dep.lagDays + extra);
  const unshift = (eng: WorkCalendarEngine, date: string, dep: TaskDependency, extra = 0) =>
    dep.lagUnit === 'ELAPSEDTIME' ? addCalendarDays(date, -(dep.lagDays + extra)) : eng.addWorkdays(date, -(dep.lagDays + extra));

  // ---------- forward pass ----------
  const es = new Map<string, string>();
  const ef = new Map<string, string>();
  const remaining = new Map<string, number | null>();
  const driving = new Map<string, string>();
  const statusNext = input.statusDate ? input.statusDate : null;

  for (const id of topo) {
    const t = byId.get(id)!;
    const C = calOf(t);
    const D = dur(t);
    if (t.actualStart) {
      const s = t.actualStart;
      es.set(id, s);
      if (t.actualFinish) {
        ef.set(id, t.actualFinish);
        remaining.set(id, 0);
      } else if (statusNext) {
        const elapsed = C.countWorkdaysInclusive(s, addCalendarDays(statusNext, -1));
        const rem = t.remainingDurationDays != null ? Math.max(0, t.remainingDurationDays) : Math.max(D === 0 ? 0 : 1, D - elapsed);
        remaining.set(id, rem);
        ef.set(id, rem === 0 ? C.nextWorkday(statusNext) : C.finishFrom(C.nextWorkday(statusNext), rem));
      } else {
        remaining.set(id, null);
        ef.set(id, C.finishFrom(s, D));
      }
      continue;
    }
    let start = C.nextWorkday(input.projectStart);
    let reqFinish: string | null = null;
    const bump = (cand: string, by: string) => {
      const c = C.nextWorkday(cand);
      if (c > start) {
        start = c;
        driving.set(id, by);
      }
    };
    if (t.plannedStartConstraint) bump(t.plannedStartConstraint, 'constraint');
    if (t.levelledStart) bump(t.levelledStart, 'levelling');
    if (statusNext) bump(statusNext, 'status_date');
    for (const e of preds.get(id) || []) {
      const p = byId.get(e.from)!;
      const PC = calOf(p);
      const pes = es.get(e.from)!;
      const pef = ef.get(e.from)!;
      switch (e.dep.type) {
        case 'FS':
          bump(shift(PC, isMs(p) ? pef : PC.addWorkdays(pef, 1), e.dep), e.from);
          break;
        case 'SS':
          bump(shift(PC, pes, e.dep), e.from);
          break;
        case 'FF':
        case 'SF': {
          const rf = e.dep.type === 'FF' ? shift(PC, pef, e.dep) : shift(PC, pes, e.dep, -1);
          const snapped = C.nextWorkday(rf);
          if (!reqFinish || snapped > reqFinish) reqFinish = snapped;
          const candStart = C.startFrom(snapped, D);
          if (candStart > start) {
            start = candStart;
            driving.set(id, e.from);
          }
          break;
        }
      }
    }
    es.set(id, start);
    let fin = C.finishFrom(start, D);
    if (reqFinish && fin < reqFinish) fin = reqFinish;
    ef.set(id, fin);
    remaining.set(id, statusNext ? D : null);
  }

  const leafFinishes = leaves.map((t) => ef.get(t.id)!).filter(Boolean);
  const projectFinish = leafFinishes.length ? leafFinishes.reduce((a, b) => (a > b ? a : b)) : null;

  // ---------- backward pass ----------
  const ls = new Map<string, string>();
  const lf = new Map<string, string>();
  for (const id of [...topo].reverse()) {
    const t = byId.get(id)!;
    const C = calOf(t);
    const D = dur(t);
    let late = projectFinish!;
    for (const e of succs.get(id) || []) {
      const s = byId.get(e.to)!;
      const sls = ls.get(e.to)!;
      const slf = lf.get(e.to)!;
      let cand: string;
      switch (e.dep.type) {
        case 'FS': {
          const base = unshift(C, sls, e.dep);
          cand = isMs(t) ? base : C.addWorkdays(base, -1);
          break;
        }
        case 'SS':
          cand = C.finishFrom(C.prevWorkday(unshift(C, sls, e.dep)), D);
          break;
        case 'FF':
          cand = unshift(C, slf, e.dep);
          break;
        case 'SF':
          cand = C.finishFrom(C.prevWorkday(unshift(C, slf, e.dep, -1)), D);
          break;
      }
      void s;
      if (cand < late) late = cand;
    }
    const lateF = C.prevWorkday(late);
    if (t.actualFinish) {
      lf.set(id, ef.get(id)!);
      ls.set(id, es.get(id)!);
    } else {
      lf.set(id, lateF);
      ls.set(id, t.actualStart ? es.get(id)! : C.startFrom(lateF, D));
    }
  }

  // ---------- results ----------
  const out = new Map<string, ScheduledTask>();
  for (const t of leaves) {
    const C = calOf(t);
    const D = dur(t);
    const done = !!t.actualFinish;
    const started = !!t.actualStart;
    const tf = done ? null : started ? C.workdaysBetween(ef.get(t.id)!, lf.get(t.id)!) : C.workdaysBetween(es.get(t.id)!, ls.get(t.id)!);
    // free float: latest finish that does not delay any successor's EARLY dates
    let ffLimit = projectFinish!;
    for (const e of succs.get(t.id) || []) {
      const sES = es.get(e.to)!;
      const sEF = ef.get(e.to)!;
      let cand: string;
      switch (e.dep.type) {
        case 'FS': {
          const base = unshift(C, sES, e.dep);
          cand = isMs(t) ? base : C.addWorkdays(base, -1);
          break;
        }
        case 'SS':
          cand = C.finishFrom(C.prevWorkday(unshift(C, sES, e.dep)), D);
          break;
        case 'FF':
          cand = unshift(C, sEF, e.dep);
          break;
        case 'SF':
          cand = C.finishFrom(C.prevWorkday(unshift(C, sEF, e.dep, -1)), D);
          break;
      }
      if (cand < ffLimit) ffLimit = cand;
    }
    const ff = done ? null : Math.max(0, C.workdaysBetween(ef.get(t.id)!, C.prevWorkday(ffLimit)));
    out.set(t.id, {
      id: t.id,
      wbs: wbs.get(t.id)!,
      level: level.get(t.id)!,
      isSummary: false,
      isMilestone: D === 0,
      duration: D,
      es: es.get(t.id)!,
      ef: ef.get(t.id)!,
      ls: ls.get(t.id)!,
      lf: lf.get(t.id)!,
      totalFloat: tf,
      freeFloat: ff,
      critical: !done && tf !== null && tf <= 0,
      remaining: remaining.get(t.id) ?? null,
      drivingPredecessorId: driving.get(t.id),
      calendarId: C.cal.id,
    });
  }
  // summaries (post-order)
  const rollup = (id: string): ScheduledTask | null => {
    const kids = childrenOf.get(id) || [];
    if (!kids.length && !byId.get(id)?.wbsGroup) return out.get(id) || null;
    const rs = kids.map(rollup).filter((x): x is ScheduledTask => !!x);
    if (!rs.length) {
      // empty WBS group: placeholder at the project start, no duration, no float
      const start = defaultEng.nextWorkday(input.projectStart);
      const empty: ScheduledTask = { id, wbs: wbs.get(id)!, level: level.get(id)!, isSummary: true, isMilestone: false, es: start, ef: start, ls: start, lf: start, duration: 0, totalFloat: null, freeFloat: null, critical: false, remaining: null, calendarId: defaultEng.cal.id };
      out.set(id, empty);
      return empty;
    }
    const min = (k: keyof ScheduledTask) => rs.map((r) => r[k] as string).reduce((a, b) => (a < b ? a : b));
    const max = (k: keyof ScheduledTask) => rs.map((r) => r[k] as string).reduce((a, b) => (a > b ? a : b));
    const floats = rs.map((r) => r.totalFloat).filter((f): f is number => f !== null);
    const s: ScheduledTask = {
      id,
      wbs: wbs.get(id)!,
      level: level.get(id)!,
      isSummary: true,
      isMilestone: false,
      es: min('es'),
      ef: max('ef'),
      ls: min('ls'),
      lf: max('lf'),
      duration: 0,
      totalFloat: floats.length ? Math.min(...floats) : null,
      freeFloat: null,
      critical: rs.some((r) => r.critical),
      remaining: null,
      calendarId: defaultEng.cal.id,
    };
    s.duration = defaultEng.countWorkdaysInclusive(s.es, s.ef);
    out.set(id, s);
    return s;
  };
  for (const root of childrenOf.get(null) || []) rollup(root);

  const criticalPath = topo.filter((id) => out.get(id)!.critical).sort((a, b) => out.get(a)!.es.localeCompare(out.get(b)!.es));
  return {
    ok: true,
    errors,
    warnings,
    tasks: out,
    order,
    childrenOf,
    projectStart: defaultEng.nextWorkday(input.projectStart),
    projectFinish,
    durationDays: projectFinish ? defaultEng.countWorkdaysInclusive(defaultEng.nextWorkday(input.projectStart), projectFinish) : 0,
    criticalPath,
  };
}
