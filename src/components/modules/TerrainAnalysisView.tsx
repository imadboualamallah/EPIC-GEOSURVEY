/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Topography Terrain Analysis Workspace:
 * GNSS -> POS -> Survey Points -> Terrain Surface (TIN/IDW) -> DEM -> Contours
 * -> Slope -> Aspect -> Profiles -> Cut/Fill
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import type {
  ContourGenerationResult,
  ContourIntervalOption,
  DemRaster,
  GnssCrsId,
  GnssSession,
  GnssSolutionEpoch,
  Parcel,
  Project,
  SavedTerrainAnalysis,
  SlopeAspectGrid,
  TerrainCutFillResult,
  TerrainInterpolationMethod,
  TerrainSurveyPoint,
  TerrainModelItem,
  TerrainProfileResult,
  TerrainSurveyFilterMode,
  TerrainVerticalConfig,
  TerrainVerticalTransformMode,
  TinSurface,
} from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { parseSurveyPointsFile, aggregateGnssOccupations } from '../../core/topography/terrain/surveyImport.ts';
import { CrossSectionPanel } from './CrossSectionPanel.tsx';
import { parseRtklibPosFile } from '../../core/topography/gnss/solutionParser.ts';
import {
  buildSurveyPointsFromGnssEpochs,
  DEFAULT_VERTICAL_CONFIG,
  gnssCrsLabel,
  gnssCrsToEpsgCode,
} from '../../core/topography/terrain/surveyPoints.ts';
import { validateTerrainSurveyPoints } from '../../core/topography/terrain/qualityControl.ts';
import { generateDemFromSurveyPoints, sampleDemElevation } from '../../core/topography/terrain/dem.ts';
import {
  defaultMajorContourInterval,
  generateContoursFromDem,
} from '../../core/topography/terrain/contours.ts';
import { computeSlopeAndAspect } from '../../core/topography/terrain/slopeAspect.ts';
import { computeTerrainProfile } from '../../core/topography/terrain/profiles.ts';
import { computeDemCutAndFill } from '../../core/topography/terrain/cutFill.ts';
import {
  exportContoursToDxf,
  exportContoursToGeoJson,
  exportDemToGeoTiff,
  exportSurveyPointsToCsv,
  exportSurveyPointsToGeoJson,
} from '../../core/topography/terrain/exporters.ts';
import { reprojectPointToWgs84, reprojectWgs84ToProjected } from '../../utils/urbanEngine/crsEngine.ts';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Download,
  FileCode2,
  FileSpreadsheet,
  Layers,
  MapPin,
  Maximize2,
  Mountain,
  Pencil,
  Play,
  Ruler,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface TerrainAnalysisViewProps {
  language: Language;
  projects: Project[];
  parcels: Parcel[];
  gnssSessions: GnssSession[];
  activeEpochs: GnssSolutionEpoch[];
  activeCrs: GnssCrsId;
  activeSessionTitle: string;
  activeProjectId: string;
  savedAnalyses?: SavedTerrainAnalysis[];
  onSaveTerrainAnalysis?: (analysis: SavedTerrainAnalysis) => Promise<void> | void;
  onSaveTerrainModel?: (model: TerrainModelItem) => Promise<void> | void;
  onLoadPosEpochs?: (fileName: string, posText: string) => Promise<void> | void;
}

type RasterDisplayMode = 'elevation' | 'slope' | 'aspect' | 'cutfill';
type MapInteractionTool = 'inspect' | 'draw_aoi' | 'draw_profile';
type AnalysisSubTab = 'surface' | 'slope_aspect' | 'profile' | 'cutfill' | 'points';

const CRS_OPTIONS: Array<{ id: GnssCrsId; labelAr: string; labelFr: string }> = [
  { id: 'EPSG:3055_NORD', labelAr: 'Voirol 1875 / شمال الجزائر (EPSG:3055)', labelFr: 'Voirol 1875 / Nord Algérie (EPSG:3055)' },
  { id: 'EPSG:3056_SUD', labelAr: 'Voirol 1875 / جنوب الجزائر (EPSG:3056)', labelFr: 'Voirol 1875 / Sud Algérie (EPSG:3056)' },
  { id: 'UTM_31N', labelAr: 'WGS 84 / UTM Zone 31N (EPSG:32631)', labelFr: 'WGS 84 / UTM Zone 31N (EPSG:32631)' },
  { id: 'UTM_30N', labelAr: 'WGS 84 / UTM Zone 30N (EPSG:32630)', labelFr: 'WGS 84 / UTM Zone 30N (EPSG:32630)' },
  { id: 'UTM_32N', labelAr: 'WGS 84 / UTM Zone 32N (EPSG:32632)', labelFr: 'WGS 84 / UTM Zone 32N (EPSG:32632)' },
  { id: 'WGS84', labelAr: 'WGS 84 الجغرافي (Lat / Lon - غير متري)', labelFr: 'WGS 84 Géographique (Lat / Lon - Non métrique)' },
];

const CONTOUR_INTERVALS: ContourIntervalOption[] = [0.25, 0.5, 1, 2, 5, 10];

function lerpRgb(c1: [number, number, number], c2: [number, number, number], t: number): [number, number, number] {
  const f = Math.max(0, Math.min(1, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * f),
    Math.round(c1[1] + (c2[1] - c1[1]) * f),
    Math.round(c1[2] + (c2[2] - c1[2]) * f),
  ];
}

function elevationToRgb(t: number): [number, number, number] {
  const stops: Array<{ p: number; c: [number, number, number] }> = [
    { p: 0.0, c: [22, 101, 52] }, // deep valley green
    { p: 0.25, c: [101, 163, 13] }, // olive green
    { p: 0.5, c: [234, 179, 8] }, // yellow-ochre
    { p: 0.75, c: [194, 65, 12] }, // terracotta brown
    { p: 1.0, c: [248, 250, 252] }, // ridge peak white
  ];
  const cl = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    if (cl <= stops[i + 1].p) {
      const localT = (cl - stops[i].p) / (stops[i + 1].p - stops[i].p);
      return lerpRgb(stops[i].c, stops[i + 1].c, localT);
    }
  }
  return stops[stops.length - 1].c;
}

function slopePctToRgb(pct: number): [number, number, number] {
  if (pct < 3) return [16, 185, 129]; // emerald flat
  if (pct < 8) return [132, 204, 22]; // lime gentle
  if (pct < 15) return [245, 158, 11]; // amber moderate
  if (pct < 30) return [249, 115, 22]; // orange steep
  return [220, 38, 38]; // red very steep
}

function aspectToRgb(deg: number): [number, number, number] {
  if (deg < 0) return [148, 163, 184]; // flat grey
  if (deg >= 337.5 || deg < 22.5) return [239, 68, 68]; // N
  if (deg < 67.5) return [249, 115, 22]; // NE
  if (deg < 112.5) return [234, 179, 8]; // E
  if (deg < 157.5) return [132, 204, 22]; // SE
  if (deg < 202.5) return [16, 185, 129]; // S
  if (deg < 247.5) return [6, 182, 212]; // SW
  if (deg < 292.5) return [59, 130, 246]; // W
  return [139, 92, 246]; // NW
}

function cutFillDeltaToRgb(delta: number, maxAbs: number): [number, number, number] {
  const norm = Math.min(1, Math.abs(delta) / Math.max(0.25, maxAbs));
  if (Math.abs(delta) < 0.02) return [148, 163, 184];
  if (delta > 0) {
    // Cut -> amber to red
    return lerpRgb([253, 224, 71], [220, 38, 38], norm);
  }
  // Fill -> cyan to deep blue
  return lerpRgb([125, 211, 252], [30, 64, 175], norm);
}

