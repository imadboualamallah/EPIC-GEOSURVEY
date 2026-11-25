/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Construction scheduling engine tests. Expected dates are computed by hand.
 * Calendar for most tests: Mon–Fri, project start Tue 2026-12-01.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type { ConstructionTask, DailySiteReport, QuantityTakeoffItem, ScheduleResource, WorkCalendar } from '../../types/index.ts';
import {
  WorkCalendarEngine,
  computeCpmSchedule,
  buildWbs,
  computeProgress,
  captureBaseline,
  computeScheduleHealth,
  computeResourceLoading,
  levelResources,
  exportScheduleCsv,
  importScheduleCsv,
  exportMsProjectXml,
  importMsProjectXml,
  exportP6Xml,
  importP6Xml,
  exportIfc43,
  importIfc43,
  ifcGuid,
  buildScheduleReportHtml,
} from './index.ts';

const MF: WorkCalendar = { id: 'mf', name: 'Mon–Fri', workingWeekdays: [1, 2, 3, 4, 5], holidays: [{ date: '2026-12-25', name: 'Holiday' }] };
const T = (id: string, d: number, extra: Partial<ConstructionTask> = {}): ConstructionTask => ({
  id, projectId: 'p', code: id, name: `Task ${id}`, durationDays: d, predecessorIds: [], dependencies: [], status: 'not_started', boqItemIds: [], ...extra,
});
const base = (tasks: ConstructionTask[], extra: object = {}) => ({ tasks, projectStart: '2026-12-01', calendars: [MF], defaultCalendarId: 'mf', ...extra });

test('Calendar: working days skip weekends and holidays; finish is inclusive', () => {
  const c = new WorkCalendarEngine(MF);
  assert.equal(c.isWorkday('2026-12-05'), false); // Saturday
  assert.equal(c.isWorkday('2026-12-25'), false); // holiday
  assert.equal(c.finishFrom('2026-12-01', 5), '2026-12-07');
  assert.equal(c.addWorkdays('2026-12-24', 1), '2026-12-28');
  assert.equal(c.workdaysBetween('2026-12-01', '2026-12-08'), 5);
  assert.equal(c.startFrom('2026-12-14', 4), '2026-12-09');
  const st = new WorkCalendarEngine({ id: 's', name: 'Sun–Thu', workingWeekdays: [0, 1, 2, 3, 4], holidays: [] });
  assert.equal(st.finishFrom('2026-12-03', 2), '2026-12-06'); // Thu → Sun
});

test('CPM: FS/SS/FF/SF with lags, floats and critical path (hand-computed)', () => {
  const tasks = [
    T('A', 5),
    T('B', 3, { dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: 2 }] }),
    T('C', 2, { dependencies: [{ predecessorId: 'A', type: 'SS', lagDays: 1 }] }),
    T('D', 4, { dependencies: [{ predecessorId: 'B', type: 'FF', lagDays: 0 }] }),
    T('E', 2, { dependencies: [{ predecessorId: 'A', type: 'SF', lagDays: 0 }] }),
  ];
  const r = computeCpmSchedule(base(tasks));
  assert.ok(r.ok, JSON.stringify(r.errors));
  const g = (id: string) => r.tasks.get(id)!;
  assert.deepEqual([g('A').es, g('A').ef], ['2026-12-01', '2026-12-07']);
  assert.deepEqual([g('B').es, g('B').ef], ['2026-12-10', '2026-12-14']);
  assert.deepEqual([g('C').es, g('C').ef], ['2026-12-02', '2026-12-03']);
  assert.deepEqual([g('D').es, g('D').ef], ['2026-12-09', '2026-12-14']);
  assert.deepEqual([g('E').es, g('E').ef], ['2026-12-01', '2026-12-02']);
  assert.equal(r.projectFinish, '2026-12-14');
  assert.equal(g('A').totalFloat, 0);
  assert.equal(g('B').totalFloat, 0);
  assert.equal(g('D').totalFloat, 0);
  assert.equal(g('C').totalFloat, 7);
  assert.equal(g('E').totalFloat, 8);
  assert.deepEqual(r.criticalPath.sort(), ['A', 'B', 'D']);
  assert.equal(g('B').drivingPredecessorId, 'A');
  assert.equal(r.durationDays, 10);
});

