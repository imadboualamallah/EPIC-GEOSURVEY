/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Urban diagnosis: deterministic findings computed from EPIC indicators,
 * programming results and the standards database. Each finding is located on the map.
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Info, MapPinned, Download } from 'lucide-react';
import type { SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import type { AppTab } from '../../i18n/nav.ts';
import { msg } from '../../utils/validation.ts';
import { runSpatialDiagnosis, type UnifiedUrbanProjectSnapshot } from '../../utils/urbanEngine/index.ts';
import { MiniGeoMap } from '../gis/MiniGeoMap.tsx';
import { AiAssistPanel } from './AiAssistPanel.tsx';

const SEV_STYLE: Record<string, string> = {
  high: 'bg-rose-50 border-rose-200 text-rose-900',
  medium: 'bg-amber-50 border-amber-200 text-amber-900',
  low: 'bg-slate-50 border-slate-200 text-slate-800',
};

export const DiagnosisView: React.FC<{
  study: UrbanStudy;
  snapshot: UnifiedUrbanProjectSnapshot | null;
  workspace: SavedEpicWorkspace | null;
  language: Language;
  onNavigate: (t: AppTab) => void;
}> = ({ study, snapshot, workspace, language, onNavigate }) => {
  const [selected, setSelected] = useState<string | null>(null);
  const [coverageThreshold, setCoverageThreshold] = useState<string>('');

  const epic = workspace?.epicResult || null;
  const programming = snapshot && snapshot.programming.populationReference > 0 ? snapshot.programming : null;
  const result = useMemo(
    () =>
      runSpatialDiagnosis({
        epic,
        programming,
        denseCoverageThreshold: coverageThreshold ? Number(coverageThreshold) / 100 : null,
      }),
    [epic, programming, coverageThreshold]
  );

  const highlighted = new Set(result.findings.find((f) => f.id === selected)?.cellIds || []);
  const shapes = (epic?.cells || []).map((c) => ({
    id: c.id,
    ring: (c.clipped || c.polygon) as [number, number][],
    fill: highlighted.size ? (highlighted.has(c.id) ? '#dc2626' : '#e2e8f0') : (c.ind.bld_count ?? 0) > 0 ? '#94a3b8' : '#e2e8f0',
    opacity: highlighted.has(c.id) ? 0.85 : 0.6,
    title: `${c.id} · ${c.ind.bld_count ?? 0} bld`,
  }));

  const exportCsv = () => {
    const rows = [['severity', 'kind', 'finding', 'metric', 'value', 'threshold', 'standard', 'cells']];
    for (const f of result.findings) rows.push([f.severity, f.kind, f.label[language], f.metric, f.value, f.threshold || '', f.standardRef || '', f.cellIds.join(' ')]);
    for (const g of result.dataGaps) rows.push(['data_gap', 'data_gap', g.label[language], '', '', '', '', '']);
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `diagnosis_${study.reference}.csv`;
    a.click();
  };

  if (result.status === 'no_data') {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3" data-testid="diagnosis-no-data">
        <p className="text-sm font-semibold text-slate-700">{msg(language, 'لا توجد بيانات: شغّل تحليل EPIC أولاً.', 'Données indisponibles : lancez d’abord l’analyse EPIC.', 'Data unavailable: run the EPIC analysis first.')}</p>
        <button type="button" onClick={() => onNavigate('epic_analysis')} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">
          {msg(language, 'فتح تحليل EPIC', 'Ouvrir l’analyse EPIC', 'Open EPIC analysis')}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-5" data-testid="diagnosis-view">
      <div className="xl:col-span-2 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs text-slate-600">
            {result.builtCells}/{result.totalCells} {msg(language, 'خلايا مبنية', 'cellules bâties', 'built cells')}
          </div>
          <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-slate-600">
          {msg(language, 'عتبة نسبة الإشغال (٪، اختياري):', 'Seuil d’emprise (%, optionnel) :', 'Coverage threshold (%, optional):')}
          <input type="number" min="0" max="100" value={coverageThreshold} onChange={(e) => setCoverageThreshold(e.target.value)} className="w-20 px-2 py-1 border border-slate-200 rounded-lg font-mono" />
        </label>

        {result.findings.length === 0 && (
          <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-600">{msg(language, 'لا توجد ملاحظات بناءً على البيانات المتوفرة.', 'Aucun constat à partir des données disponibles.', 'No findings from the available data.')}</div>
        )}
        {result.findings.map((f) => (
          <button
            key={f.id}
            type="button"
            data-testid={`finding-${f.id}`}
            onClick={() => setSelected(selected === f.id ? null : f.id)}
            className={`w-full text-start p-3 rounded-xl border text-xs space-y-1 ${SEV_STYLE[f.severity]} ${selected === f.id ? 'ring-2 ring-blue-500' : ''}`}
          >
            <div className="font-bold flex items-center gap-1.5">
              {f.cellIds.length > 0 && <MapPinned className="w-3.5 h-3.5 shrink-0" />}
              {f.label[language]}
            </div>
            <div className="text-[10.5px] font-mono opacity-80">
              {f.metric}
              {f.threshold ? ` ${f.threshold}` : ''}
              {f.standardRef ? ` · ${f.standardRef}` : ''}
            </div>
          </button>
        ))}

        {result.dataGaps.length > 0 && (
          <div className="p-3 rounded-xl border border-blue-200 bg-blue-50 space-y-1" data-testid="diagnosis-data-gaps">
            <div className="text-[11px] font-bold text-blue-900 flex items-center gap-1">
              <Info className="w-3.5 h-3.5" /> {msg(language, 'بيانات ناقصة (لا تُفسَّر كعجز)', 'Données manquantes (non interprétées comme déficit)', 'Missing data (not read as deficits)')}
            </div>
            {result.dataGaps.map((g) => (
              <div key={g.id} className="text-[11px] text-blue-900">
                • {g.label[language]}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="xl:col-span-3 space-y-2">
        <MiniGeoMap shapes={shapes} aoi={workspace?.aoiRing || null} height={460} />
        <AiAssistPanel
          language={language}
          context={{ study: { title: study.title, type: study.studyType }, findings: result.findings.map((f) => ({ kind: f.kind, severity: f.severity, label: f.label.en, metric: f.metric, value: f.value, threshold: f.threshold, standard: f.standardRef, cells: f.cellIds.length })), dataGaps: result.dataGaps.map((g) => g.label.en), builtCells: result.builtCells, totalCells: result.totalCells }}
        />
        {!programming && (
          <p className="text-[11px] text-amber-800 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            {msg(language, 'عجز التجهيزات غير محسوب: أدخل عدد السكان في البرمجة.', 'Déficits d’équipements non calculés : renseignez la population dans la programmation.', 'Facility deficits not computed: enter the population in Programming.')}
          </p>
        )}
      </div>
    </div>
  );
};
