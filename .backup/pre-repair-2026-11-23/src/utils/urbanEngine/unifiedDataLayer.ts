/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unified Data Layer (Raw -> Clean -> Validated) & Full Decision Traceability Builder:
 * guarantees Population, Buildings, Roads, Amenities, and Parcels are ingested once,
 * cleaned & deduplicated, audited BEFORE downstream engines consume them, and fully traceable.
 */

import {
  Parcel,
  DataQualityIssue,
  EpicAnalysisResult,
  EpicGeoCollection,
  GisLayer,
  MultiCriteriaResult,
  ProgrammingSynthesis,
  ScenarioComparatorResult,
  TraceabilityRecord,
  UnifiedDataLayerSnapshot,
  UrbanDiagnosisSummary,
  UrbanFacilityItem,
  UrbanStudy,
} from '../../types/index.ts';

export function buildUnifiedDataLayer(params: {
  study: UrbanStudy;
  populationRef: number;
  householdSize: number;
  parcels: Parcel[];
  facilities: UrbanFacilityItem[];
  gisLayers: GisLayer[];
  rawEpicData: EpicGeoCollection;
  epicAnalysis: EpicAnalysisResult;
  baseQualityIssues: DataQualityIssue[];
}): UnifiedDataLayerSnapshot {
  const {
    study,
    populationRef,
    householdSize,
    parcels,
    facilities,
    gisLayers,
    rawEpicData,
    epicAnalysis,
    baseQualityIssues,
  } = params;

  const qB = epicAnalysis.quality.buildings;
  const qR = epicAnalysis.quality.roads;

  const droppedCount = Object.values(qB.dropped).reduce((a, b) => a + b, 0);
  const parcelsAreaM2 = parcels.reduce((s, p) => s + (Number(p.areaM2) || 0), 0);
  const buildingsAreaM2 = epicAnalysis.buildings.reduce((s, b) => s + (b._m?.area || 0), 0);
  const roadsLengthM = Math.round(
    epicAnalysis.roads.reduce((s, r) => s + (r._m?.len || 0), 0)
  );
  const withLevelsPct = qB.kept > 0 ? Math.round((qB.withLevels / qB.kept) * 1000) / 10 : 0;

  // Augment quality audit with spatial EPIC completeness checks
  const spatialIssues: DataQualityIssue[] = [...baseQualityIssues];
  const missingCells = epicAnalysis.cells.filter((c) =>
    c.flags.includes('possible_missing_buildings')
  ).length;

  if (missingCells > 0) {
    spatialIssues.push({
      id: 'dq_epic_missing_buildings',
      severity: 'warning',
      module: 'EPIC Spatial Quality',
      messageAr: `اكتمال مكاني: ${missingCells} خلايا تتضمن شبكة طرقات (>400 م) دون بنايات مسجلة — يُحتمل نقص بصمات المباني.`,
      messageFr: `Complétude spatiale : ${missingCells} cellules ont de la voirie (>400 m) sans bâtiment — emprises potentiellement incomplètes.`,
      field: 'buildings',
    });
  }

  if (qB.duplicates > 0 || qB.repaired > 0) {
    spatialIssues.push({
      id: 'dq_epic_cleaned',
      severity: 'suggestion',
      module: 'EPIC Fusion & Deduplication',
      messageAr: `تم إصلاح ${qB.repaired} مضلعاً متقاطعاً ذاتياً وإزالة ${qB.duplicates} بصمة مكررة (IoU ≥ 0.5) و${qB.slivers} شظية <2 م².`,
      messageFr: `${qB.repaired} géométries réparées, ${qB.duplicates} doublons spatiaux supprimés (IoU ≥ 0.5) et ${qB.slivers} fragments <2 m².`,
      field: 'buildings',
    });
  }

  const blockingIssues = spatialIssues.filter((i) => i.severity === 'error');
  const warnings = spatialIssues.filter((i) => i.severity === 'warning');
  const suggestions = spatialIssues.filter((i) => i.severity === 'suggestion');

  // Completeness score calculation (0..100%) grounded strictly in verifiable signals
  let score = 100;
  if (study.targetPopulation <= 0) score -= 25;
  if (study.grossAreaHa <= 0) score -= 25;
  if (qB.kept === 0) score -= 20;
  if (qR.kept === 0) score -= 15;
  if (missingCells > Math.max(2, epicAnalysis.cells.length * 0.25)) score -= 15;
  if (blockingIssues.length > 0) score -= Math.min(30, blockingIssues.length * 15);
  score = Math.max(0, Math.min(100, Math.round(score)));

  const confidenceTier: 'haute' | 'moyenne' | 'faible' =
    blockingIssues.length > 0 || score < 60
      ? 'faible'
      : warnings.length > 2 || score < 82
      ? 'moyenne'
      : 'haute';

  return {
    raw: {
      studyId: study.id,
      population: study.targetPopulation,
      grossAreaHa: study.grossAreaHa,
      parcelsCount: parcels.length,
      facilitiesCount: facilities.length,
      gisLayersCount: gisLayers.length,
      rawBuildingsCount: rawEpicData.buildings.length,
      rawRoadsCount: rawEpicData.roads.length,
      rawAmenitiesCount: rawEpicData.amenities.length,
    },
    clean: {
      buildingsKept: qB.kept,
      buildingsRepaired: qB.repaired,
      buildingsDropped: droppedCount,
      buildingsSliversRemoved: qB.slivers,
      buildingsOutsideAoi: qB.outsideAoi,
      buildingsDuplicatesRemoved: qB.duplicates,
      roadsKept: qR.kept,
      roadsDropped: qR.dropped,
      roadsNamedSharePct: Math.round(qR.namedShare * 100),
      parcelsAreaM2: Math.round(parcelsAreaM2),
      withLevelsPct,
    },
    validated: {
      isReadyForDecision:
        blockingIssues.length === 0 &&
        epicAnalysis.cells.length > 0 &&
        qB.kept + qR.kept > 0,
      completenessScorePct: score,
      confidenceTier,
      blockingIssues,
      warnings,
      suggestions,
    },
    sharedEntities: {
      populationRef,
      householdSize,
      grossAreaM2: Math.round((study.grossAreaHa || 0) * 10000),
      buildingsAreaM2: Math.round(buildingsAreaM2),
      roadsLengthM,
      facilitiesCount: facilities.length,
      parcelsCount: parcels.length,
    },
    epicQuality: epicAnalysis.quality,
  };
}

