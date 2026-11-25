/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC-GEOSURVEY original code — printable schedule reports built from computed data
 * (tables + generated SVG Gantt), never from screenshots. Report set inspired by the
 * Open Planner Studio report workflow (LGPL-3.0); no OPS code used.
 */

import type { ConstructionTask, OfficeSettings, ScheduleResource } from '../../types/index.ts';
import type { ScheduleResult } from './cpm.ts';
import { taskDependencies } from './cpm.ts';
import type { ProgressSummary, HealthCheck } from './progress.ts';
import type { ResourceLoading } from './resources.ts';
import { calendarDaysBetween } from './calendar.ts';

export type ReportKind = 'gantt' | 'critical' | 'progress' | 'variance' | 'milestones' | 'resources' | 'health';

export interface ReportLabels {
  [key: string]: string;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const n1 = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));

export function ganttSvg(tasks: ConstructionTask[], schedule: ScheduleResult, opts: { width?: number; rowH?: number; statusDate?: string } = {}): string {
  const rows = schedule.order.map((id) => ({ t: tasks.find((x) => x.id === id)!, s: schedule.tasks.get(id)! })).filter((r) => r.t && r.s);
  if (!rows.length || !schedule.projectFinish) return '';
  const start = rows.reduce((m, r) => (r.s.es < m ? r.s.es : m), rows[0].s.es);
  const finish = rows.reduce((m, r) => {
    const f = r.t.baselineFinish && r.t.baselineFinish > r.s.ef ? r.t.baselineFinish : r.s.ef;
    return f > m ? f : m;
  }, schedule.projectFinish);
  const days = Math.max(1, calendarDaysBetween(start, finish) + 1);
  const W = opts.width || 1000;
  const label = 230;
  const rowH = opts.rowH || 18;
  const x = (d: string) => label + (calendarDaysBetween(start, d) / days) * (W - label - 10);
  const xe = (d: string) => label + ((calendarDaysBetween(start, d) + 1) / days) * (W - label - 10);
  const H = rows.length * rowH + 30;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" font-family="Arial" font-size="9">`];
  // month ticks
  for (let d = start; d <= finish; ) {
    const dt = new Date(d + 'T00:00:00Z');
    if (dt.getUTCDate() === 1 || d === start) out.push(`<line x1="${x(d)}" x2="${x(d)}" y1="12" y2="${H}" stroke="#e2e8f0"/><text x="${x(d) + 2}" y="10" fill="#475569">${d.slice(0, 7)}</text>`);
    const nx = new Date(dt.getTime() + 86400000).toISOString().slice(0, 10);
    d = nx;
    if (calendarDaysBetween(start, d) > 4000) break;
  }
  rows.forEach(({ t, s }, i) => {
    const y = 18 + i * rowH;
    out.push(`<text x="${4 + s.level * 8}" y="${y + 11}" fill="#0f172a" ${s.isSummary ? 'font-weight="bold"' : ''}>${esc(`${s.wbs} ${t.name}`.slice(0, 42))}</text>`);
    if (t.baselineStart && t.baselineFinish && !s.isSummary) out.push(`<rect x="${x(t.baselineStart)}" y="${y + 12}" width="${Math.max(2, xe(t.baselineFinish) - x(t.baselineStart))}" height="3" fill="#94a3b8"/>`);
    if (s.isMilestone) {
      const cx = x(s.es);
      out.push(`<polygon points="${cx},${y + 2} ${cx + 5},${y + 7} ${cx},${y + 12} ${cx - 5},${y + 7}" fill="${s.critical ? '#dc2626' : '#7c3aed'}"/>`);
    } else if (s.isSummary) {
      out.push(`<rect x="${x(s.es)}" y="${y + 4}" width="${Math.max(2, xe(s.ef) - x(s.es))}" height="5" fill="#334155"/>`);
    } else {
      out.push(`<rect x="${x(s.es)}" y="${y + 2}" width="${Math.max(2, xe(s.ef) - x(s.es))}" height="9" rx="1.5" fill="${s.critical ? '#fecaca' : '#bfdbfe'}" stroke="${s.critical ? '#dc2626' : '#2563eb'}" stroke-width="0.6"/>`);
    }
    void taskDependencies;
  });
  if (opts.statusDate && opts.statusDate >= start && opts.statusDate <= finish) out.push(`<line x1="${x(opts.statusDate)}" x2="${x(opts.statusDate)}" y1="12" y2="${H}" stroke="#16a34a" stroke-dasharray="3 3"/>`);
  out.push('</svg>');
  return out.join('');
}