test('CPM: milestones, elapsed lag, constraint and negative lag (lead)', () => {
  const tasks = [
    T('A', 5),
    T('M', 0, { isMilestone: true, dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: 0 }] }),
    T('X', 1, { dependencies: [{ predecessorId: 'M', type: 'FS', lagDays: 0 }] }),
    T('Cure', 2, { dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: 7, lagUnit: 'ELAPSEDTIME' }] }),
    T('Lead', 1, { dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: -2 }] }),
    T('K', 1, { plannedStartConstraint: '2026-12-19' }), // Saturday → next working day
  ];
  const r = computeCpmSchedule(base(tasks));
  assert.ok(r.ok);
  assert.equal(r.tasks.get('M')!.es, '2026-12-08');
  assert.equal(r.tasks.get('X')!.es, '2026-12-08');
  assert.equal(r.tasks.get('Cure')!.es, '2026-12-15'); // 12-08 + 7 calendar days
  assert.equal(r.tasks.get('Lead')!.es, '2026-12-04'); // 12-08 − 2 working days
  assert.equal(r.tasks.get('K')!.es, '2026-12-21');
});

test('WBS numbering, summary roll-up, summary links ignored, cycles rejected', () => {
  const tasks = [
    T('P1', 0, { sortIndex: 0 }),
    T('A', 3, { parentId: 'P1', sortIndex: 0 }),
    T('B', 2, { parentId: 'P1', sortIndex: 1, dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: 0 }] }),
    T('P2', 0, { sortIndex: 1, dependencies: [{ predecessorId: 'P1', type: 'FS', lagDays: 0 }] }),
    T('C', 1, { parentId: 'P2' }),
  ];
  const w = buildWbs(tasks);
  assert.deepEqual(w.order, ['P1', 'A', 'B', 'P2', 'C']);
  assert.equal(w.wbs.get('B'), '1.2');
  const r = computeCpmSchedule(base(tasks));
  assert.ok(r.ok);
  const p1 = r.tasks.get('P1')!;
  assert.equal(p1.isSummary, true);
  assert.deepEqual([p1.es, p1.ef], ['2026-12-01', '2026-12-07']);
  assert.ok(r.warnings.some((x) => x.code === 'SUMMARY_LINK_IGNORED'));
  const cyc = computeCpmSchedule(base([T('X', 1, { dependencies: [{ predecessorId: 'Y', type: 'FS', lagDays: 0 }] }), T('Y', 1, { dependencies: [{ predecessorId: 'X', type: 'FS', lagDays: 0 }] })]));
  assert.equal(cyc.ok, false);
  assert.equal(cyc.errors[0].code, 'CYCLE');
});

test('Legacy tasks (predecessorIds, no calendar) keep the previous calendar-day behaviour', () => {
  const r = computeCpmSchedule({ tasks: [T('A', 5, { dependencies: undefined }), T('B', 2, { dependencies: undefined, predecessorIds: ['A'] })], projectStart: '2026-01-01' });
  assert.equal(r.tasks.get('B')!.es, '2026-01-06');
  assert.equal(r.durationDays, 7);
});

test('Status date: in-progress remaining work and unstarted work after the data date', () => {
  const tasks = [T('A', 5, { actualStart: '2026-12-01', status: 'in_progress' }), T('C', 2, { dependencies: [{ predecessorId: 'A', type: 'SS', lagDays: 1 }] }), T('Done', 2, { actualStart: '2026-12-01', actualFinish: '2026-12-02', status: 'completed' })];
  const r = computeCpmSchedule(base(tasks, { statusDate: '2026-12-09' }));
  assert.equal(r.tasks.get('A')!.ef, '2026-12-09'); // 6 workdays elapsed > 5 planned → 1 remaining day (no silent completion)
  assert.equal(r.tasks.get('A')!.remaining, 1);
  assert.equal(r.tasks.get('C')!.es, '2026-12-09');
  assert.equal(r.tasks.get('Done')!.totalFloat, null);
  const r2 = computeCpmSchedule(base([T('A', 5, { actualStart: '2026-12-01', remainingDurationDays: 3 })], { statusDate: '2026-12-03' }));
  assert.equal(r2.tasks.get('A')!.ef, '2026-12-07');
});

