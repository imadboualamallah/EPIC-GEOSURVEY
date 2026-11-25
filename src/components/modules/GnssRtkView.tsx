/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef } from 'react';
import {
  GeoPoint,
  GnssCrsId,
  GnssProcessingMode,
  GnssQualitySummary,
  GnssSession,
  GnssSolutionEpoch,
  OfficeSettings,
  Parcel,
  Project,
  RinexFileMetadata,
  SavedTerrainAnalysis,
  SurveyMission,
  TerrainModelItem,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { calculatePolygonAreaAndPerimeter } from '../../utils/topoMath.ts';
import {
  parseRinexHeaderMetadata,
} from '../../core/topography/gnss/rinex.ts';
import {
  convertGnssEpochsToParcelPoints,
  exportGnssEpochsToCSV,
  exportGnssEpochsToDXF,
  exportGnssEpochsToGeoJSON,
  parseRtklibPosFile,
  reprojectGnssEpochs,
} from '../../core/topography/gnss/solutionParser.ts';
import { evaluateGnssSolutionQuality } from '../../core/topography/gnss/quality.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { TerrainAnalysisView } from './TerrainAnalysisView.tsx';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Mountain,
  Play,
  Radio,
  SatelliteDish,
  Save,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface GnssRtkViewProps {
  projects: Project[];
  missions: SurveyMission[];
  sessions: GnssSession[];
  parcels?: Parcel[];
  savedTerrainAnalyses?: SavedTerrainAnalysis[];
  settings: OfficeSettings;
  language: Language;
  onSaveSession: (session: GnssSession) => Promise<void> | void;
  onDeleteSession: (id: string) => Promise<void> | void;
  onSaveParcel: (parcel: Parcel) => Promise<void> | void;
  onSaveTerrainAnalysis?: (analysis: SavedTerrainAnalysis) => Promise<void> | void;
  onSaveTerrainModel?: (model: TerrainModelItem) => Promise<void> | void;
  onOpenSettings: () => void;
}

interface UploadedFileSlot {
  fileName: string;
  content: string;
  sizeBytes: number;
  meta: RinexFileMetadata;
}

const CRS_OPTIONS: Array<{ id: GnssCrsId; labelAr: string; labelFr: string }> = [
  { id: 'EPSG:3055_NORD', labelAr: 'Voirol 1875 / شمال الجزائر (EPSG:3055)', labelFr: 'Voirol 1875 / Nord Algérie (EPSG:3055)' },
  { id: 'EPSG:3056_SUD', labelAr: 'Voirol 1875 / جنوب الجزائر (EPSG:3056)', labelFr: 'Voirol 1875 / Sud Algérie (EPSG:3056)' },
  { id: 'UTM_31N', labelAr: 'WGS 84 / UTM Zone 31N (الجزائر الوسطى)', labelFr: 'WGS 84 / UTM Zone 31N' },
  { id: 'UTM_30N', labelAr: 'WGS 84 / UTM Zone 30N (الغرب)', labelFr: 'WGS 84 / UTM Zone 30N' },
  { id: 'UTM_32N', labelAr: 'WGS 84 / UTM Zone 32N (الشرق)', labelFr: 'WGS 84 / UTM Zone 32N' },
  { id: 'WGS84', labelAr: 'WGS 84 الجغرافي (Lat / Lon)', labelFr: 'WGS 84 Géographique (Lat / Lon)' },
];

const MODE_OPTIONS: Array<{ id: GnssProcessingMode; labelAr: string; labelFr: string; needsBase: boolean }> = [
  { id: 'kinematic', labelAr: 'RTK / PPK حركي (Kinematic)', labelFr: 'PPK Cinématique (Kinematic)', needsBase: true },
  { id: 'static', labelAr: 'ثابت عالي الدقة (Static)', labelFr: 'Statique (Static)', needsBase: true },
  { id: 'dgps', labelAr: 'تفاضلي (DGPS / DGNSS)', labelFr: 'Différentiel (DGPS)', needsBase: true },
  { id: 'movingbase', labelAr: 'قاعدة متحركة (Moving Base)', labelFr: 'Base Mobile (Moving Base)', needsBase: true },
  { id: 'single', labelAr: 'نقطة مفردة (Single / SPP)', labelFr: 'Point Isolé (Single)', needsBase: false },
  { id: 'ppp_kinematic', labelAr: 'PPP حركي (PPP Kinematic)', labelFr: 'PPP Cinématique', needsBase: false },
  { id: 'ppp_static', labelAr: 'PPP ثابت (PPP Static)', labelFr: 'PPP Statique', needsBase: false },
];

type StatusFilter = 'all' | 'Fix' | 'Float' | 'Single';

export const GnssRtkView: React.FC<GnssRtkViewProps> = ({
  projects,
  missions,
  sessions,
  parcels = [],
  savedTerrainAnalyses = [],
  settings,
  language,
  onSaveSession,
  onDeleteSession,
  onSaveParcel,
  onSaveTerrainAnalysis,
  onSaveTerrainModel,
  onOpenSettings,
}) => {
  const [workspaceTab, setWorkspaceTab] = useState<'gnss' | 'terrain'>('gnss');
  const [projectId, setProjectId] = useState<string>(projects[0]?.id || '');
  const [missionId, setMissionId] = useState<string>('');
  const [sessionTitle, setSessionTitle] = useState<string>(
    `GNSS-${new Date().toISOString().slice(0, 10)}`
  );

  // Processing Configuration
  const [mode, setMode] = useState<GnssProcessingMode>('kinematic');
  const [crs, setCrs] = useState<GnssCrsId>('EPSG:3055_NORD');
  const [elevationMaskDeg, setElevationMaskDeg] = useState<number>(15);
  const [frequencies, setFrequencies] = useState<'l1' | 'l1+l2' | 'l1+l2+l5'>('l1+l2');

  // Input files
  const [roverSlot, setRoverSlot] = useState<UploadedFileSlot | null>(null);
  const [baseSlot, setBaseSlot] = useState<UploadedFileSlot | null>(null);
  const [navSlot, setNavSlot] = useState<UploadedFileSlot | null>(null);
  const [posFileName, setPosFileName] = useState<string>('');
  const [rawPosText, setRawPosText] = useState<string>('');

  // Antenna overrides
  const [roverAntennaType, setRoverAntennaType] = useState<string>('');
  const [roverAntennaH, setRoverAntennaH] = useState<string>('2.000');
  const [baseAntennaType, setBaseAntennaType] = useState<string>('');
  const [baseAntennaH, setBaseAntennaH] = useState<string>('1.650');

  // Execution / Output State
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [rtkError, setRtkError] = useState<{ message: string; isMissingBinary: boolean } | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [epochs, setEpochs] = useState<GnssSolutionEpoch[]>([]);
  const [quality, setQuality] = useState<GnssQualitySummary | null>(null);

  // Table & Map State
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showTrack, setShowTrack] = useState<boolean>(true);
  const [selectedEpochIdx, setSelectedEpochIdx] = useState<number | null>(null);
  const [tableLimit, setTableLimit] = useState<number>(150);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isPanningRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Save to project options
  const [createParcelFromFix, setCreateParcelFromFix] = useState<boolean>(false);
  const [fixedOnlyParcel, setFixedOnlyParcel] = useState<boolean>(true);
  const [saveNotice, setSaveNotice] = useState<string>('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const activeModeSpec = MODE_OPTIONS.find((m) => m.id === mode) || MODE_OPTIONS[0];
  const projectMissions = useMemo(
    () => missions.filter((m) => !projectId || m.projectId === projectId),
    [missions, projectId]
  );

  // Displayed epochs reprojected cleanly when user switches CRS
  const projectedEpochs = useMemo(() => {
    if (epochs.length === 0) return [];
    return reprojectGnssEpochs(epochs, crs);
  }, [epochs, crs]);

  const filteredEpochs = useMemo(() => {
    if (statusFilter === 'all') return projectedEpochs;
    return projectedEpochs.filter((e) => e.statusLabel === statusFilter);
  }, [projectedEpochs, statusFilter]);

  const selectedEpoch = useMemo(() => {
    if (selectedEpochIdx === null) return null;
    return projectedEpochs[selectedEpochIdx] || null;
  }, [projectedEpochs, selectedEpochIdx]);

  // Workflow step indicator index (0..9)
  const activeStepIndex = useMemo(() => {
    if (sessions.some((s) => s.rawPosText && s.rawPosText === rawPosText && epochs.length > 0)) return 9;
    if (epochs.length > 0 && quality) return 8;
    if (isProcessing) return 4;
    if (roverSlot && navSlot && (!activeModeSpec.needsBase || baseSlot)) return 3;
    if (baseSlot) return 2;
    if (roverSlot) return 1;
    return 0;
  }, [roverSlot, baseSlot, navSlot, activeModeSpec.needsBase, isProcessing, epochs.length, quality, sessions, rawPosText]);

  const inspectAndRouteFile = async (file: File, forcedRole?: 'rover' | 'base' | 'nav' | 'pos') => {
    const content = await file.text();
    let meta: RinexFileMetadata;
    try {
      const res = await fetch('/api/gnss/inspect-rinex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          content: content.slice(0, 128_000), // header inspection needs first part only
          fileSizeBytes: file.size,
          hintRole: forcedRole === 'rover' || forcedRole === 'base' ? forcedRole : undefined,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        meta = data.metadata;
      } else {
        meta = parseRinexHeaderMetadata(file.name, content, file.size, forcedRole === 'rover' || forcedRole === 'base' ? forcedRole : undefined);
      }
    } catch {
      meta = parseRinexHeaderMetadata(file.name, content, file.size, forcedRole === 'rover' || forcedRole === 'base' ? forcedRole : undefined);
    }

    const effectiveRole =
      forcedRole === 'pos'
        ? 'pos_solution'
        : forcedRole === 'nav'
        ? 'nav'
        : forcedRole === 'rover'
        ? 'rover_obs'
        : forcedRole === 'base'
        ? 'base_obs'
        : meta.detectedRole;

    if (effectiveRole === 'pos_solution') {
      await handleParsePosText(file.name, content);
      return;
    }

    const slot: UploadedFileSlot = {
      fileName: file.name,
      content,
      sizeBytes: file.size,
      meta: { ...meta, detectedRole: effectiveRole },
    };

    if (effectiveRole === 'base_obs') {
      setBaseSlot(slot);
      if (meta.antennaType) setBaseAntennaType(meta.antennaType);
      if (meta.antennaDeltaH !== null) setBaseAntennaH(String(meta.antennaDeltaH));
    } else if (effectiveRole === 'nav') {
      setNavSlot(slot);
    } else {
      setRoverSlot(slot);
      if (meta.antennaType) setRoverAntennaType(meta.antennaType);
      if (meta.antennaDeltaH !== null) setRoverAntennaH(String(meta.antennaDeltaH));
      if (meta.markerName) {
        setSessionTitle(`GNSS-${meta.markerName}-${new Date().toISOString().slice(0, 10)}`);
      }
    }
    setRtkError(null);
  };

  const handleFileListUpload = async (files: FileList | null, forcedRole?: 'rover' | 'base' | 'nav' | 'pos') => {
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      await inspectAndRouteFile(files[i], forcedRole);
    }
  };

  const handleParsePosText = async (fileName: string, posText: string) => {
    setRtkError(null);
    setPosFileName(fileName);
    setRawPosText(posText);
    try {
      const res = await fetch('/api/gnss/parse-pos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, posText, crs }),
      });
      if (res.ok) {
        const data = await res.json();
        setEpochs(data.epochs || []);
        setQuality(data.quality || null);
        setWarnings(data.warnings || []);
        setLogs((prev) => [
          ...prev,
          `[POS] تم استيراد ملف الحل ${fileName}: ${data.epochs?.length || 0} نقطة (${data.quality?.verdict || 'N/A'})`,
        ]);
        setSelectedEpochIdx(null);
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
        return;
      }
    } catch {
      // client-side deterministic fallback for .pos parsing only (not processing!)
    }

    const parsed = parseRtklibPosFile(posText, crs);
    const qc = evaluateGnssSolutionQuality(parsed.epochs);
    setEpochs(parsed.epochs);
    setQuality(qc);
    setWarnings([...parsed.warnings, ...qc.warnings]);
    setLogs((prev) => [
      ...prev,
      `[POS] تحليل ملف الحل ${fileName}: ${parsed.epochs.length} نقطة (${qc.verdict})`,
    ]);
    setSelectedEpochIdx(null);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleRunRtklib = async () => {
    setIsProcessing(true);
    setRtkError(null);
    setSaveNotice('');
    try {
      const res = await fetch('/api/gnss/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rtklibPath: settings.rtklibPath || '',
          mode,
          crs,
          elevationMaskDeg,
          frequencies,
          roverFile: roverSlot ? { fileName: roverSlot.fileName, content: roverSlot.content } : null,
          baseFile: baseSlot ? { fileName: baseSlot.fileName, content: baseSlot.content } : null,
          navFile: navSlot ? { fileName: navSlot.fileName, content: navSlot.content } : null,
          roverAntennaType,
          roverAntennaH: parseFloat(roverAntennaH) || 0,
          baseAntennaType,
          baseAntennaH: parseFloat(baseAntennaH) || 0,
        }),
      });
      const data = await res.json();
      setLogs(data.logs || []);
      setWarnings(data.warnings || []);

      if (!res.ok || !data.ok) {
        const isMissing = data.code === 'RTKLIB_NOT_FOUND' || data.code === 'RTKLIB_INVALID_PATH';
        setRtkError({
          message: data.error || 'RTKLIB غير مثبت أو مساره غير محدد.',
          isMissingBinary: isMissing,
        });
        return;
      }

      setEpochs(data.epochs || []);
      setQuality(data.quality || null);
      setRawPosText(data.posText || '');
      setPosFileName(`${sessionTitle}.pos`);
      setSelectedEpochIdx(null);
      setZoomScale(1);
      setPanOffset({ x: 0, y: 0 });
    } catch (err: any) {
      setRtkError({
        message: err instanceof Error ? err.message : 'تعذر الاتصال بمحرك الخادم.',
        isMissingBinary: false,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveToProject = async () => {
    if (projectedEpochs.length === 0 || !quality) return;

    let linkedParcelId: string | undefined;
    if (createParcelFromFix) {
      const pts: GeoPoint[] = convertGnssEpochsToParcelPoints(projectedEpochs, fixedOnlyParcel, 250);
      if (pts.length >= 3) {
        const { areaM2, perimeterM } = calculatePolygonAreaAndPerimeter(pts);
        const crsLabel = CRS_OPTIONS.find((c) => c.id === crs)?.labelFr || crs;
        const proj = projects.find((p) => p.id === projectId);
        const newParcel: Parcel = {
          id: `parcel_gnss_${Date.now()}`,
          reference: `GNSS-${sessionTitle}`,
          ownerName: proj?.title || 'مسح GNSS / RTKLIB',
          projectId: projectId || undefined,
          clientId: proj?.clientId,
          areaM2,
          perimeterM,
          location: proj?.location || 'مسح ميداني GNSS',
          crs: crsLabel,
          points: pts,
          status: 'actif',
          notes: `نقاط مستخلصة من معالجة RTKLIB (${mode}) — نسبة Fix: ${quality.fixRatioPct}%`,
          createdAt: new Date().toISOString().slice(0, 10),
        };
        await onSaveParcel(newParcel);
        linkedParcelId = newParcel.id;
      }
    }

    const session: GnssSession = {
      id: `gnss_sess_${Date.now()}`,
      projectId: projectId || projects[0]?.id || '',
      missionId: missionId || undefined,
      title: sessionTitle || `GNSS-${new Date().toISOString().slice(0, 10)}`,
      createdAt: new Date().toISOString(),
      mode,
      crs,
      elevationMaskDeg,
      frequencies,
      roverMeta: roverSlot?.meta || null,
      baseMeta: baseSlot?.meta || null,
      navMeta: navSlot?.meta || null,
      posFileName: posFileName || undefined,
      roverAntennaType: roverAntennaType || undefined,
      roverAntennaH: parseFloat(roverAntennaH) || undefined,
      baseAntennaType: baseAntennaType || undefined,
      baseAntennaH: parseFloat(baseAntennaH) || undefined,
      epochs: projectedEpochs,
      quality,
      logs,
      warnings,
      linkedParcelId,
      rawPosText: rawPosText ? rawPosText.slice(0, 1_500_000) : undefined,
    };

    await onSaveSession(session);
    setSaveNotice(
      linkedParcelId
        ? msg(language, 'تم حفظ جلسة GNSS وإنشاء القطعة المساحية داخل المشروع.', 'Session GNSS et parcelle enregistrées.', 'GNSS session and parcel saved.')
        : msg(language, 'تم حفظ جلسة GNSS ومؤشرات الجودة داخل المشروع.', 'Session GNSS enregistrée dans le projet.', 'GNSS session saved to project.')
    );
  };

  const handleLoadSavedSession = (sess: GnssSession) => {
    setSessionTitle(sess.title);
    setProjectId(sess.projectId);
    setMissionId(sess.missionId || '');
    setMode(sess.mode);
    setCrs(sess.crs);
    setElevationMaskDeg(sess.elevationMaskDeg);
    setFrequencies(sess.frequencies);
    setPosFileName(sess.posFileName || '');
    setRawPosText(sess.rawPosText || '');
    setRoverAntennaType(sess.roverAntennaType || '');
    setRoverAntennaH(sess.roverAntennaH !== undefined ? String(sess.roverAntennaH) : '2.000');
    setBaseAntennaType(sess.baseAntennaType || '');
    setBaseAntennaH(sess.baseAntennaH !== undefined ? String(sess.baseAntennaH) : '1.650');
    setEpochs(sess.epochs || []);
    setQuality(sess.quality || null);
    setLogs(sess.logs || []);
    setWarnings(sess.warnings || []);
    setRtkError(null);
    setSelectedEpochIdx(null);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // SVG Map Viewport projection based on projected easting/northing
  const mapGeometry = useMemo(() => {
    const valid = filteredEpochs.filter((e) => e.isValid);
    if (valid.length === 0) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ep of valid) {
      if (ep.easting < minX) minX = ep.easting;
      if (ep.easting > maxX) maxX = ep.easting;
      if (ep.northing < minY) minY = ep.northing;
      if (ep.northing > maxY) maxY = ep.northing;
    }
    const spanX = Math.max(0.5, maxX - minX);
    const spanY = Math.max(0.5, maxY - minY);
    const pad = 42;
    const W = 760;
    const H = 400;
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const toSvg = (x: number, y: number) => ({
      sx: W / 2 + (x - cx) * scale * zoomScale + panOffset.x,
      sy: H / 2 - (y - cy) * scale * zoomScale + panOffset.y,
    });

    const plotted = valid.map((ep) => {
      const idx = projectedEpochs.indexOf(ep);
      const { sx, sy } = toSvg(ep.easting, ep.northing);
      return { ep, idx, sx, sy };
    });

    return { W, H, plotted, spanX, spanY };
  }, [filteredEpochs, projectedEpochs, zoomScale, panOffset]);

  const statusColor = (status: GnssSolutionEpoch['statusLabel']) => {
    switch (status) {
      case 'Fix':
        return '#10b981';
      case 'Float':
        return '#f59e0b';
      case 'Single':
        return '#ef4444';
      default:
        return '#3b82f6';
    }
  };

  const workflowSteps = [
    msg(language, '1. RINEX', '1. RINEX', '1. RINEX'),
    msg(language, '2. Rover', '2. Rover', '2. Rover'),
    msg(language, '3. Base', '3. Base', '3. Base'),
    msg(language, '4. الإعدادات', '4. Config', '4. Config'),
    msg(language, '5. RTKLIB', '5. RTKLIB', '5. RTKLIB'),
    msg(language, '6. الحل', '6. Solution', '6. Solution'),
    msg(language, '7. الجودة', '7. Qualité', '7. QC'),
    msg(language, '8. النقاط', '8. Points', '8. Points'),
    msg(language, '9. الخريطة', '9. Carte', '9. Map'),
    msg(language, '10. المشروع', '10. Projet', '10. Project'),
  ];

  return (
    <div className="space-y-5" data-testid="gnss-rtk-view">
      {/* Header & Workflow Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <SatelliteDish className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {msg(language, 'معالجة GNSS / RTK / PPK عبر RTKLIB', 'Traitement GNSS / RTK / PPK (RTKLIB)', 'GNSS / RTK / PPK Processing (RTKLIB)')}
              </h2>
              <p className="text-xs text-slate-500">
                {msg(
                  language,
                  'معالجة مساحية حقيقية لملفات RINEX ومخرجات rnx2rtkp / rtkpost مع التحقق الجيوديسي والإسقاط الجزائري.',
                  'Traitement géodésique réel RINEX via rnx2rtkp / rtkpost avec contrôle qualité et projection algérienne.',
                  'Real RINEX & RTKLIB processing pipeline with quality validation and Algerian CRS projection.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setWorkspaceTab('gnss')}
                data-testid="gnss-workspace-tab"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  workspaceTab === 'gnss' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SatelliteDish className="w-3.5 h-3.5" />
                <span>GNSS / RTKLIB</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('terrain')}
                data-testid="terrain-workspace-tab"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  workspaceTab === 'terrain' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mountain className="w-3.5 h-3.5" />
                <span>{msg(language, 'تحليل التضاريس (DEM & Contours)', 'Analyse Terrain (MNT & Courbes)', 'Terrain Analysis')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="gnss-open-settings-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap transition-colors"
            >
              <Settings className="w-3.5 h-3.5 text-slate-600" />
              <span>{msg(language, 'إعداد مسار RTKLIB', 'Configurer RTKLIB', 'RTKLIB Settings')}</span>
            </button>
          </div>
        </div>

        {/* Sequential Pipeline Bar */}
        <div className="grid grid-cols-5 md:grid-cols-10 gap-1.5 pt-2 border-t border-slate-100">
          {workflowSteps.map((label, idx) => {
            const done = idx < activeStepIndex;
            const current = idx === activeStepIndex;
            return (
              <div
                key={label}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-bold text-center truncate border ${
                  current
                    ? 'bg-blue-600 text-white border-blue-600'
                    : done
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>
      </div>

      {workspaceTab === 'terrain' ? (
        <TerrainAnalysisView
          language={language}
          projects={projects}
          parcels={parcels}
          gnssSessions={sessions}
          activeEpochs={projectedEpochs}
          activeCrs={crs}
          activeSessionTitle={sessionTitle}
          activeProjectId={projectId}
          savedAnalyses={savedTerrainAnalyses}
          onSaveTerrainAnalysis={onSaveTerrainAnalysis}
          onSaveTerrainModel={onSaveTerrainModel}
          onLoadPosEpochs={handleParsePosText}
        />
      ) : (
      /* Main Split: Left Config & Files / Right Map & Results */
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (4 cols): Project, RINEX Files, Config, Execute */}
        <div className="xl:col-span-4 space-y-4">
          {/* 1. Project & Session Context */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <FolderOpen className="w-4 h-4 text-blue-600" />
              <span>{msg(language, '1. المشروع والمهمة الميدانية', '1. Projet & Mission', '1. Project & Mission')}</span>
            </h3>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'اسم الجلسة / المحطة', 'Titre de session', 'Session Title')}
                </label>
                <input
                  type="text"
                  value={sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'المشروع', 'Projet', 'Project')}
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      setMissionId('');
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.reference} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'المهمة (اختياري)', 'Mission', 'Mission')}
                  </label>
                  <select
                    value={missionId}
                    onChange={(e) => setMissionId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="">{msg(language, '-- بدون مهمة --', '-- Aucune --', '-- None --')}</option>
                    {projectMissions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.reference} — {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* 2. RINEX / POS Upload & Auto-Detection */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-emerald-600" />
                <span>{msg(language, '2. ملفات RINEX أو مخرجات POS', '2. Fichiers RINEX / POS', '2. RINEX / POS Files')}</span>
              </h3>
              <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3 h-3" />
                <span>{msg(language, 'كشف تلقائي', 'Auto-détection', 'Auto-detect')}</span>
                <input
                  type="file"
                  multiple
                  accept=".obs,.nav,.pos,.rnx,.sp3,.o,.n,.20o,.21o,.22o,.23o,.24o,.25o,.26o,.20n,.21n,.22n,.23n,.24n,.25n,.26n,.24p,.25p,.txt"
                  onChange={(e) => handleFileListUpload(e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            {/* Slot: Rover Observation */}
            <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800">
                  {msg(language, 'ملف المتحرك (Rover OBS)', 'Rover Observation', 'Rover OBS')}
                </span>
                <label className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">
                  {roverSlot ? msg(language, 'تغيير', 'Changer', 'Replace') : msg(language, 'اختيار ملف', 'Choisir', 'Select')}
                  <input
                    type="file"
                    data-testid="gnss-rover-input"
                    accept=".obs,.rnx,.o,.20o,.21o,.22o,.23o,.24o,.25o,.26o,.txt"
                    onChange={(e) => handleFileListUpload(e.target.files, 'rover')}
                    className="hidden"
                  />
                </label>
              </div>
              {roverSlot ? (
                <div className="text-[11px] text-slate-600 space-y-0.5 font-mono" data-testid="gnss-rover-meta">
                  <div className="font-bold text-emerald-700 truncate">{roverSlot.fileName}</div>
                  <div>RINEX {roverSlot.meta.rinexVersion || '?'} | Marker: {roverSlot.meta.markerName || '-'}</div>
                  <div>Rec: {roverSlot.meta.receiverType || '-'}</div>
                  {roverSlot.meta.approxLatLonH && (
                    <div>
                      Approx: {roverSlot.meta.approxLatLonH.lat.toFixed(5)}, {roverSlot.meta.approxLatLonH.lon.toFixed(5)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  {msg(language, 'لم يتم تحديد ملف المتحرك بعد.', 'Aucun fichier Rover chargé.', 'No Rover file loaded.')}
                </div>
              )}
            </div>

            {/* Slot: Base Observation */}
            <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800">
                  {msg(language, 'المحطة المرجعية (Base OBS)', 'Station de Base (Base OBS)', 'Base OBS')}
                  {!activeModeSpec.needsBase && (
                    <span className="text-[10px] font-normal text-slate-400 ms-1">
                      ({msg(language, 'اختياري', 'optionnel', 'optional')})
                    </span>
                  )}
                </span>
                <label className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">
                  {baseSlot ? msg(language, 'تغيير', 'Changer', 'Replace') : msg(language, 'اختيار ملف', 'Choisir', 'Select')}
                  <input
                    type="file"
                    data-testid="gnss-base-input"
                    accept=".obs,.rnx,.o,.20o,.21o,.22o,.23o,.24o,.25o,.26o,.txt"
                    onChange={(e) => handleFileListUpload(e.target.files, 'base')}
                    className="hidden"
                  />
                </label>
              </div>
              {baseSlot ? (
                <div className="text-[11px] text-slate-600 space-y-0.5 font-mono" data-testid="gnss-base-meta">
                  <div className="font-bold text-emerald-700 truncate">{baseSlot.fileName}</div>
                  <div>RINEX {baseSlot.meta.rinexVersion || '?'} | Marker: {baseSlot.meta.markerName || '-'}</div>
                  {baseSlot.meta.approxLatLonH && (
                    <div>
                      Ref: {baseSlot.meta.approxLatLonH.lat.toFixed(5)}, {baseSlot.meta.approxLatLonH.lon.toFixed(5)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  {msg(language, 'مطلوب لأوضاع Static / Kinematic / DGPS.', 'Requis pour Static / Kinematic / DGPS.', 'Required for differential modes.')}
                </div>
              )}
            </div>

            {/* Slot: Navigation Ephemeris */}
            <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800">
                  {msg(language, 'ملف الملاحة (RINEX NAV)', 'Éphémérides (RINEX NAV)', 'RINEX NAV')}
                </span>
                <label className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">
                  {navSlot ? msg(language, 'تغيير', 'Changer', 'Replace') : msg(language, 'اختيار ملف', 'Choisir', 'Select')}
                  <input
                    type="file"
                    data-testid="gnss-nav-input"
                    accept=".nav,.rnx,.n,.p,.g,.20n,.21n,.22n,.23n,.24n,.25n,.26n,.24p,.25p,.txt"
                    onChange={(e) => handleFileListUpload(e.target.files, 'nav')}
                    className="hidden"
                  />
                </label>
              </div>
              {navSlot ? (
                <div className="text-[11px] text-emerald-700 font-bold font-mono truncate" data-testid="gnss-nav-meta">
                  {navSlot.fileName} (RINEX {navSlot.meta.rinexVersion || 'NAV'})
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  {msg(language, 'مطلوب لتشغيل محرك RTKLIB.', 'Requis pour exécuter RTKLIB.', 'Required for RTKLIB execution.')}
                </div>
              )}
            </div>

            {/* Direct POS Solution Upload */}
            <div className="p-2.5 rounded-xl border border-dashed border-blue-300 bg-blue-50/50 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-blue-900">
                  {msg(language, 'استيراد مخرجات RTKLIB الجاهزة (.POS)', 'Importer Solution (.POS) existante', 'Import Existing .POS Solution')}
                </div>
                <div className="text-[10px] text-blue-700 truncate">
                  {posFileName || msg(language, 'للتحليل الفوري والتحقق من الجودة والإسقاط', 'Analyse qualité, carte et export immédiat', 'Immediate QC, map & export')}
                </div>
              </div>
              <label className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer whitespace-nowrap">
                <Upload className="w-3 h-3" />
                <span>.POS</span>
                <input
                  type="file"
                  data-testid="gnss-pos-input"
                  accept=".pos,.txt"
                  onChange={(e) => handleFileListUpload(e.target.files, 'pos')}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* 3. Processing Configuration & Antenna Height */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-indigo-600" />
              <span>{msg(language, '3. إعدادات المعالجة والإسقاط', '3. Configuration & CRS', '3. Processing & CRS')}</span>
            </h3>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'وضع المعالجة (RTKLIB Mode)', 'Mode de calcul', 'Processing Mode')}
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as GnssProcessingMode)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  {MODE_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {language === 'ar' ? m.labelAr : m.labelFr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'نظام الإحداثيات المستهدف (CRS)', 'Système de coordonnées (CRS)', 'Output CRS')}
                </label>
                <select
                  value={crs}
                  onChange={(e) => setCrs(e.target.value as GnssCrsId)}
                  data-testid="gnss-crs-select"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  {CRS_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {language === 'ar' ? c.labelAr : c.labelFr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'قناع الارتفاع (°)', 'Masque élévation (°)', 'Elev. Mask (°)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={45}
                    value={elevationMaskDeg}
                    onChange={(e) => setElevationMaskDeg(Number(e.target.value) || 15)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'الترددات', 'Fréquences', 'Frequencies')}
                  </label>
                  <select
                    value={frequencies}
                    onChange={(e) => setFrequencies(e.target.value as 'l1' | 'l1+l2' | 'l1+l2+l5')}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="l1">L1</option>
                    <option value="l1+l2">L1 + L2</option>
                    <option value="l1+l2+l5">L1 + L2 + L5</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'ارتفاع هوائي Rover (m)', 'H. Antenne Rover (m)', 'Rover Ant. H (m)')}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={roverAntennaH}
                    onChange={(e) => setRoverAntennaH(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {msg(language, 'ارتفاع هوائي Base (m)', 'H. Antenne Base (m)', 'Base Ant. H (m)')}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={baseAntennaH}
                    onChange={(e) => setBaseAntennaH(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRunRtklib}
              disabled={isProcessing}
              data-testid="gnss-run-rtklib-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-xl shadow-xs transition-colors whitespace-nowrap"
            >
              {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>
                {isProcessing
                  ? msg(language, 'جاري تشغيل RTKLIB...', 'Exécution RTKLIB...', 'Running RTKLIB...')
                  : msg(language, 'تشغيل معالجة RTKLIB', 'Lancer Traitement RTKLIB', 'Run RTKLIB Processing')}
              </span>
            </button>

            {rtkError && (
              <div
                data-testid="gnss-rtklib-error"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-2"
              >
                <div className="flex items-start gap-2 text-xs font-bold">
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{rtkError.message}</span>
                </div>
                {rtkError.isMissingBinary && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-rose-800 bg-white border border-rose-300 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{msg(language, 'فتح إعدادات تحديد مسار RTKLIB', 'Configurer le chemin RTKLIB', 'Configure RTKLIB Path')}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4. Saved GNSS Sessions */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {msg(language, `الجلسات المحفوظة (${sessions.length})`, `Sessions enregistrées (${sessions.length})`, `Saved Sessions (${sessions.length})`)}
            </h3>
            {sessions.length === 0 ? (
              <div className="text-xs text-slate-400">
                {msg(language, 'لا توجد جلسات GNSS محفوظة بعد.', 'Aucune session enregistrée.', 'No saved sessions yet.')}
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">{s.title}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {s.mode} | Fix {s.quality.fixRatioPct}% | {s.epochs.length} pts
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadSavedSession(s)}
                        title={msg(language, 'عرض الجلسة', 'Charger', 'Load')}
                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargetId(s.id)}
                        title={msg(language, 'حذف', 'Supprimer', 'Delete')}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (8 cols): Quality Validation, Interactive Map, Points Table, Logs & Save */}
        <div className="xl:col-span-8 space-y-4">
          {/* Quality Summary KPIs */}
          {quality && (
            <div
              data-testid="gnss-quality-panel"
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {quality.verdict === 'PASS' ? (
                    <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  ) : quality.verdict === 'WARN' ? (
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-rose-600" />
                  )}
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'التحقق من جودة الحل (Quality Validation)', 'Validation Qualité GNSS', 'Solution Quality Validation')}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                      quality.verdict === 'PASS'
                        ? 'bg-emerald-100 text-emerald-800'
                        : quality.verdict === 'WARN'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {quality.verdict}
                  </span>
                </div>

                {/* Export Buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerDownload(exportGnssEpochsToCSV(projectedEpochs, crs), `${sessionTitle}.csv`, 'text/csv;charset=utf-8;')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDownload(exportGnssEpochsToGeoJSON(projectedEpochs, sessionTitle), `${sessionTitle}.geojson`, 'application/geo+json')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-600" />
                    <span>GeoJSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDownload(exportGnssEpochsToDXF(projectedEpochs), `${sessionTitle}.dxf`, 'application/dxf')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg whitespace-nowrap"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>DXF</span>
                  </button>
                  {rawPosText && (
                    <button
                      type="button"
                      onClick={() => triggerDownload(rawPosText, posFileName || `${sessionTitle}.pos`, 'text/plain')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-600" />
                      <span>RAW .POS</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[10px] font-semibold text-emerald-700">Fix (Q=1)</div>
                  <div className="text-base font-bold text-emerald-900 font-mono tabular-nums">
                    {quality.fixRatioPct}% <span className="text-[11px] font-normal">({quality.fixedCount})</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-[10px] font-semibold text-amber-700">Float (Q=2)</div>
                  <div className="text-base font-bold text-amber-900 font-mono tabular-nums">
                    {quality.floatRatioPct}% <span className="text-[11px] font-normal">({quality.floatCount})</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200">
                  <div className="text-[10px] font-semibold text-rose-700">Single (Q=5)</div>
                  <div className="text-base font-bold text-rose-900 font-mono tabular-nums">
                    {quality.singleRatioPct}% <span className="text-[11px] font-normal">({quality.singleCount})</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-semibold text-slate-500">
                    {msg(language, 'الأقمار (Min/Moy/Max)', 'Satellites (Min/Moy/Max)', 'Satellites')}
                  </div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                    {quality.minSats} / {quality.meanSats} / {quality.maxSats}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-semibold text-slate-500">
                    {msg(language, 'الدقة H / V (SD)', 'RMS Horiz / Vert', 'Mean SD H / V')}
                  </div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                    {quality.meanSdHorizM.toFixed(3)}m / {quality.meanSdVertM.toFixed(3)}m
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-semibold text-slate-500">
                    {msg(language, 'الفجوات / شذوذ Z', 'Lacunes / Sauts Z', 'Gaps / Z Anom.')}
                  </div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                    {quality.missingGapsCount} ({quality.maxGapSec}s) / {quality.heightAnomaliesCount}
                  </div>
                </div>
              </div>

              {(quality.warnings.length > 0 || quality.errors.length > 0 || warnings.length > 0) && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-1">
                  {Array.from(new Set([...quality.errors, ...quality.warnings, ...warnings])).map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Save to Project Box */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={createParcelFromFix}
                      onChange={(e) => setCreateParcelFromFix(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>{msg(language, 'إنشاء قطعة مساحية (Parcel) في المشروع', 'Créer une parcelle dans le projet', 'Create Parcel in Project')}</span>
                  </label>
                  {createParcelFromFix && (
                    <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={fixedOnlyParcel}
                        onChange={(e) => setFixedOnlyParcel(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      <span>{msg(language, 'نقاط Fix فقط', 'Points Fix uniquement', 'Fixed points only')}</span>
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('terrain')}
                    data-testid="gnss-open-terrain-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl whitespace-nowrap transition-colors"
                  >
                    <Mountain className="w-3.5 h-3.5" />
                    <span>{msg(language, 'تحليل التضاريس (DEM / Contours)', 'Analyse Terrain (MNT)', 'Terrain Analysis')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveToProject}
                    data-testid="gnss-save-project-btn"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs whitespace-nowrap transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{msg(language, 'حفظ في المشروع', 'Enregistrer dans le Projet', 'Save to Project')}</span>
                  </button>
                </div>
              </div>

              {saveNotice && (
                <div
                  data-testid="gnss-save-notice"
                  className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{saveNotice}</span>
                </div>
              )}
            </div>
          )}

          {/* Interactive GNSS Map Canvas */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-bold text-slate-900">
                  {msg(language, 'خريطة النقاط والمسار GNSS', 'Carte des Points & Trajectoire GNSS', 'GNSS Survey Points & Track Map')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Status Filter */}
                <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
                  {(['all', 'Fix', 'Float', 'Single'] as StatusFilter[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        statusFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {st === 'all' ? msg(language, 'الكل', 'Tous', 'All') : st}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowTrack((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    showTrack ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>{msg(language, 'المسار', 'Trace', 'Track')}</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoomScale((z) => Math.min(20, Number((z * 1.35).toFixed(2))))}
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
            </div>

            <div className="relative bg-slate-950 h-[380px] select-none" data-testid="gnss-map-canvas">
              {mapGeometry ? (
                <>
                  <svg
                    viewBox={`0 0 ${mapGeometry.W} ${mapGeometry.H}`}
                    className="w-full h-full cursor-grab active:cursor-grabbing"
                    onMouseDown={(e) => {
                      isPanningRef.current = {
                        active: true,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: panOffset.x,
                        origY: panOffset.y,
                      };
                    }}
                    onMouseMove={(e) => {
                      if (!isPanningRef.current.active) return;
                      setPanOffset({
                        x: isPanningRef.current.origX + (e.clientX - isPanningRef.current.startX),
                        y: isPanningRef.current.origY + (e.clientY - isPanningRef.current.startY),
                      });
                    }}
                    onMouseUp={() => {
                      isPanningRef.current.active = false;
                    }}
                    onMouseLeave={() => {
                      isPanningRef.current.active = false;
                    }}
                  >
                    {/* Coordinate Grid Lines */}
                    <g stroke="#1e293b" strokeWidth="1">
                      {[1, 2, 3, 4].map((n) => (
                        <line key={`h-${n}`} x1={0} y1={(mapGeometry.H / 5) * n} x2={mapGeometry.W} y2={(mapGeometry.H / 5) * n} />
                      ))}
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <line key={`v-${n}`} x1={(mapGeometry.W / 7) * n} y1={0} x2={(mapGeometry.W / 7) * n} y2={mapGeometry.H} />
                      ))}
                    </g>

                    {/* Track Polyline */}
                    {showTrack && mapGeometry.plotted.length >= 2 && (
                      <polyline
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="1.5"
                        strokeOpacity="0.7"
                        points={mapGeometry.plotted.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ')}
                      />
                    )}

                    {/* GNSS Solution Points */}
                    {mapGeometry.plotted.map(({ ep, idx, sx, sy }) => {
                      const isSelected = selectedEpochIdx === idx;
                      return (
                        <g
                          key={ep.pointId}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEpochIdx(idx);
                          }}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={sx}
                            cy={sy}
                            r={isSelected ? 7 : 4.2}
                            fill={statusColor(ep.statusLabel)}
                            stroke={isSelected ? '#ffffff' : '#0f172a'}
                            strokeWidth={isSelected ? 2.5 : 1}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Map Legend Overlay */}
                  <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-3 text-[11px] text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Fix
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Float
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Single
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> DGPS/PPP
                    </span>
                  </div>

                  {/* Attribute Inspector Overlay */}
                  {selectedEpoch && (
                    <div
                      data-testid="gnss-point-inspector"
                      className="absolute top-3 right-3 bg-slate-900/95 border border-slate-700 rounded-xl p-3 text-[11px] text-slate-100 w-64 space-y-1 shadow-xl"
                    >
                      <div className="flex items-center justify-between border-b border-slate-700 pb-1">
                        <span className="font-bold text-blue-400 font-mono">{selectedEpoch.pointId}</span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold text-slate-950"
                          style={{ backgroundColor: statusColor(selectedEpoch.statusLabel) }}
                        >
                          {selectedEpoch.statusLabel} (Q={selectedEpoch.q})
                        </span>
                      </div>
                      <div className="font-mono space-y-0.5 text-[10px] text-slate-300">
                        <div>Time: {selectedEpoch.timestamp}</div>
                        <div>Lat/Lon: {selectedEpoch.latitude.toFixed(7)}, {selectedEpoch.longitude.toFixed(7)}</div>
                        <div>X (E): {selectedEpoch.easting.toFixed(3)} m</div>
                        <div>Y (N): {selectedEpoch.northing.toFixed(3)} m</div>
                        <div>Z / h: {selectedEpoch.elevation.toFixed(3)} m</div>
                        <div>Sats: {selectedEpoch.ns} | SD H: {selectedEpoch.sdTot.toFixed(3)} m | Ratio: {selectedEpoch.ratio}</div>
                        {selectedEpoch.anomalyFlags.length > 0 && (
                          <div className="text-amber-400">Flags: {selectedEpoch.anomalyFlags.join(', ')}</div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2 p-6 text-center">
                  <SatelliteDish className="w-10 h-10 text-slate-600" />
                  <div className="text-xs font-semibold text-slate-300">
                    {msg(
                      language,
                      'قم برفع ملفات RINEX وتشغيل RTKLIB أو استيراد ملف .POS لعرض المسار والنقاط على الخريطة.',
                      'Chargez des fichiers RINEX et exécutez RTKLIB ou importez un fichier .POS.',
                      'Load RINEX files and run RTKLIB or import a .POS file to visualize points.'
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Solution Epochs Table */}
          {projectedEpochs.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  {msg(language, `جدول نقاط الحل (${filteredEpochs.length})`, `Points de solution (${filteredEpochs.length})`, `Solution Points (${filteredEpochs.length})`)}
                </span>
                {filteredEpochs.length > tableLimit && (
                  <button
                    type="button"
                    onClick={() => setTableLimit((n) => n + 200)}
                    className="text-[11px] font-bold text-blue-600 hover:underline"
                  >
                    {msg(language, 'عرض المزيد (+200)', 'Afficher plus (+200)', 'Show more (+200)')}
                  </button>
                )}
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-[11px] text-left" data-testid="gnss-results-table">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0">
                    <tr>
                      <th className="px-2.5 py-2 whitespace-nowrap">Point ID</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Date/Time</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Latitude</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Longitude</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Height</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Easting</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Northing</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Elevation</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Status</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Quality (SD)</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Sats</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Age</th>
                      <th className="px-2.5 py-2 whitespace-nowrap">Ratio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {filteredEpochs.slice(0, tableLimit).map((ep) => {
                      const idx = projectedEpochs.indexOf(ep);
                      return (
                        <tr
                          key={ep.pointId}
                          onClick={() => setSelectedEpochIdx(idx)}
                          className={`cursor-pointer hover:bg-blue-50/70 ${
                            selectedEpochIdx === idx ? 'bg-blue-50' : ''
                          }`}
                        >
                          <td className="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">{ep.pointId}</td>
                          <td className="px-2.5 py-1.5 text-slate-600 whitespace-nowrap">{ep.timestamp}</td>
                          <td className="px-2.5 py-1.5">{ep.latitude.toFixed(7)}</td>
                          <td className="px-2.5 py-1.5">{ep.longitude.toFixed(7)}</td>
                          <td className="px-2.5 py-1.5">{ep.height.toFixed(3)}</td>
                          <td className="px-2.5 py-1.5 text-blue-900 font-semibold">{ep.easting.toFixed(3)}</td>
                          <td className="px-2.5 py-1.5 text-blue-900 font-semibold">{ep.northing.toFixed(3)}</td>
                          <td className="px-2.5 py-1.5">{ep.elevation.toFixed(3)}</td>
                          <td className="px-2.5 py-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                ep.statusLabel === 'Fix'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : ep.statusLabel === 'Float'
                                  ? 'bg-amber-100 text-amber-800'
                                  : ep.statusLabel === 'Single'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {ep.statusLabel}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5">{ep.sdTot.toFixed(3)} m</td>
                          <td className="px-2.5 py-1.5">{ep.ns}</td>
                          <td className="px-2.5 py-1.5">{ep.age.toFixed(1)}</td>
                          <td className="px-2.5 py-1.5">{ep.ratio.toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Execution Logs */}
          {logs.length > 0 && (
            <div className="bg-slate-900 rounded-2xl border border-slate-800 p-3.5 text-slate-200 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Terminal className="w-4 h-4 text-blue-400" />
                <span>{msg(language, 'سجل تنفيذ المحرك (RTKLIB Logs)', 'Journaux d’exécution RTKLIB', 'RTKLIB Execution Logs')}</span>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 whitespace-pre-wrap max-h-36 overflow-y-auto">
                {logs.join('\n')}
              </pre>
            </div>
          )}
        </div>
      </div>
      )}

      <ConfirmDialog
        isOpen={deleteTargetId !== null}
        language={language}
        message={msg(language, 'هل تريد حذف جلسة GNSS هذه؟', 'Supprimer cette session GNSS ?', 'Delete this GNSS session?')}
        onConfirm={async () => {
          if (deleteTargetId) {
            await onDeleteSession(deleteTargetId);
            setDeleteTargetId(null);
          }
        }}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
};