export function buildScheduleReportHtml(params: {
  kinds: ReportKind[];
  projectTitle: string;
  settings: OfficeSettings;
  tasks: ConstructionTask[];
  schedule: ScheduleResult;
  progress: ProgressSummary | null;
  health: HealthCheck[];
  loading: ResourceLoading[];
  resources: ScheduleResource[];
  statusDate?: string;
  dir: 'rtl' | 'ltr';
  lang: 'ar' | 'fr' | 'en';
  L: ReportLabels;
}): string {
  const { schedule, tasks, L } = params;
  const name = (id: string) => tasks.find((t) => t.id === id)?.name || id;
  const row = (id: string) => schedule.tasks.get(id)!;
  const sections: string[] = [];
  const summaryRows = `<table class="kv"><tr><td>${esc(L.start)}</td><td>${schedule.projectStart}</td><td>${esc(L.finish)}</td><td>${schedule.projectFinish ?? '—'}</td><td>${esc(L.duration)}</td><td>${schedule.durationDays} ${esc(L.wd)}</td>${params.statusDate ? `<td>${esc(L.statusDate)}</td><td>${params.statusDate}</td>` : ''}</tr></table>`;
  sections.push(summaryRows);

  if (params.kinds.includes('gantt')) {
    sections.push(`<h2>${esc(L.gantt)}</h2>${ganttSvg(tasks, schedule, { statusDate: params.statusDate })}`);
    sections.push(
      `<table><thead><tr><th>WBS</th><th>${esc(L.task)}</th><th>${esc(L.duration)}</th><th>${esc(L.start)}</th><th>${esc(L.finish)}</th><th>${esc(L.float)}</th><th>${esc(L.responsible)}</th></tr></thead><tbody>${schedule.order
        .map((id) => {
          const s = row(id);
          const t = tasks.find((x) => x.id === id)!;
          return `<tr class="${s.isSummary ? 'sum' : s.critical ? 'crit' : ''}"><td>${s.wbs}</td><td style="padding-inline-start:${4 + s.level * 10}px">${esc(t.name)}</td><td class="n">${s.isMilestone ? '◆' : s.duration}</td><td>${s.es}</td><td>${s.ef}</td><td class="n">${s.totalFloat ?? '—'}</td><td>${esc(t.responsibleName || '')}</td></tr>`;
        })
        .join('')}</tbody></table>`
    );
  }
  if (params.kinds.includes('critical')) {
    sections.push(
      `<h2>${esc(L.critical)}</h2><table><thead><tr><th>WBS</th><th>${esc(L.task)}</th><th>${esc(L.start)}</th><th>${esc(L.finish)}</th><th>${esc(L.float)}</th><th>${esc(L.driver)}</th></tr></thead><tbody>${schedule.criticalPath
        .map((id) => {
          const s = row(id);
          return `<tr><td>${s.wbs}</td><td>${esc(name(id))}</td><td>${s.es}</td><td>${s.ef}</td><td class="n">${s.totalFloat}</td><td>${s.drivingPredecessorId && schedule.tasks.has(s.drivingPredecessorId) ? esc(name(s.drivingPredecessorId)) : s.drivingPredecessorId ? esc(s.drivingPredecessorId) : '—'}</td></tr>`;
        })
        .join('')}</tbody></table>`
    );
  }
  if (params.kinds.includes('progress')) {
    const p = params.progress;
    sections.push(
      p
        ? `<h2>${esc(L.progress)}</h2><table class="kv"><tr><td>${esc(L.planned)}</td><td>${n1(p.plannedPct)} %</td><td>${esc(L.actual)}</td><td>${p.actualPct === null ? esc(L.notMeasured) : n1(p.actualPct) + ' %'}</td><td>${esc(L.measuredShare)}</td><td>${n1(p.measuredShare * 100, 0)} %</td></tr></table>
<table><thead><tr><th>WBS</th><th>${esc(L.task)}</th><th>${esc(L.planned)} %</th><th>${esc(L.actual)} %</th><th>${esc(L.basis)}</th><th>${esc(L.quantities)}</th></tr></thead><tbody>${p.rows
            .map((r) => `<tr><td>${row(r.taskId).wbs}</td><td>${esc(name(r.taskId))}</td><td class="n">${n1(r.plannedPct)}</td><td class="n">${r.actualPct === null ? '—' : n1(r.actualPct)}</td><td>${esc(r.basis)}</td><td>${r.measured.map((m) => `${n1(m.executed, 2)} / ${n1(m.planned, 2)} ${esc(m.unit)}`).join('<br>')}</td></tr>`)
            .join('')}</tbody></table>`
        : `<h2>${esc(L.progress)}</h2><p>${esc(L.noStatusDate)}</p>`
    );
  }
  if (params.kinds.includes('variance')) {
    const p = params.progress;
    sections.push(
      `<h2>${esc(L.variance)}</h2>${p && p.finishVarianceDays != null ? `<p>${esc(L.projectFinishVariance)}: <b>${p.finishVarianceDays > 0 ? '+' : ''}${p.finishVarianceDays} ${esc(L.wd)}</b> (${esc(L.baseline)} ${p.baselineFinish} → ${p.forecastFinish})</p>` : `<p>${esc(L.noBaseline)}</p>`}
<table><thead><tr><th>WBS</th><th>${esc(L.task)}</th><th>${esc(L.baseline)} ${esc(L.start)}</th><th>${esc(L.baseline)} ${esc(L.finish)}</th><th>${esc(L.start)}</th><th>${esc(L.finish)}</th><th>Δ ${esc(L.start)}</th><th>Δ ${esc(L.finish)}</th></tr></thead><tbody>${(p?.rows || [])
        .filter((r) => tasks.find((t) => t.id === r.taskId)?.baselineFinish)
        .map((r) => {
          const t = tasks.find((x) => x.id === r.taskId)!;
          const s = row(r.taskId);
          return `<tr class="${(r.finishVariance || 0) > 0 ? 'late' : ''}"><td>${s.wbs}</td><td>${esc(t.name)}</td><td>${t.baselineStart}</td><td>${t.baselineFinish}</td><td>${s.es}</td><td>${s.ef}</td><td class="n">${r.startVariance ?? '—'}</td><td class="n">${r.finishVariance ?? '—'}</td></tr>`;
        })
        .join('')}</tbody></table>`
    );
  }
  if (params.kinds.includes('milestones')) {
    const ms = schedule.order.filter((id) => row(id).isMilestone);
    sections.push(
      `<h2>${esc(L.milestones)}</h2><table><thead><tr><th>WBS</th><th>${esc(L.task)}</th><th>${esc(L.baseline)}</th><th>${esc(L.forecast)}</th><th>${esc(L.actual)}</th><th>${esc(L.float)}</th></tr></thead><tbody>${ms
        .map((id) => {
          const t = tasks.find((x) => x.id === id)!;
          const s = row(id);
          return `<tr class="${s.critical ? 'crit' : ''}"><td>${s.wbs}</td><td>${esc(t.name)}</td><td>${t.baselineStart || '—'}</td><td>${s.es}</td><td>${t.actualStart || '—'}</td><td class="n">${s.totalFloat ?? '—'}</td></tr>`;
        })
        .join('') || `<tr><td colspan="6">—</td></tr>`}</tbody></table>`
    );
  }
  if (params.kinds.includes('resources')) {
    sections.push(
      `<h2>${esc(L.resources)}</h2><table><thead><tr><th>${esc(L.resource)}</th><th>${esc(L.type)}</th><th>${esc(L.capacity)}</th><th>${esc(L.peak)}</th><th>${esc(L.total)}</th><th>${esc(L.conflicts)}</th></tr></thead><tbody>${params.loading
        .map((l) => {
          const r = params.resources.find((x) => x.id === l.resourceId)!;
          return `<tr class="${l.conflicts.length ? 'late' : ''}"><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td class="n">${r.capacityPerDay ?? '∞'} ${esc(r.unit)}</td><td class="n">${n1(l.peak, 2)}</td><td class="n">${n1(l.total, 2)}</td><td>${l.conflicts.length ? `${l.conflicts.length} (${l.conflicts.slice(0, 4).join(', ')}${l.conflicts.length > 4 ? '…' : ''})` : '0'}</td></tr>`;
        })
        .join('') || `<tr><td colspan="6">—</td></tr>`}</tbody></table>`
    );
  }
  if (params.kinds.includes('health')) {
    sections.push(
      `<h2>${esc(L.health)}</h2><table><thead><tr><th>${esc(L.check)}</th><th>${esc(L.count)}</th><th>%</th><th>${esc(L.threshold)}</th><th>${esc(L.result)}</th></tr></thead><tbody>${params.health
        .map((h) => `<tr class="${h.status === 'fail' ? 'late' : ''}"><td>${esc(h.label[params.lang])}</td><td class="n">${h.count}/${h.total}</td><td class="n">${n1(h.pct)}</td><td>${h.threshold}</td><td>${h.status}</td></tr>`)
        .join('')}</tbody></table><p class="note">${esc(L.healthNote)}</p>`
    );
  }
  const s = params.settings;
  return `<!doctype html><html dir="${params.dir}" lang="${params.lang}"><head><meta charset="utf-8"><title>${esc(L.title)} — ${esc(params.projectTitle)}</title>
<style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,'Segoe UI',sans-serif;font-size:10px;color:#111}h1{font-size:16px;margin:0}h2{font-size:13px;margin:16px 0 6px;border-bottom:1px solid #999}
.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{border:1px solid #bbb;padding:3px 5px;text-align:start}th{background:#eee}
td.n{text-align:end;font-family:monospace}tr.sum td{font-weight:bold;background:#f8fafc}tr.crit td{color:#b91c1c}tr.late td{background:#fef2f2}table.kv td{border:none;padding:2px 8px}.note{color:#555;font-size:9px}svg{border:1px solid #ddd;margin:4px 0}</style></head><body>
<div class="hdr"><div><strong>${esc(s.officeName)}</strong><br>${esc(s.address)} ${esc(s.phone)}</div><div style="text-align:end"><h1>${esc(L.title)}</h1>${esc(params.projectTitle)}<br>${new Date().toISOString().slice(0, 10)}</div></div>
${sections.join('\n')}
<script>window.onload=function(){window.print()}</script></body></html>`;
}
