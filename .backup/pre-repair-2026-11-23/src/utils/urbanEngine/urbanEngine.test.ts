/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  m2ToHa,
  haToM2,
  convertUnit,
  formatUrbanValue,
  buildOfficialStandardsCatalog,
  mergeReferentiel,
  runDemographyEngine,
  computeHistoricalGrowthRate,
  computeDetailedLandBalance,
  computeAllDensities,
  computeCarryingCapacity,
  computeHousingNeeds,
  computeRoadNetworkSummary,
  computeParkingDemand,
  computeGreenSpaceAnalysis,
  computeSpatialEquipmentCoverage,
  parseImportedGisFile,
  runMultiCriteriaSiteSelection,
  DEFAULT_SITE_CRITERIA,
  comparePlanningScenarios,
  buildProjectRegulatoryBalance,
  runDataQualityCheck,
  runUrbanProgramming,
  DEFAULT_DEMOGRAPHIC_SCENARIO,
  computeUnifiedUrbanProjectSnapshot,
  repairSelfIntersectingRing,
  fuseAndDeduplicateBuildings,
  generateSyntheticEpicCitySnapshot,
  runFullEpicPipeline,
  retrainEpicResult,
  computeThematicClassification,
  deriveUrbanDiagnosisFromEpic,
  buildEpicToProgrammingHandoff,
  EPIC_INDICATORS,
  localProjection,
} from './index.ts';
import { UrbanStudy, OfficeSettings, EpicBuildingFeature } from '../../types/index.ts';

test('Unit Conversion Engine converts ha/m²/km²/m/km accurately', () => {
  assert.equal(haToM2(45), 450000);
  assert.equal(m2ToHa(450000), 45);
  assert.equal(convertUnit(2.5, 'km²', 'ha'), 250);
  assert.equal(convertUnit(1500, 'm', 'km'), 1.5);
  assert.equal(formatUrbanValue(null, 'm²'), 'Non défini');
});

test('Reference Engine loads verified Algerian norms and marks unreferenced norms as Non défini', () => {
  const catalog = buildOfficialStandardsCatalog('cneru_1995');
  const tol = catalog.find((n) => n.id === 'std_tol_cneru');
  assert.ok(tol);
  assert.equal(tol.value, 7.35);
  assert.equal(tol.origin, 'norme_officielle');

  const cos = catalog.find((n) => n.id === 'std_cos_reglementaire');
  assert.ok(cos);
  assert.equal(cos.value, null); // Must NOT invent a default COS

  const merged = mergeReferentiel(catalog, [
    { ...cos, value: 1.5, origin: 'valeur_utilisateur', version: 'v2-POS-Alger' },
  ]);
  const updatedCos = merged.find((n) => n.id === 'std_cos_reglementaire');
  assert.equal(updatedCos?.value, 1.5);
  assert.equal(updatedCos?.origin, 'valeur_utilisateur');
});

test('Demography Engine handles Geometric, Linear, Historical trend, and edge cases (0 & negative)', () => {
  // Geometric
  const geo = runDemographyEngine({
    populationActuelle: 18500,
    anneeReference: 2026,
    anneeCible: 2036,
    horizonAnnees: 10,
    tauxAccroissementPct: 2.2,
    methode: 'geometrique',
    tailleMenage: 5,
    historicalData: [],
  });
  assert.equal(geo.populationProjetee, 22998);
  assert.equal(geo.scenariosComparatifs.length, 3);
  assert.ok(geo.scenariosComparatifs[2].populationProjetee > geo.scenariosComparatifs[0].populationProjetee);

  // Linear
  const lin = runDemographyEngine({
    populationActuelle: 10000,
    anneeReference: 2026,
    anneeCible: 2036,
    horizonAnnees: 10,
    tauxAccroissementPct: 2.0,
    methode: 'lineaire',
    tailleMenage: 5,
    historicalData: [],
  });
  assert.equal(lin.populationProjetee, 12000);

  // Historical
  const histRate = computeHistoricalGrowthRate([
    { year: 2008, population: 10000 },
    { year: 2018, population: 12190 },
  ]);
  assert.ok(histRate.cagrPct !== null && Math.abs(histRate.cagrPct - 2.0) < 0.05);

  // Edge cases: negative & 0 population
  const zeroCase = runDemographyEngine({
    populationActuelle: -500,
    anneeReference: 2026,
    anneeCible: 2036,
    horizonAnnees: 10,
    tauxAccroissementPct: 2,
    methode: 'geometrique',
    tailleMenage: 0,
    historicalData: [],
  });
  assert.equal(zeroCase.populationActuelle, 0);
  assert.equal(zeroCase.populationProjetee, 0);
  assert.ok(zeroCase.warnings.length >= 2);
});