export const TerrainAnalysisView: React.FC<TerrainAnalysisViewProps> = ({
  language,
  projects,
  parcels,
  gnssSessions,
  activeEpochs,
  activeCrs,
  activeSessionTitle,
  activeProjectId,
  savedAnalyses = [],
  onSaveTerrainAnalysis,
  onSaveTerrainModel,
  onLoadPosEpochs,
}) => {
  // Source POS Epochs selection: either live activeEpochs from GNSS view or selected saved session / uploaded POS
  const [selectedSessionId, setSelectedSessionId] = useState<string>('__active__');
  const [pointMode, setPointMode] = useState<'gnss_occupations' | 'gnss_epochs' | 'survey_file'>('gnss_occupations');
  const [filePoints, setFilePoints] = useState<TerrainSurveyPoint[]>([]);
  const [fileInfo, setFileInfo] = useState<{ name: string; warnings: string[]; layout: string } | null>(null);
  const [localEpochs, setLocalEpochs] = useState<GnssSolutionEpoch[] | null>(null);
  const [localTitle, setLocalTitle] = useState<string>('');

  const [terrainCrs, setTerrainCrs] = useState<GnssCrsId>(activeCrs === 'WGS84' ? 'EPSG:3055_NORD' : activeCrs);
  const [filterMode, setFilterMode] = useState<TerrainSurveyFilterMode>('all_valid');
  const [verticalConfig, setVerticalConfig] = useState<TerrainVerticalConfig>(DEFAULT_VERTICAL_CONFIG);

  // Interpolation & DEM parameters
  const [method, setMethod] = useState<TerrainInterpolationMethod>('TIN');
  const [idwPower, setIdwPower] = useState<number>(2);
  const [cellSizeM, setCellSizeM] = useState<number>(1);
  const [boundaryPolygon, setBoundaryPolygon] = useState<[number, number][] | null>(null);
  const [draftAoiPoints, setDraftAoiPoints] = useState<[number, number][]>([]);

  // Generated Surfaces & Derived Products
  const [dem, setDem] = useState<DemRaster | null>(null);
  const [tinSurface, setTinSurface] = useState<TinSurface | null>(null);
  const [demErrorMsg, setDemErrorMsg] = useState<string>('');

  // Contours
  const [contourIntervalM, setContourIntervalM] = useState<ContourIntervalOption>(1);
  const [majorIntervalM, setMajorIntervalM] = useState<number>(5);
  const [contoursResult, setContoursResult] = useState<ContourGenerationResult | null>(null);
  const [isExportingGpkg, setIsExportingGpkg] = useState<boolean>(false);

  // Slope & Aspect
  const [slopeAspect, setSlopeAspect] = useState<SlopeAspectGrid | null>(null);

  // Profiles
  const [draftProfilePoints, setDraftProfilePoints] = useState<[number, number][]>([]);
  const [profileLine, setProfileLine] = useState<[number, number][]>([]);
  const [profileResult, setProfileResult] = useState<TerrainProfileResult | null>(null);

  // Cut / Fill
  const [cutFillMode, setCutFillMode] = useState<'flat_datum' | 'sloped_plane'>('flat_datum');
  const [datumElevationM, setDatumElevationM] = useState<number>(0);
  const [slopeXPercent, setSlopeXPercent] = useState<number>(0);
  const [slopeYPercent, setSlopeYPercent] = useState<number>(0);
  const [cutFillResult, setCutFillResult] = useState<TerrainCutFillResult | null>(null);

  // Map layer toggles (Requirement 5: Show GNSS Trajectory OFF by default!)
  const [showSurveyPoints, setShowSurveyPoints] = useState<boolean>(true);
  const [showDemLayer, setShowDemLayer] = useState<boolean>(true);
  const [showContoursLayer, setShowContoursLayer] = useState<boolean>(true);
  const [showMajorContoursLayer, setShowMajorContoursLayer] = useState<boolean>(true);
  const [showBoundaryLayer, setShowBoundaryLayer] = useState<boolean>(true);
  const [showGnssTrajectory, setShowGnssTrajectory] = useState<boolean>(false);
  const [showTinMesh, setShowTinMesh] = useState<boolean>(false);

  const [rasterMode, setRasterMode] = useState<RasterDisplayMode>('elevation');
  const [mapTool, setMapTool] = useState<MapInteractionTool>('inspect');
  const [subTab, setSubTab] = useState<AnalysisSubTab>('surface');

  // Map Viewport & Inspector
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isPanningRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const [inspectedProbe, setInspectedProbe] = useState<{
    easting: number;
    northing: number;
    elevation: number | null;
    slopePct: number | null;
    slopeDeg: number | null;
    aspectDeg: number | null;
    cutFillDelta: number | null;
    nearestPointId?: string;
  } | null>(null);
  const [saveNotice, setSaveNotice] = useState<string>('');
  const [pointsLimit, setPointsLimit] = useState<number>(150);

  const demCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Resolve active POS epochs source
  const sourceEpochs: GnssSolutionEpoch[] = useMemo(() => {
    if (localEpochs && selectedSessionId === '__local__') return localEpochs;
    if (selectedSessionId !== '__active__' && selectedSessionId !== '__local__') {
      const found = gnssSessions.find((s) => s.id === selectedSessionId);
      if (found) return found.epochs || [];
    }
    if (activeEpochs.length > 0) return activeEpochs;
    if (gnssSessions.length > 0) return gnssSessions[0].epochs || [];
    return [];
  }, [localEpochs, selectedSessionId, gnssSessions, activeEpochs]);

  const sourceLabel = useMemo(() => {
    if (localEpochs && selectedSessionId === '__local__') return localTitle || 'Imported .POS';
    if (selectedSessionId !== '__active__' && selectedSessionId !== '__local__') {
      const found = gnssSessions.find((s) => s.id === selectedSessionId);
      if (found) return found.title;
    }
    if (activeEpochs.length > 0) return activeSessionTitle || 'Active GNSS Session';
    if (gnssSessions.length > 0) return gnssSessions[0].title;
    return msg(language, 'لا توجد نقاط POS محملة', 'Aucun fichier POS chargé', 'No POS loaded');
  }, [localEpochs, selectedSessionId, localTitle, gnssSessions, activeEpochs, activeSessionTitle, language]);

  // Survey points: survey file (total station / CSV / XYZ) OR GNSS.
  // GNSS epochs are only used one-by-one when the user explicitly selects "all epochs";
  // by default static occupations are averaged into one point each.
  const surveyPoints = useMemo(() => {
    if (pointMode === 'survey_file') return filePoints;
    const raw = buildSurveyPointsFromGnssEpochs(sourceEpochs, terrainCrs, {
      filterMode,
      verticalConfig,
    }).map((p) => ({ ...p, origin: 'gnss_epoch' as const }));
    if (pointMode === 'gnss_occupations') return aggregateGnssOccupations(raw).points;
    return raw;
  }, [pointMode, filePoints, sourceEpochs, terrainCrs, filterMode, verticalConfig]);

  const handleSurveyFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const parsed = parseSurveyPointsFile(await files[0].text());
    setFilePoints(parsed.points);
    setFileInfo({ name: files[0].name, warnings: parsed.warnings, layout: parsed.layout });
    setPointMode('survey_file');
    setDemErrorMsg('');
  };

  // Live Pre-DEM Quality Control evaluation
  const liveQuality = useMemo(() => {
    return validateTerrainSurveyPoints(surveyPoints, terrainCrs, {
      boundaryPolygon,
      cellSizeM,
    });
  }, [surveyPoints, terrainCrs, boundaryPolygon, cellSizeM]);

  // Reset derived surfaces if source CRS changes
  useEffect(() => {
    setDem(null);
    setTinSurface(null);
    setContoursResult(null);
    setSlopeAspect(null);
    setCutFillResult(null);
    setProfileResult(null);
    setInspectedProbe(null);
  }, [terrainCrs, selectedSessionId]);

  const handleDirectPosUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const f = files[0];
    const text = await f.text();
    const parsed = parseRtklibPosFile(text, terrainCrs);
    setLocalEpochs(parsed.epochs);
    setLocalTitle(f.name);
    setSelectedSessionId('__local__');
    setDemErrorMsg('');
    if (onLoadPosEpochs) {
      await onLoadPosEpochs(f.name, text);
    }
  };

  const handleImportBoundaryFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const raw = JSON.parse(await files[0].text());
      const feat =
        raw?.type === 'FeatureCollection'
          ? raw.features?.find((ft: any) => ft?.geometry?.type === 'Polygon' || ft?.geometry?.type === 'MultiPolygon')
          : raw?.type === 'Feature'
          ? raw
          : null;
      if (!feat?.geometry?.coordinates) return;
      const ring: [number, number][] =
        feat.geometry.type === 'MultiPolygon'
          ? feat.geometry.coordinates[0][0]
          : feat.geometry.coordinates[0];
      if (!Array.isArray(ring) || ring.length < 3) return;

      // Convert WGS84 ring to active terrain CRS if coordinates look like lon/lat
      const epsg = gnssCrsToEpsgCode(terrainCrs);
      const targetProj = epsg ? `EPSG:${epsg}` : 'EPSG:3055';
      const projectedRing: [number, number][] = ring.map(([x, y]) => {
        if (Math.abs(x) <= 180 && Math.abs(y) <= 90 && terrainCrs !== 'WGS84') {
          return reprojectWgs84ToProjected([x, y], targetProj);
        }
        return [x, y];
      });
      setBoundaryPolygon(projectedRing);
      setDemErrorMsg('');
    } catch {
      setDemErrorMsg(msg(language, 'تعذر قراءة ملف الحدود GeoJSON.', 'Erreur lecture GeoJSON AOI.', 'Failed to read GeoJSON AOI.'));
    }
  };

  const handleApplyParcelBoundary = (parcelId: string) => {
    const p = parcels.find((item) => item.id === parcelId);
    if (!p || !p.points || p.points.length < 3) return;
    setBoundaryPolygon(p.points.map((pt) => [pt.easting, pt.northing]));
    setDemErrorMsg('');
  };

  const handleGenerateDem = () => {
    setDemErrorMsg('');
    setSaveNotice('');
    const result = generateDemFromSurveyPoints({
      points: surveyPoints,
      crs: terrainCrs,
      method,
      cellSizeM,
      boundaryPolygon,
      idwPower,
    });

    if (!result.ok || !result.dem) {
      const reasonList = language === 'ar' ? result.quality.blockingReasonsAr : result.quality.blockingReasonsFr;
      setDemErrorMsg(
        reasonList.join(' | ') ||
          msg(language, 'تعذر إنشاء DEM بسبب فشل فحص الجودة.', 'Échec QC : impossible de générer le MNT.', 'Quality control prevented DEM generation.')
      );
      setDem(null);
      setTinSurface(result.tin);
      return;
    }

    setDem(result.dem);
    setTinSurface(result.tin);
    setDatumElevationM(result.dem.meanElevationM);
    setRasterMode('elevation');

    // Automatically compute Slope & Aspect from the generated DEM
    const sa = computeSlopeAndAspect(result.dem);
    setSlopeAspect(sa);

    // Clear outdated contours/cutfill until regenerated or update cutfill
    setContoursResult(null);
    setCutFillResult(
      computeDemCutAndFill(result.dem, {
        mode: cutFillMode,
        datumElevationM: result.dem.meanElevationM,
        slopeXPercent,
        slopeYPercent,
      })
    );

    if (profileLine.length >= 2) {
      setProfileResult(
        computeTerrainProfile(result.dem, profileLine, {
          designDatumZ: result.dem.meanElevationM,
        })
      );
    }
  };

  const handleGenerateContours = () => {
    if (!dem) return;
    const res = generateContoursFromDem(dem, contourIntervalM, majorIntervalM);
    setContoursResult(res);
  };

  const handleComputeCutFill = () => {
    if (!dem) return;
    const cf = computeDemCutAndFill(dem, {
      mode: cutFillMode,
      datumElevationM,
      slopeXPercent,
      slopeYPercent,
    });
    setCutFillResult(cf);
    if (profileLine.length >= 2) {
      setProfileResult(
        computeTerrainProfile(dem, profileLine, {
          designDatumZ: datumElevationM,
        })
      );
    }
  };

  // Map coordinate bounding box combining survey points, DEM, and boundary
  const mapBounds = useMemo(() => {
    const validPts = surveyPoints.filter((p) => p.isValid);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const p of validPts) {
      if (p.easting < minX) minX = p.easting;
      if (p.easting > maxX) maxX = p.easting;
      if (p.northing < minY) minY = p.northing;
      if (p.northing > maxY) maxY = p.northing;
    }
    if (boundaryPolygon) {
      for (const [x, y] of boundaryPolygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (dem) {
      minX = Math.min(minX, dem.minX);
      maxX = Math.max(maxX, dem.maxX);
      minY = Math.min(minY, dem.minY);
      maxY = Math.max(maxY, dem.maxY);
    }
    if (!Number.isFinite(minX)) return null;

    const W = 820;
    const H = 470;
    const pad = 42;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const baseScale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const scale = baseScale * zoomScale;

    const toScreen = (x: number, y: number): [number, number] => [
      W / 2 + (x - cx) * scale + panOffset.x,
      H / 2 - (y - cy) * scale + panOffset.y,
    ];

    const toWorld = (sx: number, sy: number): [number, number] => [
      cx + (sx - W / 2 - panOffset.x) / scale,
      cy - (sy - H / 2 - panOffset.y) / scale,
    ];

    return { W, H, minX, maxX, minY, maxY, scale, toScreen, toWorld };
  }, [surveyPoints, boundaryPolygon, dem, zoomScale, panOffset]);

  // Render DEM/Slope/Aspect/CutFill raster on HTML5 Canvas positioned inside the exact projected bounds
  useEffect(() => {
    const canvas = demCanvasRef.current;
    if (!canvas || !dem || !showDemLayer) return;
    canvas.width = dem.cols;
    canvas.height = dem.rows;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(dem.cols, dem.rows);
    const data = img.data;
    const spanElev = Math.max(0.01, dem.maxElevationM - dem.minElevationM);
    const maxCutFillAbs = cutFillResult
      ? Math.max(0.25, cutFillResult.maxCutDepthM, cutFillResult.maxFillDepthM)
      : 1;

    for (let r = 0; r < dem.rows; r++) {
      // Canvas row 0 is top (north = dem.rows - 1)
      const srcRow = dem.rows - 1 - r;
      for (let c = 0; c < dem.cols; c++) {
        const srcIdx = srcRow * dem.cols + c;
        const dstIdx = (r * dem.cols + c) * 4;
        const z = dem.values[srcIdx];
        if (!Number.isFinite(z)) {
          data[dstIdx + 3] = 0;
          continue;
        }

        let rgb: [number, number, number];
        if (rasterMode === 'slope' && slopeAspect) {
          const sPct = slopeAspect.slopePct[srcIdx];
          rgb = Number.isFinite(sPct) ? slopePctToRgb(sPct) : [148, 163, 184];
        } else if (rasterMode === 'aspect' && slopeAspect) {
          const asp = slopeAspect.aspectDeg[srcIdx];
          rgb = Number.isFinite(asp) ? aspectToRgb(asp) : [148, 163, 184];
        } else if (rasterMode === 'cutfill' && cutFillResult) {
          const d = cutFillResult.deltaValues[srcIdx];
          rgb = Number.isFinite(d) ? cutFillDeltaToRgb(d, maxCutFillAbs) : [148, 163, 184];
        } else {
          const t = (z - dem.minElevationM) / spanElev;
          rgb = elevationToRgb(t);
        }

        data[dstIdx] = rgb[0];
        data[dstIdx + 1] = rgb[1];
        data[dstIdx + 2] = rgb[2];
        data[dstIdx + 3] = 225;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [dem, showDemLayer, rasterMode, slopeAspect, cutFillResult]);

  // Smart non-overlapping contour labels on Major contours only (Requirement 7)
  const majorContourLabels = useMemo(() => {
    if (!contoursResult || !showMajorContoursLayer || !mapBounds) return [];
    const labels: Array<{ x: number; y: number; text: string; key: string }> = [];
    const minScreenSpacingPx = 78; // prevent label crowding when dense

    for (const cnt of contoursResult.contours) {
      if (cnt.contourType !== 'major' || cnt.geometry.length < 2) continue;
      const midPt = cnt.geometry[Math.floor(cnt.geometry.length / 2)];
      const [sx, sy] = mapBounds.toScreen(midPt[0], midPt[1]);

      if (sx < 15 || sx > mapBounds.W - 15 || sy < 12 || sy > mapBounds.H - 12) continue;

      const tooClose = labels.some(
        (existing) => Math.hypot(existing.x - sx, existing.y - sy) < minScreenSpacingPx
      );
      if (tooClose) continue;

      const labelText = Number.isInteger(cnt.elevation)
        ? `${cnt.elevation} m`
        : `${cnt.elevation.toFixed(2)} m`;
      labels.push({ x: sx, y: sy, text: labelText, key: cnt.id });
    }
    return labels;
  }, [contoursResult, showMajorContoursLayer, mapBounds]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isPanningRef.current.moved || !mapBounds) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * mapBounds.W;
    const sy = ((e.clientY - rect.top) / rect.height) * mapBounds.H;
    const [wx, wy] = mapBounds.toWorld(sx, sy);

    if (mapTool === 'draw_aoi') {
      setDraftAoiPoints((prev) => [...prev, [Number(wx.toFixed(3)), Number(wy.toFixed(3))]]);
      return;
    }

    if (mapTool === 'draw_profile') {
      setDraftProfilePoints((prev) => [...prev, [Number(wx.toFixed(3)), Number(wy.toFixed(3))]]);
      return;
    }

    // Inspect mode: query DEM elevation, Slope, Aspect, Cut/Fill at clicked location
    let elev: number | null = null;
    let sPct: number | null = null;
    let sDeg: number | null = null;
    let asp: number | null = null;
    let cfDelta: number | null = null;

    if (dem) {
      const sampled = sampleDemElevation(dem, wx, wy);
      elev = sampled !== null ? Number(sampled.toFixed(2)) : null;

      const c = Math.floor((wx - dem.minX) / dem.cellSizeM);
      const r = Math.floor((wy - dem.minY) / dem.cellSizeM);
      if (c >= 0 && c < dem.cols && r >= 0 && r < dem.rows) {
        const idx = r * dem.cols + c;
        if (slopeAspect) {
          sPct = Number.isFinite(slopeAspect.slopePct[idx]) ? slopeAspect.slopePct[idx] : null;
          sDeg = Number.isFinite(slopeAspect.slopeDeg[idx]) ? slopeAspect.slopeDeg[idx] : null;
          asp = Number.isFinite(slopeAspect.aspectDeg[idx]) ? slopeAspect.aspectDeg[idx] : null;
        }
        if (cutFillResult && Number.isFinite(cutFillResult.deltaValues[idx])) {
          cfDelta = Number(cutFillResult.deltaValues[idx].toFixed(2));
        }
      }
    }

    setInspectedProbe({
      easting: Number(wx.toFixed(3)),
      northing: Number(wy.toFixed(3)),
      elevation: elev,
      slopePct: sPct,
      slopeDeg: sDeg,
      aspectDeg: asp,
      cutFillDelta: cfDelta,
    });
  };

  const finishDraftAoi = () => {
    if (draftAoiPoints.length >= 3) {
      setBoundaryPolygon(draftAoiPoints);
      setDraftAoiPoints([]);
      setMapTool('inspect');
      setDemErrorMsg('');
    }
  };

  const finishDraftProfile = () => {
    if (draftProfilePoints.length >= 2 && dem) {
      setProfileLine(draftProfilePoints);
      setProfileResult(
        computeTerrainProfile(dem, draftProfilePoints, {
          designDatumZ: cutFillResult ? cutFillResult.datumElevationM : dem.meanElevationM,
        })
      );
      setDraftProfilePoints([]);
      setMapTool('inspect');
      setSubTab('profile');
    }
  };

  const triggerDownload = (content: BlobPart, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportDemGeoTiff = () => {
    if (!dem) return;
    const tifBytes = exportDemToGeoTiff(dem);
    const copyBuffer = new Uint8Array(tifBytes).buffer;
    triggerDownload(copyBuffer, `${sourceLabel.replace(/\s+/g, '_')}_DEM.tif`, 'image/tiff');
  };

  const handleExportContoursGeoPackage = async () => {
    if (!contoursResult || contoursResult.contours.length === 0) return;
    setIsExportingGpkg(true);
    try {
      const res = await fetch('/api/topography/export-gpkg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contours: contoursResult.contours,
          epsgCode: dem?.epsgCode || gnssCrsToEpsgCode(terrainCrs) || 32631,
          layerName: 'contours',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'GeoPackage export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sourceLabel.replace(/\s+/g, '_')}_contours.gpkg`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setDemErrorMsg(err instanceof Error ? err.message : 'تعذر تصدير ملف GeoPackage.');
    } finally {
      setIsExportingGpkg(false);
    }
  };

  const handleSaveAnalysisToProject = async () => {
    if (!dem) return;
    const targetProjectId = activeProjectId || projects[0]?.id || '';
    const title = `${sourceLabel} — ${method} ${dem.cellSizeM}m`;

    if (onSaveTerrainAnalysis) {
      await onSaveTerrainAnalysis({
        id: `terrain_${Date.now()}`,
        projectId: targetProjectId,
        gnssSessionId: selectedSessionId !== '__active__' && selectedSessionId !== '__local__' ? selectedSessionId : undefined,
        title,
        createdAt: new Date().toISOString(),
        crs: dem.crs,
        method: dem.method,
        cellSizeM: dem.cellSizeM,
        pointCount: dem.sourcePointCount,
        minElevationM: dem.minElevationM,
        maxElevationM: dem.maxElevationM,
        meanElevationM: dem.meanElevationM,
        reliefM: dem.reliefM,
        contourIntervalM: contoursResult?.intervalM || contourIntervalM,
        contoursCount: contoursResult?.contours.length || 0,
        datumElevationM: cutFillResult?.datumElevationM,
        cutVolumeM3: cutFillResult?.cutVolumeM3,
        fillVolumeM3: cutFillResult?.fillVolumeM3,
        netVolumeM3: cutFillResult?.netVolumeM3,
      });
    }

    if (onSaveTerrainModel) {
      await onSaveTerrainModel({
        id: `dtm_gnss_${Date.now()}`,
        projectId: targetProjectId,
        title,
        type: contoursResult ? 'courbes_niveau' : 'mnt_dsm',
        droneModel: `GNSS RTKLIB (${method})`,
        resolutionGSD: `${dem.cellSizeM} m/cell`,
        flightAltitudeM: Math.round(dem.meanElevationM),
        captureDate: new Date().toISOString().slice(0, 10),
        crs: gnssCrsLabel(dem.crs),
        surfaceAreaHa: Number((dem.coveredAreaM2 / 10000).toFixed(4)),
        datumElevationM: cutFillResult?.datumElevationM ?? dem.meanElevationM,
        cutVolumeM3: cutFillResult?.cutVolumeM3,
        fillVolumeM3: cutFillResult?.fillVolumeM3,
        netVolumeM3: cutFillResult?.netVolumeM3,
        notes: `DEM ${dem.cols}×${dem.rows} من ${dem.sourcePointCount} نقطة GNSS | Min: ${dem.minElevationM}m, Max: ${dem.maxElevationM}m`,
      });
    }

    setSaveNotice(
      msg(
        language,
        'تم حفظ نتائج تحليل التضاريس (DEM / Contours / Cut-Fill) داخل المشروع.',
        'Analyse de terrain enregistrée dans le projet.',
        'Terrain analysis saved to project.'
      )
    );
  };

  // Workflow progress steps
  const pipelineStages = [
    { label: 'GNSS', active: sourceEpochs.length > 0 },
    { label: 'POS', active: sourceEpochs.length > 0 },
    { label: 'Survey Points', active: surveyPoints.some((p) => p.isValid) },
    { label: 'Terrain Surface', active: Boolean(tinSurface || dem) },
    { label: 'DEM', active: Boolean(dem) },
    { label: 'Contours', active: Boolean(contoursResult && contoursResult.contours.length > 0) },
    { label: 'Slope', active: Boolean(slopeAspect) },
    { label: 'Aspect', active: Boolean(slopeAspect) },
    { label: 'Profiles', active: Boolean(profileResult && profileResult.stations.length > 0) },
    { label: 'Cut/Fill', active: Boolean(cutFillResult) },
  ];

  // Calculate raster overlay screen rectangle
  const demScreenRect = useMemo(() => {
    if (!dem || !mapBounds) return null;
    const [left, top] = mapBounds.toScreen(dem.minX, dem.maxY);
    const [right, bottom] = mapBounds.toScreen(dem.maxX, dem.minY);
    return {
      left,
      top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    };
  }, [dem, mapBounds]);

  return (
    <div className="space-y-5" data-testid="terrain-analysis-view">
      {/* Workflow Progress Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center">
              <Mountain className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {msg(
                  language,
                  'تحليل التضاريس الطوبوغرافي من نقاط GNSS / RTKLIB POS',
                  'Analyse Topographique du Terrain depuis GNSS / RTKLIB POS',
                  'GNSS POS Terrain Analysis Engine'
                )}
              </h3>
              <p className="text-[11px] text-slate-500">
                {msg(
                  language,
                  'المصدر الفعلي: RTKLIB POS — حسابات مترية (Easting/Northing) دون تعديل ارتفاعي تلقائي',
                  'Source réelle : RTKLIB POS — calculs métriques (Easting/Northing) sans correction altimétrique auto',
                  'Real RTKLIB POS source — metric Easting/Northing engine with explicit vertical settings'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dem && (
              <button
                type="button"
                onClick={handleSaveAnalysisToProject}
                data-testid="terrain-save-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{msg(language, 'حفظ في المشروع', 'Enregistrer dans le Projet', 'Save to Project')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-5 md:grid-cols-10 gap-1.5 pt-2 border-t border-slate-100">
          {pipelineStages.map((st, idx) => (
            <div
              key={st.label}
              className={`px-1.5 py-1.5 rounded-lg text-[10px] font-bold text-center truncate border ${
                st.active
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-50 text-slate-400 border-slate-200'
              }`}
            >
              {idx + 1}. {st.label}
            </div>
          ))}
        </div>

        {saveNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL (4 cols): Source POS, Vertical Settings, Surface/DEM Controls, Contours, QC */}
        <div className="xl:col-span-4 space-y-4">
          {/* 1. POS Survey Source & Explicit Vertical Transform */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-blue-600" />
                <span>{msg(language, '1. نقاط الرفع (GNSS POS)', '1. Points Levés (GNSS POS)', '1. Survey Points (GNSS POS)')}</span>
              </h4>
              <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3 h-3" />
                <span>.POS</span>
                <input
                  type="file"
                  accept=".pos,.txt"
                  onChange={(e) => handleDirectPosUpload(e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2" data-testid="terrain-point-source">
              <select
                value={pointMode}
                onChange={(e) => setPointMode(e.target.value as typeof pointMode)}
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="gnss_occupations">{msg(language, 'GNSS: نقاط المحطات (متوسط الإقامات)', 'GNSS : points stationnés (moyenne)', 'GNSS: occupied points (averaged)')}</option>
                <option value="gnss_epochs">{msg(language, 'GNSS: كل الحقب (مسار)', 'GNSS : toutes les époques (trajectoire)', 'GNSS: all epochs (trajectory)')}</option>
                <option value="survey_file">{msg(language, 'ملف نقاط (CSV / TXT / XYZ)', 'Fichier de points (CSV / TXT / XYZ)', 'Point file (CSV / TXT / XYZ)')}</option>
              </select>
              <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3 h-3" />
                <span>CSV/TXT/XYZ</span>
                <input type="file" accept=".csv,.txt,.xyz" onChange={(e) => handleSurveyFileUpload(e.target.files)} className="hidden" data-testid="survey-file-input" />
              </label>
            </div>
            {pointMode === 'survey_file' && fileInfo && (
              <div className="text-[11px] text-slate-600 space-y-0.5">
                <div className="font-mono">{fileInfo.name} · {fileInfo.layout} · {filePoints.length} pts · CRS {terrainCrs}</div>
                {fileInfo.warnings.map((w, i) => (
                  <div key={i} className="text-amber-800">• {w}</div>
                ))}
              </div>
            )}

            <div className={pointMode === 'survey_file' ? 'opacity-50 pointer-events-none' : ''}>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {msg(language, 'مصدر نقاط POS', 'Source des points POS', 'POS Source Session')}
              </label>
              <select
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
              >
                {activeEpochs.length > 0 && (
                  <option value="__active__">
                    {activeSessionTitle || 'Active GNSS Solution'} ({activeEpochs.length} pts)
                  </option>
                )}
                {localEpochs && (
                  <option value="__local__">
                    {localTitle} ({localEpochs.length} pts)
                  </option>
                )}
                {gnssSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.epochs.length} pts)
                  </option>
                ))}
                {activeEpochs.length === 0 && !localEpochs && gnssSessions.length === 0 && (
                  <option value="__active__">{msg(language, 'لا توجد جلسات POS بعد', 'Aucune session POS', 'No POS session')}</option>
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'نظام الإحداثيات (CRS)', 'Système CRS (m)', 'Terrain CRS (meters)')}
                </label>
                <select
                  value={terrainCrs}
                  onChange={(e) => setTerrainCrs(e.target.value as GnssCrsId)}
                  data-testid="terrain-crs-select"
                  className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  {CRS_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {language === 'ar' ? c.labelAr : c.labelFr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'فلتر الجودة', 'Filtre qualité', 'Quality Filter')}
                </label>
                <select
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value as TerrainSurveyFilterMode)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  <option value="all_valid">{msg(language, 'جميع النقاط الصالحة', 'Tous valides', 'All Valid')}</option>
                  <option value="fix_and_float">Fix + Float (Q=1,2)</option>
                  <option value="fix_only">Fix Only (Q=1)</option>
                </select>
              </div>
            </div>

            {/* Explicit Vertical Transformation Setting (Default: NONE) */}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700">
                  {msg(language, 'مصدر الارتفاع والتحويل الرأسي', 'Source Z / Transformation verticale', 'Height Source & Vertical Transform')}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                  {verticalConfig.mode === 'none'
                    ? 'POS Height As-Is'
                    : verticalConfig.mode === 'constant_offset'
                    ? `Offset ${verticalConfig.offsetM >= 0 ? '+' : ''}${verticalConfig.offsetM}m`
                    : `Geoid N=${verticalConfig.geoidUndulationN}m`}
                </span>
              </div>
              <select
                value={verticalConfig.mode}
                onChange={(e) =>
                  setVerticalConfig((prev) => ({
                    ...prev,
                    mode: e.target.value as TerrainVerticalTransformMode,
                  }))
                }
                data-testid="terrain-vertical-mode"
                className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="none">
                  {msg(language, 'بدون تحويل تلقائي (ارتفاع POS كما هو)', 'Aucune correction auto (Hauteur POS brute)', 'None — Use RTKLIB POS Height As-Is')}
                </option>
                <option value="constant_offset">
                  {msg(language, 'إزاحة رأسية صريحة (+ΔZ m)', 'Décalage vertical explicite (+ΔZ m)', 'Explicit Vertical Offset (+ΔZ m)')}
                </option>
                <option value="geoid_n">
                  {msg(language, 'تحويل جيود صريح (H = h - N)', 'Ondulation du géoïde explicite (H = h - N)', 'Explicit Geoid Undulation (H = h - N)')}
                </option>
              </select>

              {verticalConfig.mode === 'constant_offset' && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-600 shrink-0">ΔZ (m):</label>
                  <input
                    type="number"
                    step="0.001"
                    value={verticalConfig.offsetM}
                    onChange={(e) =>
                      setVerticalConfig((prev) => ({ ...prev, offsetM: parseFloat(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
              )}

              {verticalConfig.mode === 'geoid_n' && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-600 shrink-0">Geoid N (m):</label>
                  <input
                    type="number"
                    step="0.001"
                    value={verticalConfig.geoidUndulationN}
                    onChange={(e) =>
                      setVerticalConfig((prev) => ({ ...prev, geoidUndulationN: parseFloat(e.target.value) || 0 }))
                    }
                    className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                  />
                </div>
              )}
            </div>

            {/* Survey Points Export */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-semibold text-slate-600">
                {msg(language, `النقاط الجاهزة: ${liveQuality.validPoints} / ${surveyPoints.length}`, `Points valides : ${liveQuality.validPoints}/${surveyPoints.length}`, `Valid: ${liveQuality.validPoints}/${surveyPoints.length}`)}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={surveyPoints.length === 0}
                  onClick={() =>
                    triggerDownload(
                      exportSurveyPointsToCsv(surveyPoints, terrainCrs),
                      `${sourceLabel.replace(/\s+/g, '_')}_survey_points.csv`,
                      'text/csv;charset=utf-8;'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-lg"
                >
                  <FileSpreadsheet className="w-3 h-3 text-emerald-600" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  disabled={surveyPoints.length === 0}
                  onClick={() =>
                    triggerDownload(
                      exportSurveyPointsToGeoJson(surveyPoints, terrainCrs, sourceLabel),
                      `${sourceLabel.replace(/\s+/g, '_')}_survey_points.geojson`,
                      'application/geo+json'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-lg"
                >
                  <Download className="w-3 h-3 text-blue-600" />
                  <span>GeoJSON</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. Terrain Surface & DEM Generation */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <span>{msg(language, '2. سطح التضاريس وتوليد DEM', '2. Surface & Génération MNT (DEM)', '2. Terrain Surface & DEM')}</span>
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'طريقة الاستيفاء', 'Méthode', 'Interpolation Method')}
                </label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as TerrainInterpolationMethod)}
                  data-testid="terrain-method-select"
                  className="w-full px-2.5 py-1.5 text-xs font-bold border border-slate-200 rounded-xl bg-white"
                >
                  <option value="TIN">TIN (Delaunay Triangulation)</option>
                  <option value="IDW">IDW (Inverse Distance Weighting)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'حجم الخلية (m)', 'Taille cellule (m)', 'Cell Size (m)')}
                </label>
                <input
                  type="number"
                  min={0.1}
                  step={0.25}
                  value={cellSizeM}
                  onChange={(e) => setCellSizeM(Math.max(0.1, parseFloat(e.target.value) || 1))}
                  data-testid="terrain-cellsize-input"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {method === 'IDW' && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 font-semibold">IDW Power (p):</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  step={0.5}
                  value={idwPower}
                  onChange={(e) => setIdwPower(Math.max(1, parseFloat(e.target.value) || 2))}
                  className="w-24 px-2 py-1 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
            )}

            {/* Boundary / AOI Management */}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700">
                  {msg(language, 'الحدود / AOI (منع الاستقراء الخارجي)', 'Limites / AOI', 'Boundary / AOI')}
                </span>
                {boundaryPolygon && (
                  <button
                    type="button"
                    onClick={() => setBoundaryPolygon(null)}
                    className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{msg(language, 'إزالة AOI', 'Effacer', 'Clear')}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraftAoiPoints([]);
                    setMapTool((prev) => (prev === 'draw_aoi' ? 'inspect' : 'draw_aoi'));
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border ${
                    mapTool === 'draw_aoi'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  <span>{msg(language, 'رسم AOI على الخريطة', 'Dessiner AOI', 'Draw AOI')}</span>
                </button>

                <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer text-slate-700">
                  <Upload className="w-3 h-3" />
                  <span>GeoJSON AOI</span>
                  <input type="file" accept=".geojson,.json" onChange={(e) => handleImportBoundaryFile(e.target.files)} className="hidden" />
                </label>

                {parcels.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) handleApplyParcelBoundary(e.target.value);
                    }}
                    className="px-2 py-1 text-[11px] border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[140px]"
                  >
                    <option value="">{msg(language, 'من قطعة...', 'Parcelle...', 'From Parcel...')}</option>
                    {parcels.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.reference}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="text-[10px] text-slate-500">
                {boundaryPolygon
                  ? msg(language, `AOI محدد (${boundaryPolygon.length} رؤوس) — يتم قص DEM داخل AOI ∩ نقاط الرفع.`, `AOI défini (${boundaryPolygon.length} sommets).`, `AOI active (${boundaryPolygon.length} vertices).`)
                  : msg(language, 'تلقائي: يقتصر DEM حصراً على الغلاف المحدب لنقاط الرفع.', 'Auto : limité strictement à l’enveloppe convexe des points.', 'Auto: clipped strictly to survey convex hull.')}
              </div>
            </div>

            {/* Quality Control Pre-Check Box */}
            <div
              data-testid="terrain-qc-panel"
              className={`p-3 rounded-xl border space-y-2 ${
                liveQuality.verdict === 'PASS'
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : liveQuality.verdict === 'WARN'
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-rose-50/70 border-rose-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  {liveQuality.verdict === 'PASS' ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : liveQuality.verdict === 'WARN' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                  )}
                  <span>{msg(language, 'مراقبة الجودة (QC)', 'Contrôle Qualité (QC)', 'Quality Control')}</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/80 text-slate-800">
                  {liveQuality.verdict}
                </span>
              </div>

              <div className="space-y-1 text-[10px]">
                {liveQuality.checks.map((chk) => (
                  <div key={chk.id} className="flex items-start gap-1.5">
                    <span
                      className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${
                        chk.status === 'pass'
                          ? 'bg-emerald-500'
                          : chk.status === 'warn'
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-slate-700">
                      <strong>{language === 'ar' ? chk.labelAr : chk.labelFr}:</strong>{' '}
                      {language === 'ar' ? chk.detailAr : chk.detailFr}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateDem}
              data-testid="generate-dem-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              <span>Generate DEM</span>
            </button>

            {demErrorMsg && (
              <div
                data-testid="terrain-dem-error"
                className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold flex items-start gap-1.5"
              >
                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{demErrorMsg}</span>
              </div>
            )}
          </div>

          {/* 3. Contours Generation & Export */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-amber-600" />
              <span>{msg(language, '3. منحنيات التسوية (Contours)', '3. Courbes de niveau (Contours)', '3. Contours')}</span>
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'الفاصل الكنتوري (m)', 'Équidistance (m)', 'Contour Interval (m)')}
                </label>
                <select
                  value={contourIntervalM}
                  onChange={(e) => {
                    const val = Number(e.target.value) as ContourIntervalOption;
                    setContourIntervalM(val);
                    setMajorIntervalM(defaultMajorContourInterval(val));
                  }}
                  data-testid="contour-interval-select"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl bg-white"
                >
                  {CONTOUR_INTERVALS.map((iv) => (
                    <option key={iv} value={iv}>
                      {iv} m
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'الخطوط الرئيسية (Major m)', 'Courbes maîtresses (m)', 'Major Every (m)')}
                </label>
                <input
                  type="number"
                  min={contourIntervalM}
                  step={contourIntervalM}
                  value={majorIntervalM}
                  onChange={(e) => setMajorIntervalM(Math.max(contourIntervalM, parseFloat(e.target.value) || 5))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!dem}
              onClick={handleGenerateContours}
              data-testid="generate-contours-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Generate Contours</span>
            </button>

            {contoursResult && (
              <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2 text-[11px]">
                <div className="flex justify-between font-bold text-amber-900">
                  <span>Major: {contoursResult.majorCount}</span>
                  <span>Minor: {contoursResult.minorCount}</span>
                  <span>Total: {contoursResult.contours.length}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        exportContoursToGeoJson(contoursResult, terrainCrs, `${sourceLabel} Contours`),
                        `${sourceLabel.replace(/\s+/g, '_')}_contours.geojson`,
                        'application/geo+json'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg font-semibold text-amber-900"
                  >
                    <Download className="w-3 h-3" />
                    <span>GeoJSON</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingGpkg}
                    onClick={handleExportContoursGeoPackage}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg font-semibold text-amber-900"
                  >
                    <Download className="w-3 h-3" />
                    <span>{isExportingGpkg ? 'GPKG...' : 'GeoPackage'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        exportContoursToDxf(contoursResult),
                        `${sourceLabel.replace(/\s+/g, '_')}_contours.dxf`,
                        'application/dxf'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg font-semibold text-amber-900"
                  >
                    <FileCode2 className="w-3 h-3" />
                    <span>DXF</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANEL (8 cols): Interactive Map + DEM KPIs + Sub-tabs (Surface / Slope-Aspect / Profile / Cut-Fill / Points) */}
        <div className="xl:col-span-8 space-y-4">
          {/* Interactive Map Card */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            {/* Layer Toggles & Tools Bar */}
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showSurveyPoints} onChange={(e) => setShowSurveyPoints(e.target.checked)} className="rounded text-blue-600" />
                    <span>Survey Points</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showDemLayer} onChange={(e) => setShowDemLayer(e.target.checked)} className="rounded text-emerald-600" />
                    <span>DEM</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showContoursLayer} onChange={(e) => setShowContoursLayer(e.target.checked)} className="rounded text-amber-600" />
                    <span>Contours</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showMajorContoursLayer} onChange={(e) => setShowMajorContoursLayer(e.target.checked)} className="rounded text-amber-700" />
                    <span>Major Contours</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={showBoundaryLayer} onChange={(e) => setShowBoundaryLayer(e.target.checked)} className="rounded text-indigo-600" />
                    <span>Boundary</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-sky-800">
                    <input
                      type="checkbox"
                      checked={showGnssTrajectory}
                      onChange={(e) => setShowGnssTrajectory(e.target.checked)}
                      data-testid="toggle-gnss-trajectory"
                      className="rounded text-sky-600"
                    />
                    <span>Show GNSS Trajectory</span>
                  </label>
                  {tinSurface && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600">
                      <input type="checkbox" checked={showTinMesh} onChange={(e) => setShowTinMesh(e.target.checked)} className="rounded text-slate-600" />
                      <span>TIN Mesh</span>
                    </label>
                  )}
                </div>

                {/* Zoom Controls */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoomScale((z) => Math.min(24, Number((z * 1.35).toFixed(2))))}
                    className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                    title="Zoom +"
                  >
                    <ZoomIn className="w-3.5 h-3.5 text-slate-700" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomScale((z) => Math.max(0.2, Number((z / 1.35).toFixed(2))))}
                    className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                    title="Zoom -"
                  >
                    <ZoomOut className="w-3.5 h-3.5 text-slate-700" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomScale(1);
                      setPanOffset({ x: 0, y: 0 });
                    }}
                    className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                    title="Fit"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-slate-700" />
                  </button>
                </div>
              </div>

              {/* Second Toolbar: Raster Mode + Map Interaction Tool */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden text-[11px] font-bold">
                  {(['elevation', 'slope', 'aspect', 'cutfill'] as RasterDisplayMode[]).map((rm) => (
                    <button
                      key={rm}
                      type="button"
                      disabled={!dem}
                      onClick={() => setRasterMode(rm)}
                      className={`px-2.5 py-1 transition-colors disabled:opacity-40 ${
                        rasterMode === rm ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {rm === 'elevation'
                        ? 'DEM Z'
                        : rm === 'slope'
                        ? 'Slope (%)'
                        : rm === 'aspect'
                        ? 'Aspect (°)'
                        : 'Cut / Fill'}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setMapTool('inspect')}
                    className={`px-2.5 py-1 rounded-lg border ${
                      mapTool === 'inspect'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {msg(language, 'فحص الارتفاع', 'Inspecteur Z', 'Inspect Z')}
                  </button>
                  <button
                    type="button"
                    disabled={!dem}
                    onClick={() => {
                      setDraftProfilePoints([]);
                      setMapTool((prev) => (prev === 'draw_profile' ? 'inspect' : 'draw_profile'));
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border disabled:opacity-40 ${
                      mapTool === 'draw_profile'
                        ? 'bg-purple-600 text-white border-purple-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    <Ruler className="w-3 h-3" />
                    <span>{msg(language, 'رسم مقطع (Profile)', 'Tracer Profil', 'Draw Profile')}</span>
                  </button>

                  {mapTool === 'draw_aoi' && draftAoiPoints.length >= 3 && (
                    <button
                      type="button"
                      onClick={finishDraftAoi}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                    >
                      {msg(language, `اعتماد AOI (${draftAoiPoints.length})`, `Valider AOI (${draftAoiPoints.length})`, `Finish AOI (${draftAoiPoints.length})`)}
                    </button>
                  )}
                  {mapTool === 'draw_profile' && draftProfilePoints.length >= 2 && (
                    <button
                      type="button"
                      onClick={finishDraftProfile}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                    >
                      {msg(language, `حساب المقطع (${draftProfilePoints.length})`, `Calculer Profil (${draftProfilePoints.length})`, `Compute Profile (${draftProfilePoints.length})`)}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Map Viewport Canvas + SVG Overlay */}
            <div className="relative bg-slate-950 h-[440px] overflow-hidden select-none" data-testid="terrain-map-canvas">
              {mapBounds ? (
                <>
                  {/* DEM Raster HTML5 Canvas */}
                  {dem && showDemLayer && demScreenRect && (
                    <canvas
                      ref={demCanvasRef}
                      style={{
                        position: 'absolute',
                        left: `${(demScreenRect.left / mapBounds.W) * 100}%`,
                        top: `${(demScreenRect.top / mapBounds.H) * 100}%`,
                        width: `${(demScreenRect.width / mapBounds.W) * 100}%`,
                        height: `${(demScreenRect.height / mapBounds.H) * 100}%`,
                        imageRendering: 'pixelated',
                        pointerEvents: 'none',
                      }}
                    />
                  )}

                  {/* Vector Overlay SVG */}
                  <svg
                    viewBox={`0 0 ${mapBounds.W} ${mapBounds.H}`}
                    preserveAspectRatio="none"
                    className={`absolute inset-0 w-full h-full ${
                      mapTool === 'inspect' ? 'cursor-crosshair' : 'cursor-cell'
                    }`}
                    onMouseDown={(e) => {
                      isPanningRef.current = {
                        active: true,
                        moved: false,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: panOffset.x,
                        origY: panOffset.y,
                      };
                    }}
                    onMouseMove={(e) => {
                      if (!isPanningRef.current.active) return;
                      const dx = e.clientX - isPanningRef.current.startX;
                      const dy = e.clientY - isPanningRef.current.startY;
                      if (Math.hypot(dx, dy) > 4) {
                        isPanningRef.current.moved = true;
                      }
                      setPanOffset({
                        x: isPanningRef.current.origX + dx,
                        y: isPanningRef.current.origY + dy,
                      });
                    }}
                    onMouseUp={() => {
                      isPanningRef.current.active = false;
                    }}
                    onMouseLeave={() => {
                      isPanningRef.current.active = false;
                    }}
                    onClick={handleSvgClick}
                  >
                    {/* Grid lines */}
                    <g stroke="#1e293b" strokeWidth="1" strokeOpacity="0.6">
                      {[1, 2, 3, 4].map((n) => (
                        <line key={`gh-${n}`} x1={0} y1={(mapBounds.H / 5) * n} x2={mapBounds.W} y2={(mapBounds.H / 5) * n} />
                      ))}
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <line key={`gv-${n}`} x1={(mapBounds.W / 7) * n} y1={0} x2={(mapBounds.W / 7) * n} y2={mapBounds.H} />
                      ))}
                    </g>

                    {/* Optional TIN Wireframe */}
                    {showTinMesh && tinSurface && (
                      <g stroke="#94a3b8" strokeWidth="0.6" strokeOpacity="0.45" fill="none">
                        {tinSurface.triangles.map((t, idx) => {
                          const va = tinSurface.vertices[t.a];
                          const vb = tinSurface.vertices[t.b];
                          const vc = tinSurface.vertices[t.c];
                          const [ax, ay] = mapBounds.toScreen(va.x, va.y);
                          const [bx, by] = mapBounds.toScreen(vb.x, vb.y);
                          const [cx, cy] = mapBounds.toScreen(vc.x, vc.y);
                          return (
                            <polygon
                              key={`tri-${idx}`}
                              points={`${ax.toFixed(1)},${ay.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)} ${cx.toFixed(1)},${cy.toFixed(1)}`}
                            />
                          );
                        })}
                      </g>
                    )}

                    {/* Boundary: Survey Convex Hull + User AOI Polygon */}
                    {showBoundaryLayer && dem?.convexHull && dem.convexHull.length >= 3 && (
                      <polygon
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="1.4"
                        strokeDasharray="5 4"
                        points={dem.convexHull
                          .map(([x, y]) => {
                            const [sx, sy] = mapBounds.toScreen(x, y);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}
                    {showBoundaryLayer && boundaryPolygon && boundaryPolygon.length >= 3 && (
                      <polygon
                        fill="#f59e0b"
                        fillOpacity="0.06"
                        stroke="#f59e0b"
                        strokeWidth="2"
                        points={boundaryPolygon
                          .map(([x, y]) => {
                            const [sx, sy] = mapBounds.toScreen(x, y);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}

                    {/* Draft AOI Polygon */}
                    {draftAoiPoints.length >= 1 && (
                      <polyline
                        fill="none"
                        stroke="#fbbf24"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                        points={draftAoiPoints
                          .map(([x, y]) => {
                            const [sx, sy] = mapBounds.toScreen(x, y);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}

                    {/* Minor Contours */}
                    {contoursResult && showContoursLayer && (
                      <g fill="none" stroke="#fef3c7" strokeWidth="0.9" strokeOpacity="0.72">
                        {contoursResult.contours
                          .filter((c) => c.contourType === 'minor')
                          .map((c) => (
                            <polyline
                              key={c.id}
                              points={c.geometry
                                .map(([x, y]) => {
                                  const [sx, sy] = mapBounds.toScreen(x, y);
                                  return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                                })
                                .join(' ')}
                            />
                          ))}
                      </g>
                    )}

                    {/* Major Contours */}
                    {contoursResult && showMajorContoursLayer && (
                      <g fill="none" stroke="#f59e0b" strokeWidth="2.0" strokeOpacity="0.95">
                        {contoursResult.contours
                          .filter((c) => c.contourType === 'major')
                          .map((c) => (
                            <polyline
                              key={c.id}
                              points={c.geometry
                                .map(([x, y]) => {
                                  const [sx, sy] = mapBounds.toScreen(x, y);
                                  return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                                })
                                .join(' ')}
                            />
                          ))}
                      </g>
                    )}

                    {/* Major Contour Elevation Labels */}
                    {majorContourLabels.map((lbl) => (
                      <g key={`lbl-${lbl.key}`} pointerEvents="none">
                        <rect
                          x={lbl.x - 19}
                          y={lbl.y - 8}
                          width={38}
                          height={15}
                          rx={3}
                          fill="#0f172a"
                          fillOpacity="0.82"
                        />
                        <text
                          x={lbl.x}
                          y={lbl.y + 3}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight="bold"
                          fill="#fde68a"
                          fontFamily="monospace"
                        >
                          {lbl.text}
                        </text>
                      </g>
                    ))}

                    {/* GNSS Trajectory (Strictly HIDDEN unless Show GNSS Trajectory checked!) */}
                    {showGnssTrajectory && surveyPoints.filter((p) => p.isValid).length >= 2 && (
                      <polyline
                        data-testid="terrain-gnss-trajectory-line"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="1.6"
                        strokeOpacity="0.85"
                        points={surveyPoints
                          .filter((p) => p.isValid)
                          .map((p) => {
                            const [sx, sy] = mapBounds.toScreen(p.easting, p.northing);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}

                    {/* Profile Line & Draft Profile */}
                    {profileLine.length >= 2 && (
                      <polyline
                        fill="none"
                        stroke="#e879f9"
                        strokeWidth="2.5"
                        points={profileLine
                          .map(([x, y]) => {
                            const [sx, sy] = mapBounds.toScreen(x, y);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}
                    {draftProfilePoints.length >= 1 && (
                      <polyline
                        fill="none"
                        stroke="#c084fc"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                        points={draftProfilePoints
                          .map(([x, y]) => {
                            const [sx, sy] = mapBounds.toScreen(x, y);
                            return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                    )}

                    {/* Survey Points */}
                    {showSurveyPoints &&
                      surveyPoints
                        .filter((p) => p.isValid)
                        .map((p) => {
                          const [sx, sy] = mapBounds.toScreen(p.easting, p.northing);
                          const fill =
                            p.status === 'Fix'
                              ? '#10b981'
                              : p.status === 'Float'
                              ? '#f59e0b'
                              : '#ef4444';
                          return (
                            <circle
                              key={p.id}
                              cx={sx}
                              cy={sy}
                              r={3.5}
                              fill={fill}
                              stroke="#0f172a"
                              strokeWidth={1}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setInspectedProbe({
                                  easting: p.easting,
                                  northing: p.northing,
                                  elevation: Number(p.elevation.toFixed(2)),
                                  slopePct: null,
                                  slopeDeg: null,
                                  aspectDeg: null,
                                  cutFillDelta: null,
                                  nearestPointId: `${p.pointId} (${p.status})`,
                                });
                              }}
                              className="cursor-pointer"
                            />
                          );
                        })}

                    {/* Inspected Map Click Marker */}
                    {inspectedProbe && (() => {
                      const [ix, iy] = mapBounds.toScreen(inspectedProbe.easting, inspectedProbe.northing);
                      return (
                        <g pointerEvents="none">
                          <circle cx={ix} cy={iy} r={6} fill="none" stroke="#ffffff" strokeWidth={2} />
                          <circle cx={ix} cy={iy} r={2} fill="#ef4444" />
                        </g>
                      );
                    })()}
                  </svg>

                  {/* DEM Elevation / Raster Legend Overlay */}
                  {dem && showDemLayer && (
                    <div
                      data-testid="terrain-dem-legend"
                      className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700 rounded-xl px-3 py-2 text-[10px] text-slate-200 space-y-1"
                    >
                      {rasterMode === 'elevation' && (
                        <>
                          <div className="font-bold text-slate-100">Elevation (m) — {dem.method}</div>
                          <div className="w-40 h-2.5 rounded-full bg-gradient-to-r from-emerald-800 via-yellow-500 to-slate-100 border border-slate-700" />
                          <div className="flex justify-between font-mono text-[10px] text-slate-300">
                            <span>{dem.minElevationM.toFixed(2)} m</span>
                            <span>{dem.maxElevationM.toFixed(2)} m</span>
                          </div>
                        </>
                      )}
                      {rasterMode === 'slope' && slopeAspect && (
                        <>
                          <div className="font-bold text-slate-100">Slope (%)</div>
                          <div className="flex items-center gap-2 font-mono">
                            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />&lt;3%</span>
                            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />8-15%</span>
                            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-600" />&gt;30%</span>
                          </div>
                        </>
                      )}
                      {rasterMode === 'aspect' && (
                        <>
                          <div className="font-bold text-slate-100">Aspect (Azimuth)</div>
                          <div className="flex items-center gap-2 font-mono">
                            <span className="text-red-400">N</span>
                            <span className="text-yellow-400">E</span>
                            <span className="text-emerald-400">S</span>
                            <span className="text-blue-400">W</span>
                          </div>
                        </>
                      )}
                      {rasterMode === 'cutfill' && cutFillResult && (
                        <>
                          <div className="font-bold text-slate-100">Cut / Fill Balance</div>
                          <div className="flex items-center gap-3 font-mono">
                            <span className="inline-flex items-center gap-1 text-red-400"><span className="w-2 h-2 rounded-full bg-red-500" />Cut</span>
                            <span className="inline-flex items-center gap-1 text-sky-400"><span className="w-2 h-2 rounded-full bg-blue-600" />Fill</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Click-to-Inspect Elevation Readout Overlay */}
                  {inspectedProbe && (
                    <div
                      data-testid="terrain-elevation-probe"
                      className="absolute top-3 right-3 bg-slate-900/95 border border-slate-700 rounded-xl p-3 text-[11px] text-slate-100 w-56 space-y-1 shadow-xl"
                    >
                      {inspectedProbe.nearestPointId && (
                        <div className="font-bold text-blue-400 font-mono">{inspectedProbe.nearestPointId}</div>
                      )}
                      <div className="font-bold text-emerald-400 text-xs">
                        Elevation:{' '}
                        {inspectedProbe.elevation !== null
                          ? `${inspectedProbe.elevation.toFixed(2)} m`
                          : 'Outside DEM'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
                        <div>E: {inspectedProbe.easting.toFixed(2)} m</div>
                        <div>N: {inspectedProbe.northing.toFixed(2)} m</div>
                        {inspectedProbe.slopePct !== null && (
                          <div>
                            Slope: {inspectedProbe.slopePct.toFixed(1)}% ({inspectedProbe.slopeDeg?.toFixed(1)}°)
                          </div>
                        )}
                        {inspectedProbe.aspectDeg !== null && (
                          <div>
                            Aspect: {inspectedProbe.aspectDeg >= 0 ? `${inspectedProbe.aspectDeg.toFixed(0)}°` : 'Flat'}
                          </div>
                        )}
                        {inspectedProbe.cutFillDelta !== null && (
                          <div className={inspectedProbe.cutFillDelta >= 0 ? 'text-amber-400' : 'text-sky-400'}>
                            {inspectedProbe.cutFillDelta >= 0
                              ? `Cut: +${inspectedProbe.cutFillDelta.toFixed(2)} m`
                              : `Fill: ${inspectedProbe.cutFillDelta.toFixed(2)} m`}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2 p-6 text-center">
                  <Mountain className="w-10 h-10 text-slate-600" />
                  <div className="text-xs font-semibold text-slate-300">
                    {msg(
                      language,
                      'قم باستيراد ملف .POS أو تشغيل معالجة RTKLIB أولاً لعرض نقاط الرفع وتوليد DEM.',
                      'Importez un fichier .POS ou exécutez RTKLIB pour afficher les points et générer le MNT.',
                      'Import a .POS file or run RTKLIB first to display survey points and generate DEM.'
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sub-navigation Tabs for Terrain Deliverables */}
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit shadow-2xs">
            {(
              [
                { id: 'surface', label: 'DEM & Surface' },
                { id: 'slope_aspect', label: 'Slope & Aspect' },
                { id: 'profile', label: 'Profiles' },
                { id: 'cutfill', label: 'Cut / Fill' },
                { id: 'points', label: `Survey Points (${surveyPoints.length})` },
              ] as Array<{ id: AnalysisSubTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  subTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* SUB-TAB 1: DEM Summary & GeoTIFF Export */}
          {subTab === 'surface' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
              {dem ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        {msg(language, 'مخرجات النموذج الرقمي للارتفاعات (DEM)', 'Résultats MNT (DEM)', 'DEM Summary & Statistics')}
                      </h4>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {dem.method} | {dem.cols}×{dem.rows} cells ({dem.validCellCount.toLocaleString()} valid) |{' '}
                        {(dem.coveredAreaM2 / 10000).toFixed(3)} ha
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportDemGeoTiff}
                      data-testid="export-dem-geotiff-btn"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      <span>Export GeoTIFF (.tif)</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Min Elevation</div>
                      <div className="text-base font-black text-slate-900 font-mono">{dem.minElevationM.toFixed(2)} m</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Max Elevation</div>
                      <div className="text-base font-black text-slate-900 font-mono">{dem.maxElevationM.toFixed(2)} m</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Mean Elevation</div>
                      <div className="text-base font-black text-slate-900 font-mono">{dem.meanElevationM.toFixed(2)} m</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Relief (ΔZ)</div>
                      <div className="text-base font-black text-blue-700 font-mono">{dem.reliefM.toFixed(2)} m</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Cell Size</div>
                      <div className="text-sm font-bold text-slate-900 font-mono">{dem.cellSizeM} m</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">CRS</div>
                      <div className="text-xs font-bold text-slate-900 font-mono truncate">{gnssCrsLabel(dem.crs)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">Source Points</div>
                      <div className="text-sm font-bold text-slate-900 font-mono">{dem.sourcePointCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[10px] font-semibold text-emerald-700">Quality Verdict</div>
                      <div className="text-sm font-black text-emerald-900 font-mono">{dem.quality.verdict}</div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  {msg(
                    language,
                    'اضغط على "Generate DEM" بعد التأكد من نتائج فحص الجودة لإنشاء نموذج التضاريس الرقمي.',
                    'Cliquez sur « Generate DEM » après validation QC pour générer le MNT.',
                    'Click "Generate DEM" after QC validation to build the Digital Elevation Model.'
                  )}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 2: Slope & Aspect */}
          {subTab === 'slope_aspect' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
              {slopeAspect && dem ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-blue-600" />
                      <span>{msg(language, 'تحليل الانحدار والتوجيه (Slope & Aspect)', 'Analyse Pente & Exposition', 'Slope & Aspect Analysis')}</span>
                    </h4>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRasterMode('slope')}
                        className="px-2.5 py-1 text-[11px] font-bold bg-blue-50 text-blue-700 rounded-lg border border-blue-200"
                      >
                        {msg(language, 'عرض خريطة الانحدار', 'Afficher Pente', 'View Slope Map')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRasterMode('aspect')}
                        className="px-2.5 py-1 text-[11px] font-bold bg-indigo-50 text-indigo-700 rounded-lg border border-indigo-200"
                      >
                        {msg(language, 'عرض خريطة التوجيه', 'Afficher Exposition', 'View Aspect Map')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-semibold">Mean Slope</div>
                      <div className="text-base font-black font-mono text-slate-900">
                        {slopeAspect.meanSlopePct.toFixed(1)}% ({slopeAspect.meanSlopeDeg.toFixed(1)}°)
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-semibold">Max Slope</div>
                      <div className="text-base font-black font-mono text-rose-700">
                        {slopeAspect.maxSlopePct.toFixed(1)}% ({slopeAspect.maxSlopeDeg.toFixed(1)}°)
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-semibold">Flat / Gentle (&lt;8%)</div>
                      <div className="text-base font-black font-mono text-emerald-700">
                        {(slopeAspect.slopeClassesPct.flat_0_3 + slopeAspect.slopeClassesPct.gentle_3_8).toFixed(1)}%
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-semibold">Steep (&gt;15%)</div>
                      <div className="text-base font-black font-mono text-amber-700">
                        {(slopeAspect.slopeClassesPct.steep_15_30 + slopeAspect.slopeClassesPct.verySteep_gt30).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  {msg(language, 'يرجى توليد DEM أولاً لحساب الانحدار والتوجيه.', 'Générez le MNT d’abord pour calculer pentes et expositions.', 'Generate DEM first to compute Slope and Aspect.')}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 3: Terrain Profiles */}
          {subTab === 'profile' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {msg(language, 'المقاطع الطولية للتضاريس (Longitudinal Profiles)', 'Profils en long', 'Terrain Elevation Profile')}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {msg(language, 'استخدم زر "رسم مقطع" على الخريطة وحدد نقطتين أو أكثر ثم اضغط حساب المقطع.', 'Utilisez « Tracer Profil » sur la carte.', 'Use "Draw Profile" on the map to slice a cross-section.')}
                  </p>
                </div>
                {dem && (
                  <button
                    type="button"
                    onClick={() => {
                      const midY = (dem.minY + dem.maxY) / 2;
                      const autoLine: [number, number][] = [
                        [dem.minX + dem.cellSizeM, midY],
                        [dem.maxX - dem.cellSizeM, midY],
                      ];
                      setProfileLine(autoLine);
                      setProfileResult(
                        computeTerrainProfile(dem, autoLine, {
                          designDatumZ: cutFillResult ? cutFillResult.datumElevationM : dem.meanElevationM,
                        })
                      );
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 rounded-xl"
                  >
                    {msg(language, 'مقطع وسطاني W→E', 'Profil central O→E', 'Center W→E Profile')}
                  </button>
                )}
              </div>

              {dem && <CrossSectionPanel dem={dem} alignment={profileLine} language={language} />}

              {profileResult && profileResult.stations.some((s) => s.groundElevationM !== null) ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">2D / 3D Length</span>
                      <strong className="font-mono">{profileResult.totalLength2DM}m / {profileResult.surfaceLength3DM}m</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Gain / Loss</span>
                      <strong className="font-mono">+{profileResult.elevationGainM}m / -{profileResult.elevationLossM}m</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Min / Max Z</span>
                      <strong className="font-mono">
                        {profileResult.minElevationM?.toFixed(2)} / {profileResult.maxElevationM?.toFixed(2)} m
                      </strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] text-slate-500 block">Max Grade</span>
                      <strong className="font-mono">{profileResult.maxSlopePct}%</strong>
                    </div>
                  </div>

                  {/* Profile SVG Cross-Section */}
                  {(() => {
                    const validSt = profileResult.stations.filter((s) => s.groundElevationM !== null);
                    const minZ = Math.min(
                      ...validSt.map((s) => s.groundElevationM!),
                      ...(validSt[0]?.designElevationM !== null ? [validSt[0].designElevationM!] : [])
                    );
                    const maxZ = Math.max(
                      ...validSt.map((s) => s.groundElevationM!),
                      ...(validSt[0]?.designElevationM !== null ? [validSt[0].designElevationM!] : [])
                    );
                    const spanZ = Math.max(0.5, maxZ - minZ);
                    const maxD = Math.max(1, profileResult.totalLength2DM);
                    const PW = 680;
                    const PH = 180;
                    const px = (d: number) => 36 + (d / maxD) * (PW - 56);
                    const py = (z: number) => PH - 24 - ((z - minZ) / spanZ) * (PH - 44);
                    const pts = validSt.map((s) => `${px(s.distanceM).toFixed(1)},${py(s.groundElevationM!).toFixed(1)}`).join(' ');
                    const designZ = validSt[0]?.designElevationM;

                    return (
                      <div className="bg-slate-950 rounded-xl p-2 border border-slate-800">
                        <svg viewBox={`0 0 ${PW} ${PH}`} className="w-full h-44">
                          <line x1={36} y1={PH - 24} x2={PW - 20} y2={PH - 24} stroke="#334155" strokeWidth="1" />
                          <line x1={36} y1={20} x2={36} y2={PH - 24} stroke="#334155" strokeWidth="1" />
                          {designZ !== null && designZ !== undefined && (
                            <line
                              x1={36}
                              y1={py(designZ)}
                              x2={PW - 20}
                              y2={py(designZ)}
                              stroke="#38bdf8"
                              strokeDasharray="5 4"
                              strokeWidth="1.5"
                            />
                          )}
                          <polyline fill="none" stroke="#10b981" strokeWidth="2.2" points={pts} />
                          <text x={4} y={26} fill="#94a3b8" fontSize="9" fontFamily="monospace">{maxZ.toFixed(1)}m</text>
                          <text x={4} y={PH - 24} fill="#94a3b8" fontSize="9" fontFamily="monospace">{minZ.toFixed(1)}m</text>
                          <text x={PW - 54} y={PH - 8} fill="#94a3b8" fontSize="9" fontFamily="monospace">{maxD.toFixed(1)}m</text>
                        </svg>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  {msg(language, 'لم يتم رسم أي مقطع طولي بعد.', 'Aucun profil calculé.', 'No profile sliced yet.')}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 4: Cut / Fill Earthwork Volumes */}
          {subTab === 'cutfill' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
              {dem ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      {msg(language, 'حساب الحفر والردم على DEM الفعلي (Cut / Fill)', 'Calcul des Cubatures sur MNT réel', 'DEM-Based Cut & Fill Volumes')}
                    </h4>
                    <div className="flex items-center gap-2">
                      <select
                        value={cutFillMode}
                        onChange={(e) => setCutFillMode(e.target.value as 'flat_datum' | 'sloped_plane')}
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="flat_datum">{msg(language, 'منسوب أفقي (Flat Datum Z)', 'Cote horizontale', 'Flat Datum Z')}</option>
                        <option value="sloped_plane">{msg(language, 'منسوب مائل (Sloped Plane)', 'Plan incliné', 'Sloped Plane')}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          handleComputeCutFill();
                          setRasterMode('cutfill');
                        }}
                        className="px-3 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
                      >
                        {msg(language, 'تحديث الحفر والردم', 'Calculer Cubatures', 'Compute Cut/Fill')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Design Datum Z (m)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        value={datumElevationM}
                        onChange={(e) => setDatumElevationM(parseFloat(e.target.value) || dem.meanElevationM)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                      />
                    </div>
                    {cutFillMode === 'sloped_plane' && (
                      <>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Slope X (%)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={slopeXPercent}
                            onChange={(e) => setSlopeXPercent(parseFloat(e.target.value) || 0)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Slope Y (%)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={slopeYPercent}
                            onChange={(e) => setSlopeYPercent(parseFloat(e.target.value) || 0)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {cutFillResult && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TrendingDown className="w-4 h-4 text-amber-700" />
                          <div>
                            <div className="text-xs font-bold text-amber-900">Cut (Déblais)</div>
                            <div className="text-[10px] text-amber-700">{cutFillResult.cutAreaM2.toLocaleString()} m² (max {cutFillResult.maxCutDepthM}m)</div>
                          </div>
                        </div>
                        <div className="text-sm font-black font-mono text-amber-900">{cutFillResult.cutVolumeM3.toLocaleString()} m³</div>
                      </div>

                      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TrendingUp className="w-4 h-4 text-blue-700" />
                          <div>
                            <div className="text-xs font-bold text-blue-900">Fill (Remblais)</div>
                            <div className="text-[10px] text-blue-700">{cutFillResult.fillAreaM2.toLocaleString()} m² (max {cutFillResult.maxFillDepthM}m)</div>
                          </div>
                        </div>
                        <div className="text-sm font-black font-mono text-blue-900">{cutFillResult.fillVolumeM3.toLocaleString()} m³</div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                        <div className="text-xs font-bold text-slate-800">Net Balance</div>
                        <div className={`text-sm font-black font-mono ${cutFillResult.netVolumeM3 >= 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                          {cutFillResult.netVolumeM3 >= 0 ? '+' : ''}
                          {cutFillResult.netVolumeM3.toLocaleString()} m³
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  {msg(language, 'يرجى توليد DEM أولاً لحساب أحجام الحفر والردم.', 'Générez le MNT d’abord.', 'Generate DEM first to compute Cut & Fill.')}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 5: Survey Points Table */}
          {subTab === 'points' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  Survey Points ({surveyPoints.length}) — {gnssCrsLabel(terrainCrs)}
                </span>
                {surveyPoints.length > pointsLimit && (
                  <button
                    type="button"
                    onClick={() => setPointsLimit((n) => n + 200)}
                    className="text-[11px] font-bold text-blue-600 hover:underline"
                  >
                    +200
                  </button>
                )}
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="px-2.5 py-2">Point ID</th>
                      <th className="px-2.5 py-2">Easting (m)</th>
                      <th className="px-2.5 py-2">Northing (m)</th>
                      <th className="px-2.5 py-2">Height (POS)</th>
                      <th className="px-2.5 py-2">Elevation Z</th>
                      <th className="px-2.5 py-2">Height Source</th>
                      <th className="px-2.5 py-2">Lat / Lon</th>
                      <th className="px-2.5 py-2">Status (Q)</th>
                      <th className="px-2.5 py-2">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {surveyPoints.slice(0, pointsLimit).map((p) => (
                      <tr key={p.id} className={!p.isValid ? 'bg-rose-50/50 text-rose-700' : ''}>
                        <td className="px-2.5 py-1.5 font-bold">{p.pointId}</td>
                        <td className="px-2.5 py-1.5">{Number.isFinite(p.easting) ? p.easting.toFixed(3) : '-'}</td>
                        <td className="px-2.5 py-1.5">{Number.isFinite(p.northing) ? p.northing.toFixed(3) : '-'}</td>
                        <td className="px-2.5 py-1.5">{Number.isFinite(p.height) ? p.height.toFixed(3) : '-'}</td>
                        <td className="px-2.5 py-1.5 font-bold text-emerald-700">
                          {Number.isFinite(p.elevation) ? p.elevation.toFixed(3) : 'Missing Z'}
                        </td>
                        <td className="px-2.5 py-1.5 text-[10px]">{p.heightSource}</td>
                        <td className="px-2.5 py-1.5">
                          {p.latitude.toFixed(6)}, {p.longitude.toFixed(6)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {p.status} (Q={p.quality})
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">{p.timestamp}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Saved Terrain Analyses Strip */}
          {savedAnalyses.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-2xs">
              <h4 className="text-xs font-bold text-slate-900">
                {msg(language, `تحليلات التضاريس المحفوظة (${savedAnalyses.length})`, `Analyses terrain enregistrées (${savedAnalyses.length})`, `Saved Terrain Analyses (${savedAnalyses.length})`)}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {savedAnalyses.slice(0, 6).map((a) => (
                  <div key={a.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] flex justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{a.title}</div>
                      <div className="font-mono text-slate-500">
                        {a.pointCount} pts | Relief: {a.reliefM.toFixed(2)}m | Contours: {a.contoursCount}
                      </div>
                    </div>
                    <div className="font-mono text-right text-emerald-700 shrink-0">
                      {a.minElevationM.toFixed(1)}–{a.maxElevationM.toFixed(1)}m
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
