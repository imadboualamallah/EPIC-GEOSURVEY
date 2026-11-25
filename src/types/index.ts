import type { StudyModuleId, StudyTypeId } from '../domain/studyTypes.ts';

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GeoPoint {
  id: string;
  name: string; // e.g. "B1", "B2", "ST100"
  easting: number; // X (meters)
  northing: number; // Y (meters)
  elevation: number; // Z (meters)
  code?: string; // e.g. "BORNE", "ARBRE", "LIMITE", "CHAUSSEE"
  description?: string;
}

export interface Parcel {
  id: string;
  reference: string; // e.g. "Section 14 - Îlot 08 - Parcelle n° 102"
  titleNumber?: string; // e.g. "LF-004812/Alger"
  ownerName: string; // e.g. "EURL Promotion Immobilière El Djazaïr"
  projectId?: string; // Dossier ref: "DOS-2026-DZ01"
  clientId?: string;
  areaM2: number;
  perimeterM: number;
  location: string; // e.g. "Hydra, Alger"
  crs: string; // e.g. "Voirol 1875 / Nord Algérie (EPSG:3055)"
  points: GeoPoint[];
  status: 'actif' | 'archive';
  notes?: string;
  createdAt: string;
}

export interface Client {
  id: string;
  code: string; // e.g. "CLI-DZ-001"
  name: string;
  type: 'particulier' | 'entreprise' | 'collectivite';
  contactPerson?: string;
  phone: string;
  email: string;
  address: string;
  notes?: string;
  createdAt: string;
}

export type ProjectType =
  | 'bornage'
  | 'levee_topo'
  | 'implantation'
  | 'voirie_reseaux'
  | 'cubature'
  | 'drone_ortho'
  | 'copropriete'
  | 'sig_etude'
  | 'pos_pau'
  | 'lotissement_zac'
  | 'renovation_urbaine';

export type ProjectStatus = 'en_attente' | 'en_cours' | 'termine' | 'archive';

export interface Project {
  id: string;
  reference: string; // e.g. "DOS-2026-DZ01"
  title: string;
  clientId: string;
  type: ProjectType;
  status: ProjectStatus;
  location: string;
  startDate: string;
  deadline: string;
  budget: number;
  description?: string;
  assignedLeader?: string;
  parcelsCount?: number;
  isExample?: boolean;
  lastOpenedAt?: string;
  createdAt: string;
}

export type MissionStatus = 'planifiee' | 'en_cours' | 'terminee' | 'annulee';

export interface SurveyMission {
  id: string;
  reference: string; // e.g. "MIS-2026-DZ01"
  projectId: string;
  title: string;
  surveyType: string;
  location: string;
  datePlanned: string;
  dateDone?: string;
  status: MissionStatus;
  assignedStaff: string[];
  assignedEquipment: string[];
  fieldNotes?: string;
  deliverableCount: number;
}

export interface Staff {
  id: string;
  name: string;
  role: 'geometre_expert' | 'ingenieur_topo' | 'urbaniste' | 'technicien_topo' | 'operateur_gnss' | 'pilote_drone' | 'dessinateur_dao';
  phone: string;
  email: string;
  status: 'disponible' | 'en_mission' | 'conge';
  missionsCount?: number;
}

export interface Equipment {
  id: string;
  reference: string;
  category: 'station_totale' | 'recepteur_gnss' | 'niveau' | 'drone' | 'vehicule' | 'tablette' | 'accessoire';
  name: string;
  model: string;
  serialNumber: string;
  condition: 'excellent' | 'bon' | 'en_maintenance' | 'hors_service';
  assignedMission?: string;
  lastCalibrationDate?: string;
}

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
}

export type QuoteStatus = 'brouillon' | 'envoye' | 'accepte' | 'refuse' | 'expire';

export interface Quote {
  id: string;
  reference: string;
  clientId: string;
  projectId?: string;
  date: string;
  validUntil: string;
  items: LineItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  discountPercent: number;
  total: number;
  status: QuoteStatus;
  notes?: string;
}

export type InvoiceStatus = 'impayee' | 'partielle' | 'payee' | 'en_retard';

export interface PaymentRecord {
  id: string;
  date: string;
  amount: number;
  method: 'virement' | 'cheque' | 'especes' | 'mobile_money';
  reference?: string;
}

export interface Invoice {
  id: string;
  reference: string;
  quoteId?: string;
  clientId: string;
  projectId?: string;
  date: string;
  dueDate: string;
  items: LineItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  balanceDue: number;
  status: InvoiceStatus;
  payments: PaymentRecord[];
  notes?: string;
}

export type ExpenseCategory =
  | 'carburant'
  | 'materiel_consommables'
  | 'maintenance_etalonnage'
  | 'logiciels_licences'
  | 'frais_mission'
  | 'salaires_honoraires'
  | 'autre';

export interface Expense {
  id: string;
  reference: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  date: string;
  projectId?: string;
  paymentMethod: string;
  receiptNumber?: string;
}

export interface TechnicalReport {
  id: string;
  reference: string;
  title: string;
  category: 'pv_bornage' | 'plan_recollement' | 'rapport_expertise' | 'note_calcul' | 'dxf_dwg' | 'orthophoto' | 'etude_urbaine_pos' | 'rapport_environnement';
  projectId: string;
  author: string;
  date: string;
  fileSize: string;
  fileFormat: string;
  notes?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  type: 'terrain' | 'rdv_client' | 'depot_cadastre' | 'expertise' | 'comite_urbanisme';
  projectId?: string;
  assignedStaff: string[];
  location: string;
}

export interface OfficeSettings {
  officeName: string;
  subTitle: string;
  cabinetLeader: string;
  orderNumber: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  taxId: string;
  currency: string;
  defaultCRS: string;
  defaultTaxRate: number;
  rtklibPath?: string;
}

// ==========================================
// URBAN PLANNING, GIS & ESTIMATION MODULES
// ==========================================

export interface UrbanZoningAllocation {
  residentialCollectiveM2: number; // السكن الجماعي وشبه الجماعي
  residentialIndividualM2: number; // السكن الفردي والتجزيئات
  publicFacilitiesM2: number; // التجهيزات العمومية (تربوية، صحية، دينية، إدارية)
  roadsCirculationM2: number; // شبكة الطرق، الساحات ومواقف السيارات
  greenSpacesParksM2: number; // المساحات الخضراء والحدائق العمومية
  commercialActivitiesM2: number; // الأنشطة التجارية والخدمات
  undevelopedReserveM2: number; // الاحتياط العقاري والمناطق غير القابلة للبناء
}

