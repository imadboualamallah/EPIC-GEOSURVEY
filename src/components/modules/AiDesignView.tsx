/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * AI-assisted design:
 *   intent + site + diagnosis + programme → (AI) structured brief → user edits brief
 *   → parametric geometry engine → validation → editable masterplan → GeoJSON / DXF.
 * Without a configured AI engine the brief is entered/edited manually; geometry is always deterministic.
 */

import React, { useMemo, useState } from 'react';
import { Sparkles, Play, Save, Trash2, Download, Loader2, AlertTriangle } from 'lucide-react';
import type { DesignBrief, DesignScenarioKind, DesignScenarioRecord, SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  DESIGN_PRESETS,
  generateLayout,
  recomputeUseShares,
  designToDxf,
  computeAnalysisUtmCrs,
  reprojectWgs84ToProjected,
  runSpatialDiagnosis,
  type UnifiedUrbanProjectSnapshot,
} from '../../utils/urbanEngine/index.ts';
import { requestAi, parseJsonFromAi } from '../../services/aiService.ts';
import { MiniGeoMap } from '../gis/MiniGeoMap.tsx';
import { AiAssistPanel } from './AiAssistPanel.tsx';

const USE_COLOR: Record<string, string> = { residential: '#fde68a', green: '#86efac', facility: '#93c5fd' };
const NEXT_USE: Record<string, string> = { residential: 'green', green: 'facility', facility: 'residential' };

const field = 'w-full px-2 py-1 border border-slate-200 rounded-lg text-xs font-mono';