test('Land Balance, Densities, and Carrying Capacity refuse to invent COS/CES', () => {
  const lb = computeDetailedLandBalance({
    superficieTotaleM2: 450000,
    surfaceBatieM2: 120000,
    logementsM2: 189000,
    voirieM2: 90000,
    equipementsM2: 67500,
    espacesVertsM2: 58500,
    stationnementM2: 15000,
    autresOccupationsM2: 45000, // Sum = 465000 > 450000
  });
  assert.equal(lb.isExceeded, true);
  assert.ok(lb.warnings.some((w) => w.includes('Dépassement')));

  const capMissing = computeCarryingCapacity({
    superficieM2: 450000,
    surfaceConstructibleM2: 200000,
    cos: null,
    ces: null,
    nombreEtages: null,
    surfaceMoyenneLogementM2: null,
    tailleMenage: 5,
    normEquipmentM2PerHab: 11.27,
  });
  assert.equal(capMissing.capacitePopulation, null);
  assert.ok(capMissing.missingRegulatoryParams.length >= 2);

  const capDefined = computeCarryingCapacity({
    superficieM2: 450000,
    surfaceConstructibleM2: 200000,
    cos: 1.5,
    ces: 0.35,
    nombreEtages: 5,
    surfaceMoyenneLogementM2: 100,
    tailleMenage: 5,
    normEquipmentM2PerHab: 11.27,
  });
  assert.equal(capDefined.shonConstructibleMaxM2, 300000);
  assert.equal(capDefined.capaciteLogements, 3000);
  assert.equal(capDefined.capacitePopulation, 15000);

  const densities = computeAllDensities({
    population: 0,
    superficieTotaleM2: 0,
    surfaceNetteHabitatM2: 0,
    logements: 0,
    surfaceBatieM2: null,
  });
  assert.equal(densities[0].status, 'non_defini');
  assert.equal(densities[0].value, null);
});

test('Housing, Roads, Parking, and Green Spaces engines enforce reference origin & edge safety', () => {
  const h = computeHousingNeeds({
    population: 14700,
    tailleMoyenneMenage: 5,
    tol: 7.35,
    logementsExistants: 1600,
    logementsProjetes: 2200,
    surfaceConstructibleHabitatM2: 180000,
    surfaceMoyenneLogementM2: 120,
  });
  assert.equal(h.besoinLogementsTol, 2000);
  assert.equal(h.deficitActuel, 400);
  assert.equal(h.capaciteFonciereLogements, 1500);

  const r = computeRoadNetworkSummary(
    [
      { id: 'r1', name: 'Axe 1', hierarchy: 'voie_principale', lengthM: 1000, widthM: 18, empriseM: 25 },
      { id: 'r2', name: 'Rue 2', hierarchy: 'voie_locale', lengthM: 500, widthM: 8, empriseM: 10 },
    ],
    450000,
    2500,
    12500
  );
  assert.equal(r.totalLengthM, 1500);
  assert.equal(r.totalSurfaceM2, 30000);

  const p = computeParkingDemand([
    {
      id: 'pk1',
      labelAr: 'سكن',
      labelFr: 'Logements',
      type: 'logement',
      quantityOrArea: 1000,
      unit: 'logements',
      ratioPlacesPerUnit: null, // Non défini!
      existingPlaces: 200,
      origin: 'hypothese',
      sourceLabel: 'Non défini',
    },
  ]);
  assert.equal(p.hasUndefinedRules, true);
  assert.equal(p.rows[0].placesNecessaires, null);

  const g = computeGreenSpaceAnalysis({
    population: 12500,
    superficieTotaleM2: 450000,
    superficieVerteProjetM2: 58500,
  });
  assert.equal(g.normeCneruM2ParHab, 30); // cat1 <25k
  assert.equal(g.besoinCneruM2, 375000);
});