export interface UrbanPlanningRatios {
  cos: number; // Coefficient d'Occupation du Sol (COS / معامل شغل الأراضي)
  ces: number; // Coefficient d'Emprise au Sol (CES / معامل شغل السطح)
  grossDensityHabHa: number; // الكثافة السكانية الإجمالية (نسمة/هكتار)
  netDensityHabHa: number; // الكثافة الصافية
  dwellingsPerHa: number; // كثافة المساكن (مسكن/هكتار)
  greenSpacePerCapitaM2: number; // نصيب الفرد من المساحات الخضراء (م²/نسمة)
}

export interface UrbanStudy {
  id: string;
  reference: string; // e.g. "POS-2026-DZ01"
  /** Parent professional Project (owner). A study is a workstream inside a project. */
  projectId?: string;
  /** Study type from the Study Type Registry (src/domain/studyTypes.ts). */
  studyType?: StudyTypeId;
  /** Explicitly enabled modules (overrides type defaults when non-empty). */
  enabledModules?: StudyModuleId[];
  clientId?: string;
  description?: string;
  objectives?: string;
  title: string;
  studyAreaName: string;
  commune: string;
  wilaya: string;
  planningStage: 'diagnostic' | 'pos_pau' | 'lotissement_zac' | 'renovation_urbaine' | 'etude_impact';
  grossAreaHa: number; // Superficie globale d'étude en Hectares
  targetPopulation: number; // تعداد السكان المتوقع
  householdSize: number; // معدل حجم الأسرة (ex: 7.35 CNERU ou local)
  totalDwellings: number; // عدد المساكن المبرمجة
  zoning: UrbanZoningAllocation;
  ratios: UrbanPlanningRatios;
  crs: string;
  assumptionsNotes?: string;
  boundaryGeoJson?: string; // Polygon geometry in GeoJSON
  programmingConfig?: DemographicScenarioInput;
  dssState?: {
    referentielVersion?: string;
    demographyMethod?: DemographyMethod;
    anneeReference?: number;
    anneeCible?: number;
    historicalData?: HistoricalPopulationPoint[];
    surfaceBatieM2?: number;
    stationnementM2?: number;
    cosReglementaire?: number | null;
    cesReglementaire?: number | null;
    nombreEtages?: number | null;
    surfaceMoyenneLogementM2?: number | null;
    logementsExistants?: number;
    roads?: RoadSegmentSpec[];
    parkingActivities?: ParkingActivityInput[];
    mcaCriteria?: MulticriteriaCriterion[];
    candidateSites?: CandidateSite[];
    scenarios?: PlanningScenario[];
    activeScenarioId?: string;
    customRegulatoryRules?: RegulatoryCheckItem[];
    epicConfig?: EpicAnalysisConfig;
  };
  isExample?: boolean;
  lastOpenedAt?: string;
  updatedAt: string;
}

export type GisLayerType = 'vector_polygon' | 'vector_line' | 'vector_point' | 'raster_terrain';

export interface GisFeature {
  id: string;
  name: string;
  category: string;
  areaM2?: number;
  lengthM?: number;
  properties: Record<string, any>;
  coordinates: any; // GeoJSON geometry coordinates
}

export interface GisLayer {
  id: string;
  studyId?: string;
  /** Provenance (file name, OSM, CAD, drawn...). */
  source?: string;
  /** Original CAD layer name when imported from DXF/DWG. */
  cadLayerName?: string;
  /** Source units declared in the file (e.g. 'm', 'mm'). */
  units?: string;
  name: string;
  type: GisLayerType;
  color: string;
  visible: boolean;
  opacity: number;
  featuresCount: number;
  crs: string;
  features: GisFeature[];
  description?: string;
}

export type FacilityCategory = 'education' | 'sante' | 'culte' | 'sport_loisir' | 'administration' | 'commerce';

export interface UrbanFacilityItem {
  id: string;
  studyId: string;
  category: FacilityCategory;
  name: string; // e.g. "Groupe Scolaire Primaire 12 Classes"
  standardNorm: string; // e.g. "1 école primaire pour 2 000 à 2 500 habitants"
  requiredAreaM2: number;
  providedAreaM2: number;
  capacity: string; // e.g. "360 élèves"
  status: 'prevu' | 'existant' | 'a_renover';
  locationZone: string; // e.g. "Îlot Équipements Sud"
  normId?: string;
  unitsCount?: number;
  capacityNumeric?: number;
  condition?: 'bon' | 'moyen' | 'vetuste' | 'en_projet';
  observations?: string;
}

// ==========================================
// ALGERIAN NORMATIVE URBAN PROGRAMMING (CNERU 1995 & MSILA)
// ==========================================

export type NormSourceId = 'cneru_1995' | 'msila_2020';

export type CitySizeClassId =
  | 'cat1_lt25k'
  | 'cat2_25_50k'
  | 'cat3_50_150k'
  | 'cat4_150_250k'
  | 'cat5_250_350k'
  | 'cat6_gt350k';

export type ProgrammingScenarioType = 'actuelle' | 'court_terme' | 'moyen_terme' | 'long_terme';

export type NormSectorId =
  | 'enseignement'
  | 'sante'
  | 'protection_sociale'
  | 'jeunesse_sport'
  | 'culture_tourisme'
  | 'culte'
  | 'administration_securite'
  | 'commerce_services'
  | 'voirie_espaces_verts';

export type SpatialUnitLevel =
  | 'unite_base'
  | 'unite_voisinage'
  | 'groupement_uv'
  | 'quartier'
  | 'groupement_quartiers'
  | 'ville'
  | 'hors_programme';

export type RoundingRuleType =
  | 'threshold_ceil'
  | 'typology_allocation'
  | 'ratio_area_only'
  | 'nearest_step'
  | 'outside_program';

export interface CitySizeClassSpec {
  id: CitySizeClassId;
  labelAr: string;
  labelFr: string;
  minPop: number;
  maxPop: number | null;
  villeTypeHab: number | null;
  uniteBaseHab?: number;
  uniteBaseLogts?: number;
  uniteVoisinageHab?: number;
  uniteVoisinageLogts?: number;
  groupementUvHab?: number;
  groupementUvLogts?: number;
  quartierHab?: number;
  quartierLogts?: number;
  groupementQuartiersHab?: number;
  groupementQuartiersLogts?: number;
  habitatM2PerHab?: number;
  infraM2PerHab?: number;
  greenSpaceM2PerHab?: number;
  equipmentM2PerHab?: number;
  sourceCitation: string;
  isSpecialCase?: boolean;
}

export interface NormativeVariant {
  sourceDoc: NormSourceId;
  sourceCitation: string;
  thresholdHab?: number;
  populationServedMin?: number;
  populationServedMax?: number;
  ageGroupPercentByClass?: Partial<Record<CitySizeClassId, number>>;
  fixedAgeGroupPercent?: number;
  unitCapacity?: number;
  unitCapacityLabel?: string;
  unitSurfaceM2?: number;
  builtSurfaceM2?: number;
  ratioM2PerHab?: number;
  ratioLabelAr?: string;
  ratioLabelFr?: string;
  serviceRadiusMinM?: number;
  serviceRadiusMaxM?: number;
  spatialUnitLevel: SpatialUnitLevel;
  roundingRule: RoundingRuleType;
  roundingExplanationAr: string;
  roundingExplanationFr: string;
  conditionsAr?: string;
  conditionsFr?: string;
  isOutsideProgram?: boolean;
}

