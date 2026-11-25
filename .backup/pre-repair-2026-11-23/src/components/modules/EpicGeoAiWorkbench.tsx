/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  EpicAnalysisConfig,
  EpicAnalysisCell,
  EpicAnalysisResult,
  EpicBuiltUpClass,
  EpicDataSourceMode,
  EpicGeoCollection,
  EpicIndicatorKey,
  EpicSpectralStatus,
  UnifiedDataLayerSnapshot,
  UrbanDiagnosisSummary,
  UrbanStudy,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  EPIC_CLASSES,
  EPIC_INDICATORS,
  buildEpicBuildingsGeoJson,
  buildEpicCellsCsv,
  buildEpicCellsGeoJson,
  buildEpicMetricsJson,
  buildRegionalPythonPipelineSpec,
  exportGeoJsonCollection,
  fetchLiveOverpass,
  parseUserGeoData,
  querySentinel2Stac,
} from '../../utils/urbanEngine/index.ts';
import {
  Cpu,
  Download,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Satellite,
  ShieldCheck,
  Terminal,
  Upload,
  AlertTriangle,
  GitCompare,
  BarChart3,
  Grid,
} from 'lucide-react';

export type EpicMapLayerMode = 'class' | 'confidence' | 'indicator' | 'change' | 'labels';

interface EpicGeoAiWorkbenchProps {
  study: UrbanStudy | null;
  epicAnalysis?: EpicAnalysisResult;
  urbanDiagnosis?: UrbanDiagnosisSummary;
  dataLayer?: UnifiedDataLayerSnapshot;
  language: Language;
  mapOverlayVisible: boolean;
  onToggleMapOverlay: (v: boolean) => void;
  mapLayerMode: EpicMapLayerMode;
  onChangeMapLayerMode: (m: EpicMapLayerMode) => void;
  selectedIndicator: EpicIndicatorKey;
  onChangeSelectedIndicator: (k: EpicIndicatorKey) => void;
  onSaveStudy?: (study: UrbanStudy) => Promise<void> | void;
  onSetEpicLiveOverride?: (
    override: {
      studyId: string;
      aoiRing: [number, number][];
      data: EpicGeoCollection;
      baselineData?: EpicGeoCollection | null;
      spectralStatus?: EpicSpectralStatus;
    } | null
  ) => void;
}

type WorkbenchTab = 'overview' | 'indicators' | 'validation' | 'quality' | 'change' | 'exports_py';

export function epicCellFillColor(
  cell: EpicAnalysisCell,
  mode: EpicMapLayerMode,
  indicatorKey: EpicIndicatorKey,
  indicatorStats?: { min: number; max: number } | null
): string {
  if (mode === 'class') {
    if (cell.pred === 'High') return '#b91c1c';
    if (cell.pred === 'Medium') return '#d97706';
    return '#15803d';
  }
  if (mode === 'confidence') {
    if (cell.prob >= 0.75) return '#0f766e';
    if (cell.prob >= 0.5) return '#2563eb';
    return '#dc2626';
  }
  if (mode === 'change') {
    const t = cell.change?.type;
    if (t === 'new_development') return '#7c3aed';
    if (t === 'intensified') return '#dc2626';
    if (t === 'declined') return '#0284c7';
    return '#64748b';
  }
  if (mode === 'labels') {
    const lbl = cell.manualLabel || cell.seedLabel;
    if (lbl === 'High') return '#991b1b';
    if (lbl === 'Medium') return '#b45309';
    if (lbl === 'Low') return '#166534';
    return '#cbd5e1';
  }
  // Numeric indicator choropleth
  const val = cell.ind[indicatorKey];
  if (val === null || !isFinite(val)) return '#94a3b8';
  const min = indicatorStats?.min ?? 0;
  const max = indicatorStats?.max ?? 1;
  const ratio = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
  if (ratio > 0.75) return '#1e3a8a';
  if (ratio > 0.5) return '#2563eb';
  if (ratio > 0.25) return '#38bdf8';
  return '#dbeafe';
}

