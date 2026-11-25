/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Dexie, { type EntityTable } from 'dexie';
import {
  Parcel,
  Client,
  Project,
  SurveyMission,
  Staff,
  Equipment,
  Quote,
  Invoice,
  Expense,
  TechnicalReport,
  CalendarEvent,
  OfficeSettings,
  UrbanStudy,
  GisLayer,
  UrbanFacilityItem,
  QuantityTakeoffItem,
  TerrainModelItem,
  StandardNormEntry,
  AuditLogEntry,
  GnssSession,
  EpicToProgrammingHandoff,
  SavedTerrainAnalysis,
  SavedEpicWorkspace,
} from '../types/index.ts';
import { buildExampleProjectBundle, EXAMPLE_STUDY_ID } from '../data/exampleProjectData.ts';

export class GeoSurveyDatabase extends Dexie {
  parcels!: EntityTable<Parcel, 'id'>;
  clients!: EntityTable<Client, 'id'>;
  projects!: EntityTable<Project, 'id'>;
  missions!: EntityTable<SurveyMission, 'id'>;
  staff!: EntityTable<Staff, 'id'>;
  equipment!: EntityTable<Equipment, 'id'>;
  quotes!: EntityTable<Quote, 'id'>;
  invoices!: EntityTable<Invoice, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  reports!: EntityTable<TechnicalReport, 'id'>;
  events!: EntityTable<CalendarEvent, 'id'>;
  settings!: EntityTable<OfficeSettings & { id: string }, 'id'>;

  // Urban Planning & GIS Extensions
  urbanStudies!: EntityTable<UrbanStudy, 'id'>;
  gisLayers!: EntityTable<GisLayer, 'id'>;
  facilities!: EntityTable<UrbanFacilityItem, 'id'>;
  quantityItems!: EntityTable<QuantityTakeoffItem, 'id'>;
  terrainModels!: EntityTable<TerrainModelItem, 'id'>;
  customNorms!: EntityTable<StandardNormEntry, 'id'>;
  auditLogs!: EntityTable<AuditLogEntry, 'id'>;
  gnssSessions!: EntityTable<GnssSession, 'id'>;
  epicHandoffs!: EntityTable<EpicToProgrammingHandoff, 'studyId'>;
  terrainAnalyses!: EntityTable<SavedTerrainAnalysis, 'id'>;
  epicWorkspaces!: EntityTable<SavedEpicWorkspace, 'studyId'>;

  constructor() {
    super('EPIC_Lab_DB_DZ_v2');
    this.version(1).stores({
      parcels: 'id, reference, titleNumber, ownerName, projectId, clientId, status, createdAt',
      clients: 'id, code, name, type, phone, email, createdAt',
      projects: 'id, reference, title, clientId, type, status, startDate, deadline',
      missions: 'id, reference, projectId, status, datePlanned',
      staff: 'id, name, role, status',
      equipment: 'id, reference, category, condition',
      quotes: 'id, reference, clientId, projectId, status, date',
      invoices: 'id, reference, clientId, projectId, status, date, dueDate',
      expenses: 'id, reference, category, date, projectId',
      reports: 'id, reference, category, projectId, date',
      events: 'id, date, type, projectId',
      settings: 'id',
      urbanStudies: 'id, reference, projectId, commune, wilaya, planningStage',
      gisLayers: 'id, studyId, name, type, visible',
      facilities: 'id, studyId, category, status',
      quantityItems: 'id, projectId, category, itemCode',
      terrainModels: 'id, projectId, title, type',
    });
    this.version(2).stores({
      customNorms: 'id, code, category, origin, version, active',
      auditLogs: 'id, studyId, date, parameter',
    });
    this.version(3).stores({
      gnssSessions: 'id, projectId, missionId, createdAt, mode',
      epicHandoffs: 'studyId, transferredAt',
    });
    this.version(4).stores({
      terrainAnalyses: 'id, projectId, gnssSessionId, createdAt',
    });
    this.version(5).stores({
      epicWorkspaces: 'studyId, projectId, updatedAt',
    });
  }
}

export const db = new GeoSurveyDatabase();

export const defaultSettings: OfficeSettings = {
  officeName: 'EPIC Lab - مكتب الدراسات التقنية والطوبوغرافية',
  subTitle: 'Bureau d’Études Techniques, Topographiques, Urbanisme & SIG Algérie',
  cabinetLeader: 'المهندس كريم بلقاسم (خبير عقاري ومهندس دولة في التعمير)',
  orderNumber: 'الهيئة الوطنية للمهندسين الخبراء العقاريين OGEF n° 16-324',
  address: '14 نهج ديدوش مراد، الجزائر العاصمة (16000 Alger)',
  phone: '+213 (0) 23 45 67 89 / +213 (0) 550 12 34 56',
  email: 'contact@epiclab-algerie.dz',
  website: 'www.epiclab-algerie.dz',
  taxId: 'NIF: 001616092817294 / NIS: 1984201',
  currency: 'DZD',
  defaultCRS: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
  defaultTaxRate: 19,
  rtklibPath: '',
};

