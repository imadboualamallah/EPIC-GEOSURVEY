/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  UrbanStudy,
  UrbanFacilityItem,
  GisLayer,
  StandardNormEntry,
  OfficeSettings,
  DemographyResult,
  ProgrammingSynthesis,
  DetailedLandBalanceResult,
  ResultCardMetric,
  CarryingCapacityResult,
  HousingResult,
  RoadNetworkSummary,
  ParkingSummary,
  GreenSpaceResult,
  SpatialCoverageResult,
  MultiCriteriaResult,
  ScenarioComparatorResult,
  RegulatoryCheckItem,
  DataQualityIssue,
  RoadSegmentSpec,
  ParkingActivityInput,
  CandidateSite,
  PlanningScenario,
  Parcel,
  EpicAnalysisConfig,
  EpicAnalysisResult,
  EpicGeoCollection,
  EpicSpectralStatus,
  TraceabilityRecord,
  UnifiedDataLayerSnapshot,
  UrbanDiagnosisSummary,
  SavedEpicWorkspace,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { CNERU_DEFAULT_TOL } from '../../data/urbanStandardsDZ.ts';
import { runDemographyEngine } from './demographyEngine.ts';
import { DEFAULT_DEMOGRAPHIC_SCENARIO, runUrbanProgramming } from '../urbanProgrammingEngine.ts';
import {
  computeDetailedLandBalance,
  computeAllDensities,
  computeCarryingCapacity,
  computeHousingNeeds,
  computeRoadNetworkSummary,
  computeParkingDemand,
  computeGreenSpaceAnalysis,
} from './landHousingInfraEngine.ts';
import { computeSpatialEquipmentCoverage } from './spatialCoverageEngine.ts';
import { DEFAULT_SITE_CRITERIA, runMultiCriteriaSiteSelection } from './siteSelectionEngine.ts';
import { comparePlanningScenarios } from './scenarioEngine.ts';
import { buildProjectRegulatoryBalance, runDataQualityCheck } from './regulatoryAndQualityEngine.ts';
import { AutomatedReportBundle, generateAutomated16SectionReport } from './centralExportEngine.ts';
import { getNormValueById } from './referenceEngine.ts';
import { extractExplicitLocalGisLayers } from './epicSourcesEngine.ts';
import { geodesicPolygonAreaM2 } from './epicGeoUtils.ts';
import {
  EPIC_INDICATORS,
  deriveUrbanDiagnosisFromEpic,
  runFullEpicPipeline,
} from './epicAnalysisEngine.ts';
import {
  buildDecisionTraceabilityChain,
  buildUnifiedDataLayer,
} from './unifiedDataLayer.ts';

export type UrbanDssState = NonNullable<UrbanStudy['dssState']>;

export interface UnifiedUrbanProjectSnapshot {
  study: UrbanStudy;
  resolvedDssState: UrbanDssState;
  demography: DemographyResult;
  programming: ProgrammingSynthesis;
  landBalance: DetailedLandBalanceResult;
  densities: ResultCardMetric[];
  carryingCapacity: CarryingCapacityResult;
  housing: HousingResult;
  roads: RoadNetworkSummary;
  parking: ParkingSummary;
  greenSpaces: GreenSpaceResult;
  spatialCoverage: SpatialCoverageResult;
  siteSelection: MultiCriteriaResult;
  scenarios: ScenarioComparatorResult;
  regulatory: RegulatoryCheckItem[];
  dataQuality: DataQualityIssue[];
  dataLayer: UnifiedDataLayerSnapshot;
  epicAnalysis: EpicAnalysisResult;
  urbanDiagnosis: UrbanDiagnosisSummary;
  traceability: TraceabilityRecord[];
  report: AutomatedReportBundle;
}

