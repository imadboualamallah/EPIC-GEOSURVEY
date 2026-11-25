/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code — baseline, progress, variance and schedule health.
 *
 * Actual progress comes ONLY from validated records:
 *   - executed BOQ quantities of validated daily site reports (value-weighted), or
 *   - an actual finish date (100 %), or "not started" (0 %).
 * An in-progress task without measurements has NO actual percentage (never estimated).
 * The health checks are a deterministic subset inspired by the DCMA 14-point assessment
 * (also used by Open Planner Studio's schedule-health report).
 */

import type { ConstructionTask, DailySiteReport, QuantityTakeoffItem } from '../../types/index.ts';
import { ScheduleInput, ScheduleResult, taskDependencies } from './cpm.ts';
import { WorkCalendarEngine, SEVEN_DAY_CALENDAR, addCalendarDays } from './calendar.ts';

export function executedQuantities(reports: DailySiteReport[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of reports) {
    if (!r.validated) continue;
    for (const x of r.measurements) if (Number.isFinite(x.quantity)) m.set(x.boqItemId, (m.get(x.boqItemId) || 0) + x.quantity);
  }
  return m;
}

export interface TaskProgressRow {
  taskId: string;
  plannedPct: number;
  actualPct: number | null;
  basis: 'boq_measurements' | 'actual_finish' | 'not_started' | 'not_measured';
  /** Measured quantities behind the percentage (traceability). */
  measured: Array<{ boqItemId: string; executed: number; planned: number; unit: string }>;
  startVariance: number | null; // working days, + = late vs baseline
  finishVariance: number | null;
  durationVariance: number | null;
  delayDays: number | null; // forecast/actual finish vs baseline finish (or vs planned finish without baseline)
}

export interface ProgressSummary {
  statusDate: string;
  rows: TaskProgressRow[];
  plannedPct: number;
  actualPct: number | null;
  measuredShare: number;
  scheduleVariancePct: number | null; // actual − planned (percentage points)
  baselineFinish: string | null;
  forecastFinish: string | null;
  finishVarianceDays: number | null;
}

const engineFor = (input: ScheduleInput, id: string) => {
  const c = (input.calendars || []).find((x) => x.id === id);
  try {
    return new WorkCalendarEngine(c || SEVEN_DAY_CALENDAR);
  } catch {
    return new WorkCalendarEngine(SEVEN_DAY_CALENDAR);
  }
};

/**
 * Planned % at the status (data) date for a window [start, finish] on a calendar, linear on
 * working days. The status date is the first day of REMAINING work: days before it count as done.
 */
export function plannedPercentAt(eng: WorkCalendarEngine, start: string, finish: string, date: string): number {
  if (date <= start) return 0;
  if (date > finish) return 100;
  const total = eng.countWorkdaysInclusive(start, finish);
  if (total <= 0) return 100;
  const elapsed = eng.countWorkdaysInclusive(start, addCalendarDays(date, -1));
  return Math.min(100, (elapsed / total) * 100);
}

export function computeProgress(params: {
  input: ScheduleInput;
  schedule: ScheduleResult;
  boqItems: QuantityTakeoffItem[];
  reports: DailySiteReport[];
  statusDate: string;
}): ProgressSummary {
  const { input, schedule, statusDate } = params;
  const boq = new Map(params.boqItems.map((b) => [b.id, b]));
  const executed = executedQuantities(params.reports);
  const rows: TaskProgressRow[] = [];
  let wTot = 0;
  let wPlan = 0;
  let wMeas = 0;
  let wAct = 0;
  for (const t of input.tasks) {
    const s = schedule.tasks.get(t.id);
    if (!s || s.isSummary) continue;
    const eng = engineFor(input, s.calendarId);
    const pStart = t.baselineStart || s.es;
    const pFinish = t.baselineFinish || s.ef;
    const plannedPct = s.isMilestone ? (statusDate >= pStart ? 100 : 0) : plannedPercentAt(eng, pStart, pFinish, statusDate);
    const linked = (t.boqItemIds || []).map((id) => boq.get(id)).filter((b): b is QuantityTakeoffItem => !!b && b.quantity > 0);
    const measured = linked.map((b) => ({ boqItemId: b.id, executed: executed.get(b.id) || 0, planned: b.quantity, unit: b.unit }));
    let actualPct: number | null = null;
    let basis: TaskProgressRow['basis'] = 'not_measured';
    if (t.actualFinish) {
      actualPct = 100;
      basis = 'actual_finish';
    } else if (linked.length) {
      const val = (b: QuantityTakeoffItem) => (b.unitPriceDZD > 0 ? b.unitPriceDZD : 1);
      const plan = linked.reduce((sum, b) => sum + b.quantity * val(b), 0);
      const done = linked.reduce((sum, b) => sum + Math.min(b.quantity, executed.get(b.id) || 0) * val(b), 0);
      actualPct = plan > 0 ? Math.round((done / plan) * 100 * 10000) / 10000 : null;
      basis = 'boq_measurements';
    } else if (!t.actualStart) {
      actualPct = 0;
      basis = 'not_started';
    }
    const startVariance = t.baselineStart ? eng.workdaysBetween(t.baselineStart, s.es) : null;
    const finishVariance = t.baselineFinish ? eng.workdaysBetween(t.baselineFinish, s.ef) : null;
    const durationVariance = t.baselineDurationDays != null ? eng.countWorkdaysInclusive(s.es, s.ef) - t.baselineDurationDays : null;
    rows.push({ taskId: t.id, plannedPct, actualPct, basis, measured, startVariance, finishVariance, durationVariance, delayDays: finishVariance });
    const w = Math.max(1, s.duration);
    wTot += w;
    wPlan += w * plannedPct;
    if (actualPct !== null) {
      wMeas += w;
      wAct += w * actualPct;
    }
  }
  const baselineFinishes = input.tasks.map((t) => t.baselineFinish).filter((x): x is string => !!x);
  const baselineFinish = baselineFinishes.length ? baselineFinishes.reduce((a, b) => (a > b ? a : b)) : null;
  const def = engineFor(input, input.defaultCalendarId || '');
  const plannedPct = wTot ? wPlan / wTot : 0;
  const actualPct = wTot && wMeas === wTot ? wAct / wTot : null;
  return {
    statusDate,
    rows,
    plannedPct,
    actualPct,
    measuredShare: wTot ? wMeas / wTot : 0,
    scheduleVariancePct: actualPct === null ? null : actualPct - plannedPct,
    baselineFinish,
    forecastFinish: schedule.projectFinish,
    finishVarianceDays: baselineFinish && schedule.projectFinish ? def.workdaysBetween(baselineFinish, schedule.projectFinish) : null,
  };
}

/** Baseline snapshot of the current schedule (dates + duration) – applied by the caller. */
export function captureBaseline(tasks: ConstructionTask[], schedule: ScheduleResult): ConstructionTask[] {
  return tasks.map((t) => {
    const s = schedule.tasks.get(t.id);
    if (!s) return t;
    return { ...t, baselineStart: s.es, baselineFinish: s.ef, baselineDurationDays: s.isSummary ? s.duration : s.duration };
  });
}

// ---------------- Schedule health ----------------
export interface HealthCheck {
  id: string;
  label: { ar: string; fr: string; en: string };
  count: number;
  total: number;
  pct: number;
  threshold: string;
  status: 'pass' | 'fail' | 'not_applicable';
  taskIds: string[];
}

export function computeScheduleHealth(input: ScheduleInput, schedule: ScheduleResult): HealthCheck[] {
  const leaves = input.tasks.filter((t) => schedule.tasks.get(t.id) && !schedule.tasks.get(t.id)!.isSummary);
  const incomplete = leaves.filter((t) => !t.actualFinish);
  const n = incomplete.length;
  const hasSucc = new Set<string>();
  const allDeps = leaves.flatMap((t) => taskDependencies(t).map((d) => ({ d, t })));
  for (const { d } of allDeps) hasSucc.add(d.predecessorId);
  const L = (ar: string, fr: string, en: string) => ({ ar, fr, en });
  const mk = (id: string, label: HealthCheck['label'], ids: string[], total: number, maxPct: number, threshold: string): HealthCheck => {
    const pct = total ? (ids.length / total) * 100 : 0;
    return { id, label, count: ids.length, total, pct, threshold, status: total === 0 ? 'not_applicable' : pct <= maxPct ? 'pass' : 'fail', taskIds: ids };
  };
  const first = schedule.order.find((id) => !schedule.tasks.get(id)?.isSummary);
  const missingLogic = incomplete
    .filter((t) => (taskDependencies(t).length === 0 && t.id !== first) || (!hasSucc.has(t.id) && schedule.tasks.get(t.id)!.ef !== schedule.projectFinish))
    .map((t) => t.id);
  const leads = allDeps.filter(({ d }) => d.lagDays < 0).map(({ t }) => t.id);
  const lags = allDeps.filter(({ d }) => d.lagDays > 0).map(({ t }) => t.id);
  const nonFs = allDeps.filter(({ d }) => d.type !== 'FS').map(({ t }) => t.id);
  const constraints = incomplete.filter((t) => t.plannedStartConstraint).map((t) => t.id);
  const highFloat = incomplete.filter((t) => (schedule.tasks.get(t.id)!.totalFloat ?? 0) > 44).map((t) => t.id);
  const negFloat = incomplete.filter((t) => (schedule.tasks.get(t.id)!.totalFloat ?? 0) < 0).map((t) => t.id);
  const highDur = incomplete.filter((t) => !t.isMilestone && t.durationDays > 44).map((t) => t.id);
  const invalidDates = input.statusDate
    ? leaves.filter((t) => (t.actualStart && t.actualStart > input.statusDate!) || (t.actualFinish && t.actualFinish > input.statusDate!) || (!t.actualStart && schedule.tasks.get(t.id)!.es < input.statusDate!)).map((t) => t.id)
    : [];
  const noResources = incomplete.filter((t) => !t.isMilestone && !(t.resourceAssignments || []).length).map((t) => t.id);
  const noBaseline = leaves.filter((t) => !t.baselineFinish).map((t) => t.id);
  const relTotal = allDeps.length;
  return [
    mk('logic', L('نقص العلاقات', 'Logique manquante', 'Missing logic'), missingLogic, n, 5, '≤ 5 %'),
    mk('leads', L('علاقات بتقديم سالب', 'Avances (lag négatif)', 'Leads (negative lag)'), leads, relTotal, 0, '0 %'),
    mk('lags', L('علاقات بتأخير', 'Décalages', 'Lags'), lags, relTotal, 5, '≤ 5 %'),
    mk('rel_types', L('علاقات غير FS', 'Relations non FS', 'Non-FS relationships'), nonFs, relTotal, 10, '≤ 10 %'),
    mk('constraints', L('قيود التواريخ', 'Contraintes de date', 'Date constraints'), constraints, n, 5, '≤ 5 %'),
    mk('high_float', L('هامش مرتفع (> 44 يوم)', 'Marge élevée (> 44 j)', 'High float (> 44 d)'), highFloat, n, 5, '≤ 5 %'),
    mk('neg_float', L('هامش سالب', 'Marge négative', 'Negative float'), negFloat, n, 0, '0 %'),
    mk('high_duration', L('مدة طويلة (> 44 يوم)', 'Durée élevée (> 44 j)', 'High duration (> 44 d)'), highDur, n, 5, '≤ 5 %'),
    mk('invalid_dates', L('تواريخ غير صالحة بالنسبة لتاريخ الحالة', 'Dates invalides / date d’état', 'Invalid dates vs status date'), invalidDates, input.statusDate ? leaves.length : 0, 0, '0 %'),
    mk('resources', L('أنشطة بدون موارد', 'Activités sans ressources', 'Activities without resources'), noResources, n, 0, '0 %'),
    mk('baseline', L('أنشطة بدون مرجع', 'Activités sans référence', 'Activities without baseline'), noBaseline, leaves.length, 0, '0 %'),
  ];
}
