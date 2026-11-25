/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type Language = 'ar' | 'fr' | 'en';

export interface Translations {
  appName: string;
  appSubtitle: string;
  appDesktopEngine: string;
  cabinetNameDefault: string;
  cabinetSubDefault: string;
  modulesTitle: string;
  searchPlaceholder: string;
  quickNew: string;
  quickNewOptions: {
    parcel: string;
    project: string;
    client: string;
    mission: string;
    quote: string;
  };
  sidebar: {
    dashboard: string;
    clients: string;
    dossiers: string;
    urban_studies: string;
    missions: string;
    urban_gis: string;
    epic_analysis: string;
    programming: string;
    urban_dss: string;
    referentiel: string;
    parcelles: string;
    gnss_rtk: string;
    calculs: string;
    terrain_drone: string;
    quantities: string;
    archive: string;
    personnel: string;
    materiel: string;
    depenses: string;
    factures: string;
    documents: string;
    settings: string;
    planning: string;
    indexedDbStatus: string;
  };
  dashboard: {
    title: string;
    subtitle: string;
    parcelsKpi: string;
    projectsKpi: string;
    missionsKpi: string;
    clientsKpi: string;
    revenueKpi: string;
    unpaidKpi: string;
    activeAffaires: string;
    activeAffairesSub: string;
    quickShortcuts: string;
    activeBrigades: string;
    viewAll: string;
  };
  parcels: {
    title: string;
    totalCount: string;
    searchPlaceholder: string;
    btnExcel: string;
    btnNew: string;
    colRef: string;
    colOwner: string;
    colArea: string;
    colLocation: string;
    colGps: string;
    colActions: string;
    bornesCount: string;
    btnMap: string;
    emptyText: string;
    emptySubtext: string;
  };
  calculs: {
    title: string;
    subtitle: string;
    tabPoints2: string;
    tabGauss: string;
    tabCsv: string;
    station1: string;
    station2: string;
    dist2D: string;
    dist3D: string;
    deltaZ: string;
    slope: string;
    bearingTitle: string;
    degrees: string;
    grads: string;
    gaussTitle: string;
    gaussSub: string;
    btnAddPoint: string;
    calcArea: string;
    calcPerimeter: string;
  };
  settings: {
    title: string;
    officeIdentity: string;
    officeName: string;
    leader: string;
    orderNum: string;
    address: string;
    phone: string;
    email: string;
    preferences: string;
    currency: string;
    defaultCrs: string;
    dbBackup: string;
    btnExportJson: string;
    btnImportJson: string;
    btnResetDemo: string;
    btnSave: string;
    btnClose: string;
  };
  common: {
    save: string;
    cancel: string;
    delete: string;
    edit: string;
    view: string;
    download: string;
    print: string;
    status: string;
    date: string;
    amount: string;
    total: string;
    notes: string;
    actions: string;
  };
}