export function buildDefaultDssStateForStudy(
  study: UrbanStudy,
  studyLayers: GisLayer[],
  mergedNorms: StandardNormEntry[]
): UrbanDssState {
  const existing: UrbanDssState = study.dssState || {};

  // Build road segments from GIS vector_line features if user hasn't customized roads yet
  let defaultRoads: RoadSegmentSpec[] = existing.roads || [];
  if (defaultRoads.length === 0) {
    const roadLines = studyLayers.filter((l) => l.visible && l.type === 'vector_line');
    const derived: RoadSegmentSpec[] = [];
    roadLines.forEach((layer) => {
      layer.features.forEach((f, idx) => {
        // Only measured lengths are used (no default length).
        const len = Number(f.lengthM);
        if (!(len > 0)) return;
        // Hierarchy from the feature attributes only (never from its position in the list).
        const cat = `${f.category || ''} ${f.properties?.highway || ''} ${f.name || ''}`.toLowerCase();
        const hierarchy: RoadSegmentSpec['hierarchy'] = /princip|primary|trunk|motorway|artère/.test(cat)
          ? 'voie_principale'
          : /second|secondary/.test(cat)
          ? 'voie_secondaire'
          : 'voie_tertiaire';
        const widthM = hierarchy === 'voie_principale' ? 14 : hierarchy === 'voie_secondaire' ? 10 : 7;
        const empriseM = hierarchy === 'voie_principale' ? 20 : hierarchy === 'voie_secondaire' ? 14 : 10;
        derived.push({
          id: `rd_${f.id || idx}`,
          name: f.name || `Axe ${idx + 1}`,
          hierarchy,
          lengthM: len,
          widthM,
          empriseM,
        });
      });
    });

    if (derived.length > 0) {
      defaultRoads = derived;
    }
  }

  const normParkLog = getNormValueById(mergedNorms, 'std_parking_logement').value;
  const normParkEq = getNormValueById(mergedNorms, 'std_parking_equipement').value;

  const defaultParking: ParkingActivityInput[] =
    existing.parkingActivities && existing.parkingActivities.length > 0
      ? existing.parkingActivities
      : [
          {
            id: 'pk_log',
            labelAr: 'المساكن المبرمجة',
            labelFr: 'Logements du programme',
            type: 'logement',
            quantityOrArea: study.totalDwellings || 0,
            unit: 'logements',
            ratioPlacesPerUnit: normParkLog,
            origin: normParkLog !== null ? 'valeur_utilisateur' : 'hypothese',
            sourceLabel:
              normParkLog !== null
                ? 'Référentiel utilisateur / PDAU'
                : 'Non défini dans les 3 documents CNERU/Msila',
            existingPlaces: 0,
          },
          {
            id: 'pk_eqp',
            labelAr: 'التجهيزات العمومية والمرافق',
            labelFr: 'Équipements publics & Services',
            type: 'equipement',
            quantityOrArea: study.zoning.publicFacilitiesM2 || 0,
            unit: 'm2',
            ratioPlacesPerUnit: normParkEq,
            origin: normParkEq !== null ? 'valeur_utilisateur' : 'hypothese',
            sourceLabel:
              normParkEq !== null
                ? 'Référentiel utilisateur / PDAU'
                : 'Non défini dans les 3 documents CNERU/Msila',
            existingPlaces: 0,
          },
          {
            id: 'pk_com',
            labelAr: 'الأنشطة التجارية والخدماتية',
            labelFr: 'Commerces & Activités',
            type: 'commerce',
            quantityOrArea: study.zoning.commercialActivitiesM2 || 0,
            unit: 'm2',
            ratioPlacesPerUnit: normParkEq,
            origin: normParkEq !== null ? 'valeur_utilisateur' : 'hypothese',
            sourceLabel:
              normParkEq !== null
                ? 'Référentiel utilisateur / PDAU'
                : 'Non défini dans les 3 documents CNERU/Msila',
            existingPlaces: 0,
          },
        ];

  const normCos = getNormValueById(mergedNorms, 'std_cos_reglementaire').value;
  const normCes = getNormValueById(mergedNorms, 'std_ces_reglementaire').value;

  const defaultSites: CandidateSite[] = existing.candidateSites || [];

  const baseYear = existing.anneeReference || new Date().getFullYear();

  return {
    demographyMethod: existing.demographyMethod || 'geometrique',
    anneeReference: baseYear,
    anneeCible: existing.anneeCible || baseYear + (study.programmingConfig?.horizonAnnees ?? 10),
    historicalData: existing.historicalData || [],
    surfaceBatieM2:
      existing.surfaceBatieM2 !== undefined
        ? existing.surfaceBatieM2
        : study.ratios?.ces
        ? Math.round(study.grossAreaHa * 10000 * study.ratios.ces)
        : 0,
    stationnementM2: existing.stationnementM2 || 0,
    cosReglementaire:
      existing.cosReglementaire !== undefined ? existing.cosReglementaire : normCos,
    cesReglementaire:
      existing.cesReglementaire !== undefined ? existing.cesReglementaire : normCes,
    nombreEtages: existing.nombreEtages !== undefined ? existing.nombreEtages : null,
    surfaceMoyenneLogementM2:
      existing.surfaceMoyenneLogementM2 !== undefined ? existing.surfaceMoyenneLogementM2 : null,
    logementsExistants: existing.logementsExistants ?? 0,
    roads: defaultRoads,
    parkingActivities: defaultParking,
    mcaCriteria:
      existing.mcaCriteria && existing.mcaCriteria.length > 0
        ? existing.mcaCriteria
        : DEFAULT_SITE_CRITERIA,
    candidateSites: defaultSites,
    scenarios: existing.scenarios || [],
    activeScenarioId: existing.activeScenarioId,
    customRegulatoryRules: existing.customRegulatoryRules || [],
    referentielVersion: existing.referentielVersion || 'v1.0-CNERU1995-Msila2020',
    epicConfig: existing.epicConfig || {
      sourceMode: 'study_layers',
      cellSize: study.grossAreaHa >= 250 ? 250 : 100,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
  };
}

function buildEmptyEpicAnalysisResult(
  config: EpicAnalysisConfig,
  aoiRing: [number, number][] | null
): EpicAnalysisResult {
  const summary = {} as EpicAnalysisResult['summary'];
  for (const ind of EPIC_INDICATORS) {
    summary[ind.key] = null;
  }
  const hasAoi = Boolean(aoiRing && aoiRing.length >= 4);
  const areaKm2 = hasAoi && aoiRing ? geodesicPolygonAreaM2(aoiRing) / 1e6 : 0;
  return {
    aoiGeoJson: {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: hasAoi && aoiRing ? [aoiRing] : [] },
    },
    areaKm2,
    cellSize: config.cellSize || 100,
    sourceMode: config.sourceMode,
    cells: [],
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    quality: {
      buildings: {
        input: {},
        dropped: {},
        repaired: 0,
        outsideAoi: 0,
        slivers: 0,
        oversized: 0,
        duplicates: 0,
        duplicatesBySource: {},
        kept: 0,
        withLevels: 0,
        bySource: {},
      },
      roads: { kept: 0, dropped: 0, namedShare: 0 },
    },
    summary,
    classShares: { Low: 0, Medium: 0, High: 0 },
    model: {
      keys: [],
      validation: null,
      importance: [],
      labelled: 0,
      manual: 0,
      labelCounts: {},
    },
    change: null,
    spectral: {
      mode: 'skipped',
      scenes: [],
      noteAr: 'لا توجد بيانات مكانية محمّلة لهذا المشروع.',
      noteFr: 'Aucune donnée spatiale chargée pour ce projet.',
    },
    insightsAr: [],
    insightsFr: [],
    warnings: [
      hasAoi
        ? 'Building layer not loaded.'
        : 'Draw or import a study area to start the analysis.',
    ],
    runAt: new Date().toISOString(),
  };
}