export interface EquipmentNormSpec extends NormativeVariant {
  id: string;
  code: string;
  sector: NormSectorId;
  facilityCategory: FacilityCategory;
  nameAr: string;
  nameFr: string;
  nameEn: string;
  targetGroupAr: string;
  targetGroupFr: string;
  conflictId?: string;
  alternativeVariant?: NormativeVariant;
}

export interface NormativeConflict {
  id: string;
  equipmentNameAr: string;
  equipmentNameFr: string;
  cneruValueAr: string;
  cneruValueFr: string;
  cneruSource: string;
  msilaValueAr: string;
  msilaValueFr: string;
  msilaSource: string;
  recommendedSource: NormSourceId;
  explanationAr: string;
  explanationFr: string;
}

export type AefTypologyChoice = 'auto' | 'A_108' | 'B_216' | 'C_324' | 'D_432';
export type CemBaseChoice = 'auto' | 'base3_324' | 'base4_432' | 'base5_540' | 'base6_648' | 'base7_756';

export interface DemographicScenarioInput {
  populationActuelle: number;
  tauxAccroissementPct: number;
  horizonAnnees: number;
  periodeReference: string;
  scenario: ProgrammingScenarioType;
  tol: number;
  cityClassOverride: CitySizeClassId | 'auto';
  preferredSource: NormSourceId;
  aefTypology: AefTypologyChoice;
  cemBase: CemBaseChoice;
  includeOutsideProgram: boolean;
}

export interface ProgramRowResult {
  normId: string;
  code: string;
  sector: NormSectorId;
  facilityCategory: FacilityCategory;
  nameAr: string;
  nameFr: string;
  nameEn: string;
  activeSource: NormSourceId;
  sourceCitation: string;
  populationReference: number;
  targetPopulationCount: number | null;
  normSummaryAr: string;
  normSummaryFr: string;
  theoreticalRawValue: number;
  theoreticalUnits: number;
  theoreticalCapacityTotal: number | null;
  existingUnits: number;
  existingCapacityTotal: number;
  existingSurfaceM2: number;
  deficitUnits: number;
  surplusUnits: number;
  deficitCapacity: number;
  surplusCapacity: number;
  unitsToCreate: number;
  unitSurfaceM2: number | null;
  surfaceNeededM2: number;
  totalProgrammedSurfaceM2: number;
  serviceRadiusMinM: number | null;
  serviceRadiusMaxM: number | null;
  spatialUnitLevel: SpatialUnitLevel;
  roundingRule: RoundingRuleType;
  formulaTextAr: string;
  formulaTextFr: string;
  roundingReasonAr: string;
  roundingReasonFr: string;
  observationAr: string;
  observationFr: string;
  hasConflict: boolean;
  conflictId?: string;
  isOutsideProgram: boolean;
  spatialPriority?: 'haute' | 'moyenne' | 'normale';
  spatialDiagnosisNoteAr?: string;
  spatialDiagnosisNoteFr?: string;
}

export interface SectorSummaryRow {
  sector: NormSectorId;
  theoreticalUnits: number;
  existingUnits: number;
  deficitUnits: number;
  surplusUnits: number;
  unitsToCreate: number;
  surfaceNeededM2: number;
  sharePercent: number;
}

export interface ProgrammingSynthesis {
  populationActuelle: number;
  populationProjetee: number;
  populationReference: number;
  effectiveHorizonYears: number;
  projectionFormula: string;
  scenario: ProgrammingScenarioType;
  detectedCityClass: CitySizeClassSpec;
  appliedCityClass: CitySizeClassSpec;
  estimatedDwellings: number;
  globalLandBalance: {
    habitatM2: number | null;
    infraM2: number | null;
    greenSpacesM2: number | null;
    theoreticalGlobalEquipM2: number | null;
  };
  totals: {
    theoreticalUnits: number;
    existingUnits: number;
    deficitUnits: number;
    surplusUnits: number;
    unitsToCreate: number;
    totalSurfaceNeededM2: number;
    totalSurfaceNeededHa: number;
    existingFacilitiesRecordsCount: number;
  };
  rows: ProgramRowResult[];
  proposedProgramRows: ProgramRowResult[];
  sectorSummary: SectorSummaryRow[];
  activeConflicts: NormativeConflict[];
}

export type QuantityCategory =
  | 'terrassement'
  | 'voirie_chaussee'
  | 'assainissement_pluvial'
  | 'eau_potable_aep'
  | 'eclairage_public'
  | 'espaces_verts'
  | 'equipements_batiment';

export interface QuantityTakeoffItem {
  id: string;
  /** Parent Project id (normalized in DB v6). */
  projectId: string;
  /** Owning Study id (normalized in DB v6). */
  studyId?: string;
  /** Optional link to the record that generated this line. */
  sourceRef?: { kind: 'vrd_network' | 'construction_task' | 'manual' | 'import'; id?: string };
  /** Executed (actual) quantity, used by construction monitoring. */
  executedQuantity?: number;
  category: QuantityCategory;
  itemCode: string; // e.g. "TR-01", "VRD-03"
  description: string;
  unit: 'm³' | 'm²' | 'ml' | 'u' | 'forfait' | 'tonne' | 'kg';
  quantity: number;
  unitPriceDZD: number;
  totalDZD: number;
  notes?: string;
}

export interface TerrainModelItem {
  id: string;
  /** Parent Project id (normalized in DB v6). */
  projectId: string;
  /** Owning Study id (normalized in DB v6). */
  studyId?: string;
  title: string;
  type: 'orthophoto' | 'mnt_dsm' | 'nuage_points' | 'courbes_niveau' | 'profil_en_long';
  droneModel: string;
  resolutionGSD: string; // e.g. "2.8 cm/pixel"
  flightAltitudeM: number;
  captureDate: string;
  crs: string;
  surfaceAreaHa: number;
  cutVolumeM3?: number; // Déblai m³
  fillVolumeM3?: number; // Remblai m³
  netVolumeM3?: number; // Bilan net m³
  datumElevationM?: number; // Cote de référence
  notes?: string;
}

// ==========================================
// URBAN PLANNING DECISION SUPPORT SYSTEM (DSS)
// ==========================================

export type StandardOrigin =
  | 'norme_officielle'
  | 'reference_externe'
  | 'hypothese'
  | 'valeur_utilisateur';

export interface StandardNormEntry {
  id: string;
  code: string;
  name: string;
  nameAr?: string;
  category: string;
  value: number | null; // null => Non défini
  unit: string;
  formula: string;
  source_document: string;
  source_page: string;
  source_article: string;
  source_table: string;
  applicability: string;
  version: string; // e.g. 'v1-CNERU1995-Msila2020'
  effective_date: string;
  origin: StandardOrigin;
  active: boolean;
  notes?: string;
}