export const translations: Record<Language, Translations> = {
  ar: {
    appName: 'EPIC Lab',
    appSubtitle: 'مكتب الدراسات التقنية والطوبوغرافية',
    appDesktopEngine: 'EPIC LAB v3.5 | مكتب الدراسات التقنية والطوبوغرافية ونظم GIS',
    cabinetNameDefault: 'مكتب الدراسات التقنية والطوبوغرافية - EPIC Lab',
    cabinetSubDefault: 'الدراسات الهندسية، التعمير، المسح العقاري ونظم المعلومات الجغرافية SIG',
    modulesTitle: 'أقسام المنصة',
    searchPlaceholder: 'البحث عن زبون، ملف، قطعة، مهمة...',
    quickNew: '+ جديد',
    quickNewOptions: {
      parcel: 'قطعة أرضية ومسح عقاري',
      project: 'ملف / قضية طوبوغرافية',
      client: 'زبون جديد',
      mission: 'خرجـة ميدانية لفرقة المسح',
      quote: 'عرض أتعاب / مقايسة',
    },
    sidebar: {
      dashboard: 'لوحة القيادة',
      clients: 'الزبائن والشركاء',
      dossiers: 'المشاريع والدراسات العمرانية',
      urban_studies: 'المشاريع والدراسات العمرانية',
      missions: 'المهام والفرق الميدانية',
      urban_gis: 'التحليل العمراني ونظم GIS',
      epic_analysis: 'تحليل EPIC الحضري (EPIC Urban Analysis)',
      programming: 'البرمجة والتجهيزات العمومية',
      urban_dss: 'دعم القرار والسيناريوهات والتقرير',
      referentiel: 'المرجع المعياري وسجل التعديل',
      parcelles: 'القطع الأرضية وإحداثيات GPS',
      gnss_rtk: 'معالجة GNSS / RTK / PPK (RTKLIB)',
      calculs: 'الحسابات الطوبوغرافية',
      terrain_drone: 'الدرون ونماذج التضاريس MNT',
      quantities: 'المقايسات وجداول الكميات والتكلفة',
      archive: 'الخرائط والتقارير الفنية',
      personnel: 'المهندسون والطاقم والعتاد',
      materiel: 'العتاد وأجهزة القياس',
      depenses: 'المصاريف والأعباء',
      factures: 'المقايسات، الفواتير والمصاريف',
      documents: 'الوثائق والأرشيف العقاري',
      settings: 'الإعدادات والنسخ الاحتياطي',
      planning: 'المخطط والمواعيد',
      indexedDbStatus: 'قاعدة بيانات محلية سريعة ومحمية داخل الجهاز',
    },
    dashboard: {
      title: 'لوحة القيادة العامة',
      subtitle: 'متابعة نشاطات المسح العقاري، العقود والمشاريع الجارية في الجزائر',
      parcelsKpi: 'القطع المسجلة',
      projectsKpi: 'الملفات والقضايا',
      missionsKpi: 'المهام الميدانية',
      clientsKpi: 'الزبائن والملاك',
      revenueKpi: 'الأتعاب المقبوضة',
      unpaidKpi: 'مستحقات قيد التحصيل',
      activeAffaires: 'الملفات والقضايا الجارية',
      activeAffairesSub: 'عمليات التحديد، الدفاتر العقارية ومخططات التجزئة',
      quickShortcuts: 'روابط طوبوغرافية سريعة',
      activeBrigades: 'الفرق الميدانية الناشطة',
      viewAll: 'عرض الكل',
    },
    parcels: {
      title: 'سجل القطع الأرضية والمسح العقاري',
      totalCount: 'إجمالي القطع',
      searchPlaceholder: 'البحث بالقسم، مجموعة الملكية، الدفتر العقاري...',
      btnExcel: 'تصدير إكسل',
      btnNew: '+ قطعة جديدة',
      colRef: 'القسم، المجموعة ورقم القطعة',
      colOwner: 'المالك / الحائز المصرح به',
      colArea: 'المساحة (السطح)',
      colLocation: 'الموقع والبلدية',
      colGps: 'إحداثيات الشواهد (Bornes)',
      colActions: 'الإجراءات',
      bornesCount: 'شواهد تحديد',
      btnMap: 'المخطط',
      emptyText: 'لم يتم العثور على أي قطعة أرضية',
      emptySubtext: 'انقر على "+ قطعة جديدة" لتسجيل ملكية جديدة أو عدل خيارات البحث.',
    },
    calculs: {
      title: 'مخبر الحسابات الطوبوغرافية والجيوديسية',
      subtitle: 'حساب المسافات، الانحدار، السمت (Gisement) ومساحات غاوس المعتمدة',
      tabPoints2: 'حساب بين نقطتين (مسافة، منسوب، سمت)',
      tabGauss: 'حساب المساحة بمضلع غاوس (Gauss)',
      tabCsv: 'استيراد وفحص ملف إحداثيات CSV',
      station1: 'النقطة الأولى (محطة الرصد)',
      station2: 'النقطة الثانية (الشاهد / الهدف)',
      dist2D: 'المسافة الأفقية المترية',
      dist3D: 'المسافة المائلة (مع الانحدار)',
      deltaZ: 'فارق المنسوب الارتفاعي (ΔZ)',
      slope: 'نسبة الميل والزاوية',
      bearingTitle: 'السمت الطوبوغرافي (Gisement)',
      degrees: 'بالدرجات (Degrees °)',
      grads: 'بالغون (Grades gon)',
      gaussTitle: 'حساب المساحة ومحيط المضلع العقاري',
      gaussSub: 'تطبيق صيغة غاوس الرسمية المعتمدة لدى مصالح مسح الأراضي',
      btnAddPoint: '+ إضافة رأس/شاهد',
      calcArea: 'المساحة المحسوبة :',
      calcPerimeter: 'المحيط الإجمالي :',
    },
    settings: {
      title: 'إعدادات المكتب والنسخ الاحتياطي',
      officeIdentity: '1. بيانات مكتب المهندس الخبير العقاري',
      officeName: 'اسم المكتب الهندسي *',
      leader: 'المهندس الخبير المعتمد',
      orderNum: 'رقم الاعتماد بالهيئة الوطنية (OGEF)',
      address: 'العنوان ومقر المكتب',
      phone: 'أرقام الهاتف والفاكس',
      email: 'البريد الإلكتروني المهني',
      preferences: '2. إعدادات العملة والإسقاط الخرائطي في الجزائر',
      currency: 'العملة المعتمدة',
      defaultCrs: 'نظام الإسقاط الجغرافي الافتراضي (CRS)',
      dbBackup: '3. النسخ الاحتياطي واسترجاع البيانات (IndexedDB)',
      btnExportJson: 'تصدير نسخة احتياطية كاملة (JSON)',
      btnImportJson: 'استرجاع نسخة احتياطية',
      btnResetDemo: 'إعادة ضبط البيانات النموذجية الجزائرية',
      btnSave: 'حفظ الإعدادات',
      btnClose: 'إغلاق',
    },
    common: {
      save: 'حفظ',
      cancel: 'إلغاء',
      delete: 'حذف',
      edit: 'تعديل',
      view: 'معاينة',
      download: 'تحميل',
      print: 'طباعة رسمية',
      status: 'الحالة',
      date: 'التاريخ',
      amount: 'المبلغ',
      total: 'المجموع الإجمالي',
      notes: 'ملاحظات',
      actions: 'إجراءات',
    },
  },
  fr: {
    appName: 'EPIC Lab',
    appSubtitle: "Bureau d'Études Techniques & Topographiques",
    appDesktopEngine: "EPIC LAB v3.5 | BUREAU D'ÉTUDES TECHNIQUES & TOPOGRAPHIQUES",
    cabinetNameDefault: "EPIC Lab - Bureau d'Études Techniques & Topographiques",
    cabinetSubDefault: "Études Techniques, Topographie, Urbanisme & SIG Algérie",
    modulesTitle: 'MODULES DU CABINET',
    searchPlaceholder: 'Rechercher client, dossier, parcelle, mission...',
    quickNew: '+ Nouveau',
    quickNewOptions: {
      parcel: 'Nouvelle Parcelle & Bornage',
      project: 'Nouveau Dossier / Affaire',
      client: 'Nouveau Client',
      mission: 'Nouvelle Mission Terrain',
      quote: 'Nouveau Devis Commercial',
    },
    sidebar: {
      dashboard: 'Tableau de bord',
      clients: 'Clients & Partenaires',
      dossiers: 'Projets & Études Urbaines',
      urban_studies: 'Projets & Études Urbaines',
      missions: 'Missions & Brigades',
      urban_gis: 'Analyse Urbaine & SIG',
      epic_analysis: 'EPIC Urban Analysis (GeoAI)',
      programming: 'Programmation Urbaine & Équipements',
      urban_dss: 'Aide à la Décision & Rapport 16 Sections',
      referentiel: 'Référentiel Réglementaire & Audit',
      parcelles: 'Parcelles & Coordonnées GPS',
      gnss_rtk: 'GNSS / RTK / PPK (RTKLIB)',
      calculs: 'Calculs Topographiques & COGO',
      terrain_drone: 'Drone & Modèles de Terrain MNT',
      quantities: 'Métré & Estimation des Coûts VRD',
      archive: 'Cartes & Rapports Techniques',
      personnel: 'Personnel & Équipement',
      materiel: 'Matériel & Flotte',
      depenses: 'Dépenses & Charges',
      factures: 'Devis, Factures & Dépenses',
      documents: 'Documents & Archives',
      settings: 'Paramètres & Sauvegarde',
      planning: 'Planning & Agenda',
      indexedDbStatus: 'Base locale hors-ligne ultra-rapide et sécurisée',
    },
    dashboard: {
      title: 'Tableau de Bord Général',
      subtitle: "Cabinet de Géomètre & Bureau d'Études Topographiques Algérie",
      parcelsKpi: 'Parcelles Enregistrées',
      projectsKpi: 'Dossiers & Affaires',
      missionsKpi: 'Missions Terrain',
      clientsKpi: 'Clients & Commanditaires',
      revenueKpi: 'Recettes Encaissées',
      unpaidKpi: 'Créances Clients',
      activeAffaires: 'Affaires & Dossiers en Cours',
      activeAffairesSub: "Opérations de bornage, levés d'état des lieux et division",
      quickShortcuts: 'Raccourcis Topo',
      activeBrigades: 'Brigades Terrain Actives',
      viewAll: 'Voir tout',
    },
    parcels: {
      title: 'Gestion des Parcelles & Terrains',
      totalCount: 'au total',
      searchPlaceholder: 'Rechercher par section, îlot, référence cadastr...',
      btnExcel: 'Excel',
      btnNew: '+ Nouvelle Parcelle',
      colRef: 'SECTION, ÎLOT & RÉF. FONCIÈRE',
      colOwner: 'PROPRIÉTAIRE PRÉSUMÉ',
      colArea: 'SUPERFICIE',
      colLocation: 'LOCALISATION & COMMUNE',
      colGps: 'COORDONNÉES GPS',
      colActions: 'ACTIONS',
      bornesCount: 'bornes',
      btnMap: 'Carte',
      emptyText: 'Aucune parcelle trouvée',
      emptySubtext: 'Cliquez sur "+ Nouvelle Parcelle" pour enregistrer un terrain ou ajustez votre recherche.',
    },
    calculs: {
      title: 'Laboratoire de Calculs Topo & SIG',
      subtitle: 'COGO, gisements, surfaces Gauss, distances et polygonales',
      tabPoints2: 'Calcul 2 Points (Distance, Dénivelée, Gisement)',
      tabGauss: 'Calcul de Superficie de Polygone (Formule de Gauss)',
      tabCsv: 'Import & Validation Fichier Coordonnées CSV',
      station1: 'Point Origine (Station 1)',
      station2: 'Point Visé (Station 2 / Repère)',
      dist2D: 'Distance Horizontale (D2D)',
      dist3D: 'Distance Suivant la Pente (D3D)',
      deltaZ: 'Dénivelée (ΔZ)',
      slope: 'Pente (%) & Angle',
      bearingTitle: 'Gisement Topographique',
      degrees: 'Degrés sexagésimaux (°)',
      grads: 'Grades / Gon (gon)',
      gaussTitle: 'Calcul de Contenance & Périmètre (Méthode de Gauss)',
      gaussSub: 'Formule officielle du cadastre appliquée aux coordonnées planes rattachées',
      btnAddPoint: 'Ajouter un sommet',
      calcArea: 'Superficie calculée :',
      calcPerimeter: 'Périmètre total :',
    },
    settings: {
      title: 'Paramètres du Cabinet & Sauvegarde Données',
      officeIdentity: '1. Identité du Cabinet de Géomètre',
      officeName: 'Nom du Cabinet *',
      leader: 'Géomètre-Expert Dirigeant',
      orderNum: "N° Inscription Ordre (OGEF Algérie)",
      address: 'Adresse Géographique',
      phone: 'Téléphone(s)',
      email: 'Email Officiel',
      preferences: '2. Préférences Monétaires & SIG Algérie',
      currency: 'Devise Monétaire',
      defaultCrs: 'Système de Coordonnées par Défaut (CRS)',
      dbBackup: '3. Sauvegarde & Restauration Dexie.js IndexedDB',
      btnExportJson: 'Exporter Sauvegarde Complète (JSON)',
      btnImportJson: 'Restaurer Sauvegarde',
      btnResetDemo: 'Réinitialiser Données Démo Algérie',
      btnSave: 'Enregistrer les Paramètres',
      btnClose: 'Fermer',
    },
    common: {
      save: 'Enregistrer',
      cancel: 'Annuler',
      delete: 'Supprimer',
      edit: 'Modifier',
      view: 'Visualiser',
      download: 'Télécharger',
      print: 'Imprimer PDF',
      status: 'Statut',
      date: 'Date',
      amount: 'Montant',
      total: 'Total',
      notes: 'Notes',
      actions: 'Actions',
    },
  },
  en: {
    appName: 'EPIC Lab',
    appSubtitle: 'Technical & Topographic Studies Office',
    appDesktopEngine: 'EPIC LAB v3.5 | TECHNICAL & TOPOGRAPHIC STUDIES ENGINE',
    cabinetNameDefault: 'EPIC Lab - Technical & Topographic Studies Office',
    cabinetSubDefault: 'Technical Engineering, Surveying, Urban Planning & GIS Algeria',
    modulesTitle: 'CABINET MODULES',
    searchPlaceholder: 'Search client, project, parcel, mission...',
    quickNew: '+ New',
    quickNewOptions: {
      parcel: 'New Parcel & Boundary',
      project: 'New Project Case',
      client: 'New Client',
      mission: 'New Field Mission',
      quote: 'New Quote',
    },
    sidebar: {
      dashboard: 'Dashboard',
      clients: 'Clients & Partners',
      dossiers: 'Projects & Urban Studies',
      urban_studies: 'Projects & Urban Studies',
      missions: 'Field Missions',
      urban_gis: 'Urban Analysis & GIS',
      epic_analysis: 'EPIC Urban Analysis',
      programming: 'Urban Programming & Facilities',
      urban_dss: 'Urban DSS, Scenarios & Report',
      referentiel: 'Standards Referentiel & Audit',
      parcelles: 'Parcels & GPS Coordinates',
      gnss_rtk: 'GNSS / RTK / PPK (RTKLIB)',
      calculs: 'Surveying Calculations',
      terrain_drone: 'Drone & Terrain Models (DTM)',
      quantities: 'Quantities & Cost Estimation',
      archive: 'Maps & Technical Reports',
      personnel: 'Staff & Equipment',
      materiel: 'Equipment & Fleet',
      depenses: 'Expenses',
      factures: 'Quotes, Invoices & Expenses',
      documents: 'Documents & Archive',
      settings: 'Settings & Data Backup',
      planning: 'Schedule & Calendar',
      indexedDbStatus: 'Offline-first high-speed local database',
    },
    dashboard: {
      title: 'General Dashboard',
      subtitle: 'Topographic Office Management & Cadastral Workflow',
      parcelsKpi: 'Registered Parcels',
      projectsKpi: 'Projects & Cases',
      missionsKpi: 'Field Missions',
      clientsKpi: 'Clients & Owners',
      revenueKpi: 'Collected Revenue',
      unpaidKpi: 'Outstanding Balances',
      activeAffaires: 'Active Projects & Cases',
      activeAffairesSub: 'Boundary determinations and parcel layouts',
      quickShortcuts: 'Surveying Shortcuts',
      activeBrigades: 'Active Field Crews',
      viewAll: 'View all',
    },
    parcels: {
      title: 'Parcels & Cadastral Management',
      totalCount: 'total',
      searchPlaceholder: 'Search by section, parcel reference...',
      btnExcel: 'Excel',
      btnNew: '+ New Parcel',
      colRef: 'SECTION & CADASTRAL REF.',
      colOwner: 'OWNER / HOLDER',
      colArea: 'AREA',
      colLocation: 'LOCATION & COMMUNE',
      colGps: 'GPS COORDINATES',
      colActions: 'ACTIONS',
      bornesCount: 'boundary markers',
      btnMap: 'Map',
      emptyText: 'No parcel found',
      emptySubtext: 'Click on "+ New Parcel" to record a property or adjust search.',
    },
    calculs: {
      title: 'Topo & GIS Calculation Lab',
      subtitle: 'COGO, bearings, Gauss area calculations and traverses',
      tabPoints2: '2-Point Calculation (Distance, Elevation, Bearing)',
      tabGauss: 'Polygon Area Calculation (Gauss Shoelace)',
      tabCsv: 'Import & Validate Coordinate CSV',
      station1: 'Origin Point (Station 1)',
      station2: 'Target Point (Station 2 / Boundary Mark)',
      dist2D: 'Horizontal Distance (2D)',
      dist3D: 'Slope Distance (3D)',
      deltaZ: 'Elevation Difference (ΔZ)',
      slope: 'Slope (%) & Angle',
      bearingTitle: 'Survey Bearing (Azimuth)',
      degrees: 'Degrees (°)',
      grads: 'Gradians / Gon (gon)',
      gaussTitle: 'Cadastral Area & Perimeter Calculation',
      gaussSub: 'Official cadastral Gauss formula on planar projected coordinates',
      btnAddPoint: 'Add Vertex',
      calcArea: 'Calculated Area:',
      calcPerimeter: 'Total Perimeter:',
    },
    settings: {
      title: 'Office Settings & Data Backup',
      officeIdentity: '1. Surveying Office Profile',
      officeName: 'Office Name *',
      leader: 'Lead Licensed Surveyor',
      orderNum: 'OGEF Registration Number',
      address: 'Street Address',
      phone: 'Phone Numbers',
      email: 'Official Email',
      preferences: '2. Currency & GIS Projection Preferences',
      currency: 'Active Currency',
      defaultCrs: 'Default Projected Coordinate System (CRS)',
      dbBackup: '3. Dexie.js IndexedDB Backup & Restore',
      btnExportJson: 'Export Full Backup (JSON)',
      btnImportJson: 'Restore Backup File',
      btnResetDemo: 'Reset to Algerian Demo Data',
      btnSave: 'Save Settings',
      btnClose: 'Close',
    },
    common: {
      save: 'Save',
      cancel: 'Cancel',
      delete: 'Delete',
      edit: 'Edit',
      view: 'View',
      download: 'Download',
      print: 'Print PDF',
      status: 'Status',
      date: 'Date',
      amount: 'Amount',
      total: 'Total',
      notes: 'Notes',
      actions: 'Actions',
    },
  },
};
