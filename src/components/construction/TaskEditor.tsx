/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Task editor: identity, WBS parent, duration/milestone, calendar, constraint, responsible party
 * (office client/contractor), dependencies (FS/SS/FF/SF + lag), resources, BOQ links, actual dates.
 */

import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import type { Client, ConstructionTask, DependencyType, QuantityTakeoffItem, ScheduleResource, WorkCalendar } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { taskDependencies } from '../../utils/scheduling/index.ts';

const cell = 'w-full px-2 py-1 border border-slate-200 rounded-lg text-[11px] bg-white';
const lbl = 'block text-[10.5px] font-semibold text-slate-500 mb-0.5';

export const TaskEditor: React.FC<{
  task: ConstructionTask;
  tasks: ConstructionTask[];
  isSummary: boolean;
  calendars: WorkCalendar[];
  resources: ScheduleResource[];
  boqItems: QuantityTakeoffItem[];
  clients: Client[];
  language: Language;
  error?: string;
  onSave: (t: ConstructionTask) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({ task, tasks, isSummary, calendars, resources, boqItems, clients, language: L, error, onSave, onDelete, onClose }) => {
  const [d, setD] = useState<ConstructionTask>({ ...task, dependencies: taskDependencies(task) });
  useEffect(() => setD({ ...task, dependencies: taskDependencies(task) }), [task]);
  const deps = d.dependencies || [];
  const descendants = new Set<string>();
  const collect = (id: string) => tasks.filter((t) => t.parentId === id).forEach((c) => (descendants.add(c.id), collect(c.id)));
  collect(task.id);
  const candidates = tasks.filter((t) => t.id !== task.id && !descendants.has(t.id));
  const leafCandidates = candidates.filter((t) => !tasks.some((x) => x.parentId === t.id));

  return (
    <div className="bg-white rounded-2xl border border-blue-300 p-4 space-y-3 text-xs" data-testid="task-editor">
      <div className="flex items-center justify-between">
        <div className="font-bold text-slate-900">{msg(L, 'تعديل النشاط', 'Modifier l’activité', 'Edit activity')}</div>
        <button type="button" onClick={onClose} aria-label="close"><X className="w-4 h-4" /></button>
      </div>
      {error && <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{error}</div>}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
        <label><span className={lbl}>{msg(L, 'الرمز', 'Code', 'Code')}</span><input className={cell} value={d.code} onChange={(e) => setD({ ...d, code: e.target.value })} /></label>
        <label className="md:col-span-3"><span className={lbl}>{msg(L, 'الاسم', 'Nom', 'Name')}</span><input className={cell} data-testid="task-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
        <label className="md:col-span-2"><span className={lbl}>{msg(L, 'الأب (WBS)', 'Parent (WBS)', 'Parent (WBS)')}</span>
          <select className={cell} value={d.parentId || ''} onChange={(e) => setD({ ...d, parentId: e.target.value || undefined })}>
            <option value="">—</option>
            {candidates.filter((t) => !t.isMilestone).map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}
          </select>
        </label>
        <label className="md:col-span-6"><span className={lbl}>{msg(L, 'الوصف', 'Description', 'Description')}</span><input className={cell} value={d.description || ''} onChange={(e) => setD({ ...d, description: e.target.value || undefined })} /></label>
        {!isSummary && (
          <>
            <label><span className={lbl}>{msg(L, 'المدة (أيام عمل)', 'Durée (j ouvrés)', 'Duration (work days)')}</span><input type="number" min="0" className={cell} data-testid="task-duration" disabled={d.isMilestone} value={d.isMilestone ? 0 : d.durationDays} onChange={(e) => setD({ ...d, durationDays: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
            <label className="flex items-center gap-1 mt-4"><input type="checkbox" checked={!!d.isMilestone} onChange={(e) => setD({ ...d, isMilestone: e.target.checked, durationDays: e.target.checked ? 0 : Math.max(1, d.durationDays) })} /> {msg(L, 'مرحلة', 'Jalon', 'Milestone')}</label>
            <label><span className={lbl}>{msg(L, 'التقويم', 'Calendrier', 'Calendar')}</span>
              <select className={cell} value={d.calendarId || ''} onChange={(e) => setD({ ...d, calendarId: e.target.value || undefined })}>
                <option value="">{msg(L, 'افتراضي المشروع', 'Défaut projet', 'Project default')}</option>
                {calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label><span className={lbl}>{msg(L, 'لا يبدأ قبل', 'Pas avant le', 'Start no earlier than')}</span><input type="date" className={cell} value={d.plannedStartConstraint || ''} onChange={(e) => setD({ ...d, plannedStartConstraint: e.target.value || undefined })} /></label>
            <label><span className={lbl}>{msg(L, 'بداية فعلية', 'Début réel', 'Actual start')}</span><input type="date" className={cell} value={d.actualStart || ''} onChange={(e) => setD({ ...d, actualStart: e.target.value || undefined, status: e.target.value ? (d.actualFinish ? 'completed' : 'in_progress') : 'not_started' })} /></label>
            <label><span className={lbl}>{msg(L, 'نهاية فعلية', 'Fin réelle', 'Actual finish')}</span><input type="date" className={cell} value={d.actualFinish || ''} onChange={(e) => setD({ ...d, actualFinish: e.target.value || undefined, status: e.target.value ? 'completed' : d.actualStart ? 'in_progress' : 'not_started' })} /></label>
            {d.actualStart && !d.actualFinish && (
              <label><span className={lbl}>{msg(L, 'المدة المتبقية', 'Reste à faire (j)', 'Remaining (days)')}</span><input type="number" min="0" className={cell} value={d.remainingDurationDays ?? ''} placeholder="auto" onChange={(e) => setD({ ...d, remainingDurationDays: e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value))) })} /></label>
            )}
          </>
        )}
        <label className="md:col-span-2"><span className={lbl}>{msg(L, 'الجهة المسؤولة (مقاول)', 'Responsable (entreprise)', 'Responsible (contractor)')}</span>
          <select className={cell} value={d.responsibleClientId || ''} onChange={(e) => { const c = clients.find((x) => x.id === e.target.value); setD({ ...d, responsibleClientId: e.target.value || undefined, responsibleName: c ? c.name : d.responsibleName }); }}>
            <option value="">—</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="md:col-span-2"><span className={lbl}>{msg(L, 'أو اسم حر', 'ou nom libre', 'or free text')}</span><input className={cell} value={d.responsibleName || ''} onChange={(e) => setD({ ...d, responsibleName: e.target.value || undefined })} /></label>
      </div>

      {!isSummary && (
        <>
          <div className="space-y-1">
            <div className="font-semibold text-slate-700">{msg(L, 'العلاقات السابقة', 'Prédécesseurs', 'Predecessors')}</div>
            {deps.map((dep, i) => (
              <div key={i} className="flex gap-1.5 items-center">
                <select className={cell} value={dep.predecessorId} onChange={(e) => setD({ ...d, dependencies: deps.map((x, k) => (k === i ? { ...x, predecessorId: e.target.value } : x)) })}>
                  {leafCandidates.map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}
                </select>
                <select className={`${cell} w-16`} value={dep.type} onChange={(e) => setD({ ...d, dependencies: deps.map((x, k) => (k === i ? { ...x, type: e.target.value as DependencyType } : x)) })}>
                  {(['FS', 'SS', 'FF', 'SF'] as DependencyType[]).map((t) => <option key={t}>{t}</option>)}
                </select>
                <input type="number" className={`${cell} w-16`} title="lag" value={dep.lagDays} onChange={(e) => setD({ ...d, dependencies: deps.map((x, k) => (k === i ? { ...x, lagDays: Math.round(Number(e.target.value) || 0) } : x)) })} />
                <select className={`${cell} w-28`} value={dep.lagUnit || 'WORKTIME'} onChange={(e) => setD({ ...d, dependencies: deps.map((x, k) => (k === i ? { ...x, lagUnit: e.target.value as 'WORKTIME' | 'ELAPSEDTIME' } : x)) })}>
                  <option value="WORKTIME">{msg(L, 'أيام عمل', 'j ouvrés', 'work days')}</option>
                  <option value="ELAPSEDTIME">{msg(L, 'أيام تقويمية', 'j calendaires', 'calendar days')}</option>
                </select>
                <button type="button" onClick={() => setD({ ...d, dependencies: deps.filter((_, k) => k !== i) })} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            <button type="button" disabled={!leafCandidates.length} onClick={() => setD({ ...d, dependencies: [...deps, { predecessorId: leafCandidates[0].id, type: 'FS', lagDays: 0 }] })} className="inline-flex items-center gap-1 text-blue-700 font-semibold disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" /> {msg(L, 'علاقة', 'Lien', 'Link')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="font-semibold text-slate-700">{msg(L, 'الموارد (وحدة/يوم عمل)', 'Ressources (unités/jour)', 'Resources (units/work day)')}</div>
              {(d.resourceAssignments || []).map((a, i) => (
                <div key={i} className="flex gap-1.5 items-center">
                  <select className={cell} value={a.resourceId} onChange={(e) => setD({ ...d, resourceAssignments: d.resourceAssignments!.map((x, k) => (k === i ? { ...x, resourceId: e.target.value } : x)) })}>
                    {resources.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.unit})</option>)}
                  </select>
                  <input type="number" min="0" step="any" className={`${cell} w-20`} value={a.unitsPerDay} onChange={(e) => setD({ ...d, resourceAssignments: d.resourceAssignments!.map((x, k) => (k === i ? { ...x, unitsPerDay: Math.max(0, Number(e.target.value) || 0) } : x)) })} />
                  <button type="button" onClick={() => setD({ ...d, resourceAssignments: d.resourceAssignments!.filter((_, k) => k !== i) })} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <button type="button" disabled={!resources.length} onClick={() => setD({ ...d, resourceAssignments: [...(d.resourceAssignments || []), { resourceId: resources[0].id, unitsPerDay: 1 }] })} className="inline-flex items-center gap-1 text-blue-700 font-semibold disabled:opacity-40">
                <Plus className="w-3.5 h-3.5" /> {msg(L, 'مورد', 'Ressource', 'Resource')}
              </button>
              {!resources.length && <span className="ms-2 text-slate-400">{msg(L, 'عرّف الموارد في تبويب الموارد.', 'Définissez les ressources dans l’onglet Ressources.', 'Define resources in the Resources tab.')}</span>}
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">{msg(L, 'بنود BOQ لقياس التقدم', 'Lignes de métré (avancement)', 'BOQ lines measuring progress')}</span>
              <select multiple className={`${cell} h-20 mt-1`} value={d.boqItemIds} onChange={(e) => setD({ ...d, boqItemIds: Array.from(e.target.selectedOptions).map((o) => o.value) })}>
                {boqItems.map((b) => <option key={b.id} value={b.id}>{b.itemCode} — {b.description} ({b.quantity} {b.unit})</option>)}
              </select>
            </label>
          </div>
        </>
      )}

      <div className="flex justify-between pt-1">
        <button type="button" onClick={() => onDelete(task.id)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-semibold">
          <Trash2 className="w-3.5 h-3.5" /> {msg(L, 'حذف', 'Supprimer', 'Delete')}
        </button>
        <button type="button" data-testid="task-save" onClick={() => d.name.trim() && onSave({ ...d, predecessorIds: [] })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">
          <Save className="w-3.5 h-3.5" /> {msg(L, 'حفظ', 'Enregistrer', 'Save')}
        </button>
      </div>
    </div>
  );
};
