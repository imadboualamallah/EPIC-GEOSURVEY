/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Editable WBS grid + Gantt (EPIC-GEOSURVEY original UI; workflow inspired by Open Planner Studio).
 *  - expand / collapse WBS summaries
 *  - drag a bar: moves a not-started task (soft "start no earlier than" constraint)
 *  - drag the bar's right edge: changes the duration (working days)
 *  - drag the round handle onto another bar: creates a finish-to-start link
 *  - critical path in red, baseline as a thin grey bar, status date line, dependency arrows
 * Dates come exclusively from the deterministic CPM engine.
 */

import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ConstructionTask } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ScheduleResult, taskDependencies, addCalendarDays, calendarDaysBetween, WorkCalendarEngine } from '../../utils/scheduling/index.ts';

export interface GanttEdit {
  kind: 'move' | 'resize' | 'link';
  taskId: string;
  newStart?: string;
  newFinish?: string;
  targetId?: string;
}

interface Props {
  tasks: ConstructionTask[];
  schedule: ScheduleResult;
  calendarFor: (t: ConstructionTask) => WorkCalendarEngine;
  statusDate?: string;
  selectedId: string | null;
  collapsed: Set<string>;
  dayWidth: number;
  language: Language;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
  onEdit: (e: GanttEdit) => void;
}

const ROW = 26;
const HEAD = 34;

