/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  UrbanStudy,
  UrbanFacilityItem,
  GisLayer,
  StandardNormEntry,
  OfficeSettings,
  RoadHierarchyType,
  RoadSegmentSpec,
  CandidateSite,
  PlanningScenario,
  ResultCardMetric,
  RegulatoryCheckItem,
  ParkingActivityInput,
  MulticriteriaCriterion,
  Parcel,
  EpicGeoCollection,
  EpicSpectralStatus,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  computeUnifiedUrbanProjectSnapshot,
  exportCsvRows,
  exportExcelHtmlWorkbook,
  exportGeoJsonCollection,
  formatUrbanValue,
} from '../../utils/urbanEngine/index.ts';
import {
  Scale,
  Layers,
  Home,
  Route,
  Car,
  Trees,
  Compass,
  GitCompare,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Lightbulb,
  FileText,
  FileSpreadsheet,
  Download,
  Printer,
  Plus,
  Trash2,
  Info,
  CheckCircle2,
  Save,
} from 'lucide-react';

interface UrbanEngineeringDssViewProps {
  studies: UrbanStudy[];
  selectedStudyId: string;
  onSelectStudyId: (id: string) => void;
  facilities: UrbanFacilityItem[];
  gisLayers: GisLayer[];
  parcels?: Parcel[];
  epicGeoOverride?: {
    aoiRing: [number, number][];
    data: EpicGeoCollection;
    baselineData?: EpicGeoCollection | null;
    spectralStatus?: EpicSpectralStatus;
  };
  mergedNorms: StandardNormEntry[];
  settings: OfficeSettings;
  language: Language;
  onSaveStudy: (study: UrbanStudy) => Promise<void> | void;
}

type DssSubTab = 'foncier_densites' | 'habitat_vrd' | 'site_scenarios' | 'rapport_16';