export async function initializeOfficeSettingsOnly() {
  const existing = await db.settings.get('default');
  if (!existing) {
    await db.settings.put({
      id: 'default',
      ...defaultSettings,
    });
  }
}

export async function loadExampleProjectIntoDb(): Promise<string> {
  await initializeOfficeSettingsOnly();
  const bundle = buildExampleProjectBundle();
  await db.transaction(
    'rw',
    [
      db.clients,
      db.projects,
      db.urbanStudies,
      db.gisLayers,
      db.facilities,
      db.quantityItems,
      db.terrainModels,
      db.parcels,
      db.epicWorkspaces,
    ],
    async () => {
      await db.clients.bulkPut(bundle.clients);
      await db.projects.bulkPut(bundle.projects);
      await db.urbanStudies.bulkPut(bundle.urbanStudies);
      await db.gisLayers.bulkPut(bundle.gisLayers);
      await db.facilities.bulkPut(bundle.facilities);
      await db.quantityItems.bulkPut(bundle.quantityItems);
      await db.terrainModels.bulkPut(bundle.terrainModels);
      await db.parcels.bulkPut(bundle.parcels);
      await db.epicWorkspaces.put(bundle.epicWorkspace);
    }
  );
  return EXAMPLE_STUDY_ID;
}

export async function deleteProjectWorkspace(studyId: string, projectId?: string): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.urbanStudies,
      db.projects,
      db.gisLayers,
      db.facilities,
      db.quantityItems,
      db.epicWorkspaces,
      db.epicHandoffs,
    ],
    async () => {
      await db.urbanStudies.delete(studyId);
      if (projectId) await db.projects.delete(projectId);
      await db.gisLayers.where('studyId').equals(studyId).delete();
      await db.facilities.where('studyId').equals(studyId).delete();
      await db.quantityItems.where('projectId').equals(studyId).delete();
      await db.epicWorkspaces.delete(studyId);
      await db.epicHandoffs.delete(studyId);
    }
  );
}

