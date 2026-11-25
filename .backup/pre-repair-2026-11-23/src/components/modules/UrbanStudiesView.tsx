/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  UrbanStudy,
  UrbanZoningAllocation,
  Client,
} from '../../types/index.ts';
import {
  calculateUrbanLandBalance,
  calculatePlanningIndicators,
} from '../../utils/urbanMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import {
  Building,
  Plus,
  Trash2,
  Download,
  Printer,
  MapPin,
  TrendingUp,
  TreePine,
  CheckCircle,
  AlertTriangle,
  Eye,
  Edit3,
  X,
  Loader2,
  Search,
} from 'lucide-react';

interface UrbanStudiesViewProps {
  studies: UrbanStudy[];
  clients: Client[];
  language: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveStudy: (study: UrbanStudy) => void | Promise<void>;
  onDeleteStudy: (id: string) => void | Promise<void>;
}

interface ZoningRowDef {
  key: keyof UrbanZoningAllocation;
  code: string;
  nameAr: string;
  nameFr: string;
  nameEn: string;
  color: string;
  normAr: string;
  normFr: string;
}

const ZONING_ROWS: ZoningRowDef[] = [
  {
    key: 'residentialCollectiveM2',
    code: 'UH-1',
    nameAr: 'سكن جماعي وشبه جماعي (Habitat Collectif)',
    nameFr: 'Habitat collectif et semi-collectif',
    nameEn: 'Collective & Semi-Collective Housing',
    color: '#3b82f6',
    normAr: 'عمارات سكنية مدمجة R+4 إلى R+9 مع محلات تجارية',
    normFr: 'Immeubles R+4 à R+9 avec commerces en RDC',
  },
  {
    key: 'residentialIndividualM2',
    code: 'UH-2',
    nameAr: 'سكن فردي وتجزئات (Habitat Individuel)',
    nameFr: 'Habitat individuel & lotissements',
    nameEn: 'Individual Housing & Subdivisions',
    color: '#60a5fa',
    normAr: 'فيلات وسكنات متصلة R+1 إلى R+2',
    normFr: 'Villas et habitat groupé R+1 à R+2',
  },
  {
    key: 'publicFacilitiesM2',
    code: 'UE',
    nameAr: 'التجهيزات والمرافق العمومية (Équipements)',
    nameFr: 'Équipements et services publics',
    nameEn: 'Public Facilities & Amenities',
    color: '#e11d48',
    normAr: 'مدارس، متوسطات، مراكز صحية، مساجد ومرافق إدارية',
    normFr: 'Écoles, CEM, polycliniques, mosquées & administration',
  },
  {
    key: 'roadsCirculationM2',
    code: 'UV',
    nameAr: 'شبكة الطرق ومواقف السيارات (Voirie & Parkings)',
    nameFr: 'Voirie, places & stationnements',
    nameEn: 'Roads, Plazas & Parking',
    color: '#64748b',
    normAr: 'طرق هيكلية 20م، طرق توزيعية 12م وساحات ومواقف',
    normFr: 'Voies structurantes 20m, tertiaires 12m et parkings',
  },
  {
    key: 'greenSpacesParksM2',
    code: 'UEV',
    nameAr: 'المساحات الخضراء والساحات (Espaces Verts)',
    nameFr: 'Espaces verts et parcs urbains',
    nameEn: 'Green Spaces & Parks',
    color: '#10b981',
    normAr: 'حدائق عامة، أحزمة تشجير، وممرات مشاة بيئية',
    normFr: 'Parcs publics, ceintures vertes et promenades',
  },
  {
    key: 'commercialActivitiesM2',
    code: 'UA',
    nameAr: 'الأنشطة والخدمات والتجارة (Activités & Services)',
    nameFr: 'Activités commerciales & services',
    nameEn: 'Commercial & Service Activities',
    color: '#f59e0b',
    normAr: 'مراكز تسوق، مكاتب إدارية وخدمات للمواطنين',
    normFr: 'Centres commerciaux, bureaux et services',
  },
  {
    key: 'undevelopedReserveM2',
    code: 'UND',
    nameAr: 'الاحتياط العقاري وارتفاقات الحماية (Réserve)',
    nameFr: 'Réserve foncière & servitudes',
    nameEn: 'Land Reserve & Easements',
    color: '#94a3b8',
    normAr: 'مناطق ارتداد غير قابلة للبناء أو احتياطات مستقبلية',
    normFr: 'Zones non aedificandi et réserves stratégiques',
  },
];