test('Progress comes from validated BOQ quantities: 720 / 1250 m³ = 57.6 %; baseline variance', () => {
  const SEVEN: WorkCalendar = { id: '7', name: '7d', workingWeekdays: [0, 1, 2, 3, 4, 5, 6], holidays: [] };
  const boq: QuantityTakeoffItem[] = [{ id: 'q', projectId: 'p', category: 'terrassement', itemCode: 'EXC', description: 'Excavation', unit: 'm³', quantity: 1250, unitPriceDZD: 500, totalDZD: 625000 }];
  let tasks = [T('road', 10, { name: 'Road excavation', boqItemIds: ['q'] })];
  const plan = computeCpmSchedule({ tasks, projectStart: '2026-12-01', calendars: [SEVEN], defaultCalendarId: '7' });
  tasks = captureBaseline(tasks, plan);
  assert.deepEqual([tasks[0].baselineStart, tasks[0].baselineFinish], ['2026-12-01', '2026-12-10']);
  tasks = [{ ...tasks[0], actualStart: '2026-12-03', status: 'in_progress', remainingDurationDays: 5 }];
  const input = { tasks, projectStart: '2026-12-01', calendars: [SEVEN], defaultCalendarId: '7', statusDate: '2026-12-10' };
  const sched = computeCpmSchedule(input);
  assert.deepEqual([sched.tasks.get('road')!.es, sched.tasks.get('road')!.ef], ['2026-12-03', '2026-12-14']);
  const rep = (q: number, validated: boolean): DailySiteReport => ({ id: `r${q}`, projectId: 'p', date: '2026-12-05', workDone: 'x', measurements: [{ boqItemId: 'q', quantity: q }], photoDocumentIds: [], author: 'a', validated, createdAt: '' });
  const prog = computeProgress({ input, schedule: sched, boqItems: boq, reports: [rep(400, true), rep(320, true), rep(500, false)], statusDate: '2026-12-10' });
  const row = prog.rows[0];
  assert.equal(row.actualPct, 57.6);
  assert.equal(row.basis, 'boq_measurements');
  assert.deepEqual(row.measured[0], { boqItemId: 'q', executed: 720, planned: 1250, unit: 'm³' });
  assert.equal(row.plannedPct, 90); // 9 of 10 planned days before the status date
  assert.equal(row.startVariance, 2);
  assert.equal(row.finishVariance, 4);
  assert.ok(Math.abs((prog.scheduleVariancePct as number) - (57.6 - 90)) < 1e-9);
  // in-progress task without measurements → not measured (never estimated)
  const noMeas = computeProgress({ input: { ...input, tasks: [{ ...tasks[0], boqItemIds: [] }] }, schedule: sched, boqItems: boq, reports: [], statusDate: '2026-12-10' });
  assert.equal(noMeas.rows[0].actualPct, null);
  assert.equal(noMeas.actualPct, null);
});

test('Resources: loading, conflicts and serial levelling', () => {
  const res: ScheduleResource[] = [{ id: 'crew', type: 'manpower', name: 'Crew', unit: 'pers', capacityPerDay: 6 }];
  const tasks = [T('A', 3, { resourceAssignments: [{ resourceId: 'crew', unitsPerDay: 4 }] }), T('B', 2, { resourceAssignments: [{ resourceId: 'crew', unitsPerDay: 4 }] })];
  const input = base(tasks);
  const sched = computeCpmSchedule(input);
  const load = computeResourceLoading(input, sched, res)[0];
  assert.equal(load.peak, 8);
  assert.deepEqual(load.conflicts, ['2026-12-01', '2026-12-02']);
  const lv = levelResources(input, res);
  assert.ok(lv.ok);
  assert.equal(lv.proposals.length, 1);
  assert.deepEqual(lv.proposals[0], { taskId: 'B', from: '2026-12-01', to: '2026-12-04' });
  assert.equal(lv.levelledFinish, '2026-12-07');
  const after = computeResourceLoading({ ...input, tasks: [tasks[0], { ...tasks[1], levelledStart: '2026-12-04' }] }, computeCpmSchedule({ ...input, tasks: [tasks[0], { ...tasks[1], levelledStart: '2026-12-04' }] }), res)[0];
  assert.equal(after.conflicts.length, 0);
});

test('Schedule health flags missing logic, leads and missing baseline', () => {
  const tasks = [T('A', 3), T('B', 2, { dependencies: [{ predecessorId: 'A', type: 'FS', lagDays: -1 }] }), T('Loose', 2)];
  const input = base(tasks);
  const h = computeScheduleHealth(input, computeCpmSchedule(input));
  const get = (id: string) => h.find((x) => x.id === id)!;
  assert.deepEqual(get('logic').taskIds, ['Loose']);
  assert.equal(get('leads').count, 1);
  assert.equal(get('leads').status, 'fail');
  assert.equal(get('baseline').count, 3);
});

