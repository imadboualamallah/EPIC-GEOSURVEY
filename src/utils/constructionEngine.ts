/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Compatibility layer. The single scheduling source of truth is `utils/scheduling` (CPM with
 * WBS, FS/SS/FF/SF, calendars, status date). These helpers keep the earlier API used by the
 * digital twin and older tests, computed on a 7-day calendar unless calendars are given.
 */

import type { ConstructionTask, DailySiteReport, QuantityTakeoffItem, WorkCalendar } from '../types/index.ts';
import { computeCpmSchedule, ScheduleResult as CpmResult } from './scheduling/cpm.ts';
import { addCalendarDays, calendarDaysBetween, WorkCalendarEngine, SEVEN_DAY_CALENDAR } from './scheduling/calendar.ts';
import { executedQuantities, plannedPercentAt } from './scheduling/progress.ts';

export const addDays = (iso: string, d: number) => addCalendarDays(iso, d);
export const diffDays = (a: string, b: string) => calendarDaysBetween(a, b);

export interface ScheduledTask {
  id: string;
  es: number;
  ef: number;
  ls: number;
  lf: number;
  totalFloat: number;
  critical: boolean;
  plannedStart: string;
  plannedFinish: string;
}

export interface ScheduleResult {
  ok: boolean;
  error?: string;
  tasks: Map<string, ScheduledTask>;
  projectDurationDays: number;
  projectFinish: string | null;
  criticalPath: string[];
  cpm?: CpmResult;
}

export function computeSchedule(tasks: ConstructionTask[], projectStart: string, calendars?: WorkCalendar[], defaultCalendarId?: string): ScheduleResult {
  const cpm = computeCpmSchedule({ tasks, projectStart, calendars, defaultCalendarId });
  if (!cpm.ok) {
    const cycle = cpm.errors.some((e) => e.code === 'CYCLE' || e.code === 'WBS_CYCLE');
    return { ok: false, error: cycle ? 'DEPENDENCY_CYCLE' : cpm.errors[0]?.code, tasks: new Map(), projectDurationDays: 0, projectFinish: null, criticalPath: [], cpm };
  }
  const out = new Map<string, ScheduledTask>();
  for (const [id, s] of cpm.tasks) {
    out.set(id, {
      id,
      es: calendarDaysBetween(cpm.projectStart, s.es),
      ef: calendarDaysBetween(cpm.projectStart, s.ef) + (s.isMilestone ? 0 : 1),
      ls: calendarDaysBetween(cpm.projectStart, s.ls),
      lf: calendarDaysBetween(cpm.projectStart, s.lf) + (s.isMilestone ? 0 : 1),
      totalFloat: s.totalFloat ?? 0,
      critical: s.critical,
      plannedStart: s.es,
      plannedFinish: s.ef,
    });
  }
  return { ok: true, tasks: out, projectDurationDays: cpm.durationDays, projectFinish: cpm.projectFinish, criticalPath: cpm.criticalPath, cpm };
}

export const executedQuantitiesFromReports = (reports: DailySiteReport[]) => executedQuantities(reports);

export interface TaskProgress {
  taskId: string;
  actualPct: number | null;
  basis: 'boq_measurements' | 'completion' | 'not_started' | 'not_measured';
  plannedPct: number;
  delayDays: number | null;
}

/** Progress at a date; actual % only from validated records (see scheduling/progress.ts). */
export function computeTaskProgress(params: {
  tasks: ConstructionTask[];
  schedule: ScheduleResult;
  boqItems: QuantityTakeoffItem[];
  executed: Map<string, number>;
  asOf: string;
}): { tasks: TaskProgress[]; plannedPct: number; actualPct: number | null; measuredWeightShare: number } {
  const eng = new WorkCalendarEngine(SEVEN_DAY_CALENDAR);
  const boq = new Map(params.boqItems.map((b) => [b.id, b]));
  const res: TaskProgress[] = [];
  let wTot = 0;
  let wPlanned = 0;
  let wMeasured = 0;
  let wActual = 0;
  for (const t of params.tasks) {
    const sch = params.schedule.tasks.get(t.id);
    if (params.schedule.cpm?.tasks.get(t.id)?.isSummary) continue;
    const weight = t.weight && t.weight > 0 ? t.weight : Math.max(1, t.durationDays);
    const plannedPct = sch ? plannedPercentAt(eng, t.baselineStart || sch.plannedStart, t.baselineFinish || sch.plannedFinish, params.asOf) : 0;
    let actualPct: number | null = null;
    let basis: TaskProgress['basis'] = 'not_measured';
    const linked = (t.boqItemIds || []).map((id) => boq.get(id)).filter((b): b is QuantityTakeoffItem => !!b && b.quantity > 0);
    if (t.actualFinish) {
      actualPct = 100;
      basis = 'completion';
    } else if (linked.length) {
      const valueOf = (b: QuantityTakeoffItem) => (b.unitPriceDZD > 0 ? b.unitPriceDZD : 1);
      const planned = linked.reduce((s, b) => s + b.quantity * valueOf(b), 0);
      const done = linked.reduce((s, b) => s + Math.min(b.quantity, params.executed.get(b.id) || 0) * valueOf(b), 0);
      actualPct = planned > 0 ? (done / planned) * 100 : null;
      basis = 'boq_measurements';
    } else if (!t.actualStart && t.status === 'not_started') {
      actualPct = 0;
      basis = 'not_started';
    }
    let delayDays: number | null = null;
    if (sch) {
      const refFinish = t.baselineFinish || sch.plannedFinish;
      if (t.actualFinish) delayDays = diffDays(refFinish, t.actualFinish);
      else if (params.asOf > refFinish) delayDays = diffDays(refFinish, params.asOf);
      else delayDays = 0;
    }
    res.push({ taskId: t.id, actualPct, basis, plannedPct, delayDays });
    wTot += weight;
    wPlanned += weight * plannedPct;
    if (actualPct !== null) {
      wMeasured += weight;
      wActual += weight * actualPct;
    }
  }
  return {
    tasks: res,
    plannedPct: wTot ? wPlanned / wTot : 0,
    actualPct: wMeasured === wTot && wTot > 0 ? wActual / wTot : null,
    measuredWeightShare: wTot ? wMeasured / wTot : 0,
  };
}
