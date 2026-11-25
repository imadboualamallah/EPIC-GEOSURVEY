/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  EpicAnalysisConfig,
  EpicAnalysisResult,
  EpicBuiltUpClass,
  EpicDataAcquisitionReport,
  EpicDataSourceMode,
  EpicDomainKey,
  EpicGeoCollection,
  EpicIndicatorKey,
  EpicSpectralStatus,
  EpicThematicMode,
  EpicToProgrammingHandoff,
  GisLayer,
  SavedEpicWorkspace,
  UrbanStudy,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import type { ClassificationMethod } from '../../utils/urbanEngine/classification.ts';
import {
  EPIC_CLASSES,
  EPIC_INDICATORS,
  acquireEpicStudyData,
  bboxOfPoints,
  buildEpicBuildingsGeoJson,
  buildEpicCellsCsv,
  buildEpicCellsGeoJson,
  buildEpicMetricsJson,
  buildEpicToProgrammingHandoff,
  buildRegionalPythonPipelineSpec,
  cleanRingCoords,
  computeThematicClassification,
  deriveUrbanDiagnosisFromEpic,
  extractExplicitLocalGisLayers,
  fetchLiveOverpassResilient,
  fuseAndDeduplicateBuildings,
  geodesicPolygonAreaM2,
  localProjection,
  normalizeGeoJsonCrsToWgs84,
  parseMultiFormatGisFile,
  prepareRoads,
  querySentinel2Stac,
  retrainEpicResult,
  ringCentroid,
  runUrbanAnalysis,
} from '../../utils/urbanEngine/index.ts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  FileJson,
  FolderOpen,
  FolderPlus,
  Grid,
  Layers,
  Loader2,
  Map as MapIcon,
  Maximize2,
  MousePointer,
  Pentagon,
  Play,
  Plus,
  RefreshCw,
  Satellite,
  Send,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface EpicUrbanAnalysisViewProps {
  studies: UrbanStudy[];
  selectedStudyId: string;
  onSelectStudyId: (id: string) => void;
  gisLayers: GisLayer[];
  language: Language;
  lastHandoff: EpicToProgrammingHandoff | null;
  savedWorkspace?: SavedEpicWorkspace | null;
  onSaveWorkspace?: (ws: SavedEpicWorkspace) => Promise<void> | void;
  onOpenProjectLauncher?: (tab: 'new' | 'open' | 'example') => void;
  onSendToProgramming: (handoff: EpicToProgrammingHandoff) => Promise<void> | void;
  onNavigateToProgramming?: () => void;
  onSaveStudy?: (study: UrbanStudy) => Promise<void> | void;
}

const ALGERIA_OVERVIEW_BOUNDS: [number, number, number, number] = [2.8, 36.2, 3.3, 36.8];

function boundsForRing(ring: [number, number][] | null | undefined): [number, number, number, number] {
  if (!ring || ring.length < 3) return ALGERIA_OVERVIEW_BOUNDS;
  const bb = bboxOfPoints(ring);
  const padX = Math.max(0.0025, (bb[2] - bb[0]) * 0.25);
  const padY = Math.max(0.002, (bb[3] - bb[1]) * 0.25);
  return [bb[0] - padX, bb[1] - padY, bb[2] + padX, bb[3] + padY];
}

type AoiToolMode = 'pan' | 'draw_polygon' | 'draw_rect' | 'edit_vertices';
type DrawerTab = 'sources' | 'inspector' | 'stats' | 'quality' | 'diagnosis' | 'export';
type BasemapType = 'osm' | 'satellite' | 'topo_grid';

function lonLatToTile(lon: number, lat: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n;
  const clamped = Math.max(-85.05, Math.min(85.05, lat));
  const latRad = (clamped * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileToLonLat(tx: number, ty: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lon, lat };
}

export const GIS_IMPORT_ACCEPT = '.geojson,.json,.gpkg,.zip,.csv,.txt,.xyz,.kml,.dxf,.dwg';

export const IMPORT_CRS_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'EPSG:4326', label: 'WGS 84 (EPSG:4326)' },
  { code: 'EPSG:3055', label: 'Voirol 1875 Nord (EPSG:3055)' },
  { code: 'EPSG:3056', label: 'Voirol 1875 Sud (EPSG:3056)' },
  { code: 'EPSG:30791', label: 'Nord Sahara 1959 / UTM 31N (EPSG:30791)' },
  { code: 'EPSG:32630', label: 'UTM 30N (EPSG:32630)' },
  { code: 'EPSG:32631', label: 'UTM 31N (EPSG:32631)' },
  { code: 'EPSG:32632', label: 'UTM 32N (EPSG:32632)' },
  { code: 'EPSG:3857', label: 'Web Mercator (EPSG:3857)' },
];

/** Turns pipeline errors into an explicit, actionable message (CRS required, engine not configured...). */
export function describeImportError(err: any): string {
  const m = String(err?.message || '');
  if (m.startsWith('CRS_REQUIRED')) {
    const cand = err?.candidate ? ` (${err.candidate}?)` : '';
    return `CRS required${cand}: select the source CRS, then import the file again.`;
  }
  if (m.startsWith('ENGINE_NOT_CONFIGURED')) return m.replace('ENGINE_NOT_CONFIGURED: ', 'Engine not configured — ');
  return m;
}