const sampleCtx = () => {
  const tasks = [
    T('S', 0, { code: 'S', name: 'Earthworks', sortIndex: 0 }),
    T('A', 5, { code: 'A10', name: 'Road excavation', parentId: 'S', sortIndex: 0, responsibleName: 'Contractor X', resourceAssignments: [{ resourceId: 'r1', unitsPerDay: 2 }] }),
    T('B', 3, { code: 'A20', name: 'Sub-base', parentId: 'S', sortIndex: 1, dependencies: [{ predecessorId: 'A', type: 'SS', lagDays: 2 }] }),
    T('M', 0, { code: 'M1', name: 'Handover', isMilestone: true, sortIndex: 1, dependencies: [{ predecessorId: 'B', type: 'FS', lagDays: 0 }] }),
  ];
  const input = base(tasks);
  const schedule = computeCpmSchedule(input);
  return { tasks, schedule, ctx: { projectName: 'Road project', projectStart: '2026-12-01', tasks, schedule, calendar: MF, resources: [{ id: 'r1', type: 'equipment' as const, name: 'Excavator', unit: 'u', capacityPerDay: 2 }] } };
};
const shape = (tasks: ConstructionTask[]) => {
  const r = computeCpmSchedule(base(tasks));
  return r.order.map((id) => {
    const t = tasks.find((x) => x.id === id)!;
    const s = r.tasks.get(id)!;
    return `${s.wbs}|${t.name}|${s.isSummary ? 'S' : s.duration}|${s.es}|${s.ef}`;
  });
};

test('Interop round trips preserve WBS, durations, links and dates (CSV, MSPDI, P6 XML, IFC 4.3)', () => {
  const { tasks, ctx } = sampleCtx();
  const expected = shape(tasks);
  const csv = importScheduleCsv(exportScheduleCsv(ctx), 'p');
  assert.deepEqual(shape(csv.tasks), expected);
  const msp = importMsProjectXml(exportMsProjectXml(ctx), 'p');
  assert.deepEqual(shape(msp.tasks), expected);
  assert.equal(msp.resources.length, 1);
  assert.ok(msp.tasks.some((t) => t.resourceAssignments?.length));
  const p6 = importP6Xml(exportP6Xml(ctx), 'p');
  assert.deepEqual(shape(p6.tasks), expected);
  const ifcText = exportIfc43(ctx);
  assert.match(ifcText, /FILE_SCHEMA\(\('IFC4X3_ADD2'\)\)/);
  assert.match(ifcText, /IFCRELSEQUENCE\([^;]*\.START_START\./);
  const ifc = importIfc43(ifcText, 'p');
  assert.deepEqual(shape(ifc.tasks), expected);
  assert.equal(ifcGuid('x').length, 22);
});

test('Imports report unsupported content instead of guessing', () => {
  const r = importMsProjectXml('<Project xmlns="http://schemas.microsoft.com/project"><Tasks><Task><UID>1</UID><Name>A</Name><OutlineLevel>1</OutlineLevel><Duration>PT12H0M0S</Duration><ConstraintType>2</ConstraintType></Task></Tasks></Project>', 'p');
  assert.ok(r.warnings.some((w) => w.includes('constraint type 2')));
  assert.ok(r.warnings.some((w) => w.includes('rounded')));
  assert.equal(importP6Xml('<foo/>', 'p').warnings[0], 'Not a Primavera P6 XML (APIBusinessObjects) file');
});

test('Report HTML is built from schedule data (tables + generated SVG)', () => {
  const { tasks, schedule } = sampleCtx();
  const html = buildScheduleReportHtml({
    kinds: ['gantt', 'critical', 'milestones', 'health'],
    projectTitle: 'Road',
    settings: { officeName: 'Office', subTitle: '', cabinetLeader: '', orderNumber: '', address: '', phone: '', email: '', website: '', taxId: '', currency: 'DZD', defaultCRS: '', defaultTaxRate: 19 },
    tasks,
    schedule,
    progress: null,
    health: computeScheduleHealth(base(tasks), schedule),
    loading: [],
    resources: [],
    dir: 'ltr',
    lang: 'en',
    L: new Proxy({}, { get: (_t, k) => String(k) }) as any,
  });
  assert.match(html, /<svg/);
  assert.match(html, /Road excavation/);
  assert.match(html, /Handover/);
});