export function buildDecisionTraceabilityChain(params: {
  dataLayer: UnifiedDataLayerSnapshot;
  epicAnalysis: EpicAnalysisResult;
  urbanDiagnosis: UrbanDiagnosisSummary;
  programming: ProgrammingSynthesis;
  siteSelection: MultiCriteriaResult;
  scenarios: ScenarioComparatorResult;
}): TraceabilityRecord[] {
  const { dataLayer, epicAnalysis, urbanDiagnosis, programming, siteSelection, scenarios } =
    params;

  const rfVal = epicAnalysis.model.validation;
  const bestSite = siteSelection.rankedSites[0];
  const bestScenario = scenarios.rows.find((r) => r.isRecommended);

  const records: TraceabilityRecord[] = [
    {
      id: 'tr_data_fusion',
      stage: 'DATA_ENGINE',
      labelAr: 'تنظيف ودمج البصمات والطرق (Quality Control)',
      labelFr: 'Nettoyage, fusion et déduplication spatiale',
      inputSummary: `${dataLayer.raw.rawBuildingsCount} bât. bruts, ${dataLayer.raw.rawRoadsCount} tronçons, ${dataLayer.raw.rawAmenitiesCount} services`,
      formulaOrAlgorithm:
        'Validation topologique + réparation auto-intersections + filtrage (<2 m², hors AOI) + déduplication IoU ≥ 0.5',
      parameters: `PointIndex(40m), IoU≥0.5, sliver<2m²`,
      resultValue: `${dataLayer.clean.buildingsKept} bât. conservés (${dataLayer.clean.buildingsDuplicatesRemoved} doublons retirés) | Complétude ${dataLayer.validated.completenessScorePct}%`,
      source: `EPIC Source (${epicAnalysis.sourceMode})`,
      qualityConfidence: `Confiance ${dataLayer.validated.confidenceTier} (${dataLayer.clean.withLevelsPct}% niveaux renseignés)`,
      status: dataLayer.validated.blockingIssues.length > 0 ? 'alerte' : 'calcule',
    },
    {
      id: 'tr_epic_rf',
      stage: 'EPIC_ANALYSIS',
      labelAr: 'تصنيف شدة التعمير بـ Random Forest (30 مؤشراً)',
      labelFr: 'Classification GeoAI de l’intensité bâtie (30 indicateurs)',
      inputSummary: `${epicAnalysis.cells.length} cellules (${epicAnalysis.cellSize}×${epicAnalysis.cellSize} m), ${epicAnalysis.model.keys.length} indicateurs actifs`,
      formulaOrAlgorithm:
        'Random Forest CART (100 arbres, profondeur max 12) sur graines stratifiées + labels manuels',
      parameters: `Split 70/30, ${epicAnalysis.model.labelled} cellules labellisées (${epicAnalysis.model.manual} manuelles)`,
      resultValue: `High ${Math.round(epicAnalysis.classShares.High * 100)}% / Med ${Math.round(epicAnalysis.classShares.Medium * 100)}% / Low ${Math.round(epicAnalysis.classShares.Low * 100)}%`,
      source: 'EPIC GeoAI Engine (features.js + model.js)',
      qualityConfidence: rfVal
        ? `Accuracy ${(rfVal.accuracy * 100).toFixed(1)}% · Kappa ${rfVal.kappa.toFixed(2)} · F1 ${rfVal.macroF1.toFixed(2)}`
        : 'Classification déterministe (<15 cellules labellisées)',
      status: rfVal || epicAnalysis.cells.length > 0 ? 'calcule' : 'alerte',
    },
    {
      id: 'tr_urban_diagnosis',
      stage: 'URBAN_DIAGNOSIS',
      labelAr: 'التشخيص الحضري والولوج المكاني للخدمات',
      labelFr: 'Diagnostic urbain & déficits d’accessibilité (>1 km)',
      inputSummary: `${urbanDiagnosis.buildingDensityPerKm2} bât/km², CES moy. ${urbanDiagnosis.meanCoverageRatioPct}%, voirie ${urbanDiagnosis.roadDensityKmKm2} km/km²`,
      formulaOrAlgorithm:
        'Agrégation spatiale multi-cellules : distance plus proche école/santé >1000 m, part espaces verts = 0%',
      parameters: `Seuil accès 1000 m, petit bâti <50 m² (<6 m NN)`,
      resultValue: `${urbanDiagnosis.denseFarSchoolCells} cell. école>1km · ${urbanDiagnosis.highIntensityFarHealthCells} cell. santé>1km · ${urbanDiagnosis.highIntensityNoGreenCells} sans vert`,
      source: 'EPIC Urban Diagnosis Bridge',
      qualityConfidence: `${urbanDiagnosis.missingBuildingsFlagCells} cell. à complétude incomplète`,
      status: urbanDiagnosis.urgentSectors.length > 0 ? 'alerte' : 'calcule',
    },
    {
      id: 'tr_programming',
      stage: 'URBAN_PROGRAMMING',
      labelAr: 'البرمجة العمرانية المرجعية (CNERU 1995 / Msila)',
      labelFr: 'Programmation des équipements publics (Grille CNERU 1995)',
      inputSummary: `Pop. réf. ${programming.populationReference.toLocaleString()} hab · Strate ${programming.appliedCityClass.labelFr} · TOL=${dataLayer.sharedEntities.householdSize}`,
      formulaOrAlgorithm:
        'P_ref = P0×(1+r)^t ; Besoins = P_ref × %tranche / Capacité ou P_ref / Seuil population + priorisation spatiale EPIC',
      parameters: `${programming.totals.existingFacilitiesRecordsCount} équipements saisis`,
      resultValue: `${programming.totals.theoreticalUnits} unités théoriques · ${programming.totals.deficitUnits} déficit (${programming.totals.totalSurfaceNeededHa} ha)`,
      source: `${programming.appliedCityClass.sourceCitation}`,
      qualityConfidence: 'Normes officielles CNERU 1995 / Msila 2020 (zéro ratio inventé)',
      status: 'calcule',
    },
    {
      id: 'tr_site_selection',
      stage: 'SITE_SELECTION',
      labelAr: 'اختيار المواقع متعددة المعايير (AMC)',
      labelFr: 'Sélection multicritère des sites (AMC)',
      inputSummary: `${siteSelection.rankedSites.length} sites candidats évalués sur ${siteSelection.totalWeightInput}% poids`,
      formulaOrAlgorithm:
        'Normalisation min-max [0–100] orientée + somme pondérée enrichie par accessibilité/voirie EPIC',
      parameters: `Poids normalisés = ${siteSelection.weightsNormalized ? 'Oui' : 'Non'}`,
      resultValue: bestSite
        ? `#1: ${bestSite.siteName} (${bestSite.totalScore}/100)`
        : 'Aucun site disponible',
      source: 'AMC Site Selection Engine + Indicateurs EPIC',
      qualityConfidence: bestSite ? 'Score explicable par critère' : 'À définir',
      status: bestSite ? 'calcule' : 'non_defini',
    },
    {
      id: 'tr_scenarios_decision',
      stage: 'DECISION_SUPPORT',
      labelAr: 'مقارنة السيناريوهات ودعم القرار النهائي',
      labelFr: 'Comparateur de scénarios & Synthèse décisionnelle',
      inputSummary: `${scenarios.rows.length} scénarios (Actuel, Projet POS, Densification)`,
      formulaOrAlgorithm:
        'Évaluation comparative : déficit logements, couverture foncière ≤100%, ratios CNERU espaces verts & équipements',
      parameters: `Recommandation multicritère`,
      resultValue: bestScenario
        ? `${bestScenario.nameFr} (${bestScenario.densiteBruteHabHa} hab/ha)`
        : 'Non défini',
      source: 'Scenario Engine + EPIC Lab DSS',
      qualityConfidence: `Prêt décision : ${dataLayer.validated.isReadyForDecision ? 'Oui' : 'Vérifier alertes'}`,
      status: bestScenario ? 'calcule' : 'alerte',
    },
  ];

  if (epicAnalysis.change) {
    records.splice(2, 0, {
      id: 'tr_epic_change',
      stage: 'EPIC_ANALYSIS',
      labelAr: `كشف التغير متعدد التواريخ (منذ ${epicAnalysis.change.baselineDate})`,
      labelFr: `Détection de changement (${epicAnalysis.change.baselineDate} → actuel)`,
      inputSummary: `${epicAnalysis.cells.length} cellules appariées par identifiant stable i_j`,
      formulaOrAlgorithm:
        'Matrice de transition 3×3 (Low/Medium/High) + deltas bld_count / builtup_area / road_length',
      parameters: `Normalisation source identique : ${epicAnalysis.change.sameSourceNormalized ? 'Oui' : 'Non'}`,
      resultValue: `+${epicAnalysis.change.tally.new_development} dév. nouveau · ${epicAnalysis.change.tally.intensified} intensifiées · Δ${Math.round(epicAnalysis.change.newBuildings)} bât.`,
      source: 'EPIC Change Detection Engine',
      qualityConfidence: 'Grille Mercator fixe sans biais de superposition',
      status: 'calcule',
    });
  }

  return records;
}