export interface AuditLogEntry {
  id: string;
  studyId?: string;
  date: string;
  action: string;
  parameter: string;
  oldValue: string;
  newValue: string;
  reason: string;
  source: string;
}

export type DemographyMethod = 'geometrique' | 'lineaire' | 'historique';

export interface HistoricalPopulationPoint {
  year: number;
  population: number;
}

export interface DemographyInput {
  populationActuelle: number;
  anneeReference: number;
  anneeCible: number;
  horizonAnnees: number;
  tauxAccroissementPct: number; // % per year for geometric, or annual rate/delta
  methode: DemographyMethod;
  tailleMenage: number; // personnes / ménage
  historicalData: HistoricalPopulationPoint[];
}

export interface DemographyScenarioOutput {
  id: 'faible' | 'moyen' | 'fort';
  labelAr: string;
  labelFr: string;
  tauxAccroissementPct: number;
  populationProjetee: number;
  menagesEstimes: number;
  formule: string;
}

export interface DemographyResult {
  populationActuelle: number;
  populationProjetee: number;
  tauxAccroissementPct: number;
  tauxHistoriqueCalculePct: number | null;
  horizonAnnees: number;
  methodeUtilisee: DemographyMethod;
  formule: string;
  hypotheses: string[];
  menagesActuels: number;
  menagesProjetes: number;
  scenariosComparatifs: DemographyScenarioOutput[];
  warnings: string[];
}

export interface ResultCardMetric {
  id: string;
  labelAr: string;
  labelFr: string;
  value: number | null;
  unit: string;
  formula: string;
  inputsUsed: string;
  source: string;
  origin: StandardOrigin | 'calcul_projet';
  status: 'calcule' | 'non_defini' | 'alerte';
  notes?: string;
}

export type RoadHierarchyType =
  | 'voie_principale'
  | 'voie_secondaire'
  | 'voie_tertiaire'
  | 'voie_locale';

export interface RoadSegmentSpec {
  id: string;
  name: string;
  hierarchy: RoadHierarchyType;
  lengthM: number;
  widthM: number;
  empriseM: number;
}

export interface RoadNetworkSummary {
  totalLengthM: number;
  totalLengthKm: number;
  totalSurfaceM2: number;
  totalSurfaceHa: number;
  roadDensityKmKm2: number | null;
  roadToAreaRatioPct: number | null;
  byHierarchy: Record<RoadHierarchyType, { count: number; lengthM: number; surfaceM2: number }>;
  cneruCheckNote: string;
  warnings: string[];
}

export interface ParkingActivityInput {
  id: string;
  labelAr: string;
  labelFr: string;
  type: 'logement' | 'equipement' | 'commerce' | 'bureau';
  quantityOrArea: number;
  unit: 'logements' | 'm2';
  ratioPlacesPerUnit: number | null; // null => Non défini unless user sets hypothesis
  existingPlaces: number;
  origin: StandardOrigin;
  sourceLabel: string;
}

export interface ParkingSummary {
  rows: Array<
    ParkingActivityInput & {
      placesNecessaires: number | null;
      deficit: number | null;
    }
  >;
  totalPlacesNecessaires: number | null;
  totalPlacesExistantes: number;
  deficitTotal: number | null;
  hasUndefinedRules: boolean;
  warnings: string[];
}

export interface HousingInput {
  population: number;
  tailleMoyenneMenage: number;
  tol: number;
  logementsExistants: number;
  logementsProjetes: number;
  surfaceConstructibleHabitatM2: number;
  surfaceMoyenneLogementM2: number | null; // null if not specified
}

export interface HousingResult {
  menages: number;
  besoinLogementsMenages: number;
  besoinLogementsTol: number;
  deficitActuel: number;
  besoinFuturTotal: number;
  ecartAvecProjet: number; // logementsProjetes - besoinFuturTotal
  capaciteFonciereLogements: number | null;
  sourceTol: string;
  warnings: string[];
}

export interface CarryingCapacityInput {
  superficieM2: number;
  surfaceConstructibleM2: number | null;
  cos: number | null; // Strictly user-provided or regulatory; never invented
  ces: number | null;
  nombreEtages: number | null;
  surfaceMoyenneLogementM2: number | null;
  tailleMenage: number;
  normEquipmentM2PerHab: number | null;
}

export interface CarryingCapacityResult {
  surfaceConstructibleUtiliseeM2: number;
  empriseSolMaxM2: number | null;
  shonConstructibleMaxM2: number | null;
  capaciteLogements: number | null;
  capacitePopulation: number | null;
  besoinEquipementsEstimeM2: number | null;
  missingRegulatoryParams: string[];
  metrics: ResultCardMetric[];
}

export interface DetailedLandBalanceInput {
  superficieTotaleM2: number;
  surfaceBatieM2: number;
  logementsM2: number;
  voirieM2: number;
  equipementsM2: number;
  espacesVertsM2: number;
  stationnementM2: number;
  autresOccupationsM2: number;
  allowGeometricOverlap?: boolean;
}

export interface DetailedLandBalanceResult {
  superficieTotaleM2: number;
  superficieTotaleHa: number;
  surfaceBatieM2: number;
  surfaceNonBatieM2: number;
  sommeAffectationsM2: number;
  ecartM2: number;
  isExceeded: boolean;
  items: Array<{
    key: string;
    labelAr: string;
    labelFr: string;
    areaM2: number;
    areaHa: number;
    percent: number;
  }>;
  warnings: string[];
}

export interface GreenSpaceResult {
  superficieTotaleM2: number;
  superficieVerteProjetM2: number;
  ratioVertPct: number;
  m2ParHabitantProjet: number;
  normeCneruM2ParHab: number;
  normeMsilaM2ParHab: number;
  besoinCneruM2: number;
  besoinMsilaM2: number;
  deficitCneruM2: number;
  deficitMsilaM2: number;
  sourceCitation: string;
}

export interface MulticriteriaCriterion {
  id: string;
  nameAr: string;
  nameFr: string;
  weightPct: number;
  direction: 'maximize' | 'minimize'; // e.g., distance to nuisance maximize, slope minimize
  unit: string;
}

export interface CandidateSite {
  id: string;
  studyId?: string;
  name: string;
  parcelRef?: string;
  areaM2: number;
  values: Record<string, number>; // criterionId -> raw numeric value
  constraintsNotes?: string;
  available: boolean;
}

export interface SiteScoreBreakdown {
  siteId: string;
  siteName: string;
  totalScore: number; // 0-100
  rank: number;
  available: boolean;
  contributions: Array<{
    criterionId: string;
    nameAr: string;
    nameFr: string;
    rawValue: number;
    normalizedScore: number; // 0-100
    weightNormalizedPct: number;
    weightedContribution: number;
  }>;
  explanationAr: string;
  explanationFr: string;
}

