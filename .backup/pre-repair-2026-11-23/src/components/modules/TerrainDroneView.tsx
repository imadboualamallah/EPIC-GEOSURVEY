/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  GnssSession,
  Parcel,
  Project,
  SavedTerrainAnalysis,
  TerrainModelItem,
  UrbanStudy,
} from '../../types/index.ts';
import { calculateCutAndFillVolume } from '../../utils/urbanMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { TerrainAnalysisView } from './TerrainAnalysisView.tsx';
import {
  Mountain,
  Plane,
  TrendingDown,
  TrendingUp,
  Download,
  Printer,
  Plus,
  Eye,
  Edit3,
  Trash2,
  X,
  Loader2,
} from 'lucide-react';

interface TerrainDroneViewProps {
  models: TerrainModelItem[];
  studies: UrbanStudy[];
  projects?: Project[];
  parcels?: Parcel[];
  gnssSessions?: GnssSession[];
  savedTerrainAnalyses?: SavedTerrainAnalysis[];
  language: Language;
  quickCreateNonce?: number;
  onSaveModel: (model: TerrainModelItem) => void | Promise<void>;
  onDeleteModel: (id: string) => void | Promise<void>;
  onSaveTerrainAnalysis?: (analysis: SavedTerrainAnalysis) => Promise<void> | void;
}