test('Multi-Criteria Site Selection ranks sites transparently and explains why #1 wins', () => {
  const res = runMultiCriteriaSiteSelection(DEFAULT_SITE_CRITERIA, [
    {
      id: 'sA',
      name: 'Site A (Nord)',
      areaM2: 4500,
      available: true,
      values: {
        crit_access: 90,
        crit_surface: 4500,
        crit_pop: 8000,
        crit_voirie: 85,
        crit_nuisance: 400,
        crit_dispo: 100,
      },
    },
    {
      id: 'sB',
      name: 'Site B (Sud)',
      areaM2: 2800,
      available: true,
      values: {
        crit_access: 60,
        crit_surface: 2800,
        crit_pop: 4000,
        crit_voirie: 55,
        crit_nuisance: 200,
        crit_dispo: 50,
      },
    },
  ]);
  assert.equal(res.bestSiteId, 'sA');
  assert.equal(res.rankedSites[0].rank, 1);
  assert.equal(res.rankedSites[0].totalScore, 100);
  assert.ok(res.comparisonExplanationFr.includes('Site A'));
});

test('Spatial Coverage computes well/medium/under-served population inside GIS polygon', () => {
  const poly: [number, number][] = [
    [0, 0],
    [1000, 0],
    [1000, 1000],
    [0, 1000],
    [0, 0],
  ];
  const cov = computeSpatialEquipmentCoverage({
    studyPolygon: poly,
    facilityPoints: [{ name: 'École', coords: [500, 500] }],
    radiusM: 400,
    totalPopulation: 10000,
  });
  assert.ok(cov.coveragePct > 35 && cov.coveragePct < 70);
  assert.equal(
    cov.populationBienDesservie + cov.populationMoyennementDesservie + cov.populationSousDesservie,
    10000
  );
});