export interface MultiCriteriaResult {
  totalWeightInput: number;
  weightsNormalized: boolean;
  rankedSites: SiteScoreBreakdown[];
  bestSiteId: string | null;
  comparisonExplanationAr: string;
  comparisonExplanationFr: string;
  warnings: string[];
}

export interface PlanningScenario {
  id: string;
  studyId: string;
  nameAr: string;
  nameFr: string;
  type: 'actuel' | 'croissance_moyenne' | 'croissance_forte' | 'projet' | 'personnalise';
  population: number;
  logements: number;
  equipementsCount: number;
  equipementsSurfaceM2: number;
  voirieM2: number;
  espacesVertsM2: number;
  surfaceConsommeeM2: number;
  superficieTotaleM2: number;
  horizonAnnees: number;
  notes?: string;
}

export interface ScenarioComparisonRow {
  scenarioId: string;
  nameAr: string;
  nameFr: string;
  population: number;
  logements: number;
  equipementsCount: number;
  surfaceConsommeeHa: number;
  densiteBruteHabHa: number;
  espacesVertsM2Hab: number;
  deficitLogements: number;
  tauxCouvertureFoncierPct: number;
  isRecommended: boolean;
}

export interface ScenarioComparatorResult {
  rows: ScenarioComparisonRow[];
  recommendedScenarioId: string | null;
  recommendationReasonAr: string;
  recommendationReasonFr: string;
  criteriaUsed: string[];
  tradeoffsAr: string;
  tradeoffsFr: string;
}

export type RegulatoryStatus = 'conforme' | 'non_conforme' | 'a_verifier' | 'non_applicable';

export interface RegulatoryCheckItem {
  id: string;
  studyId?: string;
  ruleNameAr: string;
  ruleNameFr: string;
  category: string;
  requiredValue: number | null;
  comparator: '>=' | '<=' | '==' | 'range';
  requiredMax?: number;
  projectValue: number | null;
  unit: string;
  deviation: number | null; // projectValue - requiredValue
  status: RegulatoryStatus;
  source: string;
  origin: StandardOrigin;
  notes?: string;
}

export interface DataQualityIssue {
  id: string;
  severity: 'error' | 'warning' | 'suggestion';
  module: string;
  messageAr: string;
  messageFr: string;
  field?: string;
}

export interface SpatialCoverageResult {
  facilityCount: number;
  radiusM: number;
  studyAreaM2: number;
  coveredAreaM2: number;
  coveragePct: number;
  populationTotal: number;
  populationBienDesservie: number; // <= radiusM * 0.6
  populationMoyennementDesservie: number; // 0.6..1.0 * radiusM
  populationSousDesservie: number; // > radiusM
  roadNetworkLengthInZoneM: number;
  usesRoadProximityBoost: boolean;
  zoneStatus: Array<{
    zoneName: string;
    minDistanceToFacilityM: number | null;
    tier: 'bien_desservie' | 'moyennement_desservie' | 'sous_desservie';
  }>;
}

// ==========================================
// EPIC LAB GEOAI SPATIAL ANALYSIS & DATA LAYER
// ==========================================

export type EpicDataSourceMode = 'study_layers' | 'uploaded_files' | 'live_osm' | 'sample_city';

export type EpicBuiltUpClass = 'Low' | 'Medium' | 'High';

export type EpicChangeType = 'intensified' | 'new_development' | 'declined' | 'stable';

export type EpicIndicatorGroup = 'building' | 'distribution' | 'road' | 'service' | 'environment';

export type EpicIndicatorKey =
  | 'bld_count'
  | 'bld_density'
  | 'builtup_area'
  | 'coverage_ratio'
  | 'mean_footprint'
  | 'median_footprint'
  | 'std_footprint'
  | 'max_footprint'
  | 'small_bld_share'
  | 'large_bld_share'
  | 'mean_perimeter'
  | 'mean_compactness'
  | 'mean_levels'
  | 'floor_area_ratio'
  | 'mean_nn_dist'
  | 'neighbour_coverage'
  | 'road_length'
  | 'road_density'
  | 'intersection_count'
  | 'intersection_density'
  | 'major_road_share'
  | 'dist_major_road'
  | 'amenity_count'
  | 'service_diversity'
  | 'dist_school'
  | 'dist_health'
  | 'green_share'
  | 'water_share'
  | 'ndvi_mean'
  | 'ndbi_mean';

export interface EpicIndicatorDefinition {
  key: EpicIndicatorKey;
  labelAr: string;
  labelFr: string;
  group: EpicIndicatorGroup;
  unit: string;
  pct?: boolean;
  spectral?: boolean;
  formula: string;
}

export interface EpicMetricGeom {
  pts: [number, number][];
  area: number;
  perim: number;
  cx: number;
  cy: number;
  bb: [number, number, number, number];
  lon: number;
  lat: number;
}

export interface EpicBuildingFeature {
  type: 'Feature';
  properties: {
    source: string;
    osm_id?: string | null;
    ext_id?: string | null;
    levels: number | null;
    kind: string;
  };
  geometry: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
  _m?: EpicMetricGeom;
  _priority?: number;
  _cell?: string | null;
}

export interface EpicRoadFeature {
  type: 'Feature';
  properties: {
    osm_id?: string | number;
    highway: string;
    major: boolean;
    name: string | null;
    nodes: Array<string | number>;
  };
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  _m?: {
    pts: [number, number][];
    len: number;
  };
}

export interface EpicAmenityFeature {
  type: 'Feature';
  properties: {
    osm_id?: string;
    category: string;
    name: string | null;
    tag: string;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}

export interface EpicLandCoverPolygon {
  type: 'Feature';
  properties: {
    osm_id?: string | number;
    kind?: string;
  };
  geometry: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
  _m?: {
    pts: [number, number][];
    bb: [number, number, number, number];
  };
}

export interface EpicGeoCollection {
  buildings: EpicBuildingFeature[];
  roads: EpicRoadFeature[];
  amenities: EpicAmenityFeature[];
  green: EpicLandCoverPolygon[];
  water: EpicLandCoverPolygon[];
  rawCount: number;
  /** Features not imported because their coordinates could not be placed (unknown/invalid CRS). */
  rejectedCount?: number;
  /** Polygon features whose semantic class is unknown (not treated as buildings). */
  unclassifiedCount?: number;
}

export interface EpicBuildingQualityReport {
  input: Record<string, number>;
  dropped: Record<string, number>;
  repaired: number;
  outsideAoi: number;
  slivers: number;
  oversized: number;
  duplicates: number;
  duplicatesBySource: Record<string, number>;
  kept: number;
  withLevels: number;
  bySource: Record<string, number>;
}

export interface EpicRoadQualityReport {
  kept: number;
  dropped: number;
  namedShare: number;
}

export interface EpicAnalysisCell {
  id: string;
  i: number;
  j: number;
  bounds: [number, number, number, number]; // [w, s, e, n] lon/lat
  polygon: [number, number][]; // outer ring lon/lat
  clipped: [number, number][] | null; // clipped ring lon/lat
  area: number; // m² inside AOI
  fullArea: number; // full grid square m²
  ind: Record<EpicIndicatorKey, number | null>;
  flags: Array<'possible_missing_buildings'>;
  score: number;
  seedLabel: EpicBuiltUpClass | null;
  manualLabel: EpicBuiltUpClass | null;
  pred: EpicBuiltUpClass;
  prob: number;
  probs: [number, number, number]; // [p_low, p_medium, p_high]
  change?: {
    from: EpicBuiltUpClass;
    to: EpicBuiltUpClass;
    type: EpicChangeType;
    d_bld_count: number;
    d_builtup_area: number;
    d_coverage: number;
    d_road_length: number;
  };
}

export interface EpicIndicatorSummaryStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  n: number;
}