export const EpicGeoAiWorkbench: React.FC<EpicGeoAiWorkbenchProps> = ({
  study,
  epicAnalysis,
  urbanDiagnosis,
  dataLayer,
  language,
  mapOverlayVisible,
  onToggleMapOverlay,
  mapLayerMode,
  onChangeMapLayerMode,
  selectedIndicator,
  onChangeSelectedIndicator,
  onSaveStudy,
  onSetEpicLiveOverride,
}) => {
  const [subTab, setSubTab] = useState<WorkbenchTab>('overview');
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [isFetchingLive, setIsFetchingLive] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>('');
  const [uploadedPrimary, setUploadedPrimary] = useState<EpicGeoCollection | null>(null);
  const [uploadedBaseline, setUploadedBaseline] = useState<EpicGeoCollection | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [pendingManualLabels, setPendingManualLabels] = useState<Record<string, EpicBuiltUpClass> | null>(null);
  const [optimisticCfg, setOptimisticCfg] = useState<{ studyId: string; cfg: EpicAnalysisConfig } | null>(null);

  const studyPersistedCfg: EpicAnalysisConfig = useMemo(
    () =>
      study?.dssState?.epicConfig || {
        sourceMode: 'study_layers',
        cellSize: (study?.grossAreaHa || 45) < 250 ? 100 : 250,
        enableChangeDetection: false,
        baselineDate: '2018-01-01',
        enableSpectralQuery: false,
        manualLabels: {},
      },
    [study?.dssState?.epicConfig, study?.grossAreaHa]
  );

  const currentCfg: EpicAnalysisConfig = useMemo(
    () =>
      optimisticCfg && study && optimisticCfg.studyId === study.id
        ? optimisticCfg.cfg
        : studyPersistedCfg,
    [optimisticCfg, study, studyPersistedCfg]
  );

  const latestCfgRef = useRef<EpicAnalysisConfig>(currentCfg);
  latestCfgRef.current = currentCfg;

  useEffect(() => {
    if (
      optimisticCfg &&
      study &&
      optimisticCfg.studyId === study.id &&
      study.dssState?.epicConfig &&
      JSON.stringify(study.dssState.epicConfig) === JSON.stringify(optimisticCfg.cfg)
    ) {
      setOptimisticCfg(null);
    } else if (optimisticCfg && study && optimisticCfg.studyId !== study.id) {
      setOptimisticCfg(null);
    }
  }, [optimisticCfg, study]);

  const manualLabels = pendingManualLabels ?? currentCfg.manualLabels ?? {};

  const selectedCell = useMemo(() => {
    if (!epicAnalysis?.cells.length) return null;
    if (selectedCellId) {
      return epicAnalysis.cells.find((c) => c.id === selectedCellId) || epicAnalysis.cells[0];
    }
    return epicAnalysis.cells[0];
  }, [epicAnalysis, selectedCellId]);

  const pythonSpec = useMemo(
    () =>
      buildRegionalPythonPipelineSpec({
        studyRef: study?.reference || 'POS-DZ',
        cellSize: currentCfg.cellSize,
        baselineDate: currentCfg.enableChangeDetection ? currentCfg.baselineDate : undefined,
        useOverture: true,
        useSentinel2: currentCfg.enableSpectralQuery,
      }),
    [study?.reference, currentCfg]
  );

  const persistEpicConfig = async (patch: Partial<EpicAnalysisConfig>) => {
    if (!study || !onSaveStudy) return;
    const nextCfg: EpicAnalysisConfig = { ...latestCfgRef.current, ...patch };
    latestCfgRef.current = nextCfg;
    setOptimisticCfg({ studyId: study.id, cfg: nextCfg });
    await onSaveStudy({
      ...study,
      dssState: {
        ...(study.dssState || {}),
        epicConfig: nextCfg,
      },
      updatedAt: new Date().toISOString().split('T')[0],
    });
  };

  const handleRunSourceAction = async () => {
    if (!study || !epicAnalysis) return;
    const aoiRing = epicAnalysis.aoiGeoJson.geometry.coordinates[0];

    if (currentCfg.sourceMode === 'study_layers' || currentCfg.sourceMode === 'sample_city') {
      onSetEpicLiveOverride?.(null);
      setLiveStatus('');
      return;
    }

    if (currentCfg.sourceMode === 'uploaded_files') {
      if (!uploadedPrimary) {
        setLiveStatus(
          msg(
            language,
            'يرجى رفع ملف GeoJSON أو Overpass JSON أولاً.',
            'Veuillez importer un fichier GeoJSON ou Overpass JSON.',
            'Please upload a GeoJSON/Overpass file first.'
          )
        );
        return;
      }
      onSetEpicLiveOverride?.({
        studyId: study.id,
        aoiRing,
        data: uploadedPrimary,
        baselineData: currentCfg.enableChangeDetection ? uploadedBaseline : null,
      });
      setLiveStatus(
        msg(
          language,
          `تم تشغيل التحليل على البيانات المرفوعة (${uploadedPrimary.buildings.length} بناية).`,
          `Analyse exécutée sur vos données (${uploadedPrimary.buildings.length} bâtiments).`
        )
      );
      return;
    }

    // Live OSM Overpass + optional historical baseline + optional Sentinel-2 STAC
    setIsFetchingLive(true);
    setLiveStatus(msg(language, 'جاري الاتصال بـ Overpass API...', 'Requête OpenStreetMap Overpass en cours...', 'Fetching Overpass...'));
    try {
      const curData = await fetchLiveOverpass(aoiRing, null, (s) => setLiveStatus(s));
      let baseData: EpicGeoCollection | null = null;
      if (currentCfg.enableChangeDetection) {
        setLiveStatus(msg(language, `جاري جلب مرجع ${currentCfg.baselineDate}...`, `Chargement référence ${currentCfg.baselineDate}...`));
        baseData = await fetchLiveOverpass(aoiRing, currentCfg.baselineDate, (s) => setLiveStatus(s));
      }
      let spectralStatus: EpicSpectralStatus | undefined;
      if (currentCfg.enableSpectralQuery) {
        const end = new Date().toISOString().slice(0, 10);
        const start = new Date(Date.now() - 90 * 86400 * 1000).toISOString().slice(0, 10);
        spectralStatus = await querySentinel2Stac(aoiRing, start, end);
      }
      onSetEpicLiveOverride?.({
        studyId: study.id,
        aoiRing,
        data: curData,
        baselineData: baseData,
        spectralStatus,
      });
      setLiveStatus(
        msg(
          language,
          `تم جلب ${curData.buildings.length} بناية و${curData.roads.length} محور من OSM بنجاح.`,
          `${curData.buildings.length} bâtiments et ${curData.roads.length} routes chargés depuis OSM.`
        )
      );
    } catch (err: any) {
      setLiveStatus(
        err?.message ||
          msg(
            language,
            'تعذر الاتصال بخادم Overpass. يمكنك استخدام طبقات الدراسة المحلية أو مدينة التحقق.',
            'Serveur Overpass indisponible. Utilisez les couches locales ou la ville de validation.'
          )
      );
    } finally {
      setIsFetchingLive(false);
    }
  };

  const handleUploadGeo = (isBaseline: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(String(reader.result || '{}'));
        const parsed = parseUserGeoData(json, isBaseline ? 'Uploaded_Baseline' : 'Uploaded_Primary');
        if (isBaseline) {
          setUploadedBaseline(parsed);
        } else {
          setUploadedPrimary(parsed);
          setUploadedFileName(file.name);
        }
        setLiveStatus(
          msg(
            language,
            `تم تحليل ${file.name}: ${parsed.buildings.length} بناية.`,
            `${file.name} analysé : ${parsed.buildings.length} bâtiments.`
          )
        );
      } catch {
        setLiveStatus(msg(language, 'ملف JSON/GeoJSON غير صالح.', 'Fichier GeoJSON/JSON invalide.'));
      }
    };
    reader.readAsText(file);
  };

  const handleCellManualLabel = (cellId: string, label: EpicBuiltUpClass | null) => {
    const next = { ...manualLabels };
    if (label === null) delete next[cellId];
    else next[cellId] = label;
    setPendingManualLabels(next);
  };

  const handleRetrainWithManualLabels = async () => {
    await persistEpicConfig({ manualLabels });
    setPendingManualLabels(null);
  };

  const downloadText = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Bounding box of cells for interactive SVG grid inside workbench
  const miniSvgData = useMemo(() => {
    if (!epicAnalysis?.cells.length) return null;
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (const c of epicAnalysis.cells) {
      const [w, s, e, n] = c.bounds;
      if (w < minLon) minLon = w;
      if (s < minLat) minLat = s;
      if (e > maxLon) maxLon = e;
      if (n > maxLat) maxLat = n;
    }
    const spanX = Math.max(1e-6, maxLon - minLon);
    const spanY = Math.max(1e-6, maxLat - minLat);
    return { minLon, minLat, maxLon, maxLat, spanX, spanY };
  }, [epicAnalysis]);

  if (!study || !epicAnalysis) {
    return null;
  }

  return (
    <div
      data-testid="epic-geoai-workbench"
      className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
    >
      {/* Header + Execution Controls */}
      <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-slate-900">
                {msg(
                  language,
                  'محرك التحليل المكاني والذكاء الجغرافي EPIC Lab (30 مؤشراً + Random Forest)',
                  'Moteur GeoAI EPIC Lab — Grille Spatiale, Fusion, 30 Indicateurs & Random Forest',
                  'EPIC Lab GeoAI Spatial Engine'
                )}
              </h2>
              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[10px] font-bold">
                {epicAnalysis.cells.length} {msg(language, 'خلية', 'cellules', 'cells')} × {epicAnalysis.cellSize}m
              </span>
              {dataLayer && (
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                    dataLayer.validated.completenessScorePct >= 80
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {msg(language, 'الجودة:', 'Qualité :', 'Quality:')} {dataLayer.validated.completenessScorePct}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {msg(
                language,
                'تحقق هندسي ودمج المباني (IoU≥0.5) وتصنيف نسيج العمران (Low/Med/High) وتغذية البرمجة العمرانية مباشرة.',
                'Nettoyage géométrique, fusion IoU≥0.5, classification Random Forest (70/30) et liaison directe à la Programmation Urbaine.'
              )}
            </p>
          </div>
        </div>

        {/* Source & Grid Controls */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            data-testid="epic-source-select"
            value={currentCfg.sourceMode}
            onChange={(e) => {
              const mode = e.target.value as EpicDataSourceMode;
              if (mode === 'study_layers' || mode === 'sample_city') {
                onSetEpicLiveOverride?.(null);
              }
              persistEpicConfig({ sourceMode: mode });
            }}
            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-xs outline-none"
          >
            <option value="study_layers">
              {msg(language, 'طبقات الدراسة المحلية (SIG)', 'Couches SIG de l’étude', 'Study GIS Layers')}
            </option>
            <option value="sample_city">
              {msg(language, 'مدينة التحقق القياسية (EPIC 2018→2026)', 'Ville de validation (EPIC 2018→2026)', 'Validation City')}
            </option>
            <option value="live_osm">
              {msg(language, 'OpenStreetMap الحي (Overpass API)', 'OpenStreetMap Live (Overpass)', 'Live OSM Overpass')}
            </option>
            <option value="uploaded_files">
              {msg(language, 'ملف GeoJSON / Overpass مرفوع', 'GeoJSON / Overpass importé', 'Uploaded GeoJSON')}
            </option>
          </select>

          <select
            data-testid="epic-cellsize-select"
            value={currentCfg.cellSize}
            onChange={(e) => persistEpicConfig({ cellSize: Number(e.target.value) as 100 | 250 | 500 })}
            className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-mono font-bold text-xs outline-none"
          >
            <option value={100}>100 m</option>
            <option value={250}>250 m</option>
            <option value={500}>500 m</option>
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold cursor-pointer">
            <input
              type="checkbox"
              data-testid="epic-change-toggle"
              checked={currentCfg.enableChangeDetection}
              onChange={(e) => persistEpicConfig({ enableChangeDetection: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>{msg(language, 'كشف التغير', 'Changement', 'Change')}</span>
          </label>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={mapOverlayVisible}
              onChange={(e) => onToggleMapOverlay(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>{msg(language, 'عرض على الخريطة', 'Afficher sur carte', 'Show on Map')}</span>
          </label>

          {(currentCfg.sourceMode === 'live_osm' || currentCfg.sourceMode === 'uploaded_files') && (
            <button
              type="button"
              disabled={isFetchingLive}
              onClick={handleRunSourceAction}
              data-testid="epic-fetch-run-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs disabled:opacity-60"
            >
              {isFetchingLive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>
                {currentCfg.sourceMode === 'live_osm'
                  ? msg(language, 'جلب OSM وتحليل', 'Charger OSM & Analyser', 'Fetch OSM')
                  : msg(language, 'تشغيل على الملف', 'Analyser Fichier', 'Analyze File')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Upload & Live Status Strip */}
      {(currentCfg.sourceMode === 'uploaded_files' || currentCfg.sourceMode === 'live_osm' || liveStatus) && (
        <div className="px-5 py-3 bg-blue-50/50 border-b border-blue-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          {currentCfg.sourceMode === 'uploaded_files' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-blue-200 rounded-lg font-semibold text-blue-800 cursor-pointer hover:bg-blue-50">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadedFileName || msg(language, 'رفع GeoJSON للمباني/المدينة', 'Charger GeoJSON principal', 'Upload GeoJSON')}</span>
                <input type="file" accept=".geojson,.json" onChange={handleUploadGeo(false)} className="hidden" />
              </label>
              {currentCfg.enableChangeDetection && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-700 cursor-pointer hover:bg-slate-50">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadedBaseline ? `${uploadedBaseline.buildings.length} bld ref.` : msg(language, 'رفع مرجع تاريخي (اختياري)', 'Charger GeoJSON référence', 'Upload Baseline')}</span>
                  <input type="file" accept=".geojson,.json" onChange={handleUploadGeo(true)} className="hidden" />
                </label>
              )}
            </div>
          )}

          {currentCfg.sourceMode === 'live_osm' && (
            <div className="flex flex-wrap items-center gap-3">
              {currentCfg.enableChangeDetection && (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-700">{msg(language, 'تاريخ الأساس:', 'Date référence :', 'Baseline:')}</span>
                  <input
                    type="date"
                    value={currentCfg.baselineDate}
                    onChange={(e) => persistEpicConfig({ baselineDate: e.target.value })}
                    className="px-2 py-1 border border-slate-200 rounded-lg bg-white font-mono text-xs"
                  />
                </div>
              )}
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentCfg.enableSpectralQuery}
                  onChange={(e) => persistEpicConfig({ enableSpectralQuery: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600"
                />
                <Satellite className="w-3.5 h-3.5 text-blue-600" />
                <span>{msg(language, 'فحص كتالوج Sentinel-2 STAC', 'Interroger STAC Sentinel-2', 'Query Sentinel-2 STAC')}</span>
              </label>
            </div>
          )}

          {liveStatus && (
            <div className="text-[11px] font-semibold text-blue-900">{liveStatus}</div>
          )}
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="px-5 pt-3 border-b border-slate-200 flex flex-wrap items-center gap-1.5 bg-white">
        {[
          { id: 'overview' as const, icon: Grid, label: msg(language, 'نظرة عامة والشبكة', 'Vue d’ensemble & Grille', 'Overview & Grid') },
          { id: 'indicators' as const, icon: BarChart3, label: msg(language, '30 مؤشراً حضرياً', '30 Indicateurs Urbains', '30 Indicators') },
          { id: 'validation' as const, icon: Cpu, label: msg(language, 'نموذج Random Forest', 'Modèle RF & Validation', 'RF Model & Validation') },
          { id: 'quality' as const, icon: ShieldCheck, label: msg(language, 'الجودة والدمج المكاني', 'Qualité & Fusion (IoU)', 'Quality & Fusion') },
          { id: 'change' as const, icon: GitCompare, label: msg(language, 'مصفوفة التغير', 'Détection Changement', 'Change Detection') },
          { id: 'exports_py' as const, icon: Terminal, label: msg(language, 'التصدير وخط Python', 'Exports & Pipeline Python', 'Exports & Python') },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              data-testid={`epic-subtab-${t.id}`}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                active
                  ? 'border-blue-600 text-blue-700 bg-blue-50/40 rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="p-5">
        {subTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Interactive EPIC Cell Grid Viewport + Color Mode Selector */}
            <div className="lg:col-span-2 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'class', label: msg(language, 'التصنيف (RF)', 'Classe RF', 'Class') },
                      { id: 'confidence', label: msg(language, 'الثقة', 'Confiance', 'Confidence') },
                      { id: 'indicator', label: msg(language, 'مؤشر عددي', 'Indicateur', 'Indicator') },
                      { id: 'labels', label: msg(language, 'تسميات التدريب', 'Labels', 'Labels') },
                      ...(epicAnalysis.change ? [{ id: 'change', label: msg(language, 'التغير', 'Changement', 'Change') }] : []),
                    ] as Array<{ id: EpicMapLayerMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeMapLayerMode(m.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border ${
                        mapLayerMode === m.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {mapLayerMode === 'indicator' && (
                  <select
                    value={selectedIndicator}
                    onChange={(e) => onChangeSelectedIndicator(e.target.value as EpicIndicatorKey)}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold"
                  >
                    {EPIC_INDICATORS.map((d) => (
                      <option key={d.key} value={d.key}>
                        {language === 'ar' ? d.labelAr : d.labelFr}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Crisp Interactive GeoAI Grid */}
              {miniSvgData && (
                <div className="bg-slate-900 rounded-xl p-3 border border-slate-800">
                  <svg
                    viewBox="0 0 600 320"
                    className="w-full h-[260px]"
                    data-testid="epic-grid-svg"
                  >
                    {epicAnalysis.cells.map((c) => {
                      const ring = c.clipped || c.polygon;
                      const pts = ring
                        .map(([lon, lat]) => {
                          const x = 16 + ((lon - miniSvgData.minLon) / miniSvgData.spanX) * 568;
                          const y = 304 - ((lat - miniSvgData.minLat) / miniSvgData.spanY) * 288;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      const fill = epicCellFillColor(
                        c,
                        mapLayerMode,
                        selectedIndicator,
                        epicAnalysis.summary[selectedIndicator]
                      );
                      const isSel = selectedCell?.id === c.id;
                      return (
                        <polygon
                          key={c.id}
                          data-testid={`epic-cell-${c.id}`}
                          points={pts}
                          fill={fill}
                          fillOpacity={isSel ? 0.92 : 0.68}
                          stroke={isSel ? '#ffffff' : '#0f172a'}
                          strokeWidth={isSel ? 2.2 : 0.8}
                          className="cursor-pointer transition-opacity hover:fill-opacity-90"
                          onClick={() => setSelectedCellId(c.id)}
                        />
                      );
                    })}
                  </svg>
                  <div className="mt-2 flex flex-wrap items-center justify-between text-[10px] text-slate-300 font-mono">
                    <span>
                      AOI: {epicAnalysis.areaKm2.toFixed(2)} km² &middot; {epicAnalysis.buildings.length} bld &middot; {epicAnalysis.roads.length} roads &middot; {epicAnalysis.amenities.length} amenities
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-red-700 inline-block" /> High ({Math.round(epicAnalysis.classShares.High * 100)}%)</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" /> Med ({Math.round(epicAnalysis.classShares.Medium * 100)}%)</span>
                      <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-green-700 inline-block" /> Low ({Math.round(epicAnalysis.classShares.Low * 100)}%)</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Generated Automated Insights & Diagnosis Bridge */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {(language === 'ar' ? epicAnalysis.insightsAr : epicAnalysis.insightsFr).map((ins, i) => (
                  <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                    {ins}
                  </div>
                ))}
              </div>

              {urbanDiagnosis && (language === 'ar' ? urbanDiagnosis.priorityAlertsAr : urbanDiagnosis.priorityAlertsFr).length > 0 && (
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-[11px] text-blue-950 space-y-1">
                  <div className="font-bold">
                    {msg(language, 'أولويات التشخيص المنقولة للبرمجة العمرانية:', 'Priorités transmises à la Programmation Urbaine :', 'Priorities forwarded to Programming:')}
                  </div>
                  {(language === 'ar' ? urbanDiagnosis.priorityAlertsAr : urbanDiagnosis.priorityAlertsFr).map((a, idx) => (
                    <div key={idx}>• {a}</div>
                  ))}
                </div>
              )}

              {epicAnalysis.warnings.length > 0 && (
                <div className="space-y-1.5">
                  {epicAnalysis.warnings.map((w, i) => (
                    <div key={i} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right Column: Selected Cell Inspector + Manual Labeling & RF Retrain */}
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3 text-xs" data-testid="epic-cell-inspector">
              {selectedCell ? (
                <>
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div>
                      <span className="font-mono text-[10px] text-slate-400 block">{msg(language, 'الخلية المختارة', 'Cellule sélectionnée', 'Selected Cell')}</span>
                      <strong className="font-mono text-sm text-slate-900">{selectedCell.id}</strong>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                        selectedCell.pred === 'High'
                          ? 'bg-rose-100 text-rose-800'
                          : selectedCell.pred === 'Medium'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {selectedCell.pred} ({Math.round(selectedCell.prob * 100)}%)
                    </span>
                  </div>

                  {/* Manual Label Correction -> Retrain RF */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        {msg(language, 'تصنيف يدوي (تدريب RF)', 'Labellisation manuelle RF', 'Manual RF Label')}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        Seed: {selectedCell.seedLabel || '—'}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {EPIC_CLASSES.map((cls) => {
                        const active = (manualLabels[selectedCell.id] || selectedCell.manualLabel) === cls;
                        return (
                          <button
                            key={cls}
                            type="button"
                            data-testid={`relabel-${cls}`}
                            onClick={() => handleCellManualLabel(selectedCell.id, cls)}
                            className={`py-1 rounded-lg font-bold text-[11px] border ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {cls}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => handleCellManualLabel(selectedCell.id, null)}
                        className="py-1 rounded-lg font-semibold text-[11px] bg-slate-100 text-slate-600 hover:bg-slate-200"
                      >
                        {msg(language, 'مسح', 'Eff.', 'Clr')}
                      </button>
                    </div>
                    {pendingManualLabels !== null && onSaveStudy && (
                      <button
                        type="button"
                        data-testid="retrain-rf-btn"
                        onClick={handleRetrainWithManualLabels}
                        className="w-full py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{msg(language, 'إعادة تدريب Random Forest وحفظ', 'Réentraîner Random Forest', 'Retrain Random Forest')}</span>
                      </button>
                    )}
                  </div>

                  {selectedCell.flags.includes('possible_missing_buildings') && (
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-800">
                      possible_missing_buildings — {msg(language, 'طرقات مرصودة دون بصمات مباني', 'Voirie détectée sans bâtiment', 'Roads without buildings')}
                    </div>
                  )}

                  {/* Key Cell Metrics */}
                  <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                    {EPIC_INDICATORS.map((d) => {
                      const val = selectedCell.ind[d.key];
                      const fmt =
                        val === null
                          ? 'Non défini'
                          : d.pct
                          ? `${(val * 100).toFixed(1)}%`
                          : Math.abs(val) >= 100
                          ? Math.round(val).toLocaleString()
                          : val.toFixed(2);
                      return (
                        <div key={d.key} className="flex items-center justify-between py-1 border-b border-slate-200/70 text-[11px]">
                          <span className="text-slate-600 truncate max-w-[175px]" title={d.formula}>
                            {language === 'ar' ? d.labelAr : d.labelFr}
                          </span>
                          <span className={`font-mono font-bold ${val === null ? 'text-amber-700' : 'text-slate-900'}`}>
                            {fmt} {val !== null ? d.unit : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        )}

        {/* TAB 2: ALL 30 INDICATORS SUMMARY */}
        {subTab === 'indicators' && (
          <div className="overflow-x-auto" data-testid="epic-30-indicators-table">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-2.5">{msg(language, 'المؤشر (30)', 'Indicateur (30)', 'Indicator')}</th>
                  <th className="p-2.5">{msg(language, 'المجموعة', 'Groupe', 'Group')}</th>
                  <th className="p-2.5">{msg(language, 'المعادلة', 'Formule', 'Formula')}</th>
                  <th className="p-2.5">Min</th>
                  <th className="p-2.5">{msg(language, 'الوسيط', 'Médiane', 'Median')}</th>
                  <th className="p-2.5">{msg(language, 'المتوسط', 'Moyenne', 'Mean')}</th>
                  <th className="p-2.5">Max</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {EPIC_INDICATORS.map((d) => {
                  const st = epicAnalysis.summary[d.key];
                  const fmt = (v?: number) =>
                    v === undefined ? 'Non défini' : d.pct ? `${(v * 100).toFixed(1)}%` : Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : v.toFixed(2);
                  return (
                    <tr key={d.key} className="hover:bg-slate-50/70">
                      <td className="p-2.5 font-bold text-slate-900">
                        <div>{language === 'ar' ? d.labelAr : d.labelFr}</div>
                        <span className="font-mono text-[10px] text-slate-400">{d.key}</span>
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-slate-600">{d.group}</td>
                      <td className="p-2.5 font-mono text-[10.5px] text-slate-500">{d.formula}</td>
                      <td className="p-2.5 font-mono">{st ? fmt(st.min) : 'Non défini'}</td>
                      <td className="p-2.5 font-mono">{st ? fmt(st.median) : 'Non défini'}</td>
                      <td className="p-2.5 font-mono font-bold text-blue-700">{st ? fmt(st.mean) : 'Non défini'}</td>
                      <td className="p-2.5 font-mono">{st ? fmt(st.max) : 'Non défini'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: RANDOM FOREST VALIDATION & FEATURE IMPORTANCE */}
        {subTab === 'validation' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5" data-testid="epic-rf-validation-panel">
            <div className="space-y-4">
              {epicAnalysis.model.validation ? (
                <>
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                      <div className="text-[10px] font-bold text-blue-700">Accuracy (70/30)</div>
                      <div className="text-xl font-black font-mono text-blue-950">
                        {(epicAnalysis.model.validation.accuracy * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[10px] font-bold text-emerald-700">Cohen&apos;s Kappa (κ)</div>
                      <div className="text-xl font-black font-mono text-emerald-950">
                        {epicAnalysis.model.validation.kappa.toFixed(3)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Macro F1</div>
                      <div className="text-xl font-black font-mono text-slate-900">
                        {(epicAnalysis.model.validation.macroF1 * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* 3x3 Confusion Matrix */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 text-xs">
                    <div className="font-bold text-slate-900">
                      {msg(language, 'مصفوفة الالتباس (اختبار 30% الطبقي)', 'Matrice de confusion (Test stratifié 30%)', 'Confusion Matrix')} ({epicAnalysis.model.validation.trainSize} train / {epicAnalysis.model.validation.testSize} test)
                    </div>
                    <table className="w-full text-center font-mono text-xs border border-slate-200">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="p-2 border border-slate-200">True \ Pred</th>
                          {EPIC_CLASSES.map((c) => (
                            <th key={c} className="p-2 border border-slate-200">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {EPIC_CLASSES.map((rowCls, rIdx) => (
                          <tr key={rowCls}>
                            <th className="p-2 border border-slate-200 bg-slate-50">{rowCls}</th>
                            {EPIC_CLASSES.map((colCls, cIdx) => (
                              <td
                                key={colCls}
                                className={`p-2 border border-slate-200 font-bold ${
                                  rIdx === cIdx ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600'
                                }`}
                              >
                                {epicAnalysis.model.validation?.confusion[rIdx]?.[cIdx] ?? 0}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {msg(
                    language,
                    `التحقق الطبقي لـ Random Forest يتطلب 15 خلية مصنفة على الأقل؛ المتوفر حالياً ${epicAnalysis.model.labelled} خلية.`,
                    `La validation croisée Random Forest requiert ≥15 cellules labellisées (${epicAnalysis.model.labelled} disponibles).`
                  )}
                </div>
              )}
            </div>

            {/* Feature Importance */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">
                {msg(language, 'أهمية المتغيرات (Gini Feature Importance — Top 12)', 'Importance des variables (Gini — Top 12)', 'Feature Importance')}
              </div>
              <div className="space-y-1.5">
                {epicAnalysis.model.importance.slice(0, 12).map((imp) => {
                  const def = EPIC_INDICATORS.find((d) => d.key === imp.key);
                  return (
                    <div key={imp.key} className="space-y-0.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">{def ? (language === 'ar' ? def.labelAr : def.labelFr) : imp.key}</span>
                        <span className="font-mono font-bold text-slate-900">{(imp.value * 100).toFixed(1)}%</span>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.min(100, imp.value * 400)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: QUALITY CONTROL & SPATIAL DEDUPLICATION */}
        {subTab === 'quality' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs" data-testid="epic-quality-panel">
            {(() => {
              const qb = epicAnalysis.quality.buildings;
              const qr = epicAnalysis.quality.roads;
              const droppedTot = Object.values(qb.dropped).reduce((a, b) => a + b, 0);
              return (
                <>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">{msg(language, 'البنايات النظيفة المحتفظ بها', 'Bâtiments retenus', 'Kept Buildings')}</div>
                    <strong className="text-lg font-mono text-slate-900">{qb.kept.toLocaleString()}</strong>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-[11px] text-emerald-700">{msg(language, 'مضلعات تم إصلاحها', 'Géométries réparées', 'Repaired Polygons')}</div>
                    <strong className="text-lg font-mono text-emerald-900">{qb.repaired}</strong>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="text-[11px] text-amber-800">{msg(language, 'بصمات مكررة أُزيلت (IoU≥0.5)', 'Doublons supprimés (IoU≥0.5)', 'Duplicates Removed')}</div>
                    <strong className="text-lg font-mono text-amber-950">{qb.duplicates}</strong>
                  </div>
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-[11px] text-rose-700">{msg(language, 'مستبعدة (شظايا <2م² / خارج AOI / باطلة)', 'Rejetés (slivers/AOI/invalid)', 'Dropped & Slivers')}</div>
                    <strong className="text-lg font-mono text-rose-900">{droppedTot + qb.slivers + qb.outsideAoi}</strong>
                    <div className="text-[10px] text-rose-700 font-mono">slivers: {qb.slivers} &middot; outside: {qb.outsideAoi}</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">{msg(language, 'نسبة المباني بعدد الطوابق', 'Avec niveaux renseignés', 'With Levels')}</div>
                    <strong className="text-lg font-mono text-slate-900">
                      {qb.kept ? `${Math.round((qb.withLevels / qb.kept) * 100)}%` : '0%'}
                    </strong>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500">{msg(language, 'شبكة الطرق المحتفظ بها', 'Routes retenues', 'Kept Roads')}</div>
                    <strong className="text-lg font-mono text-slate-900">{qr.kept}</strong>
                    <div className="text-[10px] text-slate-500 font-mono">named: {Math.round(qr.namedShare * 100)}%</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 col-span-2">
                    <div className="text-[11px] text-slate-500">{msg(language, 'توزيع المصادر بعد الدمج', 'Sources après fusion', 'By Source')}</div>
                    <div className="font-mono font-bold text-slate-800 mt-1">
                      {Object.entries(qb.bySource).map(([k, v]) => `${k}: ${v}`).join(' | ') || '—'}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* TAB 5: CHANGE DETECTION */}
        {subTab === 'change' && (
          <div className="space-y-4 text-xs" data-testid="epic-change-panel">
            {epicAnalysis.change ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                    <div className="text-[11px] text-purple-800">new_development</div>
                    <strong className="text-xl font-mono text-purple-950">{epicAnalysis.change.tally.new_development}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-[11px] text-rose-800">intensified</div>
                    <strong className="text-xl font-mono text-rose-950">{epicAnalysis.change.tally.intensified}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-600">stable</div>
                    <strong className="text-xl font-mono text-slate-900">{epicAnalysis.change.tally.stable}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                    <div className="text-[11px] text-blue-800">{msg(language, 'صافي البنايات والمساحة المضافة', 'Δ Bâtiments & Surface', 'Net Δ')}</div>
                    <strong className="text-sm font-mono text-blue-950">
                      +{Math.round(epicAnalysis.change.newBuildings)} bld &middot; +{Math.round(epicAnalysis.change.addedArea).toLocaleString()} m²
                    </strong>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="font-bold text-slate-900 mb-2">
                    {msg(language, `مصفوفة الانتقال (${epicAnalysis.change.baselineDate} → الآن)`, `Matrice de transition (${epicAnalysis.change.baselineDate} → Actuel)`, 'Transition Matrix')}
                  </div>
                  <table className="w-full text-center font-mono text-xs border border-slate-200">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="p-2 border border-slate-200">Before \ Now</th>
                        {EPIC_CLASSES.map((c) => <th key={c} className="p-2 border border-slate-200">{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {EPIC_CLASSES.map((c, r) => (
                        <tr key={c}>
                          <th className="p-2 border border-slate-200 bg-slate-50">{c}</th>
                          {EPIC_CLASSES.map((c2, col) => (
                            <td key={c2} className="p-2 border border-slate-200">{epicAnalysis.change?.matrix[r]?.[col] ?? 0}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-600">
                {msg(
                  language,
                  'فعّل خيار "كشف التغير" مع مصدر "مدينة التحقق القياسية" أو "OpenStreetMap" أو "ملف مرجعي مرفوع" لمقارنة الحقبتين الزمنيتين.',
                  'Activez l’option « Changement » (avec Ville de validation, OSM historique ou GeoJSON baseline) pour comparer deux époques.'
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: EXPORTS & PYTHON REGIONAL PIPELINE */}
        {subTab === 'exports_py' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
            <div className="space-y-3">
              <div className="font-bold text-slate-900">
                {msg(language, 'تصدير مخرجات التحليل المكاني', 'Exports GeoAI EPIC Lab', 'EPIC GeoAI Exports')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => exportGeoJsonCollection(`epic_cells_${study.reference}`, buildEpicCellsGeoJson(epicAnalysis))}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Cells GeoJSON (30 Ind.)</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportGeoJsonCollection(`epic_buildings_clean_${study.reference}`, buildEpicBuildingsGeoJson(epicAnalysis))}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-bold rounded-xl"
                >
                  <Layers className="w-3.5 h-3.5 text-blue-600" />
                  <span>Buildings Clean GeoJSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadText(`epic_cells_${study.reference}.csv`, '\uFEFF' + buildEpicCellsCsv(epicAnalysis), 'text/csv;charset=utf-8;')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Cells CSV Table</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadText(`epic_metrics_${study.reference}.json`, JSON.stringify(buildEpicMetricsJson(epicAnalysis), null, 2), 'application/json')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>RF & Quality JSON</span>
                </button>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                <strong>Sentinel-2 Spectral Status:</strong>{' '}
                {language === 'ar' ? epicAnalysis.spectral.noteAr : epicAnalysis.spectral.noteFr}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 text-slate-100 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sky-300">
                <Terminal className="w-4 h-4" />
                <span>{msg(language, 'مواصفات خط المعالجة الإقليمي (Python geoai_pipeline.py)', 'Pipeline Régional Python (>60 km² / Sentinel-2 COG / Overture)', 'Regional Python Pipeline')}</span>
              </div>
              <code className="block p-2.5 rounded-lg bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-x-auto">
                {pythonSpec.cliCommand}
              </code>
              <p className="text-[11px] text-slate-300">
                {language === 'ar' ? pythonSpec.noteAr : pythonSpec.noteFr}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