const DEFAULT_ZONING = (grossAreaHa: number): UrbanZoningAllocation => {
  const m2 = Math.max(1000, Math.round(grossAreaHa * 10000));
  return {
    residentialCollectiveM2: Math.round(m2 * 0.30),
    residentialIndividualM2: Math.round(m2 * 0.12),
    publicFacilitiesM2: Math.round(m2 * 0.15),
    roadsCirculationM2: Math.round(m2 * 0.20),
    greenSpacesParksM2: Math.round(m2 * 0.13),
    commercialActivitiesM2: Math.round(m2 * 0.06),
    undevelopedReserveM2: Math.round(m2 * 0.04),
  };
};

export const UrbanStudiesView: React.FC<UrbanStudiesViewProps> = ({
  studies,
  clients,
  language,
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveStudy,
  onDeleteStudy,
}) => {
  const [selectedStudyId, setSelectedStudyId] = useState<string>(
    studies.length > 0 ? studies[0].id : ''
  );
  const [activeSubTab, setActiveSubTab] = useState<'zoning' | 'indicators' | 'report'>('zoning');
  const [localSearch, setLocalSearch] = useState('');

  // CRUD Modal States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingStudy, setEditingStudy] = useState<UrbanStudy | null>(null);
  const [viewingStudy, setViewingStudy] = useState<UrbanStudy | null>(null);
  const [deletingStudy, setDeletingStudy] = useState<UrbanStudy | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form Fields
  const [reference, setReference] = useState('');
  const [title, setTitle] = useState('');
  const [studyAreaName, setStudyAreaName] = useState('');
  const [commune, setCommune] = useState('');
  const [wilaya, setWilaya] = useState('الجزائر العاصمة');
  const [planningStage, setPlanningStage] = useState<UrbanStudy['planningStage']>('pos_pau');
  const [grossAreaHa, setGrossAreaHa] = useState('25');
  const [targetPopulation, setTargetPopulation] = useState('6500');
  const [householdSize, setHouseholdSize] = useState('5.0');
  const [totalDwellings, setTotalDwellings] = useState('1300');
  const [crs, setCrs] = useState('Voirol 1875 / Nord Algérie (EPSG:3055)');
  const [assumptionsNotes, setAssumptionsNotes] = useState('');

  useEffect(() => {
    if (studies.length > 0 && !studies.some((s) => s.id === selectedStudyId)) {
      setSelectedStudyId(studies[0].id);
    }
  }, [studies, selectedStudyId]);

  const effectiveSearch = (localSearch || globalSearch).trim().toLowerCase();
  const filteredStudies = studies.filter((s) => {
    if (!effectiveSearch) return true;
    return (
      s.title.toLowerCase().includes(effectiveSearch) ||
      s.reference.toLowerCase().includes(effectiveSearch) ||
      s.commune.toLowerCase().includes(effectiveSearch) ||
      s.wilaya.toLowerCase().includes(effectiveSearch) ||
      s.studyAreaName.toLowerCase().includes(effectiveSearch)
    );
  });

  const selectedStudy =
    filteredStudies.find((s) => s.id === selectedStudyId) ||
    filteredStudies[0] ||
    studies.find((s) => s.id === selectedStudyId) ||
    studies[0];

  const landBalance = selectedStudy ? calculateUrbanLandBalance(selectedStudy.zoning) : null;
  const grossAreaM2 = selectedStudy ? selectedStudy.grossAreaHa * 10000 : 0;
  const discrepancyM2 = landBalance ? Math.abs(grossAreaM2 - landBalance.totalAreaM2) : 0;
  const isBalanceValid = discrepancyM2 <= 10;

  const openAddModal = () => {
    setEditingStudy(null);
    setFormError('');
    setReference(`POS-${new Date().getFullYear()}-DZ${String(studies.length + 1).padStart(2, '0')}`);
    setTitle('');
    setStudyAreaName('');
    setCommune('');
    setWilaya('الجزائر العاصمة');
    setPlanningStage('pos_pau');
    setGrossAreaHa('25');
    setTargetPopulation('6500');
    setHouseholdSize('5.0');
    setTotalDwellings('1300');
    setCrs('Voirol 1875 / Nord Algérie (EPSG:3055)');
    setAssumptionsNotes('');
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) {
      openAddModal();
    }
  }, [quickCreateNonce]);

  const openEditModal = (study: UrbanStudy) => {
    setEditingStudy(study);
    setFormError('');
    setReference(study.reference);
    setTitle(study.title);
    setStudyAreaName(study.studyAreaName);
    setCommune(study.commune);
    setWilaya(study.wilaya);
    setPlanningStage(study.planningStage);
    setGrossAreaHa(String(study.grossAreaHa));
    setTargetPopulation(String(study.targetPopulation));
    setHouseholdSize(String(study.householdSize));
    setTotalDwellings(String(study.totalDwellings));
    setCrs(study.crs);
    setAssumptionsNotes(study.assumptionsNotes || '');
    setIsFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const areaVal = parseFloat(grossAreaHa);
    const popVal = parseInt(targetPopulation, 10);
    const hhVal = parseFloat(householdSize);
    const dwellVal = parseInt(totalDwellings, 10);

    if (!title.trim()) {
      setFormError(msg(language, 'يرجى إدخال عنوان الدراسة العمرانية.', 'Veuillez saisir le titre de l’étude.', 'Please enter the urban study title.'));
      return;
    }
    if (!reference.trim()) {
      setFormError(msg(language, 'يرجى إدخال رمز المرجع.', 'Veuillez saisir la référence.', 'Please enter a reference code.'));
      return;
    }
    if (!commune.trim() || !wilaya.trim()) {
      setFormError(msg(language, 'يرجى تحديد البلدية والولاية.', 'Veuillez indiquer la commune et la wilaya.', 'Please provide commune and wilaya.'));
      return;
    }
    if (isNaN(areaVal) || areaVal <= 0) {
      setFormError(msg(language, 'المساحة الإجمالية يجب أن تكون أكبر من 0 هكتار.', 'La superficie brute doit être > 0 ha.', 'Gross area must be greater than 0 ha.'));
      return;
    }
    if (isNaN(popVal) || popVal < 0 || isNaN(dwellVal) || dwellVal < 0) {
      setFormError(msg(language, 'تعداد السكان والمساكن يجب أن يكون رقماً موجباً.', 'Population et logements doivent être ≥ 0.', 'Population and dwellings must be >= 0.'));
      return;
    }
    if (isNaN(hhVal) || hhVal <= 0) {
      setFormError(msg(language, 'متوسط حجم الأسرة يجب أن يكون أكبر من 0.', 'La taille du ménage doit être > 0.', 'Household size must be > 0.'));
      return;
    }

    const zoning = editingStudy ? editingStudy.zoning : DEFAULT_ZONING(areaVal);
    const studyToSave: UrbanStudy = {
      id: editingStudy ? editingStudy.id : `study-${Date.now()}`,
      reference: reference.trim(),
      title: title.trim(),
      studyAreaName: studyAreaName.trim() || commune.trim(),
      commune: commune.trim(),
      wilaya: wilaya.trim(),
      planningStage,
      grossAreaHa: areaVal,
      targetPopulation: popVal,
      householdSize: hhVal,
      totalDwellings: dwellVal,
      zoning,
      ratios: calculatePlanningIndicators(areaVal, popVal, dwellVal, zoning),
      crs: crs.trim() || 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      assumptionsNotes: assumptionsNotes.trim(),
      boundaryGeoJson: editingStudy?.boundaryGeoJson,
      projectId: editingStudy?.projectId,
      updatedAt: new Date().toISOString().split('T')[0],
    };

    try {
      setIsSaving(true);
      await onSaveStudy(studyToSave);
      setSelectedStudyId(studyToSave.id);
      setIsFormOpen(false);
    } catch {
      setFormError(msg(language, 'حدث خطأ أثناء حفظ الدراسة.', 'Erreur lors de l’enregistrement.', 'Error saving urban study.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingStudy) return;
    try {
      setIsDeleting(true);
      await onDeleteStudy(deletingStudy.id);
      if (selectedStudyId === deletingStudy.id) {
        const next = studies.find((s) => s.id !== deletingStudy.id);
        setSelectedStudyId(next ? next.id : '');
      }
      setDeletingStudy(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUpdateZoningField = async (key: keyof UrbanZoningAllocation, val: number) => {
    if (!selectedStudy) return;
    const safeVal = Math.max(0, isNaN(val) ? 0 : val);
    const updatedZoning: UrbanZoningAllocation = {
      ...selectedStudy.zoning,
      [key]: safeVal,
    };
    const updatedRatios = calculatePlanningIndicators(
      selectedStudy.grossAreaHa,
      selectedStudy.targetPopulation,
      selectedStudy.totalDwellings,
      updatedZoning
    );
    await onSaveStudy({
      ...selectedStudy,
      zoning: updatedZoning,
      ratios: updatedRatios,
      updatedAt: new Date().toISOString().split('T')[0],
    });
  };

  const handleExportJson = () => {
    if (!selectedStudy) return;
    const blob = new Blob([JSON.stringify(selectedStudy, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedStudy.reference}_UrbanStudy.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const stageLabel = (stage: UrbanStudy['planningStage']) => {
    const map: Record<UrbanStudy['planningStage'], string> = {
      diagnostic: msg(language, 'التشخيص الحضري', 'Diagnostic urbain', 'Urban Diagnostic'),
      pos_pau: msg(language, 'مخطط شغل الأراضي (POS)', 'POS / PDAU', 'POS / Master Plan'),
      lotissement_zac: msg(language, 'تجزئة ومحيط عمراني', 'Lotissement / ZAC', 'Subdivision / ZAC'),
      renovation_urbaine: msg(language, 'إعادة هيكلة عمرانية', 'Rénovation urbaine', 'Urban Renewal'),
      etude_impact: msg(language, 'دراسة التأثير', 'Étude d’impact', 'Impact Study'),
    };
    return map[stage] || stage;
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center font-bold">
            <Building className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {msg(language, 'المشاريع والدراسات العمرانية (POS & PDAU)', "Projets & Études d'Urbanisme (POS/PDAU)", 'Urban Planning Studies (POS & PDAU)')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(
                language,
                'برمجة التخصيصات العقارية، موازين التعمير ومؤشرات الكثافة وشغل الأراضي',
                "Programmation urbaine, bilan d'affectation des sols, COS/CES et densités",
                'Urban zoning allocation, land-use balance, COS/CES and density indicators'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAddModal}
            data-testid="add-urban-study-btn"
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ دراسة جديدة', '+ Nouvelle Étude', '+ New Study')}</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={!selectedStudy}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-medium rounded-xl transition-all"
          >
            <Download className="w-4 h-4" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Studies Sidebar + Active Study Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Studies List */}
        <div className="lg:col-span-1 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder={msg(language, 'بحث في الدراسات...', 'Rechercher une étude...', 'Search studies...')}
              className="w-full ps-8 pe-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
            />
          </div>

          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">
            {msg(language, 'ملفات الدراسات المسجلة', 'Études enregistrées', 'Registered Studies')} ({filteredStudies.length})
          </div>

          <div className="space-y-2 max-h-[600px] overflow-y-auto">
            {filteredStudies.map((s) => {
              const isSelected = selectedStudy?.id === s.id;
              return (
                <div
                  key={s.id}
                  onClick={() => setSelectedStudyId(s.id)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold">
                      {s.reference}
                    </span>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setViewingStudy(s)}
                        className="p-1 text-slate-400 hover:text-blue-600 rounded hover:bg-blue-50"
                        title={msg(language, 'عرض التفاصيل', 'Voir détails', 'View details')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        className="p-1 text-slate-400 hover:text-amber-600 rounded hover:bg-amber-50"
                        title={msg(language, 'تعديل', 'Modifier', 'Edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingStudy(s)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                        title={msg(language, 'حذف', 'Supprimer', 'Delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3 className="text-xs font-bold text-slate-900 mt-2 line-clamp-1">{s.title}</h3>

                  <div className="flex items-center gap-2 mt-1.5 text-[11px] text-slate-500">
                    <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{s.commune}, {s.wilaya}</span>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500">
                    <span>{s.grossAreaHa} {msg(language, 'هكتار', 'ha', 'ha')}</span>
                    <span className="font-semibold text-slate-700">
                      {s.targetPopulation?.toLocaleString()} {msg(language, 'ساكن', 'hab', 'hab')}
                    </span>
                  </div>
                </div>
              );
            })}

            {filteredStudies.length === 0 && (
              <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                {msg(language, 'لا توجد أي دراسة مسجلة.', 'Aucune étude trouvée.', 'No urban studies found.')}
              </div>
            )}
          </div>
        </div>

        {/* Active Study Content */}
        {selectedStudy ? (
          <div className="lg:col-span-3 space-y-6">
            {/* Identity & KPI Banner */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
                      {stageLabel(selectedStudy.planningStage)}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-500">
                      {selectedStudy.reference}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {msg(language, 'محين:', 'MàJ:', 'Updated:')} {selectedStudy.updatedAt}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 mt-1">{selectedStudy.title}</h2>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedStudy.studyAreaName} — {selectedStudy.commune}، {selectedStudy.wilaya}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewingStudy(selectedStudy)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{msg(language, 'تفاصيل', 'Détails', 'Details')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedStudy)}
                    className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100 flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{msg(language, 'تعديل', 'Modifier', 'Edit')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingStudy(selectedStudy)}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{msg(language, 'حذف', 'Supprimer', 'Delete')}</span>
                  </button>
                </div>
              </div>

              {/* KPI Highlights */}
              <div className="grid grid-cols-3 gap-3 bg-slate-50/80 p-3 rounded-xl border border-slate-200/60 text-center mt-4">
                <div>
                  <div className="text-[10px] font-medium text-slate-400">{msg(language, 'المساحة الإجمالية', 'Superficie brute', 'Gross Area')}</div>
                  <div className="text-sm font-black text-slate-900">{selectedStudy.grossAreaHa} {msg(language, 'هكتار', 'ha', 'ha')}</div>
                </div>
                <div className="border-x border-slate-200 px-2">
                  <div className="text-[10px] font-medium text-slate-400">{msg(language, 'السكان المتوقعون', 'Population cible', 'Target Population')}</div>
                  <div className="text-sm font-black text-blue-600">{selectedStudy.targetPopulation?.toLocaleString()} {msg(language, 'نسمة', 'hab.', 'hab.')}</div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-400">{msg(language, 'المساكن المبرمجة', 'Logements prévus', 'Dwellings')}</div>
                  <div className="text-sm font-black text-emerald-600">{selectedStudy.totalDwellings?.toLocaleString()} {msg(language, 'سكن', 'logts', 'units')}</div>
                </div>
              </div>

              {/* Sub-tab navigation */}
              <div className="flex flex-wrap items-center gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('zoning')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeSubTab === 'zoning' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {msg(language, 'جدول التخصيصات والموازين العقارية', 'Bilan de Zonage & Sols', 'Zoning & Land Balance')}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubTab('indicators')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeSubTab === 'indicators' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {msg(language, 'المؤشرات والنسب الحسابية (COS, CES)', 'Indicateurs (COS, CES, Densités)', 'Indicators (COS, CES, Densities)')}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubTab('report')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeSubTab === 'report' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {msg(language, 'البطاقة الفنية للتعمير', "Fiche Technique d'Aménagement", 'Technical Planning Sheet')}
                </button>
              </div>
            </div>

            {/* TAB 1: Zoning Table */}
            {activeSubTab === 'zoning' && landBalance && (
              <div className="space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-700">
                      {msg(language, 'التوزيع النسبي للمساحات', 'Répartition des surfaces', 'Land Allocation Breakdown')} ({landBalance.totalAreaHa} ha)
                    </span>
                    <span className={`text-xs font-bold flex items-center gap-1 ${isBalanceValid ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {isBalanceValid ? (
                        <>
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{msg(language, 'الميزان متطابق 100% مع المساحة العامة', 'Bilan conforme 100%', '100% Balanced')}</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{msg(language, 'فارق المساحة:', 'Écart:', 'Discrepancy:')} {discrepancyM2.toLocaleString()} m²</span>
                        </>
                      )}
                    </span>
                  </div>

                  <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-100">
                    {ZONING_ROWS.map((row) => {
                      const areaM2 = (selectedStudy.zoning[row.key] as number) || 0;
                      const pct = grossAreaM2 > 0 ? (areaM2 / grossAreaM2) * 100 : 0;
                      return (
                        <div
                          key={row.key}
                          style={{ width: `${Math.min(100, pct)}%`, backgroundColor: row.color }}
                          title={`${language === 'ar' ? row.nameAr : row.nameFr}: ${pct.toFixed(1)}%`}
                          className="h-full transition-all"
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="p-4 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-900">
                      {msg(language, 'جدول التخصيصات الحضرية وقواعد البناء المعتمدة', 'Tableau des affectations urbaines', 'Urban Zoning Allocation Table')}
                    </h3>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                        <tr>
                          <th className="p-3">{msg(language, 'الرمز', 'Code', 'Code')}</th>
                          <th className="p-3">{msg(language, 'التخصيص العمراني', 'Affectation', 'Zoning')}</th>
                          <th className="p-3">{msg(language, 'المساحة (م²)', 'Surface (m²)', 'Area (m²)')}</th>
                          <th className="p-3">{msg(language, 'بالهكتار', 'Hectares', 'Hectares')}</th>
                          <th className="p-3">{msg(language, 'النسبة (%)', 'Part (%)', 'Share (%)')}</th>
                          <th className="p-3">{msg(language, 'المعايير المرجعية', 'Normes', 'Standards')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ZONING_ROWS.map((row) => {
                          const areaM2 = (selectedStudy.zoning[row.key] as number) || 0;
                          const pct = grossAreaM2 > 0 ? ((areaM2 / grossAreaM2) * 100).toFixed(1) : '0';
                          return (
                            <tr key={row.key} className="hover:bg-slate-50/70 transition-colors">
                              <td className="p-3 font-mono font-bold text-blue-700">
                                <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200">{row.code}</span>
                              </td>
                              <td className="p-3 font-bold text-slate-900">
                                <div className="flex items-center gap-2">
                                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                                  <span>{language === 'ar' ? row.nameAr : language === 'fr' ? row.nameFr : row.nameEn}</span>
                                </div>
                              </td>
                              <td className="p-3">
                                <input
                                  type="number"
                                  min="0"
                                  value={areaM2}
                                  onChange={(e) => handleUpdateZoningField(row.key, parseFloat(e.target.value) || 0)}
                                  className="w-28 px-2 py-1 border border-slate-200 rounded text-xs font-mono font-bold text-slate-900"
                                />
                              </td>
                              <td className="p-3 font-mono text-slate-600">{(areaM2 / 10000).toFixed(2)} ha</td>
                              <td className="p-3 font-bold text-slate-800">
                                <span className="px-2 py-0.5 rounded bg-slate-100">{pct}%</span>
                              </td>
                              <td className="p-3 text-[11px] text-slate-500">
                                {language === 'ar' ? row.normAr : row.normFr}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Indicators & Densities */}
            {activeSubTab === 'indicators' && selectedStudy.ratios && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <TrendingUp className="w-5 h-5 text-blue-600" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{msg(language, 'مؤشرات الكثافة السكانية والسكنية', 'Indicateurs de densité', 'Density Indicators')}</h3>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                      <span className="text-xs font-bold text-slate-800">{msg(language, 'كثافة المساكن الإجمالية', 'Densité brute logements', 'Gross Housing Density')}</span>
                      <span className="text-base font-black text-blue-600">{selectedStudy.ratios.dwellingsPerHa} {msg(language, 'سكن/هـ', 'log/ha', 'units/ha')}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                      <span className="text-xs font-bold text-slate-800">{msg(language, 'الكثافة الصافية بالسكان', 'Densité nette population', 'Net Population Density')}</span>
                      <span className="text-base font-black text-emerald-600">{selectedStudy.ratios.netDensityHabHa} {msg(language, 'ساكن/هـ', 'hab/ha', 'hab/ha')}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                      <span className="text-xs font-bold text-slate-800">{msg(language, 'الكثافة السكانية الإجمالية', 'Densité brute population', 'Gross Population Density')}</span>
                      <span className="text-base font-black text-slate-900">{selectedStudy.ratios.grossDensityHabHa} {msg(language, 'نسمة/هـ', 'hab/ha', 'hab/ha')}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <TreePine className="w-5 h-5 text-emerald-600" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{msg(language, 'المعايير البيئية وشغل الأراضي', 'Ratios urbains & espaces verts', 'Urban Ratios & Green Space')}</h3>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 bg-emerald-50/70 border border-emerald-100 rounded-xl">
                      <span className="text-xs font-bold text-emerald-900">{msg(language, 'معدل المساحات الخضراء لكل ساكن', 'Espace vert par habitant', 'Green Space / Capita')}</span>
                      <span className="text-lg font-black text-emerald-700">{selectedStudy.ratios.greenSpacePerCapitaM2} m²/hab</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                      <span className="text-xs font-bold text-slate-800">CES</span>
                      <span className="text-base font-black text-slate-900 font-mono">{selectedStudy.ratios.ces}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                      <span className="text-xs font-bold text-slate-800">COS</span>
                      <span className="text-base font-black text-slate-900 font-mono">{selectedStudy.ratios.cos}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Printable POS Report Sheet */}
            {activeSubTab === 'report' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                  <div>
                    <span className="text-xs font-mono font-bold text-blue-600">RÉPUBLIQUE ALGÉRIENNE DÉMOCRATIQUE ET POPULAIRE</span>
                    <h3 className="text-base font-black text-slate-900 mt-1">
                      {msg(language, 'بطاقة التقييم والبرمجة العمرانية - مخطط شغل الأراضي (POS)', "Fiche d'évaluation & programmation urbaine (POS)", 'Urban Planning Evaluation Sheet (POS)')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-xs"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{msg(language, 'طباعة البطاقة', 'Imprimer la fiche', 'Print Sheet')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px]">{msg(language, 'الرمز:', 'Référence:', 'Reference:')}</span>
                    <span className="font-bold text-slate-900">{selectedStudy.reference}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{msg(language, 'البلدية والولاية:', 'Commune & Wilaya:', 'Municipality:')}</span>
                    <span className="font-bold text-slate-900">{selectedStudy.commune} - {selectedStudy.wilaya}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{msg(language, 'المحيط:', 'Superficie:', 'Area:')}</span>
                    <span className="font-bold text-blue-600">{selectedStudy.grossAreaHa} ha</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{msg(language, 'السكان والمساكن:', 'Population / Logts:', 'Population / Units:')}</span>
                    <span className="font-bold text-slate-900">{selectedStudy.targetPopulation?.toLocaleString()} ({selectedStudy.totalDwellings?.toLocaleString()})</span>
                  </div>
                </div>

                <div className="p-4 bg-blue-50/60 border border-blue-200/80 rounded-xl text-xs text-blue-900">
                  <span className="font-bold block mb-1">{msg(language, 'ملاحظة تنظيمية:', 'Observations réglementaires:', 'Regulatory Notes:')}</span>
                  <span>{selectedStudy.assumptionsNotes || msg(language, 'مطابقة لمعايير التعمير (PDAU / POS).', 'Conforme aux normes PDAU / POS.', 'Compliant with PDAU / POS standards.')}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 text-sm">
            {msg(language, 'يرجى اختيار دراسة عمرانية من القائمة أو إنشاء دراسة جديدة.', 'Sélectionnez ou créez une étude d’urbanisme.', 'Select or create an urban study.')}
          </div>
        )}
      </div>

      {/* Create / Edit Study Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="urban-study-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="text-sm font-bold text-slate-900">
                {editingStudy
                  ? msg(language, 'تعديل ملف الدراسة العمرانية', "Modifier l'étude urbaine", 'Edit Urban Study')
                  : msg(language, 'إضافة دراسة عمرانية جديدة (POS / PDAU)', "Nouvelle étude d'urbanisme", 'New Urban Study')}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'المرجع *', 'Référence *', 'Reference *')}
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="POS-2026-DZ04"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'نوع ومرحلة التخطيط', 'Phase / Type d’étude', 'Planning Stage')}
                  </label>
                  <select
                    value={planningStage}
                    onChange={(e) => setPlanningStage(e.target.value as UrbanStudy['planningStage'])}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-500/20 outline-none"
                  >
                    <option value="pos_pau">{msg(language, 'مخطط شغل الأراضي (POS)', 'POS / PDAU', 'POS / Master Plan')}</option>
                    <option value="lotissement_zac">{msg(language, 'تجزئة ومحيط عمراني', 'Lotissement / ZAC', 'Subdivision / ZAC')}</option>
                    <option value="diagnostic">{msg(language, 'تشخيص عمراني', 'Diagnostic urbain', 'Urban Diagnostic')}</option>
                    <option value="renovation_urbaine">{msg(language, 'إعادة تأهيل وهيكلة', 'Rénovation urbaine', 'Urban Renewal')}</option>
                    <option value="etude_impact">{msg(language, 'دراسة التأثير الحضري', "Étude d'impact", 'Impact Study')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'عنوان الدراسة *', 'Titre de l’étude *', 'Study Title *')}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={msg(language, 'مثال: مخطط شغل الأراضي قطاع التوسع الغربي', 'Ex: POS Extension Ouest', 'e.g. West Extension POS')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'منطقة الدراسة', 'Périmètre / Secteur', 'Study Sector')}
                  </label>
                  <input
                    type="text"
                    value={studyAreaName}
                    onChange={(e) => setStudyAreaName(e.target.value)}
                    placeholder={msg(language, 'الحي / المحيط', 'Secteur Nord', 'Sector Name')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'البلدية *', 'Commune *', 'Municipality *')}
                  </label>
                  <input
                    type="text"
                    value={commune}
                    onChange={(e) => setCommune(e.target.value)}
                    placeholder={msg(language, 'الشراقة / حيدرة', 'Chéraga / Hydra', 'Chéraga')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'الولاية *', 'Wilaya *', 'Wilaya *')}
                  </label>
                  <input
                    type="text"
                    value={wilaya}
                    onChange={(e) => setWilaya(e.target.value)}
                    placeholder="الجزائر العاصمة"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'المساحة (هكتار) *', 'Superficie (ha) *', 'Area (ha) *')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    value={grossAreaHa}
                    onChange={(e) => setGrossAreaHa(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'السكان المستهدفون', 'Population cible', 'Target Pop.')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={targetPopulation}
                    onChange={(e) => setTargetPopulation(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'حجم الأسرة', 'Taille ménage', 'Household Size')}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    value={householdSize}
                    onChange={(e) => setHouseholdSize(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'عدد المساكن', 'Logements', 'Dwellings')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={totalDwellings}
                    onChange={(e) => setTotalDwellings(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'نظام الإحداثيات (CRS)', 'Système de coordonnées (CRS)', 'Coordinate System (CRS)')}
                </label>
                <input
                  type="text"
                  value={crs}
                  onChange={(e) => setCrs(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'ملاحظات وفرضيات التهيئة', 'Notes et hypothèses', 'Notes & Assumptions')}
                </label>
                <textarea
                  rows={2}
                  value={assumptionsNotes}
                  onChange={(e) => setAssumptionsNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  data-testid="save-urban-study-btn"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ الدراسة', 'Enregistrer', 'Save Study')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Study Details Modal */}
      {viewingStudy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-600">{viewingStudy.reference}</span>
                <h2 className="text-sm font-bold text-slate-900">{viewingStudy.title}</h2>
              </div>
              <button type="button" onClick={() => setViewingStudy(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-100">
                <div><span className="text-slate-400 block">{msg(language, 'المنطقة', 'Secteur', 'Sector')}</span><strong className="text-slate-900">{viewingStudy.studyAreaName}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'البلدية / الولاية', 'Commune / Wilaya', 'Location')}</span><strong className="text-slate-900">{viewingStudy.commune}، {viewingStudy.wilaya}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'المساحة الإجمالية', 'Superficie', 'Area')}</span><strong className="text-blue-600">{viewingStudy.grossAreaHa} ha</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'السكان / المساكن', 'Population / Logts', 'Pop. / Units')}</span><strong className="text-slate-900">{viewingStudy.targetPopulation.toLocaleString()} / {viewingStudy.totalDwellings.toLocaleString()}</strong></div>
                <div><span className="text-slate-400 block">COS / CES</span><strong className="font-mono text-slate-900">{viewingStudy.ratios?.cos} / {viewingStudy.ratios?.ces}</strong></div>
                <div><span className="text-slate-400 block">CRS</span><strong className="font-mono text-slate-700">{viewingStudy.crs}</strong></div>
              </div>
              {viewingStudy.assumptionsNotes && (
                <div className="p-3 bg-blue-50/50 border border-blue-100 rounded-xl text-slate-700">
                  {viewingStudy.assumptionsNotes}
                </div>
              )}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const s = viewingStudy;
                  setViewingStudy(null);
                  openEditModal(s);
                }}
                className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold"
              >
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingStudy(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingStudy)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل أنت متأكد من حذف الدراسة العمرانية "${deletingStudy?.title}"؟ لا يمكن التراجع عن هذا الإجراء.`,
          `Confirmer la suppression de l'étude "${deletingStudy?.title}" ?`,
          `Delete urban study "${deletingStudy?.title}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingStudy(null)}
      />
    </div>
  );
};