export interface EpicRandomForestValidation {
  confusion: number[][];
  accuracy: number;
  kappa: number;
  macroF1: number;
  perClass: Array<{
    name: EpicBuiltUpClass;
    precision: number;
    recall: number;
    f1: number;
    support: number;
  }>;
  trainSize: number;
  testSize: number;
  /**
   * What the held-out labels are. 'auto_seed' labels are derived from the same indicators
   * used as features: metrics then measure CONSISTENCY with the seed rule, not accuracy against ground truth.
   */
  labelBasis?: 'auto_seed' | 'manual' | 'mixed';
  manualLabelCount?: number;
}

export interface EpicModelSummary {
  keys: EpicIndicatorKey[];
  validation: EpicRandomForestValidation | null;
  importance: Array<{ key: EpicIndicatorKey; value: number }>;
  labelled: number;
  manual: number;
  labelCounts: Record<string, number>;
}

export interface EpicChangeDetectionSummary {
  baselineDate: string;
  sameSourceNormalized: boolean;
  matrix: number[][];
  tally: Record<EpicChangeType, number>;
  newBuildings: number;
  addedArea: number;
  addedRoad: number;
}

export interface EpicSpectralStatus {
  mode: 'computed_user_grid' | 'stac_metadata_only' | 'skipped';
  scenes: Array<{ id: string; date: string; cloud: number; bbox?: number[] }>;
  noteAr: string;
  noteFr: string;
}

export interface EpicAnalysisConfig {
  sourceMode: EpicDataSourceMode;
  cellSize: number; // Supports 50, 100, 250, 500, or custom meter step >= 25
  enableChangeDetection: boolean;
  baselineDate: string;
  enableSpectralQuery: boolean;
  manualLabels: Record<string, EpicBuiltUpClass>;
}

export type EpicDomainKey = 'buildings' | 'roads' | 'services' | 'green';

export type EpicDomainSourceType = 'osm' | 'local' | 'uploaded' | 'derived' | 'none';

export type EpicDomainStatusState = 'available' | 'failed' | 'missing' | 'partial';

export type EpicQualityRating = 'Good' | 'Warning' | 'Poor' | 'Unavailable';

export interface EpicDomainSourceStatus {
  domain: EpicDomainKey;
  sourceLabel: string;
  sourceType: EpicDomainSourceType;
  status: EpicDomainStatusState;
  featureCount: number | null; // Strictly null when source failed & no fallback data exists
  crs: string;
  lastUpdate: string;
  quality: EpicQualityRating;
  reason?: string;
  fallbackUsed?: string;
}

export interface EpicDataAcquisitionReport {
  requestedMode: EpicDataSourceMode;
  effectiveSourceLabel: string;
  analysisCrs: string;
  storageCrs: string;
  attemptedSources: string[];
  fallbackApplied: boolean;
  fallbackReason?: string;
  overallQuality: EpicQualityRating;
  domains: Record<EpicDomainKey, EpicDomainSourceStatus>;
  log: string[];
  warnings: string[];
}

export interface EpicAnalysisResult {
  aoiGeoJson: {
    type: 'Feature';
    geometry: { type: 'Polygon'; coordinates: [number, number][][] };
  };
  areaKm2: number;
  cellSize: number;
  sourceMode: EpicDataSourceMode;
  acquisitionReport?: EpicDataAcquisitionReport;
  cells: EpicAnalysisCell[];
  buildings: EpicBuildingFeature[];
  roads: EpicRoadFeature[];
  amenities: EpicAmenityFeature[];
  green: EpicLandCoverPolygon[];
  water: EpicLandCoverPolygon[];
  quality: {
    buildings: EpicBuildingQualityReport;
    roads: EpicRoadQualityReport;
  };
  summary: Record<EpicIndicatorKey, EpicIndicatorSummaryStats | null>;
  classShares: Record<EpicBuiltUpClass, number>;
  model: EpicModelSummary;
  change: EpicChangeDetectionSummary | null;
  spectral: EpicSpectralStatus;
  insightsAr: string[];
  insightsFr: string[];
  warnings: string[];
  runAt: string;
}

export interface UrbanDiagnosisSummary {
  populationSpatialContextAr: string;
  populationSpatialContextFr: string;
  buildingDensityPerKm2: number;
  meanCoverageRatioPct: number;
  meanFloorAreaRatio: number;
  builtUpIntensityShares: Record<EpicBuiltUpClass, number>;
  roadDensityKmKm2: number;
  meanDistMajorRoadM: number;
  meanDistSchoolM: number;
  meanDistHealthM: number;
  servicesCoveragePct: number;
  greenCoverageMeanPct: number;
  highIntensityCells?: number;
  mediumIntensityCells?: number;
  lowIntensityCells?: number;
  underservedCells?: number;
  developmentCells?: number;
  highIntensityFarHealthCells: number;
  denseFarSchoolCells: number;
  highIntensityNoGreenCells: number;
  informalPatternCells: number;
  missingBuildingsFlagCells: number;
  lowConfidenceCells: number;
  spatialImbalanceNotesAr?: string[];
  spatialImbalanceNotesFr?: string[];
  priorityAlertsAr: string[];
  priorityAlertsFr: string[];
  urgentSectors: NormSectorId[];
}

export type EpicThematicMode = 'class' | 'confidence' | 'indicator' | 'change' | 'labels';

export interface EpicThematicLegendItem {
  label: string;
  color: string;
  count: number;
  min?: number | null;
  max?: number | null;
}

export interface EpicThematicClassification {
  mode: EpicThematicMode;
  indicatorKey?: EpicIndicatorKey;
  titleAr: string;
  titleFr: string;
  breaks: number[];
  legend: EpicThematicLegendItem[];
  cellColors: Record<string, string>;
  method?: 'quantile' | 'equal_interval' | 'natural_breaks' | 'custom';
}