test('Scenario Comparator & Regulatory/Data Quality engines detect issues cleanly', () => {
  const comp = comparePlanningScenarios([
    {
      id: 'sc1',
      studyId: 'st1',
      nameAr: 'الحالي',
      nameFr: 'Actuel',
      type: 'actuel',
      population: 12000,
      logements: 1500,
      equipementsCount: 2,
      equipementsSurfaceM2: 10000,
      voirieM2: 50000,
      espacesVertsM2: 20000,
      surfaceConsommeeM2: 200000,
      superficieTotaleM2: 450000,
      horizonAnnees: 0,
    },
    {
      id: 'sc2',
      studyId: 'st1',
      nameAr: 'المقترح',
      nameFr: 'Projet POS',
      type: 'projet',
      population: 12000,
      logements: 2200,
      equipementsCount: 18,
      equipementsSurfaceM2: 80000,
      voirieM2: 90000,
      espacesVertsM2: 120000,
      surfaceConsommeeM2: 440000,
      superficieTotaleM2: 450000,
      horizonAnnees: 10,
    },
  ]);
  assert.equal(comp.recommendedScenarioId, 'sc2');

  const dummyStudy: UrbanStudy = {
    id: 'st1',
    reference: 'POS-TEST',
    title: 'Test',
    studyAreaName: 'Zone',
    commune: 'Alger',
    wilaya: 'Alger',
    planningStage: 'pos_pau',
    grossAreaHa: 10, // 100,000 m²
    targetPopulation: 5000,
    householdSize: 5,
    totalDwellings: 1000,
    zoning: {
      residentialCollectiveM2: 40000,
      residentialIndividualM2: 20000,
      publicFacilitiesM2: 120000, // > 100,000 m² total!!
      roadsCirculationM2: 10000,
      greenSpacesParksM2: 10000,
      commercialActivitiesM2: 5000,
      undevelopedReserveM2: 5000,
    },
    ratios: { cos: 1, ces: 0.3, grossDensityHabHa: 500, netDensityHabHa: 800, dwellingsPerHa: 100, greenSpacePerCapitaM2: 2 },
    crs: 'EPSG:3055',
    updatedAt: '2026-02-01',
  };
  const synth = runUrbanProgramming(DEFAULT_DEMOGRAPHIC_SCENARIO, []);
  const dq = runDataQualityCheck({ study: dummyStudy, facilities: [], gisLayers: [], synthesis: synth });
  assert.ok(dq.some((i) => i.id === 'dq_eq_exceeds_total' && i.severity === 'error'));

  const reg = buildProjectRegulatoryBalance({
    study: dummyStudy,
    synthesis: synth,
    cosReglementaire: null,
    cesReglementaire: null,
    surfaceBatieM2: 30000,
  });
  assert.ok(reg.some((r) => r.id === 'reg_cos_pos' && r.status === 'a_verifier'));
});

test('parseImportedGisFile parses GeoJSON and CSV coordinates cleanly', () => {
  const geo = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Lot 1' },
        geometry: {
          type: 'Polygon',
          coordinates: [[[504100, 364600], [504300, 364600], [504300, 364800], [504100, 364800], [504100, 364600]]],
        },
      },
    ],
  });
  const layerGeo = parseImportedGisFile('zone_test.geojson', geo, 'st1');
  assert.equal(layerGeo.type, 'vector_polygon');
  assert.equal(layerGeo.featuresCount, 1);
  assert.equal(layerGeo.features[0].areaM2, 40000);

  const csv = 'name,x,y,category\nEcole A,504200,364700,education\nMosquee,504400,364800,culte';
  const layerCsv = parseImportedGisFile('equipements.csv', csv, 'st1');
  assert.equal(layerCsv.type, 'vector_point');
  assert.equal(layerCsv.featuresCount, 2);
  assert.deepEqual(layerCsv.features[0].coordinates, [504200, 364700]);
});

