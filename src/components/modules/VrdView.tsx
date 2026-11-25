/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * VRD study: networks (roads, stormwater, sewer, water, lighting), nodes with levels,
 * segments with dimensions, deterministic checks and BOQ generation.
 */

import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Save, Receipt, AlertTriangle, Upload } from 'lucide-react';
import type { QuantityTakeoffItem, UrbanStudy, VrdNetwork, VrdNetworkType, VrdNode, VrdSegment } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import type { AppTab } from '../../i18n/nav.ts';
import { msg } from '../../utils/validation.ts';
import { computeVrdNetwork, vrdNetworkToBoqItems } from '../../utils/vrdEngine.ts';

const TYPES: Array<{ id: VrdNetworkType; ar: string; fr: string; en: string; n?: number }> = [
  { id: 'road', ar: 'طريق', fr: 'Voirie', en: 'Road' },
  { id: 'stormwater', ar: 'صرف مياه الأمطار', fr: 'Eaux pluviales', en: 'Stormwater', n: 0.013 },
  { id: 'sewer', ar: 'صرف صحي', fr: 'Eaux usées', en: 'Sewer', n: 0.013 },
  { id: 'water', ar: 'مياه الشرب', fr: 'AEP', en: 'Water supply' },
  { id: 'lighting', ar: 'إنارة عمومية', fr: 'Éclairage public', en: 'Public lighting' },
  { id: 'other', ar: 'شبكة أخرى', fr: 'Autre réseau', en: 'Other network' },
];

const cell = 'w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] font-mono bg-white';
const numOrU = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
const f = (v: number | null | undefined, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d));