export interface EpicToProgrammingHandoff {
  studyId: string;
  studyTitle: string;
  transferredAt: string;
  areaKm2: number;
  cellSizeM: number;
  cellsCount: number;
  sourceMode: EpicDataSourceMode;
  completenessScorePct: number;
  rawDataCount: number;
  cleanBuildingsCount: number;
  cleanRoadsCount: number;
  amenitiesCount: number;
  urbanDiagnosis: UrbanDiagnosisSummary;
  recommendedSectorPriorities: NormSectorId[];
  programmingNotesAr: string;
  programmingNotesFr: string;
}

export interface UnifiedDataLayerSnapshot {
  raw: {
    studyId: string;
    population: number;
    grossAreaHa: number;
    parcelsCount: number;
    facilitiesCount: number;
    gisLayersCount: number;
    rawBuildingsCount: number;
    rawRoadsCount: number;
    rawAmenitiesCount: number;
  };
  clean: {
    buildingsKept: number;
    buildingsRepaired: number;
    buildingsDropped: number;
    buildingsSliversRemoved: number;
    buildingsOutsideAoi: number;
    buildingsDuplicatesRemoved: number;
    roadsKept: number;
    roadsDropped: number;
    roadsNamedSharePct: number;
    parcelsAreaM2: number;
    withLevelsPct: number;
  };
  validated: {
    isReadyForDecision: boolean;
    completenessScorePct: number;
    confidenceTier: 'haute' | 'moyenne' | 'faible';
    blockingIssues: DataQualityIssue[];
    warnings: DataQualityIssue[];
    suggestions: DataQualityIssue[];
  };
  sharedEntities: {
    populationRef: number;
    householdSize: number;
    grossAreaM2: number;
    buildingsAreaM2: number;
    roadsLengthM: number;
    facilitiesCount: number;
    parcelsCount: number;
  };
  epicQuality: {
    buildings: EpicBuildingQualityReport;
    roads: EpicRoadQualityReport;
  };
}

export interface TraceabilityRecord {
  id: string;
  stage:
    | 'DATA_ENGINE'
    | 'EPIC_ANALYSIS'
    | 'URBAN_DIAGNOSIS'
    | 'URBAN_PROGRAMMING'
    | 'DEFICIT_ENGINE'
    | 'SITE_SELECTION'
    | 'SCENARIO_ENGINE'
    | 'DECISION_SUPPORT';
  labelAr: string;
  labelFr: string;
  inputSummary: string;
  formulaOrAlgorithm: string;
  parameters: string;
  resultValue: string;
  source: string;
  qualityConfidence: string;
  status: 'calcule' | 'non_defini' | 'alerte';
}

// ==========================================
// GNSS / RTK / PPK (RTKLIB BACKEND ENGINE)
// ==========================================

export type GnssProcessingMode =
  | 'static'
  | 'kinematic'
  | 'dgps'
  | 'single'
  | 'movingbase'
  | 'ppp_kinematic'
  | 'ppp_static';

export type GnssCrsId =
  | 'EPSG:3055_NORD'
  | 'EPSG:3056_SUD'
  | 'UTM_30N'
  | 'UTM_31N'
  | 'UTM_32N'
  | 'WGS84';

export type GnssFileRole = 'rover_obs' | 'base_obs' | 'nav' | 'pos_solution' | 'sp3' | 'unknown';

export type GnssSolutionQualityCode = 1 | 2 | 3 | 4 | 5 | 6;

export interface RinexFileMetadata {
  fileName: string;
  fileSizeBytes: number;
  detectedRole: GnssFileRole;
  rinexVersion: string | null;
  rinexType: string | null;
  markerName: string | null;
  markerNumber: string | null;
  receiverType: string | null;
  antennaType: string | null;
  antennaDeltaH: number | null;
  antennaDeltaE: number | null;
  antennaDeltaN: number | null;
  approxPositionXYZ: [number, number, number] | null;
  approxLatLonH: { lat: number; lon: number; height: number } | null;
  firstObsTime: string | null;
  lastObsTime: string | null;
  intervalSec: number | null;
  obsTypes: string[];
  warnings: string[];
}

export interface GnssSolutionEpoch {
  pointId: string;
  timestamp: string;
  epochMs: number;
  latitude: number;
  longitude: number;
  height: number;
  easting: number;
  northing: number;
  elevation: number;
  q: GnssSolutionQualityCode;
  statusLabel: 'Fix' | 'Float' | 'SBAS' | 'DGPS' | 'Single' | 'PPP';
  ns: number;
  sdn: number;
  sde: number;
  sdu: number;
  sdTot: number;
  age: number;
  ratio: number;
  isValid: boolean;
  anomalyFlags: string[];
}

export interface GnssQualitySummary {
  totalEpochs: number;
  validEpochs: number;
  invalidEpochs: number;
  fixedCount: number;
  floatCount: number;
  singleCount: number;
  otherCount: number;
  fixRatioPct: number;
  floatRatioPct: number;
  singleRatioPct: number;
  minSats: number;
  meanSats: number;
  maxSats: number;
  meanSdHorizM: number;
  meanSdVertM: number;
  maxSdHorizM: number;
  meanRatio: number;
  missingGapsCount: number;
  maxGapSec: number;
  heightAnomaliesCount: number;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  warnings: string[];
  errors: string[];
}

export interface GnssSession {
  id: string;
  projectId: string;
  missionId?: string;
  title: string;
  createdAt: string;
  mode: GnssProcessingMode;
  crs: GnssCrsId;
  elevationMaskDeg: number;
  frequencies: 'l1' | 'l1+l2' | 'l1+l2+l5';
  roverMeta: RinexFileMetadata | null;
  baseMeta: RinexFileMetadata | null;
  navMeta: RinexFileMetadata | null;
  posFileName?: string;
  roverAntennaType?: string;
  roverAntennaH?: number;
  baseAntennaType?: string;
  baseAntennaH?: number;
  epochs: GnssSolutionEpoch[];
  quality: GnssQualitySummary;
  logs: string[];
  warnings: string[];
  linkedParcelId?: string;
  rawPosText?: string;
}

// ==========================================
// TOPOGRAPHY TERRAIN ANALYSIS ENGINE
// (GNSS/POS -> Survey Points -> Surface -> DEM -> Contours -> Slope/Aspect -> Profiles -> Cut/Fill)
// ==========================================

export type TerrainVerticalTransformMode = 'none' | 'constant_offset' | 'geoid_n';

export interface TerrainVerticalConfig {
  mode: TerrainVerticalTransformMode;
  offsetM: number; // Explicit user-supplied vertical shift (+m)
  geoidUndulationN: number; // Explicit user-supplied N so H_ortho = h_ellips - N
}

export type TerrainHeightSource =
  | 'RTKLIB_POS_Height_AsIs'
  | 'RTKLIB_POS_With_Explicit_Offset'
  | 'RTKLIB_POS_With_Explicit_Geoid_N'
  | 'Survey_File_Height_AsIs';

