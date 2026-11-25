/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Client,
  Project,
  UrbanStudy,
  GisLayer,
  UrbanFacilityItem,
  QuantityTakeoffItem,
  TerrainModelItem,
  Parcel,
  SurveyMission,
  Staff,
  Equipment,
  Quote,
  Invoice,
  Expense,
  TechnicalReport,
  CalendarEvent,
  SavedEpicWorkspace,
} from '../types/index.ts';
import { CNERU_DEFAULT_TOL } from './urbanStandardsDZ.ts';
import {
  StudyModuleId,
  StudyTypeId,
  getStudyType,
  studyRequiresInput,
} from '../domain/studyTypes.ts';

export const EXAMPLE_STUDY_ID = 'example-study-001';
export const EXAMPLE_PROJECT_ID = 'example-dos-dz-001';

export interface CreateEmptyProjectInput {
  title: string;
  reference?: string;
  /** Study type from the registry. Defaults to 'custom'. */
  studyType?: StudyTypeId;
  /** Modules explicitly selected by the user (defaults to type defaults). */
  enabledModules?: StudyModuleId[];
  clientId?: string;
  description?: string;
  objectives?: string;
  commune: string;
  wilaya: string;
  /** Attach the new study to an existing parent project instead of creating one. */
  existingProjectId?: string;
  /** Legacy field kept for old callers. */
  planningStage?: UrbanStudy['planningStage'];
  crs?: string;
  grossAreaHa?: number;
  targetPopulation?: number;
  householdSize?: number;
}

const STUDY_TYPE_TO_PROJECT_TYPE: Partial<Record<StudyTypeId, Project['type']>> = {
  residential_neighborhood: 'lotissement_zac',
  urban_master_plan: 'pos_pau',
  urban_study: 'sig_etude',
  public_park: 'sig_etude',
  green_space: 'sig_etude',
  site_planning: 'sig_etude',
  public_facility: 'sig_etude',
  road_project: 'voirie_reseaux',
  vrd_project: 'voirie_reseaux',
  topographic_survey: 'levee_topo',
  construction_project: 'implantation',
  infrastructure_project: 'voirie_reseaux',
  environmental_study: 'sig_etude',
  custom: 'sig_etude',
};

const STUDY_TYPE_TO_STAGE: Partial<Record<StudyTypeId, UrbanStudy['planningStage']>> = {
  urban_master_plan: 'pos_pau',
  residential_neighborhood: 'lotissement_zac',
  urban_study: 'diagnostic',
  environmental_study: 'etude_impact',
};

/**
 * Creates a strictly empty, isolated Project + Study workspace.
 * - Zero demo data, zero AOI, zero buildings, zero roads, zero facilities.
 * - Urban programming inputs (population, household size, growth) are only
 *   initialised when the study type actually requires them; otherwise they
 *   stay at 0 / undefined and the programming module is not enabled.
 */