export const VrdView: React.FC<{
  projectId: string;
  study: UrbanStudy;
  networks: VrdNetwork[];
  boqItems: QuantityTakeoffItem[];
  language: Language;
  onSaveNetwork: (n: VrdNetwork) => Promise<void> | void;
  onDeleteNetwork: (id: string) => Promise<void> | void;
  onSaveBoqItems: (items: QuantityTakeoffItem[]) => Promise<void> | void;
  onNavigate: (t: AppTab) => void;
}> = ({ projectId, study, networks, boqItems, language, onSaveNetwork, onDeleteNetwork, onSaveBoqItems, onNavigate }) => {
  const [selectedId, setSelectedId] = useState<string | null>(networks[0]?.id || null);
  const [draft, setDraft] = useState<VrdNetwork | null>(null);
  const [newType, setNewType] = useState<VrdNetworkType>('road');
  const [pasteText, setPasteText] = useState('');

  const selected = draft && draft.id === selectedId ? draft : networks.find((n) => n.id === selectedId) || null;
  const summary = useMemo(() => (selected ? computeVrdNetwork(selected) : null), [selected]);
  const edit = (patch: Partial<VrdNetwork>) => selected && setDraft({ ...selected, ...patch });

  const createNetwork = async () => {
    const t = TYPES.find((x) => x.id === newType)!;
    const net: VrdNetwork = {
      id: `vrd_${Date.now()}`,
      projectId,
      studyId: study.id,
      type: newType,
      name: `${t[language]} ${networks.filter((n) => n.type === newType).length + 1}`,
      crs: study.crs,
      nodes: [],
      segments: [],
      updatedAt: new Date().toISOString(),
    };
    await onSaveNetwork(net);
    setSelectedId(net.id);
    setDraft(null);
  };

  const addNode = () => selected && edit({ nodes: [...selected.nodes, { id: `n_${Date.now()}`, label: `N${selected.nodes.length + 1}` }] });
  const setNode = (i: number, patch: Partial<VrdNode>) => selected && edit({ nodes: selected.nodes.map((n, k) => (k === i ? { ...n, ...patch } : n)) });
  const addSegment = () => {
    if (!selected || selected.nodes.length < 2) return;
    const last = selected.segments[selected.segments.length - 1];
    const fromIdx = last ? selected.nodes.findIndex((n) => n.id === last.toNodeId) : 0;
    const from = selected.nodes[Math.max(0, fromIdx)];
    const to = selected.nodes[Math.min(selected.nodes.length - 1, Math.max(0, fromIdx) + 1)];
    const t = TYPES.find((x) => x.id === selected.type)!;
    edit({ segments: [...selected.segments, { id: `s_${Date.now()}`, fromNodeId: from.id, toNodeId: to.id, manningN: t.n }] });
  };
  const setSeg = (i: number, patch: Partial<VrdSegment>) => selected && edit({ segments: selected.segments.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  const importNodes = () => {
    if (!selected) return;
    const nodes: VrdNode[] = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l, i) => {
        const p = l.split(/[;,\t ]+/);
        const v = (k: number) => (p[k] !== undefined && p[k] !== '' && Number.isFinite(Number(p[k])) ? Number(p[k]) : undefined);
        return { id: `n_${Date.now()}_${i}`, label: p[0] || `N${i + 1}`, x: v(1), y: v(2), groundZ: v(3), invertZ: v(4) };
      });
    const segments: VrdSegment[] = nodes.slice(1).map((n, i) => ({ id: `s_${Date.now()}_${i}`, fromNodeId: nodes[i].id, toNodeId: n.id, manningN: TYPES.find((x) => x.id === selected.type)?.n }));
    edit({ nodes, segments });
    setPasteText('');
  };

  const save = async () => {
    if (!draft) return;
    await onSaveNetwork({ ...draft, updatedAt: new Date().toISOString() });
    setDraft(null);
  };

  const generateBoq = async () => {
    if (!selected) return;
    const items = vrdNetworkToBoqItems(selected, projectId, study.id).map((it) => {
      const prev = boqItems.find((b) => b.id === it.id);
      const price = prev?.unitPriceDZD || 0;
      return { ...it, unitPriceDZD: price, totalDZD: Math.round(it.quantity * price * 100) / 100, executedQuantity: prev?.executedQuantity };
    });
    if (items.length) await onSaveBoqItems(items);
  };

  const isRoad = selected?.type === 'road';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-5" data-testid="vrd-view">
      <div className="space-y-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2">
          <div className="flex gap-1.5">
            <select value={newType} onChange={(e) => setNewType(e.target.value as VrdNetworkType)} className="flex-1 px-2 py-1.5 border border-slate-200 rounded-lg text-xs" data-testid="vrd-new-type">
              {TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t[language]}
                </option>
              ))}
            </select>
            <button type="button" onClick={createNetwork} className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white" data-testid="vrd-add-network" title={msg(language, 'شبكة جديدة', 'Nouveau réseau', 'New network')}>
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {networks.length === 0 && <p className="text-[11px] text-slate-500">{msg(language, 'لا توجد شبكات بعد.', 'Aucun réseau pour l’instant.', 'No networks yet.')}</p>}
          {networks.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                setSelectedId(n.id);
                setDraft(null);
              }}
              className={`w-full text-start px-3 py-2 rounded-xl text-xs border ${n.id === selectedId ? 'bg-blue-50 border-blue-300 font-bold' : 'border-slate-200'}`}
            >
              {n.name}
              <span className="block text-[10px] text-slate-500">
                {TYPES.find((t) => t.id === n.type)?.[language]} · {n.nodes.length} {msg(language, 'عقد', 'nœuds', 'nodes')} · {n.segments.length} {msg(language, 'مقاطع', 'tronçons', 'segments')}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="xl:col-span-3 space-y-4">
        {!selected ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">{msg(language, 'أنشئ شبكة أو اخترها.', 'Créez ou sélectionnez un réseau.', 'Create or select a network.')}</div>
        ) : (
          <>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-2">
              <input value={selected.name} onChange={(e) => edit({ name: e.target.value })} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm font-bold flex-1 min-w-[200px]" />
              {!isRoad && (
                <label className="text-[11px] flex items-center gap-1">
                  {msg(language, 'تدفق التصميم (ل/ث)', 'Débit de projet (L/s)', 'Design flow (L/s)')}
                  <input value={selected.designFlowLs ?? ''} onChange={(e) => edit({ designFlowLs: numOrU(e.target.value) })} className="w-20 px-2 py-1 border border-slate-200 rounded-lg font-mono" />
                </label>
              )}
              <button type="button" disabled={!draft} onClick={save} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold disabled:opacity-40" data-testid="vrd-save">
                <Save className="w-3.5 h-3.5" /> {msg(language, 'حفظ', 'Enregistrer', 'Save')}
              </button>
              <button type="button" disabled={!!draft} onClick={generateBoq} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-40" data-testid="vrd-generate-boq">
                <Receipt className="w-3.5 h-3.5" /> {msg(language, 'توليد بنود BOQ', 'Générer le métré', 'Generate BOQ')}
              </button>
              <button type="button" onClick={() => onNavigate('quantities')} className="text-xs font-semibold text-blue-700">
                BOQ →
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(msg(language, 'حذف الشبكة؟', 'Supprimer le réseau ?', 'Delete network?'))) {
                    onDeleteNetwork(selected.id);
                    setSelectedId(null);
                  }
                }}
                className="p-1.5 rounded-lg border border-rose-200 text-rose-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900">{msg(language, 'العقد (المنسوب بالمتر)', 'Nœuds (cotes en m)', 'Nodes (levels in m)')}</div>
                <button type="button" onClick={addNode} className="text-xs font-semibold text-blue-700 inline-flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> {msg(language, 'عقدة', 'Nœud', 'Node')}
                </button>
              </div>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-slate-500">
                    <th className="text-start">{msg(language, 'الرمز', 'Repère', 'Label')}</th>
                    <th>X</th>
                    <th>Y</th>
                    <th>{msg(language, 'منسوب الأرض', 'Cote TN', 'Ground Z')}</th>
                    <th>{isRoad ? msg(language, 'منسوب المحور', 'Cote axe', 'Axis Z') : msg(language, 'منسوب القاع', 'Cote fil d’eau', 'Invert Z')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.nodes.map((n, i) => (
                    <tr key={n.id}>
                      <td><input className={cell} value={n.label} onChange={(e) => setNode(i, { label: e.target.value })} /></td>
                      <td><input className={cell} value={n.x ?? ''} onChange={(e) => setNode(i, { x: numOrU(e.target.value) })} /></td>
                      <td><input className={cell} value={n.y ?? ''} onChange={(e) => setNode(i, { y: numOrU(e.target.value) })} /></td>
                      <td><input className={cell} value={n.groundZ ?? ''} onChange={(e) => setNode(i, { groundZ: numOrU(e.target.value) })} /></td>
                      <td><input className={cell} value={n.invertZ ?? ''} onChange={(e) => setNode(i, { invertZ: numOrU(e.target.value) })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <details className="text-[11px]">
                <summary className="cursor-pointer text-blue-700 font-semibold inline-flex items-center gap-1">
                  <Upload className="w-3 h-3" /> {msg(language, 'لصق عقد: رمز;X;Y;أرض;قاع (يستبدل الشبكة)', 'Coller des nœuds : repère;X;Y;TN;FE (remplace le réseau)', 'Paste nodes: label;X;Y;ground;invert (replaces network)')}
                </summary>
                <textarea rows={4} value={pasteText} onChange={(e) => setPasteText(e.target.value)} className={`${cell} mt-1`} />
                <button type="button" onClick={importNodes} className="mt-1 px-2 py-1 rounded bg-slate-900 text-white">
                  OK
                </button>
              </details>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900">{msg(language, 'المقاطع', 'Tronçons', 'Segments')}</div>
                <button type="button" onClick={addSegment} disabled={selected.nodes.length < 2} className="text-xs font-semibold text-blue-700 inline-flex items-center gap-1 disabled:opacity-40">
                  <Plus className="w-3.5 h-3.5" /> {msg(language, 'مقطع', 'Tronçon', 'Segment')}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="text-slate-500">
                      <th>{msg(language, 'من', 'De', 'From')}</th>
                      <th>{msg(language, 'إلى', 'À', 'To')}</th>
                      <th>L (m)</th>
                      {isRoad ? (
                        <>
                          <th>{msg(language, 'عرض الطريق', 'Larg. chaussée', 'Carriageway w.')} (m)</th>
                          <th>{msg(language, 'سمك الرصف', 'Ép. corps', 'Pavement th.')} (m)</th>
                        </>
                      ) : (
                        <>
                          <th>Ø (mm)</th>
                          <th>n</th>
                          <th>{msg(language, 'عرض الخندق', 'Larg. tranchée', 'Trench w.')} (m)</th>
                        </>
                      )}
                      <th className="text-end">{msg(language, 'الميل', 'Pente', 'Slope')} %</th>
                      {isRoad ? <th className="text-end">m² / m³</th> : <th className="text-end">Q (L/s) / V (m/s)</th>}
                      {!isRoad && <th className="text-end">{msg(language, 'الغطاء', 'Couverture', 'Cover')} (m)</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {selected.segments.map((s, i) => {
                      const r = summary?.segments.find((x) => x.segmentId === s.id);
                      const sel = (val: string, on: (v: string) => void) => (
                        <select className={cell} value={val} onChange={(e) => on(e.target.value)}>
                          {selected.nodes.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.label}
                            </option>
                          ))}
                        </select>
                      );
                      return (
                        <React.Fragment key={s.id}>
                          <tr>
                            <td>{sel(s.fromNodeId, (v) => setSeg(i, { fromNodeId: v }))}</td>
                            <td>{sel(s.toNodeId, (v) => setSeg(i, { toNodeId: v }))}</td>
                            <td><input className={cell} placeholder={r?.lengthM ? f(r.lengthM) : 'auto'} value={s.lengthM ?? ''} onChange={(e) => setSeg(i, { lengthM: numOrU(e.target.value) })} /></td>
                            {isRoad ? (
                              <>
                                <td><input className={cell} value={s.carriagewayWidthM ?? ''} onChange={(e) => setSeg(i, { carriagewayWidthM: numOrU(e.target.value) })} /></td>
                                <td><input className={cell} value={s.pavementThicknessM ?? ''} onChange={(e) => setSeg(i, { pavementThicknessM: numOrU(e.target.value) })} /></td>
                              </>
                            ) : (
                              <>
                                <td><input className={cell} value={s.diameterMm ?? ''} onChange={(e) => setSeg(i, { diameterMm: numOrU(e.target.value) })} /></td>
                                <td><input className={cell} value={s.manningN ?? ''} onChange={(e) => setSeg(i, { manningN: numOrU(e.target.value) })} /></td>
                                <td><input className={cell} value={s.trenchWidthM ?? ''} onChange={(e) => setSeg(i, { trenchWidthM: numOrU(e.target.value) })} /></td>
                              </>
                            )}
                            <td className="text-end font-mono">{f(r?.slopePct, 3)}</td>
                            {isRoad ? (
                              <td className="text-end font-mono">{f(r?.carriagewayAreaM2, 1)} / {f(r?.pavementVolumeM3, 1)}</td>
                            ) : (
                              <td className="text-end font-mono">{f(r?.capacityLs, 1)} / {f(r?.velocityMs, 2)}</td>
                            )}
                            {!isRoad && <td className="text-end font-mono">{f(r?.coverFromM)} → {f(r?.coverToM)}</td>}
                          </tr>
                          {r && r.issues.length > 0 && (
                            <tr>
                              <td colSpan={9} className="text-[10.5px] text-amber-800 pb-1">
                                <AlertTriangle className="w-3 h-3 inline" /> {r.issues.join(' · ')}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {summary && (
                <div className="pt-2 border-t border-slate-100 text-[11px] font-mono text-slate-700 flex flex-wrap gap-4">
                  <span>L = {f(summary.totalLengthM, 1)} m</span>
                  {Object.entries(summary.lengthByDiameter).map(([d, L]) => (
                    <span key={d}>
                      {d}: {f(L, 1)} m
                    </span>
                  ))}
                  {summary.totalExcavationM3 !== null && <span>{msg(language, 'حفر', 'Déblai', 'Excavation')}: {f(summary.totalExcavationM3, 1)} m³</span>}
                  {summary.totalCarriagewayM2 !== null && <span>{msg(language, 'طريق', 'Chaussée', 'Carriageway')}: {f(summary.totalCarriagewayM2, 1)} m²</span>}
                  {summary.totalPavementM3 !== null && <span>{msg(language, 'جسم الطريق', 'Corps', 'Pavement')}: {f(summary.totalPavementM3, 1)} m³</span>}
                  {summary.errors > 0 && <span className="text-rose-700">{summary.errors} {msg(language, 'خطأ', 'erreur(s)', 'error(s)')}</span>}
                </div>
              )}
              {!isRoad && <p className="text-[10.5px] text-slate-500">Q = (1/n)·A·R^(2/3)·S^(1/2) — Manning, {msg(language, 'جريان ممتلئ', 'section pleine', 'full-flow')}.</p>}
            </div>
            <p className="text-[11px] text-slate-500">
              {msg(
                language,
                'المخططات (مقاطع طولية للطرق والشبكات) تُستخرج من وحدة الطبوغرافيا عبر المقاطع على النموذج الرقمي.',
                'Les profils en long / travers des voies se calculent dans Topographie sur le MNT.',
                'Road / network long and cross profiles are computed in Topography on the DEM.'
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
