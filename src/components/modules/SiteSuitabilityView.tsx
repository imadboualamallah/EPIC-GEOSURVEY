/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { GisLayer, SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { evaluateSiteSuitability, FacilityKind, type UnifiedUrbanProjectSnapshot } from '../../utils/urbanEngine/index.ts';
import { MiniGeoMap } from '../gis/MiniGeoMap.tsx';

const KINDS: Array<{ id: FacilityKind; ar: string; fr: string; en: string }> = [
  { id: 'school', ar: 'مدرسة', fr: 'École', en: 'School' },
  { id: 'health', ar: 'مركز صحي', fr: 'Centre de santé', en: 'Health center' },
  { id: 'park', ar: 'حديقة', fr: 'Parc', en: 'Park' },
  { id: 'sports', ar: 'منشأة رياضية', fr: 'Équipement sportif', en: 'Sports' },
  { id: 'market', ar: 'سوق', fr: 'Marché', en: 'Market' },
  { id: 'public_service', ar: 'خدمة عمومية', fr: 'Service public', en: 'Public service' },
];

const VERDICT = {
  suitable: { color: '#16a34a', ar: 'ملائم', fr: 'Apte', en: 'Suitable' },
  conditional: { color: '#f59e0b', ar: 'ملائم بشروط', fr: 'Apte sous conditions', en: 'Conditionally suitable' },
  not_suitable: { color: '#dc2626', ar: 'غير ملائم', fr: 'Inapte', en: 'Not suitable' },
} as const;

const CRIT_LABEL: Record<string, { ar: string; fr: string; en: string }> = {
  area: { ar: 'المساحة', fr: 'Surface', en: 'Area' },
  road_access: { ar: 'الوصول', fr: 'Accès voirie', en: 'Road access' },
  existing_service: { ar: 'الخدمة القائمة', fr: 'Desserte existante', en: 'Existing service' },
  demand: { ar: 'الطلب', fr: 'Demande', en: 'Demand' },
  water_constraint: { ar: 'قيد المياه', fr: 'Contrainte eau', en: 'Water constraint' },
  slope: { ar: 'الانحدار', fr: 'Pente', en: 'Slope' },
};

export const SiteSuitabilityView: React.FC<{
  study: UrbanStudy;
  workspace: SavedEpicWorkspace | null;
  snapshot: UnifiedUrbanProjectSnapshot | null;
  gisLayers: GisLayer[];
  language: Language;
}> = ({ workspace, language }) => {
  const [kind, setKind] = useState<FacilityKind>('school');
  const [areaOverride, setAreaOverride] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const epic = workspace?.epicResult || null;

  const result = useMemo(
    () => evaluateSiteSuitability({ epic, kind, requiredAreaOverrideM2: areaOverride ? Number(areaOverride) : null }),
    [epic, kind, areaOverride]
  );

  if (result.status === 'no_data') {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm font-semibold text-slate-700" data-testid="suitability-no-data">
        {msg(language, 'لا توجد بيانات: شغّل تحليل EPIC على منطقة الدراسة أولاً.', 'Données indisponibles : lancez l’analyse EPIC sur la zone d’étude.', 'Data unavailable: run the EPIC analysis on the study area first.')}
      </div>
    );
  }

  const byId = new Map(result.cells.map((c) => [c.cellId, c]));
  const shapes = (epic?.cells || []).map((c) => {
    const r = byId.get(c.id);
    return {
      id: c.id,
      ring: (c.clipped || c.polygon) as [number, number][],
      fill: r ? VERDICT[r.verdict].color : '#e2e8f0',
      opacity: selected === c.id ? 0.95 : 0.55,
      stroke: selected === c.id ? '#0f172a' : '#ffffff',
      title: r ? `${VERDICT[r.verdict][language]} · ${(r.score * 100).toFixed(0)}%` : c.id,
    };
  });
  const top = result.cells.filter((c) => c.verdict !== 'not_suitable').slice(0, 12);
  const sel = selected ? byId.get(selected) : null;

  return (
    <div className="space-y-4" data-testid="suitability-view">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3 text-xs">
        <select value={kind} onChange={(e) => setKind(e.target.value as FacilityKind)} data-testid="suitability-kind" className="px-3 py-2 border border-slate-200 rounded-xl font-semibold">
          {KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k[language]}
            </option>
          ))}
        </select>
        <span className="text-slate-600">
          {msg(language, 'المساحة المطلوبة:', 'Surface requise :', 'Required area:')}{' '}
          <strong className="font-mono">{result.requiredAreaM2 !== null ? `${result.requiredAreaM2} m²` : msg(language, 'المعيار غير مهيأ', 'Norme non configurée', 'Standard not configured')}</strong>
          {result.requiredAreaRef && <span className="text-[10.5px] text-slate-400"> ({result.requiredAreaRef})</span>}
        </span>
        <input type="number" min="0" placeholder={msg(language, 'مساحة مخصصة م²', 'Surface perso. m²', 'Custom area m²')} value={areaOverride} onChange={(e) => setAreaOverride(e.target.value)} className="w-36 px-2 py-1.5 border border-slate-200 rounded-lg font-mono" />
        <span className="text-slate-600">
          {msg(language, 'نصف قطر الخدمة:', 'Rayon de desserte :', 'Service radius:')}{' '}
          <strong className="font-mono">{result.serviceRadiusM !== null ? `${result.serviceRadiusM} m` : '—'}</strong>
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3">
          <MiniGeoMap shapes={shapes} aoi={workspace?.aoiRing || null} height={440} onShapeClick={setSelected} />
          <div className="flex gap-3 mt-2 text-[11px]">
            {Object.entries(VERDICT).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="w-3 h-3 rounded-sm" style={{ background: v.color }} /> {v[language]} ({result.cells.filter((c) => c.verdict === k).length})
              </span>
            ))}
          </div>
        </div>
        <div className="xl:col-span-2 space-y-2">
          {sel && (
            <div className="p-3 rounded-xl border border-slate-300 bg-white text-xs space-y-1" data-testid="suitability-detail">
              <div className="font-bold" style={{ color: VERDICT[sel.verdict].color }}>
                {sel.cellId} — {VERDICT[sel.verdict][language]} ({(sel.score * 100).toFixed(0)}%)
              </div>
              {sel.criteria.map((c) => (
                <div key={c.id} className="flex justify-between gap-2">
                  <span className="font-semibold">{CRIT_LABEL[c.id][language]}</span>
                  <span className={`font-mono text-[10.5px] ${c.status === 'pass' ? 'text-emerald-700' : c.status === 'warn' ? 'text-amber-700' : c.status === 'fail' ? 'text-rose-700' : 'text-slate-400'}`}>
                    {c.status === 'not_evaluated' ? msg(language, 'غير مُقيّم', 'Non évalué', 'Not evaluated') : c.status} · {c.detail}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="text-[11px] font-bold text-slate-500 uppercase">{msg(language, 'أفضل المواقع المرشحة', 'Meilleurs sites candidats', 'Best candidate sites')}</div>
          {top.length === 0 && <div className="text-xs text-slate-500">{msg(language, 'لا يوجد موقع ملائم بالمعايير الحالية.', 'Aucun site apte selon les critères actuels.', 'No suitable site with the current criteria.')}</div>}
          {top.map((c) => (
            <button key={c.cellId} type="button" onClick={() => setSelected(c.cellId)} className="w-full text-start p-2 rounded-xl border border-slate-200 bg-white text-xs flex justify-between">
              <span className="font-mono">{c.cellId}</span>
              <span style={{ color: VERDICT[c.verdict].color }} className="font-bold">
                {VERDICT[c.verdict][language]} · {(c.score * 100).toFixed(0)}% · {Math.round(c.freeAreaM2)} m²
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