export type TerrainSurveyFilterMode = 'all_valid' | 'fix_and_float' | 'fix_only';

export interface TerrainSurveyPoint {
  id: string;
  pointId: string;
  easting: number; // meters
  northing: number; // meters
  height: number; // raw Z from POS
  elevation: number; // Z used for terrain surface (equals height unless explicit transform configured)
  heightSource: TerrainHeightSource;
  latitude: number;
  longitude: number;
  quality: GnssSolutionQualityCode;
  status: GnssSolutionEpoch['statusLabel'];
  timestamp: string;
  sdHorizM: number;
  sdVertM: number;
  satellites: number;
  ratio: number;
  isValid: boolean;
  invalidReason?: string;
  /** Where the point comes from: raw GNSS epoch, averaged GNSS occupation, or survey file (total station / CSV). */
  origin?: 'gnss_epoch' | 'gnss_occupation' | 'survey_file';
  code?: string;
  epochCount?: number;
}

export type TerrainInterpolationMethod = 'TIN' | 'IDW';

export interface TerrainQualityCheckItem {
  id: string;
  labelAr: string;
  labelFr: string;
  status: 'pass' | 'warn' | 'fail';
  detailAr: string;
  detailFr: string;
}

export interface TerrainQualityControlReport {
  canGenerateDem: boolean;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  totalInputPoints: number;
  validPoints: number;
  uniquePoints: number;
  duplicatePointsCount: number;
  missingZCount: number;
  invalidCoordCount: number;
  crs: GnssCrsId;
  isMetricCrs: boolean;
  extentWidthM: number;
  extentHeightM: number;
  convexHullAreaM2: number;
  isCollinear: boolean;
  pointsInsideBoundaryCount: number;
  recommendedMinCellSizeM: number;
  checks: TerrainQualityCheckItem[];
  blockingReasonsAr: string[];
  blockingReasonsFr: string[];
  warningsAr: string[];
  warningsFr: string[];
}

export interface TinTriangle {
  a: number; // index into TinSurface.vertices
  b: number;
  c: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TinSurface {
  vertices: Array<{ x: number; y: number; z: number; pointId: string }>;
  triangles: TinTriangle[];
  convexHull: [number, number][];
}

export interface DemRaster {
  id: string;
  crs: GnssCrsId;
  epsgCode: number | null;
  method: TerrainInterpolationMethod;
  cellSizeM: number;
  cols: number;
  rows: number;
  minX: number; // Western edge (meters)
  minY: number; // Southern edge (meters)
  maxX: number; // Eastern edge (meters)
  maxY: number; // Northern edge (meters)
  noDataValue: number;
  /** Row-major south-to-north [row * cols + col], NaN for outside convex hull / AOI */
  values: number[];
  minElevationM: number;
  maxElevationM: number;
  meanElevationM: number;
  reliefM: number;
  validCellCount: number;
  totalCellCount: number;
  coveredAreaM2: number;
  sourcePointCount: number;
  convexHull: [number, number][];
  boundaryPolygon: [number, number][] | null;
  quality: TerrainQualityControlReport;
  tin?: TinSurface;
  createdAt: string;
}

export type ContourIntervalOption = 0.25 | 0.5 | 1 | 2 | 5 | 10;

export interface ContourLineFeature {
  id: string;
  elevation: number;
  contourType: 'major' | 'minor';
  geometry: [number, number][]; // polyline in Easting/Northing meters
  lengthM: number;
  sourceDemId: string;
}

export interface ContourGenerationResult {
  intervalM: number;
  majorIntervalM: number;
  sourceDemId: string;
  contours: ContourLineFeature[];
  majorCount: number;
  minorCount: number;
  minElevationM: number;
  maxElevationM: number;
}

export interface SlopeAspectGrid {
  cols: number;
  rows: number;
  slopeDeg: number[]; // NaN where invalid
  slopePct: number[]; // NaN where invalid
  aspectDeg: number[]; // 0..360 clockwise from North, -1 flat, NaN invalid
  minSlopeDeg: number;
  maxSlopeDeg: number;
  meanSlopeDeg: number;
  minSlopePct: number;
  maxSlopePct: number;
  meanSlopePct: number;
  slopeClassesPct: {
    flat_0_3: number;
    gentle_3_8: number;
    moderate_8_15: number;
    steep_15_30: number;
    verySteep_gt30: number;
  };
}

export interface ProfileStationSample {
  distanceM: number;
  easting: number;
  northing: number;
  groundElevationM: number | null;
  designElevationM: number | null;
  cutDepthM: number | null;
  fillDepthM: number | null;
}

export interface TerrainProfileResult {
  vertices: [number, number][];
  totalLength2DM: number;
  surfaceLength3DM: number;
  sampleStepM: number;
  stations: ProfileStationSample[];
  minElevationM: number | null;
  maxElevationM: number | null;
  elevationGainM: number;
  elevationLossM: number;
  maxSlopePct: number;
}

export interface TerrainCutFillResult {
  mode: 'flat_datum' | 'sloped_plane';
  datumElevationM: number;
  slopeXPercent: number;
  slopeYPercent: number;
  cutVolumeM3: number;
  fillVolumeM3: number;
  netVolumeM3: number; // cut - fill
  cutAreaM2: number;
  fillAreaM2: number;
  neutralAreaM2: number;
  maxCutDepthM: number;
  maxFillDepthM: number;
  /** Row-major delta (ground - design): >0 cut, <0 fill, NaN outside DEM */
  deltaValues: number[];
}

export interface SavedTerrainAnalysis {
  id: string;
  projectId: string;
  gnssSessionId?: string;
  title: string;
  createdAt: string;
  crs: GnssCrsId;
  method: TerrainInterpolationMethod;
  cellSizeM: number;
  pointCount: number;
  minElevationM: number;
  maxElevationM: number;
  meanElevationM: number;
  reliefM: number;
  contourIntervalM: number;
  contoursCount: number;
  datumElevationM?: number;
  cutVolumeM3?: number;
  fillVolumeM3?: number;
  netVolumeM3?: number;
}

export interface SavedEpicWorkspace {
  studyId: string;
  projectId?: string;
  aoiRing: [number, number][] | null;
  config: EpicAnalysisConfig;
  rawCollection: EpicGeoCollection | null;
  uploadedCollection?: EpicGeoCollection | null;
  uploadedFileName?: string | null;
  uploadedCrs?: string | null;
  baselineCollection?: EpicGeoCollection | null;
  acquisitionReport?: EpicDataAcquisitionReport | null;
  spectralStatus?: EpicSpectralStatus;
  epicResult: EpicAnalysisResult | null;
  urbanDiagnosis: UrbanDiagnosisSummary | null;
  updatedAt: string;
}

export * from './extended.ts';