export const ScheduleGantt: React.FC<Props> = ({ tasks, schedule, calendarFor, statusDate, selectedId, collapsed, dayWidth, language: L, onSelect, onOpen, onToggle, onEdit }) => {
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const visible = useMemo(() => {
    const out: string[] = [];
    const walk = (parent: string | null) => {
      for (const id of schedule.childrenOf.get(parent) || []) {
        out.push(id);
        if (!collapsed.has(id)) walk(id);
      }
    };
    walk(null);
    return out.filter((id) => schedule.tasks.has(id));
  }, [schedule, collapsed]);
  const rowOf = useMemo(() => new Map(visible.map((id, i) => [id, i])), [visible]);

  const range = useMemo(() => {
    let start = schedule.projectStart;
    let finish = schedule.projectFinish || schedule.projectStart;
    for (const t of tasks) {
      if (t.baselineStart && t.baselineStart < start) start = t.baselineStart;
      if (t.baselineFinish && t.baselineFinish > finish) finish = t.baselineFinish;
    }
    if (statusDate && statusDate > finish) finish = statusDate;
    return { start: addCalendarDays(start, -3), finish: addCalendarDays(finish, 14) };
  }, [schedule, tasks, statusDate]);
  const days = calendarDaysBetween(range.start, range.finish) + 1;
  const W = days * dayWidth;
  const H = HEAD + visible.length * ROW + 8;
  const x = (d: string) => calendarDaysBetween(range.start, d) * dayWidth;

  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<null | { kind: GanttEdit['kind']; id: string; x0: number; dx: number; y: number }>(null);

  const toSvgX = (clientX: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * W;
  };
  const toSvgY = (clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return ((clientY - r.top) / r.height) * H;
  };

  const begin = (e: React.PointerEvent, kind: GanttEdit['kind'], id: string) => {
    e.stopPropagation();
    try {
      svgRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer not capturable (synthetic / already released): drag still works via svg move events */
    }
    onSelect(id);
    setDrag({ kind, id, x0: toSvgX(e.clientX), dx: 0, y: toSvgY(e.clientY) });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag({ ...drag, dx: toSvgX(e.clientX) - drag.x0, y: toSvgY(e.clientY) });
  };
  const end = () => {
    if (!drag) return;
    const s = schedule.tasks.get(drag.id)!;
    const dd = Math.round(drag.dx / dayWidth);
    if (drag.kind === 'move' && dd !== 0) onEdit({ kind: 'move', taskId: drag.id, newStart: addCalendarDays(s.es, dd) });
    if (drag.kind === 'resize' && dd !== 0) onEdit({ kind: 'resize', taskId: drag.id, newFinish: addCalendarDays(s.ef, dd) });
    if (drag.kind === 'link') {
      const row = Math.floor((drag.y - HEAD) / ROW);
      const target = visible[row];
      if (target && target !== drag.id) onEdit({ kind: 'link', taskId: drag.id, targetId: target });
    }
    setDrag(null);
  };

  // month / week header
  const ticks: Array<{ d: string; label: string; major: boolean }> = [];
  for (let i = 0; i < days; i++) {
    const d = addCalendarDays(range.start, i);
    const dt = new Date(d + 'T00:00:00Z');
    if (dt.getUTCDate() === 1 || i === 0) ticks.push({ d, label: d.slice(0, 7), major: true });
    else if (dayWidth >= 14 && dt.getUTCDay() === 1) ticks.push({ d, label: d.slice(8), major: false });
  }
  const defaultCal = calendarFor({ calendarId: undefined } as ConstructionTask);

  return (
    <div className="@container flex border border-slate-200 rounded-xl overflow-hidden bg-white" data-testid="schedule-gantt">
      {/* Grid */}
      <div className="shrink-0 w-[45%] max-w-[460px] min-w-[200px] border-e border-slate-200 text-[11px]">
        <div className="flex items-center font-bold text-slate-500 bg-slate-50 border-b border-slate-200" style={{ height: HEAD }}>
          <div className="w-14 px-2">WBS</div>
          <div className="flex-1 px-1">{msg(L, 'النشاط', 'Activité', 'Activity')}</div>
          <div className="w-10 text-end px-1">{msg(L, 'مدة', 'Durée', 'Dur.')}</div>
          <div className="hidden @4xl:block w-[70px] px-1">{msg(L, 'بداية', 'Début', 'Start')}</div>
          <div className="hidden @4xl:block w-[70px] px-1">{msg(L, 'نهاية', 'Fin', 'Finish')}</div>
          <div className="hidden @2xl:block w-9 text-end px-1">TF</div>
        </div>
        {visible.map((id) => {
          const t = byId.get(id)!;
          const s = schedule.tasks.get(id)!;
          const hasKids = (schedule.childrenOf.get(id) || []).length > 0;
          return (
            <div
              key={id}
              data-testid={`grid-row-${t.code}`}
              onClick={() => onSelect(id)}
              onDoubleClick={() => onOpen(id)}
              className={`flex items-center border-b border-slate-100 cursor-pointer ${selectedId === id ? 'bg-blue-50' : 'hover:bg-slate-50'} ${s.critical && !s.isSummary ? 'text-rose-700' : 'text-slate-800'} ${s.isSummary ? 'font-bold' : ''}`}
              style={{ height: ROW }}
            >
              <div className="w-14 px-2 font-mono text-[10px] text-slate-500">{s.wbs}</div>
              <div className="flex-1 px-1 truncate flex items-center" style={{ paddingInlineStart: 4 + s.level * 12 }}>
                {hasKids ? (
                  <button type="button" onClick={(e) => { e.stopPropagation(); onToggle(id); }} className="me-0.5 text-slate-500" aria-label="toggle">
                    {collapsed.has(id) ? <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                ) : (
                  <span className="w-4" />
                )}
                <span className="truncate">{s.isMilestone ? '◆ ' : ''}{t.name}</span>
              </div>
              <div className="w-10 text-end px-1 font-mono">{s.isMilestone ? '0' : s.duration}</div>
              <div className="hidden @4xl:block w-[70px] px-1 font-mono text-[10px]">{s.es.slice(2)}</div>
              <div className="hidden @4xl:block w-[70px] px-1 font-mono text-[10px]">{s.ef.slice(2)}</div>
              <div className="hidden @2xl:block w-9 text-end px-1 font-mono">{s.totalFloat ?? '—'}</div>
            </div>
          );
        })}
      </div>

      {/* Gantt */}
      <div className="flex-1 min-w-0 overflow-x-auto" dir="ltr">
        <svg ref={svgRef} width={W} height={H} onPointerMove={move} onPointerUp={end} onPointerLeave={() => setDrag(null)} style={{ touchAction: 'none', userSelect: 'none' }}>
          {/* non-working day shading (default calendar) */}
          {dayWidth >= 8 &&
            Array.from({ length: days }, (_, i) => addCalendarDays(range.start, i))
              .filter((d) => !defaultCal.isWorkday(d))
              .map((d) => <rect key={d} x={x(d)} y={HEAD} width={dayWidth} height={H - HEAD} fill="#f1f5f9" />)}
          {ticks.map((tk) => (
            <g key={tk.d}>
              <line x1={x(tk.d)} x2={x(tk.d)} y1={tk.major ? 0 : 18} y2={H} stroke={tk.major ? '#cbd5e1' : '#eef2f7'} />
              <text x={x(tk.d) + 3} y={tk.major ? 12 : 30} fontSize={tk.major ? 10 : 9} fill="#64748b">
                {tk.label}
              </text>
            </g>
          ))}
          <line x1={0} x2={W} y1={HEAD} y2={HEAD} stroke="#e2e8f0" />
          {statusDate && <line x1={x(statusDate)} x2={x(statusDate)} y1={HEAD} y2={H} stroke="#16a34a" strokeWidth={1.5} strokeDasharray="4 3" />}

          {/* dependency arrows */}
          {visible.flatMap((id) => {
            const t = byId.get(id)!;
            return taskDependencies(t)
              .filter((d) => rowOf.has(d.predecessorId))
              .map((d) => {
                const p = schedule.tasks.get(d.predecessorId)!;
                const s = schedule.tasks.get(id)!;
                const y1 = HEAD + rowOf.get(d.predecessorId)! * ROW + ROW / 2;
                const y2 = HEAD + rowOf.get(id)! * ROW + ROW / 2;
                const fromX = d.type === 'SS' || d.type === 'SF' ? x(p.es) : x(p.ef) + (p.isMilestone ? 0 : dayWidth);
                const toX = d.type === 'FF' || d.type === 'SF' ? x(s.ef) + (s.isMilestone ? 0 : dayWidth) : x(s.es);
                const mid = Math.max(fromX + 6, d.type === 'FF' || d.type === 'SF' ? toX + 6 : fromX + 6);
                const path = d.type === 'FS' || d.type === 'SS' ? `M${fromX},${y1} H${Math.min(mid, toX - 4)} V${y2} H${toX}` : `M${fromX},${y1} H${mid} V${y2} H${toX}`;
                const crit = p.critical && s.critical;
                return <path key={`${d.predecessorId}-${id}-${d.type}`} d={path} fill="none" stroke={crit ? '#dc2626' : '#94a3b8'} strokeWidth={1} markerEnd={`url(#arr${crit ? 'c' : ''})`} />;
              });
          })}
          <defs>
            <marker id="arr" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#94a3b8" /></marker>
            <marker id="arrc" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#dc2626" /></marker>
          </defs>

          {visible.map((id, i) => {
            const t = byId.get(id)!;
            const s = schedule.tasks.get(id)!;
            const y = HEAD + i * ROW;
            const dragging = drag && drag.id === id;
            const dx = dragging && drag.kind === 'move' ? Math.round(drag.dx / dayWidth) * dayWidth : 0;
            const dw = dragging && drag.kind === 'resize' ? Math.round(drag.dx / dayWidth) * dayWidth : 0;
            const editable = !s.isSummary && !t.actualStart;
            const bx = x(s.es) + dx;
            const bw = Math.max(dayWidth * 0.5, x(s.ef) + dayWidth - x(s.es) + dw);
            return (
              <g key={id} onDoubleClick={() => onOpen(id)}>
                {selectedId === id && <rect x={0} y={y} width={W} height={ROW} fill="#eff6ff" opacity={0.6} />}
                {t.baselineStart && t.baselineFinish && !s.isSummary && (
                  <rect x={x(t.baselineStart)} y={y + ROW - 7} width={Math.max(3, x(t.baselineFinish) + dayWidth - x(t.baselineStart))} height={3} fill="#94a3b8" />
                )}
                {s.isSummary ? (
                  <path d={`M${x(s.es)},${y + 8} H${x(s.ef) + dayWidth} V${y + 16} L${x(s.ef) + dayWidth - 4},${y + 12} H${x(s.es) + 4} L${x(s.es)},${y + 16} Z`} fill="#334155" />
                ) : s.isMilestone ? (
                  <polygon
                    data-testid={`bar-${t.code}`}
                    points={`${bx},${y + 5} ${bx + 7},${y + 12} ${bx},${y + 19} ${bx - 7},${y + 12}`}
                    fill={s.critical ? '#dc2626' : '#7c3aed'}
                    onPointerDown={(e) => editable && begin(e, 'move', id)}
                    style={{ cursor: editable ? 'grab' : 'default' }}
                  />
                ) : (
                  <>
                    <rect
                      data-testid={`bar-${t.code}`}
                      x={bx}
                      y={y + 5}
                      width={bw}
                      height={ROW - 12}
                      rx={3}
                      fill={s.critical ? '#fecaca' : t.actualStart ? '#bbf7d0' : '#bfdbfe'}
                      stroke={s.critical ? '#dc2626' : t.actualStart ? '#16a34a' : '#2563eb'}
                      onPointerDown={(e) => editable && begin(e, 'move', id)}
                      style={{ cursor: editable ? 'grab' : 'default' }}
                    />
                    {editable && <rect x={bx + bw - 5} y={y + 5} width={6} height={ROW - 12} fill="transparent" style={{ cursor: 'ew-resize' }} onPointerDown={(e) => begin(e, 'resize', id)} />}
                  </>
                )}
                {!s.isSummary && (
                  <circle cx={x(s.ef) + (s.isMilestone ? 9 : dayWidth + 6)} cy={y + ROW / 2} r={4} fill="#fff" stroke="#64748b" style={{ cursor: 'crosshair' }} onPointerDown={(e) => begin(e, 'link', id)}>
                    <title>{msg(L, 'اسحب نحو نشاط لإنشاء علاقة FS', 'Glisser vers une activité pour créer un lien FS', 'Drag onto an activity to create an FS link')}</title>
                  </circle>
                )}
                {t.responsibleName && dayWidth >= 10 && !s.isSummary && (
                  <text x={x(s.ef) + dayWidth + 14} y={y + ROW / 2 + 3} fontSize={9} fill="#64748b">
                    {t.responsibleName}
                  </text>
                )}
              </g>
            );
          })}
          {drag?.kind === 'link' && (() => {
            const s = schedule.tasks.get(drag.id)!;
            const sx = x(s.ef) + dayWidth + 6;
            const sy = HEAD + (rowOf.get(drag.id) || 0) * ROW + ROW / 2;
            return <line x1={sx} y1={sy} x2={drag.x0 + drag.dx} y2={drag.y} stroke="#2563eb" strokeDasharray="4 3" />;
          })()}
        </svg>
      </div>
    </div>
  );
};