test('computeUnifiedUrbanProjectSnapshot propagates population updates across all modules without inventing COS/CES', () => {
  const baseStudy: UrbanStudy = {
    id: 'st_sync',
    reference: 'POS-SYNC-01',
    title: 'Étude Sync',
    studyAreaName: 'Zone Test',
    commune: 'Chéraga',
    wilaya: 'Alger',
    planningStage: 'pos_pau',
    grossAreaHa: 45,
    targetPopulation: 2820,
    householdSize: 7.35,
    totalDwellings: 384,
    zoning: {
      residentialCollectiveM2: 180000,
      residentialIndividualM2: 65000,
      publicFacilitiesM2: 62000,
      roadsCirculationM2: 68000,
      greenSpacesParksM2: 45000,
      commercialActivitiesM2: 18000,
      undevelopedReserveM2: 12000,
    },
    ratios: { cos: 0.85, ces: 0.3, grossDensityHabHa: 62, netDensityHabHa: 115, dwellingsPerHa: 8.5, greenSpacePerCapitaM2: 15.9 },
    crs: 'EPSG:3055',
    updatedAt: '2026-02-01',
  };
  const settings: OfficeSettings = {
    officeName: 'EPIC Lab',
    subTitle: 'Bureau Etudes',
    cabinetLeader: 'Ing. Test',
    orderNumber: '123',
    address: 'Alger',
    phone: '0550000000',
    email: 'test@epiclab.dz',
    website: 'https://epiclab.dz',
    taxId: '001234567890123',
    currency: 'DZD',
    defaultTaxRate: 19,
    defaultCRS: 'EPSG:3055',
  };
  const norms = buildOfficialStandardsCatalog('cneru_1995');

  const snapLow = computeUnifiedUrbanProjectSnapshot({
    study: baseStudy,
    facilities: [],
    gisLayers: [],
    mergedNorms: norms,
    settings,
    language: 'fr',
  });
  const snapHigh = computeUnifiedUrbanProjectSnapshot({
    study: { ...baseStudy, targetPopulation: 18500, totalDwellings: 2517 },
    facilities: [],
    gisLayers: [],
    mergedNorms: norms,
    settings,
    language: 'fr',
  });

  // Cross-module propagation checks
  assert.ok(snapHigh.programming.totals.theoreticalUnits > snapLow.programming.totals.theoreticalUnits);
  assert.ok(snapHigh.housing.besoinLogementsTol > snapLow.housing.besoinLogementsTol);
  assert.ok((snapHigh.densities[0].value ?? 0) > (snapLow.densities[0].value ?? 0));
  assert.ok(snapHigh.greenSpaces.besoinCneruM2 > snapLow.greenSpaces.besoinCneruM2);
  assert.equal(snapHigh.report.sections.length, 16);
  // Carrying capacity must keep COS/CES strictly Non défini when not user-supplied
  assert.equal(snapHigh.carryingCapacity.empriseSolMaxM2, null);
  assert.equal(snapHigh.carryingCapacity.shonConstructibleMaxM2, null);
  assert.equal(snapHigh.parking.totalPlacesNecessaires, null);
});

test('EPIC Geometry Repair, Sliver Filter, and Priority Spatial Deduplication (IoU >= 0.5)', () => {
  // Self-intersecting bowtie ring in lon/lat around Chéraga
  const bowtie: [number, number][] = [
    [2.950, 36.756],
    [2.951, 36.757],
    [2.950, 36.757],
    [2.951, 36.756],
    [2.950, 36.756],
  ];
  const repaired = repairSelfIntersectingRing(bowtie);
  assert.ok(repaired && repaired.length >= 4);

  const aoiRing: [number, number][] = [
    [2.948, 36.754],
    [2.956, 36.754],
    [2.956, 36.762],
    [2.948, 36.762],
    [2.948, 36.754],
  ];

  // Same footprint from two sources + a 0.5m² sliver + an outside-AOI building
  const makeRect = (lon: number, lat: number, dl: number, src: string, levels: number | null): EpicBuildingFeature => ({
    type: 'Feature',
    properties: { source: src, levels, kind: 'yes' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[lon, lat], [lon + dl, lat], [lon + dl, lat + dl], [lon, lat + dl], [lon, lat]]],
    },
  });

  const fused = fuseAndDeduplicateBuildings(
    [
      { name: 'OSM', features: [makeRect(2.951, 36.757, 0.0002, 'OSM', 3), makeRect(2.953, 36.757, 0.000005, 'OSM', null)] },
      { name: 'Overture', features: [makeRect(2.95102, 36.75702, 0.0002, 'Overture', 4), makeRect(3.100, 36.900, 0.0002, 'Overture', null)] },
    ],
    aoiRing,
    localProjection(2.952, 36.758)
  );

  assert.equal(fused.report.duplicates, 1);
  assert.ok(fused.report.slivers >= 1);
  assert.equal(fused.report.outsideAoi, 1);
  assert.equal(fused.report.kept, 1);
  // OSM has priority 10 vs Overture priority 8
  assert.equal(fused.buildings[0].properties.source, 'OSM');
});