/**
 * Orchestrateur central du Projet Urbain Actif :
 * PROJECT -> DATA ENGINE -> EPIC ENGINE -> URBAN DIAGNOSIS -> URBAN PROGRAMMING ->
 * DEFICIT / SITE SELECTION / SCENARIOS -> DECISION SUPPORT -> TRACEABILITY & REPORT.
 */
export function computeUnifiedUrbanProjectSnapshot(params: {
  study: UrbanStudy;
  facilities: UrbanFacilityItem[];
  gisLayers: GisLayer[];
  parcels?: Parcel[];
  mergedNorms: StandardNormEntry[];
  settings: OfficeSettings;
  language: Language;
  coverageRadiusM?: number;
  savedEpicWorkspace?: SavedEpicWorkspace | null;
  epicGeoOverride?: {
    aoiRing: [number, number][];
    data: EpicGeoCollection;
    baselineData?: EpicGeoCollection | null;
    spectralStatus?: EpicSpectralStatus;
  };
}): UnifiedUrbanProjectSnapshot {
  const { study, facilities, gisLayers, mergedNorms, settings, language, savedEpicWorkspace } = params;

  // Strict Project & Study Isolation
  const studyFacilities = facilities.filter((f) => f.studyId === study.id);
  const studyLayers = gisLayers.filter((l) => l.studyId === study.id);
  const studyParcels = (params.parcels || []).filter(
    (p) => Boolean(study.projectId) && p.projectId === study.projectId
  );
  const dss = buildDefaultDssStateForStudy(study, studyLayers, mergedNorms);

  const tol = study.programmingConfig?.tol || study.householdSize || CNERU_DEFAULT_TOL;
  const demoCfg = study.programmingConfig || {
    ...DEFAULT_DEMOGRAPHIC_SCENARIO,
    populationActuelle: study.targetPopulation,
    tol,
  };
  const horizon = demoCfg.scenario === 'actuelle' ? 0 : demoCfg.horizonAnnees;
  const refYear = dss.anneeReference || new Date().getFullYear();

  // 1. Demography
  const demography = runDemographyEngine({
    populationActuelle: demoCfg.populationActuelle ?? study.targetPopulation,
    tauxAccroissementPct: demoCfg.tauxAccroissementPct,
    anneeReference: refYear,
    anneeCible: refYear + horizon,
    horizonAnnees: horizon,
    methode: dss.demographyMethod || 'geometrique',
    tailleMenage: study.householdSize || 5.0,
    historicalData: dss.historicalData || [],
  });

  // 2. EPIC Lab Spatial Analysis Engine (Pure project-scoped execution — NEVER uses demo fallback)
  const epicCfg: EpicAnalysisConfig = savedEpicWorkspace?.config ||
    dss.epicConfig || {
      sourceMode: 'study_layers',
      cellSize: study.grossAreaHa >= 250 ? 250 : 100,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    };

  let rawEpicData: EpicGeoCollection = {
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    rawCount: 0,
  };
  let epicAnalysis: EpicAnalysisResult;
  let urbanDiagnosis: UrbanDiagnosisSummary;

  if (params.epicGeoOverride) {
    rawEpicData = params.epicGeoOverride.data;
    epicAnalysis = runFullEpicPipeline({
      aoiRing: params.epicGeoOverride.aoiRing,
      data: rawEpicData,
      config: epicCfg,
      baselineData: params.epicGeoOverride.baselineData || null,
      spectralStatus: params.epicGeoOverride.spectralStatus,
    });
    urbanDiagnosis = deriveUrbanDiagnosisFromEpic(epicAnalysis);
  } else if (savedEpicWorkspace && savedEpicWorkspace.studyId === study.id && savedEpicWorkspace.epicResult) {
    rawEpicData = savedEpicWorkspace.rawCollection || {
      buildings: savedEpicWorkspace.epicResult.buildings,
      roads: savedEpicWorkspace.epicResult.roads,
      amenities: savedEpicWorkspace.epicResult.amenities,
      green: savedEpicWorkspace.epicResult.green,
      water: savedEpicWorkspace.epicResult.water,
      rawCount:
        savedEpicWorkspace.epicResult.buildings.length +
        savedEpicWorkspace.epicResult.roads.length +
        savedEpicWorkspace.epicResult.amenities.length,
    };
    epicAnalysis = savedEpicWorkspace.epicResult;
    urbanDiagnosis =
      savedEpicWorkspace.urbanDiagnosis || deriveUrbanDiagnosisFromEpic(epicAnalysis);
  } else {
    const extracted = extractExplicitLocalGisLayers(study, studyLayers);
    const effectiveAoi =
      savedEpicWorkspace?.aoiRing && savedEpicWorkspace.aoiRing.length >= 4
        ? savedEpicWorkspace.aoiRing
        : extracted.aoiRing;
    rawEpicData =
      savedEpicWorkspace?.rawCollection ||
      (epicCfg.sourceMode === 'uploaded_files' && savedEpicWorkspace?.uploadedCollection
        ? savedEpicWorkspace.uploadedCollection
        : extracted.data);

    const hasFeatures =
      rawEpicData.buildings.length > 0 ||
      rawEpicData.roads.length > 0 ||
      rawEpicData.amenities.length > 0 ||
      rawEpicData.green.length > 0 ||
      rawEpicData.water.length > 0;

    if (effectiveAoi && effectiveAoi.length >= 4 && hasFeatures) {
      epicAnalysis = runFullEpicPipeline({
        aoiRing: effectiveAoi,
        data: rawEpicData,
        config: epicCfg,
        baselineData: savedEpicWorkspace?.baselineCollection || null,
        spectralStatus: savedEpicWorkspace?.spectralStatus,
        acquisitionReport: savedEpicWorkspace?.acquisitionReport || undefined,
      });
      urbanDiagnosis = deriveUrbanDiagnosisFromEpic(epicAnalysis);
    } else {
      epicAnalysis = buildEmptyEpicAnalysisResult(epicCfg, effectiveAoi);
      urbanDiagnosis = deriveUrbanDiagnosisFromEpic(epicAnalysis);
    }
  }

  // 4. Equipment Programming (only injects spatial diagnosis if EPIC analysis actually ran cells)
  const programming = runUrbanProgramming(
    {
      ...demoCfg,
      populationActuelle: demoCfg.populationActuelle ?? study.targetPopulation,
    },
    studyFacilities,
    epicAnalysis.cells.length > 0 ? urbanDiagnosis : undefined
  );

  // Sync reference population used downstream
  const popRef = programming.populationReference || demography.populationProjetee || study.targetPopulation;
  const totalAreaM2 = Math.round((study.grossAreaHa || 0) * 10000);
  const habitatNetM2 =
    (study.zoning.residentialCollectiveM2 || 0) + (study.zoning.residentialIndividualM2 || 0);

  // 3. Detailed Land Balance
  const landBalance = computeDetailedLandBalance({
    superficieTotaleM2: totalAreaM2,
    logementsM2: habitatNetM2,
    voirieM2: study.zoning.roadsCirculationM2 || 0,
    equipementsM2: study.zoning.publicFacilitiesM2 || 0,
    espacesVertsM2: study.zoning.greenSpacesParksM2 || 0,
    stationnementM2: dss.stationnementM2 || 0,
    autresOccupationsM2:
      (study.zoning.commercialActivitiesM2 || 0) + (study.zoning.undevelopedReserveM2 || 0),
    surfaceBatieM2: dss.surfaceBatieM2 ?? 0,
  });

  // 4. Densities
  const dwellingsCount =
    study.totalDwellings > 0 ? study.totalDwellings : Math.round(popRef / (tol || CNERU_DEFAULT_TOL));
  const densities = computeAllDensities({
    population: popRef,
    superficieTotaleM2: totalAreaM2,
    surfaceNetteHabitatM2: habitatNetM2,
    logements: dwellingsCount,
    surfaceBatieM2: dss.surfaceBatieM2 ?? null,
  });

  // 5. Carrying Capacity (strictly uses user COS/CES or Non défini)
  const carryingCapacity = computeCarryingCapacity({
    superficieM2: totalAreaM2,
    surfaceConstructibleM2: habitatNetM2 > 0 ? habitatNetM2 : null,
    cos: dss.cosReglementaire ?? null,
    ces: dss.cesReglementaire ?? null,
    nombreEtages: dss.nombreEtages ?? null,
    surfaceMoyenneLogementM2: dss.surfaceMoyenneLogementM2 ?? null,
    tailleMenage: tol,
    normEquipmentM2PerHab: programming.appliedCityClass.equipmentM2PerHab ?? null,
  });

  // 6. Housing Needs
  const housing = computeHousingNeeds({
    population: popRef,
    tailleMoyenneMenage: study.householdSize || 5.0,
    tol,
    logementsExistants: dss.logementsExistants || 0,
    logementsProjetes: study.totalDwellings || dwellingsCount,
    surfaceConstructibleHabitatM2: habitatNetM2,
    surfaceMoyenneLogementM2: dss.surfaceMoyenneLogementM2 ?? null,
  });

  // 7. Roads Summary
  const roads = computeRoadNetworkSummary(dss.roads || [], totalAreaM2, dwellingsCount, popRef);

  // 8. Parking Demand (keeps Non défini when user ratio is null)
  const syncedParkingInputs: ParkingActivityInput[] = (dss.parkingActivities || []).map(
    (a: ParkingActivityInput) => {
      if (a.id === 'pk_log') return { ...a, quantityOrArea: dwellingsCount };
      if (a.id === 'pk_eqp') return { ...a, quantityOrArea: study.zoning.publicFacilitiesM2 || 0 };
      if (a.id === 'pk_com') return { ...a, quantityOrArea: study.zoning.commercialActivitiesM2 || 0 };
      return a;
    }
  );
  const parking = computeParkingDemand(syncedParkingInputs);

  // 9. Green Spaces
  const greenSpaces = computeGreenSpaceAnalysis({
    population: popRef,
    superficieTotaleM2: totalAreaM2,
    superficieVerteProjetM2: study.zoning.greenSpacesParksM2 || 0,
  });

  // 10. GIS Spatial Equipment Coverage
  const polyLayer = studyLayers.find((l) => l.visible && l.type === 'vector_polygon' && l.features.length > 0);
  const rawPolyCoords = polyLayer?.features[0]?.coordinates;
  const studyPolygon: [number, number][] | null = Array.isArray(rawPolyCoords)
    ? ((Array.isArray(rawPolyCoords[0]?.[0]) ? rawPolyCoords[0] : rawPolyCoords) as [number, number][])
    : null;

  const facilityPoints: Array<{ name: string; coords: [number, number] }> = [];
  studyLayers
    .filter((l) => l.visible && l.type === 'vector_point')
    .forEach((l) => {
      l.features.forEach((f) => {
        if (Array.isArray(f.coordinates) && typeof f.coordinates[0] === 'number') {
          facilityPoints.push({
            name: f.name,
            coords: [f.coordinates[0], f.coordinates[1]],
          });
        }
      });
    });

  const roadSegments: [number, number][][] = [];
  studyLayers
    .filter((l) => l.visible && l.type === 'vector_line')
    .forEach((l) => {
      l.features.forEach((f) => {
        if (Array.isArray(f.coordinates) && Array.isArray(f.coordinates[0])) {
          roadSegments.push(f.coordinates as [number, number][]);
        }
      });
    });

  const spatialCoverage = computeSpatialEquipmentCoverage({
    studyPolygon,
    facilityPoints,
    roadSegments,
    radiusM: params.coverageRadiusM || 400,
    totalPopulation: popRef,
  });

  // 11. Multi-Criteria Site Selection (strictly user-defined candidate sites)
  const siteSelection = runMultiCriteriaSiteSelection(
    dss.mcaCriteria || DEFAULT_SITE_CRITERIA,
    dss.candidateSites || []
  );

  // 12. Scenarios Comparison (empty when study has no configured population or area yet)
  const scenariosList: PlanningScenario[] =
    dss.scenarios && dss.scenarios.length > 0
      ? dss.scenarios
      : demography.populationActuelle > 0 || totalAreaM2 > 0
      ? [
          {
            id: 'sc_s1_actuel',
            studyId: study.id,
            nameAr: 'S1: الوضع الحالي (الأساس P0)',
            nameFr: 'S1: Situation actuelle (Base P0)',
            type: 'actuel',
            population: demography.populationActuelle,
            logements: dss.logementsExistants || 0,
            equipementsCount: programming.totals.existingUnits,
            equipementsSurfaceM2: Math.round((study.zoning.publicFacilitiesM2 || 0) * 0.45),
            voirieM2: Math.round((study.zoning.roadsCirculationM2 || 0) * 0.55),
            surfaceConsommeeM2: Math.round(landBalance.sommeAffectationsM2 * 0.55),
            superficieTotaleM2: totalAreaM2,
            espacesVertsM2: Math.round((study.zoning.greenSpacesParksM2 || 0) * 0.45),
            horizonAnnees: 0,
            notes: 'الوضعية الراهنة قبل التدخل العمراني.',
          },
          {
            id: 'sc_s2_tendanciel',
            studyId: study.id,
            nameAr: 'S2: السيناريو التوسعي / المقترح الموازن',
            nameFr: 'S2: Scénario Projet POS (Équilibre CNERU)',
            type: 'projet',
            population: popRef,
            logements: dwellingsCount,
            equipementsCount: programming.totals.existingUnits + programming.totals.deficitUnits,
            equipementsSurfaceM2: study.zoning.publicFacilitiesM2 || 0,
            voirieM2: study.zoning.roadsCirculationM2 || 0,
            surfaceConsommeeM2: landBalance.sommeAffectationsM2,
            superficieTotaleM2: totalAreaM2,
            espacesVertsM2: study.zoning.greenSpacesParksM2 || 0,
            horizonAnnees: horizon,
            notes: 'تلبية الاحتياجات الديموغرافية والتجهيزاتية ضمن حدود المحيط.',
          },
          {
            id: 'sc_s3_densifie',
            studyId: study.id,
            nameAr: 'S3: سيناريو التكثيف المرتفع (نمو قوي)',
            nameFr: 'S3: Scénario Densification Forte',
            type: 'croissance_forte',
            population: demography.scenariosComparatifs[2]?.populationProjetee || Math.round(popRef * 1.18),
            logements: Math.round((demography.scenariosComparatifs[2]?.populationProjetee || popRef * 1.18) / tol),
            equipementsCount: programming.totals.theoreticalUnits + 2,
            equipementsSurfaceM2: Math.round((study.zoning.publicFacilitiesM2 || 0) * 1.15),
            voirieM2: study.zoning.roadsCirculationM2 || 0,
            surfaceConsommeeM2: Math.round(totalAreaM2 * 0.96),
            superficieTotaleM2: totalAreaM2,
            espacesVertsM2: Math.round(greenSpaces.besoinCneruM2 * 1.05),
            horizonAnnees: horizon,
            notes: 'استيعاب نمو ديموغرافي مرتفع مع تعزيز المرافق والمساحات الخضراء.',
          },
        ]
      : [];

  const scenarios = comparePlanningScenarios(scenariosList, tol);

  // 13. Regulatory Balance
  const regulatory = buildProjectRegulatoryBalance({
    study,
    synthesis: programming,
    cosReglementaire: dss.cosReglementaire ?? null,
    cesReglementaire: dss.cesReglementaire ?? null,
    surfaceBatieM2: dss.surfaceBatieM2 ?? null,
    customRules: dss.customRegulatoryRules || [],
  });

  // 14. Data Quality Audit + Unified Data Layer (Raw -> Clean -> Validated)
  const baseDataQuality = runDataQualityCheck({
    study,
    facilities: studyFacilities,
    gisLayers: studyLayers,
    synthesis: programming,
  });

  const dataLayer = buildUnifiedDataLayer({
    study,
    populationRef: popRef,
    householdSize: tol,
    parcels: studyParcels,
    facilities: studyFacilities,
    gisLayers: studyLayers,
    rawEpicData,
    epicAnalysis,
    baseQualityIssues: baseDataQuality,
  });

  const dataQuality: DataQualityIssue[] = [
    ...dataLayer.validated.blockingIssues,
    ...dataLayer.validated.warnings,
    ...dataLayer.validated.suggestions,
  ];

  // 15. End-to-End Traceability Chain (INPUT -> FORMULA -> PARAMETERS -> RESULT -> SOURCE -> QUALITY)
  const traceability = buildDecisionTraceabilityChain({
    dataLayer,
    epicAnalysis,
    urbanDiagnosis,
    programming,
    siteSelection,
    scenarios,
  });

  // 16. 16-Section Automated Report
  const report = generateAutomated16SectionReport({
    study,
    settings,
    language,
    demography,
    programming,
    landBalance,
    densities,
    housing,
    roads,
    parking,
    greenSpaces,
    spatialCoverage,
    scenarios,
    regulatory,
    dataQuality,
    epicAnalysis,
    urbanDiagnosis,
    dataLayer,
    traceability,
  });

  return {
    study,
    resolvedDssState: { ...dss, epicConfig: epicCfg, scenarios: scenariosList },
    demography,
    programming,
    landBalance,
    densities,
    carryingCapacity,
    housing,
    roads,
    parking,
    greenSpaces,
    spatialCoverage,
    siteSelection,
    scenarios,
    regulatory,
    dataQuality,
    dataLayer,
    epicAnalysis,
    urbanDiagnosis,
    traceability,
    report,
  };
}
