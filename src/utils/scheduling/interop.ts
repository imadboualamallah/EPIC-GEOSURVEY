/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code — schedule interoperability (PARTIAL field coverage, documented in
 * OPEN_PLANNER_INTEGRATION.md). Formats and field mappings follow the public schemas:
 *   - Microsoft Project XML (MSPDI, xmlns http://schemas.microsoft.com/project)
 *     PredecessorLink Type codes 0=FF 1=FS 2=SF 3=SS, LinkLag in tenths of minutes.
 *   - Primavera P6 XML (APIBusinessObjects), relationship types "Finish to Start"…
 *   - IFC 4.3 (ISO 16739-1:2024) IfcWorkSchedule / IfcTask / IfcTaskTime / IfcRelSequence /
 *     IfcLagTime / IfcRelNests / IfcRelAssignsToControl.
 *   - CSV (semicolon separated, UTF-8 BOM).
 * Open Planner Studio supports the same formats; its readers/writers were studied for field
 * mapping only — no OPS source code is copied here.
 */

import type { ConstructionTask, DependencyType, ScheduleResource, TaskDependency, WorkCalendar } from '../../types/index.ts';
import type { ScheduleResult } from './cpm.ts';
import { taskDependencies } from './cpm.ts';

export interface InteropContext {
  projectName: string;
  projectStart: string;
  statusDate?: string;
  tasks: ConstructionTask[];
  schedule: ScheduleResult;
  calendar: WorkCalendar;
  resources: ScheduleResource[];
  /** Actual % per task from validated progress (only exported when known). */
  actualPct?: Map<string, number | null>;
}

export interface ImportResult {
  tasks: ConstructionTask[];
  resources: ScheduleResource[];
  warnings: string[];
  projectStart?: string;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unesc(m[1].trim()) : null;
};
const blocks = (xml: string, name: string): string[] => xml.match(new RegExp(`<${name}>[\\s\\S]*?</${name}>`, 'g')) || [];
const day = (dt: string | null | undefined) => (dt ? dt.slice(0, 10) : undefined);

const ordered = (ctx: InteropContext) => ctx.schedule.order.map((id) => ctx.tasks.find((t) => t.id === id)!).filter(Boolean);

// ======================= CSV =======================
const CSV_HEAD = ['WBS', 'Code', 'Name', 'DurationDays', 'Milestone', 'Start', 'Finish', 'Predecessors', 'Responsible', 'ActualStart', 'ActualFinish', 'ActualPct', 'BaselineStart', 'BaselineFinish', 'TotalFloat', 'Critical'];
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportScheduleCsv(ctx: InteropContext): string {
  const codeOf = new Map(ctx.tasks.map((t) => [t.id, t.code]));
  const rows = ordered(ctx).map((t) => {
    const s = ctx.schedule.tasks.get(t.id)!;
    const preds = taskDependencies(t)
      .map((d) => `${codeOf.get(d.predecessorId) ?? d.predecessorId}${d.type}${d.lagDays ? (d.lagDays > 0 ? '+' : '') + d.lagDays + (d.lagUnit === 'ELAPSEDTIME' ? 'e' : '') : ''}`)
      .join(',');
    const pct = ctx.actualPct?.get(t.id);
    return [s.wbs, t.code, t.name, s.isSummary ? '' : s.duration, s.isMilestone ? 1 : 0, s.es, s.ef, preds, t.responsibleName || '', t.actualStart || '', t.actualFinish || '', pct == null ? '' : pct.toFixed(1), t.baselineStart || '', t.baselineFinish || '', s.totalFloat ?? '', s.critical ? 1 : 0].map(csvCell).join(';');
  });
  return '﻿' + [CSV_HEAD.join(';'), ...rows].join('\n');
}

function splitCsv(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (c === delim && !q) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

const PRED_RE = /^(.+?)(FS|SS|FF|SF)([+-]\d+(?:\.\d+)?)?(e)?$/i;

export function importScheduleCsv(text: string, projectId: string, studyId?: string): ImportResult {
  const warnings: string[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { tasks: [], resources: [], warnings: ['Empty CSV'] };
  const delim = lines[0].includes(';') ? ';' : ',';
  const head = splitCsv(lines[0], delim).map((h) => h.toLowerCase());
  const col = (name: string) => head.indexOf(name.toLowerCase());
  const [iW, iC, iN, iD, iM, iS, iP, iR, iAS, iAF, iBS, iBF] = ['wbs', 'code', 'name', 'durationdays', 'milestone', 'start', 'predecessors', 'responsible', 'actualstart', 'actualfinish', 'baselinestart', 'baselinefinish'].map(col);
  if (iN < 0) return { tasks: [], resources: [], warnings: ['Column "Name" is required'] };
  const ts = Date.now();
  const tasks: ConstructionTask[] = [];
  const byWbs = new Map<string, ConstructionTask>();
  const byCode = new Map<string, ConstructionTask>();
  const rawPreds: Array<[ConstructionTask, string]> = [];
  lines.slice(1).forEach((line, i) => {
    const c = splitCsv(line, delim);
    const wbs = iW >= 0 ? c[iW] : String(i + 1);
    const t: ConstructionTask = {
      id: `task_imp_${ts}_${i}`,
      projectId,
      studyId,
      code: (iC >= 0 && c[iC]) || `T${i + 1}`,
      name: c[iN] || `Task ${i + 1}`,
      durationDays: iD >= 0 && c[iD] !== '' ? Math.max(0, Number(c[iD]) || 0) : 1,
      isMilestone: iM >= 0 && (c[iM] === '1' || /^true$/i.test(c[iM])),
      predecessorIds: [],
      dependencies: [],
      status: 'not_started',
      boqItemIds: [],
      sortIndex: i,
      responsibleName: iR >= 0 ? c[iR] || undefined : undefined,
      actualStart: iAS >= 0 ? c[iAS] || undefined : undefined,
      actualFinish: iAF >= 0 ? c[iAF] || undefined : undefined,
      baselineStart: iBS >= 0 ? c[iBS] || undefined : undefined,
      baselineFinish: iBF >= 0 ? c[iBF] || undefined : undefined,
    };
    if (t.actualFinish) t.status = 'completed';
    else if (t.actualStart) t.status = 'in_progress';
    const parentWbs = wbs.includes('.') ? wbs.slice(0, wbs.lastIndexOf('.')) : null;
    if (parentWbs) {
      const p = byWbs.get(parentWbs);
      if (p) t.parentId = p.id;
      else warnings.push(`Row ${i + 2}: parent WBS ${parentWbs} not found`);
    }
    byWbs.set(wbs, t);
    byCode.set(t.code, t);
    if (iP >= 0 && c[iP]) rawPreds.push([t, c[iP]]);
    if (iS >= 0 && c[iS]) (t as any).__start = c[iS];
    tasks.push(t);
  });
  for (const [t, raw] of rawPreds) {
    for (const tok of raw.split(/[,|]/).map((x) => x.trim()).filter(Boolean)) {
      const m = PRED_RE.exec(tok);
      const pred = m ? byCode.get(m[1]) : byCode.get(tok);
      if (!pred) {
        warnings.push(`${t.code}: predecessor "${tok}" not found`);
        continue;
      }
      t.dependencies!.push({ predecessorId: pred.id, type: ((m?.[2] || 'FS').toUpperCase() as DependencyType), lagDays: m?.[3] ? Number(m[3]) : 0, lagUnit: m?.[4] ? 'ELAPSEDTIME' : 'WORKTIME' });
    }
  }
  // Tasks without predecessors keep their file start as a soft constraint.
  for (const t of tasks) {
    const st = (t as any).__start;
    delete (t as any).__start;
    if (st && !t.dependencies!.length && !t.actualStart) t.plannedStartConstraint = st;
  }
  return { tasks, resources: [], warnings };
}

// ======================= MS Project XML (MSPDI) =======================
const MSP_TYPE: Record<DependencyType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
const MSP_TYPE_INV: Record<string, DependencyType> = { '0': 'FF', '1': 'FS', '2': 'SF', '3': 'SS' };
const hours = (d: number) => `PT${Math.round(d * 8)}H0M0S`;
const fromIsoHours = (s: string | null) => {
  if (!s) return 0;
  const m = /PT(\d+(?:\.\d+)?)H(\d+)M/.exec(s);
  return m ? (Number(m[1]) + Number(m[2]) / 60) / 8 : 0;
};

export function exportMsProjectXml(ctx: InteropContext): string {
  const uid = new Map(ordered(ctx).map((t, i) => [t.id, i + 1]));
  const L: string[] = [];
  L.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  L.push('<Project xmlns="http://schemas.microsoft.com/project">');
  L.push('  <SaveVersion>14</SaveVersion>', `  <Name>${esc(ctx.projectName)}</Name>`, `  <Title>${esc(ctx.projectName)}</Title>`);
  L.push(`  <ScheduleFromStart>1</ScheduleFromStart>`, `  <StartDate>${ctx.projectStart}T08:00:00</StartDate>`);
  if (ctx.statusDate) L.push(`  <StatusDate>${ctx.statusDate}T08:00:00</StatusDate>`);
  L.push('  <CalendarUID>1</CalendarUID>', '  <MinutesPerDay>480</MinutesPerDay>', `  <MinutesPerWeek>${480 * ctx.calendar.workingWeekdays.length}</MinutesPerWeek>`, '  <DaysPerMonth>20</DaysPerMonth>');
  L.push('  <Calendars>', '    <Calendar>', '      <UID>1</UID>', `      <Name>${esc(ctx.calendar.name)}</Name>`, '      <IsBaseCalendar>1</IsBaseCalendar>', '      <WeekDays>');
  for (let d = 0; d < 7; d++) {
    const working = ctx.calendar.workingWeekdays.includes(d);
    L.push('        <WeekDay>', `          <DayType>${d + 1}</DayType>`, `          <DayWorking>${working ? 1 : 0}</DayWorking>`);
    if (working) L.push('          <WorkingTimes>', '            <WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime>', '            <WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime>', '          </WorkingTimes>');
    L.push('        </WeekDay>');
  }
  L.push('      </WeekDays>');
  if (ctx.calendar.holidays.length) {
    L.push('      <Exceptions>');
    for (const h of ctx.calendar.holidays)
      L.push('        <Exception>', '          <EnteredByOccurrences>0</EnteredByOccurrences>', `          <TimePeriod><FromDate>${h.date}T00:00:00</FromDate><ToDate>${h.date}T23:59:00</ToDate></TimePeriod>`, '          <Occurrences>1</Occurrences>', `          <Name>${esc(h.name || 'Holiday')}</Name>`, '          <Type>1</Type>', '          <DayWorking>0</DayWorking>', '        </Exception>');
    L.push('      </Exceptions>');
  }
  L.push('    </Calendar>', '  </Calendars>', '  <Tasks>');
  for (const t of ordered(ctx)) {
    const s = ctx.schedule.tasks.get(t.id)!;
    const pct = ctx.actualPct?.get(t.id);
    L.push('    <Task>', `      <UID>${uid.get(t.id)}</UID>`, `      <ID>${uid.get(t.id)}</ID>`, `      <Name>${esc(t.name)}</Name>`, `      <WBS>${s.wbs}</WBS>`, `      <OutlineNumber>${s.wbs}</OutlineNumber>`, `      <OutlineLevel>${s.level + 1}</OutlineLevel>`);
    L.push(`      <Start>${s.es}T08:00:00</Start>`, `      <Finish>${s.ef}T17:00:00</Finish>`, `      <Duration>${hours(s.duration)}</Duration>`, '      <DurationFormat>7</DurationFormat>');
    L.push(`      <Milestone>${s.isMilestone ? 1 : 0}</Milestone>`, `      <Summary>${s.isSummary ? 1 : 0}</Summary>`);
    if (pct != null) L.push(`      <PercentComplete>${Math.round(pct)}</PercentComplete>`);
    if (t.actualStart) L.push(`      <ActualStart>${t.actualStart}T08:00:00</ActualStart>`);
    if (t.actualFinish) L.push(`      <ActualFinish>${t.actualFinish}T17:00:00</ActualFinish>`);
    if (t.plannedStartConstraint) L.push('      <ConstraintType>4</ConstraintType>', `      <ConstraintDate>${t.plannedStartConstraint}T08:00:00</ConstraintDate>`);
    if (t.description) L.push(`      <Notes>${esc(t.description)}</Notes>`);
    for (const d of taskDependencies(t)) {
      if (!uid.has(d.predecessorId)) continue;
      const elapsed = d.lagUnit === 'ELAPSEDTIME';
      L.push('      <PredecessorLink>', `        <PredecessorUID>${uid.get(d.predecessorId)}</PredecessorUID>`, `        <Type>${MSP_TYPE[d.type]}</Type>`, '        <CrossProject>0</CrossProject>', `        <LinkLag>${Math.round(d.lagDays * (elapsed ? 1440 : 480) * 10)}</LinkLag>`, `        <LagFormat>${elapsed ? 8 : 7}</LagFormat>`, '      </PredecessorLink>');
    }
    if (t.baselineStart && t.baselineFinish)
      L.push('      <Baseline>', '        <Number>0</Number>', `        <Start>${t.baselineStart}T08:00:00</Start>`, `        <Finish>${t.baselineFinish}T17:00:00</Finish>`, `        <Duration>${hours(t.baselineDurationDays ?? s.duration)}</Duration>`, '      </Baseline>');
    L.push('    </Task>');
  }
  L.push('  </Tasks>', '  <Resources>');
  const ruid = new Map(ctx.resources.map((r, i) => [r.id, i + 1]));
  for (const r of ctx.resources)
    L.push('    <Resource>', `      <UID>${ruid.get(r.id)}</UID>`, `      <ID>${ruid.get(r.id)}</ID>`, `      <Name>${esc(r.name)}</Name>`, `      <Type>${r.type === 'material' ? 0 : 1}</Type>`, ...(r.type === 'material' ? [`      <MaterialLabel>${esc(r.unit)}</MaterialLabel>`] : r.capacityPerDay != null ? [`      <MaxUnits>${r.capacityPerDay}</MaxUnits>`] : []), '    </Resource>');
  L.push('  </Resources>', '  <Assignments>');
  let auid = 1;
  for (const t of ordered(ctx))
    for (const a of t.resourceAssignments || [])
      if (ruid.has(a.resourceId)) L.push('    <Assignment>', `      <UID>${auid++}</UID>`, `      <TaskUID>${uid.get(t.id)}</TaskUID>`, `      <ResourceUID>${ruid.get(a.resourceId)}</ResourceUID>`, `      <Units>${a.unitsPerDay}</Units>`, '    </Assignment>');
  L.push('  </Assignments>', '</Project>');
  return L.join('\n');
}

export function importMsProjectXml(xml: string, projectId: string, studyId?: string): ImportResult {
  const warnings: string[] = [];
  if (!/schemas\.microsoft\.com\/project/.test(xml)) return { tasks: [], resources: [], warnings: ['Not an MS Project XML (MSPDI) file'] };
  const ts = Date.now();
  const tasksXml = blocks(tag(xml, 'Tasks') ? `<Tasks>${tag(xml, 'Tasks')}</Tasks>` : '', 'Task');
  const byUid = new Map<string, ConstructionTask>();
  const parents: ConstructionTask[] = [];
  const tasks: ConstructionTask[] = [];
  const linkRaw: Array<[ConstructionTask, string]> = [];
  for (const b of tasksXml) {
    const uidS = tag(b, 'UID') || '';
    const lvl = Number(tag(b, 'OutlineLevel') || '1');
    if (uidS === '0' || lvl === 0) continue; // project summary task
    const t: ConstructionTask = {
      id: `task_msp_${ts}_${uidS}`,
      projectId,
      studyId,
      code: tag(b, 'WBS') || `T${uidS}`,
      name: tag(b, 'Name') || `Task ${uidS}`,
      description: tag(b, 'Notes') || undefined,
      durationDays: Math.round(fromIsoHours(tag(b, 'Duration')) * 100) / 100,
      isMilestone: tag(b, 'Milestone') === '1',
      wbsGroup: tag(b, 'Summary') === '1' || undefined,
      predecessorIds: [],
      dependencies: [],
      status: 'not_started',
      boqItemIds: [],
      sortIndex: tasks.length,
      actualStart: day(tag(b, 'ActualStart')),
      actualFinish: day(tag(b, 'ActualFinish')),
    };
    if (t.actualFinish) t.status = 'completed';
    else if (t.actualStart) t.status = 'in_progress';
    const bl = blocks(b, 'Baseline').find((x) => (tag(x, 'Number') || '0') === '0');
    if (bl) {
      t.baselineStart = day(tag(bl, 'Start'));
      t.baselineFinish = day(tag(bl, 'Finish'));
      t.baselineDurationDays = Math.round(fromIsoHours(tag(bl, 'Duration')));
    }
    if (tag(b, 'ConstraintType') === '4' && tag(b, 'ConstraintDate')) t.plannedStartConstraint = day(tag(b, 'ConstraintDate'));
    else if (!['0', '1', null].includes(tag(b, 'ConstraintType'))) warnings.push(`${t.code}: constraint type ${tag(b, 'ConstraintType')} not supported (ignored)`);
    if (Math.round(t.durationDays) !== t.durationDays) {
      warnings.push(`${t.code}: duration ${t.durationDays} d rounded to whole working days`);
      t.durationDays = Math.round(t.durationDays);
    }
    while (parents.length >= lvl) parents.pop();
    if (parents.length) t.parentId = parents[parents.length - 1].id;
    parents.push(t);
    for (const pl of blocks(b, 'PredecessorLink')) linkRaw.push([t, pl]);
    (t as any).__start = day(tag(b, 'Start'));
    byUid.set(uidS, t);
    tasks.push(t);
  }
  for (const [t, pl] of linkRaw) {
    const p = byUid.get(tag(pl, 'PredecessorUID') || '');
    if (!p) {
      warnings.push(`${t.code}: predecessor UID ${tag(pl, 'PredecessorUID')} not found`);
      continue;
    }
    const fmt = tag(pl, 'LagFormat') || '7';
    const elapsed = ['4', '6', '8', '10', '12'].includes(fmt);
    const lagDays = Math.round((Number(tag(pl, 'LinkLag') || 0) / 10 / (elapsed ? 1440 : 480)) * 100) / 100;
    if (Math.round(lagDays) !== lagDays) warnings.push(`${t.code}: lag ${lagDays} d rounded`);
    t.dependencies!.push({ predecessorId: p.id, type: MSP_TYPE_INV[tag(pl, 'Type') || '1'] || 'FS', lagDays: Math.round(lagDays), lagUnit: elapsed ? 'ELAPSEDTIME' : 'WORKTIME' });
  }
  for (const t of tasks) {
    const st = (t as any).__start;
    delete (t as any).__start;
    if (st && !t.dependencies!.length && !t.actualStart && !t.plannedStartConstraint) t.plannedStartConstraint = st;
  }
  const ts2 = Date.now();
  const resUid = new Map<string, ScheduleResource>();
  const resources: ScheduleResource[] = blocks(tag(xml, 'Resources') ? `<R>${tag(xml, 'Resources')}</R>` : '', 'Resource')
    .filter((b) => tag(b, 'UID') !== '0' && tag(b, 'Name'))
    .map((b) => {
      const r: ScheduleResource = { id: `res_msp_${ts2}_${tag(b, 'UID')}`, type: tag(b, 'Type') === '0' ? 'material' : 'manpower', name: tag(b, 'Name')!, unit: tag(b, 'MaterialLabel') || 'u', capacityPerDay: tag(b, 'MaxUnits') ? Number(tag(b, 'MaxUnits')) : undefined };
      resUid.set(tag(b, 'UID')!, r);
      return r;
    });
  for (const a of blocks(tag(xml, 'Assignments') ? `<A>${tag(xml, 'Assignments')}</A>` : '', 'Assignment')) {
    const t = byUid.get(tag(a, 'TaskUID') || '');
    const r = resUid.get(tag(a, 'ResourceUID') || '');
    if (t && r) t.resourceAssignments = [...(t.resourceAssignments || []), { resourceId: r.id, unitsPerDay: Number(tag(a, 'Units') || 1) }];
  }
  const ps = day(tag(xml, 'StartDate'));
  return { tasks, resources, warnings, projectStart: ps };
}

// ======================= Primavera P6 XML =======================
const P6_TYPE: Record<DependencyType, string> = { FS: 'Finish to Start', SS: 'Start to Start', FF: 'Finish to Finish', SF: 'Start to Finish' };
const P6_TYPE_INV: Record<string, DependencyType> = { 'Finish to Start': 'FS', 'Start to Start': 'SS', 'Finish to Finish': 'FF', 'Start to Finish': 'SF', PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF' };

export function exportP6Xml(ctx: InteropContext): string {
  const L: string[] = [];
  const oid = new Map(ordered(ctx).map((t, i) => [t.id, 1000 + i]));
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V23.12/API/BusinessObjects" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">');
  L.push('  <Project>', '    <ObjectId>1</ObjectId>', `    <Id>${esc(ctx.projectName.slice(0, 40))}</Id>`, `    <Name>${esc(ctx.projectName)}</Name>`, `    <PlannedStartDate>${ctx.projectStart}T08:00:00</PlannedStartDate>`);
  if (ctx.statusDate) L.push(`    <DataDate>${ctx.statusDate}T08:00:00</DataDate>`);
  for (const t of ordered(ctx)) {
    const s = ctx.schedule.tasks.get(t.id)!;
    if (!s.isSummary) continue;
    L.push('    <WBS>', `      <ObjectId>${oid.get(t.id)}</ObjectId>`, `      <Code>${esc(t.code)}</Code>`, `      <Name>${esc(t.name)}</Name>`, ...(t.parentId && oid.has(t.parentId) ? [`      <ParentObjectId>${oid.get(t.parentId)}</ParentObjectId>`] : []), '      <ProjectObjectId>1</ProjectObjectId>', `      <SequenceNumber>${t.sortIndex ?? 0}</SequenceNumber>`, '    </WBS>');
  }
  for (const t of ordered(ctx)) {
    const s = ctx.schedule.tasks.get(t.id)!;
    if (s.isSummary) continue;
    const pct = ctx.actualPct?.get(t.id);
    const status = t.actualFinish ? 'Completed' : t.actualStart ? 'In Progress' : 'Not Started';
    L.push('    <Activity>', `      <ObjectId>${oid.get(t.id)}</ObjectId>`, `      <Id>${esc(t.code)}</Id>`, `      <Name>${esc(t.name)}</Name>`, '      <ProjectObjectId>1</ProjectObjectId>');
    if (t.parentId && oid.has(t.parentId)) L.push(`      <WBSObjectId>${oid.get(t.parentId)}</WBSObjectId>`);
    L.push(`      <Type>${s.isMilestone ? 'Start Milestone' : 'Task Dependent'}</Type>`, `      <PlannedDuration>${s.duration * 8}</PlannedDuration>`, `      <PlannedStartDate>${s.es}T08:00:00</PlannedStartDate>`, `      <PlannedFinishDate>${s.ef}T17:00:00</PlannedFinishDate>`, `      <Status>${status}</Status>`);
    if (t.actualStart) L.push(`      <ActualStartDate>${t.actualStart}T08:00:00</ActualStartDate>`);
    if (t.actualFinish) L.push(`      <ActualFinishDate>${t.actualFinish}T17:00:00</ActualFinishDate>`);
    if (pct != null) L.push('      <PercentCompleteType>Physical</PercentCompleteType>', `      <PhysicalPercentComplete>${Math.round(pct)}</PhysicalPercentComplete>`);
    if (t.plannedStartConstraint) L.push('      <PrimaryConstraintType>Start On or After</PrimaryConstraintType>', `      <PrimaryConstraintDate>${t.plannedStartConstraint}T08:00:00</PrimaryConstraintDate>`);
    L.push('    </Activity>');
  }
  let rid = 1;
  for (const t of ordered(ctx))
    for (const d of taskDependencies(t))
      if (oid.has(d.predecessorId))
        L.push('    <Relationship>', `      <ObjectId>${rid++}</ObjectId>`, `      <PredecessorActivityObjectId>${oid.get(d.predecessorId)}</PredecessorActivityObjectId>`, `      <SuccessorActivityObjectId>${oid.get(t.id)}</SuccessorActivityObjectId>`, `      <Type>${P6_TYPE[d.type]}</Type>`, `      <Lag>${d.lagDays * 8}</Lag>`, '    </Relationship>');
  L.push('  </Project>', '</APIBusinessObjects>');
  return L.join('\n');
}

export function importP6Xml(xml: string, projectId: string, studyId?: string): ImportResult {
  const warnings: string[] = [];
  if (!/<APIBusinessObjects/.test(xml)) return { tasks: [], resources: [], warnings: ['Not a Primavera P6 XML (APIBusinessObjects) file'] };
  const ts = Date.now();
  const tasks: ConstructionTask[] = [];
  const byOid = new Map<string, ConstructionTask>();
  const wbsBlocks = blocks(xml, 'WBS');
  wbsBlocks.forEach((b, i) => {
    const t: ConstructionTask = { id: `task_p6w_${ts}_${tag(b, 'ObjectId')}`, wbsGroup: true, projectId, studyId, code: tag(b, 'Code') || `W${i + 1}`, name: tag(b, 'Name') || `WBS ${i + 1}`, durationDays: 0, predecessorIds: [], dependencies: [], status: 'not_started', boqItemIds: [], sortIndex: Number(tag(b, 'SequenceNumber') || i) };
    (t as any).__parent = tag(b, 'ParentObjectId');
    byOid.set(`w${tag(b, 'ObjectId')}`, t);
    tasks.push(t);
  });
  for (const t of tasks) {
    const p = (t as any).__parent;
    delete (t as any).__parent;
    if (p && byOid.has(`w${p}`)) t.parentId = byOid.get(`w${p}`)!.id;
  }
  blocks(xml, 'Activity').forEach((b, i) => {
    const type = tag(b, 'Type') || 'Task Dependent';
    const hoursDur = Number(tag(b, 'PlannedDuration') || tag(b, 'RemainingDuration') || 0);
    const t: ConstructionTask = {
      id: `task_p6a_${ts}_${tag(b, 'ObjectId')}`,
      projectId,
      studyId,
      code: tag(b, 'Id') || `A${i + 1}`,
      name: tag(b, 'Name') || `Activity ${i + 1}`,
      durationDays: Math.round(hoursDur / 8),
      isMilestone: /Milestone/.test(type),
      predecessorIds: [],
      dependencies: [],
      status: 'not_started',
      boqItemIds: [],
      sortIndex: 10000 + i,
      actualStart: day(tag(b, 'ActualStartDate')),
      actualFinish: day(tag(b, 'ActualFinishDate')),
    };
    if (hoursDur % 8 !== 0) warnings.push(`${t.code}: duration ${hoursDur} h rounded to working days (8 h/day)`);
    if (/Level of Effort|WBS Summary|Resource Dependent/.test(type)) warnings.push(`${t.code}: activity type "${type}" imported as a normal task`);
    if (t.actualFinish) t.status = 'completed';
    else if (t.actualStart) t.status = 'in_progress';
    const w = tag(b, 'WBSObjectId');
    if (w && byOid.has(`w${w}`)) t.parentId = byOid.get(`w${w}`)!.id;
    (t as any).__start = day(tag(b, 'PlannedStartDate'));
    byOid.set(`a${tag(b, 'ObjectId')}`, t);
    tasks.push(t);
  });
  for (const r of blocks(xml, 'Relationship')) {
    const p = byOid.get(`a${tag(r, 'PredecessorActivityObjectId')}`);
    const s = byOid.get(`a${tag(r, 'SuccessorActivityObjectId')}`);
    if (!p || !s) {
      warnings.push('Relationship to an unknown activity ignored');
      continue;
    }
    const lagH = Number(tag(r, 'Lag') || 0);
    s.dependencies!.push({ predecessorId: p.id, type: P6_TYPE_INV[tag(r, 'Type') || ''] || 'FS', lagDays: Math.round(lagH / 8) });
  }
  for (const t of tasks) {
    const st = (t as any).__start;
    delete (t as any).__start;
    if (st && !t.dependencies!.length && !t.actualStart && !t.parentId?.startsWith('x')) {
      if (!tasks.some((x) => x.parentId === t.id)) t.plannedStartConstraint = st;
    }
  }
  return { tasks, resources: [], warnings, projectStart: day(tag(xml, 'PlannedStartDate')) };
}

// ======================= IFC 4.3 =======================
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** Deterministic IFC GlobalId (22 chars) from a string key. */
export function ifcGuid(key: string): string {
  // 128-bit FNV-1a variant -> 22 base64 chars (IFC alphabet). First char limited to 0–3.
  let h1 = 0x811c9dc5, h2 = 0x01000193, h3 = 0x9e3779b9, h4 = 0x85ebca6b;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    h3 = Math.imul(h3 ^ c, 3266489917) >>> 0;
    h4 = Math.imul(h4 ^ c, 668265263) >>> 0;
  }
  const bits = [h1, h2, h3, h4].map((h) => h.toString(2).padStart(32, '0')).join('');
  let out = B64[parseInt(bits.slice(0, 2), 2)];
  for (let i = 2; i < 128; i += 6) out += B64[parseInt(bits.slice(i, i + 6), 2)];
  return out;
}

const ifcStr = (s: string | undefined | null) => (s == null || s === '' ? '$' : `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7E]/g, (ch) => `\\X2\\${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'`);
const ifcDt = (d?: string) => (d ? `'${d}T08:00:00'` : '$');
const ifcDtEnd = (d?: string) => (d ? `'${d}T17:00:00'` : '$');
const IFC_SEQ: Record<DependencyType, string> = { FS: 'FINISH_START', SS: 'START_START', FF: 'FINISH_FINISH', SF: 'START_FINISH' };
const IFC_SEQ_INV: Record<string, DependencyType> = { FINISH_START: 'FS', START_START: 'SS', FINISH_FINISH: 'FF', START_FINISH: 'SF' };

export function exportIfc43(ctx: InteropContext): string {
  const lines: string[] = [];
  let n = 0;
  const add = (s: string) => {
    n++;
    lines.push(`#${n}=${s};`);
    return n;
  };
  const projectId = add(`IFCPROJECT('${ifcGuid('project:' + ctx.projectName)}',$,${ifcStr(ctx.projectName)},$,$,$,$,$,$)`);
  const ws = add(`IFCWORKSCHEDULE('${ifcGuid('ws:' + ctx.projectName)}',$,${ifcStr(ctx.projectName + ' — schedule')},$,$,$,'${new Date().toISOString().slice(0, 19)}',$,$,$,$,${ifcDt(ctx.schedule.projectStart)},${ifcDtEnd(ctx.schedule.projectFinish || undefined)},.PLANNED.)`);
  add(`IFCRELDECLARES('${ifcGuid('decl:' + ctx.projectName)}',$,$,$,#${projectId},(#${ws}))`);
  const ref = new Map<string, number>();
  for (const t of ordered(ctx)) {
    const s = ctx.schedule.tasks.get(t.id)!;
    const pct = ctx.actualPct?.get(t.id);
    const tt = add(
      `IFCTASKTIME($,$,$,.WORKTIME.,'P${s.duration}D',${ifcDt(s.es)},${ifcDtEnd(s.ef)},${ifcDt(s.es)},${ifcDtEnd(s.ef)},${ifcDt(s.ls)},${ifcDtEnd(s.lf)},${s.freeFloat != null ? `'P${s.freeFloat}D'` : '$'},${s.totalFloat != null ? `'P${Math.max(0, s.totalFloat)}D'` : '$'},${s.critical ? '.T.' : '.F.'},${ctx.statusDate ? ifcDt(ctx.statusDate) : '$'},$,${ifcDt(t.actualStart)},${ifcDtEnd(t.actualFinish)},${s.remaining != null ? `'P${s.remaining}D'` : '$'},${pct != null ? (pct / 100).toFixed(4) : '$'})`
    );
    const status = t.actualFinish ? 'COMPLETED' : t.actualStart ? 'STARTED' : 'NOT_STARTED';
    ref.set(t.id, add(`IFCTASK('${ifcGuid('task:' + t.id)}',$,${ifcStr(t.name)},${ifcStr(t.description)},$,${ifcStr(s.wbs)},$,${ifcStr(status)},$,${s.isMilestone ? '.T.' : '.F.'},$,#${tt},.CONSTRUCTION.)`));
  }
  for (const t of ordered(ctx)) {
    const kids = (ctx.schedule.childrenOf.get(t.id) || []).map((k) => ref.get(k)).filter(Boolean);
    if (kids.length) add(`IFCRELNESTS('${ifcGuid('nest:' + t.id)}',$,$,$,#${ref.get(t.id)},(${kids.map((k) => `#${k}`).join(',')}))`);
  }
  const roots = (ctx.schedule.childrenOf.get(null) || []).map((k) => ref.get(k)).filter(Boolean);
  if (roots.length) add(`IFCRELASSIGNSTOCONTROL('${ifcGuid('ctrl:' + ctx.projectName)}',$,$,$,(${roots.map((k) => `#${k}`).join(',')}),$,#${ws})`);
  for (const t of ordered(ctx))
    for (const d of taskDependencies(t)) {
      if (!ref.has(d.predecessorId)) continue;
      const lag = d.lagDays ? add(`IFCLAGTIME($,$,$,IFCDURATION('${d.lagDays < 0 ? '-' : ''}P${Math.abs(d.lagDays)}D'),.${d.lagUnit === 'ELAPSEDTIME' ? 'ELAPSEDTIME' : 'WORKTIME'}.)`) : null;
      add(`IFCRELSEQUENCE('${ifcGuid(`seq:${d.predecessorId}>${t.id}`)}',$,$,$,#${ref.get(d.predecessorId)},#${ref.get(t.id)},${lag ? `#${lag}` : '$'},.${IFC_SEQ[d.type]}.,$)`);
    }
  const header = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [EPIC-GEOSURVEY schedule subset]'),'2;1');",
    `FILE_NAME(${ifcStr(ctx.projectName + '.ifc')},'${new Date().toISOString().slice(0, 19)}',('EPIC-GEOSURVEY'),('EPIC-GEOSURVEY'),'EPIC-GEOSURVEY','EPIC-GEOSURVEY','');`,
    "FILE_SCHEMA(('IFC4X3_ADD2'));",
    'ENDSEC;',
    'DATA;',
  ];
  return [...header, ...lines, 'ENDSEC;', 'END-ISO-10303-21;'].join('\n');
}

/** Splits STEP attribute list at top level. */
function stepArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      if (q && s[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      q = !q;
    }
    if (!q && c === '(') depth++;
    if (!q && c === ')') depth--;
    if (!q && c === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}
const stepText = (v: string) => (v && v.startsWith("'") ? v.slice(1, -1).replace(/''/g, "'").replace(/\\X2\\([0-9A-F]{4})\\X0\\/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : '');
const isoDays = (v: string) => {
  const m = /'?(-)?P(?:(\d+)D)?/.exec(v || '');
  return m ? (m[1] ? -1 : 1) * Number(m[2] || 0) : 0;
};

export function importIfc43(text: string, projectId: string, studyId?: string): ImportResult {
  const warnings: string[] = [];
  if (!/ISO-10303-21/.test(text) || !/IFCTASK\(/i.test(text)) return { tasks: [], resources: [], warnings: ['No IFC tasks found (IFCTASK)'] };
  const ents = new Map<number, { type: string; args: string[] }>();
  for (const m of text.matchAll(/#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*?)\)\s*;\s*(?=#|ENDSEC)/g)) ents.set(Number(m[1]), { type: m[2].toUpperCase(), args: stepArgs(m[3]) });
  const ts = Date.now();
  const byRef = new Map<number, ConstructionTask>();
  let i = 0;
  for (const [id, e] of ents) {
    if (e.type !== 'IFCTASK') continue;
    const timeRef = Number((e.args[11] || '').replace('#', ''));
    const tt = ents.get(timeRef);
    const actualStart = tt ? stepText(tt.args[16]).slice(0, 10) || undefined : undefined;
    const actualFinish = tt ? stepText(tt.args[17]).slice(0, 10) || undefined : undefined;
    const t: ConstructionTask = {
      id: `task_ifc_${ts}_${id}`,
      projectId,
      studyId,
      code: stepText(e.args[5]) || `T${++i}`,
      name: stepText(e.args[2]) || `Task ${id}`,
      description: stepText(e.args[3]) || undefined,
      durationDays: tt ? isoDays(tt.args[4]) : 1,
      isMilestone: e.args[9] === '.T.',
      predecessorIds: [],
      dependencies: [],
      status: actualFinish ? 'completed' : actualStart ? 'in_progress' : 'not_started',
      boqItemIds: [],
      sortIndex: i++,
      actualStart,
      actualFinish,
    };
    if (tt) (t as any).__start = stepText(tt.args[5]).slice(0, 10) || undefined;
    byRef.set(id, t);
  }
  for (const [, e] of ents) {
    if (e.type === 'IFCRELNESTS') {
      const parent = byRef.get(Number(e.args[4].replace('#', '')));
      const kids = (e.args[5] || '').replace(/[()]/g, '').split(',').map((x) => byRef.get(Number(x.trim().replace('#', ''))));
      kids.forEach((k, idx) => {
        if (parent && k) {
          k.parentId = parent.id;
          k.sortIndex = idx;
        }
      });
    }
    if (e.type === 'IFCRELSEQUENCE') {
      const p = byRef.get(Number(e.args[4].replace('#', '')));
      const s = byRef.get(Number(e.args[5].replace('#', '')));
      if (!p || !s) continue;
      let lag = 0;
      let unit: TaskDependency['lagUnit'] = 'WORKTIME';
      const lagEnt = e.args[6] !== '$' ? ents.get(Number(e.args[6].replace('#', ''))) : null;
      if (lagEnt) {
        const v = lagEnt.args[3];
        if (/IFCRATIOMEASURE/i.test(v)) warnings.push(`${s.code}: percentage lag not supported (ignored)`);
        else lag = isoDays(v.replace(/IFCDURATION\(|\)/gi, ''));
        unit = /ELAPSEDTIME/.test(lagEnt.args[4]) ? 'ELAPSEDTIME' : 'WORKTIME';
      }
      const type = IFC_SEQ_INV[(e.args[7] || '').replace(/\./g, '')] || 'FS';
      s.dependencies!.push({ predecessorId: p.id, type, lagDays: lag, lagUnit: unit });
    }
  }
  const tasks = [...byRef.values()];
  for (const t of tasks) {
    const st = (t as any).__start;
    delete (t as any).__start;
    if (st && !t.dependencies!.length && !t.actualStart && !tasks.some((x) => x.parentId === t.id)) t.plannedStartConstraint = st;
  }
  warnings.push('IFC import reads tasks, WBS nesting, task times and sequences; calendars, resources and property sets are not imported.');
  return { tasks, resources: [], warnings };
}