export async function initializeDatabaseWithSeedData() {
  const count = await db.parcels.count();
  if (count > 0) return; // Already seeded

  // 1. Settings
  await db.settings.put({
    id: 'default',
    ...defaultSettings,
  });

  // 2. Algerian Clients
  const seedClients: Client[] = [
    {
      id: 'cli-dz-001',
      code: 'CLI-2026-DZ01',
      name: 'EURL Promotion Immobilière El Djazaïr',
      type: 'entreprise',
      contactPerson: 'السيد عبد القادر عماري (المدير التقني)',
      phone: '+213 (0) 550 88 99 00',
      email: 'direction@eldjazair-promotion.dz',
      address: 'حي الأعمال، باب الزوار، الجزائر العاصمة',
      notes: 'شركة ترقية عقارية معتمدة. مشاريع سكنية وتجزئات عقارية.',
      createdAt: '2026-01-10',
    },
    {
      id: 'cli-dz-002',
      code: 'CLI-2026-DZ02',
      name: 'السيد كريم بن علي (M. Karim Benali)',
      type: 'particulier',
      contactPerson: 'السيد كريم بن علي',
      phone: '+213 (0) 661 22 33 44',
      email: 'k.benali@gmail.com',
      address: 'طريق عين البنيان، الشراقة، الجزائر العاصمة',
      notes: 'مالك عقاري فردي. إعداد محضر التحديد والترسيم للحصول على الدفتر العقاري.',
      createdAt: '2026-02-05',
    },
    {
      id: 'cli-dz-003',
      code: 'CLI-2026-DZ03',
      name: 'مديرية التعمير والهندسة المعمارية والبناء لولاية الجزائر (DUAC)',
      type: 'collectivite',
      contactPerson: 'مديرية التخطيط والتهيئة الحضرية',
      phone: '+213 (0) 21 74 11 22',
      email: 'urbanisme@duac-alger.dz',
      address: 'شارع العقيد عميروش، الجزائر العاصمة',
      notes: 'دراسات مخططات شغل الأراضي (POS)، والتحاليل الحضرية ومشاريع التهيئة والتجهيز.',
      createdAt: '2026-01-20',
    },
  ];
  await db.clients.bulkAdd(seedClients);

  // 3. Algerian Projects (Dossiers)
  const seedProjects: Project[] = [
    {
      id: 'dos-dz-001',
      reference: 'DOS-2026-DZ01',
      title: 'دراسة مخطط شغل الأراضي (POS) منطقة التوسع الحضري الشراقة غرب 45 هكتار',
      clientId: 'cli-dz-003',
      type: 'pos_pau',
      status: 'en_cours',
      location: 'شراقة غرب، الجزائر العاصمة (Chéraga Ouest, Alger)',
      startDate: '2026-01-15',
      deadline: '2026-06-30',
      budget: 8500000,
      description: 'مخطط شغل الأراضي رقم 04: الرفع الطوبوغرافي، برمجة 2500 مسكن، التجهيزات العمومية ومخطط التهيئة الحضرية وشبكات VRD.',
      assignedLeader: 'المهندس كريم بلقاسم',
      parcelsCount: 1,
      createdAt: '2026-01-15',
    },
    {
      id: 'dos-dz-002',
      reference: 'DOS-2026-DZ02',
      title: 'مسح وتحديد عقاري لمجمع سكني حيدرة 2.5 هكتار',
      clientId: 'cli-dz-001',
      type: 'bornage',
      status: 'en_cours',
      location: 'حيدرة، الجزائر العاصمة (Hydra, Alger)',
      startDate: '2026-02-01',
      deadline: '2026-04-30',
      budget: 1850000,
      description: 'تحديد حدود الملكية، الربط بشبكة الجيوديسيا الوطنية، وضع الشواهد وإعداد الملف التقني لمسح الأراضي والحفظ العقاري.',
      assignedLeader: 'المهندس كريم بلقاسم',
      parcelsCount: 1,
      createdAt: '2026-02-01',
    },
    {
      id: 'dos-dz-003',
      reference: 'DOS-2026-DZ03',
      title: 'إعداد محضر التحديد والترسيم لقطعة أرض شراقة 650 م²',
      clientId: 'cli-dz-002',
      type: 'bornage',
      status: 'en_cours',
      location: 'شراقة، الجزائر العاصمة (Chéraga, Alger)',
      startDate: '2026-02-15',
      deadline: '2026-03-25',
      budget: 350000,
      description: 'رفع الحالة الراهنة، تثبيت 4 شواهد تحديد، محضر حضوري للمجاورين وطلب الدفتر العقاري.',
      assignedLeader: 'المهندس طارق بوزيد',
      parcelsCount: 1,
      createdAt: '2026-02-15',
    },
  ];
  await db.projects.bulkAdd(seedProjects);

  // 4. Urban Studies (POS / Master Planning)
  const seedUrbanStudies: UrbanStudy[] = [
    {
      id: 'study-001',
      reference: 'POS-2026-DZ01',
      projectId: 'dos-dz-001',
      title: 'مخطط شغل الأراضي (POS n° 04) - منطقة التوسع العمراني الشراقة غرب',
      studyAreaName: 'منطقة التوسع العمراني الشراقة غرب (Chéraga Ouest)',
      commune: 'الشراقة (Chéraga)',
      wilaya: 'الجزائر العاصمة (Alger)',
      planningStage: 'pos_pau',
      grossAreaHa: 45.0, // 45 Hectares
      targetPopulation: 12500, // 12,500 habitants
      householdSize: 5.0, // 5 personnes/ménage
      totalDwellings: 2500, // 2,500 logements
      zoning: {
        residentialCollectiveM2: 135000, // 30% Sكن جماعي وشبه جماعي
        residentialIndividualM2: 54000, // 12% سكن فردي متدرج
        publicFacilitiesM2: 67500, // 15% تجهيزات عمومية (مدارس، عيادة، مسجد، إلخ)
        roadsCirculationM2: 90000, // 20% شبكة طرق رئيسية وثانوية ومواقف
        greenSpacesParksM2: 58500, // 13% مساحات خضراء وحدائق أحياء
        commercialActivitiesM2: 27000, // 6% أنظمة تجارية وخدمات القرب
        undevelopedReserveM2: 18000, // 4% حزام حماية وارتفاقات أودية
      },
      ratios: {
        cos: 1.25, // Coefficient d'Occupation du Sol
        ces: 0.35, // Coefficient d'Emprise au Sol
        grossDensityHabHa: 277.8, // 12500 hab / 45 ha = 277.8 hab/ha
        netDensityHabHa: 661.4, // Densité nette résidentielle
        dwellingsPerHa: 55.6, // 2500 log / 45 ha = 55.6 log/ha
        greenSpacePerCapitaM2: 4.7, // 58500 m² / 12500 hab = 4.68 m²/hab
      },
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      assumptionsNotes: 'دراسة معتمدة استناداً إلى توجيهات المخطط التوجيهي للتهيئة والتعمير (PDAU Alger). المعايير المعتمدة مطابقة لمقاييس وزارة السكن والعمران.',
      updatedAt: '2026-02-18',
    },
  ];
  await db.urbanStudies.bulkAdd(seedUrbanStudies);

  // 5. GIS Layers for Spatial Analysis
  const seedGisLayers: GisLayer[] = [
    {
      id: 'layer-01',
      studyId: 'study-001',
      name: 'محيط الدراسة الإجمالي (Périmètre d’Étude POS)',
      type: 'vector_polygon',
      color: '#2563eb',
      visible: true,
      opacity: 0.85,
      featuresCount: 1,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'feat-perim',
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
      description: 'الحدود الإدارية والهندسية لمنطقة الدراسة الحضرية 45 هكتار',
    },
    {
      id: 'layer-02',
      studyId: 'study-001',
      name: 'الهيكل والشبكة الطرقية المقترحة (Réseau Viaire & Voirie)',
      type: 'vector_line',
      color: '#dc2626',
      visible: true,
      opacity: 0.9,
      featuresCount: 4,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'road-01',
          name: 'شارع رئيسي مهيكل بعرض 25م (Boulevard Principal)',
          category: 'voirie_principale',
          lengthM: 900,
          properties: { empriseM: 25, type: 'Collectrice' },
          coordinates: [
            [503800, 364750],
            [504700, 364750],
          ],
        },
        {
          id: 'road-02',
          name: 'طريق توزيعي بعرض 16م (Voie de Distribution)',
          category: 'voirie_secondaire',
          lengthM: 500,
          properties: { empriseM: 16, type: 'Distributrice' },
          coordinates: [
            [504250, 365000],
            [504250, 364500],
          ],
        },
      ],
      description: 'محاور المرور والتوزيع الحضري والربط بالطريق الوطني',
    },
    {
      id: 'layer-03',
      studyId: 'study-001',
      name: 'مواقع التجهيزات العمومية المبرمجة (Équipements Publics)',
      type: 'vector_point',
      color: '#7c3aed',
      visible: true,
      opacity: 1.0,
      featuresCount: 5,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: [
        {
          id: 'eq-p1',
          name: 'مجمع مدرسي ابتدائي 12 قسم',
          category: 'education',
          properties: { capacite: '360 élèves', surfaceM2: 3500 },
          coordinates: [504100, 364850],
        },
        {
          id: 'eq-p2',
          name: 'متوسطة قاعدة 6 (CEM)',
          category: 'education',
          properties: { capacite: '600 élèves', surfaceM2: 6500 },
          coordinates: [504450, 364850],
        },
        {
          id: 'eq-p3',
          name: 'عيادة متعددة الخدمات (Polyclinique)',
          category: 'sante',
          properties: { consultations: '150/jour', surfaceM2: 4200 },
          coordinates: [504100, 364650],
        },
        {
          id: 'eq-p4',
          name: 'مسجد جامع مع مدرسة قرآنية',
          category: 'culte',
          properties: { capacite: '1200 fidèles', surfaceM2: 4000 },
          coordinates: [504350, 364750],
        },
      ],
      description: 'نقاط التموضع الجغرافي للمرافق التعليمية، الصحية، والدينية',
    },
  ];
  await db.gisLayers.bulkAdd(seedGisLayers);

  // 6. Urban Facilities Programming
  const seedFacilities: UrbanFacilityItem[] = [
    {
      id: 'fac-01',
      studyId: 'study-001',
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
      id: 'fac-02',
      studyId: 'study-001',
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
      id: 'fac-03',
      studyId: 'study-001',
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
      id: 'fac-04',
      studyId: 'study-001',
      category: 'culte',
      name: 'مسجد جامع مع مدرسة قرآنية ومركز ثقافي',
      standardNorm: 'مسجد حي لكل 2 500 إلى 3 000 نسمة',
      requiredAreaM2: 3500,
      providedAreaM2: 4000,
      capacity: '1 200 مصلٍ',
      status: 'prevu',
      locationZone: 'الساحة الحضرية المركزية',
    },
    {
      id: 'fac-05',
      studyId: 'study-001',
      category: 'sport_loisir',
      name: 'ملعب جواري وقاعة رياضية متعددة النشاطات',
      standardNorm: 'فضاء رياضي لكل 3 000 نسمة',
      requiredAreaM2: 4500,
      providedAreaM2: 5000,
      capacity: 'مدرجات 200 مقعد + ملاعب متعددة',
      status: 'prevu',
      locationZone: 'الحزام الأخضر الجنوبي',
    },
  ];
  await db.facilities.bulkAdd(seedFacilities);

  // 7. Quantity Takeoff & VRD Project Cost Estimation
  const seedQuantities: QuantityTakeoffItem[] = [
    {
      id: 'qto-01',
      projectId: 'dos-dz-001',
      category: 'terrassement',
      itemCode: 'TR-01',
      description: 'حفر عام في الأراضي العادية لفتح المسارات ومنصات البناء (Déblais en grande masse)',
      unit: 'm³',
      quantity: 65000,
      unitPriceDZD: 450,
      totalDZD: 29250000,
      notes: 'إعادة تدوير 40% في الردم الموضعي مع دك ميكانيكي',
    },
    {
      id: 'qto-02',
      projectId: 'dos-dz-001',
      category: 'terrassement',
      itemCode: 'TR-02',
      description: 'ردم هندسي منتقى ومضغوط تحت الطرقات ومنصات التجهيزات (Remblais d’emprunt compactés)',
      unit: 'm³',
      quantity: 38000,
      unitPriceDZD: 850,
      totalDZD: 32300000,
      notes: 'كثافة الدك 95% OPM مع اختبارات مخبرية',
    },
    {
      id: 'qto-03',
      projectId: 'dos-dz-001',
      category: 'voirie_chaussee',
      itemCode: 'VRD-01',
      description: 'طبقة أساس من الحصى المكسر 0/31.5 سمك 20 سم (Fondation en TVO)',
      unit: 'm²',
      quantity: 45000,
      unitPriceDZD: 1100,
      totalDZD: 49500000,
    },
    {
      id: 'qto-04',
      projectId: 'dos-dz-001',
      category: 'voirie_chaussee',
      itemCode: 'VRD-02',
      description: 'طبقة سير خرسانة زفتية سمك 6 سم مع مستحلب لصق (Béton Bitumineux 0/14)',
      unit: 'm²',
      quantity: 45000,
      unitPriceDZD: 2400,
      totalDZD: 108000000,
    },
    {
      id: 'qto-05',
      projectId: 'dos-dz-001',
      category: 'assainissement_pluvial',
      itemCode: 'ASS-01',
      description: 'أنابيب خرسانة مسلحة قطر 600 مم لمياه الأمطار (Buses béton armé Ø600)',
      unit: 'ml',
      quantity: 2800,
      unitPriceDZD: 8200,
      totalDZD: 22960000,
    },
    {
      id: 'qto-06',
      projectId: 'dos-dz-001',
      category: 'eau_potable_aep',
      itemCode: 'AEP-01',
      description: 'شبكة توزيع المياه الصالحة للشرب أنابيب PEHD PN16 قطر 160 مم',
      unit: 'ml',
      quantity: 3200,
      unitPriceDZD: 5400,
      totalDZD: 17280000,
    },
    {
      id: 'qto-07',
      projectId: 'dos-dz-001',
      category: 'eclairage_public',
      itemCode: 'ECL-01',
      description: 'أعمدة إنارة عمومية LED بارتفاع 8م مع كوابل أرضية ولوحات تحكم ذكية',
      unit: 'u',
      quantity: 140,
      unitPriceDZD: 145000,
      totalDZD: 20300000,
    },
    {
      id: 'qto-08',
      projectId: 'dos-dz-001',
      category: 'espaces_verts',
      itemCode: 'EV-01',
      description: 'تهيئة حدائق الأحياء والمساحات الخضراء والتشجير وشبكة السقي بالتقطير',
      unit: 'm²',
      quantity: 58500,
      unitPriceDZD: 950,
      totalDZD: 55575000,
    },
  ];
  await db.quantityItems.bulkAdd(seedQuantities);

  // 8. Drone Photogrammetry & DTM Models
  const seedTerrainModels: TerrainModelItem[] = [
    {
      id: 'dsm-01',
      projectId: 'dos-dz-001',
      title: 'النموذج الرقمي للتضاريس MNT/DSM - مسح جوي درون الشراقة غرب',
      type: 'mnt_dsm',
      droneModel: 'DJI Matrice 350 RTK + Zenmuse P1',
      resolutionGSD: '2.5 cm/pixel',
      flightAltitudeM: 90,
      captureDate: '2026-02-05',
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      surfaceAreaHa: 45.0,
      cutVolumeM3: 65000, // Déblais
      fillVolumeM3: 38000, // Remblais
      netVolumeM3: 27000, // Excédent déblais
      datumElevationM: 165.0,
      notes: 'تم الربط مع 8 نقاط تحكم أرضية GCP مساحة بأجهزة GNSS RTK.',
    },
    {
      id: 'dsm-02',
      projectId: 'dos-dz-002',
      title: 'صورة جوية مصححة عالية الدقة (Orthophoto) قطعة حيدرة',
      type: 'orthophoto',
      droneModel: 'DJI Matrice 350 RTK',
      resolutionGSD: '1.8 cm/pixel',
      flightAltitudeM: 65,
      captureDate: '2026-02-10',
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      surfaceAreaHa: 2.5,
      notes: 'صورة أرثوفوتوغرافية جاهزة للتراكب مع مخططات الترسيم في QGIS.',
    },
  ];
  await db.terrainModels.bulkAdd(seedTerrainModels);

  // 9. Preserved Cadastral Parcels
  const seedParcels: Parcel[] = [
    {
      id: 'parc-dz-001',
      reference: 'Section 14 - Îlot 08 - Parcelle n° 102',
      titleNumber: 'دفتر عقاري رقم LF-004812/Alger',
      ownerName: 'EURL Promotion Immobilière El Djazaïr',
      projectId: 'dos-dz-002',
      clientId: 'cli-dz-001',
      areaM2: 25000,
      perimeterM: 640,
      location: 'حيدرة، الجزائر العاصمة (Hydra, Alger)',
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      status: 'actif',
      notes: 'عقار ممسوح مخصص لإنجاز مشروع ترقية عقارية. مربوط بشبكة مسح الأراضي.',
      createdAt: '2026-02-02',
      points: [
        { id: 'pt-dz-1', name: 'B1', easting: 512300.0, northing: 362400.0, elevation: 120.5, code: 'BORNE', description: 'شاهد زاوية شمال-غرب' },
        { id: 'pt-dz-2', name: 'B2', easting: 512550.0, northing: 362400.0, elevation: 122.1, code: 'BORNE', description: 'شاهد زاوية شمال-شرق' },
        { id: 'pt-dz-3', name: 'B3', easting: 512550.0, northing: 362300.0, elevation: 118.8, code: 'BORNE', description: 'شاهد زاوية جنوب-شرق' },
        { id: 'pt-dz-4', name: 'B4', easting: 512300.0, northing: 362300.0, elevation: 118.0, code: 'BORNE', description: 'شاهد زاوية جنوب-غرب' },
      ],
    },
    {
      id: 'parc-dz-002',
      reference: 'Section 06 - Îlot 22 - Parcelle n° 45',
      titleNumber: 'عقد ملكية مشهر رقم LF-009184/Chéraga',
      ownerName: 'السيد كريم بن علي (M. Karim Benali)',
      projectId: 'dos-dz-003',
      clientId: 'cli-dz-002',
      areaM2: 650,
      perimeterM: 104,
      location: 'شراقة، الجزائر العاصمة (Chéraga, Alger)',
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      status: 'actif',
      notes: 'قطعة أرضية فردية للبناء، محاطة بسور خارجي من ثلاث جهات.',
      createdAt: '2026-02-16',
      points: [
        { id: 'pt-dz-5', name: 'P1', easting: 504200.0, northing: 365450.0, elevation: 185.2, code: 'BORNE', description: 'شاهد محاذاة الطريق البلدي' },
        { id: 'pt-dz-6', name: 'P2', easting: 504226.0, northing: 365450.0, elevation: 185.5, code: 'BORNE', description: 'شاهد زاوية شمالية' },
        { id: 'pt-dz-7', name: 'P3', easting: 504226.0, northing: 365425.0, elevation: 184.8, code: 'BORNE', description: 'شاهد الجدار المشترك' },
        { id: 'pt-dz-8', name: 'P4', easting: 504200.0, northing: 365425.0, elevation: 184.6, code: 'BORNE', description: 'شاهد مدخل البوابة' },
      ],
    },
  ];
  await db.parcels.bulkAdd(seedParcels);

  // 10. Staff
  const seedStaff: Staff[] = [
    {
      id: 'stf-dz-001',
      name: 'المهندس كريم بلقاسم',
      role: 'geometre_expert',
      phone: '+213 (0) 550 12 34 56',
      email: 'k.belkacem@epiclab-algerie.dz',
      status: 'disponible',
      missionsCount: 38,
    },
    {
      id: 'stf-dz-002',
      name: 'المهندس طارق بوزيد',
      role: 'ingenieur_topo',
      phone: '+213 (0) 661 98 76 54',
      email: 't.bouzid@epiclab-algerie.dz',
      status: 'en_mission',
      missionsCount: 29,
    },
    {
      id: 'stf-dz-003',
      name: 'فاطمة الزهراء منصوري',
      role: 'technicien_topo',
      phone: '+213 (0) 770 44 55 66',
      email: 'fz.mansouri@epiclab-algerie.dz',
      status: 'en_mission',
      missionsCount: 22,
    },
    {
      id: 'stf-dz-004',
      name: 'وليد حداد',
      role: 'pilote_drone',
      phone: '+213 (0) 558 33 22 11',
      email: 'w.haddad@epiclab-algerie.dz',
      status: 'disponible',
      missionsCount: 17,
    },
  ];
  await db.staff.bulkAdd(seedStaff);

  // 11. Equipment
  const seedEquipment: Equipment[] = [
    {
      id: 'eq-dz-001',
      reference: 'GNSS-01',
      category: 'recepteur_gnss',
      name: 'Trimble R12i GNSS RTK Base & Rover',
      model: 'Trimble R12i GNSS',
      serialNumber: 'TRM-DZ-99482',
      condition: 'excellent',
      assignedMission: 'MIS-2026-DZ02',
      lastCalibrationDate: '2026-01-15',
    },
    {
      id: 'eq-dz-002',
      reference: 'TS-01',
      category: 'station_totale',
      name: 'Station Totale Robotisée Leica TS16 1"',
      model: 'Leica TS16 I R1000',
      serialNumber: 'LCA-DZ-77281',
      condition: 'excellent',
      assignedMission: 'MIS-2026-DZ02',
      lastCalibrationDate: '2025-11-20',
    },
    {
      id: 'eq-dz-003',
      reference: 'DRONE-01',
      category: 'drone',
      name: 'DJI Matrice 350 RTK + Zenmuse P1',
      model: 'DJI M350 RTK',
      serialNumber: 'DJI-DZ-48201',
      condition: 'bon',
      lastCalibrationDate: '2026-01-08',
    },
  ];
  await db.equipment.bulkAdd(seedEquipment);

  // 12. Survey Missions
  const seedMissions: SurveyMission[] = [
    {
      id: 'mis-dz-001',
      reference: 'MIS-2026-DZ01',
      projectId: 'dos-dz-001',
      title: 'الربط الجيوديسي والمسح الجوي بدرون RTK لمنطقة الشراقة غرب 45 هكتار',
      surveyType: 'Vol Drone & GNSS RTK',
      location: 'شراقة غرب، الجزائر العاصمة',
      datePlanned: '2026-02-05',
      dateDone: '2026-02-06',
      status: 'terminee',
      assignedStaff: ['المهندس كريم بلقاسم', 'وليد حداد'],
      assignedEquipment: ['DJI Matrice 350 RTK + Zenmuse P1', 'Trimble R12i GNSS RTK Base & Rover'],
      fieldNotes: 'تم مسح كامل منطقة التوسع وإنشاء النموذج الرقمي للتضاريس مع 8 نقاط مراقبة GCP.',
      deliverableCount: 4,
    },
  ];
  await db.missions.bulkAdd(seedMissions);

  // 13. Quotes & Invoices in DZD
  const seedQuotes: Quote[] = [
    {
      id: 'dev-dz-001',
      reference: 'DEV-2026-DZ01',
      clientId: 'cli-dz-003',
      projectId: 'dos-dz-001',
      date: '2026-01-15',
      validUntil: '2026-04-15',
      items: [
        { id: 'i1', description: 'دراسة ومخطط شغل الأراضي (POS) الشراقة غرب 45 هكتار', quantity: 45, unit: 'ha', unitPrice: 120000, total: 5400000 },
        { id: 'i2', description: 'مسح جوي فوتوغرامتري RTK ونموذج رقمي للتضاريس MNT', quantity: 1, unit: 'forfait', unitPrice: 1600000, total: 1600000 },
        { id: 'i3', description: 'مخطط التهيئة وشبكات VRD وجدول الكميات التقديري', quantity: 1, unit: 'forfait', unitPrice: 1500000, total: 1500000 },
      ],
      subtotal: 8500000,
      taxRate: 19,
      taxAmount: 1615000,
      discountPercent: 0,
      total: 10115000,
      status: 'accepte',
      notes: 'صفقة عمومية معتمدة من لجنة الصفقات الولائية.',
    },
  ];
  await db.quotes.bulkAdd(seedQuotes);

  const seedInvoices: Invoice[] = [
    {
      id: 'fac-dz-001',
      reference: 'FAC-2026-DZ01',
      quoteId: 'dev-dz-001',
      clientId: 'cli-dz-003',
      projectId: 'dos-dz-001',
      date: '2026-02-01',
      dueDate: '2026-03-31',
      items: [
        { id: 'f1', description: 'كشف الحساب الأول (ODS Phase Diagnostic & Topographie POS)', quantity: 1, unit: 'forfait', unitPrice: 3500000, total: 3500000 },
      ],
      subtotal: 3500000,
      taxRate: 19,
      taxAmount: 665000,
      total: 4165000,
      amountPaid: 4165000,
      balanceDue: 0,
      status: 'payee',
      payments: [
        { id: 'pay-dz-1', date: '2026-02-10', amount: 4165000, method: 'virement', reference: 'TRESOR-ALGER-99214' },
      ],
      notes: 'تحويل الخزينة العمومية لولاية الجزائر.',
    },
  ];
  await db.invoices.bulkAdd(seedInvoices);

  // 14. Expenses
  const seedExpenses: Expense[] = [
    {
      id: 'dep-dz-001',
      reference: 'DEP-2026-DZ01',
      category: 'carburant',
      description: 'وقود شاحنة تويوتا هاي لوكس لخرجات فرقة الشراقة غرب وحيدرة',
      amount: 32000,
      date: '2026-02-04',
      projectId: 'dos-dz-001',
      paymentMethod: 'carte_bancaire',
      receiptNumber: 'NAFTAL-ALGER-0492',
    },
  ];
  await db.expenses.bulkAdd(seedExpenses);

  // 15. Reports & Archives
  const seedReports: TechnicalReport[] = [
    {
      id: 'rep-dz-001',
      reference: 'RAP-2026-DZ01',
      title: 'تقرير المرحلة الأولى - التشخيص الحضري وميزان استعمالات الأراضي POS الشراقة',
      category: 'etude_urbaine_pos',
      projectId: 'dos-dz-001',
      author: 'المهندس كريم بلقاسم',
      date: '2026-02-12',
      fileFormat: 'PDF / QGIS',
      fileSize: '14.8 Mo',
      notes: 'يتضمن التحليل المكاني للشبكات، الكثافات السكانية المقترحة، والجدول التقديري للتجهيزات العمومية.',
    },
  ];
  await db.reports.bulkAdd(seedReports);

  // 16. Events
  const seedEvents: CalendarEvent[] = [
    {
      id: 'ev-dz-001',
      title: 'جلسة اللجنة التقنية الولائية لمصادقة مرحلة تشخيص مخطط POS الشراقة',
      date: '2026-03-10',
      startTime: '10:00',
      endTime: '13:00',
      type: 'comite_urbanisme',
      projectId: 'dos-dz-001',
      assignedStaff: ['المهندس كريم بلقاسم'],
      location: 'مقر مديرية التعمير والبناء (DUAC Alger)',
    },
  ];
  await db.events.bulkAdd(seedEvents);
}

