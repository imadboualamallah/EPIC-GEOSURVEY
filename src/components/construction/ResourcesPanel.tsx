/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Schedule resources (manpower / equipment / materials), daily loading histogram,
 * over-allocation and serial levelling proposals (applied only after user confirmation).
 */

import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Scale, Check, Undo2 } from 'lucide-react';
import type { ConstructionTask, Equipment, ScheduleResource, ScheduleResourceType, Staff } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import type { ResourceLoading, LevellingResult } from '../../utils/scheduling/index.ts';

const cell = 'w-full px-2 py-1 border border-slate-200 rounded-lg text-[11px] bg-white';

export const ResourcesPanel: React.FC<{
  resources: ScheduleResource[];
  loading: ResourceLoading[];
  tasks: ConstructionTask[];
  staff: Staff[];
  equipment: Equipment[];
  language: Language;
  onSaveResources: (r: ScheduleResource[]) => void;
  onLevel: () => LevellingResult;
  onApplyLevelling: (p: LevellingResult['proposals']) => void;
  onClearLevelling: () => void;
}> = ({ resources, loading, tasks, staff, equipment, language: L, onSaveResources, onLevel, onApplyLevelling, onClearLevelling }) => {
  const [sel, setSel] = useState<string | null>(resources[0]?.id || null);
  const [lv, setLv] = useState<LevellingResult | null>(null);
  const typeLabel: Record<ScheduleResourceType, string> = {
    manpower: msg(L, 'يد عاملة', 'Main-d’œuvre', 'Manpower'),
    equipment: msg(L, 'عتاد', 'Matériel', 'Equipment'),
    material: msg(L, 'مواد', 'Matériaux', 'Materials'),
  };
  const update = (id: string, patch: Partial<ScheduleResource>) => onSaveResources(resources.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = (type: ScheduleResourceType) => {
    const r: ScheduleResource = { id: `res_${Date.now()}`, type, name: typeLabel[type], unit: type === 'material' ? 'm³' : type === 'manpower' ? msg(L, 'عامل', 'pers.', 'pers.') : 'u' };
    onSaveResources([...resources, r]);
    setSel(r.id);
  };
  const levelledCount = tasks.filter((t) => t.levelledStart).length;
  const l = loading.find((x) => x.resourceId === sel);
  const r = resources.find((x) => x.id === sel);
  const hist = useMemo(() => {
    if (!l || !l.daily.size) return null;
    const days = [...l.daily.keys()].sort();
    const max = Math.max(l.peak, r?.capacityPerDay ?? 0, 1);
    const W = Math.max(300, days.length * 10);
    return { days, max, W };
  }, [l, r]);

  return (
    <div className="space-y-4" data-testid="resources-panel">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap gap-2">
          {(['manpower', 'equipment', 'material'] as ScheduleResourceType[]).map((t) => (
            <button key={t} type="button" data-testid={`res-add-${t}`} onClick={() => add(t)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" /> {typeLabel[t]}
            </button>
          ))}
          <div className="ms-auto flex gap-2">
            <button type="button" data-testid="res-level" onClick={() => setLv(onLevel())} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold">
              <Scale className="w-3.5 h-3.5" /> {msg(L, 'تسوية الموارد', 'Niveler les ressources', 'Level resources')}
            </button>
            {levelledCount > 0 && (
              <button type="button" onClick={onClearLevelling} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold">
                <Undo2 className="w-3.5 h-3.5" /> {msg(L, 'إلغاء التسوية', 'Annuler le nivellement', 'Clear levelling')} ({levelledCount})
              </button>
            )}
          </div>
        </div>
        {lv && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1" data-testid="levelling-result">
            {lv.proposals.length === 0 ? (
              <div>{msg(L, 'لا توجد تعارضات قابلة للتسوية.', 'Aucun conflit à niveler.', 'No conflicts to level.')}</div>
            ) : (
              <>
                {lv.proposals.map((p) => (
                  <div key={p.taskId} className="font-mono">
                    {tasks.find((t) => t.id === p.taskId)?.code} {tasks.find((t) => t.id === p.taskId)?.name}: {p.from} → {p.to}
                  </div>
                ))}
                <div>
                  {msg(L, 'نهاية المشروع:', 'Fin du projet :', 'Project finish:')} {lv.originalFinish} → <b>{lv.levelledFinish}</b>
                </div>
                <button type="button" data-testid="res-apply-level" onClick={() => { onApplyLevelling(lv.proposals); setLv(null); }} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 text-white font-bold">
                  <Check className="w-3.5 h-3.5" /> {msg(L, 'تطبيق', 'Appliquer', 'Apply')}
                </button>
              </>
            )}
            {lv.unresolved.length > 0 && <div className="text-amber-800">{msg(L, 'غير قابل للحل (طلب يتجاوز السعة):', 'Non résolu (demande > capacité) :', 'Unresolved (demand > capacity):')} {lv.unresolved.map((id) => tasks.find((t) => t.id === id)?.code).join(', ')}</div>}
          </div>
        )}
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-slate-500 border-b border-slate-200">
              <th className="text-start py-1">{msg(L, 'النوع', 'Type', 'Type')}</th>
              <th className="text-start">{msg(L, 'الاسم', 'Nom', 'Name')}</th>
              <th className="text-start">{msg(L, 'الوحدة', 'Unité', 'Unit')}</th>
              <th className="text-start">{msg(L, 'السعة/يوم', 'Capacité/j', 'Capacity/day')}</th>
              <th className="text-start">{msg(L, 'سجل المكتب', 'Fiche cabinet', 'Office record')}</th>
              <th className="text-end">{msg(L, 'الذروة', 'Pic', 'Peak')}</th>
              <th className="text-end">{msg(L, 'تعارضات', 'Conflits', 'Conflicts')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {resources.map((res) => {
              const ld = loading.find((x) => x.resourceId === res.id);
              return (
                <tr key={res.id} onClick={() => setSel(res.id)} className={`border-b border-slate-50 ${sel === res.id ? 'bg-blue-50' : ''}`}>
                  <td className="py-1">{typeLabel[res.type]}</td>
                  <td><input className={cell} value={res.name} onChange={(e) => update(res.id, { name: e.target.value })} /></td>
                  <td><input className={`${cell} w-20`} value={res.unit} onChange={(e) => update(res.id, { unit: e.target.value })} /></td>
                  <td><input type="number" min="0" step="any" className={`${cell} w-24`} value={res.capacityPerDay ?? ''} placeholder="∞" onChange={(e) => update(res.id, { capacityPerDay: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /></td>
                  <td>
                    {res.type === 'manpower' ? (
                      <select className={cell} value={res.staffId || ''} onChange={(e) => update(res.id, { staffId: e.target.value || undefined })}>
                        <option value="">—</option>
                        {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    ) : res.type === 'equipment' ? (
                      <select className={cell} value={res.equipmentId || ''} onChange={(e) => update(res.id, { equipmentId: e.target.value || undefined })}>
                        <option value="">—</option>
                        {equipment.map((q) => <option key={q.id} value={q.id}>{q.name} {q.model}</option>)}
                      </select>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="text-end font-mono">{ld ? ld.peak.toFixed(1) : '0'}</td>
                  <td className={`text-end font-mono ${ld?.conflicts.length ? 'text-rose-700 font-bold' : ''}`}>{ld?.conflicts.length ?? 0}</td>
                  <td className="text-end">
                    <button type="button" onClick={(e) => { e.stopPropagation(); if (window.confirm(msg(L, 'حذف المورد وتعييناته؟', 'Supprimer la ressource et ses affectations ?', 'Delete the resource and its assignments?'))) onSaveResources(resources.filter((x) => x.id !== res.id)); }} className="text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!resources.length && <p className="text-xs text-slate-500">{msg(L, 'لا توجد موارد.', 'Aucune ressource.', 'No resources.')}</p>}
      </div>

      {r && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-bold mb-2">
            {msg(L, 'حمل المورد اليومي:', 'Charge journalière :', 'Daily loading:')} {r.name} ({r.unit})
          </div>
          {!hist ? (
            <p className="text-xs text-slate-500">{msg(L, 'لا توجد تعيينات لهذا المورد.', 'Aucune affectation pour cette ressource.', 'No assignments for this resource.')}</p>
          ) : (
            <div className="overflow-x-auto" dir="ltr">
              <svg width={hist.W} height={140} data-testid="resource-histogram">
                {hist.days.map((d, i) => {
                  const v = l!.daily.get(d)!;
                  const h = (v / hist.max) * 110;
                  const over = r.capacityPerDay != null && v > r.capacityPerDay;
                  return (
                    <g key={d}>
                      <rect x={i * 10} y={120 - h} width={8} height={h} fill={over ? '#dc2626' : '#3b82f6'}>
                        <title>{`${d}: ${v}`}</title>
                      </rect>
                      {i % 7 === 0 && <text x={i * 10} y={135} fontSize={8} fill="#64748b">{d.slice(5)}</text>}
                    </g>
                  );
                })}
                {r.capacityPerDay != null && <line x1={0} x2={hist.W} y1={120 - (r.capacityPerDay / hist.max) * 110} y2={120 - (r.capacityPerDay / hist.max) * 110} stroke="#16a34a" strokeDasharray="4 3" />}
              </svg>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
