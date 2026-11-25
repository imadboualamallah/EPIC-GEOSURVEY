/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code — resource loading, conflicts and serial levelling.
 * Workflow (histogram, over-allocation, levelling by delaying lower-priority work within the
 * network logic) adapted from Open Planner Studio (LGPL-3.0); no OPS source code is used.
 */

import type { ConstructionTask, ScheduleResource } from '../../types/index.ts';
import { computeCpmSchedule, ScheduleInput, ScheduleResult } from './cpm.ts';
import { WorkCalendarEngine, SEVEN_DAY_CALENDAR } from './calendar.ts';

export interface ResourceLoading {
  resourceId: string;
  /** date → total units required that day */
  daily: Map<string, number>;
  peak: number;
  total: number;
  /** dates where demand > capacity */
  conflicts: string[];
}

function engineFor(input: ScheduleInput, calendarId: string): WorkCalendarEngine {
  const c = (input.calendars || []).find((x) => x.id === calendarId);
  try {
    return new WorkCalendarEngine(c || SEVEN_DAY_CALENDAR);
  } catch {
    return new WorkCalendarEngine(SEVEN_DAY_CALENDAR);
  }
}

/** Daily demand per resource from the scheduled (forecast) dates of leaf tasks. */
export function computeResourceLoading(input: ScheduleInput, schedule: ScheduleResult, resources: ScheduleResource[]): ResourceLoading[] {
  const byRes = new Map<string, Map<string, number>>(resources.map((r) => [r.id, new Map()]));
  for (const t of input.tasks) {
    const s = schedule.tasks.get(t.id);
    if (!s || s.isSummary || s.isMilestone || !t.resourceAssignments?.length || t.actualFinish) continue;
    const eng = engineFor(input, s.calendarId);
    // Only remaining work is loaded when a status date exists.
    const from = input.statusDate && s.es < input.statusDate ? input.statusDate : s.es;
    for (const day of eng.workdaysIn(from, s.ef)) {
      for (const a of t.resourceAssignments) {
        const m = byRes.get(a.resourceId);
        if (!m || !(a.unitsPerDay > 0)) continue;
        m.set(day, (m.get(day) || 0) + a.unitsPerDay);
      }
    }
  }
  return resources.map((r) => {
    const daily = byRes.get(r.id)!;
    const vals = [...daily.values()];
    const conflicts = r.capacityPerDay != null ? [...daily.entries()].filter(([, v]) => v > (r.capacityPerDay as number) + 1e-9).map(([d]) => d).sort() : [];
    return { resourceId: r.id, daily, peak: vals.length ? Math.max(...vals) : 0, total: vals.reduce((s, v) => s + v, 0), conflicts };
  });
}

export interface LevellingResult {
  ok: boolean;
  /** Proposed start per delayed task (to be accepted by the user as `levelledStart`). */
  proposals: Array<{ taskId: string; from: string; to: string }>;
  levelledFinish: string | null;
  originalFinish: string | null;
  unresolved: string[];
}

/**
 * Serial levelling: tasks are placed in order of early start, then total float, then id.
 * A not-started task with resource assignments is delayed (working day by working day) until
 * every assigned resource has capacity for its whole duration. Successors are re-scheduled
 * by re-running the CPM with the accepted delays. Resources without capacity are not levelled.
 */
export function levelResources(input: ScheduleInput, resources: ScheduleResource[], maxIterations = 400): LevellingResult {
  const base = computeCpmSchedule(input);
  if (!base.ok) return { ok: false, proposals: [], levelledFinish: null, originalFinish: null, unresolved: [] };
  const cap = new Map(resources.filter((r) => r.capacityPerDay != null).map((r) => [r.id, r.capacityPerDay as number]));
  const tasks = input.tasks.map((t) => ({ ...t }));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const placed = new Map<string, Map<string, number>>(); // resource → day → units
  const proposals: LevellingResult['proposals'] = [];
  const unresolved: string[] = [];

  let schedule = base;
  const done = new Set<string>();
  for (let iter = 0; iter < maxIterations; iter++) {
    const candidates = schedule.order
      .map((id) => schedule.tasks.get(id)!)
      .filter((s) => !s.isSummary && !done.has(s.id))
      .sort((a, b) => a.es.localeCompare(b.es) || (a.totalFloat ?? 0) - (b.totalFloat ?? 0) || a.id.localeCompare(b.id));
    const s = candidates[0];
    if (!s) break;
    done.add(s.id);
    const t = byId.get(s.id)!;
    const eng = engineFor(input, s.calendarId);
    const assigns = (t.resourceAssignments || []).filter((a) => cap.has(a.resourceId) && a.unitsPerDay > 0);
    const commit = (start: string, finish: string) => {
      for (const day of eng.workdaysIn(start, finish))
        for (const a of assigns) {
          const m = placed.get(a.resourceId) || new Map<string, number>();
          m.set(day, (m.get(day) || 0) + a.unitsPerDay);
          placed.set(a.resourceId, m);
        }
    };
    if (!assigns.length || s.isMilestone) continue;
    if (t.actualStart) {
      commit(input.statusDate && s.es < input.statusDate ? input.statusDate : s.es, s.ef);
      continue;
    }
    const fits = (start: string) => {
      const fin = eng.finishFrom(start, s.duration);
      return eng.workdaysIn(start, fin).every((day) => assigns.every((a) => (placed.get(a.resourceId)?.get(day) || 0) + a.unitsPerDay <= (cap.get(a.resourceId) as number) + 1e-9));
    };
    if (assigns.some((a) => a.unitsPerDay > (cap.get(a.resourceId) as number))) {
      unresolved.push(s.id);
      continue;
    }
    let start = s.es;
    let guard = 0;
    while (!fits(start) && guard++ < 2000) start = eng.addWorkdays(start, 1);
    if (guard >= 2000) {
      unresolved.push(s.id);
      continue;
    }
    if (start !== s.es) {
      proposals.push({ taskId: s.id, from: s.es, to: start });
      t.levelledStart = start;
      schedule = computeCpmSchedule({ ...input, tasks });
      if (!schedule.ok) break;
    }
    const placedS = schedule.tasks.get(s.id)!;
    commit(placedS.es, placedS.ef);
  }
  return { ok: true, proposals, levelledFinish: schedule.projectFinish, originalFinish: base.projectFinish, unresolved };
}

/** Helper for UI: tasks with an assignment to a given resource. */
export function tasksUsingResource(tasks: ConstructionTask[], resourceId: string): ConstructionTask[] {
  return tasks.filter((t) => t.resourceAssignments?.some((a) => a.resourceId === resourceId));
}