export async function exportDatabaseBackup(): Promise<string> {
  const data = {
    exportDate: new Date().toISOString(),
    version: '3.5-DZ-URBAN',
    appName: 'EPIC Lab',
    settings: await db.settings.toArray(),
    urbanStudies: await db.urbanStudies.toArray(),
    gisLayers: await db.gisLayers.toArray(),
    facilities: await db.facilities.toArray(),
    quantityItems: await db.quantityItems.toArray(),
    terrainModels: await db.terrainModels.toArray(),
    parcels: await db.parcels.toArray(),
    clients: await db.clients.toArray(),
    projects: await db.projects.toArray(),
    missions: await db.missions.toArray(),
    staff: await db.staff.toArray(),
    equipment: await db.equipment.toArray(),
    quotes: await db.quotes.toArray(),
    invoices: await db.invoices.toArray(),
    expenses: await db.expenses.toArray(),
    reports: await db.reports.toArray(),
    events: await db.events.toArray(),
    customNorms: await db.customNorms.toArray(),
    auditLogs: await db.auditLogs.toArray(),
    gnssSessions: await db.gnssSessions.toArray(),
    epicHandoffs: await db.epicHandoffs.toArray(),
    terrainAnalyses: await db.terrainAnalyses.toArray(),
    epicWorkspaces: await db.epicWorkspaces.toArray(),
  };

  return JSON.stringify(data, null, 2);
}