export const AiDesignView: React.FC<{
  study: UrbanStudy;
  projectId: string;
  workspace: SavedEpicWorkspace | null;
  snapshot: UnifiedUrbanProjectSnapshot | null;
  scenarios: DesignScenarioRecord[];
  language: Language;
  onSaveScenario: (s: DesignScenarioRecord) => Promise<void> | void;
  onDeleteScenario: (id: string) => Promise<void> | void;
}> = ({ study, projectId, workspace, snapshot, scenarios, language: L, onSaveScenario, onDeleteScenario }) => {
  const aoi = workspace?.aoiRing || null;
  const [brief, setBrief] = useState<DesignBrief>({ intent: '', source: 'user', ...DESIGN_PRESETS.balanced });
  const [current, setCurrent] = useState<DesignScenarioRecord | null>(null);
  const [aiState, setAiState] = useState<'idle' | 'busy' | 'not_configured' | 'error'>('idle');
  const [aiNote, setAiNote] = useState('');
  const [error, setError] = useState('');

  const diagnosis = useMemo(() => runSpatialDiagnosis({ epic: workspace?.epicResult, programming: snapshot?.programming.populationReference ? snapshot.programming : null }), [workspace, snapshot]);
  const aiContext = useMemo(
    () => ({
      study: { title: study.title, type: study.studyType, areaHa: study.grossAreaHa, population: study.targetPopulation },
      aoiAreaM2: current?.metrics.aoiAreaM2,
      diagnosis: diagnosis.findings.map((f) => ({ kind: f.kind, label: f.label.en, value: f.value })),
      dataGaps: diagnosis.dataGaps.map((g) => g.label.en),
      programme: snapshot?.programming.populationReference
        ? { population: snapshot.programming.populationReference, unitsToCreate: snapshot.programming.totals.unitsToCreate, landNeededHa: snapshot.programming.totals.totalSurfaceNeededHa }
        : null,
    }),
    [study, diagnosis, snapshot, current]
  );

  const proposeWithAi = async () => {
    setAiState('busy');
    const r = await requestAi('design_brief', L, aiContext, brief.intent);
    if (!r.ok) {
      setAiState(r.code === 'ENGINE_NOT_CONFIGURED' ? 'not_configured' : 'error');
      setAiNote(r.error);
      return;
    }
    const j = parseJsonFromAi<Partial<DesignBrief> & { rationale?: string }>(r.text);
    if (!j) {
      setAiState('error');
      setAiNote('AI answer is not valid JSON');
      return;
    }
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const sc: DesignScenarioKind = j.scenario === 'compact' || j.scenario === 'green' ? j.scenario : 'balanced';
    const base = DESIGN_PRESETS[sc];
    setBrief({
      intent: typeof j.intent === 'string' ? j.intent : brief.intent,
      scenario: sc,
      roadSharePct: num(j.roadSharePct, base.roadSharePct),
      greenSharePct: num(j.greenSharePct, base.greenSharePct),
      facilitySharePct: num(j.facilitySharePct, base.facilitySharePct),
      blockWidthM: num(j.blockWidthM, base.blockWidthM),
      blockDepthM: num(j.blockDepthM, base.blockDepthM),
      streetWidthM: num(j.streetWidthM, base.streetWidthM),
      setbackM: num(j.setbackM, base.setbackM),
      levels: Math.round(num(j.levels, base.levels)),
      coverageRatio: num(j.coverageRatio, base.coverageRatio),
      parcelsPerBlock: Math.round(num(j.parcelsPerBlock, base.parcelsPerBlock)),
      source: 'ai',
      aiModel: r.model,
    });
    setAiNote(j.rationale || '');
    setAiState('idle');
  };

  const generate = (b: DesignBrief, name: string): DesignScenarioRecord | null => {
    if (!aoi) return null;
    const res = generateLayout({ aoi, brief: b, existing: workspace?.rawCollection || null });
    if (!res.ok) {
      setError(res.error || 'Generation failed');
      return null;
    }
    setError('');
    return { id: `des_${Date.now()}_${b.scenario}`, projectId, studyId: study.id, name, brief: b, geojson: res.geojson, metrics: res.metrics, checks: res.checks, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  };

  const generateThree = async () => {
    for (const k of ['compact', 'balanced', 'green'] as DesignScenarioKind[]) {
      const rec = generate({ ...brief, ...DESIGN_PRESETS[k], intent: brief.intent, source: 'user' }, `${k} — ${new Date().toISOString().slice(0, 10)}`);
      if (rec) await onSaveScenario(rec);
    }
  };

  const cycleUse = (featureId: string) => {
    if (!current) return;
    const blockId = featureId.startsWith('blk_') ? featureId : null;
    if (!blockId) return;
    const features = current.geojson.features.map((f) => {
      if (f.properties.id === blockId) return { ...f, properties: { ...f.properties, use: NEXT_USE[f.properties.use] } };
      return f;
    });
    const newUse = features.find((f) => f.properties.id === blockId)?.properties.use;
    // parcels/buildings of a block only exist for residential use
    const cleaned = newUse === 'residential' ? features : features.filter((f) => f.properties.block !== blockId && !(String(f.properties.id).startsWith(`bld_${blockId.slice(4)}_`)));
    const shares = recomputeUseShares({ features: cleaned }, current.metrics.aoiAreaM2);
    setCurrent({ ...current, geojson: { type: 'FeatureCollection', features: cleaned }, metrics: { ...current.metrics, ...shares, edited: 1 }, updatedAt: new Date().toISOString() });
  };

  const download = (content: string, name: string, type: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
  };
  const exportDxf = () => {
    if (!current || !aoi) return;
    const c = aoi[0];
    const utm = computeAnalysisUtmCrs(c[0], c[1]);
    download(designToDxf(current.geojson, (lon, lat) => reprojectWgs84ToProjected([lon, lat], utm) as [number, number]), `${current.name.replace(/[^\w-]+/g, '_')}_${utm.replace(':', '')}.dxf`, 'application/dxf');
  };

  const shapes = (current?.geojson.features || []).map((f: any) => {
    const k = f.properties.kind;
    if (k === 'street') return { id: f.properties.id, line: f.geometry.coordinates, stroke: '#64748b', opacity: 0.8 };
    return {
      id: f.properties.id,
      ring: f.geometry.coordinates[0],
      fill: k === 'building' ? '#78716c' : k === 'parcel' ? '#fef3c7' : USE_COLOR[f.properties.use] || '#e2e8f0',
      stroke: k === 'parcel' ? '#d97706' : '#ffffff',
      opacity: k === 'building' ? 0.9 : 0.75,
      title: `${k} · ${f.properties.use || ''}`,
    };
  });

  const num = (k: keyof DesignBrief, label: string, step = '1') => (
    <label className="text-[11px] text-slate-600">
      {label}
      <input type="number" step={step} className={field} value={brief[k] as number} onChange={(e) => setBrief({ ...brief, [k]: Number(e.target.value) || 0, source: 'user' })} />
    </label>
  );

  if (!aoi) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm font-semibold text-slate-700" data-testid="design-no-aoi">
        {msg(L, 'ارسم منطقة الدراسة (AOI) في تحليل EPIC أولاً.', 'Dessinez d’abord la zone d’étude (AOI) dans l’analyse EPIC.', 'Draw the study area (AOI) in EPIC Analysis first.')}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-5" data-testid="ai-design-view">
      <div className="xl:col-span-2 space-y-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="text-xs font-bold text-slate-900">{msg(L, '1. ملخص التصميم (Brief)', '1. Programme de conception (brief)', '1. Design brief')}</div>
          <textarea rows={2} value={brief.intent} onChange={(e) => setBrief({ ...brief, intent: e.target.value })} placeholder={msg(L, 'الهدف: مثال حي سكني متوسط الكثافة مع حديقة مركزية…', 'Intention : ex. quartier de densité moyenne avec parc central…', 'Intent: e.g. medium-density neighbourhood with a central park…')} className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs" />
          <div className="flex flex-wrap gap-1.5">
            {(['compact', 'balanced', 'green'] as DesignScenarioKind[]).map((k) => (
              <button key={k} type="button" onClick={() => setBrief({ ...brief, ...DESIGN_PRESETS[k], source: 'user' })} className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${brief.scenario === k ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200'}`}>
                {k === 'compact' ? msg(L, 'متراص', 'Compact', 'Compact') : k === 'balanced' ? msg(L, 'متوازن', 'Équilibré', 'Balanced') : msg(L, 'أخضر / كثافة منخفضة', 'Vert / faible densité', 'Green / low density')}
              </button>
            ))}
            <button type="button" onClick={proposeWithAi} disabled={aiState === 'busy'} data-testid="design-ai-brief" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-violet-600 text-white disabled:opacity-50">
              {aiState === 'busy' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />} {msg(L, 'اقتراح AI', 'Proposition AI', 'AI proposal')}
            </button>
          </div>
          {aiState === 'not_configured' && <div className="text-[11px] text-amber-800 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {msg(L, 'محرك AI غير مهيأ: عدّل المعايير يدوياً.', 'Moteur AI non configuré : ajustez les paramètres manuellement.', 'AI engine not configured: adjust parameters manually.')}</div>}
          {aiState === 'error' && <div className="text-[11px] text-rose-700">{aiNote}</div>}
          {brief.source === 'ai' && aiNote && <div className="text-[11px] text-violet-900 bg-violet-50 p-2 rounded-lg">AI ({brief.aiModel}): {aiNote}</div>}
          <div className="grid grid-cols-3 gap-2">
            {num('roadSharePct', msg(L, 'الطرق %', 'Voirie %', 'Roads %'))}
            {num('greenSharePct', msg(L, 'الخضراء %', 'Verts %', 'Green %'))}
            {num('facilitySharePct', msg(L, 'التجهيزات %', 'Équip. %', 'Facilities %'))}
            {num('blockWidthM', msg(L, 'عرض الجزيرة م', 'Larg. îlot m', 'Block width m'))}
            {num('blockDepthM', msg(L, 'عمق الجزيرة م', 'Prof. îlot m', 'Block depth m'))}
            {num('streetWidthM', msg(L, 'عرض الشارع م', 'Larg. rue m', 'Street width m'))}
            {num('setbackM', msg(L, 'الارتداد م', 'Recul m', 'Setback m'), '0.5')}
            {num('levels', msg(L, 'الطوابق', 'Niveaux', 'Levels'))}
            {num('coverageRatio', 'CES', '0.05')}
            {num('parcelsPerBlock', msg(L, 'قطع/جزيرة', 'Lots/îlot', 'Parcels/block'))}
          </div>
          <div className="flex gap-2">
            <button type="button" data-testid="design-generate" onClick={() => setCurrent(generate(brief, `${brief.scenario} — ${new Date().toISOString().slice(0, 10)}`))} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">
              <Play className="w-3.5 h-3.5" /> {msg(L, 'توليد الهندسة', 'Générer la géométrie', 'Generate geometry')}
            </button>
            <button type="button" onClick={generateThree} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold">
              {msg(L, '3 سيناريوهات', '3 scénarios', '3 scenarios')}
            </button>
          </div>
          {error && <div className="text-[11px] text-rose-700" data-testid="design-error">{error}</div>}
        </div>

        {current && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs" data-testid="design-checks">
            <div className="font-bold">{msg(L, '2. التحقق والتقييم', '2. Validation & évaluation', '2. Validation & evaluation')}</div>
            <div className="grid grid-cols-2 gap-1 font-mono text-[11px]">
              {Object.entries(current.metrics).filter(([k]) => k !== 'edited').map(([k, v]) => (
                <div key={k} className="flex justify-between"><span className="text-slate-500">{k}</span><span>{v}</span></div>
              ))}
            </div>
            {current.checks.map((c) => (
              <div key={c.id} className="flex justify-between text-[11px]">
                <span>{c.label}</span>
                <span className={c.status === 'pass' ? 'text-emerald-700' : c.status === 'warn' ? 'text-amber-700' : c.status === 'fail' ? 'text-rose-700' : 'text-slate-400'}>
                  {c.status} · {c.value}{c.target ? ` / ${c.target}` : ''}
                </span>
              </div>
            ))}
            {current.metrics.edited ? <p className="text-[10.5px] text-amber-800">{msg(L, 'تم تعديل الاستعمالات يدوياً: تُعاد حساب النسب فقط.', 'Usages modifiés manuellement : seules les parts sont recalculées.', 'Uses edited manually: only shares are recomputed.')}</p> : null}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => onSaveScenario(current)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold"><Save className="w-3.5 h-3.5" /> {msg(L, 'حفظ', 'Enregistrer', 'Save')}</button>
              <button type="button" onClick={() => download(JSON.stringify(current.geojson), `${current.name.replace(/[^\w-]+/g, '_')}.geojson`, 'application/geo+json')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 font-bold"><Download className="w-3.5 h-3.5" /> GeoJSON</button>
              <button type="button" onClick={exportDxf} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 font-bold"><Download className="w-3.5 h-3.5" /> DXF</button>
            </div>
          </div>
        )}

        {scenarios.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-1 text-xs">
            <div className="font-bold">{msg(L, 'السيناريوهات المحفوظة', 'Scénarios enregistrés', 'Saved scenarios')}</div>
            <table className="w-full text-[11px] font-mono">
              <thead><tr className="text-slate-500"><th className="text-start">{msg(L, 'الاسم', 'Nom', 'Name')}</th><th className="text-end">FAR</th><th className="text-end">{msg(L, 'خضراء', 'Verts', 'Green')}%</th><th className="text-end">{msg(L, 'قطع', 'Lots', 'Parcels')}</th><th /></tr></thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 cursor-pointer hover:bg-slate-50" onClick={() => setCurrent(s)}>
                    <td>{s.name}</td>
                    <td className="text-end">{s.metrics.far}</td>
                    <td className="text-end">{s.metrics.greenSharePct}</td>
                    <td className="text-end">{s.metrics.residentialParcels}</td>
                    <td className="text-end"><button type="button" onClick={(e) => { e.stopPropagation(); onDeleteScenario(s.id); }} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="xl:col-span-3 space-y-3">
        <MiniGeoMap shapes={shapes} aoi={aoi} height={480} onShapeClick={cycleUse} />
        <p className="text-[11px] text-slate-500">{msg(L, 'انقر على جزيرة لتغيير استعمالها (سكن ← خضراء ← تجهيز).', 'Cliquez sur un îlot pour changer son usage (habitat → vert → équipement).', 'Click a block to change its use (residential → green → facility).')}</p>
        {current && <AiAssistPanel language={L} context={{ scenario: current.name, brief: current.brief, metrics: current.metrics, checks: current.checks, diagnosis: aiContext.diagnosis }} />}
      </div>
    </div>
  );
};