export const EpicUrbanAnalysisView: React.FC<EpicUrbanAnalysisViewProps> = ({
  studies,
  selectedStudyId,
  onSelectStudyId,
  gisLayers,
  language,
  lastHandoff,
  savedWorkspace,
  onSaveWorkspace,
  onOpenProjectLauncher,
  onSendToProgramming,
  onNavigateToProgramming,
  onSaveStudy,
}) => {
  const activeStudy = useMemo(
    () => studies.find((s) => s.id === selectedStudyId) || null,
    [studies, selectedStudyId]
  );

  // ==========================================
  // 1. AOI & PIPELINE STATE (Strictly Project-Scoped & Persisted)
  // ==========================================
  const initialStudyExtract = useMemo(() => {
    if (!activeStudy) return null;
    return extractExplicitLocalGisLayers(activeStudy, gisLayers);
  }, [activeStudy, gisLayers]);

  const initialSourceMode: EpicDataSourceMode =
    savedWorkspace?.config?.sourceMode && savedWorkspace.config.sourceMode !== ('sample_city' as any)
      ? savedWorkspace.config.sourceMode
      : activeStudy?.dssState?.epicConfig?.sourceMode &&
        activeStudy.dssState.epicConfig.sourceMode !== ('sample_city' as any)
      ? activeStudy.dssState.epicConfig.sourceMode
      : 'study_layers';

  const [aoiRing, setAoiRing] = useState<[number, number][] | null>(
    savedWorkspace?.aoiRing ?? initialStudyExtract?.aoiRing ?? null
  );
  const [sourceMode, setSourceMode] = useState<EpicDataSourceMode>(initialSourceMode);
  const [cellSize, setCellSize] = useState<number>(
    savedWorkspace?.config?.cellSize || activeStudy?.dssState?.epicConfig?.cellSize || 100
  );
  const [customSizeInput, setCustomSizeInput] = useState<string>('150');
  const [isCustomSizeMode, setIsCustomSizeMode] = useState<boolean>(false);
  const [enableChange, setEnableChange] = useState<boolean>(
    savedWorkspace?.config?.enableChangeDetection ?? false
  );
  const [baselineDate, setBaselineDate] = useState<string>(
    savedWorkspace?.config?.baselineDate || '2018-01-01'
  );
  const [enableSpectral, setEnableSpectral] = useState<boolean>(
    savedWorkspace?.config?.enableSpectralQuery ?? false
  );
  const [manualLabels, setManualLabels] = useState<Record<string, EpicBuiltUpClass>>(
    savedWorkspace?.config?.manualLabels || {}
  );

  // Data collections (Raw -> Clean/Prepared -> Validated -> Result)
  const [rawCollection, setRawCollection] = useState<EpicGeoCollection | null>(
    savedWorkspace?.rawCollection ?? null
  );
  const [uploadedCollection, setUploadedCollection] = useState<EpicGeoCollection | null>(
    savedWorkspace?.uploadedCollection ?? null
  );
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(
    savedWorkspace?.uploadedFileName ?? null
  );
  const [uploadedCrs, setUploadedCrs] = useState<string | null>(
    savedWorkspace?.uploadedCrs ?? null
  );
  const [acquisitionReport, setAcquisitionReport] = useState<EpicDataAcquisitionReport | null>(
    savedWorkspace?.acquisitionReport ?? null
  );
  const [baselineCollection, setBaselineCollection] = useState<EpicGeoCollection | null>(
    savedWorkspace?.baselineCollection ?? null
  );
  const [extraBuildings, setExtraBuildings] = useState<Array<{ name: string; features: EpicGeoCollection['buildings'] }>>([]);
  const [spectralStatus, setSpectralStatus] = useState<EpicSpectralStatus | undefined>(
    savedWorkspace?.spectralStatus
  );
  const [prepValidationSummary, setPrepValidationSummary] = useState<{
    prepared: boolean;
    validated: boolean;
    keptBuildings: number | null;
    buildingsUnavailableReason?: string;
    repaired: number;
    duplicates: number;
    slivers: number;
    outsideAoi: number;
    keptRoads: number | null;
    amenities: number | null;
    issues: string[];
  } | null>(null);

  const [epicResult, setEpicResult] = useState<EpicAnalysisResult | null>(
    savedWorkspace?.epicResult ?? null
  );
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusError, setStatusError] = useState<string>('');
  const [importCrs, setImportCrs] = useState<string>('');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [handoffSuccessMsg, setHandoffSuccessMsg] = useState<string>('');

  // ==========================================
  // 2. MAP VIEWPORT, DRAWING & LAYER TOGGLES
  // ==========================================
  const [toolMode, setToolMode] = useState<AoiToolMode>('pan');
  const [basemap, setBasemap] = useState<BasemapType>('osm');
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});
  const [draftVertices, setDraftVertices] = useState<[number, number][]>([]);
  const [rectFirstCorner, setRectFirstCorner] = useState<[number, number] | null>(null);
  const [hoverLonLat, setHoverLonLat] = useState<[number, number] | null>(null);
  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
  const [activeEditVertexIdx, setActiveEditVertexIdx] = useState<number | null>(null);
  const [cursorLonLat, setCursorLonLat] = useState<[number, number] | null>(null);

  // Viewport bounds [minLon, minLat, maxLon, maxLat]
  const defaultBounds = useMemo<[number, number, number, number]>(() => {
    return boundsForRing(aoiRing ?? initialStudyExtract?.aoiRing);
  }, [aoiRing, initialStudyExtract]);

  const [viewBounds, setViewBounds] = useState<[number, number, number, number]>(defaultBounds);
  const isPanningRef = useRef<{ clientX: number; clientY: number; orig: [number, number, number, number] } | null>(null);

  // Layer toggles & Thematic settings
  const [showLayerAoi, setShowLayerAoi] = useState(true);
  const [showLayerGrid, setShowLayerGrid] = useState(true);
  const [showLayerBuildings, setShowLayerBuildings] = useState(true);
  const [showLayerRoads, setShowLayerRoads] = useState(true);
  const [showLayerServices, setShowLayerServices] = useState(true);
  const [showLayerGreenWater, setShowLayerGreenWater] = useState(true);
  const [gridOpacity, setGridOpacity] = useState(0.68);

  const [thematicMode, setThematicMode] = useState<EpicThematicMode>('class');
  const [selectedIndicator, setSelectedIndicator] = useState<EpicIndicatorKey>('bld_density');
  const [classMethod, setClassMethod] = useState<ClassificationMethod>('quantile');
  const [customBreaksText, setCustomBreaksText] = useState('');
  const [selectedCellId, setSelectedCellId] = useState<string | null>(
    savedWorkspace?.epicResult?.cells[0]?.id || null
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('sources');

  // Helper to persist current project workspace immediately
  const persistWorkspace = async (
    patch: Partial<SavedEpicWorkspace>,
    syncStudyBoundary?: [number, number][] | null
  ) => {
    if (!activeStudy || !onSaveWorkspace) return;
    const cfg: EpicAnalysisConfig = {
      sourceMode,
      cellSize: isCustomSizeMode ? Math.max(25, Math.min(2000, Number(customSizeInput) || 100)) : cellSize,
      enableChangeDetection: enableChange,
      baselineDate,
      enableSpectralQuery: enableSpectral,
      manualLabels,
    };
    const nextWs: SavedEpicWorkspace = {
      studyId: activeStudy.id,
      projectId: activeStudy.projectId,
      aoiRing: patch.aoiRing !== undefined ? patch.aoiRing : aoiRing,
      config: patch.config || cfg,
      rawCollection: patch.rawCollection !== undefined ? patch.rawCollection : rawCollection,
      uploadedCollection: patch.uploadedCollection !== undefined ? patch.uploadedCollection : uploadedCollection,
      uploadedFileName: patch.uploadedFileName !== undefined ? patch.uploadedFileName : uploadedFileName,
      uploadedCrs: patch.uploadedCrs !== undefined ? patch.uploadedCrs : uploadedCrs,
      baselineCollection: patch.baselineCollection !== undefined ? patch.baselineCollection : baselineCollection,
      acquisitionReport: patch.acquisitionReport !== undefined ? patch.acquisitionReport : acquisitionReport,
      spectralStatus: patch.spectralStatus !== undefined ? patch.spectralStatus : spectralStatus,
      epicResult: patch.epicResult !== undefined ? patch.epicResult : epicResult,
      urbanDiagnosis:
        patch.urbanDiagnosis !== undefined
          ? patch.urbanDiagnosis
          : patch.epicResult
          ? deriveUrbanDiagnosisFromEpic(patch.epicResult)
          : savedWorkspace?.urbanDiagnosis ?? null,
      updatedAt: new Date().toISOString(),
    };
    await onSaveWorkspace(nextWs);

    if (syncStudyBoundary !== undefined && onSaveStudy) {
      const boundaryGeoJson =
        syncStudyBoundary && syncStudyBoundary.length >= 4
          ? JSON.stringify({
              type: 'Feature',
              geometry: { type: 'Polygon', coordinates: [syncStudyBoundary] },
            })
          : undefined;
      await onSaveStudy({
        ...activeStudy,
        boundaryGeoJson,
        updatedAt: new Date().toISOString().split('T')[0],
      });
    }
  };

  // Restore full project workspace when switching projects or reloading
  useEffect(() => {
    if (!activeStudy) {
      setAoiRing(null);
      setViewBounds(ALGERIA_OVERVIEW_BOUNDS);
      setRawCollection(null);
      setUploadedCollection(null);
      setUploadedFileName(null);
      setUploadedCrs(null);
      setBaselineCollection(null);
      setAcquisitionReport(null);
      setSpectralStatus(undefined);
      setPrepValidationSummary(null);
      setEpicResult(null);
      setSelectedCellId(null);
      setExtraBuildings([]);
      setStatusMessage('');
      setStatusError('');
      return;
    }

    const ws = savedWorkspace && savedWorkspace.studyId === activeStudy.id ? savedWorkspace : null;
    const extracted = extractExplicitLocalGisLayers(activeStudy, gisLayers);
    const restoredAoi = ws?.aoiRing ?? extracted.aoiRing ?? null;

    setAoiRing(restoredAoi);
    setViewBounds(boundsForRing(restoredAoi));

    const cfgMode = ws?.config?.sourceMode || activeStudy.dssState?.epicConfig?.sourceMode || 'study_layers';
    setSourceMode(cfgMode === ('sample_city' as any) ? 'study_layers' : cfgMode);
    const cfgSize = ws?.config?.cellSize || activeStudy.dssState?.epicConfig?.cellSize || 100;
    if (cfgSize === 50 || cfgSize === 100 || cfgSize === 250) {
      setIsCustomSizeMode(false);
      setCellSize(cfgSize);
    } else {
      setIsCustomSizeMode(true);
      setCustomSizeInput(String(cfgSize));
    }
    setEnableChange(ws?.config?.enableChangeDetection ?? false);
    setBaselineDate(ws?.config?.baselineDate || '2018-01-01');
    setEnableSpectral(ws?.config?.enableSpectralQuery ?? false);
    setManualLabels(ws?.config?.manualLabels || {});

    setRawCollection(ws?.rawCollection ?? null);
    setUploadedCollection(ws?.uploadedCollection ?? null);
    setUploadedFileName(ws?.uploadedFileName ?? null);
    setUploadedCrs(ws?.uploadedCrs ?? null);
    setBaselineCollection(ws?.baselineCollection ?? null);
    setAcquisitionReport(ws?.acquisitionReport ?? null);
    setSpectralStatus(ws?.spectralStatus);
    setEpicResult(ws?.epicResult ?? null);
    setSelectedCellId(ws?.epicResult?.cells[0]?.id || null);
    setPrepValidationSummary(null);
    setExtraBuildings([]);
    setStatusMessage('');
    setStatusError('');
  }, [activeStudy?.id, savedWorkspace?.studyId]);

  const svgWidth = 960;
  const svgHeight = 600;

  const projectLonLat = (lon: number, lat: number) => {
    const [minLon, minLat, maxLon, maxLat] = viewBounds;
    const px = ((lon - minLon) / Math.max(1e-7, maxLon - minLon)) * svgWidth;
    const py = svgHeight - ((lat - minLat) / Math.max(1e-7, maxLat - minLat)) * svgHeight;
    return { px, py };
  };

  const clientToLonLat = (e: React.MouseEvent<SVGSVGElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    const [minLon, minLat, maxLon, maxLat] = viewBounds;
    const lon = minLon + rx * (maxLon - minLon);
    const lat = maxLat - ry * (maxLat - minLat);
    return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
  };

  const handleZoom = (factor: number) => {
    const [minLon, minLat, maxLon, maxLat] = viewBounds;
    const cx = (minLon + maxLon) / 2;
    const cy = (minLat + maxLat) / 2;
    const halfW = ((maxLon - minLon) / 2) * factor;
    const halfH = ((maxLat - minLat) / 2) * factor;
    setViewBounds([cx - halfW, cy - halfH, cx + halfW, cy + halfH]);
  };

  const handleFitAoi = () => {
    setViewBounds(boundsForRing(aoiRing ?? initialStudyExtract?.aoiRing));
  };

  // Basemap tiles synced with geographic viewBounds
  const basemapTiles = useMemo(() => {
    if (basemap === 'topo_grid') return [];
    const [minLon, minLat, maxLon, maxLat] = viewBounds;
    const lonSpan = maxLon - minLon;
    const z = lonSpan > 0.12 ? 12 : lonSpan > 0.05 ? 14 : lonSpan > 0.015 ? 15 : 16;
    const tl = lonLatToTile(minLon, maxLat, z);
    const br = lonLatToTile(maxLon, minLat, z);
    const startX = Math.floor(tl.x);
    const endX = Math.floor(br.x);
    const startY = Math.floor(tl.y);
    const endY = Math.floor(br.y);

    const tiles: Array<{ key: string; url: string; left: number; top: number; width: number; height: number }> = [];
    for (let tx = startX; tx <= endX; tx++) {
      for (let ty = startY; ty <= endY; ty++) {
        if (tiles.length > 36) break;
        const nw = tileToLonLat(tx, ty, z);
        const se = tileToLonLat(tx + 1, ty + 1, z);
        const left = ((nw.lon - minLon) / Math.max(1e-7, maxLon - minLon)) * 100;
        const width = ((se.lon - nw.lon) / Math.max(1e-7, maxLon - minLon)) * 100;
        const top = ((maxLat - nw.lat) / Math.max(1e-7, maxLat - minLat)) * 100;
        const height = ((nw.lat - se.lat) / Math.max(1e-7, maxLat - minLat)) * 100;
        const url =
          basemap === 'satellite'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`
            : `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
        tiles.push({ key: `${basemap}-${z}-${tx}-${ty}`, url, left, top, width, height });
      }
    }
    return tiles;
  }, [basemap, viewBounds]);

  // ==========================================
  // 3. MAP MOUSE INTERACTIONS (Draw / Edit AOI / Pan)
  // ==========================================
  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = clientToLonLat(e);
    if (toolMode === 'draw_polygon') {
      setDraftVertices((prev) => [...prev, pt]);
      return;
    }
    if (toolMode === 'draw_rect') {
      if (!rectFirstCorner) {
        setRectFirstCorner(pt);
      } else {
        const minX = Math.min(rectFirstCorner[0], pt[0]);
        const maxX = Math.max(rectFirstCorner[0], pt[0]);
        const minY = Math.min(rectFirstCorner[1], pt[1]);
        const maxY = Math.max(rectFirstCorner[1], pt[1]);
        if (Math.abs(maxX - minX) > 1e-5 && Math.abs(maxY - minY) > 1e-5) {
          const closed: [number, number][] = [
            [minX, minY],
            [maxX, minY],
            [maxX, maxY],
            [minX, maxY],
            [minX, minY],
          ];
          setAoiRing(closed);
          setRawCollection(null);
          setPrepValidationSummary(null);
          setEpicResult(null);
          void persistWorkspace({ aoiRing: closed, rawCollection: null, epicResult: null, urbanDiagnosis: null }, closed);
        }
        setRectFirstCorner(null);
        setToolMode('pan');
      }
      return;
    }
    if (toolMode === 'pan') {
      isPanningRef.current = { clientX: e.clientX, clientY: e.clientY, orig: viewBounds };
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = clientToLonLat(e);
    setCursorLonLat(pt);
    setHoverLonLat(pt);

    if (toolMode === 'edit_vertices' && draggingVertexIdx !== null && aoiRing) {
      const openPts = aoiRing.slice(0, -1);
      if (draggingVertexIdx >= 0 && draggingVertexIdx < openPts.length) {
        const nextOpen = openPts.map((v, i) => (i === draggingVertexIdx ? pt : v));
        setAoiRing(cleanRingCoords(nextOpen));
      }
      return;
    }

    if (isPanningRef.current && toolMode === 'pan') {
      const rect = e.currentTarget.getBoundingClientRect();
      const dxPx = e.clientX - isPanningRef.current.clientX;
      const dyPx = e.clientY - isPanningRef.current.clientY;
      const [minLon, minLat, maxLon, maxLat] = isPanningRef.current.orig;
      const dLon = -(dxPx / Math.max(1, rect.width)) * (maxLon - minLon);
      const dLat = (dyPx / Math.max(1, rect.height)) * (maxLat - minLat);
      setViewBounds([minLon + dLon, minLat + dLat, maxLon + dLon, maxLat + dLat]);
    }
  };

  const handleSvgMouseUp = () => {
    isPanningRef.current = null;
    if (draggingVertexIdx !== null) {
      setDraggingVertexIdx(null);
      if (aoiRing) {
        void persistWorkspace({ aoiRing }, aoiRing);
      }
    }
  };

  const handleFinishPolygon = () => {
    if (draftVertices.length < 3) return;
    const closed = cleanRingCoords(draftVertices);
    setAoiRing(closed);
    setDraftVertices([]);
    setToolMode('pan');
    setRawCollection(null);
    setPrepValidationSummary(null);
    setEpicResult(null);
    void persistWorkspace({ aoiRing: closed, rawCollection: null, epicResult: null, urbanDiagnosis: null }, closed);
  };

  const handleDeleteAoi = () => {
    setAoiRing(null);
    setDraftVertices([]);
    setRectFirstCorner(null);
    setRawCollection(null);
    setPrepValidationSummary(null);
    setEpicResult(null);
    setSelectedCellId(null);
    setToolMode('draw_polygon');
    void persistWorkspace({ aoiRing: null, rawCollection: null, epicResult: null, urbanDiagnosis: null }, null);
  };

  const handleInsertMidpoint = (edgeIdx: number) => {
    if (!aoiRing || aoiRing.length < 4) return;
    const open = aoiRing.slice(0, -1);
    const a = open[edgeIdx];
    const b = open[(edgeIdx + 1) % open.length];
    const mid: [number, number] = [
      Number(((a[0] + b[0]) / 2).toFixed(6)),
      Number(((a[1] + b[1]) / 2).toFixed(6)),
    ];
    const nextOpen = [...open.slice(0, edgeIdx + 1), mid, ...open.slice(edgeIdx + 1)];
    const closed = cleanRingCoords(nextOpen);
    setAoiRing(closed);
    setActiveEditVertexIdx(edgeIdx + 1);
    void persistWorkspace({ aoiRing: closed }, closed);
  };

  const handleRemoveVertex = (vIdx: number) => {
    if (!aoiRing) return;
    const open = aoiRing.slice(0, -1);
    if (open.length <= 3) return;
    const nextOpen = open.filter((_, i) => i !== vIdx);
    const closed = cleanRingCoords(nextOpen);
    setAoiRing(closed);
    setActiveEditVertexIdx(null);
    void persistWorkspace({ aoiRing: closed }, closed);
  };

  // ==========================================
  // 4. SEQUENTIAL PIPELINE EXECUTION STEPS
  // ==========================================
  const handleImportAoiGeoJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const normalizedFc = normalizeGeoJsonCrsToWgs84(json, null, { userCrs: importCrs || null }).featureCollection;
      const feat =
        normalizedFc.type === 'FeatureCollection'
          ? normalizedFc.features?.[0]
          : normalizedFc.type === 'Feature'
          ? normalizedFc
          : { type: 'Feature', geometry: json };
      const geom = feat?.geometry;
      const rawCoords =
        geom?.type === 'Polygon'
          ? geom.coordinates?.[0]
          : geom?.type === 'MultiPolygon'
          ? geom.coordinates?.[0]?.[0]
          : null;
      if (!Array.isArray(rawCoords) || rawCoords.length < 3) {
        setStatusError(msg(language, 'ملف GeoJSON لا يحتوي على مضلع AOI صالح.', 'GeoJSON AOI invalide.', 'Invalid AOI GeoJSON.'));
        return;
      }
      const norm = rawCoords.map((c: [number, number]): [number, number] => [c[0], c[1]]);
      const closed = cleanRingCoords(norm);
      setAoiRing(closed);
      setViewBounds(boundsForRing(closed));
      setRawCollection(null);
      setAcquisitionReport(null);
      setPrepValidationSummary(null);
      setEpicResult(null);
      setStatusError('');
      setStatusMessage(msg(language, `تم استيراد منطقة الدراسة AOI من ${file.name}.`, `AOI importée depuis ${file.name}.`, `AOI imported from ${file.name}.`));
      await persistWorkspace(
        {
          aoiRing: closed,
          rawCollection: null,
          acquisitionReport: null,
          epicResult: null,
          urbanDiagnosis: null,
        },
        closed
      );
    } catch (err: any) {
      setStatusError(describeImportError(err) || msg(language, 'تعذر قراءة ملف GeoJSON.', 'Erreur de lecture GeoJSON.', 'Could not read the GeoJSON file.'));
    }
    e.target.value = '';
  };

  const handleUploadPrimaryData = async (e: React.ChangeEvent<HTMLInputElement>, isBaseline = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBusy(true);
    try {
      const parsedResult = await parseMultiFormatGisFile(file, { userCrs: importCrs || null });
      const parsed = parsedResult.collection;
      const crsLabel = parsedResult.detectedCrs.crs;
      if (parsedResult.warnings.length) setImportWarnings(parsedResult.warnings);
      if (isBaseline) {
        setBaselineCollection(parsed);
        setStatusMessage(
          msg(language, `تم تحميل طبقة الأساس (${file.name} • ${crsLabel}): ${parsed.buildings.length} بناية.`, `Baseline chargée (${file.name} • ${crsLabel}).`, `Baseline loaded (${file.name} • ${crsLabel}).`)
        );
        await persistWorkspace({ baselineCollection: parsed });
      } else {
        setUploadedCollection(parsed);
        setUploadedFileName(file.name);
        setUploadedCrs(crsLabel);
        setRawCollection(parsed);
        setSourceMode('uploaded_files');
        setAcquisitionReport(null);
        setPrepValidationSummary(null);
        setEpicResult(null);
        setStatusMessage(
          msg(language, `تم استيراد ${file.name} (${parsedResult.format.toUpperCase()} • CRS: ${crsLabel}): ${parsed.buildings.length} بناية، ${parsed.roads.length} طريق، ${parsed.amenities.length} خدمة.`, `${file.name} importé (${parsedResult.format.toUpperCase()} • CRS: ${crsLabel}) : ${parsed.buildings.length} bât., ${parsed.roads.length} voies, ${parsed.amenities.length} services.`, `${file.name} imported (${parsedResult.format.toUpperCase()} • CRS: ${crsLabel}): ${parsed.buildings.length} buildings, ${parsed.roads.length} roads, ${parsed.amenities.length} services.`)
        );
        await persistWorkspace({
          uploadedCollection: parsed,
          uploadedFileName: file.name,
          uploadedCrs: crsLabel,
          rawCollection: parsed,
          acquisitionReport: null,
          epicResult: null,
          urbanDiagnosis: null,
        });
      }
      setStatusError('');
    } catch (err: any) {
      setStatusError(
        describeImportError(err) ||
          msg(language, 'فشل تحليل الملف الجغرافي.', 'Échec de lecture du fichier SIG.', 'Failed to read the GIS file.')
      );
    } finally {
      setIsBusy(false);
    }
    e.target.value = '';
  };

  const handleUploadExtraBuildings = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBusy(true);
    try {
      const parsedResult = await parseMultiFormatGisFile(file, { userCrs: importCrs || null });
      const parsed = parsedResult.collection;
      if (parsed.buildings.length === 0) {
        setStatusError(msg(language, 'الملف المضاف لا يحتوي على بصمات مباني.', 'Aucune empreinte bâtiment détectée.', 'No building footprint detected.'));
        return;
      }
      setExtraBuildings((prev) => [...prev, { name: file.name, features: parsed.buildings }]);
      setStatusError('');
      setStatusMessage(
        msg(language, `تمت إضافة ${parsed.buildings.length} بصمة مباني للدمج وإزالة التكرار (${file.name} • CRS: ${parsedResult.detectedCrs.crs}).`, `${parsed.buildings.length} bâtiments ajoutés pour fusion/déduplication (${parsedResult.detectedCrs.crs}).`, `${parsed.buildings.length} buildings added for merge/deduplication (${parsedResult.detectedCrs.crs}).`)
      );
    } catch (err: any) {
      setStatusError(describeImportError(err) || msg(language, 'ملف المباني المضافة غير صالح.', 'Fichier bâtiments invalide.', 'Invalid buildings file.'));
    } finally {
      setIsBusy(false);
    }
    e.target.value = '';
  };

  // Step 2-3: Load / Prepare Sources (Multi-Source Priority + Auto-Fallback) & Validate Data
  const handlePrepareAndValidate = async (): Promise<{
    data: EpicGeoCollection;
    report: EpicDataAcquisitionReport;
    spectralStat?: EpicSpectralStatus;
  } | null> => {
    if (!activeStudy) {
      setStatusError('No data available for this project.');
      return null;
    }
    if (!aoiRing || aoiRing.length < 4) {
      setStatusError('Draw or import a study area to start the analysis.');
      return null;
    }

    setIsBusy(true);
    setStatusError('');
    try {
      const acquired = await acquireEpicStudyData({
        aoiRing,
        sourceMode,
        study: activeStudy,
        gisLayers,
        uploadedCollection,
        uploadedSourceName: uploadedFileName,
        uploadedCrs,
        onStatus: (m) => setStatusMessage(m),
      });

      const data = acquired.collection;
      const report = acquired.report;
      setAcquisitionReport(report);

      if (enableChange && sourceMode === 'live_osm' && baselineDate) {
        setStatusMessage(msg(language, `جاري جلب طبقة الأساس (${baselineDate})...`, `Requête baseline Overpass (${baselineDate})...`, `Requesting Overpass baseline (${baselineDate})...`));
        const baseOsm = await fetchLiveOverpassResilient(aoiRing, baselineDate, (m) => setStatusMessage(m));
        if (!baseOsm.failedCompletely) {
          setBaselineCollection(baseOsm.collection);
        } else {
          report.warnings.push(
            msg(language, `تعذر جلب طبقة الأساس التاريخية (${baselineDate}) من Overpass: ${baseOsm.failureReason}`, `Échec baseline Overpass (${baselineDate}) : ${baseOsm.failureReason}`, `Overpass baseline failed (${baselineDate}): ${baseOsm.failureReason}`)
          );
        }
      }

      let spectralStat: EpicSpectralStatus | undefined = undefined;
      if (enableSpectral) {
        const end = new Date().toISOString().slice(0, 10);
        const start = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
        spectralStat = await querySentinel2Stac(aoiRing, start, end);
        setSpectralStatus(spectralStat);
      } else {
        setSpectralStatus(undefined);
      }

      setRawCollection(data);

      // Prepare & Validate (Fusion/Dedup/Repair/Slivers + intersects(AOI))
      const cen = ringCentroid(aoiRing);
      const proj = localProjection(cen[0], cen[1]);
      const fused = fuseAndDeduplicateBuildings(
        [{ name: report.effectiveSourceLabel || sourceMode, features: data.buildings }, ...extraBuildings],
        aoiRing,
        proj
      );
      const roadsPrep = prepareRoads(data.roads, aoiRing, proj);

      const issues: string[] = [...report.warnings];
      const bStatus = report.domains.buildings;
      const rStatus = report.domains.roads;
      const sStatus = report.domains.services;

      const buildingsFailedNoFallback = bStatus.status === 'failed' && extraBuildings.length === 0;
      const keptBuildingsVal: number | null = buildingsFailedNoFallback ? null : fused.report.kept;
      const keptRoadsVal: number | null = rStatus.status === 'failed' ? null : roadsPrep.report.kept;
      const keptServicesVal: number | null = sStatus.status === 'failed' ? null : data.amenities.length;

      if (buildingsFailedNoFallback) {
        issues.push(
          msg(language, `بيانات المباني غير متوفرة (${bStatus.reason || 'OSM request failed'}). لم يتم اعتبار المنطقة خالية من المباني.`, `Données bâtiments indisponibles (${bStatus.reason || 'OSM request failed'}). Zone non considérée comme vide.`, `Building data unavailable (${bStatus.reason || 'OSM request failed'}). The area is NOT treated as empty.`)
        );
      } else if (fused.buildings.length === 0) {
        issues.push(
          msg(language, '0 مباني مرصودة داخل نطاق AOI من المصدر الحالي.', '0 bâtiment trouvé dans la zone AOI pour cette source.', '0 buildings found in the AOI for this source.')
        );
      }

      if (rStatus.status === 'failed') {
        issues.push(msg(language, `بيانات الطرق غير متوفرة (${rStatus.reason}).`, `Voirie indisponible (${rStatus.reason}).`, `Roads unavailable (${rStatus.reason}).`));
      } else if (roadsPrep.roads.length === 0) {
        issues.push(msg(language, 'لا توجد شبكة طرق مسجلة داخل النطاق.', 'Aucune voirie enregistrée dans la zone AOI.', 'No road recorded in the AOI.'));
      }

      if (sStatus.status === 'failed') {
        issues.push(msg(language, `بيانات الخدمات غير متوفرة (${sStatus.reason}).`, `Services indisponibles (${sStatus.reason}).`, `Services unavailable (${sStatus.reason}).`));
      } else if (data.amenities.length === 0) {
        issues.push(msg(language, 'نقص بيانات التجهيزات والخدمات (0 خدمات).', '0 service/équipement détecté dans la zone.', '0 services/facilities detected in the area.'));
      }

      if (!enableSpectral) {
        issues.push(msg(language, 'لا توجد طبقة Sentinel-2 ثنائية؛ قيم NDVI/NDBI تبقى null دون افتراض.', 'Pas de raster Sentinel-2 : NDVI/NDBI restent null.', 'No Sentinel-2 raster: NDVI/NDBI stay null.'));
      }

      setPrepValidationSummary({
        prepared: true,
        validated: true,
        keptBuildings: keptBuildingsVal,
        buildingsUnavailableReason: buildingsFailedNoFallback ? bStatus.reason : undefined,
        repaired: fused.report.repaired,
        duplicates: fused.report.duplicates,
        slivers: fused.report.slivers,
        outsideAoi: fused.report.outsideAoi,
        keptRoads: keptRoadsVal,
        amenities: keptServicesVal,
        issues,
      });

      const bSummaryTxt =
        keptBuildingsVal === null
          ? msg(language, 'المباني: غير متوفرة (فشل المصدر)', 'Bâtiments : indisponibles (échec source)', 'Buildings: unavailable (source failed)')
          : msg(language, `${keptBuildingsVal} بناية نظيفة`, `${keptBuildingsVal} bât. nettoyés`, `${keptBuildingsVal} buildings cleaned`);

      setStatusMessage(
        msg(language, `اكتمل التجهيز (${report.effectiveSourceLabel} • ${report.analysisCrs}): ${bSummaryTxt} و${roadsPrep.report.kept} طريق.`, `Préparation OK (${report.effectiveSourceLabel} • ${report.analysisCrs}) : ${bSummaryTxt}, ${roadsPrep.report.kept} routes.`, `Preparation OK (${report.effectiveSourceLabel} • ${report.analysisCrs}): ${bSummaryTxt}, ${roadsPrep.report.kept} roads.`)
      );
      await persistWorkspace({
        rawCollection: data,
        acquisitionReport: report,
        spectralStatus: spectralStat,
      });
      return { data, report, spectralStat };
    } catch (err: any) {
      setStatusError(err?.message || msg(language, 'حدث خطأ أثناء تجهيز البيانات.', 'Erreur de préparation des données.', 'Data preparation error.'));
      return null;
    } finally {
      setIsBusy(false);
    }
  };

  // Step 4-8: Build Grid -> 30 Indicators -> Random Forest -> Thematic Maps -> Statistics -> Diagnosis
  const handleRunEpicAnalysis = async () => {
    if (!activeStudy) {
      setStatusError('No data available for this project.');
      return;
    }
    if (!aoiRing || aoiRing.length < 4) {
      setStatusError('Draw or import a study area to start the analysis.');
      return;
    }

    let dataToUse = rawCollection;
    let reportToUse = acquisitionReport;
    let specToUse = spectralStatus;

    if (!dataToUse || !reportToUse) {
      const prepared = await handlePrepareAndValidate();
      if (!prepared) return;
      dataToUse = prepared.data;
      reportToUse = prepared.report;
      specToUse = prepared.spectralStat;
    }

    setIsBusy(true);
    setStatusError('');
    try {
      const parsedCustom = Math.max(25, Math.min(2000, Number(customSizeInput) || 100));
      const effectiveStep = isCustomSizeMode ? parsedCustom : cellSize;

      const cfg: EpicAnalysisConfig = {
        sourceMode,
        cellSize: effectiveStep,
        enableChangeDetection: enableChange,
        baselineDate,
        enableSpectralQuery: enableSpectral,
        manualLabels,
      };

      const adapterRes = runUrbanAnalysis({
        projectId: activeStudy.id,
        study: activeStudy,
        aoi: aoiRing,
        layers: gisLayers,
        uploadedData: uploadedCollection,
        acquiredCollection: dataToUse,
        extraBuildingSets: extraBuildings,
        baselineData: enableChange ? baselineCollection : null,
        spectralStatus: specToUse,
        acquisitionReport: reportToUse,
        analysisSettings: cfg,
      });

      if (!adapterRes.ok) {
        setStatusError(adapterRes.message);
        return;
      }

      const res = adapterRes.result;
      setEpicResult(res);
      setSelectedCellId(res.cells[0]?.id || null);

      await persistWorkspace({
        aoiRing,
        config: cfg,
        rawCollection: dataToUse,
        acquisitionReport: reportToUse,
        spectralStatus: specToUse,
        epicResult: res,
        urbanDiagnosis: adapterRes.diagnosis,
      });

      if (onSaveStudy) {
        await onSaveStudy({
          ...activeStudy,
          dssState: {
            ...(activeStudy.dssState || {}),
            epicConfig: cfg,
          },
          updatedAt: new Date().toISOString().split('T')[0],
        });
      }

      const buildingsMissingMsg =
        res.quality.buildings.kept === 0 && reportToUse.domains.buildings.status !== 'failed'
          ? ' — Building layer not loaded.'
          : '';
      const warnSuffix =
        reportToUse.domains.buildings.status === 'failed'
          ? msg(language, ' (تحذير: بيانات المباني غير متوفرة)', ' (Avertissement : bâti indisponible)', ' (Warning: building data unavailable)')
          : buildingsMissingMsg;

      setStatusMessage(
        msg(language, `اكتمل تحليل EPIC (${reportToUse.effectiveSourceLabel}): ${res.cells.length} خلية (${res.cellSize}×${res.cellSize} م) • 30 مؤشراً${warnSuffix}.`, `Analyse EPIC terminée (${reportToUse.effectiveSourceLabel}) : ${res.cells.length} cellules (${res.cellSize} m) • 30 indicateurs${warnSuffix}.`, `EPIC analysis completed (${reportToUse.effectiveSourceLabel}): ${res.cells.length} cells (${res.cellSize} m) • 30 indicators${warnSuffix}.`)
      );
    } catch (err: any) {
      setStatusError(err?.message || msg(language, 'تعذر تشغيل تحليل EPIC.', 'Erreur d’exécution EPIC.', 'EPIC execution error.'));
    } finally {
      setIsBusy(false);
    }
  };

  // Retrain RF after manual cell labeling
  const handleRetrainManual = async () => {
    if (!epicResult) return;
    const updated = retrainEpicResult(epicResult, manualLabels);
    setEpicResult(updated);
    setStatusMessage(
      msg(language, `تمت إعادة تدريب Random Forest على ${Object.keys(manualLabels).length} خلية معدّلة يدوياً.`, `Random Forest ré-entraîné sur ${Object.keys(manualLabels).length} labels manuels.`, `Random Forest retrained on ${Object.keys(manualLabels).length} manual labels.`)
    );
    await persistWorkspace({
      epicResult: updated,
      urbanDiagnosis: deriveUrbanDiagnosisFromEpic(updated),
    });
  };

  // Thematic Classification + Legend
  const thematic = useMemo(() => {
    if (!epicResult) return null;
    const custom = customBreaksText
      .split(/[;,\s]+/)
      .map(Number)
      .filter((v) => Number.isFinite(v));
    return computeThematicClassification(epicResult.cells, thematicMode, selectedIndicator, language, {
      method: classMethod,
      customBreaks: custom,
    });
  }, [epicResult, thematicMode, selectedIndicator, language, classMethod, customBreaksText]);

  // Separate Interpretation Layer: Urban Diagnosis
  const urbanDiagnosis = useMemo(() => {
    if (!epicResult) return null;
    return deriveUrbanDiagnosisFromEpic(epicResult);
  }, [epicResult]);

  // Quality Control metrics derived strictly from actual EPIC outputs
  const qualityAudit = useMemo(() => {
    if (!epicResult) return null;
    const qb = epicResult.quality.buildings;
    const qr = epicResult.quality.roads;
    const missingBldCells = epicResult.cells.filter((c) =>
      c.flags.includes('possible_missing_buildings')
    ).length;
    const lowConfCells = epicResult.cells.filter((c) => c.prob < 0.5).length;
    const emptyCells = epicResult.cells.filter((c) => (c.ind.bld_count ?? 0) === 0).length;

    const acqBld = epicResult.acquisitionReport?.domains.buildings;
    const acqRoad = epicResult.acquisitionReport?.domains.roads;
    const acqSvc = epicResult.acquisitionReport?.domains.services;

    const missingSources: string[] = [];
    if (acqBld?.status === 'failed') {
      missingSources.push(
        msg(language, `بيانات المباني غير متوفرة (${acqBld.reason || 'OSM request failed'})`, `Données bâti indisponibles (${acqBld.reason || 'OSM request failed'})`, `Building data unavailable (${acqBld.reason || 'OSM request failed'})`)
      );
    } else if (qb.kept === 0) {
      missingSources.push(msg(language, '0 بنايات مرصودة داخل نطاق AOI', '0 bâtiment dans l’AOI', '0 buildings in the AOI'));
    }

    if (acqRoad?.status === 'failed') {
      missingSources.push(msg(language, `بيانات الطرق غير متوفرة (${acqRoad.reason})`, `Voirie indisponible (${acqRoad.reason})`, `Roads unavailable (${acqRoad.reason})`));
    } else if (qr.kept === 0) {
      missingSources.push(msg(language, 'غياب شبكة الطرق', 'Absence de voirie', 'No road network'));
    }

    if (acqSvc?.status === 'failed') {
      missingSources.push(msg(language, `بيانات الخدمات غير متوفرة (${acqSvc.reason})`, `Services indisponibles (${acqSvc.reason})`, `Services unavailable (${acqSvc.reason})`));
    } else if (epicResult.amenities.length === 0) {
      missingSources.push(msg(language, 'غياب التجهيزات والخدمات', 'Absence d’équipements/services', 'No facilities/services'));
    }

    if (epicResult.spectral.mode !== 'computed_user_grid') {
      missingSources.push(msg(language, 'غياب الطبقة الطيفية Sentinel-2 (NDVI/NDBI = null)', 'Couche spectrale absente (NDVI/NDBI null)', 'No spectral layer (NDVI/NDBI null)'));
    }

    let completeness = 100;
    if (acqBld?.status === 'failed' || qb.kept === 0) completeness -= 30;
    if (acqRoad?.status === 'failed' || qr.kept === 0) completeness -= 20;
    if (acqSvc?.status === 'failed' || epicResult.amenities.length === 0) completeness -= 15;
    if (missingBldCells > Math.max(2, epicResult.cells.length * 0.2)) completeness -= 15;
    if (lowConfCells > epicResult.cells.length * 0.35) completeness -= 10;
    completeness = Math.max(0, completeness);

    return {
      completeness,
      missingBldCells,
      lowConfCells,
      emptyCells,
      missingSources,
      droppedTotal: Object.values(qb.dropped).reduce((a, b) => a + b, 0),
    };
  }, [epicResult, language]);

  const selectedCell = useMemo(() => {
    if (!epicResult || !selectedCellId) return null;
    return epicResult.cells.find((c) => c.id === selectedCellId) || null;
  }, [epicResult, selectedCellId]);

  const aoiAreaKm2 = useMemo(() => {
    if (!aoiRing || aoiRing.length < 4) return 0;
    return geodesicPolygonAreaM2(aoiRing) / 1e6;
  }, [aoiRing]);

  const pipelineSteps = [
    { id: 1, label: msg(language, '1. رسم AOI', '1. AOI', '1. AOI'), done: !!(aoiRing && aoiRing.length >= 4) },
    { id: 2, label: msg(language, '2. المصادر', '2. Sources', '2. Sources'), done: !!rawCollection || !!epicResult },
    { id: 3, label: msg(language, '3. تجهيز البيانات', '3. Préparer', '3. Prepare'), done: !!prepValidationSummary?.prepared || !!epicResult },
    { id: 4, label: msg(language, '4. التحقق', '4. Valider', '4. Validate'), done: !!prepValidationSummary?.validated || !!epicResult },
    { id: 5, label: msg(language, '5. الشبكة', '5. Grille', '5. Grid'), done: !!epicResult },
    { id: 6, label: msg(language, '6. 30 مؤشر', '6. Indicateurs', '6. Indicators'), done: !!epicResult },
    { id: 7, label: msg(language, '7. التحليل RF', '7. Analyse', '7. Analysis'), done: !!epicResult },
    { id: 8, label: msg(language, '8. الخرائط الموضوعاتية', '8. Thématique', '8. Thematic'), done: !!thematic },
    { id: 9, label: msg(language, '9. الإحصائيات', '9. Stats', '9. Stats'), done: !!epicResult?.summary },
    { id: 10, label: msg(language, '10. فحص الجودة', '10. Qualité', '10. Quality'), done: !!qualityAudit },
    { id: 11, label: msg(language, '11. التشخيص الحضري', '11. Diagnostic', '11. Diagnosis'), done: !!urbanDiagnosis },
    { id: 12, label: msg(language, '12. التصدير / النقل', '12. Export', '12. Export'), done: !!lastHandoff && lastHandoff.studyId === activeStudy?.id },
  ];

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendToUrbanProgramming = async () => {
    if (!activeStudy || !epicResult || !urbanDiagnosis || !qualityAudit) return;
    const handoff = buildEpicToProgrammingHandoff({
      study: activeStudy,
      epic: epicResult,
      diagnosis: urbanDiagnosis,
      completenessScorePct: qualityAudit.completeness,
      rawDataCount: rawCollection?.rawCount || epicResult.buildings.length + epicResult.roads.length,
    });
    await onSendToProgramming(handoff);
    setHandoffSuccessMsg(
      msg(language, 'تم إرسال مخرجات التشخيص الحضري المنظمة إلى وحدة البرمجة العمرانية بنجاح.', 'Diagnostic urbain structuré transféré vers Programmation Urbaine.', 'Structured urban diagnosis sent to Urban Programming.')
    );
  };

  const pythonSpec = useMemo(
    () =>
      buildRegionalPythonPipelineSpec({
        studyRef: activeStudy?.reference || 'AOI-DZ',
        cellSize: isCustomSizeMode ? Number(customSizeInput) || 100 : cellSize,
        baselineDate: enableChange ? baselineDate : undefined,
        useOverture: true,
        useSentinel2: enableSpectral,
      }),
    [activeStudy?.reference, cellSize, customSizeInput, isCustomSizeMode, enableChange, baselineDate, enableSpectral]
  );

  return (
    <div className="space-y-4" data-testid="epic-urban-analysis-view">
      {/* Top Pipeline Stepper + Study Selector + Grid Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Cpu className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900">EPIC Urban Analysis</h2>
              <p className="text-[11px] text-slate-500">
                {msg(language, 'محرك التحليل الجغرافي الحضري المستقل: الخريطة، الشبكة، المؤشرات، الجودة والتشخيص', 'Moteur Géospatial Urbain Indépendant : Carte, Grille, 30 Indicateurs, Qualité & Diagnostic', 'Map, grid, 30 indicators, quality & diagnosis')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Active study is provided by the global project context (TopBar). */}

            {/* Grid Size Selector: 50m, 100m, 250m, Custom */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1" data-testid="epic-grid-size-selector">
              {[50, 100, 250].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  data-testid={`epic-grid-${sz}`}
                  onClick={() => {
                    setIsCustomSizeMode(false);
                    setCellSize(sz);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold whitespace-nowrap transition-colors ${
                    !isCustomSizeMode && cellSize === sz
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {sz} m
                </button>
              ))}
              <button
                type="button"
                data-testid="epic-grid-custom-btn"
                onClick={() => setIsCustomSizeMode(true)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                  isCustomSizeMode
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                {msg(language, 'مخصص', 'Custom', 'Custom')}
              </button>
              {isCustomSizeMode && (
                <input
                  type="number"
                  min={25}
                  max={2000}
                  step={5}
                  data-testid="epic-grid-custom-input"
                  value={customSizeInput}
                  onChange={(e) => setCustomSizeInput(e.target.value)}
                  className="w-16 px-2 py-0.5 text-[11px] font-mono font-bold bg-white border border-blue-300 rounded-lg text-slate-900"
                />
              )}
            </div>

            <button
              type="button"
              disabled={isBusy || !aoiRing}
              data-testid="epic-run-pipeline-btn"
              onClick={handleRunEpicAnalysis}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold whitespace-nowrap shadow-xs"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>{msg(language, 'تشغيل التحليل الكامل', 'Lancer Analyse EPIC', 'Run EPIC analysis')}</span>
            </button>
          </div>
        </div>

        {/* Sequential Workflow Strip (Strictly NO Programming Stage) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {pipelineSteps.map((st, idx) => (
            <React.Fragment key={st.id}>
              <span
                className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border ${
                  st.done
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                {st.label}
              </span>
              {idx < pipelineSteps.length - 1 && (
                <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
              )}
            </React.Fragment>
          ))}
        </div>

        {(statusMessage || statusError) && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
              statusError
                ? 'bg-rose-50 border border-rose-200 text-rose-800'
                : 'bg-blue-50 border border-blue-200 text-blue-900'
            }`}
          >
            <span>{statusError || statusMessage}</span>
            <button
              type="button"
              onClick={() => {
                setStatusError('');
                setStatusMessage('');
              }}
              className="text-[11px] underline"
            >
              {msg(language, 'إغلاق', 'Fermer', 'Close')}
            </button>
          </div>
        )}
      </div>

      {/* Main Map-First Workspace: 70%+ Map Canvas + Compact Docked Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* DOMINANT PRIMARY MAP CANVAS (8 cols on XL = ~67-72%) */}
        <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          {/* Map Toolbar: AOI Tools + Layer Toggles + Basemap + Zoom */}
          <div className="p-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setToolMode('pan')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                  toolMode === 'pan' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span>{msg(language, 'تحريك', 'Naviguer', 'Navigate')}</span>
              </button>

              <button
                type="button"
                data-testid="epic-draw-poly-btn"
                onClick={() => {
                  setToolMode('draw_polygon');
                  setDraftVertices([]);
                  setRectFirstCorner(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                  toolMode === 'draw_polygon' ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-blue-50'
                }`}
              >
                <Pentagon className="w-3.5 h-3.5" />
                <span>{msg(language, 'رسم AOI مضلع', 'Polygone AOI', 'AOI polygon')}</span>
              </button>

              <button
                type="button"
                data-testid="epic-draw-rect-btn"
                onClick={() => {
                  setToolMode('draw_rect');
                  setDraftVertices([]);
                  setRectFirstCorner(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                  toolMode === 'draw_rect' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                <span>{msg(language, 'رسم AOI مستطيل', 'Rectangle AOI', 'AOI rectangle')}</span>
              </button>

              <button
                type="button"
                disabled={!aoiRing || aoiRing.length < 4}
                data-testid="epic-edit-aoi-btn"
                onClick={() => {
                  setToolMode(toolMode === 'edit_vertices' ? 'pan' : 'edit_vertices');
                  setActiveEditVertexIdx(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap disabled:opacity-40 ${
                  toolMode === 'edit_vertices' ? 'bg-amber-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-amber-50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{msg(language, 'تعديل الحدود', 'Éditer AOI', 'Edit AOI')}</span>
              </button>

              {toolMode === 'draw_polygon' && draftVertices.length >= 3 && (
                <button
                  type="button"
                  data-testid="epic-finish-poly-btn"
                  onClick={handleFinishPolygon}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500 text-white hover:bg-amber-600 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{msg(language, 'إنهاء المضلع', 'Terminer', 'Finish')}</span>
                </button>
              )}

              {aoiRing && (
                <button
                  type="button"
                  data-testid="epic-delete-aoi-btn"
                  onClick={handleDeleteAoi}
                  title={msg(language, 'حذف وإعادة رسم AOI', 'Supprimer & redessiner AOI', 'Delete & redraw AOI')}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 whitespace-nowrap"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{msg(language, 'حذف AOI', 'Effacer', 'Clear')}</span>
                </button>
              )}

              <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5 text-blue-600" />
                <span>{msg(language, 'استيراد AOI GeoJSON', 'Import AOI', 'Import AOI')}</span>
                <input type="file" accept=".geojson,.json" onChange={handleImportAoiGeoJson} className="hidden" />
              </label>
            </div>

            {/* Basemap + Zoom */}
            <div className="flex items-center gap-1.5">
              <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                {(['osm', 'satellite', 'topo_grid'] as BasemapType[]).map((bm) => (
                  <button
                    key={bm}
                    type="button"
                    onClick={() => setBasemap(bm)}
                    className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 ${
                      basemap === bm ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {bm === 'osm' ? <MapIcon className="w-3 h-3" /> : bm === 'satellite' ? <Satellite className="w-3 h-3" /> : <Grid className="w-3 h-3" />}
                    <span>{bm === 'osm' ? 'OSM' : bm === 'satellite' ? 'SAT' : 'GRID'}</span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => handleZoom(0.72)} className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100">
                <ZoomIn className="w-3.5 h-3.5 text-slate-700" />
              </button>
              <button type="button" onClick={() => handleZoom(1.38)} className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100">
                <ZoomOut className="w-3.5 h-3.5 text-slate-700" />
              </button>
              <button type="button" onClick={handleFitAoi} title={msg(language, 'ملاءمة AOI', 'Centrer AOI', 'Centre AOI')} className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100">
                <Maximize2 className="w-3.5 h-3.5 text-slate-700" />
              </button>
            </div>
          </div>

          {/* Thematic Selector Strip Directly Above Map */}
          <div className="px-3 py-2 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5" data-testid="epic-thematic-controls">
              <span className="font-bold text-slate-500">{msg(language, 'الخريطة الموضوعاتية:', 'Carte thématique :', 'Thematic map:')}</span>
              {(
                [
                  { id: 'class', label: msg(language, 'شدة التعمير', 'Intensité bâtie', 'Built-up intensity') },
                  { id: 'indicator', label: msg(language, 'مؤشر عددي (30)', 'Indicateur (30)', 'Indicator (30)') },
                  { id: 'confidence', label: msg(language, 'ثقة النموذج', 'Confiance RF', 'RF confidence') },
                  { id: 'change', label: msg(language, 'كشف التغير', 'Changement', 'Change') },
                  { id: 'labels', label: msg(language, 'بذور التدريب', 'Labels', 'Labels') },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`epic-theme-mode-${m.id}`}
                  onClick={() => setThematicMode(m.id)}
                  className={`px-2 py-1 rounded-lg font-bold whitespace-nowrap transition-colors ${
                    thematicMode === m.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}

              {thematicMode === 'indicator' && (
                <select
                  data-testid="epic-thematic-indicator-select"
                  value={selectedIndicator}
                  onChange={(e) => setSelectedIndicator(e.target.value as EpicIndicatorKey)}
                  className="px-2 py-1 rounded-lg border border-blue-300 bg-blue-50 text-blue-950 font-bold"
                >
                  {EPIC_INDICATORS.map((ind) => (
                    <option key={ind.key} value={ind.key}>
                      {language === 'ar' ? ind.labelAr : ind.labelFr} ({ind.key})
                    </option>
                  ))}
                </select>
              )}
              {thematicMode === 'indicator' && (
                <select
                  data-testid="epic-classification-method"
                  value={classMethod}
                  onChange={(e) => setClassMethod(e.target.value as ClassificationMethod)}
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="quantile">{msg(language, 'تكميمي', 'Quantiles', 'Quantile')}</option>
                  <option value="equal_interval">{msg(language, 'فترات متساوية', 'Intervalles égaux', 'Equal interval')}</option>
                  <option value="natural_breaks">{msg(language, 'فواصل طبيعية (Jenks)', 'Seuils naturels (Jenks)', 'Natural breaks (Jenks)')}</option>
                  <option value="custom">{msg(language, 'مخصص', 'Personnalisé', 'Custom')}</option>
                </select>
              )}
              {thematicMode === 'indicator' && classMethod === 'custom' && (
                <input
                  value={customBreaksText}
                  onChange={(e) => setCustomBreaksText(e.target.value)}
                  placeholder="10; 20; 50; 100"
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono w-36"
                />
              )}
            </div>

            {/* Layer Visibility Quick Toggles */}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="epic-layer-toggles">
              {[
                { label: 'AOI', state: showLayerAoi, set: setShowLayerAoi },
                { label: msg(language, 'الشبكة', 'Grille', 'Grid'), state: showLayerGrid, set: setShowLayerGrid },
                { label: msg(language, 'مباني', 'Bâti', 'Built-up'), state: showLayerBuildings, set: setShowLayerBuildings },
                { label: msg(language, 'طرق', 'Voirie', 'Roads'), state: showLayerRoads, set: setShowLayerRoads },
                { label: msg(language, 'خدمات', 'Services', 'Services'), state: showLayerServices, set: setShowLayerServices },
                { label: msg(language, 'خضراء/مياه', 'Vert/Eau', 'Green/water'), state: showLayerGreenWater, set: setShowLayerGreenWater },
              ].map((lt) => (
                <button
                  key={lt.label}
                  type="button"
                  onClick={() => lt.set(!lt.state)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                    lt.state ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  {lt.state ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{lt.label}</span>
                </button>
              ))}
              <input
                type="range"
                min={0.2}
                max={0.95}
                step={0.05}
                value={gridOpacity}
                onChange={(e) => setGridOpacity(parseFloat(e.target.value))}
                title={msg(language, 'شفافية الشبكة', 'Opacité grille', 'Grid opacity')}
                className="w-16 accent-blue-600"
              />
            </div>
          </div>

          {/* Dominant Interactive Map Viewport (600px) */}
          <div
            className={`relative w-full h-[600px] overflow-hidden select-none ${
              basemap === 'topo_grid' ? 'bg-slate-900' : 'bg-slate-200'
            } ${toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : toolMode === 'edit_vertices' ? 'cursor-default' : 'cursor-crosshair'}`}
          >
            {/* Basemap Slippy Tiles */}
            {basemap !== 'topo_grid' && (
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                {basemapTiles.map((t) =>
                  failedTiles[t.key] ? null : (
                    <img
                      key={t.key}
                      src={t.url}
                      alt=""
                      onError={() => setFailedTiles((p) => ({ ...p, [t.key]: true }))}
                      style={{
                        position: 'absolute',
                        left: `${t.left}%`,
                        top: `${t.top}%`,
                        width: `${t.width}%`,
                        height: `${t.height}%`,
                        objectFit: 'fill',
                        opacity: basemap === 'satellite' ? 0.92 : 0.85,
                      }}
                    />
                  )
                )}
              </div>
            )}

            {/* SVG Spatial Layers + Thematic Cells + Interactive AOI Editing */}
            <svg
              data-testid="epic-main-map-svg"
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              preserveAspectRatio="none"
              className="relative z-10 w-full h-full"
              onMouseDown={handleSvgMouseDown}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={handleSvgMouseUp}
              onMouseLeave={() => {
                setHoverLonLat(null);
                handleSvgMouseUp();
              }}
              onDoubleClick={() => {
                if (toolMode === 'draw_polygon' && draftVertices.length >= 3) handleFinishPolygon();
              }}
            >
              {/* Green & Water Polygons */}
              {showLayerGreenWater && epicResult && (
                <g>
                  {epicResult.green.map((g, i) => (
                    <polygon
                      key={`gr-${i}`}
                      points={g.geometry.coordinates[0]
                        .map(([lo, la]) => {
                          const p = projectLonLat(lo, la);
                          return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="#22c55e"
                      fillOpacity={0.35}
                      stroke="#15803d"
                      strokeWidth={1}
                    />
                  ))}
                  {epicResult.water.map((w, i) => (
                    <polygon
                      key={`wt-${i}`}
                      points={w.geometry.coordinates[0]
                        .map(([lo, la]) => {
                          const p = projectLonLat(lo, la);
                          return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="#38bdf8"
                      fillOpacity={0.45}
                      stroke="#0284c7"
                      strokeWidth={1}
                    />
                  ))}
                </g>
              )}

              {/* Thematic Grid Cells Layer */}
              {showLayerGrid && epicResult && thematic && (
                <g data-testid="epic-thematic-grid-layer">
                  {epicResult.cells.map((cell) => {
                    const ring = cell.clipped || cell.polygon;
                    const ptsStr = ring
                      .map(([lo, la]) => {
                        const p = projectLonLat(lo, la);
                        return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                      })
                      .join(' ');
                    const fill = thematic.cellColors[cell.id] || '#94a3b8';
                    const isSel = selectedCellId === cell.id;
                    return (
                      <polygon
                        key={cell.id}
                        data-testid={`epic-cell-${cell.id}`}
                        points={ptsStr}
                        fill={fill}
                        fillOpacity={gridOpacity}
                        stroke={isSel ? '#0f172a' : '#ffffff'}
                        strokeWidth={isSel ? 2.5 : 0.7}
                        className="cursor-pointer"
                        onClick={(e) => {
                          if (toolMode === 'pan' || toolMode === 'edit_vertices') {
                            e.stopPropagation();
                            setSelectedCellId(cell.id);
                            setDrawerTab('inspector');
                          }
                        }}
                      />
                    );
                  })}
                </g>
              )}

              {/* Buildings Layer */}
              {showLayerBuildings && epicResult && (
                <g pointerEvents="none">
                  {epicResult.buildings.slice(0, 2000).map((b, i) => (
                    <polygon
                      key={`b-${i}`}
                      points={b.geometry.coordinates[0]
                        .map(([lo, la]) => {
                          const p = projectLonLat(lo, la);
                          return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="#1e293b"
                      fillOpacity={0.35}
                      stroke="#0f172a"
                      strokeWidth={0.5}
                    />
                  ))}
                </g>
              )}

              {/* Roads Layer */}
              {showLayerRoads && epicResult && (
                <g pointerEvents="none">
                  {epicResult.roads.map((r, i) => (
                    <polyline
                      key={`rd-${i}`}
                      points={r.geometry.coordinates
                        .map(([lo, la]) => {
                          const p = projectLonLat(lo, la);
                          return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="none"
                      stroke={r.properties.major ? '#ef4444' : '#f8fafc'}
                      strokeOpacity={0.85}
                      strokeWidth={r.properties.major ? 2.2 : 1.1}
                    />
                  ))}
                </g>
              )}

              {/* Services / Amenities Layer */}
              {showLayerServices && epicResult && (
                <g pointerEvents="none">
                  {epicResult.amenities.map((a, i) => {
                    const p = projectLonLat(a.geometry.coordinates[0], a.geometry.coordinates[1]);
                    const col =
                      a.properties.category === 'education'
                        ? '#2563eb'
                        : a.properties.category === 'health'
                        ? '#dc2626'
                        : '#7c3aed';
                    return (
                      <g key={`am-${i}`}>
                        <circle cx={p.px} cy={p.py} r={4.5} fill={col} stroke="#ffffff" strokeWidth={1.5} />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* AOI Polygon Boundary + Interactive Vertex Handles */}
              {showLayerAoi && aoiRing && aoiRing.length >= 4 && (
                <g>
                  <polygon
                    data-testid="epic-aoi-polygon"
                    points={aoiRing
                      .map(([lo, la]) => {
                        const p = projectLonLat(lo, la);
                        return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill={epicResult ? 'none' : 'rgba(37, 99, 235, 0.14)'}
                    stroke="#1d4ed8"
                    strokeWidth={2.5}
                    strokeDasharray={toolMode === 'edit_vertices' ? 'none' : '6 3'}
                  />

                  {toolMode === 'edit_vertices' &&
                    aoiRing.slice(0, -1).map(([lo, la], idx) => {
                      const open = aoiRing.slice(0, -1);
                      const next = open[(idx + 1) % open.length];
                      const p = projectLonLat(lo, la);
                      const mid = projectLonLat((lo + next[0]) / 2, (la + next[1]) / 2);
                      return (
                        <g key={`vtx-${idx}`}>
                          {/* Edge midpoint insert handle */}
                          <circle
                            cx={mid.px}
                            cy={mid.py}
                            r={4}
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth={1.5}
                            className="cursor-pointer"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              handleInsertMidpoint(idx);
                            }}
                          />
                          {/* Draggable vertex handle */}
                          <circle
                            data-testid={`epic-aoi-vertex-${idx}`}
                            cx={p.px}
                            cy={p.py}
                            r={6.5}
                            fill={activeEditVertexIdx === idx ? '#dc2626' : '#f59e0b'}
                            stroke="#ffffff"
                            strokeWidth={2}
                            className="cursor-move"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setDraggingVertexIdx(idx);
                              setActiveEditVertexIdx(idx);
                            }}
                          />
                        </g>
                      );
                    })}
                </g>
              )}

              {/* Draft Polygon */}
              {toolMode === 'draw_polygon' && draftVertices.length > 0 && (
                <g>
                  <polyline
                    points={[...draftVertices, ...(hoverLonLat ? [hoverLonLat] : [])]
                      .map(([lo, la]) => {
                        const p = projectLonLat(lo, la);
                        return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="rgba(37,99,235,0.18)"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    strokeDasharray="4 3"
                  />
                  {draftVertices.map(([lo, la], i) => {
                    const p = projectLonLat(lo, la);
                    return <circle key={i} cx={p.px} cy={p.py} r={5} fill="#2563eb" stroke="#fff" strokeWidth={2} />;
                  })}
                </g>
              )}

              {/* Draft Rectangle */}
              {toolMode === 'draw_rect' && rectFirstCorner && hoverLonLat && (
                <polygon
                  points={[
                    rectFirstCorner,
                    [hoverLonLat[0], rectFirstCorner[1]],
                    hoverLonLat,
                    [rectFirstCorner[0], hoverLonLat[1]],
                  ]
                    .map(([lo, la]) => {
                      const p = projectLonLat(lo, la);
                      return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="rgba(16,185,129,0.22)"
                  stroke="#059669"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                />
              )}
            </svg>

            {/* Vertex Edit Action Bar */}
            {toolMode === 'edit_vertices' && (
              <div className="absolute top-3 left-3 z-20 bg-slate-900/90 text-white px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-2 shadow-md">
                <span>
                  {msg(language, 'اسحب النقاط البرتقالية لتعديل الحدود أو انقر البيضاء لإضافة رأس', 'Glissez les sommets orange ou cliquez les points blancs pour insérer', 'Drag orange vertices or click white points to insert')}
                </span>
                {activeEditVertexIdx !== null && aoiRing && aoiRing.length > 4 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveVertex(activeEditVertexIdx)}
                    className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 rounded text-[10px] font-bold"
                  >
                    {msg(language, 'حذف الرأس', 'Supprimer sommet', 'Delete vertex')}
                  </button>
                )}
              </div>
            )}

            {/* Dynamic Thematic Map Legend Overlay */}
            {thematic && (
              <div
                data-testid="epic-thematic-legend"
                className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-2.5 shadow-lg max-w-[235px] text-[10.5px]"
              >
                <div className="font-bold text-slate-900 mb-1.5 leading-snug">
                  {language === 'ar' ? thematic.titleAr : thematic.titleFr}
                </div>
                <div className="space-y-1">
                  {thematic.legend.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-3.5 h-3.5 rounded-xs border border-slate-300 shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate text-slate-700 font-medium">{item.label}</span>
                      </div>
                      <span className="font-mono font-bold text-slate-500 tabular-nums shrink-0">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Live Geographic Coordinates & AOI Area Bar */}
            <div className="absolute bottom-3 right-3 z-20 bg-slate-900/90 text-slate-100 px-3 py-1.5 rounded-xl text-[10px] font-mono flex items-center gap-3">
              <span>
                AOI: {aoiAreaKm2.toFixed(3)} km² ({Math.round(aoiAreaKm2 * 100)} ha)
              </span>
              {cursorLonLat && (
                <span>
                  {cursorLonLat[1].toFixed(5)}°N, {cursorLonLat[0].toFixed(5)}°E
                </span>
              )}
            </div>

            {/* Project-Independent Empty & Missing-Data States */}
            {!activeStudy && (
              <div
                data-testid="epic-no-project-overlay"
                className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
              >
                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 max-w-md w-full text-center space-y-4">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
                    <FolderOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">No data available for this project.</h3>
                    <p className="text-xs text-slate-500 mt-1">
                      {msg(
                        language,
                        'أنشئ مشروعاً جديداً فارغاً أو افتح مشروعاً محفوظاً لبدء التحليل المكاني في EPIC.',
                        'Créez un nouveau projet ou ouvrez un projet existant pour démarrer l’analyse EPIC.',
                        'Create a new empty project or open an existing project to start EPIC Urban Analysis.'
                      )}
                    </p>
                  </div>
                  {onOpenProjectLauncher && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProjectLauncher('new')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>{msg(language, 'مشروع جديد', 'New Project', 'New Project')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProjectLauncher('open')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
                        <span>{msg(language, 'فتح مشروع', 'Open Project', 'Open Project')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProjectLauncher('example')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                        <span>{msg(language, 'مثال', 'Example', 'Example')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeStudy && !aoiRing && toolMode === 'pan' && (
              <div
                data-testid="epic-no-aoi-banner"
                className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white/95 backdrop-blur-xs border border-blue-200 shadow-lg rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 max-w-[92%]"
              >
                <span className="text-xs font-bold text-slate-900">
                  Draw or import a study area to start the analysis.
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setToolMode('draw_polygon');
                      setDraftVertices([]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                  >
                    <Pentagon className="w-3 h-3" />
                    <span>{msg(language, 'رسم مضلع', 'Polygone', 'Draw Polygon')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolMode('draw_rect');
                      setRectFirstCorner(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                  >
                    <Square className="w-3 h-3" />
                    <span>{msg(language, 'مستطيل', 'Rectangle', 'Rectangle')}</span>
                  </button>
                </div>
              </div>
            )}

            {activeStudy && epicResult && epicResult.quality.buildings.kept === 0 && epicResult.acquisitionReport?.domains.buildings.status !== 'failed' && (
              <div
                data-testid="epic-no-buildings-badge"
                className="absolute top-3 right-3 z-20 bg-amber-50/95 border border-amber-300 text-amber-900 px-3 py-1.5 rounded-xl text-[11px] font-bold shadow-md flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Building layer not loaded.</span>
              </div>
            )}
          </div>
        </div>

        {/* DOCKED CONTEXT INSPECTOR & PIPELINE DRAWER (4 cols on XL) */}
        <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col max-h-[695px]">
          {/* Drawer Tabs */}
          <div className="p-2 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-1">
            {(
              [
                { id: 'sources', label: msg(language, 'المصادر', 'Sources', 'Sources'), icon: FolderOpen },
                { id: 'inspector', label: msg(language, 'فحص الخلية', 'Cellule', 'Cell'), icon: Activity },
                { id: 'stats', label: msg(language, 'الإحصائيات RF', 'Stats RF', 'RF stats'), icon: BarChart3 },
                { id: 'quality', label: msg(language, 'الجودة', 'Qualité', 'Quality'), icon: ShieldCheck },
                { id: 'diagnosis', label: msg(language, 'التشخيص', 'Diagnostic', 'Diagnosis'), icon: AlertTriangle },
                { id: 'export', label: msg(language, 'تصدير / نقل', 'Export', 'Export'), icon: Send },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`epic-drawer-tab-${t.id}`}
                  onClick={() => setDrawerTab(t.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                    drawerTab === t.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 overflow-y-auto space-y-4 text-xs flex-1">
            {/* TAB 1: SOURCES & DATA PREP */}
            {drawerTab === 'sources' && (
              <div className="space-y-3" data-testid="epic-sources-panel">
                <div>
                  <label className="block font-bold text-slate-800 mb-1.5">
                    {msg(language, 'مصدر البيانات الجغرافية الأساسي', 'Source de données principale', 'Main data source')}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'study_layers', label: msg(language, 'طبقات المشروع GIS', 'Couches SIG Projet', 'Project GIS layers') },
                        { id: 'uploaded_files', label: msg(language, 'ملفات GIS مرفوعة', 'Fichiers GIS', 'GIS files') },
                        { id: 'live_osm', label: msg(language, 'OpenStreetMap حي', 'OSM Overpass', 'OSM Overpass') },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        data-testid={`epic-source-${s.id}`}
                        onClick={() => {
                          setSourceMode(s.id);
                          setRawCollection(null);
                          setPrepValidationSummary(null);
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold text-start transition-colors ${
                          sourceMode === s.id
                            ? 'bg-blue-50 border-blue-400 text-blue-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Upload Multi-Format GIS / Buildings Fusion / Baseline */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="font-bold text-slate-800 text-[11px]">
                    {msg(language, 'استيراد ودمج البيانات (GeoJSON / GPKG / SHP / CSV)', 'Import & Fusion (GeoJSON / GPKG / SHP / CSV)', 'Import & merge (GeoJSON / GPKG / SHP / CSV / KML / DXF)')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <select
                      value={importCrs}
                      onChange={(e) => setImportCrs(e.target.value)}
                      data-testid="epic-import-crs"
                      title={msg(language, 'نظام إحداثيات الملف المصدر', 'CRS du fichier source', 'Source file CRS')}
                      className="px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[10.5px] font-mono"
                    >
                      <option value="">{msg(language, 'CRS: من بيانات الملف', 'CRS : métadonnées du fichier', 'CRS: from file metadata')}</option>
                      {IMPORT_CRS_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>{o.label}</option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[10.5px] font-bold cursor-pointer hover:bg-blue-50">
                      <Upload className="w-3.5 h-3.5 text-blue-600" />
                      <span>{msg(language, 'ملف GIS / CAD', 'Fichier SIG / CAO', 'GIS / CAD file')}</span>
                      <input type="file" accept={GIS_IMPORT_ACCEPT} onChange={(e) => handleUploadPrimaryData(e, false)} className="hidden" />
                    </label>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[10.5px] font-bold cursor-pointer hover:bg-emerald-50">
                      <Plus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{msg(language, 'بصمات مبانٍ إضافية', 'Fusion Bâtiments', 'Merge buildings')}</span>
                      <input type="file" accept={GIS_IMPORT_ACCEPT} onChange={handleUploadExtraBuildings} className="hidden" />
                    </label>
                  </div>
                  {uploadedFileName && (
                    <div className="text-[10.5px] text-blue-800 font-semibold font-mono">
                      {uploadedFileName} {uploadedCrs ? `(${uploadedCrs})` : ''}
                    </div>
                  )}
                  {importWarnings.length > 0 && (
                    <ul className="text-[10.5px] text-amber-800 list-disc ps-4 space-y-0.5" data-testid="epic-import-warnings">
                      {importWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                  {extraBuildings.length > 0 && (
                    <div className="text-[10.5px] text-emerald-800 font-semibold">
                      + {extraBuildings.map((b) => `${b.name} (${b.features.length})`).join(', ')}
                    </div>
                  )}
                </div>

                {/* Change Detection & Sentinel-2 Options */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-bold text-slate-800 text-[11px]">
                      {msg(language, 'تفعيل كشف التغير الزمني (Change Detection)', 'Activer détection changement', 'Enable change detection')}
                    </span>
                    <input
                      type="checkbox"
                      checked={enableChange}
                      onChange={(e) => setEnableChange(e.target.checked)}
                      className="accent-blue-600"
                    />
                  </label>
                  {enableChange && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="date"
                        value={baselineDate}
                        onChange={(e) => setBaselineDate(e.target.value)}
                        className="px-2 py-1 text-[11px] border border-slate-200 rounded-lg bg-white"
                      />
                      <label className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold cursor-pointer">
                        <Upload className="w-3 h-3 text-purple-600" />
                        <span>{msg(language, 'ملف Baseline', 'GIS Baseline', 'GIS baseline')}</span>
                        <input type="file" accept={GIS_IMPORT_ACCEPT} onChange={(e) => handleUploadPrimaryData(e, true)} className="hidden" />
                      </label>
                    </div>
                  )}

                  <label className="flex items-center justify-between cursor-pointer pt-1 border-t border-slate-200">
                    <span className="font-bold text-slate-800 text-[11px]">
                      {msg(language, 'فحص مشاهد Sentinel-2 STAC', 'Vérifier scènes Sentinel-2 STAC', 'Check Sentinel-2 STAC scenes')}
                    </span>
                    <input
                      type="checkbox"
                      checked={enableSpectral}
                      onChange={(e) => setEnableSpectral(e.target.checked)}
                      className="accent-blue-600"
                    />
                  </label>
                </div>

                {/* Explicit Prepare & Validate Button */}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid="epic-prepare-validate-btn"
                    onClick={handlePrepareAndValidate}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>{msg(language, '3-4. تجهيز والتحقق من البيانات', '3-4. Préparer & Valider', '3-4. Prepare & validate')}</span>
                  </button>
                </div>

                {/* Real Data Source Manager Status Table */}
                {(acquisitionReport || epicResult?.acquisitionReport) && (() => {
                  const rep = acquisitionReport || epicResult!.acquisitionReport!;
                  const domainNames: Record<EpicDomainKey, string> = {
                    buildings: msg(language, 'المباني', 'Bâtiments', 'Buildings'),
                    roads: msg(language, 'الطرق', 'Routes', 'Roads'),
                    services: msg(language, 'الخدمات', 'Services', 'Services'),
                    green: msg(language, 'المساحات الخضراء', 'Espaces verts', 'Green spaces'),
                  };
                  return (
                    <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2 text-[10.5px]" data-testid="epic-source-manager">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {msg(language, 'حالة مصادر البيانات (Source Manager)', 'Statut des Sources (Data Manager)', 'Source status')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                            rep.overallQuality === 'Good'
                              ? 'bg-emerald-100 text-emerald-800'
                              : rep.overallQuality === 'Warning'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {rep.overallQuality}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        CRS: {rep.storageCrs} → {rep.analysisCrs}
                        {rep.fallbackApplied && ` • Fallback: ${rep.effectiveSourceLabel}`}
                      </div>
                      <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
                        {(['buildings', 'roads', 'services', 'green'] as EpicDomainKey[]).map((dk) => {
                          const d = rep.domains[dk];
                          const isFailed = d.status === 'failed' || d.featureCount === null;
                          return (
                            <div key={dk} className="px-2 py-1.5 flex items-center justify-between gap-2 bg-slate-50/50">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                  <span>{domainNames[dk]}</span>
                                  <span className="text-[9.5px] font-normal text-slate-500">({d.sourceLabel})</span>
                                </div>
                                {(d.fallbackUsed || d.reason) && (
                                  <div className={`text-[9.5px] truncate max-w-[205px] ${isFailed ? 'text-rose-700 font-semibold' : 'text-amber-700'}`}>
                                    {d.fallbackUsed || d.reason}
                                  </div>
                                )}
                              </div>
                              <div className="text-end shrink-0 font-mono">
                                <div className={`font-bold ${isFailed ? 'text-rose-700' : 'text-slate-900'}`}>
                                  {isFailed || d.featureCount === null
                                    ? msg(language, 'غير متوفرة', 'Unavailable', 'Unavailable')
                                    : d.featureCount.toLocaleString()}
                                </div>
                                <div className="text-[9px] text-slate-500">
                                  {d.status} • {d.quality}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {prepValidationSummary && (
                  <div
                    className={`p-3 rounded-xl space-y-1.5 text-[11px] border ${
                      prepValidationSummary.buildingsUnavailableReason
                        ? 'bg-amber-50/80 border-amber-300'
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}
                    data-testid="epic-prep-summary"
                  >
                    <div className="font-bold text-slate-950">
                      {msg(language, 'تقرير التجهيز والتحقق (Clean & Validated)', 'Rapport Préparation & Validation', 'Preparation & validation report')}
                    </div>
                    <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px]">
                      <div>
                        {msg(language, 'المباني:', 'Bâtiments:', 'Buildings:')}{' '}
                        <strong className={prepValidationSummary.keptBuildings === null ? 'text-rose-700' : ''}>
                          {prepValidationSummary.keptBuildings === null
                            ? msg(language, 'غير متوفرة', 'Unavailable', 'Unavailable')
                            : prepValidationSummary.keptBuildings}
                        </strong>
                      </div>
                      <div>{msg(language, 'مكررات محذوفة:', 'Doublons:', 'Duplicates:') } <strong>{prepValidationSummary.duplicates}</strong></div>
                      <div>
                        {msg(language, 'طرق صالحة:', 'Voies:', 'Roads:')}{' '}
                        <strong>{prepValidationSummary.keptRoads === null ? msg(language, 'غير متوفرة', 'Unavailable', 'Unavailable') : prepValidationSummary.keptRoads}</strong>
                      </div>
                      <div>
                        {msg(language, 'خدمات:', 'Services:', 'Services:')}{' '}
                        <strong>{prepValidationSummary.amenities === null ? msg(language, 'غير متوفرة', 'Unavailable', 'Unavailable') : prepValidationSummary.amenities}</strong>
                      </div>
                    </div>
                    {prepValidationSummary.issues.length > 0 && (
                      <ul className="list-disc list-inside text-amber-900 text-[10.5px]">
                        {prepValidationSummary.issues.map((iss, i) => (
                          <li key={i}>{iss}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: INTERACTIVE CELL INSPECTOR */}
            {drawerTab === 'inspector' && (
              <div className="space-y-3" data-testid="epic-cell-inspector">
                {!epicResult || !selectedCell ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    {msg(language, 'شغّل التحليل ثم انقر على أي خلية في الخريطة لعرض مؤشراتها الثلاثين.', 'Lancez l’analyse puis cliquez sur une cellule sur la carte.', 'Run the analysis, then click a cell on the map.')}
                  </div>
                ) : (
                  <>
                    <div className="p-3 bg-slate-900 text-white rounded-xl space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-xs">Cell #{selectedCell.id}</span>
                        <span className="px-2 py-0.5 rounded bg-blue-600 font-bold text-[10.5px]">
                          {selectedCell.pred} ({Math.round(selectedCell.prob * 100)}%)
                        </span>
                      </div>
                      <div className="flex justify-between text-[10.5px] text-slate-300 font-mono">
                        <span>Area: {Math.round(selectedCell.area).toLocaleString()} m²</span>
                        <span>Score: {(selectedCell.score * 100).toFixed(0)}/100</span>
                      </div>
                      <div className="text-[10px] text-slate-300 font-mono">
                        P(Low)={Math.round(selectedCell.probs[0] * 100)}% | P(Med)={Math.round(selectedCell.probs[1] * 100)}% | P(High)={Math.round(selectedCell.probs[2] * 100)}%
                      </div>
                      {selectedCell.flags.length > 0 && (
                        <div className="text-[10px] text-amber-300 font-bold">
                          Flag: {selectedCell.flags.join(', ')}
                        </div>
                      )}
                    </div>

                    {/* Manual Relabel & Retrain RF */}
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                      <div className="text-[11px] font-bold text-slate-800">
                        {msg(language, 'تصحيح يدوي وإعادة تدريب Random Forest', 'Label manuel & Ré-entraînement RF', 'Manual label & RF retraining')}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {EPIC_CLASSES.map((cls) => (
                          <button
                            key={cls}
                            type="button"
                            onClick={() =>
                              setManualLabels((prev) => ({ ...prev, [selectedCell.id]: cls }))
                            }
                            className={`flex-1 py-1 rounded-lg text-[11px] font-bold border ${
                              manualLabels[selectedCell.id] === cls
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {cls}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={handleRetrainManual}
                          className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{msg(language, 'تدريب', 'RF', 'RF')}</span>
                        </button>
                      </div>
                    </div>

                    {/* ALL 30 Indicators Table for Selected Cell */}
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-100 font-bold text-slate-800 text-[11px]">
                        {msg(language, 'المؤشرات الحضرية والمكانية (30 مؤشر)', '30 Indicateurs Urbains & Spatiaux', '30 urban & spatial indicators')}
                      </div>
                      <div className="divide-y divide-slate-100 max-h-[290px] overflow-y-auto">
                        {EPIC_INDICATORS.map((def) => {
                          const raw = selectedCell.ind[def.key];
                          const formatted =
                            raw === null || raw === undefined
                              ? 'Null'
                              : def.pct
                              ? `${(raw * 100).toFixed(1)}%`
                              : `${Number(raw).toFixed(2)} ${def.unit}`.trim();
                          return (
                            <div key={def.key} className="px-3 py-1.5 flex items-center justify-between text-[11px]">
                              <span className="text-slate-600 truncate max-w-[195px]">
                                {language === 'ar' ? def.labelAr : def.labelFr}
                              </span>
                              <span className={`font-mono font-bold tabular-nums ${raw === null ? 'text-slate-400' : 'text-slate-900'}`}>
                                {formatted}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: STATISTICS & RANDOM FOREST VALIDATION */}
            {drawerTab === 'stats' && (
              <div className="space-y-3" data-testid="epic-stats-panel">
                {!epicResult ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    {msg(language, 'شغّل التحليل لعرض الإحصائيات ومؤشرات دقة Random Forest.', 'Lancez l’analyse pour afficher les statistiques.', 'Run the analysis to show statistics.')}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 bg-rose-50 border border-rose-200 rounded-xl">
                        <div className="text-[10px] text-rose-700 font-bold">High</div>
                        <div className="font-mono font-black text-rose-950 text-sm">
                          {Math.round(epicResult.classShares.High * 100)}%
                        </div>
                      </div>
                      <div className="p-2 bg-amber-50 border border-amber-200 rounded-xl">
                        <div className="text-[10px] text-amber-700 font-bold">Medium</div>
                        <div className="font-mono font-black text-amber-950 text-sm">
                          {Math.round(epicResult.classShares.Medium * 100)}%
                        </div>
                      </div>
                      <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl">
                        <div className="text-[10px] text-emerald-700 font-bold">Low</div>
                        <div className="font-mono font-black text-emerald-950 text-sm">
                          {Math.round(epicResult.classShares.Low * 100)}%
                        </div>
                      </div>
                    </div>

                    {epicResult.model.validation && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                        <div className="font-bold text-slate-800 text-[11px]">
                          {epicResult.model.validation.labelBasis === 'manual'
                            ? msg(language, 'تحقق التصنيف مقابل تسميات يدوية (70/30)', 'Validation vs étiquettes manuelles (70/30)', 'Validation against manual labels (70/30)')
                            : msg(language, 'اتساق التصنيف مع القاعدة الآلية (70/30)', 'Cohérence avec la règle automatique (70/30)', 'Consistency with automatic seed rule (70/30)')}
                        </div>
                        {epicResult.model.validation.labelBasis !== 'manual' && (
                          <p className="text-[10.5px] text-amber-800">
                            {msg(
                              language,
                              'التسميات مشتقة آلياً من نفس المؤشرات: هذه النسب تقيس الاتساق لا الدقة الحقيقية. أضف تسميات ميدانية يدوية للحصول على تحقق فعلي.',
                              'Étiquettes dérivées des mêmes indicateurs : ces scores mesurent la cohérence, pas l’exactitude réelle. Ajoutez des étiquettes terrain manuelles pour une vraie validation.',
                              'Labels are derived from the same indicators: these scores measure consistency, not real accuracy. Add manual field labels for a genuine validation.'
                            )}
                          </p>
                        )}
                        <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                          <div>Acc: <strong>{(epicResult.model.validation.accuracy * 100).toFixed(1)}%</strong></div>
                          <div>Kappa: <strong>{epicResult.model.validation.kappa.toFixed(2)}</strong></div>
                          <div>F1: <strong>{epicResult.model.validation.macroF1.toFixed(2)}</strong></div>
                        </div>
                      </div>
                    )}

                    {/* Feature Importance Top 8 */}
                    {epicResult.model.importance.length > 0 && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                        <div className="font-bold text-slate-800 text-[11px]">
                          {msg(language, 'أهمية المؤشرات في التصنيف (Gini)', 'Importance des variables (Gini)', 'Feature importance (Gini)')}
                        </div>
                        {epicResult.model.importance.slice(0, 8).map((imp) => {
                          const def = EPIC_INDICATORS.find((d) => d.key === imp.key);
                          return (
                            <div key={imp.key} className="space-y-0.5 text-[10.5px]">
                              <div className="flex justify-between">
                                <span className="text-slate-700 truncate max-w-[200px]">
                                  {language === 'ar' ? def?.labelAr || imp.key : def?.labelFr || imp.key}
                                </span>
                                <span className="font-mono font-bold">{(imp.value * 100).toFixed(1)}%</span>
                              </div>
                              <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div className="h-full bg-blue-600" style={{ width: `${Math.min(100, imp.value * 300)}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Indicator Global Means */}
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-100 font-bold text-[11px] text-slate-800">
                        {msg(language, 'ملخص المؤشرات عبر كامل الخلايا', 'Synthèse multi-cellules (Min / Moy / Max)', 'Multi-cell summary (min / mean / max)')}
                      </div>
                      <div className="divide-y divide-slate-100 max-h-[210px] overflow-y-auto">
                        {EPIC_INDICATORS.map((def) => {
                          const st = epicResult.summary[def.key];
                          return (
                            <div key={def.key} className="px-2.5 py-1 flex items-center justify-between text-[10.5px]">
                              <span className="text-slate-600 truncate max-w-[165px]">
                                {language === 'ar' ? def.labelAr : def.labelFr}
                              </span>
                              <span className="font-mono font-bold tabular-nums text-slate-900">
                                {st
                                  ? def.pct
                                    ? `${(st.mean * 100).toFixed(1)}%`
                                    : st.mean.toFixed(1)
                                  : 'Null'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 4: QUALITY CONTROL STAGE */}
            {drawerTab === 'quality' && (
              <div className="space-y-3" data-testid="epic-quality-panel">
                {!epicResult || !qualityAudit ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    {msg(language, 'شغّل التحليل لإجراء فحص جودة البيانات والاكتمال المكاني.', 'Lancez l’analyse pour l’audit qualité.', 'Run the analysis for the quality audit.')}
                  </div>
                ) : (
                  <>
                    <div className="p-3 bg-slate-900 text-white rounded-xl flex items-center justify-between">
                      <div>
                        <div className="text-[10.5px] text-slate-300">{msg(language, 'اكتمال وجودة البيانات', 'Score de complétude', 'Completeness score')}</div>
                        <div className="text-xl font-black font-mono tabular-nums">{qualityAudit.completeness}%</div>
                      </div>
                      <ShieldCheck className={`w-7 h-7 ${qualityAudit.completeness >= 75 ? 'text-emerald-400' : 'text-amber-400'}`} />
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'حالة المباني', 'Bât. conservés', 'Buildings kept')}</div>
                        <strong className={`font-mono ${epicResult.acquisitionReport?.domains.buildings.status === 'failed' ? 'text-rose-700' : 'text-slate-900'}`}>
                          {epicResult.acquisitionReport?.domains.buildings.status === 'failed'
                            ? msg(language, 'غير متوفرة', 'Building data unavailable', 'Building data unavailable')
                            : epicResult.quality.buildings.kept}
                        </strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'مكررات مُزالة IoU≥0.5', 'Doublons retirés', 'Duplicates removed')}</div>
                        <strong className="font-mono text-slate-900">{epicResult.quality.buildings.duplicates}</strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'مضلعات مُصلحة / شظايا', 'Réparés / Slivers', 'Repaired / slivers')}</div>
                        <strong className="font-mono text-slate-900">{epicResult.quality.buildings.repaired} / {epicResult.quality.buildings.slivers}</strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'نقص مبانٍ مرصود', 'Cellules sans bâti', 'Cells without buildings')}</div>
                        <strong className="font-mono text-amber-700">{qualityAudit.missingBldCells}</strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'ثقة منخفضة <50%', 'Confiance <50%', 'Confidence <50%')}</div>
                        <strong className="font-mono text-rose-700">{qualityAudit.lowConfCells}</strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-500">{msg(language, 'طرق صالحة / مسماة', 'Routes / Nommées', 'Roads / named')}</div>
                        <strong className="font-mono text-slate-900">
                          {epicResult.acquisitionReport?.domains.roads.status === 'failed'
                            ? msg(language, 'غير متوفرة', 'Unavailable', 'Unavailable')
                            : `${epicResult.quality.roads.kept} (${Math.round(epicResult.quality.roads.namedShare * 100)}%)`}
                        </strong>
                      </div>
                    </div>

                    {epicResult.acquisitionReport && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-[10.5px]">
                        <div className="font-bold text-slate-800 flex items-center justify-between">
                          <span>{msg(language, 'سجل جودة المصادر والنظام المرجعي', 'Qualité Sources & CRS', 'Source & CRS quality')}</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {epicResult.acquisitionReport.storageCrs} → {epicResult.acquisitionReport.analysisCrs}
                          </span>
                        </div>
                        {(['buildings', 'roads', 'services', 'green'] as EpicDomainKey[]).map((dk) => {
                          const dom = epicResult.acquisitionReport!.domains[dk];
                          return (
                            <div key={dk} className="flex items-center justify-between gap-2 text-[10px] border-t border-slate-200/70 pt-1">
                              <span className="font-semibold text-slate-700 capitalize">
                                {dk}: <span className="font-normal text-slate-500">{dom.sourceLabel}</span>
                              </span>
                              <span className={`font-mono font-bold ${dom.status === 'failed' ? 'text-rose-700' : dom.quality === 'Warning' ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {dom.featureCount === null ? msg(language, 'غير متوفر', 'Unavailable', 'Unavailable') : dom.featureCount} ({dom.quality})
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {qualityAudit.missingSources.length > 0 && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                        <div className="font-bold text-amber-900 text-[11px]">
                          {msg(language, 'نواقص ومصادر غير متوفرة', 'Sources manquantes / avertissements', 'Missing sources / warnings')}
                        </div>
                        <ul className="list-disc list-inside text-[10.5px] text-amber-800 space-y-0.5">
                          {qualityAudit.missingSources.map((ms, i) => (
                            <li key={i}>{ms}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 5: SEPARATE URBAN DIAGNOSIS (INTERPRETATION STAGE) */}
            {drawerTab === 'diagnosis' && (
              <div className="space-y-3" data-testid="epic-urban-diagnosis-panel">
                {!epicResult || !urbanDiagnosis ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    {msg(language, 'شغّل التحليل لاستخلاص التشخيص الحضري المفسَّر.', 'Lancez l’analyse pour générer le Diagnostic Urbain.', 'Run the analysis to generate the urban diagnosis.')}
                  </div>
                ) : (
                  <>
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-[11px] text-indigo-950">
                      <div className="font-black mb-1">
                        {msg(language, 'طبقة التفسير: التشخيص الحضري (Urban Diagnosis)', 'Couche d’interprétation : Diagnostic Urbain', 'Interpretation layer: urban diagnosis')}
                      </div>
                      <p className="text-indigo-900">
                        {language === 'ar' ? urbanDiagnosis.populationSpatialContextAr : urbanDiagnosis.populationSpatialContextFr}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-rose-50 border border-rose-200 rounded-xl">
                        <div className="text-rose-700 font-semibold">{msg(language, 'كثافة عالية', 'Haute intensité', 'High intensity')}</div>
                        <strong className="font-mono text-rose-950">{urbanDiagnosis.highIntensityCells ?? 0} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                      <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl">
                        <div className="text-emerald-700 font-semibold">{msg(language, 'كثافة منخفضة', 'Faible intensité', 'Low intensity')}</div>
                        <strong className="font-mono text-emerald-950">{urbanDiagnosis.lowIntensityCells ?? 0} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                      <div className="p-2 bg-amber-50 border border-amber-200 rounded-xl">
                        <div className="text-amber-800 font-semibold">{msg(language, 'مناطق ناقصة الخدمات', 'Zones sous-desservies', 'Underserved areas')}</div>
                        <strong className="font-mono text-amber-950">{urbanDiagnosis.underservedCells ?? 0} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                      <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <div className="text-slate-600 font-semibold">{msg(language, 'افتقار للخضرة (كثافة عالية)', 'Déficit vert (haute dens.)', 'Green deficit (high density)')}</div>
                        <strong className="font-mono text-slate-950">{urbanDiagnosis.highIntensityNoGreenCells} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                      <div className="p-2 bg-purple-50 border border-purple-200 rounded-xl">
                        <div className="text-purple-800 font-semibold">{msg(language, 'بؤر تستلزم إعادة تأهيل', 'Tissu dense fragile', 'Fragile dense fabric')}</div>
                        <strong className="font-mono text-purple-950">{urbanDiagnosis.informalPatternCells} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                      <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl">
                        <div className="text-blue-800 font-semibold">{msg(language, 'نمو وتكثيف عمراني', 'Développement / Intensif.', 'Development / intensification')}</div>
                        <strong className="font-mono text-blue-950">{urbanDiagnosis.developmentCells ?? 0} {msg(language, 'خلية', 'cell.', 'cells')}</strong>
                      </div>
                    </div>

                    {urbanDiagnosis.priorityAlertsAr.length > 0 && (
                      <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                        <div className="font-bold text-rose-900 text-[11px]">
                          {msg(language, 'اختلالات أولوية التجهيز', 'Déficits prioritaires identifiés', 'Priority deficits identified')}
                        </div>
                        <ul className="list-disc list-inside text-[10.5px] text-rose-900 space-y-0.5">
                          {(language === 'ar' ? urbanDiagnosis.priorityAlertsAr : urbanDiagnosis.priorityAlertsFr).map((al, i) => (
                            <li key={i}>{al}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(urbanDiagnosis.spatialImbalanceNotesAr?.length || 0) > 0 && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                        <div className="font-bold text-amber-900 text-[11px]">
                          {msg(language, 'مؤشرات التوازن المكاني', 'Équilibre & Structure Spatiale', 'Spatial balance & structure')}
                        </div>
                        <ul className="list-disc list-inside text-[10.5px] text-amber-900 space-y-0.5">
                          {(language === 'ar'
                            ? urbanDiagnosis.spatialImbalanceNotesAr || []
                            : urbanDiagnosis.spatialImbalanceNotesFr || []
                          ).map((n, i) => (
                            <li key={i}>{n}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 6: EXPORT & EXPLICIT HANDOFF TO URBAN PROGRAMMING */}
            {drawerTab === 'export' && (
              <div className="space-y-3" data-testid="epic-export-handoff-panel">
                {!epicResult ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    {msg(language, 'شغّل التحليل أولاً لتفعيل التصدير وإرسال المدخلات إلى البرمجة العمرانية.', 'Lancez d’abord l’analyse EPIC.', 'Run the EPIC analysis first.')}
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-800 text-[11px]">
                        {msg(language, 'تصدير النتائج المكانية والبيانات', 'Exporter les couches & métriques', 'Export layers & metrics')}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(
                              JSON.stringify(buildEpicCellsGeoJson(epicResult), null, 2),
                              `epic_cells_${epicResult.cellSize}m.geojson`,
                              'application/geo+json'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-100 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-800"
                        >
                          <Download className="w-3.5 h-3.5 text-blue-600" />
                          <span>GeoJSON Cells</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(
                              JSON.stringify(buildEpicBuildingsGeoJson(epicResult), null, 2),
                              `epic_buildings_clean.geojson`,
                              'application/geo+json'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-100 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-800"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-600" />
                          <span>GeoJSON Bldgs</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(buildEpicCellsCsv(epicResult), `epic_indicators_${epicResult.cellSize}m.csv`, 'text/csv')
                          }
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-100 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-800"
                        >
                          <Download className="w-3.5 h-3.5 text-purple-600" />
                          <span>CSV (30 Ind.)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(
                              JSON.stringify(buildEpicMetricsJson(epicResult), null, 2),
                              `epic_metrics.json`,
                              'application/json'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-100 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-800"
                        >
                          <FileJson className="w-3.5 h-3.5 text-amber-600" />
                          <span>Metrics JSON</span>
                        </button>
                      </div>
                    </div>

                    {/* Explicit Handoff Bridge to Urban Programming */}
                    <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl space-y-2.5">
                      <div className="font-black text-blue-950 text-xs">
                        {msg(language, 'نقل مخرجات التشخيص إلى البرمجة العمرانية', 'Transfert vers Programmation Urbaine', 'Transfer to Urban Programming')}
                      </div>
                      <p className="text-[11px] text-blue-900 leading-relaxed">
                        {msg(language, 'لا تبدأ البرمجة العمرانية من الخريطة مباشرة؛ عند الضغط أدناه تُحوَّل خلاصة التشخيص وجودة البيانات إلى مدخلات برمجة مهيكلة (ProgrammingInputs) لوحدة البرمجة.', 'Ce transfert pousse uniquement la synthèse structurée du diagnostic spatial vers le module Programmation Urbaine.', 'This transfer only pushes the structured spatial diagnosis summary to Urban Programming.')}
                      </p>
                      <button
                        type="button"
                        data-testid="epic-send-to-programming-btn"
                        onClick={handleSendToUrbanProgramming}
                        className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs"
                      >
                        <Send className="w-4 h-4" />
                        <span>{msg(language, 'إرسال التشخيص إلى البرمجة العمرانية', 'Envoyer vers Programmation Urbaine', 'Send to Urban Programming')}</span>
                      </button>

                      {handoffSuccessMsg && (
                        <div className="text-[11px] font-bold text-emerald-700 flex items-center justify-between gap-2">
                          <span>{handoffSuccessMsg}</span>
                          {onNavigateToProgramming && (
                            <button
                              type="button"
                              onClick={onNavigateToProgramming}
                              className="underline text-blue-700 font-black"
                            >
                              {msg(language, 'فتح البرمجة', 'Ouvrir', 'Open')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Python Pipeline Spec */}
                    <div className="p-3 bg-slate-900 text-slate-100 rounded-xl space-y-1 text-[10.5px]">
                      <div className="font-bold text-sky-400">Regional CLI (geoai_pipeline.py)</div>
                      <code className="block font-mono break-all text-slate-200">{pythonSpec.cliCommand}</code>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