export function createEmptyProjectWorkspace(input: CreateEmptyProjectInput): {
  project: Project | null;
  study: UrbanStudy;
  epicWorkspace: SavedEpicWorkspace;
} {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const studyId = `study_${ts}_${rand}`;
  const projectId = input.existingProjectId || `proj_${ts}_${rand}`;
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const reference = input.reference?.trim() || `PRJ-${new Date().getFullYear()}-${rand}`;
  const title = input.title.trim() || reference;
  const commune = input.commune.trim() || '';
  const wilaya = input.wilaya.trim() || '';
  const crs = input.crs?.trim() || 'EPSG:4326 (WGS 84)';
  const studyType: StudyTypeId = input.studyType || 'custom';
  const typeSpec = getStudyType(studyType);
  const enabledModules =
    input.enabledModules && input.enabledModules.length > 0 ? input.enabledModules : typeSpec.defaultModules;

  const needsProgramming = studyRequiresInput({ studyType, enabledModules }, 'urban_programming');

  const grossAreaHa = Number.isFinite(input.grossAreaHa) && (input.grossAreaHa ?? 0) > 0 ? Number(input.grossAreaHa) : 0;
  const targetPopulation =
    needsProgramming && Number.isFinite(input.targetPopulation) && (input.targetPopulation ?? 0) > 0
      ? Math.round(Number(input.targetPopulation))
      : 0;
  const tol =
    needsProgramming && Number.isFinite(input.householdSize) && (input.householdSize ?? 0) > 0
      ? Number(input.householdSize)
      : CNERU_DEFAULT_TOL;

  const project: Project | null = input.existingProjectId
    ? null
    : {
        id: projectId,
        reference,
        title,
        clientId: input.clientId || '',
        type: STUDY_TYPE_TO_PROJECT_TYPE[studyType] || 'sig_etude',
        status: 'en_cours',
        location: [commune, wilaya].filter(Boolean).join(', ') || '—',
        startDate: today,
        deadline: '',
        budget: 0,
        description: input.description || '',
        isExample: false,
        lastOpenedAt: nowIso,
        createdAt: today,
      };

  const study: UrbanStudy = {
    id: studyId,
    reference,
    projectId,
    studyType,
    enabledModules,
    clientId: input.clientId || undefined,
    description: input.description || undefined,
    objectives: input.objectives || undefined,
    title,
    studyAreaName: [commune, wilaya].filter(Boolean).join(' — ') || title,
    commune,
    wilaya,
    planningStage: input.planningStage || STUDY_TYPE_TO_STAGE[studyType] || 'diagnostic',
    grossAreaHa,
    targetPopulation,
    householdSize: tol,
    totalDwellings: 0,
    zoning: {
      residentialCollectiveM2: 0,
      residentialIndividualM2: 0,
      publicFacilitiesM2: 0,
      roadsCirculationM2: 0,
      greenSpacesParksM2: 0,
      commercialActivitiesM2: 0,
      undevelopedReserveM2: 0,
    },
    ratios: {
      cos: 0,
      ces: 0,
      grossDensityHabHa: grossAreaHa > 0 && targetPopulation > 0 ? Number((targetPopulation / grossAreaHa).toFixed(1)) : 0,
      netDensityHabHa: 0,
      dwellingsPerHa: 0,
      greenSpacePerCapitaM2: 0,
    },
    crs,
    assumptionsNotes: '',
    // Programming configuration is only created for studies that need it.
    // Growth rate is left at 0 (user must provide it) – never a silent default.
    programmingConfig: needsProgramming
      ? {
          populationActuelle: targetPopulation,
          tauxAccroissementPct: 0,
          horizonAnnees: 10,
          periodeReference: `${new Date().getFullYear()}–${new Date().getFullYear() + 10}`,
          scenario: 'court_terme',
          tol,
          cityClassOverride: 'auto',
          preferredSource: 'cneru_1995',
          aefTypology: 'auto',
          cemBase: 'auto',
          includeOutsideProgram: false,
        }
      : undefined,
    dssState: {
      roads: [],
      candidateSites: [],
      scenarios: [],
      historicalData: targetPopulation > 0 ? [{ year: new Date().getFullYear(), population: targetPopulation }] : [],
      surfaceBatieM2: 0,
      logementsExistants: 0,
      epicConfig: {
        sourceMode: 'study_layers',
        cellSize: 100,
        enableChangeDetection: false,
        baselineDate: '2018-01-01',
        enableSpectralQuery: false,
        manualLabels: {},
      },
    },
    isExample: false,
    lastOpenedAt: nowIso,
    updatedAt: today,
  };

  const epicWorkspace: SavedEpicWorkspace = {
    studyId,
    projectId,
    aoiRing: null,
    config: {
      sourceMode: 'study_layers',
      cellSize: 100,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
    rawCollection: null,
    uploadedCollection: null,
    uploadedFileName: null,
    uploadedCrs: null,
    baselineCollection: null,
    acquisitionReport: null,
    epicResult: null,
    urbanDiagnosis: null,
    updatedAt: nowIso,
  };

  return { project, study, epicWorkspace };
}

export interface ExampleProjectBundle {
  clients: Client[];
  projects: Project[];
  urbanStudies: UrbanStudy[];
  gisLayers: GisLayer[];
  facilities: UrbanFacilityItem[];
  quantityItems: QuantityTakeoffItem[];
  terrainModels: TerrainModelItem[];
  parcels: Parcel[];
  staff: Staff[];
  equipment: Equipment[];
  missions: SurveyMission[];
  quotes: Quote[];
  invoices: Invoice[];
  expenses: Expense[];
  reports: TechnicalReport[];
  events: CalendarEvent[];
  epicWorkspace: SavedEpicWorkspace;
}

/**
 * Isolated optional Example Project (Chéraga Ouest POS 45ha).
 * Never loaded automatically on boot; only loaded when the user explicitly selects "Example Project".
 */
export function buildExampleProjectBundle(): ExampleProjectBundle {
  const nowIso = new Date().toISOString();

  const clients: Client[] = [
    {
      id: 'ex-cli-dz-001',
      code: 'CLI-EX-01',
      name: 'EURL Promotion Immobilière El Djazaïr',
      type: 'entreprise',
      contactPerson: 'السيد عبد القادر عماري (المدير التقني)',
      phone: '+213 (0) 550 88 99 00',
      email: 'direction@eldjazair-promotion.dz',
      address: 'حي الأعمال، باب الزوار، الجزائر العاصمة',
      notes: 'مثال تعليمي — شركة ترقية عقارية معتمدة.',
      createdAt: '2026-01-10',
    },
    {
      id: 'ex-cli-dz-003',
      code: 'CLI-EX-03',
      name: 'مديرية التعمير والهندسة المعمارية والبناء لولاية الجزائر (DUAC)',
      type: 'collectivite',
      contactPerson: 'مديرية التخطيط والتهيئة الحضرية',
      phone: '+213 (0) 21 74 11 22',
      email: 'urbanisme@duac-alger.dz',
      address: 'شارع العقيد عميروش، الجزائر العاصمة',
      notes: 'مثال تعليمي — دراسات مخططات شغل الأراضي (POS).',
      createdAt: '2026-01-20',
    },
  ];

  const projects: Project[] = [
    {
      id: EXAMPLE_PROJECT_ID,
      reference: 'EX-POS-2026-01',
      title: '[مثال تطبيقي] دراسة مخطط شغل الأراضي (POS) الشراقة غرب 45 هكتار',
      clientId: 'ex-cli-dz-003',
      type: 'pos_pau',
      status: 'en_cours',
      location: 'شراقة غرب، الجزائر العاصمة (Chéraga Ouest, Alger)',
      startDate: '2026-01-15',
      deadline: '2026-06-30',
      budget: 8500000,
      description: 'مشروع نموذجي للتعرف على وظائف المنصة (لا يُستخدم كمصدر افتراضي للمشاريع الجديدة).',
      assignedLeader: 'المهندس كريم بلقاسم',
      parcelsCount: 1,
      isExample: true,
      lastOpenedAt: nowIso,
      createdAt: '2026-01-15',
    },
  ];

  const urbanStudies: UrbanStudy[] = [
    {
      id: EXAMPLE_STUDY_ID,
      reference: 'EX-POS-2026-01',
      projectId: EXAMPLE_PROJECT_ID,
      title: '[مثال تطبيقي] مخطط شغل الأراضي (POS n° 04) - الشراقة غرب',
      studyAreaName: 'منطقة التوسع العمراني الشراقة غرب (Chéraga Ouest)',
      commune: 'الشراقة (Chéraga)',
      wilaya: 'الجزائر العاصمة (Alger)',
      planningStage: 'pos_pau',
      studyType: 'urban_master_plan',
      grossAreaHa: 45.0,
      targetPopulation: 12500,
      householdSize: 5.0,
      totalDwellings: 2500,
      zoning: {
        residentialCollectiveM2: 135000,
        residentialIndividualM2: 54000,
        publicFacilitiesM2: 67500,
        roadsCirculationM2: 90000,
        greenSpacesParksM2: 58500,
        commercialActivitiesM2: 27000,
        undevelopedReserveM2: 18000,
      },
      ratios: {
        cos: 1.25,
        ces: 0.35,
        grossDensityHabHa: 277.8,
        netDensityHabHa: 661.4,
        dwellingsPerHa: 55.6,
        greenSpacePerCapitaM2: 4.7,
      },
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      assumptionsNotes: 'مشروع نموذجي تعليمي معزول عن مشاريع المكتب الفعلية.',
      isExample: true,
      lastOpenedAt: nowIso,
      updatedAt: '2026-02-18',
    },
  ];

  const gisLayers: GisLayer[] = [
    {
      id: 'ex-layer-01',
      studyId: EXAMPLE_STUDY_ID,
      name: 'محيط الدراسة الإجمالي (Périmètre d’Étude POS)',
      type: 'vector_polygon',
      color: '#2563eb',
      visible: true,
      opacity: 0.85,
      featuresCount: 1,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'ex-feat-perim',
          name: 'محيط الشراقة غرب',
          category: 'perimetre_etude',
          areaM2: 450000,
          lengthM: 2800,
          properties: { designation: 'Zone ZAC Ouest', code: 'POS-04' },
          coordinates: [
            [503800, 365000],
            [504700, 365000],
            [504700, 364500],
            [503800, 364500],
            [503800, 365000],
          ],
        },
      ],
      description: 'الحدود الإدارية والهندسية لمنطقة المثال 45 هكتار',
    },
    {
      id: 'ex-layer-02',
      studyId: EXAMPLE_STUDY_ID,
      name: 'الهيكل والشبكة الطرقية المقترحة (Réseau Viaire)',
      type: 'vector_line',
      color: '#dc2626',
      visible: true,
      opacity: 0.9,
      featuresCount: 2,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'ex-road-01',
          name: 'شارع رئيسي مهيكل بعرض 25م',
          category: 'voirie_principale',
          lengthM: 900,
          properties: { empriseM: 25, type: 'Collectrice' },
          coordinates: [
            [503800, 364750],
            [504700, 364750],
          ],
        },
        {
          id: 'ex-road-02',
          name: 'طريق توزيعي بعرض 16م',
          category: 'voirie_secondaire',
          lengthM: 500,
          properties: { empriseM: 16, type: 'Distributrice' },
          coordinates: [
            [504250, 365000],
            [504250, 364500],
          ],
        },
      ],
    },
    {
      id: 'ex-layer-03',
      studyId: EXAMPLE_STUDY_ID,
      name: 'مواقع التجهيزات العمومية (Équipements Publics)',
      type: 'vector_point',
      color: '#7c3aed',
      visible: true,
      opacity: 1.0,
      featuresCount: 4,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'ex-eq-p1',
          name: 'مجمع مدرسي ابتدائي 12 قسم',
          category: 'education',
          properties: { capacite: '360 élèves', surfaceM2: 3500 },
          coordinates: [504100, 364850],
        },
        {
          id: 'ex-eq-p2',
          name: 'متوسطة قاعدة 6 (CEM)',
          category: 'education',
          properties: { capacite: '600 élèves', surfaceM2: 6500 },
          coordinates: [504450, 364850],
        },
        {
          id: 'ex-eq-p3',
          name: 'عيادة متعددة الخدمات (Polyclinique)',
          category: 'sante',
          properties: { consultations: '150/jour', surfaceM2: 4200 },
          coordinates: [504100, 364650],
        },
        {
          id: 'ex-eq-p4',
          name: 'مسجد جامع مع مدرسة قرآنية',
          category: 'culte',
          properties: { capacite: '1200 fidèles', surfaceM2: 4000 },
          coordinates: [504350, 364750],
        },
      ],
    },
  ];

  const facilities: UrbanFacilityItem[] = [
    {
      id: 'ex-fac-01',
      studyId: EXAMPLE_STUDY_ID,
      category: 'education',
      name: 'مجمع مدرسي ابتدائي 12 قسماً (École Primaire)',
      standardNorm: 'مدرسة لكل 2 000 إلى 2 500 نسمة (معيار وطني)',
      requiredAreaM2: 3200,
      providedAreaM2: 3500,
      capacity: '360 تلميذ',
      status: 'prevu',
      locationZone: 'الحي السكني الشمالي (Îlot Nord-A)',
    },
    {
      id: 'ex-fac-02',
      studyId: EXAMPLE_STUDY_ID,
      category: 'education',
      name: 'متوسطة قاعدة 6 أقسام (CEM Base 6)',
      standardNorm: 'متوسطة لكل 6 000 إلى 8 000 نسمة',
      requiredAreaM2: 6000,
      providedAreaM2: 6500,
      capacity: '600 متمدرس',
      status: 'prevu',
      locationZone: 'القطب المركزي للخدمات (Pôle Central)',
    },
    {
      id: 'ex-fac-03',
      studyId: EXAMPLE_STUDY_ID,
      category: 'sante',
      name: 'عيادة متعددة الخدمات ومركز أمومة (Polyclinique)',
      standardNorm: 'عيادة لكل 10 000 إلى 15 000 نسمة',
      requiredAreaM2: 4000,
      providedAreaM2: 4200,
      capacity: 'استيعاب 150 استشارة يومياً',
      status: 'prevu',
      locationZone: 'محور الطريق المهيكل 25م',
    },
    {
      id: 'ex-fac-04',
      studyId: EXAMPLE_STUDY_ID,
      category: 'culte',
      name: 'مسجد جامع مع مدرسة قرآنية ومركز ثقافي',
      standardNorm: 'مسجد حي لكل 2 500 إلى 3 000 نسمة',
      requiredAreaM2: 3500,
      providedAreaM2: 4000,
      capacity: '1 200 مصلٍ',
      status: 'prevu',
      locationZone: 'الساحة الحضرية المركزية',
    },
  ];

  const quantityItems: QuantityTakeoffItem[] = [
    {
      id: 'ex-qto-01',
      projectId: EXAMPLE_PROJECT_ID,
      studyId: EXAMPLE_STUDY_ID,
      category: 'terrassement',
      itemCode: 'TR-01',
      description: 'حفر عام في الأراضي العادية لفتح المسارات ومنصات البناء',
      unit: 'm³',
      quantity: 65000,
      unitPriceDZD: 450,
      totalDZD: 29250000,
    },
    {
      id: 'ex-qto-02',
      projectId: EXAMPLE_PROJECT_ID,
      studyId: EXAMPLE_STUDY_ID,
      category: 'voirie_chaussee',
      itemCode: 'VRD-01',
      description: 'طبقة أساس من الحصى المكسر 0/31.5 سمك 20 سم',
      unit: 'm²',
      quantity: 45000,
      unitPriceDZD: 1100,
      totalDZD: 49500000,
    },
  ];

  // No drone/terrain product in the example: volumes must come from real survey/drone processing.
  const terrainModels: TerrainModelItem[] = [];

  const parcels: Parcel[] = [
    {
      id: 'ex-parc-dz-001',
      reference: 'Section 06 - Îlot 22 - Parcelle Ex-01',
      titleNumber: 'دفتر عقاري مثالي رقم EX-004812/Alger',
      ownerName: 'EURL Promotion Immobilière El Djazaïr',
      projectId: EXAMPLE_PROJECT_ID,
      clientId: 'ex-cli-dz-001',
      areaM2: 25000,
      perimeterM: 640,
      location: 'الشراقة غرب، الجزائر العاصمة',
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      status: 'actif',
      createdAt: '2026-02-02',
      points: [
        { id: 'ex-pt-1', name: 'B1', easting: 503800, northing: 365000, elevation: 164.5, code: 'BORNE' },
        { id: 'ex-pt-2', name: 'B2', easting: 504700, northing: 365000, elevation: 166.1, code: 'BORNE' },
        { id: 'ex-pt-3', name: 'B3', easting: 504700, northing: 364500, elevation: 162.8, code: 'BORNE' },
        { id: 'ex-pt-4', name: 'B4', easting: 503800, northing: 364500, elevation: 161.2, code: 'BORNE' },
      ],
    },
  ];

  const epicWorkspace: SavedEpicWorkspace = {
    studyId: EXAMPLE_STUDY_ID,
    projectId: EXAMPLE_PROJECT_ID,
    aoiRing: null, // Computed strictly from ex-layer-01 when opened if user hasn't drawn one
    config: {
      sourceMode: 'study_layers',
      cellSize: 100,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
    rawCollection: null,
    uploadedCollection: null,
    uploadedFileName: null,
    uploadedCrs: null,
    baselineCollection: null,
    acquisitionReport: null,
    epicResult: null,
    urbanDiagnosis: null,
    updatedAt: nowIso,
  };

  return {
    clients,
    projects,
    urbanStudies,
    gisLayers,
    facilities,
    quantityItems,
    terrainModels,
    parcels,
    staff: [],
    equipment: [],
    missions: [],
    quotes: [],
    invoices: [],
    expenses: [],
    reports: [],
    events: [],
    epicWorkspace,
  };
}