export const TerrainDroneView: React.FC<TerrainDroneViewProps> = ({
  models,
  studies,
  projects = [],
  parcels = [],
  gnssSessions = [],
  savedTerrainAnalyses = [],
  language,
  quickCreateNonce = 0,
  onSaveModel,
  onDeleteModel,
  onSaveTerrainAnalysis,
}) => {
  const [terrainTab, setTerrainTab] = useState<'drone_mnt' | 'gnss_terrain'>('drone_mnt');
  const [selectedModelId, setSelectedModelId] = useState<string>(models.length > 0 ? models[0].id : '');
  const [targetDatumZ, setTargetDatumZ] = useState<number>(143.5);
  const [colorRamp, setColorRamp] = useState<'terrain' | 'heat'>('terrain');

  // CRUD Modal States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<TerrainModelItem | null>(null);
  const [viewingModel, setViewingModel] = useState<TerrainModelItem | null>(null);
  const [deletingModel, setDeletingModel] = useState<TerrainModelItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form fields
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [type, setType] = useState<TerrainModelItem['type']>('mnt_dsm');
  const [droneModel, setDroneModel] = useState('DJI Matrice 300 RTK');
  const [resolutionGSD, setResolutionGSD] = useState('2.5 cm/pixel');
  const [flightAltitudeM, setFlightAltitudeM] = useState('80');
  const [captureDate, setCaptureDate] = useState(new Date().toISOString().split('T')[0]);
  const [crs, setCrs] = useState('Voirol 1875 / Nord Algérie (EPSG:3055)');
  const [surfaceAreaHa, setSurfaceAreaHa] = useState('18.5');
  const [datumElevationM, setDatumElevationM] = useState('143.5');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (models.length > 0 && !models.some((m) => m.id === selectedModelId)) {
      setSelectedModelId(models[0].id);
    }
  }, [models, selectedModelId]);

  const selectedModel = models.find((m) => m.id === selectedModelId) || models[0];

  const elevationGrid = [
    [142.1, 142.8, 143.5, 144.2, 145.0],
    [142.4, 143.0, 143.8, 144.6, 145.3],
    [142.9, 143.5, 144.2, 145.1, 145.8],
    [143.3, 144.1, 144.8, 145.7, 146.4],
    [143.8, 144.6, 145.4, 146.2, 147.0],
  ];

  const cutFill = calculateCutAndFillVolume(elevationGrid, 5.0, targetDatumZ);
  const allZ = elevationGrid.flat();
  const minZ = Math.min(...allZ);
  const maxZ = Math.max(...allZ);

  const openAddModal = () => {
    setEditingModel(null);
    setFormError('');
    setTitle('');
    setProjectId(studies[0]?.id || 'study-001');
    setType('mnt_dsm');
    setDroneModel('DJI Matrice 300 RTK');
    setResolutionGSD('2.5 cm/pixel');
    setFlightAltitudeM('80');
    setCaptureDate(new Date().toISOString().split('T')[0]);
    setCrs('Voirol 1875 / Nord Algérie (EPSG:3055)');
    setSurfaceAreaHa('18.5');
    setDatumElevationM(String(targetDatumZ));
    setNotes('');
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openAddModal();
  }, [quickCreateNonce]);

  const openEditModal = (model: TerrainModelItem) => {
    setEditingModel(model);
    setFormError('');
    setTitle(model.title);
    setProjectId(model.projectId);
    setType(model.type);
    setDroneModel(model.droneModel);
    setResolutionGSD(model.resolutionGSD);
    setFlightAltitudeM(String(model.flightAltitudeM));
    setCaptureDate(model.captureDate);
    setCrs(model.crs);
    setSurfaceAreaHa(String(model.surfaceAreaHa));
    setDatumElevationM(String(model.datumElevationM ?? targetDatumZ));
    setNotes(model.notes || '');
    setIsFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const alt = parseFloat(flightAltitudeM);
    const area = parseFloat(surfaceAreaHa);
    const datum = parseFloat(datumElevationM);

    if (!title.trim()) {
      setFormError(msg(language, 'يرجى إدخال عنوان النموذج الرقمي.', 'Veuillez saisir le titre du modèle.', 'Please enter model title.'));
      return;
    }
    if (isNaN(alt) || alt <= 0) {
      setFormError(msg(language, 'ارتفاع التحليق يجب أن يكون أكبر من 0.', "L'altitude de vol doit être > 0.", 'Flight altitude must be > 0.'));
      return;
    }
    if (isNaN(area) || area <= 0) {
      setFormError(msg(language, 'المساحة المغطاة يجب أن تكون أكبر من 0.', 'La surface couverte doit être > 0.', 'Surface area must be > 0.'));
      return;
    }

    const datumVal = isNaN(datum) ? targetDatumZ : datum;
    const vol = calculateCutAndFillVolume(elevationGrid, 5.0, datumVal);

    const modelToSave: TerrainModelItem = {
      id: editingModel ? editingModel.id : `dtm-${Date.now()}`,
      projectId: projectId || studies[0]?.id || 'study-001',
      title: title.trim(),
      type,
      droneModel: droneModel.trim() || 'DJI Matrice 300 RTK',
      resolutionGSD: resolutionGSD.trim() || '2.5 cm/pixel',
      flightAltitudeM: alt,
      captureDate: captureDate || new Date().toISOString().split('T')[0],
      crs: crs.trim() || 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      surfaceAreaHa: area,
      datumElevationM: datumVal,
      cutVolumeM3: editingModel?.cutVolumeM3 ?? vol.cutVolumeM3,
      fillVolumeM3: editingModel?.fillVolumeM3 ?? vol.fillVolumeM3,
      netVolumeM3: editingModel?.netVolumeM3 ?? vol.netVolumeM3,
      notes: notes.trim(),
    };

    try {
      setIsSaving(true);
      await onSaveModel(modelToSave);
      setSelectedModelId(modelToSave.id);
      if (!isNaN(datum)) setTargetDatumZ(datum);
      setIsFormOpen(false);
    } catch {
      setFormError(msg(language, 'حدث خطأ أثناء حفظ النموذج.', 'Erreur lors de la sauvegarde.', 'Failed to save model.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingModel) return;
    try {
      setIsDeleting(true);
      await onDeleteModel(deletingModel.id);
      if (selectedModelId === deletingModel.id) {
        const next = models.find((m) => m.id !== deletingModel.id);
        setSelectedModelId(next ? next.id : '');
      }
      setDeletingModel(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const getElevationColor = (z: number) => {
    const ratio = (z - minZ) / (maxZ - minZ || 1);
    if (colorRamp === 'terrain') {
      if (ratio < 0.3) return '#10b981';
      if (ratio < 0.6) return '#f59e0b';
      if (ratio < 0.85) return '#b45309';
      return '#e2e8f0';
    }
    if (ratio < 0.25) return '#3b82f6';
    if (ratio < 0.5) return '#10b981';
    if (ratio < 0.75) return '#f59e0b';
    return '#ef4444';
  };

  const handleExportCsv = () => {
    if (!selectedModel) return;
    let csv = 'Row,Col,Elevation_Z\n';
    elevationGrid.forEach((row, r) => {
      row.forEach((z, c) => {
        csv += `${r + 1},${c + 1},${z.toFixed(2)}\n`;
      });
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedModel.title.replace(/\s+/g, '_')}_DTM.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const typeLabel = (t: TerrainModelItem['type']) => {
    const map: Record<TerrainModelItem['type'], string> = {
      orthophoto: msg(language, 'صورة جوية مصححة (Orthophoto)', 'Orthophotoplan', 'Orthophoto'),
      mnt_dsm: msg(language, 'نموذج تضاريس رقمي (MNT/DSM)', 'MNT / DSM', 'DTM / DSM'),
      nuage_points: msg(language, 'سحابة نقاط ثلاثية الأبعاد', 'Nuage de points 3D', '3D Point Cloud'),
      courbes_niveau: msg(language, 'منحنيات التسوية', 'Courbes de niveau', 'Contour Lines'),
      profil_en_long: msg(language, 'مقطع طولي', 'Profil en long', 'Longitudinal Profile'),
    };
    return map[t] || t;
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center font-bold">
            <Mountain className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {msg(language, 'الدرون ونماذج التضاريس الرقمية (MNT & Photogrammétrie)', 'Drone & Modèles Numériques de Terrain', 'Drone & Digital Terrain Models')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(language, 'معالجة المسوحات الجوية بالدرون، منحنيات التسوية، وحساب أحجام الحفر والردم', 'Modélisation 3D photogrammétrique et cubatures de terrassement', 'Photogrammetric 3D modeling and earthwork cut & fill calculation')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTerrainTab('drone_mnt')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                terrainTab === 'drone_mnt' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {msg(language, 'نماذج الدرون والحفر والردم', 'MNT Drone', 'Drone MNT')}
            </button>
            <button
              type="button"
              onClick={() => setTerrainTab('gnss_terrain')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                terrainTab === 'gnss_terrain' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {msg(language, 'تحليل تضاريس GNSS POS (DEM & Contours)', 'Terrain GNSS POS (DEM)', 'GNSS POS Terrain Analysis')}
            </button>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            data-testid="add-terrain-model-btn"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ نموذج تضاريس جديد', '+ Nouveau modèle MNT', '+ New Terrain Model')}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!selectedModel}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-semibold rounded-xl transition-all"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-xl transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>{msg(language, 'طباعة', 'Imprimer', 'Print')}</span>
          </button>
        </div>
      </div>

      {terrainTab === 'gnss_terrain' ? (
        <TerrainAnalysisView
          language={language}
          projects={projects}
          parcels={parcels}
          gnssSessions={gnssSessions}
          activeEpochs={gnssSessions[0]?.epochs || []}
          activeCrs={gnssSessions[0]?.crs || 'EPSG:3055_NORD'}
          activeSessionTitle={gnssSessions[0]?.title || ''}
          activeProjectId={projects[0]?.id || ''}
          savedAnalyses={savedTerrainAnalyses}
          onSaveTerrainAnalysis={onSaveTerrainAnalysis}
          onSaveTerrainModel={onSaveModel}
        />
      ) : (
      <>
      {/* Models Selector Strip */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold text-slate-700">
            {msg(language, 'نماذج التضاريس والمسوحات المسجلة', 'Modèles numériques enregistrés', 'Registered Terrain Models')} ({models.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {models.map((m) => {
            const active = selectedModel?.id === m.id;
            return (
              <div
                key={m.id}
                onClick={() => {
                  setSelectedModelId(m.id);
                  if (m.datumElevationM) setTargetDatumZ(m.datumElevationM);
                }}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                  active ? 'bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/20' : 'bg-slate-50/50 border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700">
                    {typeLabel(m.type)}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => setViewingModel(m)} className="p-1 text-slate-400 hover:text-blue-600 rounded hover:bg-blue-50">
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => openEditModal(m)} className="p-1 text-slate-400 hover:text-amber-600 rounded hover:bg-amber-50">
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setDeletingModel(m)} className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-xs font-bold text-slate-900 mt-2 line-clamp-1">{m.title}</div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-200/70">
                  <span>{m.droneModel}</span>
                  <span className="font-mono font-bold text-blue-600">{m.surfaceAreaHa} ha</span>
                </div>
              </div>
            );
          })}
          {models.length === 0 && (
            <div className="col-span-3 p-6 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
              {msg(language, 'لا توجد نماذج مسجلة. انقر على "+ نموذج تضاريس جديد".', 'Aucun modèle enregistré.', 'No terrain models saved.')}
            </div>
          )}
        </div>
      </div>

      {/* Main Grid: Volumetric Calculation + Elevation Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">{msg(language, 'حساب أحجام الحفر والردم (Cubatures)', 'Calcul des cubatures', 'Cut & Fill Earthwork Volumes')}</h2>
              <p className="text-[11px] text-slate-500">{msg(language, 'مقارنة السطح الطبيعي بمنسوب التسوية الهندسي', 'Terrain naturel vs cote projet', 'Natural terrain vs project datum')}</p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>{msg(language, 'منسوب أرضية المشروع (Z):', 'Cote Projet (Z) :', 'Datum Z:')}</span>
                <span className="font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">{targetDatumZ.toFixed(2)} m (NGP)</span>
              </div>
              <input
                type="range"
                min={Math.floor(minZ)}
                max={Math.ceil(maxZ)}
                step="0.1"
                value={targetDatumZ}
                onChange={(e) => setTargetDatumZ(parseFloat(e.target.value))}
                className="w-full accent-blue-600"
              />
              <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                <span>Min: {minZ.toFixed(1)} m</span>
                <span>Max: {maxZ.toFixed(1)} m</span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center"><TrendingDown className="w-4 h-4" /></div>
                  <div>
                    <div className="text-xs font-bold text-amber-900">{msg(language, 'حجم الحفر (Déblais)', 'Volume Déblais', 'Cut Volume')}</div>
                  </div>
                </div>
                <div className="text-base font-black text-amber-900 font-mono">{cutFill.cutVolumeM3.toLocaleString()} m³</div>
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center"><TrendingUp className="w-4 h-4" /></div>
                  <div>
                    <div className="text-xs font-bold text-blue-900">{msg(language, 'حجم الردم (Remblais)', 'Volume Remblais', 'Fill Volume')}</div>
                  </div>
                </div>
                <div className="text-base font-black text-blue-900 font-mono">{cutFill.fillVolumeM3.toLocaleString()} m³</div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800">{msg(language, 'ميزان الأتربة الصافي', 'Solde Net', 'Net Balance')}</div>
                <div className={`text-base font-black font-mono ${cutFill.netVolumeM3 > 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                  {cutFill.netVolumeM3 > 0 ? '+' : ''}{cutFill.netVolumeM3.toLocaleString()} m³
                </div>
              </div>
            </div>
          </div>

          {selectedModel && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <Plane className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-bold text-slate-900">{msg(language, 'بيانات مسح الدرون والمستشعر', 'Paramètres de vol Drone', 'Drone Flight Parameters')}</span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <span className="text-slate-400">{msg(language, 'المركبة الجوية:', 'Drone :', 'Drone:')}</span>
                  <span className="font-semibold text-slate-800">{selectedModel.droneModel}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <span className="text-slate-400">{msg(language, 'ارتفاع التحليق:', 'Altitude :', 'Altitude:')}</span>
                  <span className="font-semibold text-slate-800">{selectedModel.flightAltitudeM} m</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-50">
                  <span className="text-slate-400">GSD:</span>
                  <span className="font-semibold text-blue-600 font-mono">{selectedModel.resolutionGSD}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">{msg(language, 'المساحة المغطاة:', 'Surface :', 'Area:')}</span>
                  <span className="font-semibold text-slate-800">{selectedModel.surfaceAreaHa} ha</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right 2 Columns: Elevation Grid */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{msg(language, 'مصفوفة الارتفاعات الرقمية والتضاريس', "Matrice d'Altimétrie MNT", 'Digital Elevation Matrix')}</h2>
                <p className="text-[11px] text-slate-500">Voirol 1875 (EPSG:3055) — 5m × 5m</p>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button type="button" onClick={() => setColorRamp('terrain')} className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${colorRamp === 'terrain' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
                  {msg(language, 'طبيعي', 'Naturel', 'Terrain')}
                </button>
                <button type="button" onClick={() => setColorRamp('heat')} className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${colorRamp === 'heat' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
                  {msg(language, 'حراري', 'Thermique', 'Thermal')}
                </button>
              </div>
            </div>

            <div className="p-4 bg-slate-950 rounded-2xl flex flex-col items-center justify-center">
              <div className="grid gap-1.5 p-2 bg-slate-900/60 rounded-xl border border-slate-800" style={{ gridTemplateColumns: `repeat(${elevationGrid[0].length}, minmax(0, 1fr))` }}>
                {elevationGrid.map((row, r) =>
                  row.map((z, c) => {
                    const isCut = z > targetDatumZ;
                    const delta = Math.abs(z - targetDatumZ).toFixed(1);
                    return (
                      <div
                        key={`${r}-${c}`}
                        style={{ backgroundColor: getElevationColor(z) }}
                        className="w-16 h-16 rounded-lg p-1.5 flex flex-col justify-between text-slate-950 shadow-2xs transition-all hover:scale-105 select-none"
                      >
                        <div className="text-[9px] font-mono font-bold opacity-75">{r + 1},{c + 1}</div>
                        <div className="text-xs font-black font-mono text-center">{z.toFixed(1)}m</div>
                        <div className="text-[8px] font-bold text-center opacity-85">{isCut ? `-${delta}m` : `+${delta}m`}</div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Create / Edit Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="terrain-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingModel ? msg(language, 'تعديل نموذج التضاريس', 'Modifier le modèle MNT', 'Edit Terrain Model') : msg(language, 'إضافة نموذج تضاريس رقمي جديد', 'Nouveau modèle MNT / Drone', 'New Terrain Model')}
              </h2>
              <button type="button" onClick={() => setIsFormOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'عنوان النموذج الرقمي *', 'Titre du modèle *', 'Model Title *')}</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={msg(language, 'مثال: مسح درون RTK هضبة الشراقة', 'Ex: Levé Drone RTK Chéraga', 'e.g. Chéraga Drone RTK Survey')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'نوع المخرج الهندسي', 'Type de modèle', 'Model Type')}</label>
                  <select value={type} onChange={(e) => setType(e.target.value as TerrainModelItem['type'])} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none">
                    <option value="mnt_dsm">{typeLabel('mnt_dsm')}</option>
                    <option value="orthophoto">{typeLabel('orthophoto')}</option>
                    <option value="nuage_points">{typeLabel('nuage_points')}</option>
                    <option value="courbes_niveau">{typeLabel('courbes_niveau')}</option>
                    <option value="profil_en_long">{typeLabel('profil_en_long')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'المركبة الجوية (Drone)', 'Modèle de Drone', 'Drone Model')}</label>
                  <input type="text" value={droneModel} onChange={(e) => setDroneModel(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'المساحة (هكتار) *', 'Surface (ha) *', 'Area (ha) *')}</label>
                  <input type="number" step="0.1" min="0.1" value={surfaceAreaHa} onChange={(e) => setSurfaceAreaHa(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الارتفاع (م) *', 'Altitude (m) *', 'Altitude (m) *')}</label>
                  <input type="number" min="1" value={flightAltitudeM} onChange={(e) => setFlightAltitudeM(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">GSD</label>
                  <input type="text" value={resolutionGSD} onChange={(e) => setResolutionGSD(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'منسوب التسوية (Z)', 'Cote Z', 'Datum Z')}</label>
                  <input type="number" step="0.1" value={datumElevationM} onChange={(e) => setDatumElevationM(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'تاريخ المسح', 'Date de capture', 'Capture Date')}</label>
                  <input type="date" value={captureDate} onChange={(e) => setCaptureDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">CRS</label>
                  <input type="text" value={crs} onChange={(e) => setCrs(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'ملاحظات المسح', 'Notes techniques', 'Notes')}</label>
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button type="button" disabled={isSaving} onClick={() => setIsFormOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ النموذج', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Model Details */}
      {viewingModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">{viewingModel.title}</h2>
              <button type="button" onClick={() => setViewingModel(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'النوع', 'Type', 'Type')}</span><strong>{typeLabel(viewingModel.type)}</strong></div>
              <div><span className="text-slate-400 block">Drone</span><strong>{viewingModel.droneModel}</strong></div>
              <div><span className="text-slate-400 block">GSD</span><strong className="font-mono text-blue-600">{viewingModel.resolutionGSD}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'المساحة / الارتفاع', 'Surface / Alt.', 'Area / Alt.')}</span><strong className="font-mono">{viewingModel.surfaceAreaHa} ha / {viewingModel.flightAltitudeM} m</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'التاريخ', 'Date', 'Date')}</span><strong>{viewingModel.captureDate}</strong></div>
              <div><span className="text-slate-400 block">CRS</span><strong className="font-mono">{viewingModel.crs}</strong></div>
              {viewingModel.notes && <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'ملاحظات', 'Notes', 'Notes')}</span><p>{viewingModel.notes}</p></div>}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const m = viewingModel; setViewingModel(null); openEditModal(m); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingModel(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingModel)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل تريد حذف نموذج التضاريس "${deletingModel?.title}"؟`,
          `Supprimer le modèle "${deletingModel?.title}" ?`,
          `Delete terrain model "${deletingModel?.title}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingModel(null)}
      />
    </div>
  );
};