test('EPIC GeoAI 30 Indicators, Random Forest Validation, Retrain, Change Detection & No Fake NDVI/NDBI', () => {
  const snap2026 = generateSyntheticEpicCitySnapshot(2026);
  const snap2018 = generateSyntheticEpicCitySnapshot(2018);

  assert.equal(EPIC_INDICATORS.length, 30);

  const res = runFullEpicPipeline({
    aoiRing: snap2026.aoiRing,
    data: snap2026.data,
    baselineData: snap2018.data,
    config: {
      sourceMode: 'sample_city',
      cellSize: 250,
      enableChangeDetection: true,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
  });

  // Verify grid, quality deduplication, RF validation metrics & non-invented spectral values
  assert.ok(res.cells.length >= 60);
  assert.ok(res.quality.buildings.kept > 100);
  assert.ok(res.quality.buildings.duplicates >= 1);
  assert.ok(res.model.validation !== null);
  assert.ok((res.model.validation?.accuracy ?? 0) > 0.65);
  assert.equal(res.model.validation?.confusion.length, 3);
  assert.equal(res.summary.ndvi_mean, null); // Strictly never invented without raster
  assert.equal(res.summary.ndbi_mean, null);
  assert.ok(res.summary.bld_density !== null && res.summary.bld_density.max > 0);
  assert.ok(res.summary.dist_school !== null && res.summary.dist_health !== null);

  // Verify Multi-epoch Change Detection
  assert.ok(res.change !== null);
  assert.ok((res.change?.newBuildings ?? 0) > 0);
  assert.ok((res.change?.tally.new_development ?? 0) > 0);

  // Verify Manual Cell Relabeling & RF Retrain
  const firstCell = res.cells[0];
  const newLabel = firstCell.pred === 'High' ? 'Low' : 'High';
  const retrained = retrainEpicResult(res, { [firstCell.id]: newLabel });
  assert.equal(retrained.model.manual, 1);
  assert.equal(retrained.cells[0].manualLabel, newLabel);
});

test('Unified Snapshot bridges Raw->Clean->Validated Data Layer, EPIC UrbanDiagnosis, Programming Priority & Traceability', () => {
  const study: UrbanStudy = {
    id: 'st_epic_e2e',
    reference: 'POS-EPIC-2026',
    title: 'POS Chéraga Intégré',
    studyAreaName: 'Chéraga Ouest',
    commune: 'Chéraga',
    wilaya: 'Alger',
    planningStage: 'pos_pau',
    grossAreaHa: 120,
    targetPopulation: 16500,
    householdSize: 7.35,
    totalDwellings: 2245,
    zoning: {
      residentialCollectiveM2: 450000,
      residentialIndividualM2: 180000,
      publicFacilitiesM2: 180000,
      roadsCirculationM2: 200000,
      greenSpacesParksM2: 110000,
      commercialActivitiesM2: 50000,
      undevelopedReserveM2: 30000,
    },
    ratios: { cos: 1.1, ces: 0.35, grossDensityHabHa: 137.5, netDensityHabHa: 262, dwellingsPerHa: 18.7, greenSpacePerCapitaM2: 6.7 },
    crs: 'EPSG:3055',
    dssState: {
      epicConfig: {
        sourceMode: 'sample_city',
        cellSize: 250,
        enableChangeDetection: true,
        baselineDate: '2018-01-01',
        enableSpectralQuery: false,
        manualLabels: {},
      },
    },
    updatedAt: '2026-03-01',
  };
  const settings: OfficeSettings = {
    officeName: 'EPIC Lab',
    subTitle: 'Bureau d’études',
    cabinetLeader: 'Ing.',
    orderNumber: '001',
    address: 'Alger',
    phone: '0550',
    email: 'a@b.dz',
    website: '',
    taxId: '001',
    currency: 'DZD',
    defaultTaxRate: 19,
    defaultCRS: 'EPSG:3055',
  };

  const snapshot = computeUnifiedUrbanProjectSnapshot({
    study,
    facilities: [],
    gisLayers: [],
    mergedNorms: buildOfficialStandardsCatalog('cneru_1995'),
    settings,
    language: 'fr',
  });

  // 1. Unified Data Layer checks
  assert.ok(snapshot.dataLayer.raw.rawBuildingsCount > 100);
  assert.ok(snapshot.dataLayer.clean.buildingsKept > 100);
  assert.ok(snapshot.dataLayer.validated.completenessScorePct > 50);

  // 2. EPIC + Urban Diagnosis + Programmation Urbaine link
  assert.ok(snapshot.epicAnalysis.cells.length > 0);
  assert.ok(snapshot.urbanDiagnosis.buildingDensityPerKm2 > 0);
  assert.ok(snapshot.programming.rows.some((r) => r.spatialPriority !== undefined));

  // 3. Full Traceability & Automated Report checks
  assert.ok(snapshot.traceability.length >= 6);
  assert.ok(snapshot.traceability.some((t) => t.stage === 'DATA_ENGINE'));
  assert.ok(snapshot.traceability.some((t) => t.stage === 'EPIC_ANALYSIS'));
  assert.ok(snapshot.traceability.some((t) => t.stage === 'URBAN_PROGRAMMING'));
  assert.equal(snapshot.report.sections.length, 16);
});

test('EPIC Urban Analysis respects 50m/custom cell sizes, computes quantile thematic legend & builds explicit programming handoff', () => {
  const snap = generateSyntheticEpicCitySnapshot(2026);
  const customRes = runFullEpicPipeline({
    aoiRing: snap.aoiRing,
    data: snap.data,
    config: {
      sourceMode: 'sample_city',
      cellSize: 150,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
  });
  assert.equal(customRes.cellSize, 150);
  assert.ok(customRes.cells.length > 120);

  const thematic = computeThematicClassification(customRes.cells, 'indicator', 'bld_density');
  assert.equal(thematic.mode, 'indicator');
  assert.ok(thematic.legend.length >= 2);

  const thematicSpectral = computeThematicClassification(customRes.cells, 'indicator', 'ndvi_mean');
  assert.ok(thematicSpectral.legend.some((l) => l.color === '#cbd5e1'));

  const diagnosis = deriveUrbanDiagnosisFromEpic(customRes);
  assert.ok((diagnosis.highIntensityCells ?? 0) + (diagnosis.mediumIntensityCells ?? 0) + (diagnosis.lowIntensityCells ?? 0) === customRes.cells.length);
  assert.ok(Array.isArray(diagnosis.spatialImbalanceNotesFr));

  const dummyStudy: UrbanStudy = {
    id: 'st_handoff_test',
    reference: 'POS-HANDOFF-01',
    title: 'Chéraga Test',
    studyAreaName: 'Chéraga',
    commune: 'Chéraga',
    wilaya: 'Alger',
    planningStage: 'pos_pau',
    grossAreaHa: 120,
    targetPopulation: 18000,
    householdSize: 7.35,
    totalDwellings: 2449,
    zoning: {
      residentialCollectiveM2: 400000,
      residentialIndividualM2: 150000,
      publicFacilitiesM2: 180000,
      roadsCirculationM2: 180000,
      greenSpacesParksM2: 100000,
      commercialActivitiesM2: 40000,
      undevelopedReserveM2: 50000,
    },
    ratios: { cos: 1, ces: 0.3, grossDensityHabHa: 150, netDensityHabHa: 250, dwellingsPerHa: 20, greenSpacePerCapitaM2: 5.5 },
    crs: 'EPSG:3055',
    updatedAt: '2026-04-10',
  };

  const handoff = buildEpicToProgrammingHandoff({
    study: dummyStudy,
    epic: customRes,
    diagnosis,
    completenessScorePct: 92,
    rawDataCount: snap.data.rawCount,
  });
  assert.equal(handoff.studyId, 'st_handoff_test');
  assert.equal(handoff.cellSizeM, 150);
  assert.ok(handoff.cellsCount === customRes.cells.length);
});

