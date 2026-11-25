/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  UrbanFacilityItem,
  FacilityCategory,
  UrbanStudy,
  DemographicScenarioInput,
  CitySizeClassId,
  NormSourceId,
  ProgrammingScenarioType,
  AefTypologyChoice,
  CemBaseChoice,
  NormSectorId,
  ProgramRowResult,
  DemographyMethod,
  HistoricalPopulationPoint,
  UrbanDiagnosisSummary,
  UnifiedDataLayerSnapshot,
  EpicAnalysisResult,
  EpicToProgrammingHandoff,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import {
  CNERU_CITY_CLASSES,
  CNERU_AEF_TYPOLOGIES,
  CNERU_CEM_BASES,
  URBAN_EQUIPMENT_NORMS,
  NORMATIVE_CONFLICTS,
} from '../../data/urbanStandardsDZ.ts';
import {
  DEFAULT_DEMOGRAPHIC_SCENARIO,
  runUrbanProgramming,
} from '../../utils/urbanProgrammingEngine.ts';
import {
  runDemographyEngine,
  computeHistoricalGrowthRate,
} from '../../utils/urbanEngine/index.ts';
import {
  Building2,
  Plus,
  Trash2,
  CheckCircle,
  Printer,
  School,
  HeartPulse,
  Landmark,
  Trophy,
  ShoppingBag,
  Eye,
  Edit3,
  X,
  Loader2,
  Search,
  Users,
  Calculator,
  BookOpen,
  AlertTriangle,
  FileSpreadsheet,
  Info,
  Save,
  Layers,
  Compass,
  TrendingUp,
} from 'lucide-react';

interface FacilitiesProgrammingViewProps {
  facilities: UrbanFacilityItem[];
  studies: UrbanStudy[];
  selectedStudyId?: string;
  onSelectStudyId?: (id: string) => void;
  urbanDiagnosis?: UrbanDiagnosisSummary;
  dataLayer?: UnifiedDataLayerSnapshot;
  epicAnalysis?: EpicAnalysisResult;
  epicHandoff?: EpicToProgrammingHandoff | null;
  onOpenEpicAnalysis?: () => void;
  language: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveFacility: (facility: UrbanFacilityItem) => void | Promise<void>;
  onDeleteFacility: (id: string) => void | Promise<void>;
  onSaveStudy?: (study: UrbanStudy) => void | Promise<void>;
}

type ProgrammingTab = 'calculation' | 'demographics' | 'standards' | 'existing' | 'synthesis';