export async function restoreDatabaseBackup(jsonString: string): Promise<boolean> {
  try {
    const data = JSON.parse(jsonString);
    if (!data.settings) {
      throw new Error('Fichier de sauvegarde invalide');
    }

    await db.transaction('rw', [
      db.parcels,
      db.clients,
      db.projects,
      db.missions,
      db.staff,
      db.equipment,
      db.quotes,
      db.invoices,
      db.expenses,
      db.reports,
      db.events,
      db.settings,
      db.urbanStudies,
      db.gisLayers,
      db.facilities,
      db.quantityItems,
      db.terrainModels,
      db.customNorms,
      db.auditLogs,
      db.gnssSessions,
      db.epicHandoffs,
      db.terrainAnalyses,
      db.epicWorkspaces,
    ], async () => {
      await db.parcels.clear();
      await db.clients.clear();
      await db.projects.clear();
      await db.missions.clear();
      await db.staff.clear();
      await db.equipment.clear();
      await db.quotes.clear();
      await db.invoices.clear();
      await db.expenses.clear();
      await db.reports.clear();
      await db.events.clear();
      await db.urbanStudies.clear();
      await db.gisLayers.clear();
      await db.facilities.clear();
      await db.quantityItems.clear();
      await db.terrainModels.clear();
      await db.customNorms.clear();
      await db.auditLogs.clear();
      await db.gnssSessions.clear();
      await db.epicHandoffs.clear();
      await db.terrainAnalyses.clear();
      await db.epicWorkspaces.clear();

      if (data.settings?.length) await db.settings.bulkPut(data.settings);
      if (data.urbanStudies?.length) await db.urbanStudies.bulkAdd(data.urbanStudies);
      if (data.gisLayers?.length) await db.gisLayers.bulkAdd(data.gisLayers);
      if (data.facilities?.length) await db.facilities.bulkAdd(data.facilities);
      if (data.quantityItems?.length) await db.quantityItems.bulkAdd(data.quantityItems);
      if (data.terrainModels?.length) await db.terrainModels.bulkAdd(data.terrainModels);
      if (data.parcels?.length) await db.parcels.bulkAdd(data.parcels);
      if (data.clients?.length) await db.clients.bulkAdd(data.clients);
      if (data.projects?.length) await db.projects.bulkAdd(data.projects);
      if (data.missions?.length) await db.missions.bulkAdd(data.missions);
      if (data.staff?.length) await db.staff.bulkAdd(data.staff);
      if (data.equipment?.length) await db.equipment.bulkAdd(data.equipment);
      if (data.quotes?.length) await db.quotes.bulkAdd(data.quotes);
      if (data.invoices?.length) await db.invoices.bulkAdd(data.invoices);
      if (data.expenses?.length) await db.expenses.bulkAdd(data.expenses);
      if (data.reports?.length) await db.reports.bulkAdd(data.reports);
      if (data.events?.length) await db.events.bulkAdd(data.events);
      if (data.customNorms?.length) await db.customNorms.bulkAdd(data.customNorms);
      if (data.auditLogs?.length) await db.auditLogs.bulkAdd(data.auditLogs);
      if (data.gnssSessions?.length) await db.gnssSessions.bulkAdd(data.gnssSessions);
      if (data.epicHandoffs?.length) await db.epicHandoffs.bulkAdd(data.epicHandoffs);
      if (data.terrainAnalyses?.length) await db.terrainAnalyses.bulkAdd(data.terrainAnalyses);
      if (data.epicWorkspaces?.length) await db.epicWorkspaces.bulkAdd(data.epicWorkspaces);
    });

    return true;
  } catch (err) {
    console.error('Erreur restauration:', err);
    return false;
  }
}