export const UrbanEngineeringDssView: React.FC<UrbanEngineeringDssViewProps> = ({
  studies,
  selectedStudyId,
  onSelectStudyId,
  facilities,
  gisLayers,
  parcels = [],
  epicGeoOverride,
  mergedNorms,
  settings,
  language,
  onSaveStudy,
}) => {
  const [subTab, setSubTab] = useState<DssSubTab>('foncier_densites');
  const [expandedMetricId, setExpandedMetricId] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState(false);

  // Add Road form state
  const [newRoadName, setNewRoadName] = useState('');
  const [newRoadHier, setNewRoadHier] = useState<RoadHierarchyType>('voie_tertiaire');
  const [newRoadLen, setNewRoadLen] = useState('300');
  const [newRoadEmprise, setNewRoadEmprise] = useState('12');

  // Add Candidate Site form state
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteArea, setNewSiteArea] = useState('4200');

  // Add Custom Regulatory rule
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleReq, setNewRuleReq] = useState('0.5');
  const [newRuleProj, setNewRuleProj] = useState('0.4');
  const [newRuleComp, setNewRuleComp] = useState<'<=' | '>='>('<=');

  const activeStudy = studies.find((s) => s.id === selectedStudyId) || studies[0];

  if (!activeStudy) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
        {msg(language, 'يرجى إنشاء دراسة عمرانية أولاً لعرض منظومة دعم القرار.', 'Veuillez créer une étude urbaine.', 'No urban study available.')}
      </div>
    );
  }

  const snapshot = computeUnifiedUrbanProjectSnapshot({
    study: activeStudy,
    facilities,
    gisLayers,
    parcels,
    epicGeoOverride,
    mergedNorms,
    settings,
    language,
  });

  const dss = snapshot.resolvedDssState;

  const persistStudyPatch = async (patch: Partial<UrbanStudy>, dssPatch?: Partial<typeof dss>) => {
    const nextDss = dssPatch ? { ...dss, ...dssPatch } : dss;
    await onSaveStudy({
      ...activeStudy,
      ...patch,
      dssState: nextDss,
      updatedAt: new Date().toISOString().split('T')[0],
    });
    setSaveNotice(true);
    setTimeout(() => setSaveNotice(false), 1800);
  };

  const renderMetricCard = (m: ResultCardMetric) => {
    const isExpanded = expandedMetricId === m.id;
    return (
      <div
        key={m.id}
        data-testid={`metric-card-${m.id}`}
        className={`rounded-xl border p-4 bg-white transition-colors ${
          m.status === 'non_defini' ? 'border-amber-200 bg-amber-50/20' : 'border-slate-200'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs font-semibold text-slate-600">
            {language === 'ar' ? m.labelAr : m.labelFr}
          </div>
          <button
            type="button"
            onClick={() => setExpandedMetricId(isExpanded ? null : m.id)}
            data-testid={`toggle-formula-${m.id}`}
            className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 shrink-0"
          >
            <Info className="w-3.5 h-3.5" />
            <span>{msg(language, 'الحساب', 'Voir le calcul', 'Formula')}</span>
          </button>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          {m.value === null ? (
            <span className="text-sm font-mono font-bold text-amber-800 border border-amber-300 bg-amber-50 px-2 py-0.5 rounded">
              Non défini
            </span>
          ) : (
            <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
              {m.value.toLocaleString()}
            </span>
          )}
          <span className="text-xs text-slate-500 font-mono">{m.unit}</span>
        </div>

        {isExpanded && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] space-y-1 text-slate-600">
            <div><strong>{msg(language, 'المعادلة:', 'Formule :', 'Formula:')}</strong> <span className="font-mono text-slate-800">{m.formula}</span></div>
            <div><strong>{msg(language, 'المعطيات:', 'Entrées :', 'Inputs:')}</strong> <span className="font-mono">{m.inputsUsed}</span></div>
            <div><strong>{msg(language, 'المصدر:', 'Source :', 'Source:')}</strong> {m.source}</div>
            <div><strong>{msg(language, 'الحالة:', 'Statut :', 'Status:')}</strong> <span className="font-mono">{m.status}</span></div>
          </div>
        )}
      </div>
    );
  };

  // Exports from Central Export Engine
  const handleExportWorkbook = () => {
    exportExcelHtmlWorkbook(`Dossier_Urbain_${activeStudy.reference}`, [
      {
        sheetName: '1. Bilan Foncier',
        headers: ['Affectation', 'Surface (m2)', 'Surface (ha)', 'Part (%)'],
        rows: snapshot.landBalance.items.map((i) => [i.labelFr, i.areaM2, i.areaHa, `${i.percent}%`]),
      },
      {
        sheetName: '2. Equipements CNERU',
        headers: ['Code', 'Equipement', 'Pop Ref', 'Theorique', 'Existant', 'Deficit', 'Surface (m2)', 'Source'],
        rows: snapshot.programming.rows.map((r) => [
          r.code,
          language === 'ar' ? r.nameAr : r.nameFr,
          r.populationReference,
          r.theoreticalUnits,
          r.existingUnits,
          r.deficitUnits,
          r.surfaceNeededM2,
          r.sourceCitation,
        ]),
      },
      {
        sheetName: '3. Voirie & Reseau',
        headers: ['Nom', 'Hierarchie', 'Longueur (m)', 'Largeur (m)', 'Emprise (m)', 'Surface (m2)'],
        rows: (dss.roads || []).map((r: RoadSegmentSpec) => [r.name, r.hierarchy, r.lengthM, r.widthM, r.empriseM, r.lengthM * r.empriseM]),
      },
      {
        sheetName: '4. Scenarios & Bilan Reg.',
        headers: ['Scenario', 'Population', 'Logements', 'Equipements', 'Densite (hab/ha)', 'EV (m2/hab)', 'Recommande'],
        rows: snapshot.scenarios.rows.map((s) => [
          s.nameFr,
          s.population,
          s.logements,
          s.equipementsCount,
          s.densiteBruteHabHa,
          s.espacesVertsM2Hab,
          s.isRecommended ? 'OUI' : 'NON',
        ]),
      },
    ]);
  };

  const handleExportCsvReport = () => {
    exportCsvRows(
      `Rapport_16_Sections_${activeStudy.reference}`,
      ['Section', 'Titre', 'Synthese', 'Indicateurs'],
      snapshot.report.sections.map((sec) => [
        sec.number,
        language === 'ar' ? sec.titleAr : sec.titleFr,
        language === 'ar' ? sec.summaryAr : sec.summaryFr,
        sec.keyMetrics.map((k) => `${k.label}: ${k.value}`).join(' | '),
      ])
    );
  };

  const handleExportProjectGeoJson = () => {
    const studyLayers = gisLayers.filter((l) => !l.studyId || l.studyId === activeStudy.id);
    const allFeatures = studyLayers.flatMap((l) =>
      l.features.map((f) => ({
        type: 'Feature',
        properties: { layer: l.name, name: f.name, category: f.category, areaM2: f.areaM2, ...f.properties },
        geometry: {
          type: l.type === 'vector_polygon' ? 'Polygon' : l.type === 'vector_line' ? 'LineString' : 'Point',
          coordinates: f.coordinates,
        },
      }))
    );
    exportGeoJsonCollection(`Projet_GIS_${activeStudy.reference}`, {
      type: 'FeatureCollection',
      name: activeStudy.title,
      features: allFeatures,
    });
  };

  const handleAddRoad = () => {
    if (!newRoadName.trim()) return;
    const len = Math.max(1, Number(newRoadLen) || 100);
    const emp = Math.max(3, Number(newRoadEmprise) || 10);
    const nextRoad: RoadSegmentSpec = {
      id: `rd_${Date.now()}`,
      name: newRoadName.trim(),
      hierarchy: newRoadHier,
      lengthM: len,
      widthM: Math.max(3, emp - 4),
      empriseM: emp,
    };
    const nextRoads = [...(dss.roads || []), nextRoad];
    const totalRoadM2 = nextRoads.reduce((s, r) => s + r.lengthM * r.empriseM, 0);
    persistStudyPatch(
      { zoning: { ...activeStudy.zoning, roadsCirculationM2: totalRoadM2 } },
      { roads: nextRoads }
    );
    setNewRoadName('');
  };

  const handleAddCandidateSite = () => {
    if (!newSiteName.trim()) return;
    const areaVal = Math.max(200, Number(newSiteArea) || 3500);
    const newSite: CandidateSite = {
      id: `site_${Date.now()}`,
      name: newSiteName.trim(),
      areaM2: areaVal,
      available: true,
      values: {
        crit_access: 75,
        crit_surface: areaVal,
        crit_pop: Math.round(activeStudy.targetPopulation * 0.5),
        crit_voirie: 70,
        crit_nuisance: 200,
        crit_dispo: 80,
      },
    };
    persistStudyPatch({}, { candidateSites: [...(dss.candidateSites || []), newSite] });
    setNewSiteName('');
  };

  const handleAddScenario = () => {
    const idx = (dss.scenarios?.length || 3) + 1;
    const popSc = Math.round(snapshot.demography.populationProjetee * 1.1);
    const newSc: PlanningScenario = {
      id: `sc_${Date.now()}`,
      studyId: activeStudy.id,
      nameAr: `S${idx}: سيناريو بديل مخصص`,
      nameFr: `S${idx}: Variante bureau d'études`,
      type: 'personnalise',
      population: popSc,
      logements: Math.round(popSc / (activeStudy.programmingConfig?.tol || 7.35)),
      equipementsCount: snapshot.programming.totals.theoreticalUnits,
      equipementsSurfaceM2: activeStudy.zoning.publicFacilitiesM2,
      voirieM2: activeStudy.zoning.roadsCirculationM2,
      surfaceConsommeeM2: Math.round(activeStudy.grossAreaHa * 10000 * 0.92),
      superficieTotaleM2: Math.round(activeStudy.grossAreaHa * 10000),
      espacesVertsM2: Math.max(activeStudy.zoning.greenSpacesParksM2, snapshot.greenSpaces.besoinCneruM2),
      horizonAnnees: activeStudy.programmingConfig?.horizonAnnees || 10,
    };
    persistStudyPatch({}, { scenarios: [...(dss.scenarios || []), newSc] });
  };

  const handleAddCustomRule = () => {
    if (!newRuleName.trim()) return;
    const rule: RegulatoryCheckItem = {
      id: `reg_usr_${Date.now()}`,
      studyId: activeStudy.id,
      ruleNameAr: newRuleName.trim(),
      ruleNameFr: newRuleName.trim(),
      category: 'Règle utilisateur POS',
      requiredValue: Number(newRuleReq) || 0,
      comparator: newRuleComp,
      projectValue: Number(newRuleProj) || 0,
      unit: 'ratio / valeur',
      deviation: null,
      status: 'a_verifier',
      source: 'Règle personnalisée ajoutée par l’ingénieur',
      origin: 'valeur_utilisateur',
    };
    persistStudyPatch({}, { customRegulatoryRules: [...(dss.customRegulatoryRules || []), rule] });
    setNewRuleName('');
  };

  return (
    <div className="space-y-5">
      {/* Top Bar: Active Study Selector & Global Consistency Banner */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {msg(language, 'منظومة دعم القرار العمراني والهندسي (Urban DSS)', 'Système d’Aide à la Décision Urbaine (DSS)', 'Urban Decision Support System')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeStudy.reference} &middot; {activeStudy.commune} ({activeStudy.wilaya}) &middot;{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {snapshot.demography.populationProjetee.toLocaleString()} {msg(language, 'نسمة', 'hab.', 'hab')}
              </span>{' '}
              &middot;{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {activeStudy.grossAreaHa} ha
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {saveNotice && (
            <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {msg(language, 'مُحدّث', 'Synchronisé', 'Synced')}
            </span>
          )}
          <select
            value={activeStudy.id}
            onChange={(e) => onSelectStudyId(e.target.value)}
            data-testid="dss-study-select"
            className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 outline-none"
          >
            {studies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.reference})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Segmented Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-xl border border-slate-200 w-fit print:hidden">
        {[
          { id: 'foncier_densites' as const, icon: Layers, label: msg(language, '1. الفونسيي، الكثافات، القدرة والجودة', '1. Foncier, Densités, Capacité & Qualité', '1. Land, Densities & Quality') },
          { id: 'habitat_vrd' as const, icon: Route, label: msg(language, '2. السكن، الطرقات، المواقف والخضراء', '2. Logement, Voirie, Parking & Verts', '2. Housing, Roads & Green') },
          { id: 'site_scenarios' as const, icon: GitCompare, label: msg(language, '3. اختيار الموقع، السيناريوهات والمطابقة', '3. Choix Site (AMC), Scénarios & Conformité', '3. Site AMC & Scenarios') },
          { id: 'rapport_16' as const, icon: FileText, label: msg(language, '4. التقرير الآلي (16 قسماً) والتصدير', '4. Rapport Automatique (16 Sections) & Exports', '4. 16-Section Report & Exports') },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              data-testid={`dss-tab-${t.id}`}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          TAB 1: FONCIER + DENSITES + CAPACITE D'ACCUEIL + DATA QUALITY CHECK
         ===================================================================== */}
      {subTab === 'foncier_densites' && (
        <div className="space-y-5">
          {/* Shared Reactive Project Parameters Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                {msg(language, 'تعديل المعطيات المشتركة للمشروع (ينعكس فوراً على جميع الوحدات)', 'Paramètres fonciers & réglementaires partagés du projet', 'Shared Study Parameters (Reactive Across All Modules)')}
              </h2>
              <span className="text-[11px] font-mono text-slate-500">1 ha = 10 000 m²</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'السكان المستهدفون', 'Population cible', 'Target Pop')}</label>
                <input
                  type="number"
                  min="0"
                  data-testid="dss-input-pop"
                  value={activeStudy.targetPopulation}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0);
                    const nextCfg = activeStudy.programmingConfig
                      ? { ...activeStudy.programmingConfig, populationActuelle: val }
                      : undefined;
                    persistStudyPatch({ targetPopulation: val, programmingConfig: nextCfg });
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'المساحة الإجمالية (هكتار)', 'Superficie (ha)', 'Total Area (ha)')}</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  data-testid="dss-input-area-ha"
                  value={activeStudy.grossAreaHa}
                  onChange={(e) => persistStudyPatch({ grossAreaHa: Math.max(0.1, Number(e.target.value) || 0.1) })}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'المساحة المبنية au sol (m²)', 'Surface bâtie sol (m²)', 'Built Footprint m²')}</label>
                <input
                  type="number"
                  min="0"
                  value={dss.surfaceBatieM2 ?? 0}
                  onChange={(e) => persistStudyPatch({}, { surfaceBatieM2: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'C.E.S أقصى (اختياري)', 'C.E.S Max (Non défini si vide)', 'Max C.E.S')}
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  data-testid="dss-input-ces"
                  placeholder="Non défini"
                  value={dss.cesReglementaire ?? ''}
                  onChange={(e) =>
                    persistStudyPatch(
                      {},
                      { cesReglementaire: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }
                    )
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {msg(language, 'C.O.S أقصى (اختياري)', 'C.O.S Max (Non défini si vide)', 'Max C.O.S')}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="10"
                  data-testid="dss-input-cos"
                  placeholder="Non défini"
                  value={dss.cosReglementaire ?? ''}
                  onChange={(e) =>
                    persistStudyPatch(
                      {},
                      { cosReglementaire: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }
                    )
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'عدد الطوابق / متوسط م² سكن', 'Étages / m² moy. logt', 'Floors / Avg m²')}</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={dss.nombreEtages ?? ''}
                    onChange={(e) => persistStudyPatch({}, { nombreEtages: e.target.value === '' ? null : Number(e.target.value) })}
                    className="w-1/2 px-2 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                    title="Niveaux"
                  />
                  <input
                    type="number"
                    min="30"
                    max="400"
                    value={dss.surfaceMoyenneLogementM2 ?? ''}
                    onChange={(e) => persistStudyPatch({}, { surfaceMoyenneLogementM2: e.target.value === '' ? null : Number(e.target.value) })}
                    className="w-1/2 px-2 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                    title="m²/logt"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 4 Density Result Cards */}
          <div>
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2.5">
              {msg(language, 'تحليل الكثافات العمرانية (مع عرض المعادلة والمصدر)', 'Densités Urbaines Traçables (Brute, Nette, Résidentielle, Bâtie)', 'Traceable Urban Densities')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {snapshot.densities.map(renderMetricCard)}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Detailed Land Balance Table + Editable Zoning */}
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'الميزان العقاري التفصيلي (m² / ha / %)', 'Bilan Foncier Détaillé & Validation d’occupation', 'Detailed Land Balance')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {msg(language, 'المبني:', 'Surface bâtie :', 'Built:')} {snapshot.landBalance.surfaceBatieM2.toLocaleString()} m² &middot;{' '}
                    {msg(language, 'غير المبني:', 'Non bâtie :', 'Unbuilt:')} {snapshot.landBalance.surfaceNonBatieM2.toLocaleString()} m²
                  </p>
                </div>
                <span className={`font-mono text-xs font-bold px-2.5 py-1 rounded border ${
                  snapshot.landBalance.isExceeded
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}>
                  {msg(language, 'الفارق:', 'Écart:', 'Diff:')} {snapshot.landBalance.ecartM2.toLocaleString()} m²
                </span>
              </div>

              {snapshot.landBalance.warnings.length > 0 && (
                <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 space-y-1">
                  {snapshot.landBalance.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                    <tr>
                      <th className="p-3">{msg(language, 'التخصيص العقاري', 'Affectation', 'Land Use')}</th>
                      <th className="p-3">{msg(language, 'المساحة (m²)', 'Surface (m²)', 'Area (m²)')}</th>
                      <th className="p-3">{msg(language, 'بالهكتار (ha)', 'Surface (ha)', 'Area (ha)')}</th>
                      <th className="p-3 text-end">{msg(language, 'النسبة (%)', 'Part (%)', 'Share (%)')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.landBalance.items.map((item) => (
                      <tr key={item.key} className="hover:bg-slate-50">
                        <td className="p-3 font-semibold text-slate-900">
                          {language === 'ar' ? item.labelAr : item.labelFr}
                        </td>
                        <td className="p-3 font-mono tabular-nums font-bold text-slate-800">
                          {item.areaM2.toLocaleString()} m²
                        </td>
                        <td className="p-3 font-mono tabular-nums text-slate-600">
                          {item.areaHa.toFixed(2)} ha
                        </td>
                        <td className="p-3 text-end font-mono tabular-nums font-semibold text-blue-700">
                          {item.percent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Carrying Capacity + Data Quality Check */}
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3" data-testid="carrying-capacity-panel">
                <h3 className="text-sm font-bold text-slate-900">
                  {msg(language, 'طاقة الاستيعاب القصوى (Capacité d’accueil)', 'Capacité d’accueil théorique (COS / CES)', 'Carrying Capacity')}
                </h3>
                <div className="grid grid-cols-1 gap-2">
                  {snapshot.carryingCapacity.metrics.map(renderMetricCard)}
                </div>
              </div>

              {/* Data Quality Check Panel */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5" data-testid="data-quality-panel">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'بوابة الجودة والبيانات (Raw → Clean → Validated)', 'Contrôle Qualité & Couche Unifiée', 'Data Quality & Unified Layer')}
                  </h3>
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                    {snapshot.dataLayer.validated.completenessScorePct}% &middot; {snapshot.dataLayer.validated.confidenceTier}
                  </span>
                </div>

                {/* Raw -> Clean -> Validated compact summary */}
                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-700">RAW</div>
                    <div className="font-mono text-slate-600">{snapshot.dataLayer.raw.rawBuildingsCount} bld &middot; {snapshot.dataLayer.raw.rawRoadsCount} rd</div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-700">CLEAN (EPIC)</div>
                    <div className="font-mono text-slate-600">
                      {snapshot.dataLayer.clean.buildingsKept} ok &middot; -{snapshot.dataLayer.clean.buildingsDuplicatesRemoved} dup
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                    <div className="font-bold text-emerald-800">VALIDATED</div>
                    <div className="font-mono text-emerald-700">
                      {snapshot.dataLayer.validated.isReadyForDecision ? msg(language, 'جاهز', 'Prêt', 'Ready') : msg(language, 'مقيد', 'Bloqué', 'Gated')}
                    </div>
                  </div>
                </div>

                {snapshot.dataQuality.length === 0 ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-semibold">
                    {msg(language, 'لا توجد أخطاء أو تناقضات مسجلة.', 'Aucune anomalie détectée.', 'All checks passed.')}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {snapshot.dataQuality.map((dq) => (
                      <div
                        key={dq.id}
                        className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                          dq.severity === 'error'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : dq.severity === 'warning'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-blue-50 border-blue-200 text-blue-900'
                        }`}
                      >
                        {dq.severity === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        ) : dq.severity === 'warning' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        ) : (
                          <Lightbulb className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold">{dq.module}</div>
                          <div>{language === 'ar' ? dq.messageAr : dq.messageFr}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full End-to-End Traceability Audit Chain */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="dss-traceability-table">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {msg(
                    language,
                    'سجل القابلية للتتبع الكامل (INPUT → FORMULA → PARAMETERS → RESULT → SOURCE → QUALITY)',
                    'Chaîne Complète de Traçabilité Décisionnelle (EPIC Lab + CNERU)',
                    'Full End-to-End Decision Traceability'
                  )}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {msg(
                    language,
                    'كل مؤشر مرتبط مباشرة بمعادلته، معطياته، مصدره ومستوى الثقة قبل الاعتماد.',
                    'Chaque résultat relie ses données d’entrée, l’algorithme appliqué, sa source et son niveau de qualité.',
                    'Every indicator links inputs, algorithm, parameters, source and quality.'
                  )}
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-slate-600">
                {snapshot.traceability.length} {msg(language, 'سلسلة حساب', 'étapes tracées', 'stages')}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-2.5">{msg(language, 'المرحلة والمؤشر', 'Étape & Indicateur', 'Stage')}</th>
                    <th className="p-2.5">{msg(language, 'المدخلات (INPUT)', 'Entrées (INPUT)', 'Input')}</th>
                    <th className="p-2.5">{msg(language, 'المعادلة / الخوارزمية', 'Formule / Algorithme', 'Formula / Algo')}</th>
                    <th className="p-2.5">{msg(language, 'النتيجة (RESULT)', 'Résultat', 'Result')}</th>
                    <th className="p-2.5">{msg(language, 'المصدر والثقة', 'Source & Qualité', 'Source & Quality')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.traceability.map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-50/70">
                      <td className="p-2.5">
                        <span className="font-mono text-[10px] font-bold text-blue-700 block">{tr.stage}</span>
                        <span className="font-bold text-slate-900">{language === 'ar' ? tr.labelAr : tr.labelFr}</span>
                      </td>
                      <td className="p-2.5 text-slate-600 font-mono">{tr.inputSummary}</td>
                      <td className="p-2.5 text-slate-700 font-mono">{tr.formulaOrAlgorithm}</td>
                      <td className="p-2.5 font-mono font-bold text-slate-900">{tr.resultValue}</td>
                      <td className="p-2.5">
                        <div className="text-slate-700">{tr.source}</div>
                        <div className={`font-mono text-[10px] font-semibold ${tr.status === 'alerte' ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {tr.qualityConfidence}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: LOGEMENT + VOIRIE + STATIONNEMENT + ESPACES VERTS
         ===================================================================== */}
      {subTab === 'habitat_vrd' && (
        <div className="space-y-5">
          {/* Row 1: Housing + Green Spaces */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Housing Module */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Home className="w-4 h-4 text-blue-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'وحدة السكن ومعدل شغل المسكن (Logement & TOL)', 'Module Logement & T.O.L', 'Housing & Occupancy Module')}
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500">{snapshot.housing.sourceTol}</span>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'المساكن الموجودة', 'Logts existants', 'Existing')}</label>
                  <input
                    type="number"
                    min="0"
                    value={dss.logementsExistants ?? 0}
                    onChange={(e) => persistStudyPatch({}, { logementsExistants: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'المساكن المبرمجة', 'Logts projetés', 'Planned')}</label>
                  <input
                    type="number"
                    min="0"
                    value={activeStudy.totalDwellings}
                    onChange={(e) => persistStudyPatch({ totalDwellings: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">{msg(language, 'معامل TOL', 'TOL (hab/logt)', 'TOL')}</label>
                  <input
                    type="number"
                    step="0.05"
                    min="1"
                    value={activeStudy.programmingConfig?.tol || activeStudy.householdSize}
                    onChange={(e) => {
                      const tolVal = Math.max(1, Number(e.target.value) || 7.35);
                      const nextCfg = activeStudy.programmingConfig
                        ? { ...activeStudy.programmingConfig, tol: tolVal }
                        : undefined;
                      persistStudyPatch({ householdSize: tolVal, programmingConfig: nextCfg });
                    }}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{msg(language, 'الأسر (Ménages)', 'Ménages', 'Households')}</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">{snapshot.housing.menages.toLocaleString()}</div>
                </div>
                <div className="p-3 bg-blue-50/70 rounded-lg border border-blue-200">
                  <div className="text-[10px] text-blue-700">{msg(language, 'الاحتياج وفق TOL', 'Besoin selon TOL', 'TOL Need')}</div>
                  <div className="text-base font-bold font-mono text-blue-900 mt-0.5">{snapshot.housing.besoinLogementsTol.toLocaleString()}</div>
                </div>
                <div className="p-3 bg-rose-50/70 rounded-lg border border-rose-200">
                  <div className="text-[10px] text-rose-700">{msg(language, 'العجز الحالي', 'Déficit actuel', 'Current Deficit')}</div>
                  <div className="text-base font-bold font-mono text-rose-900 mt-0.5">{snapshot.housing.deficitActuel.toLocaleString()}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{msg(language, 'الفارق مع المبرمج', 'Écart vs projet', 'Balance')}</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">
                    {snapshot.housing.ecartAvecProjet >= 0 ? `+${snapshot.housing.ecartAvecProjet}` : snapshot.housing.ecartAvecProjet}
                  </div>
                </div>
              </div>
            </div>

            {/* Green Spaces Module */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Trees className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'المساحات الخضراء (معايير CNERU & المسيلة)', 'Module Espaces Verts (CNERU & Msila)', 'Green Spaces Analysis')}
                  </h3>
                </div>
                <span dir="ltr" className="font-mono text-xs font-bold text-emerald-700 inline-block">
                  {snapshot.greenSpaces.m2ParHabitantProjet} m²/hab
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-emerald-800">
                    {msg(language, 'المساحة الخضراء المبرمجة', 'Surface verte du projet', 'Project Green Area')}
                  </div>
                  <div className="text-lg font-bold font-mono text-emerald-950 mt-1">
                    {snapshot.greenSpaces.superficieVerteProjetM2.toLocaleString()} m² ({snapshot.greenSpaces.ratioVertPct}%)
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-600">
                    {msg(language, `الاحتياج المعياري CNERU (${snapshot.greenSpaces.normeCneruM2ParHab} م²/ساكن)`, `Besoin CNERU (${snapshot.greenSpaces.normeCneruM2ParHab} m²/hab)`, 'CNERU Target')}
                  </div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {snapshot.greenSpaces.besoinCneruM2.toLocaleString()} m²
                  </div>
                  <div className="text-[11px] text-rose-700 font-semibold">
                    {msg(language, 'العجز CNERU:', 'Déficit :', 'Deficit:')} {snapshot.greenSpaces.deficitCneruM2.toLocaleString()} m²
                  </div>
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-[11px] text-slate-700 flex items-center justify-between">
                <span>{msg(language, 'مؤشر مقرر المسيلة التراكمي (20.8 م²/ساكن = 6.8 + 4 + 10):', 'Standard Msila cumulé (20.8 m²/hab) :', 'Msila 20.8 m²/hab:')}</span>
                <strong className="font-mono">{snapshot.greenSpaces.besoinMsilaM2.toLocaleString()} m² (Déficit: {snapshot.greenSpaces.deficitMsilaM2.toLocaleString()} m²)</strong>
              </div>
              <div className="text-[11px] text-slate-500">{snapshot.greenSpaces.sourceCitation}</div>
            </div>
          </div>

          {/* Row 2: Voirie Hierarchy + Stationnement */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Road Network */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Route className="w-4 h-4 text-slate-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'الشبكة الطرقية (Voirie — 4 مستويات)', 'Module Voirie Hiérarchisée', 'Hierarchical Road Network')}
                  </h3>
                </div>
                <span dir="ltr" className="font-mono text-xs font-bold text-slate-700 inline-block">
                  {snapshot.roads.totalLengthKm} km &middot; {snapshot.roads.totalSurfaceHa} ha ({snapshot.roads.roadToAreaRatioPct ?? 0}%)
                </span>
              </div>

              <div className="p-2.5 bg-blue-50/60 border border-blue-200 rounded-lg text-[11px] text-blue-900">
                {snapshot.roads.cneruCheckNote}
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <input
                  type="text"
                  placeholder={msg(language, 'اسم المحور الطرقي...', 'Nom voie...', 'Road name...')}
                  value={newRoadName}
                  onChange={(e) => setNewRoadName(e.target.value)}
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 border border-slate-200 rounded-lg"
                />
                <select
                  value={newRoadHier}
                  onChange={(e) => setNewRoadHier(e.target.value as RoadHierarchyType)}
                  className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="voie_principale">{msg(language, 'رئيسية', 'Principale', 'Primary')}</option>
                  <option value="voie_secondaire">{msg(language, 'ثانوية', 'Secondaire', 'Secondary')}</option>
                  <option value="voie_tertiaire">{msg(language, 'ثلاثية', 'Tertiaire', 'Tertiary')}</option>
                  <option value="voie_locale">{msg(language, 'محلية', 'Locale', 'Local')}</option>
                </select>
                <input
                  type="number"
                  min="10"
                  value={newRoadLen}
                  onChange={(e) => setNewRoadLen(e.target.value)}
                  className="w-20 px-2 py-1.5 border border-slate-200 rounded-lg font-mono"
                  title="Longueur (m)"
                />
                <input
                  type="number"
                  min="4"
                  value={newRoadEmprise}
                  onChange={(e) => setNewRoadEmprise(e.target.value)}
                  className="w-16 px-2 py-1.5 border border-slate-200 rounded-lg font-mono"
                  title="Emprise (m)"
                />
                <button
                  type="button"
                  onClick={handleAddRoad}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                    <tr>
                      <th className="p-2">{msg(language, 'المحور', 'Voie', 'Road')}</th>
                      <th className="p-2">{msg(language, 'الصنف', 'Niveau', 'Level')}</th>
                      <th className="p-2">{msg(language, 'الطول × العرض', 'L × Emprise', 'L × W')}</th>
                      <th className="p-2">{msg(language, 'المساحة', 'Surface', 'Area')}</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dss.roads || []).map((r: RoadSegmentSpec) => (
                      <tr key={r.id}>
                        <td className="p-2 font-semibold text-slate-800">{r.name}</td>
                        <td className="p-2 text-[11px] text-slate-500">{r.hierarchy.replace('voie_', '')}</td>
                        <td className="p-2 font-mono">{r.lengthM}m × {r.empriseM}m</td>
                        <td className="p-2 font-mono font-bold text-slate-900">{(r.lengthM * r.empriseM).toLocaleString()} m²</td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() => {
                              const nextRoads = (dss.roads || []).filter((x: RoadSegmentSpec) => x.id !== r.id);
                              const totalRoadM2 = nextRoads.reduce((s: number, x: RoadSegmentSpec) => s + x.lengthM * x.empriseM, 0);
                              persistStudyPatch(
                                { zoning: { ...activeStudy.zoning, roadsCirculationM2: totalRoadM2 } },
                                { roads: nextRoads }
                              );
                            }}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Parking Module */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Car className="w-4 h-4 text-slate-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'مواقف السيارات (Stationnement)', 'Module Stationnement (Strict Référentiel)', 'Parking Demand')}
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-slate-900">
                  {snapshot.parking.totalPlacesNecessaires !== null
                    ? `${snapshot.parking.totalPlacesNecessaires} places`
                    : 'Non défini'}
                </span>
              </div>

              {snapshot.parking.hasUndefinedRules && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900">
                  {msg(
                    language,
                    'تنبيه مرجعي: نسب المواقف غير واردة في المراجع الثلاثة (تظهر Non défini). أدخل فرضية المكتب لتفعيل الحساب.',
                    'Les 3 documents ne fixent pas de ratio stationnement (« Non défini »). Saisissez un ratio hypothèse ci-dessous pour calculer.',
                    'Parking ratios are not defined in the 3 reference PDFs ("Non défini"). Enter a user hypothesis to compute.'
                  )}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                    <tr>
                      <th className="p-2">{msg(language, 'النشاط', 'Usage', 'Activity')}</th>
                      <th className="p-2">{msg(language, 'الكمية', 'Quantité', 'Qty')}</th>
                      <th className="p-2">{msg(language, 'المعيار (مكان)', 'Ratio (hyp.)', 'Ratio')}</th>
                      <th className="p-2">{msg(language, 'المطلوب', 'Requis', 'Required')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.parking.rows.map((pk) => (
                      <tr key={pk.id}>
                        <td className="p-2 font-semibold text-slate-900">
                          <div>{language === 'ar' ? pk.labelAr : pk.labelFr}</div>
                          <div className="text-[10px] text-slate-400">{pk.sourceLabel}</div>
                        </td>
                        <td className="p-2 font-mono">{pk.quantityOrArea.toLocaleString()} {pk.unit}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            placeholder="Non défini"
                            value={pk.ratioPlacesPerUnit ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
                              const updated = (dss.parkingActivities || []).map((a: ParkingActivityInput) =>
                                a.id === pk.id
                                  ? {
                                      ...a,
                                      ratioPlacesPerUnit: val,
                                      origin: 'valeur_utilisateur' as const,
                                      sourceLabel: val !== null ? 'Hypothèse bureau d’études (saisie manuelle)' : 'Non défini',
                                    }
                                  : a
                              );
                              persistStudyPatch({}, { parkingActivities: updated });
                            }}
                            className="w-24 px-2 py-1 border border-slate-200 rounded font-mono text-xs"
                          />
                        </td>
                        <td className="p-2 font-mono font-bold">
                          {pk.placesNecessaires === null ? (
                            <span className="text-amber-700">Non défini</span>
                          ) : (
                            <span className="text-blue-700">{pk.placesNecessaires} places</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: CHOIX DE SITE (AMC) + SCENARIOS + BILAN REGLEMENTAIRE
         ===================================================================== */}
      {subTab === 'site_scenarios' && (
        <div className="space-y-5">
          {/* Multi-Criteria Site Selection */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-blue-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {msg(language, 'نظام اختيار الموقع متعدد المعايير (AMC / Weighted Scoring)', 'Choix de Site Multicritère (Pondérations modifiables)', 'Multi-Criteria Site Selection')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {language === 'ar' ? snapshot.siteSelection.comparisonExplanationAr : snapshot.siteSelection.comparisonExplanationFr}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-bold px-2.5 py-1 bg-slate-100 rounded border border-slate-200">
                {msg(language, 'مجموع الأوزان:', 'Somme poids:', 'Weights Sum:')} {snapshot.siteSelection.totalWeightInput}%
              </span>
            </div>

            {/* Editable Weights */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {(dss.mcaCriteria || []).map((c: MulticriteriaCriterion) => (
                <div key={c.id} className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                  <div className="text-[10.5px] font-semibold text-slate-700 truncate" title={language === 'ar' ? c.nameAr : c.nameFr}>
                    {language === 'ar' ? c.nameAr : c.nameFr}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      data-testid={`mca-weight-${c.id}`}
                      value={c.weightPct}
                      onChange={(e) => {
                        const w = Math.max(0, Number(e.target.value) || 0);
                        const next = (dss.mcaCriteria || []).map((x: MulticriteriaCriterion) => (x.id === c.id ? { ...x, weightPct: w } : x));
                        persistStudyPatch({}, { mcaCriteria: next });
                      }}
                      className="w-full px-2 py-1 border border-slate-200 bg-white rounded font-mono font-bold text-xs"
                    />
                    <span className="text-slate-500 font-mono">%</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Add Site */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                placeholder={msg(language, 'اسم موقع مرشح جديد...', 'Nom du site candidat...', 'New candidate site...')}
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-1.5 border border-slate-200 rounded-lg"
              />
              <input
                type="number"
                value={newSiteArea}
                onChange={(e) => setNewSiteArea(e.target.value)}
                className="w-28 px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                title="Surface m²"
              />
              <button
                type="button"
                onClick={handleAddCandidateSite}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{msg(language, 'إضافة موقع', 'Ajouter site', 'Add Site')}</span>
              </button>
            </div>

            {/* Ranked Sites Table + Score Visual Bar */}
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs" data-testid="mca-ranking-table">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-2.5">{msg(language, 'الترتيب', 'Rang', 'Rank')}</th>
                    <th className="p-2.5">{msg(language, 'الموقع المرشح', 'Site candidat', 'Candidate Site')}</th>
                    <th className="p-2.5">{msg(language, 'الدرجة الإجمالية (/100)', 'Score global', 'Score')}</th>
                    <th className="p-2.5">{msg(language, 'التعليل التفصيلي', 'Justification', 'Rationale')}</th>
                    <th className="p-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.siteSelection.rankedSites.map((rs) => (
                    <tr key={rs.siteId} className={rs.rank === 1 ? 'bg-emerald-50/40' : ''}>
                      <td className="p-2.5 font-mono font-bold text-slate-900">#{rs.rank}</td>
                      <td className="p-2.5 font-semibold text-slate-900">
                        {rs.siteName}
                        {!rs.available && (
                          <span className="ms-2 text-[10px] text-rose-700 font-normal">({msg(language, 'عقار قيد التسوية', 'Foncier non libéré', 'Unavailable')})</span>
                        )}
                      </td>
                      <td className="p-2.5 w-48">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${rs.rank === 1 ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              style={{ width: `${Math.min(100, rs.totalScore)}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold tabular-nums text-slate-900">{rs.totalScore}</span>
                        </div>
                      </td>
                      <td className="p-2.5 text-[11px] text-slate-600">
                        {language === 'ar' ? rs.explanationAr : rs.explanationFr}
                      </td>
                      <td className="p-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            persistStudyPatch({}, {
                              candidateSites: (dss.candidateSites || []).filter((s: CandidateSite) => s.id !== rs.siteId),
                            })
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Scenarios Comparator */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {msg(language, 'مقارن السيناريوهات العمرانية (S1..S4+)', 'Comparateur de Scénarios Urbains', 'Planning Scenarios Comparator')}
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {language === 'ar' ? snapshot.scenarios.recommendationReasonAr : snapshot.scenarios.recommendationReasonFr}
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddScenario}
                data-testid="add-scenario-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{msg(language, '+ سيناريو بديل', '+ Variante scénario', '+ Add Scenario')}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs" data-testid="scenarios-table">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-2.5">{msg(language, 'السيناريو', 'Scénario', 'Scenario')}</th>
                    <th className="p-2.5">{msg(language, 'السكان', 'Population', 'Pop')}</th>
                    <th className="p-2.5">{msg(language, 'المساكن', 'Logements', 'Dwellings')}</th>
                    <th className="p-2.5">{msg(language, 'الكثافة (ساكن/هـ)', 'Densité', 'Density')}</th>
                    <th className="p-2.5">{msg(language, 'استهلاك العقار', 'Conso. Foncier', 'Land %')}</th>
                    <th className="p-2.5">{msg(language, 'خضراء/فرد', 'EV/hab', 'Green/hab')}</th>
                    <th className="p-2.5">{msg(language, 'التوصية', 'Avis', 'Rec.')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.scenarios.rows.map((sc) => (
                    <tr key={sc.scenarioId} className={sc.isRecommended ? 'bg-blue-50/40' : ''}>
                      <td className="p-2.5 font-semibold text-slate-900">{language === 'ar' ? sc.nameAr : sc.nameFr}</td>
                      <td className="p-2.5 font-mono">{sc.population.toLocaleString()}</td>
                      <td className="p-2.5 font-mono">{sc.logements.toLocaleString()}</td>
                      <td className="p-2.5 font-mono">{sc.densiteBruteHabHa}</td>
                      <td className="p-2.5 font-mono">{sc.tauxCouvertureFoncierPct}%</td>
                      <td className="p-2.5 font-mono">{sc.espacesVertsM2Hab} m²</td>
                      <td className="p-2.5">
                        {sc.isRecommended ? (
                          <span className="font-semibold text-blue-700">{msg(language, 'موصى به', 'Recommandé', 'Recommended')}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-[11px] text-slate-700">
              {language === 'ar' ? snapshot.scenarios.tradeoffsAr : snapshot.scenarios.tradeoffsFr}
            </div>
          </div>

          {/* Regulatory Balance Table */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {msg(language, 'الموازنة التنظيمية للمشروع (Bilan Réglementaire)', 'Bilan Réglementaire & Contrôle de Conformité', 'Regulatory Compliance Matrix')}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <input
                  type="text"
                  placeholder={msg(language, 'قاعدة مخصصة...', 'Règle POS...', 'Custom rule...')}
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg"
                />
                <select value={newRuleComp} onChange={(e) => setNewRuleComp(e.target.value as '<=' | '>=')} className="px-2 py-1 border border-slate-200 rounded-lg bg-white font-mono">
                  <option value="<=">&le;</option>
                  <option value=">=">&ge;</option>
                </select>
                <input type="number" step="0.1" value={newRuleReq} onChange={(e) => setNewRuleReq(e.target.value)} className="w-16 px-2 py-1 border border-slate-200 rounded-lg font-mono" title="Norme" />
                <input type="number" step="0.1" value={newRuleProj} onChange={(e) => setNewRuleProj(e.target.value)} className="w-16 px-2 py-1 border border-slate-200 rounded-lg font-mono" title="Projet" />
                <button type="button" onClick={handleAddCustomRule} className="px-2.5 py-1 bg-blue-600 text-white rounded-lg font-semibold">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs" data-testid="regulatory-balance-table">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-2.5">{msg(language, 'القاعدة التنظيمية', 'Règle', 'Rule')}</th>
                    <th className="p-2.5">{msg(language, 'المطلوب', 'Exigence', 'Required')}</th>
                    <th className="p-2.5">{msg(language, 'المشروع', 'Projet', 'Project')}</th>
                    <th className="p-2.5">{msg(language, 'الفارق', 'Écart', 'Deviation')}</th>
                    <th className="p-2.5">{msg(language, 'الحالة', 'Statut', 'Status')}</th>
                    <th className="p-2.5">{msg(language, 'المصدر', 'Source', 'Source')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.regulatory.map((r) => (
                    <tr key={r.id}>
                      <td className="p-2.5 font-semibold text-slate-900">{language === 'ar' ? r.ruleNameAr : r.ruleNameFr}</td>
                      <td className="p-2.5 font-mono">{formatUrbanValue(r.requiredValue, r.unit)}</td>
                      <td className="p-2.5 font-mono">{formatUrbanValue(r.projectValue, r.unit)}</td>
                      <td className="p-2.5 font-mono">{r.deviation === null ? '—' : `${r.deviation > 0 ? '+' : ''}${r.deviation} ${r.unit}`}</td>
                      <td className="p-2.5">
                        <span className={`font-semibold text-[11px] ${
                          r.status === 'conforme'
                            ? 'text-emerald-700'
                            : r.status === 'non_conforme'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}>
                          {r.status === 'conforme'
                            ? msg(language, 'مطابق', 'Conforme', 'Compliant')
                            : r.status === 'non_conforme'
                            ? msg(language, 'غير مطابق', 'Non conforme', 'Non-compliant')
                            : msg(language, 'للمراجعة / غير محدد', 'À vérifier', 'Check')}
                        </span>
                      </td>
                      <td className="p-2.5 text-[11px] text-slate-500">{r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: AUTOMATED 16-SECTION STUDY REPORT + CENTRAL EXPORTS
         ===================================================================== */}
      {subTab === 'rapport_16' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:border-none">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {msg(language, 'التقرير الفني الآلي الكامل للدراسة العمرانية (16 قسماً)', 'Rapport Technique Automatisé d’Étude Urbaine (16 Sections)', 'Automated 16-Section Technical Report')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {snapshot.report.officeName} &middot; {snapshot.report.studyTitle} ({snapshot.report.studyRef})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={handleExportWorkbook}
                data-testid="export-excel-report-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel (.xls)</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsvReport}
                data-testid="export-csv-report-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg"
              >
                <Download className="w-4 h-4 text-blue-600" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportProjectGeoJson}
                data-testid="export-geojson-report-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg"
              >
                <Save className="w-4 h-4 text-indigo-600" />
                <span>GeoJSON</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
              >
                <Printer className="w-4 h-4" />
                <span>{msg(language, 'طباعة PDF', 'Imprimer PDF', 'Print PDF')}</span>
              </button>
            </div>
          </div>

          {/* 16 Sections Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="report-16-sections">
            {snapshot.report.sections.map((sec) => (
              <div key={sec.number} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    {language === 'ar' ? sec.titleAr : sec.titleFr}
                  </h3>
                  <span className="font-mono text-[10px] text-slate-400">#{sec.number}/16</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {language === 'ar' ? sec.summaryAr : sec.summaryFr}
                </p>
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-mono text-slate-600">
                  {sec.keyMetrics.map((km, idx) => (
                    <span key={idx}>
                      {km.label}: <strong className="text-slate-900">{km.value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