export const FacilitiesProgrammingView: React.FC<FacilitiesProgrammingViewProps> = ({
  facilities,
  studies,
  selectedStudyId: controlledStudyId,
  onSelectStudyId,
  urbanDiagnosis: snapshotDiagnosis,
  dataLayer,
  epicAnalysis,
  epicHandoff,
  onOpenEpicAnalysis,
  language,
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveFacility,
  onDeleteFacility,
  onSaveStudy,
}) => {
  const urbanDiagnosis = epicHandoff?.urbanDiagnosis || snapshotDiagnosis;
  const [activeSection, setActiveSection] = useState<ProgrammingTab>('calculation');
  const [internalStudyId, setInternalStudyId] = useState<string>(studies.length > 0 ? studies[0].id : '');
  const selectedStudyId = controlledStudyId || internalStudyId;
  const setSelectedStudyId = (id: string) => {
    setInternalStudyId(id);
    onSelectStudyId?.(id);
  };
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSectorFilter, setSelectedSectorFilter] = useState<'all' | NormSectorId>('all');
  const [onlyDeficitsFilter, setOnlyDeficitsFilter] = useState(false);
  const [localSearch, setLocalSearch] = useState('');

  // Selected study object
  const activeStudy = useMemo(
    () => studies.find((s) => s.id === selectedStudyId) || studies[0] || null,
    [studies, selectedStudyId]
  );

  // Demographic & Programming Config state (initialized from activeStudy)
  const [demoConfig, setDemoConfig] = useState<DemographicScenarioInput>(() => {
    if (activeStudy?.programmingConfig) return activeStudy.programmingConfig;
    return {
      ...DEFAULT_DEMOGRAPHIC_SCENARIO,
      populationActuelle: activeStudy?.targetPopulation || DEFAULT_DEMOGRAPHIC_SCENARIO.populationActuelle,
      tol: activeStudy?.householdSize || DEFAULT_DEMOGRAPHIC_SCENARIO.tol,
    };
  });
  const [demoMethod, setDemoMethod] = useState<DemographyMethod>(
    () => activeStudy?.dssState?.demographyMethod || 'geometrique'
  );
  const [historicalPoints, setHistoricalPoints] = useState<HistoricalPopulationPoint[]>(
    () =>
      activeStudy?.dssState?.historicalData || [
        { year: 1998, population: 1620 },
        { year: 2008, population: 2150 },
        { year: 2025, population: activeStudy?.targetPopulation || 2820 },
      ]
  );
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configSavedNotice, setConfigSavedNotice] = useState(false);

  // Sync demoConfig when activeStudy changes
  useEffect(() => {
    if (!activeStudy) return;
    if (activeStudy.programmingConfig) {
      setDemoConfig(activeStudy.programmingConfig);
    } else {
      setDemoConfig((prev) => ({
        ...prev,
        populationActuelle: activeStudy.targetPopulation || prev.populationActuelle,
        tol: activeStudy.householdSize || prev.tol,
      }));
    }
    setDemoMethod(activeStudy.dssState?.demographyMethod || 'geometrique');
    if (activeStudy.dssState?.historicalData?.length) {
      setHistoricalPoints(activeStudy.dssState.historicalData);
    }
  }, [activeStudy?.id, activeStudy?.targetPopulation]);

  useEffect(() => {
    if (studies.length > 0 && !selectedStudyId) {
      setSelectedStudyId(studies[0].id);
    }
  }, [studies, selectedStudyId]);

  // CRUD Modal States for Facilities (Existing & Programmed)
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingFacility, setEditingFacility] = useState<UrbanFacilityItem | null>(null);
  const [viewingFacility, setViewingFacility] = useState<UrbanFacilityItem | null>(null);
  const [deletingFacility, setDeletingFacility] = useState<UrbanFacilityItem | null>(null);
  const [inspectingRow, setInspectingRow] = useState<ProgramRowResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form Fields
  const [studyId, setStudyId] = useState('');
  const [normId, setNormId] = useState<string>('norm_aef');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<FacilityCategory>('education');
  const [standardNorm, setStandardNorm] = useState('');
  const [unitsCount, setUnitsCount] = useState('1');
  const [capacityNumeric, setCapacityNumeric] = useState('432');
  const [capacity, setCapacity] = useState('432 تلميذ');
  const [requiredAreaM2, setRequiredAreaM2] = useState('3396');
  const [providedAreaM2, setProvidedAreaM2] = useState('3500');
  const [status, setStatus] = useState<UrbanFacilityItem['status']>('existant');
  const [condition, setCondition] = useState<NonNullable<UrbanFacilityItem['condition']>>('bon');
  const [locationZone, setLocationZone] = useState('');
  const [observations, setObservations] = useState('');

  const effectiveSearch = (localSearch || globalSearch).trim().toLowerCase();

  // Facilities scoped to active study (or all if none selected)
  const studyFacilities = useMemo(
    () => facilities.filter((f) => !selectedStudyId || f.studyId === selectedStudyId),
    [facilities, selectedStudyId]
  );

  const historicalRate = useMemo(
    () => computeHistoricalGrowthRate(historicalPoints),
    [historicalPoints]
  );

  const demographyEngineResult = useMemo(() => {
    const refY = activeStudy?.dssState?.anneeReference || new Date().getFullYear();
    const horY = demoConfig.scenario === 'actuelle' ? 0 : demoConfig.horizonAnnees;
    return runDemographyEngine({
      populationActuelle: demoConfig.populationActuelle,
      tauxAccroissementPct: demoConfig.tauxAccroissementPct,
      anneeReference: refY,
      anneeCible: refY + horY,
      horizonAnnees: horY,
      methode: demoMethod,
      tailleMenage: activeStudy?.householdSize || 5.0,
      historicalData: historicalPoints,
    });
  }, [demoConfig, demoMethod, historicalPoints, activeStudy?.dssState?.anneeReference, activeStudy?.householdSize]);

  // Synchronize effective rate & method into programming engine
  const effectiveDemoConfig = useMemo<DemographicScenarioInput>(() => {
    if (demoMethod === 'historique' && historicalRate.cagrPct !== null) {
      return { ...demoConfig, tauxAccroissementPct: historicalRate.cagrPct };
    }
    return demoConfig;
  }, [demoConfig, demoMethod, historicalRate.cagrPct]);

  // Run the normative programming calculation engine live (connected to EPIC spatial diagnosis)
  const synthesis = useMemo(
    () => runUrbanProgramming(effectiveDemoConfig, studyFacilities, urbanDiagnosis),
    [effectiveDemoConfig, studyFacilities, urbanDiagnosis]
  );

  const filteredFacilities = useMemo(
    () =>
      studyFacilities.filter((f) => {
        const matchesCategory = selectedCategory === 'all' || f.category === selectedCategory;
        const matchesSearch =
          !effectiveSearch ||
          f.name.toLowerCase().includes(effectiveSearch) ||
          f.locationZone.toLowerCase().includes(effectiveSearch) ||
          f.standardNorm.toLowerCase().includes(effectiveSearch);
        return matchesCategory && matchesSearch;
      }),
    [studyFacilities, selectedCategory, effectiveSearch]
  );

  const filteredCalcRows = useMemo(
    () =>
      synthesis.rows.filter((r) => {
        const matchesSector = selectedSectorFilter === 'all' || r.sector === selectedSectorFilter;
        const matchesDeficit = !onlyDeficitsFilter || r.deficitUnits > 0 || r.surfaceNeededM2 > 0;
        const matchesSearch =
          !effectiveSearch ||
          r.nameAr.toLowerCase().includes(effectiveSearch) ||
          r.nameFr.toLowerCase().includes(effectiveSearch) ||
          r.code.toLowerCase().includes(effectiveSearch);
        return matchesSector && matchesDeficit && matchesSearch;
      }),
    [synthesis.rows, selectedSectorFilter, onlyDeficitsFilter, effectiveSearch]
  );

  // Persist demographic scenario parameters on the active UrbanStudy (shared across all modules)
  const handleSaveDemoConfig = async () => {
    if (!activeStudy || !onSaveStudy) return;
    try {
      setIsSavingConfig(true);
      await onSaveStudy({
        ...activeStudy,
        targetPopulation:
          demoMethod === 'lineaire'
            ? demographyEngineResult.populationProjetee
            : synthesis.populationReference,
        householdSize: effectiveDemoConfig.tol,
        totalDwellings: synthesis.estimatedDwellings,
        programmingConfig: effectiveDemoConfig,
        dssState: {
          ...(activeStudy.dssState || {}),
          demographyMethod: demoMethod,
          historicalData: historicalPoints,
        },
        updatedAt: new Date().toISOString().split('T')[0],
      });
      setConfigSavedNotice(true);
      setTimeout(() => setConfigSavedNotice(false), 2500);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const applyNormPresetToForm = (selectedNormId: string) => {
    setNormId(selectedNormId);
    const norm = URBAN_EQUIPMENT_NORMS.find((n) => n.id === selectedNormId);
    if (!norm) return;
    setCategory(norm.facilityCategory);
    setName(language === 'ar' ? norm.nameAr : norm.nameFr);
    setStandardNorm(`${norm.sourceCitation} — ${norm.unitCapacityLabel || ''}`);
    if (norm.unitSurfaceM2) {
      setRequiredAreaM2(String(norm.unitSurfaceM2));
      setProvidedAreaM2(String(norm.unitSurfaceM2));
    }
    if (norm.unitCapacity) {
      setCapacityNumeric(String(norm.unitCapacity));
      setCapacity(norm.unitCapacityLabel || String(norm.unitCapacity));
    }
  };

  const openAddModal = (presetStatus: UrbanFacilityItem['status'] = 'existant', presetNormId?: string) => {
    setEditingFacility(null);
    setFormError('');
    setStudyId(selectedStudyId || studies[0]?.id || 'study-001');
    setStatus(presetStatus);
    setCondition(presetStatus === 'existant' ? 'bon' : 'en_projet');
    setUnitsCount('1');
    setLocationZone('');
    setObservations('');
    if (presetNormId) {
      applyNormPresetToForm(presetNormId);
    } else {
      applyNormPresetToForm('norm_aef');
      setName('');
    }
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openAddModal('existant');
  }, [quickCreateNonce]);

  const openEditModal = (fac: UrbanFacilityItem) => {
    setEditingFacility(fac);
    setFormError('');
    setStudyId(fac.studyId);
    setNormId(fac.normId || '');
    setName(fac.name);
    setCategory(fac.category);
    setStandardNorm(fac.standardNorm);
    setUnitsCount(String(fac.unitsCount || 1));
    setCapacityNumeric(String(fac.capacityNumeric || ''));
    setCapacity(fac.capacity);
    setRequiredAreaM2(String(fac.requiredAreaM2));
    setProvidedAreaM2(String(fac.providedAreaM2));
    setStatus(fac.status);
    setCondition(fac.condition || (fac.status === 'existant' ? 'bon' : 'en_projet'));
    setLocationZone(fac.locationZone);
    setObservations(fac.observations || '');
    setIsFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const reqVal = parseFloat(requiredAreaM2);
    const provVal = parseFloat(providedAreaM2);
    const uCount = parseInt(unitsCount, 10) || 1;
    const capNum = parseFloat(capacityNumeric) || undefined;

    if (!name.trim()) {
      setFormError(msg(language, 'يرجى إدخال اسم التجهيز العمومي.', 'Veuillez saisir le nom de l’équipement.', 'Please enter facility name.'));
      return;
    }
    if (isNaN(reqVal) || reqVal <= 0) {
      setFormError(msg(language, 'المساحة النظرية المطلوبة يجب أن تكون أكبر من 0.', 'La surface requise doit être > 0.', 'Required area must be > 0.'));
      return;
    }
    if (isNaN(provVal) || provVal < 0) {
      setFormError(msg(language, 'المساحة المتوفرة/المبرمجة يجب أن تكون 0 أو أكثر.', 'La surface doit être ≥ 0.', 'Area must be >= 0.'));
      return;
    }

    const facilityToSave: UrbanFacilityItem = {
      id: editingFacility ? editingFacility.id : `fac-${Date.now()}`,
      studyId: studyId || selectedStudyId || studies[0]?.id || 'study-001',
      normId: normId || undefined,
      name: name.trim(),
      category,
      standardNorm: standardNorm.trim() || '-',
      requiredAreaM2: reqVal,
      providedAreaM2: provVal,
      unitsCount: Math.max(1, uCount),
      capacityNumeric: capNum,
      capacity: capacity.trim() || (capNum ? String(capNum) : '-'),
      status,
      condition,
      locationZone: locationZone.trim() || '-',
      observations: observations.trim() || undefined,
    };

    try {
      setIsSaving(true);
      await onSaveFacility(facilityToSave);
      setIsFormOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ التجهيز.', 'Erreur lors de la sauvegarde.', 'Failed to save facility.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleProgramNeedToDb = async (row: ProgramRowResult) => {
    if (row.unitsToCreate <= 0) return;
    const newItem: UrbanFacilityItem = {
      id: `fac-prog-${row.code}-${Date.now()}`,
      studyId: selectedStudyId || studies[0]?.id || 'study-001',
      normId: row.normId,
      category: row.facilityCategory,
      name: `${language === 'ar' ? row.nameAr : row.nameFr} (${row.unitsToCreate} ${msg(language, 'وحدة مبرمجة', 'u. programmées', 'planned')})`,
      standardNorm: `${row.normSummaryAr} | ${row.sourceCitation}`,
      requiredAreaM2: row.surfaceNeededM2 || 1000,
      providedAreaM2: row.surfaceNeededM2 || 1000,
      unitsCount: row.unitsToCreate,
      capacityNumeric: row.theoreticalCapacityTotal || undefined,
      capacity: row.theoreticalCapacityTotal ? `${row.theoreticalCapacityTotal.toLocaleString()}` : '-',
      status: 'prevu',
      condition: 'en_projet',
      locationZone: msg(language, 'موقع مقترح ضمن محيط الدراسة', 'Îlot à affecter dans le POS', 'Proposed site in POS'),
      observations: language === 'ar' ? row.observationAr : row.observationFr,
    };
    await onSaveFacility(newItem);
  };

  const handleConfirmDelete = async () => {
    if (!deletingFacility) return;
    try {
      setIsDeleting(true);
      await onDeleteFacility(deletingFacility.id);
      setDeletingFacility(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Code',
      'Secteur',
      'Equipement',
      'Source',
      'Population Ref',
      'Norme',
      'Besoin Theorique (Unites)',
      'Existant (Unites)',
      'Deficit',
      'Excedent',
      'A Creer',
      'Surface Unitaire (m2)',
      'Surface Necessaire (m2)',
      'Rayon Influence (m)',
      'Observation',
    ];
    const escape = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csvRows = [
      headers.map(escape).join(','),
      ...synthesis.rows.map((r) =>
        [
          r.code,
          sectorLabel(r.sector),
          language === 'ar' ? r.nameAr : r.nameFr,
          r.sourceCitation,
          r.populationReference,
          language === 'ar' ? r.normSummaryAr : r.normSummaryFr,
          r.theoreticalUnits,
          r.existingUnits,
          r.deficitUnits,
          r.surplusUnits,
          r.unitsToCreate,
          r.unitSurfaceM2 ?? 'Non renseigné',
          r.surfaceNeededM2,
          r.serviceRadiusMinM && r.serviceRadiusMaxM ? `${r.serviceRadiusMinM}-${r.serviceRadiusMaxM}` : 'Non renseigné',
          language === 'ar' ? r.observationAr : r.observationFr,
        ]
          .map(escape)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Programmation_Urbaine_DZ_${activeStudy?.reference || 'POS'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sectorLabel = (sec: NormSectorId) => {
    const map: Record<NormSectorId, string> = {
      enseignement: msg(language, 'التعليم والتكوين', 'Éducation & Formation', 'Education'),
      sante: msg(language, 'الصحة', 'Santé', 'Health'),
      protection_sociale: msg(language, 'الحماية الاجتماعية والطفولة', 'Protection Sociale', 'Social Care'),
      jeunesse_sport: msg(language, 'الشباب والرياضة', 'Jeunesse & Sport', 'Youth & Sport'),
      culture_tourisme: msg(language, 'الثقافة والترفيه', 'Culture & Tourisme', 'Culture'),
      culte: msg(language, 'الشؤون الدينية', 'Culte', 'Religious'),
      administration_securite: msg(language, 'الإدارة والأمن', 'Administration & Sécurité', 'Admin & Security'),
      commerce_services: msg(language, 'التجارة والخدمات', 'Commerces & Services', 'Commerce'),
      voirie_espaces_verts: msg(language, 'الطرقات والمساحات الخضراء', 'Voirie & Espaces Verts', 'Roads & Green Spaces'),
    };
    return map[sec] || sec;
  };

  const categoryLabel = (cat: FacilityCategory) => {
    const labels: Record<FacilityCategory, string> = {
      education: msg(language, 'التربية والتعليم', 'Éducation', 'Education'),
      sante: msg(language, 'الصحة والوقاية', 'Santé', 'Health'),
      administration: msg(language, 'الإدارة والأمن والثقافة', 'Administration & Culture', 'Admin & Culture'),
      culte: msg(language, 'الشؤون الدينية', 'Culte', 'Religious'),
      sport_loisir: msg(language, 'الرياضة والترفيه', 'Sport & Loisirs', 'Sports & Leisure'),
      commerce: msg(language, 'التجارة والخدمات', 'Commerce & Services', 'Commerce'),
    };
    return labels[cat] || cat;
  };

  const getCategoryIcon = (cat: FacilityCategory) => {
    switch (cat) {
      case 'education': return <School className="w-4 h-4 text-blue-600" />;
      case 'sante': return <HeartPulse className="w-4 h-4 text-rose-600" />;
      case 'administration': return <Landmark className="w-4 h-4 text-purple-600" />;
      case 'culte': return <Landmark className="w-4 h-4 text-emerald-600" />;
      case 'sport_loisir': return <Trophy className="w-4 h-4 text-amber-600" />;
      case 'commerce': return <ShoppingBag className="w-4 h-4 text-teal-600" />;
      default: return <Building2 className="w-4 h-4 text-slate-600" />;
    }
  };

  const statusBadge = (st: UrbanFacilityItem['status']) => {
    if (st === 'prevu') return <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px]">{msg(language, 'مبرمج', 'Prévu', 'Planned')}</span>;
    if (st === 'existant') return <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px]">{msg(language, 'موجود', 'Existant', 'Existing')}</span>;
    return <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold text-[10px]">{msg(language, 'إعادة تأهيل', 'À rénover', 'To Renovate')}</span>;
  };

  const scenarioLabel = (sc: ProgrammingScenarioType) => {
    const map: Record<ProgrammingScenarioType, string> = {
      actuelle: msg(language, 'الوضعية الحالية (سنة الأساس)', 'Situation actuelle', 'Current Population'),
      court_terme: msg(language, 'المدى القصير (5 سنوات)', 'Court terme (5 ans)', 'Short Term (5y)'),
      moyen_terme: msg(language, 'المدى المتوسط (10 سنوات)', 'Moyen terme (10 ans)', 'Medium Term (10y)'),
      long_terme: msg(language, 'المدى البعيد (20 سنة)', 'Long terme (20 ans)', 'Long Term (20y)'),
    };
    return map[sc];
  };

  return (
    <div className="space-y-5">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:border-none print:shadow-none">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center font-bold shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              {msg(
                language,
                'محرك البرمجة العمرانية — المرجع الجزائري (CNERU 1995 & المسيلة)',
                'Moteur de Programmation Urbaine — Référentiel Algérien (CNERU 1995 & Msila)',
                'Algerian Urban Programming Engine (CNERU 1995 & Msila)'
              )}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(
                language,
                'حساب الاحتياجات، كشف العجز والفائض، المساحات العقارية ونطاقات التأثير وفق الشبكة النظرية الوطنية للتجهيزات',
                'Calcul normatif des besoins, déficits/excédents, surfaces et rayons d’influence selon la Grille Nationale',
                'Normative needs, deficits/surpluses, land areas and service radii from national Algerian standards'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {studies.length > 0 && (
            <select
              value={selectedStudyId}
              onChange={(e) => setSelectedStudyId(e.target.value)}
              data-testid="programming-study-select"
              className="text-xs font-semibold bg-slate-50 border border-slate-200 text-slate-700 rounded-xl px-3 py-2 outline-none"
            >
              {studies.map((s) => (
                <option key={s.id} value={s.id}>{s.title} ({s.reference})</option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => openAddModal('existant')}
            data-testid="add-facility-btn"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ تجهيز موجود / مبرمج', '+ Équipement', '+ Add Facility')}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="export-programming-csv"
            className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{msg(language, 'تصدير Excel (CSV)', 'Export CSV', 'Export CSV')}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>{msg(language, 'طباعة PDF', 'Imprimer PDF', 'Print PDF')}</span>
          </button>
        </div>
      </div>

      {/* Explicit Population & Normative Basis Context Strip */}
      <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'السكان الحاليون (P₀)', 'Pop. actuelle (P₀)', 'Current Pop.')}</span>
          <strong className="font-mono text-sm">{synthesis.populationActuelle.toLocaleString()} {msg(language, 'نسمة', 'hab.', 'hab')}</strong>
        </div>
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'السكان المعتمدون في الحساب', 'Pop. de référence retenue', 'Reference Pop. Used')}</span>
          <strong className="font-mono text-sm text-sky-300" data-testid="reference-population-badge">
            {synthesis.populationReference.toLocaleString()} {msg(language, 'نسمة', 'hab.', 'hab')}
          </strong>
        </div>
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'السيناريو الزمني', 'Scénario actif', 'Scenario')}</span>
          <strong className="text-xs text-amber-300">{scenarioLabel(demoConfig.scenario)}</strong>
        </div>
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'صنف المدينة (CNERU)', 'Strate urbaine', 'City Class')}</span>
          <strong className="text-xs">{language === 'ar' ? synthesis.appliedCityClass.labelAr.split(':')[0] : synthesis.appliedCityClass.labelFr.split(':')[0]}</strong>
        </div>
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'عدد المساكن المقدّر (TOL)', 'Logements estimés', 'Est. Dwellings')}</span>
          <strong className="font-mono text-sm">{synthesis.estimatedDwellings.toLocaleString()} ({demoConfig.tol})</strong>
        </div>
        <div>
          <span className="text-[10px] text-slate-400 block">{msg(language, 'المرجع المفعل عند التعارض', 'Source prioritaire', 'Active Source')}</span>
          <strong className="text-xs text-emerald-300">
            {demoConfig.preferredSource === 'cneru_1995' ? 'CNERU 1995' : msg(language, 'مقرر المسيلة 2020', 'Cours Msila 2020', 'Msila 2020')}
          </strong>
        </div>
      </div>

      {/* EPIC GeoAI Spatial Diagnosis & Data Quality Gate Banner */}
      {urbanDiagnosis && dataLayer && (
        <div
          data-testid="epic-programming-diagnosis-card"
          className="bg-white rounded-2xl border border-blue-200/80 p-4 shadow-xs space-y-3"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-600 shrink-0" />
              <div>
                <h2 className="text-xs font-bold text-slate-900">
                  {msg(
                    language,
                    'التشخيص الحضري المكاني وبوابة جودة البيانات (EPIC Lab GeoAI → Programmation Urbaine)',
                    'Diagnostic Spatial Urbain & Contrôle Qualité (EPIC Lab GeoAI → Programmation)',
                    'EPIC Spatial Diagnosis & Quality Gate'
                  )}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {language === 'ar' ? urbanDiagnosis.populationSpatialContextAr : urbanDiagnosis.populationSpatialContextFr}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {epicHandoff && (
                <span
                  data-testid="epic-handoff-received-badge"
                  className="px-2.5 py-1 rounded-lg font-mono font-bold bg-indigo-50 border border-indigo-200 text-indigo-800"
                >
                  {msg(language, 'مستورد من EPIC:', 'Reçu d’EPIC :', 'From EPIC:')} {epicHandoff.cellsCount}×{epicHandoff.cellSizeM}m
                </span>
              )}
              <span
                className={`px-2.5 py-1 rounded-lg font-mono font-bold border ${
                  (epicHandoff?.completenessScorePct ?? dataLayer.validated.completenessScorePct) >= 80
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {msg(language, 'اكتمال البيانات:', 'Complétude :', 'Completeness:')}{' '}
                {epicHandoff?.completenessScorePct ?? dataLayer.validated.completenessScorePct}%
              </span>
              {epicAnalysis?.model.validation && (
                <span className="px-2.5 py-1 rounded-lg font-mono font-bold bg-blue-50 border border-blue-200 text-blue-800">
                  RF Acc {Math.round(epicAnalysis.model.validation.accuracy * 100)}% &middot; κ {epicAnalysis.model.validation.kappa.toFixed(2)}
                </span>
              )}
              {onOpenEpicAnalysis && (
                <button
                  type="button"
                  onClick={onOpenEpicAnalysis}
                  className="px-2.5 py-1 rounded-lg font-bold bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  {msg(language, 'تحديث في EPIC', 'Ouvrir EPIC')}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'شدة البناء (High)', 'Densité Haute (RF)', 'High Built Share')}</div>
              <strong className="font-mono text-slate-900">{Math.round(urbanDiagnosis.builtUpIntensityShares.High * 100)}%</strong>
            </div>
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'تغطية المباني (CES)', 'Couverture bâtie', 'Coverage Ratio')}</div>
              <strong className="font-mono text-slate-900">{urbanDiagnosis.meanCoverageRatioPct}%</strong>
            </div>
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'كثافة الطرق', 'Densité voirie', 'Road Density')}</div>
              <strong className="font-mono text-slate-900">{urbanDiagnosis.roadDensityKmKm2} km/km²</strong>
            </div>
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'بُعد المدرسة (متوسط)', 'Dist. école moy.', 'Mean School Dist.')}</div>
              <strong className="font-mono text-slate-900">{urbanDiagnosis.meanDistSchoolM} m</strong>
            </div>
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'بُعد الصحة (متوسط)', 'Dist. santé moy.', 'Mean Health Dist.')}</div>
              <strong className="font-mono text-slate-900">{urbanDiagnosis.meanDistHealthM} m</strong>
            </div>
            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
              <div className="text-slate-400">{msg(language, 'تغطية الخدمات ≤1كم', 'Couv. services ≤1km', 'Service Cov.')}</div>
              <strong className="font-mono text-blue-700">{urbanDiagnosis.servicesCoveragePct}%</strong>
            </div>
          </div>

          {(urbanDiagnosis.priorityAlertsAr.length > 0 || urbanDiagnosis.missingBuildingsFlagCells > 0) && (
            <div className="flex flex-wrap gap-2 text-[11px]">
              {(language === 'ar' ? urbanDiagnosis.priorityAlertsAr : urbanDiagnosis.priorityAlertsFr).map((al, i) => (
                <div key={i} className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                  {al}
                </div>
              ))}
              {urbanDiagnosis.missingBuildingsFlagCells > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 font-semibold">
                  {msg(
                    language,
                    `تنبيه جودة: ${urbanDiagnosis.missingBuildingsFlagCells} خلايا بطرقات دون بنايات (possible_missing_buildings)`,
                    `Qualité : ${urbanDiagnosis.missingBuildingsFlagCells} cellules avec voirie sans bâtiment`,
                    `${urbanDiagnosis.missingBuildingsFlagCells} cells flagged possible_missing_buildings`
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Special Warning for > 350,000 hab */}
      {synthesis.appliedCityClass.isSpecialCase && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>{msg(language, 'تنبيه مرجعي (CNERU ص6):', 'Avertissement CNERU (p.6) :', 'CNERU Note (p.6):')}</strong>{' '}
            {msg(
              language,
              'تجاوز السكان 350,000 نسمة يمثل حالة خاصة تتطلب إعداد شبكة تجهيزات خاصة بالمدينة؛ تم اعتماد معاملات الصنف الخامس (250–350 ألف) كمرجع تقني استرشادي.',
              'Au-delà de 350 000 hab., la grille CNERU signale un cas particulier nécessitant une grille spécifique à la ville (ratios de la Cat. 5 utilisés à titre indicatif).',
              'Above 350,000 inhabitants requires a city-specific grid per CNERU p.6.'
            )}
          </div>
        </div>
      )}

      {/* Navigation Tabs covering all 9 sections */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs print:hidden">
        {[
          { id: 'calculation' as const, icon: Calculator, label: msg(language, '5-7. الحساب الآلي والعجز والبرنامج المقترح', '5-7. Calculs, Déficits & Programme', '5-7. Calculations & Program') },
          { id: 'demographics' as const, icon: Users, label: msg(language, '1-2. البيانات الديموغرافية ومعايير البرمجة', '1-2. Démographie & Paramètres', '1-2. Demographics & Settings') },
          { id: 'existing' as const, icon: Building2, label: msg(language, `4. التجهيزات الموجودة (${studyFacilities.length})`, `4. Inventaire Existant (${studyFacilities.length})`, `4. Existing (${studyFacilities.length})`) },
          { id: 'standards' as const, icon: BookOpen, label: msg(language, `3. المرجع الوطني والتعارضات (${NORMATIVE_CONFLICTS.length})`, `3. Référentiel & Conflits (${NORMATIVE_CONFLICTS.length})`, `3. Norms & Conflicts`) },
          { id: 'synthesis' as const, icon: TrendingUp, label: msg(language, '8-9. جداول التلخيص والموازنة', '8-9. Synthèse & Bilan', '8-9. Synthesis & Export') },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              data-testid={`prog-tab-${tab.id}`}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                active ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ============================================================
          SECTION 1 & 2 : DEMOGRAPHICS & PROGRAMMING PARAMETERS
         ============================================================ */}
      {activeSection === 'demographics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Section 1: Données démographiques */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  {msg(language, '1. المعطيات الديموغرافية وإسقاط السكان', '1. Données Démographiques & Projection', '1. Demographic Projection')}
                </h2>
              </div>
              <span className="text-[10px] font-mono bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-bold">
                P(t) = P₀ × (1 + r)ᵗ
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'عدد السكان الحالي P₀ (نسمة)', 'Population actuelle P₀ (hab.)', 'Current Population')}
                </label>
                <input
                  type="number"
                  min="0"
                  data-testid="input-pop-actuelle"
                  value={demoConfig.populationActuelle}
                  onChange={(e) => setDemoConfig({ ...demoConfig, populationActuelle: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'معدل النمو السنوي (%)', 'Taux d’accroissement (%)', 'Growth Rate (%)')}
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="20"
                  data-testid="input-growth-rate"
                  value={demoConfig.tauxAccroissementPct}
                  onChange={(e) => setDemoConfig({ ...demoConfig, tauxAccroissementPct: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'سيناريو البرمجة', 'Scénario de programmation', 'Programming Scenario')}
                </label>
                <select
                  data-testid="select-scenario"
                  value={demoConfig.scenario}
                  onChange={(e) => {
                    const sc = e.target.value as ProgrammingScenarioType;
                    const defaultYears = sc === 'actuelle' ? 0 : sc === 'court_terme' ? 5 : sc === 'moyen_terme' ? 10 : 20;
                    setDemoConfig({ ...demoConfig, scenario: sc, horizonAnnees: defaultYears });
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-semibold"
                >
                  <option value="actuelle">{scenarioLabel('actuelle')}</option>
                  <option value="court_terme">{scenarioLabel('court_terme')}</option>
                  <option value="moyen_terme">{scenarioLabel('moyen_terme')}</option>
                  <option value="long_terme">{scenarioLabel('long_terme')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'أفق الدراسة (سنوات)', 'Horizon (années)', 'Horizon (years)')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  disabled={demoConfig.scenario === 'actuelle'}
                  value={demoConfig.scenario === 'actuelle' ? 0 : demoConfig.horizonAnnees}
                  onChange={(e) => setDemoConfig({ ...demoConfig, horizonAnnees: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'منهجية الإسقاط الديموغرافي', 'Méthode de projection', 'Projection Method')}
                </label>
                <select
                  data-testid="select-demo-method"
                  value={demoMethod}
                  onChange={(e) => setDemoMethod(e.target.value as DemographyMethod)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-semibold"
                >
                  <option value="geometrique">{msg(language, 'هندسي: P0 × (1 + r)^t', 'Géométrique : P0 × (1 + r)^t', 'Geometric')}</option>
                  <option value="lineaire">{msg(language, 'خطي: P0 + (r% × P0) × t', 'Linéaire : P0 + r × t', 'Linear')}</option>
                  <option value="historique">{msg(language, 'استقراء تاريخي (تعداد RGPH)', 'Historique (taux CAGR RGPH)', 'Historical Trend')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'معدل شغل المسكن TOL (CNERU = 7.35)', 'T.O.L (CNERU = 7.35)', 'Occupancy TOL')}
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="1"
                  max="15"
                  value={demoConfig.tol}
                  onChange={(e) => setDemoConfig({ ...demoConfig, tol: Number(e.target.value) || 7.35 })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                />
              </div>
            </div>

            {demoMethod === 'historique' && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <strong className="text-slate-800">{msg(language, 'سلسلة التعداد التاريخي (RGPH)', 'Série historique (RGPH)', 'Historical Census Series')}</strong>
                  <button
                    type="button"
                    onClick={() =>
                      setHistoricalPoints([...historicalPoints, { year: new Date().getFullYear(), population: demoConfig.populationActuelle }])
                    }
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    +{msg(language, 'سنة تعداد', 'Ajouter année', 'Add year')}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {historicalPoints.map((pt, i) => (
                    <div key={i} className="flex gap-1">
                      <input
                        type="number"
                        value={pt.year}
                        onChange={(e) =>
                          setHistoricalPoints(historicalPoints.map((x, idx) => (idx === i ? { ...x, year: Number(e.target.value) || 2000 } : x)))
                        }
                        className="w-16 px-1.5 py-1 border border-slate-200 rounded font-mono text-[11px]"
                      />
                      <input
                        type="number"
                        value={pt.population}
                        onChange={(e) =>
                          setHistoricalPoints(historicalPoints.map((x, idx) => (idx === i ? { ...x, population: Number(e.target.value) || 0 } : x)))
                        }
                        className="w-full px-1.5 py-1 border border-slate-200 rounded font-mono text-[11px]"
                      />
                    </div>
                  ))}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  {historicalRate.note} {historicalRate.cagrPct !== null ? `→ TCAM = ${historicalRate.cagrPct}%` : ''}
                </div>
              </div>
            )}

            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl text-xs space-y-1.5">
              <div className="font-bold text-blue-900">{msg(language, 'معادلة السكان والنتائج المحسوبة:', 'Formule démographique appliquée :', 'Applied Demographic Equation:')}</div>
              <div className="font-mono text-blue-800">{demographyEngineResult.formule}</div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-blue-200/70 text-[11px]">
                {demographyEngineResult.scenariosComparatifs.map((sc) => (
                  <div key={sc.id} className="p-2 bg-white rounded-lg border border-blue-100">
                    <div className="font-semibold text-slate-600">{language === 'ar' ? sc.labelAr : sc.labelFr}</div>
                    <div className="font-mono font-bold text-slate-900">{sc.populationProjetee.toLocaleString()} hab</div>
                    <div className="font-mono text-[10px] text-slate-500">r = {sc.tauxAccroissementPct}%</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 2: Paramètres de programmation */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  {msg(language, '2. معايير وخيارات البرمجة المرجعية', '2. Paramètres Normatifs de Programmation', '2. Normative Parameters')}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'المرجع المعتمد عند التعارض', 'Source normative prioritaire', 'Preferred Source')}
                </label>
                <select
                  data-testid="select-preferred-source"
                  value={demoConfig.preferredSource}
                  onChange={(e) => setDemoConfig({ ...demoConfig, preferredSource: e.target.value as NormSourceId })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-semibold"
                >
                  <option value="cneru_1995">{msg(language, 'الشبكة النظرية الوطنية CNERU 1995 (موصى به)', 'Grille Nationale CNERU 1995 (Recommandé)', 'CNERU 1995 (Recommended)')}</option>
                  <option value="msila_2020">{msg(language, 'مقرر معايير التجهيزات المسيلة 2020', 'Cours Msila (Draf El Abidi 2020)', 'Cours Msila 2020')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'صنف المدينة (Strate CNERU)', 'Catégorie de ville', 'City Stratum')}
                </label>
                <select
                  value={demoConfig.cityClassOverride}
                  onChange={(e) => setDemoConfig({ ...demoConfig, cityClassOverride: e.target.value as CitySizeClassId | 'auto' })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-semibold"
                >
                  <option value="auto">
                    {msg(language, 'تلقائي حسب السكان', 'Automatique selon population', 'Auto by population')} ({synthesis.detectedCityClass.labelFr.split(':')[0]})
                  </option>
                  {CNERU_CITY_CLASSES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {language === 'ar' ? c.labelAr : c.labelFr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'صنف المدرسة الابتدائية (A.E.F)', 'Typologie École Primaire (A.E.F)', 'Primary School Typology')}
                </label>
                <select
                  value={demoConfig.aefTypology}
                  onChange={(e) => setDemoConfig({ ...demoConfig, aefTypology: e.target.value as AefTypologyChoice })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
                >
                  <option value="auto">{msg(language, 'تلقائي حسب عدد التلاميذ', 'Auto selon effectif', 'Auto')}</option>
                  {Object.entries(CNERU_AEF_TYPOLOGIES).map(([k, v]) => (
                    <option key={k} value={k}>{language === 'ar' ? v.labelAr : v.labelFr}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {msg(language, 'قاعدة المتوسطة (E.F / CEM)', 'Base Collège (CEM / E.F)', 'CEM Base')}
                </label>
                <select
                  value={demoConfig.cemBase}
                  onChange={(e) => setDemoConfig({ ...demoConfig, cemBase: e.target.value as CemBaseChoice })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
                >
                  <option value="auto">{msg(language, 'تلقائي حسب عدد التلاميذ', 'Auto selon effectif', 'Auto')}</option>
                  {Object.entries(CNERU_CEM_BASES).map(([k, v]) => (
                    <option key={k} value={k}>{language === 'ar' ? v.labelAr : v.labelFr}</option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={demoConfig.includeOutsideProgram}
                onChange={(e) => setDemoConfig({ ...demoConfig, includeOutsideProgram: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>
                {msg(
                  language,
                  'إدراج التجهيزات المصنفة «خارج عن البرنامج» (مستوى البلدية/الولاية)',
                  'Inclure les équipements classés « Hors programme » (niveau ville/wilaya)',
                  'Include "Outside Program" city-level facilities'
                )}
              </span>
            </label>

            {onSaveStudy && activeStudy && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                {configSavedNotice ? (
                  <span className="text-xs font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle className="w-4 h-4" />
                    {msg(language, 'تم حفظ إعدادات السيناريو في الدراسة!', 'Paramètres enregistrés dans l’étude !', 'Saved to study!')}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    {msg(language, 'تُحفظ الإعدادات تلقائياً في قاعدة الدراسة عند النقر.', 'Enregistrer ces hypothèses dans le dossier POS.', 'Persist scenario in study DB.')}
                  </span>
                )}
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleSaveDemoConfig}
                  data-testid="save-demo-config-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-60"
                >
                  {isSavingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{msg(language, 'حفظ الفرضيات في الدراسة', 'Sauvegarder paramètres', 'Save Parameters')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          SECTION 3 : STANDARDS CATALOG & CONFLICT RESOLUTION
         ============================================================ */}
      {activeSection === 'standards' && (
        <div className="space-y-6">
          {/* Conflicts Panel */}
          <div className="bg-white rounded-2xl border border-amber-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-100 pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {msg(language, 'التعارضات المرصودة بين الوثائق المرجعية وكيفية معالجتها', 'Conflits détectés entre les documents de référence', 'Inter-Document Normative Conflicts')}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {msg(language, 'مقارنة شفافة بين الشبكة النظرية الوطنية (CNERU 1995) ومقرر معهد التسيير بالمسيلة (2020/2021)', 'Comparaison transparente CNERU 1995 vs Cours Msila 2020/2021', 'CNERU 1995 vs Cours Msila 2020/2021 comparison')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDemoConfig({ ...demoConfig, preferredSource: 'cneru_1995' })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    demoConfig.preferredSource === 'cneru_1995' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  CNERU 1995
                </button>
                <button
                  type="button"
                  onClick={() => setDemoConfig({ ...demoConfig, preferredSource: 'msila_2020' })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    demoConfig.preferredSource === 'msila_2020' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {msg(language, 'مقرر المسيلة', 'Cours Msila', 'Msila 2020')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {NORMATIVE_CONFLICTS.map((c) => (
                <div key={c.id} className="p-4 rounded-xl bg-amber-50/40 border border-amber-200/80 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <strong className="text-slate-900">{language === 'ar' ? c.equipmentNameAr : c.equipmentNameFr}</strong>
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">
                      {msg(language, 'الموصى به: CNERU 1995', 'Recommandé : CNERU 1995', 'Rec: CNERU 1995')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="font-bold text-blue-700">CNERU 1995 ({c.cneruSource}):</span>{' '}
                      <span className="text-slate-700">{language === 'ar' ? c.cneruValueAr : c.cneruValueFr}</span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <span className="font-bold text-purple-700">{msg(language, 'المسيلة', 'Msila', 'Msila')} ({c.msilaSource}):</span>{' '}
                      <span className="text-slate-700">{language === 'ar' ? c.msilaValueAr : c.msilaValueFr}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {language === 'ar' ? c.explanationAr : c.explanationFr}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Complete Reference Grid Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {msg(language, '3. جدول المعايير التعميرية المعتمدة من الوثائق', '3. Catalogue complet des normes de référence', '3. Official Reference Standards Grid')}
              </h3>
              <span className="text-xs text-slate-500">{URBAN_EQUIPMENT_NORMS.length} {msg(language, 'تجهيز مرجعي', 'équipements normés', 'normed types')}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3">{msg(language, 'الرمز والقطاع', 'Code / Secteur', 'Code')}</th>
                    <th className="p-3">{msg(language, 'التجهيز', 'Équipement', 'Equipment')}</th>
                    <th className="p-3">{msg(language, 'الفئة المستهدفة', 'Cible', 'Target')}</th>
                    <th className="p-3">{msg(language, 'العتبة / السعة', 'Seuil / Capacité', 'Threshold / Cap')}</th>
                    <th className="p-3">{msg(language, 'المساحة (م²)', 'Surface (m²)', 'Area (m²)')}</th>
                    <th className="p-3">{msg(language, 'نطاق التأثير', 'Rayon', 'Radius')}</th>
                    <th className="p-3">{msg(language, 'المصدر المرجعي', 'Source', 'Source')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {URBAN_EQUIPMENT_NORMS.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50/60">
                      <td className="p-3">
                        <span className="font-mono font-bold text-blue-700 block">{n.code}</span>
                        <span className="text-[10px] text-slate-500">{sectorLabel(n.sector)}</span>
                      </td>
                      <td className="p-3 font-bold text-slate-900">{language === 'ar' ? n.nameAr : n.nameFr}</td>
                      <td className="p-3 text-slate-600">{language === 'ar' ? n.targetGroupAr : n.targetGroupFr}</td>
                      <td className="p-3 text-slate-700 text-[11px]">
                        {n.thresholdHab ? `${msg(language, 'عتبة', 'Seuil', 'Min')}: ${n.thresholdHab.toLocaleString()} | ` : ''}
                        {n.unitCapacityLabel || msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'Not specified')}
                      </td>
                      <td className="p-3 font-mono font-semibold text-slate-800">
                        {n.unitSurfaceM2 ? `${n.unitSurfaceM2.toLocaleString()} m²` : msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')}
                      </td>
                      <td className="p-3 font-mono text-slate-600">
                        {n.serviceRadiusMinM && n.serviceRadiusMaxM
                          ? `${n.serviceRadiusMinM}–${n.serviceRadiusMaxM} m`
                          : msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')}
                      </td>
                      <td className="p-3 text-[11px] text-slate-600">{n.sourceCitation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          SECTION 4 : EXISTING & PROGRAMMED FACILITIES INVENTORY (CRUD)
         ============================================================ */}
      {activeSection === 'existing' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all', label: msg(language, 'كافة القطاعات', 'Tous secteurs', 'All') },
                { id: 'education', label: categoryLabel('education') },
                { id: 'sante', label: categoryLabel('sante') },
                { id: 'administration', label: categoryLabel('administration') },
                { id: 'culte', label: categoryLabel('culte') },
                { id: 'sport_loisir', label: categoryLabel('sport_loisir') },
                { id: 'commerce', label: categoryLabel('commerce') },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    selectedCategory === tab.id ? 'bg-blue-600 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder={msg(language, 'بحث في الجرد...', 'Rechercher...', 'Search inventory...')}
                className="w-full ps-8 pe-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3">{msg(language, 'القطاع', 'Secteur', 'Sector')}</th>
                    <th className="p-3">{msg(language, 'اسم التجهيز', 'Désignation', 'Facility')}</th>
                    <th className="p-3">{msg(language, 'العدد', 'Nb', 'Units')}</th>
                    <th className="p-3">{msg(language, 'الطاقة الاستيعابية', 'Capacité', 'Capacity')}</th>
                    <th className="p-3">{msg(language, 'المساحة (م²)', 'Surface (m²)', 'Area (m²)')}</th>
                    <th className="p-3">{msg(language, 'الموقع', 'Localisation', 'Location')}</th>
                    <th className="p-3 text-center">{msg(language, 'الحالة', 'Statut', 'Status')}</th>
                    <th className="p-3 text-center">{msg(language, 'إجراءات', 'Actions', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFacilities.map((fac) => (
                    <tr key={fac.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          {getCategoryIcon(fac.category)}
                          <span className="font-semibold text-slate-700">{categoryLabel(fac.category)}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{fac.name}</div>
                        {fac.observations && <div className="text-[10px] text-slate-500">{fac.observations}</div>}
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-800">{fac.unitsCount || 1}</td>
                      <td className="p-3 text-slate-700">{fac.capacity}</td>
                      <td className="p-3 font-mono font-bold text-blue-700">{fac.providedAreaM2.toLocaleString()} m²</td>
                      <td className="p-3 text-slate-600">{fac.locationZone}</td>
                      <td className="p-3 text-center">{statusBadge(fac.status)}</td>
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1">
                          <button type="button" onClick={() => setViewingFacility(fac)} className="p-1.5 hover:bg-blue-50 text-slate-500 hover:text-blue-600 rounded-lg" title={msg(language, 'عرض', 'Voir', 'View')}>
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => openEditModal(fac)} className="p-1.5 hover:bg-amber-50 text-slate-500 hover:text-amber-600 rounded-lg" title={msg(language, 'تعديل', 'Modifier', 'Edit')}>
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => setDeletingFacility(fac)} className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded-lg" title={msg(language, 'حذف', 'Supprimer', 'Delete')}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredFacilities.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        {msg(language, 'لا توجد تجهيزات مسجلة. أضف تجهيزاً موجوداً للمقارنة.', 'Aucun équipement enregistré.', 'No facilities found.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          SECTION 5, 6 & 7 : AUTOMATIC CALCULATION, DEFICIT/SURPLUS & PROPOSED PROGRAM
         ============================================================ */}
      {activeSection === 'calculation' && (
        <div className="space-y-5">
          {/* KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold text-slate-400">{msg(language, 'الاحتياج النظري الإجمالي', 'Besoins théoriques', 'Theoretical Units')}</div>
              <div className="text-2xl font-black text-slate-900 mt-1" data-testid="kpi-theoretical-units">{synthesis.totals.theoreticalUnits}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold text-slate-400">{msg(language, 'الموجود الفعلي', 'Existants', 'Existing Units')}</div>
              <div className="text-2xl font-black text-emerald-600 mt-1" data-testid="kpi-existing-units">{synthesis.totals.existingUnits}</div>
            </div>
            <div className="bg-white rounded-2xl border border-rose-200 bg-rose-50/30 p-4 shadow-xs">
              <div className="text-[11px] font-bold text-rose-600">{msg(language, 'العجز (وحدات للإنشاء)', 'Déficit (à créer)', 'Deficit (To Create)')}</div>
              <div className="text-2xl font-black text-rose-700 mt-1" data-testid="kpi-deficit-units">{synthesis.totals.deficitUnits}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="text-[11px] font-bold text-slate-400">{msg(language, 'الفائض', 'Excédent', 'Surplus')}</div>
              <div className="text-2xl font-black text-teal-600 mt-1">{synthesis.totals.surplusUnits}</div>
            </div>
            <div className="bg-white rounded-2xl border border-blue-200 bg-blue-50/30 p-4 shadow-xs col-span-2">
              <div className="text-[11px] font-bold text-blue-700">{msg(language, 'المساحة العقارية الإجمالية المطلوبة للعجز', 'Surface foncière nette à programmer', 'Total Land Surface Needed')}</div>
              <div className="text-2xl font-black text-blue-800 mt-1 font-mono" data-testid="kpi-surface-needed">
                {synthesis.totals.totalSurfaceNeededHa} ha ({synthesis.totals.totalSurfaceNeededM2.toLocaleString()} m²)
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedSectorFilter}
                onChange={(e) => setSelectedSectorFilter(e.target.value as 'all' | NormSectorId)}
                className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 outline-none"
              >
                <option value="all">{msg(language, 'جميع القطاعات (9 قطاعات)', 'Tous les secteurs (9)', 'All Sectors')}</option>
                {(['enseignement', 'protection_sociale', 'sante', 'jeunesse_sport', 'culture_tourisme', 'culte', 'administration_securite', 'commerce_services', 'voirie_espaces_verts'] as NormSectorId[]).map((s) => (
                  <option key={s} value={s}>{sectorLabel(s)}</option>
                ))}
              </select>

              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyDeficitsFilter}
                  onChange={(e) => setOnlyDeficitsFilter(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>{msg(language, 'إظهار العجز والبرنامج المقترح فقط', 'Afficher uniquement les déficits / à créer', 'Show deficits only')}</span>
              </label>
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder={msg(language, 'بحث في جدول البرمجة...', 'Rechercher équipement...', 'Search table...')}
                className="w-full ps-8 pe-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Calculation Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs" data-testid="programming-calc-table">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-3">{msg(language, 'التجهيز', 'Équipement', 'Facility')}</th>
                    <th className="p-3">{msg(language, 'السكان المرجعي', 'Pop. réf.', 'Ref Pop')}</th>
                    <th className="p-3">{msg(language, 'المعيار المطبق', 'Norme', 'Norm')}</th>
                    <th className="p-3 text-center">{msg(language, 'الاحتياج النظري', 'Besoin théo.', 'Theoretical')}</th>
                    <th className="p-3 text-center">{msg(language, 'الموجود', 'Existant', 'Existing')}</th>
                    <th className="p-3 text-center">{msg(language, 'العجز', 'Déficit', 'Deficit')}</th>
                    <th className="p-3 text-center">{msg(language, 'الفائض', 'Excédent', 'Surplus')}</th>
                    <th className="p-3 text-center">{msg(language, 'للإنشاء', 'À créer', 'To Create')}</th>
                    <th className="p-3">{msg(language, 'المساحة المطلوبة', 'Surface néc.', 'Area Needed')}</th>
                    <th className="p-3">{msg(language, 'نطاق التأثير', 'Rayon', 'Radius')}</th>
                    <th className="p-3">{msg(language, 'ملاحظة', 'Observation', 'Observation')}</th>
                    <th className="p-3 text-center print:hidden">{msg(language, 'تفسير / إدراج', 'Détails', 'Inspect')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCalcRows.map((row) => (
                    <tr key={row.normId} className={`hover:bg-slate-50/80 transition-colors ${row.deficitUnits > 0 ? 'bg-rose-50/15' : ''}`}>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{language === 'ar' ? row.nameAr : row.nameFr}</span>
                          {row.hasConflict && (
                            <span title={msg(language, 'تعارض مرجعي موثق', 'Conflit documentaire signalé', 'Conflict documented')}>
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">{row.code} &middot; {sectorLabel(row.sector)}</span>
                      </td>
                      <td className="p-3 font-mono text-slate-700">{row.populationReference.toLocaleString()}</td>
                      <td className="p-3 text-[11px] text-slate-700">{language === 'ar' ? row.normSummaryAr : row.normSummaryFr}</td>
                      <td className="p-3 text-center font-mono font-bold text-slate-900">
                        {row.theoreticalUnits}
                        {row.theoreticalCapacityTotal ? (
                          <div className="text-[10px] text-slate-400 font-normal">{row.theoreticalCapacityTotal.toLocaleString()}</div>
                        ) : null}
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-emerald-700">
                        {row.existingUnits}
                        {row.existingCapacityTotal > 0 ? (
                          <div className="text-[10px] text-emerald-600 font-normal">{row.existingCapacityTotal.toLocaleString()}</div>
                        ) : null}
                      </td>
                      <td className="p-3 text-center font-mono font-black text-rose-700">
                        {row.deficitUnits > 0 ? row.deficitUnits : '0'}
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-teal-700">
                        {row.surplusUnits > 0 ? row.surplusUnits : '0'}
                      </td>
                      <td className="p-3 text-center">
                        {row.unitsToCreate > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white font-mono font-bold text-[11px]">
                            +{row.unitsToCreate}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono">0</span>
                        )}
                      </td>
                      <td className="p-3 font-mono font-bold text-blue-800">
                        {row.surfaceNeededM2 > 0
                          ? `${row.surfaceNeededM2.toLocaleString()} m²`
                          : row.unitSurfaceM2 === null && row.unitsToCreate > 0
                          ? msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')
                          : '0 m²'}
                      </td>
                      <td className="p-3 font-mono text-[11px] text-slate-600">
                        {row.serviceRadiusMinM && row.serviceRadiusMaxM
                          ? `${row.serviceRadiusMinM}–${row.serviceRadiusMaxM} m`
                          : msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')}
                      </td>
                      <td className="p-3 text-[11px] text-slate-600 max-w-[240px]">
                        <div>{language === 'ar' ? row.observationAr : row.observationFr}</div>
                        {row.spatialPriority && row.deficitUnits > 0 && (
                          <div className="mt-1 flex items-center gap-1 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                row.spatialPriority === 'haute'
                                  ? 'bg-rose-100 text-rose-800'
                                  : row.spatialPriority === 'moyenne'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {row.spatialPriority === 'haute'
                                ? msg(language, 'أولوية مكانية قصوى', 'Priorité spatiale HAUTE', 'High Spatial Priority')
                                : row.spatialPriority === 'moyenne'
                                ? msg(language, 'أولوية مكانية متوسطة', 'Priorité MOYENNE', 'Med Priority')
                                : msg(language, 'أولوية عادية', 'Normale', 'Normal')}
                            </span>
                            {row.spatialPriority === 'haute' && (
                              <span className="text-[10px] text-rose-700">
                                {language === 'ar' ? row.spatialDiagnosisNoteAr : row.spatialDiagnosisNoteFr}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3 print:hidden">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectingRow(row)}
                            data-testid={`inspect-formula-${row.code}`}
                            className="p-1.5 hover:bg-blue-50 text-blue-600 rounded-lg"
                            title={msg(language, 'تفسير الحساب والمعادلة', 'Expliquer le calcul', 'Explain formula')}
                          >
                            <Info className="w-4 h-4" />
                          </button>
                          {row.unitsToCreate > 0 && (
                            <button
                              type="button"
                              onClick={() => handleProgramNeedToDb(row)}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[10px] font-bold"
                              title={msg(language, 'إدراج في جدول التجهيزات المبرمجة', 'Ajouter au programme', 'Add to Planned')}
                            >
                              +{msg(language, 'إدراج', 'Ajouter', 'Add')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 7: Programme Proposé */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>{msg(language, '7. البرنامج المقترح للإنجاز (التجهيزات اللازم إنشاؤها)', '7. Programme d’Équipements Proposé', '7. Proposed Facilities Program')}</span>
              </h3>
              <span className="text-xs font-mono font-bold text-blue-700">
                {synthesis.proposedProgramRows.length} {msg(language, 'صنف مبرمج', 'types à créer', 'types')} &middot; {synthesis.totals.totalSurfaceNeededM2.toLocaleString()} m²
              </span>
            </div>

            {synthesis.proposedProgramRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl">
                {msg(language, 'لا يوجد عجز حالياً بناءً على عدد السكان والجرد المسجل.', 'Aucun déficit détecté selon les paramètres actuels.', 'No deficits detected.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {synthesis.proposedProgramRows.map((p) => (
                  <div key={p.normId} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2 text-xs">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold text-blue-700">{p.code}</span>
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px]">
                          +{p.unitsToCreate} {msg(language, 'وحدة', 'unité(s)', 'unit(s)')}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 mt-1">{language === 'ar' ? p.nameAr : p.nameFr}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{p.sourceCitation}</div>
                      {p.spatialPriority === 'haute' && (
                        <div className="mt-1.5 px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[10px] font-semibold text-rose-800">
                          {language === 'ar' ? p.spatialDiagnosisNoteAr : p.spatialDiagnosisNoteFr}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[11px]">
                      <span className="font-mono font-bold text-blue-800">
                        {p.surfaceNeededM2 > 0 ? `${p.surfaceNeededM2.toLocaleString()} m²` : msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')}
                      </span>
                      {p.serviceRadiusMinM && p.serviceRadiusMaxM && (
                        <span className="text-slate-500 font-mono">R: {p.serviceRadiusMinM}–{p.serviceRadiusMaxM} m</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          SECTION 8 & 9 : SYNTHESIS TABLES & CNERU SPATIAL BALANCE
         ============================================================ */}
      {activeSection === 'synthesis' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Global Synthesis Table by Sector */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">
                  {msg(language, '8. جدول التلخيص حسب القطاعات (CNERU)', '8. Synthèse par secteur', '8. Summary by Sector')}
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">{msg(language, 'القطاع', 'Secteur', 'Sector')}</th>
                      <th className="p-3 text-center">{msg(language, 'النظري', 'Théo.', 'Theo.')}</th>
                      <th className="p-3 text-center">{msg(language, 'الموجود', 'Exist.', 'Exist.')}</th>
                      <th className="p-3 text-center">{msg(language, 'العجز', 'Déficit', 'Deficit')}</th>
                      <th className="p-3">{msg(language, 'المساحة المطلوبة (م²)', 'Surface (m²)', 'Area (m²)')}</th>
                      <th className="p-3 text-center">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {synthesis.sectorSummary.map((s) => (
                      <tr key={s.sector}>
                        <td className="p-3 font-bold text-slate-800">{sectorLabel(s.sector)}</td>
                        <td className="p-3 text-center font-mono">{s.theoreticalUnits}</td>
                        <td className="p-3 text-center font-mono text-emerald-700">{s.existingUnits}</td>
                        <td className="p-3 text-center font-mono font-bold text-rose-700">{s.deficitUnits}</td>
                        <td className="p-3 font-mono font-bold text-blue-700">{s.surfaceNeededM2.toLocaleString()} m²</td>
                        <td className="p-3 text-center font-mono text-slate-600">{s.sharePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* CNERU Global Land Balance Check */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                {msg(language, 'المؤشرات المساحية الإجمالية لصنف المدينة (CNERU 1995 ص2)', 'Ratios globaux par strate de ville (CNERU p.2)', 'CNERU Global Ratios by Stratum')}
              </h3>
              <div className="text-xs text-slate-600">
                {language === 'ar' ? synthesis.appliedCityClass.labelAr : synthesis.appliedCityClass.labelFr}
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[11px] text-amber-800 font-bold block">{msg(language, 'السكن (Habitat)', 'Habitat', 'Housing')}</span>
                  <strong className="font-mono text-base text-slate-900">
                    {synthesis.globalLandBalance.habitatM2?.toLocaleString() ?? 'N/R'} m²
                  </strong>
                  <span className="text-[10px] text-slate-500 block">{synthesis.appliedCityClass.habitatM2PerHab} m²/hab.</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-700 font-bold block">{msg(language, 'الهياكل التحتية (Infra)', 'Infrastructures', 'Infrastructure')}</span>
                  <strong className="font-mono text-base text-slate-900">
                    {synthesis.globalLandBalance.infraM2?.toLocaleString() ?? 'N/R'} m²
                  </strong>
                  <span className="text-[10px] text-slate-500 block">{synthesis.appliedCityClass.infraM2PerHab} m²/hab.</span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[11px] text-emerald-800 font-bold block">{msg(language, 'المساحات الخضراء (EV)', 'Espaces verts', 'Green Spaces')}</span>
                  <strong className="font-mono text-base text-slate-900">
                    {synthesis.globalLandBalance.greenSpacesM2?.toLocaleString() ?? 'N/R'} m²
                  </strong>
                  <span className="text-[10px] text-slate-500 block">{synthesis.appliedCityClass.greenSpaceM2PerHab} m²/hab.</span>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[11px] text-blue-800 font-bold block">{msg(language, 'المؤشر النظري الإجمالي للتجهيزات', 'Enveloppe globale équipements', 'Global Equipment Allowance')}</span>
                  <strong className="font-mono text-base text-slate-900">
                    {synthesis.globalLandBalance.theoreticalGlobalEquipM2?.toLocaleString() ?? 'N/R'} m²
                  </strong>
                  <span className="text-[10px] text-slate-500 block">{synthesis.appliedCityClass.equipmentM2PerHab} m²/hab.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          FORMULA & EXPLANATION INSPECTION MODAL
         ============================================================ */}
      {inspectingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="formula-explain-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <span className="font-mono text-[10px] font-bold text-blue-600">{inspectingRow.code} &middot; {inspectingRow.sourceCitation}</span>
                <h3 className="text-sm font-bold text-slate-900">{language === 'ar' ? inspectingRow.nameAr : inspectingRow.nameFr}</h3>
              </div>
              <button type="button" onClick={() => setInspectingRow(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
                <div className="font-bold text-blue-900">{msg(language, 'المعادلة الحسابية المطبقة:', 'Équation appliquée :', 'Applied Equation:')}</div>
                <div className="font-mono text-blue-800">{language === 'ar' ? inspectingRow.formulaTextAr : inspectingRow.formulaTextFr}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800">{msg(language, 'قاعدة التقريب والعتبة المرجعية:', 'Règle d’arrondi et de seuil :', 'Threshold & Rounding Rule:')}</div>
                <div className="text-slate-700">{language === 'ar' ? inspectingRow.roundingReasonAr : inspectingRow.roundingReasonFr}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 bg-slate-50 rounded-xl">
                  <span className="text-slate-400 block">{msg(language, 'السكان المعتمدون', 'Pop. référence', 'Ref Pop')}</span>
                  <strong className="font-mono">{inspectingRow.populationReference.toLocaleString()}</strong>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl">
                  <span className="text-slate-400 block">{msg(language, 'المساحة الوحدوية', 'Surface unitaire', 'Unit Surface')}</span>
                  <strong className="font-mono">{inspectingRow.unitSurfaceM2 ? `${inspectingRow.unitSurfaceM2.toLocaleString()} m²` : msg(language, 'غير محدد بالمرجع', 'Non renseigné', 'N/R')}</strong>
                </div>
              </div>
              <div className="text-[11px] text-slate-600">
                <strong>{msg(language, 'الخلاصة:', 'Conclusion :', 'Conclusion:')}</strong>{' '}
                {language === 'ar' ? inspectingRow.observationAr : inspectingRow.observationFr}
              </div>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button type="button" onClick={() => setInspectingRow(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          CREATE / EDIT FACILITY MODAL (WITH NORMATIVE PRESET LINKING)
         ============================================================ */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="facility-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingFacility
                  ? msg(language, 'تعديل التجهيز العمومي', "Modifier l'équipement", 'Edit Public Facility')
                  : msg(language, 'إضافة تجهيز (موجود أو مبرمج)', 'Nouvel équipement (existant ou prévu)', 'Add Public Facility')}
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
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'نوع التجهيز في المرجع الوطني', 'Type normatif (Référentiel)', 'Reference Norm Type')}</label>
                  <select
                    value={normId}
                    data-testid="facility-norm-select"
                    onChange={(e) => applyNormPresetToForm(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none font-semibold"
                  >
                    <option value="">{msg(language, '-- مخصص --', '-- Personnalisé --', '-- Custom --')}</option>
                    {URBAN_EQUIPMENT_NORMS.map((n) => (
                      <option key={n.id} value={n.id}>{n.code} — {language === 'ar' ? n.nameAr : n.nameFr}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الحالة في الدراسة *', 'Statut *', 'Status *')}</label>
                  <select value={status} data-testid="facility-status-select" onChange={(e) => setStatus(e.target.value as UrbanFacilityItem['status'])} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none font-bold">
                    <option value="existant">{msg(language, 'موجود حالياً (Existant)', 'Existant (inventaire)', 'Existing')}</option>
                    <option value="a_renover">{msg(language, 'موجود يحتاج إعادة تأهيل', 'Existant à rénover', 'Existing (To Renovate)')}</option>
                    <option value="prevu">{msg(language, 'مبرمج جديد (Prévu)', 'Prévu (à créer)', 'Planned')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الدراسة العمرانية', 'Étude associée', 'Urban Study')}</label>
                  <select value={studyId} onChange={(e) => setStudyId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none">
                    {studies.map((s) => (
                      <option key={s.id} value={s.id}>{s.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'القطاع / الصنف *', 'Catégorie *', 'Category *')}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as FacilityCategory)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none">
                    <option value="education">{categoryLabel('education')}</option>
                    <option value="sante">{categoryLabel('sante')}</option>
                    <option value="administration">{categoryLabel('administration')}</option>
                    <option value="culte">{categoryLabel('culte')}</option>
                    <option value="sport_loisir">{categoryLabel('sport_loisir')}</option>
                    <option value="commerce">{categoryLabel('commerce')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'اسم التجهيز العمومي *', 'Nom de l’équipement *', 'Facility Name *')}</label>
                <input
                  type="text"
                  data-testid="facility-name-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={msg(language, 'مثال: مدرسة ابتدائية حي الشراقة', 'Ex: École primaire Chéraga', 'e.g. Primary School')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'عدد الوحدات *', 'Nombre d’unités *', 'Units Count *')}</label>
                  <input type="number" min="1" data-testid="facility-units-input" value={unitsCount} onChange={(e) => setUnitsCount(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'السعة الرقمية', 'Capacité num.', 'Numeric Cap.')}</label>
                  <input type="number" min="0" value={capacityNumeric} onChange={(e) => { setCapacityNumeric(e.target.value); setCapacity(e.target.value); }} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'وصف السعة', 'Libellé capacité', 'Capacity Label')}</label>
                  <input type="text" value={capacity} onChange={(e) => setCapacity(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'المساحة المرجعية (م²) *', 'Surface norm. (m²) *', 'Norm Area (m²) *')}</label>
                  <input type="number" min="1" value={requiredAreaM2} onChange={(e) => setRequiredAreaM2(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'المساحة الفعلية (م²)', 'Surface réelle (m²)', 'Actual Area (m²)')}</label>
                  <input type="number" min="0" value={providedAreaM2} onChange={(e) => setProvidedAreaM2(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الحالة الفيزيائية', 'État physique', 'Condition')}</label>
                  <select value={condition} onChange={(e) => setCondition(e.target.value as any)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none">
                    <option value="bon">{msg(language, 'جيدة', 'Bon état', 'Good')}</option>
                    <option value="moyen">{msg(language, 'متوسطة', 'État moyen', 'Fair')}</option>
                    <option value="vetuste">{msg(language, 'مهترئة', 'Vétuste', 'Poor')}</option>
                    <option value="en_projet">{msg(language, 'في طور البرمجة', 'En projet', 'Planned')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الموقع / الحي', 'Localisation / Îlot', 'Location')}</label>
                <input type="text" value={locationZone} onChange={(e) => setLocationZone(e.target.value)} placeholder={msg(language, 'الحي الشمالي / القطعة 02', 'Îlot Équipements Sud', 'North Sector')} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'ملاحظات ميدانية', 'Observations', 'Observations')}</label>
                <input type="text" value={observations} onChange={(e) => setObservations(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button type="button" disabled={isSaving} onClick={() => setIsFormOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} data-testid="save-facility-btn" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ التجهيز', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Facility Details Modal */}
      {viewingFacility && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {getCategoryIcon(viewingFacility.category)}
                <h2 className="text-sm font-bold text-slate-900">{viewingFacility.name}</h2>
              </div>
              <button type="button" onClick={() => setViewingFacility(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'القطاع', 'Secteur', 'Sector')}</span><strong>{categoryLabel(viewingFacility.category)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الحالة', 'Statut', 'Status')}</span>{statusBadge(viewingFacility.status)}</div>
              <div><span className="text-slate-400 block">{msg(language, 'عدد الوحدات', 'Unités', 'Units')}</span><strong className="font-mono">{viewingFacility.unitsCount || 1}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الطاقة الاستيعابية', 'Capacité', 'Capacity')}</span><strong>{viewingFacility.capacity}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'المساحة المرجعية', 'Surface norm.', 'Norm Area')}</span><strong className="font-mono">{viewingFacility.requiredAreaM2.toLocaleString()} m²</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'المساحة الفعلية', 'Surface réelle', 'Actual Area')}</span><strong className="font-mono text-blue-600">{viewingFacility.providedAreaM2.toLocaleString()} m²</strong></div>
              <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'الموقع', 'Localisation', 'Zone')}</span><strong>{viewingFacility.locationZone}</strong></div>
              <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'المعيار التعميري', 'Norme', 'Norm')}</span><strong>{viewingFacility.standardNorm}</strong></div>
              {viewingFacility.observations && (
                <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'ملاحظات', 'Observations', 'Notes')}</span><strong>{viewingFacility.observations}</strong></div>
              )}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const f = viewingFacility; setViewingFacility(null); openEditModal(f); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingFacility(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingFacility)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل تريد حذف التجهيز "${deletingFacility?.name}"؟`,
          `Supprimer l'équipement "${deletingFacility?.name}" ?`,
          `Delete facility "${deletingFacility?.name}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingFacility(null)}
      />
    </div>
  );
};
