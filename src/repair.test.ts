/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tests for the 2026-11 platform repair (pure logic, no IndexedDB required).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import proj4 from 'proj4';

import { getStudyType, resolveEnabledModules, studyRequiresInput, inferStudyTypeFromLegacy } from './domain/studyTypes.ts';
import { createEmptyProjectWorkspace, buildExampleProjectBundle } from './data/exampleProjectData.ts';
import { validateBackupPayload, isExampleRecordId } from './db/database.ts';
import { parseDxf } from './utils/urbanEngine/dxfParser.ts';
import { normalizeGeoJsonCrsToWgs84, CrsConfirmationRequiredError, reprojectPointToWgs84 } from './utils/urbanEngine/crsEngine.ts';
import { parseUserGeoData } from './utils/urbanEngine/epicSourcesEngine.ts';
import { classifyLayerName } from './utils/urbanEngine/layerSemantics.ts';
import { parseKmlToGeoJson, parseXyzToGeoJson } from './utils/urbanEngine/gisFileParser.ts';
import { buildStudyLayersFromImport } from './utils/urbanEngine/layerImport.ts';
import { computeBreaks, naturalBreaks } from './utils/urbanEngine/classification.ts';
import { runFullEpicPipeline } from './utils/urbanEngine/epicAnalysisEngine.ts';
import { runSpatialDiagnosis } from './utils/urbanEngine/diagnosisEngine.ts';
import { runMultiHorizonProgramming } from './utils/urbanEngine/horizonProgramming.ts';
import { evaluateSiteSuitability } from './utils/urbanEngine/siteSuitability.ts';
import { generateLayout, DESIGN_PRESETS, validateBrief } from './utils/urbanEngine/designEngine.ts';
import { DEFAULT_DEMOGRAPHIC_SCENARIO } from './utils/urbanProgrammingEngine.ts';
import { parseSurveyPointsFile, aggregateGnssOccupations, computeCrossSections, crossSectionVolumes } from './core/topography/terrain/surveyImport.ts';
import { computeTraverse, computePolarPoint, parseCoordinateCSV } from './utils/topoMath.ts';
import { computeVrdNetwork, vrdNetworkToBoqItems, manningFullFlow } from './utils/vrdEngine.ts';
import { computeBoqTotals, lineTotal, parseBoqCsv, boqToCsv } from './utils/boqEngine.ts';
import { computeSchedule, computeTaskProgress, executedQuantitiesFromReports } from './utils/constructionEngine.ts';
import { filterOverpassMirrors, OVERPASS_ALLOWED_MIRRORS } from '../server/engines.ts';
import { buildNotifications } from './services/notifications.ts';
import { inspectJpegHeader } from './utils/droneImageQc.ts';
import type { ConstructionTask, DemRaster, EpicGeoCollection, QuantityTakeoffItem, TerrainSurveyPoint, VrdNetwork } from './types/index.ts';

// ---------------- Project / study ----------------
test('Project creation: public park does not request population nor enable programming', () => {
  const { project, study, epicWorkspace } = createEmptyProjectWorkspace({ title: 'Parc', commune: 'X', wilaya: 'Y', studyType: 'public_park', targetPopulation: 5000 });
  assert.ok(project);
  assert.equal(study.projectId, project!.id);
  assert.equal(study.studyType, 'public_park');
  assert.equal(study.targetPopulation, 0, 'population is ignored for a park');
  assert.equal(study.programmingConfig, undefined);
  assert.ok(!resolveEnabledModules(study).includes('programming'));
  assert.ok(resolveEnabledModules(study).includes('vrd'));
  assert.equal(epicWorkspace.aoiRing, null);
});

test('Project creation: residential study keeps population but never invents a growth rate', () => {
  const { study } = createEmptyProjectWorkspace({ title: 'Quartier', commune: '', wilaya: '', studyType: 'residential_neighborhood', targetPopulation: 12000, householdSize: 5 });
  assert.equal(study.targetPopulation, 12000);
  assert.equal(study.programmingConfig?.tauxAccroissementPct, 0);
  assert.ok(studyRequiresInput(study, 'urban_programming'));
});

test('Study added to an existing project does not create a new project', () => {
  const r = createEmptyProjectWorkspace({ title: 'VRD', commune: '', wilaya: '', studyType: 'vrd_project', existingProjectId: 'proj_A' });
  assert.equal(r.project, null);
  assert.equal(r.study.projectId, 'proj_A');
});

test('Custom study enabling programming requires programming inputs; legacy mapping', () => {
  assert.ok(studyRequiresInput({ studyType: 'custom', enabledModules: ['programming'] }, 'urban_programming'));
  assert.ok(!studyRequiresInput({ studyType: 'custom', enabledModules: ['documents'] }, 'urban_programming'));
  assert.equal(inferStudyTypeFromLegacy('pos_pau'), 'urban_master_plan');
  assert.equal(getStudyType(undefined).id, 'custom');
});

test('Default demographic scenario contains no invented population or growth rate', () => {
  assert.equal(DEFAULT_DEMOGRAPHIC_SCENARIO.populationActuelle, 0);
  assert.equal(DEFAULT_DEMOGRAPHIC_SCENARIO.tauxAccroissementPct, 0);
});

// ---------------- Demo / backup safety ----------------
test('Example project lives in its own id namespace; BOQ owned by project + study; no fake drone volumes', () => {
  const b = buildExampleProjectBundle();
  const ids = [...b.clients, ...b.projects, ...b.urbanStudies, ...b.gisLayers, ...b.facilities, ...b.quantityItems, ...b.parcels].map((x) => x.id);
  assert.ok(ids.every(isExampleRecordId));
  assert.ok(!isExampleRecordId('proj_123_ABCD'));
  for (const q of b.quantityItems) {
    assert.equal(q.projectId, b.projects[0].id);
    assert.equal(q.studyId, b.urbanStudies[0].id);
  }
  assert.equal(b.terrainModels.length, 0);
});

test('Backup validation rejects malformed payloads before any write', () => {
  assert.equal(validateBackupPayload(null).ok, false);
  assert.equal(validateBackupPayload({ appName: 'Other', settings: [{ id: 'default' }] }).ok, false);
  assert.equal(validateBackupPayload({ appName: 'EPIC Lab', settings: [{ id: 'default' }], projects: [{ title: 'no id' }] }).ok, false);
  const ok = validateBackupPayload({ appName: 'EPIC Lab', settings: [{ id: 'default' }], projects: [{ id: 'p1' }], epicWorkspaces: [{ studyId: 's1' }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.tables.projects, 1);
});

// ---------------- CRS / GIS / CAD ----------------
test('Projected coordinates without CRS metadata are never silently placed', () => {
  const p3055 = proj4('EPSG:4326', 'EPSG:3055', [3.045, 36.755]) as [number, number];
  const fc = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p3055 } }] };
  assert.throws(() => normalizeGeoJsonCrsToWgs84(fc), (e: any) => e instanceof CrsConfirmationRequiredError && e.candidate === 'EPSG:3055');
  const ok = normalizeGeoJsonCrsToWgs84(fc, null, { userCrs: 'EPSG:3055' });
  const c = ok.featureCollection.features[0].geometry.coordinates;
  assert.ok(Math.abs(c[0] - 3.045) < 1e-4 && Math.abs(c[1] - 36.755) < 1e-4);
  assert.equal(reprojectPointToWgs84([504000, 365000], 'EPSG:4326'), null, 'metric values labelled 4326 are rejected');
  assert.equal(reprojectPointToWgs84([504000, 365000], 'UNKNOWN'), null);
});

test('parseUserGeoData rejects non-geographic coordinates instead of inventing an origin', () => {
  const col = parseUserGeoData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { building: 'yes' }, geometry: { type: 'Polygon', coordinates: [[[504000, 365000], [504010, 365000], [504010, 365010], [504000, 365000]]] } }] });
  assert.equal(col.buildings.length, 0);
  assert.equal(col.rejectedCount, 1);
});

const DXF = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '5', 'A1', '8', 'BATIMENTS', '90', '4', '70', '1', '10', '0', '20', '0', '10', '10', '20', '0', '10', '10', '20', '10', '10', '0', '20', '10',
  '0', 'LINE', '8', 'VOIRIE', '10', '0', '20', '-5', '30', '100.5', '11', '50', '21', '-5', '31', '101.0',
  '0', 'POINT', '8', 'POINTS_TOPO', '10', '5', '20', '5', '30', '99.2',
  '0', 'TEXT', '8', 'TEXTE', '10', '1', '20', '1', '1', 'Lot 12',
  '0', 'HATCH', '8', 'HACH',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

test('DXF parser keeps layer, entity type, Z, text and reports unsupported entities', () => {
  const r = parseDxf(DXF);
  assert.equal(r.units, 'm');
  assert.equal(r.features.length, 4);
  const poly = r.features.find((f) => f.properties.entity_type === 'LWPOLYLINE')!;
  assert.equal(poly.properties.cad_layer, 'BATIMENTS');
  assert.equal(poly.geometry.type, 'Polygon');
  const line = r.features.find((f) => f.properties.entity_type === 'LINE')!;
  assert.equal((line.geometry.coordinates as number[][])[0][2], 100.5);
  assert.equal(r.features.find((f) => f.properties.entity_type === 'TEXT')!.properties.text, 'Lot 12');
  assert.equal(r.unsupported.HATCH, 1);
  assert.throws(() => parseDxf('AC1032 binary dwg'), /DWG/);
});

test('Layer semantics: CAD layer names map to classes; unknown polygons are not buildings', () => {
  assert.equal(classifyLayerName('BATIMENTS'), 'building');
  assert.equal(classifyLayerName('VOIRIE_PRINCIPALE'), 'road');
  assert.equal(classifyLayerName('PARCELLES'), 'parcel');
  assert.equal(classifyLayerName('LAYER_42'), 'other');
});

test('KML, XYZ parsers and study layer builder preserve attributes and geometry', () => {
  const kml = parseKmlToGeoJson('<kml><Placemark><name>A</name><Point><coordinates>3.04,36.75,0</coordinates></Point></Placemark></kml>');
  assert.equal(kml.featureCollection.features.length, 1);
  const xyz = parseXyzToGeoJson('P1 504000.1 365000.2 120.3 BORNE\nP2 504010 365000 121');
  assert.equal(xyz.featureCollection.features.length, 2);
  assert.equal(xyz.featureCollection.features[0].properties.z, 120.3);
  const { layers } = buildStudyLayersFromImport({
    featureCollection: { features: [{ type: 'Feature', properties: { cad_layer: 'BATIMENTS' }, geometry: { type: 'Polygon', coordinates: [[[3, 36], [3.001, 36], [3.001, 36.001], [3, 36]]] } }] },
    studyId: 's1',
    fileName: 'plan.dxf',
    sourceCrs: 'EPSG:3055',
  });
  assert.equal(layers.length, 1);
  assert.equal(layers[0].cadLayerName, 'BATIMENTS');
  assert.equal(layers[0].crs, 'EPSG:4326');
  assert.ok((layers[0].features[0].areaM2 || 0) > 0);
});

test('Overpass proxy only contacts whitelisted mirrors (SSRF)', () => {
  assert.deepEqual(filterOverpassMirrors(['http://169.254.169.254/latest']), OVERPASS_ALLOWED_MIRRORS);
  assert.deepEqual(filterOverpassMirrors([OVERPASS_ALLOWED_MIRRORS[1]]), [OVERPASS_ALLOWED_MIRRORS[1]]);
});

test('Classification methods', () => {
  const v = [1, 1, 2, 2, 3, 10, 11, 12, 30, 31].sort((a, b) => a - b);
  assert.equal(computeBreaks(v, 'equal_interval', 5).length, 4);
  assert.equal(computeBreaks(v, 'quantile', 5).length, 4);
  const nb = naturalBreaks(v, 3);
  assert.equal(nb.length, 2);
  assert.ok(nb[0] >= 3 && nb[0] < 10);
  assert.deepEqual(computeBreaks(v, 'custom', 5, [20, 5]), [5, 20]);
});

// ---------------- EPIC indicators / diagnosis ----------------
const square = (lon: number, lat: number, d: number): [number, number][] => [
  [lon, lat],
  [lon + d, lat],
  [lon + d, lat + d],
  [lon, lat + d],
  [lon, lat],
];
const aoi = square(3.0, 36.7, 0.006);
const buildingsOnly: EpicGeoCollection = {
  buildings: Array.from({ length: 30 }, (_, i) => ({
    type: 'Feature' as const,
    properties: { source: 't', ext_id: `b${i}`, levels: null, kind: 'yes' },
    geometry: { type: 'Polygon' as const, coordinates: [square(3.0005 + (i % 6) * 0.0009, 36.7005 + Math.floor(i / 6) * 0.0009, 0.0002)] },
  })),
  roads: [],
  amenities: [],
  green: [],
  water: [],
  rawCount: 30,
};

test('Missing schools / health / levels give null indicators and data gaps, not deficits', () => {
  const res = runFullEpicPipeline({ aoiRing: aoi, data: buildingsOnly, config: { sourceMode: 'uploaded_files', cellSize: 100, enableChangeDetection: false, baselineDate: '', enableSpectralQuery: false, manualLabels: {} } });
  assert.ok(res.cells.length > 0);
  assert.ok(res.cells.every((c) => c.ind.dist_school === null && c.ind.dist_health === null));
  assert.ok(res.cells.filter((c) => (c.ind.bld_count ?? 0) > 0).every((c) => c.ind.mean_levels === null && c.ind.floor_area_ratio === null));
  const d = runSpatialDiagnosis({ epic: res });
  assert.ok(!d.findings.some((f) => f.kind === 'facility_access_gap'));
  assert.ok(d.dataGaps.some((g) => g.id === 'schools'));
  assert.ok(d.dataGaps.some((g) => g.id === 'population'));
  assert.equal(runSpatialDiagnosis({ epic: null }).status, 'no_data');
});

test('Site suitability marks criteria without data as not evaluated', () => {
  const res = runFullEpicPipeline({ aoiRing: aoi, data: buildingsOnly, config: { sourceMode: 'uploaded_files', cellSize: 100, enableChangeDetection: false, baselineDate: '', enableSpectralQuery: false, manualLabels: {} } });
  const s = evaluateSiteSuitability({ epic: res, kind: 'school' });
  assert.equal(s.status, 'success');
  const c = s.cells[0];
  assert.equal(c.criteria.find((k) => k.id === 'road_access')!.status, 'not_evaluated');
  assert.equal(c.criteria.find((k) => k.id === 'slope')!.status, 'not_evaluated');
  assert.equal(evaluateSiteSuitability({ epic: null, kind: 'park' }).status, 'no_data');
});

// ---------------- Programming ----------------
test('Multi-horizon programming: traceable lines for 5/10/20 years, input missing without population', () => {
  const none = runMultiHorizonProgramming({ config: { ...DEFAULT_DEMOGRAPHIC_SCENARIO }, existingDwellings: 0, facilities: [] });
  assert.equal(none.status, 'input_missing');
  const r = runMultiHorizonProgramming({ config: { ...DEFAULT_DEMOGRAPHIC_SCENARIO, populationActuelle: 10000, tauxAccroissementPct: 2, tol: 5 }, existingDwellings: 1500, facilities: [] });
  assert.deepEqual(r.horizons.map((h) => h.years), [5, 10, 20]);
  const h10 = r.horizons[1];
  assert.equal(h10.population, Math.round(10000 * Math.pow(1.02, 10)));
  const dwell = h10.lines.find((l) => l.key === 'dwellings')!;
  assert.equal(dwell.value, Math.ceil(h10.population / 5));
  assert.equal(h10.lines.find((l) => l.key === 'housing_need')!.value, Math.ceil(h10.population / 5) - 1500);
  assert.ok(h10.lines.every((l) => l.formula.length > 0));
});

// ---------------- Topography ----------------
test('Survey file import keeps missing Z as missing and flags duplicates', () => {
  const r = parseSurveyPointsFile('P1,504000,365000,120.5,BORNE\nP2,504010,365000,\nP3,504000,365000,121');
  assert.equal(r.points.length, 3);
  assert.equal(r.missingZ, 1);
  assert.equal(r.duplicates, 1);
  assert.equal(r.points[1].isValid, false);
  const csv = parseCoordinateCSV(['Nom;X;Y', 'P1;10;20'].join('\n'));
  assert.ok(Number.isNaN(csv.points[0].elevation), 'missing Z is never replaced by 0');
});

test('GNSS occupations: static epochs averaged, moving trajectory not converted', () => {
  const ep = (e: number, n: number, z: number): TerrainSurveyPoint => ({ id: `${e}`, pointId: '', easting: e, northing: n, height: z, elevation: z, heightSource: 'RTKLIB_POS_Height_AsIs', latitude: 0, longitude: 0, quality: 1, status: 'Fix', timestamp: '', sdHorizM: 0, sdVertM: 0, satellites: 10, ratio: 10, isValid: true });
  const pts = [...Array.from({ length: 6 }, (_, i) => ep(100 + i * 0.001, 200, 50 + i * 0.002)), ...Array.from({ length: 4 }, (_, i) => ep(110 + i * 3, 200, 50))];
  const r = aggregateGnssOccupations(pts, { maxSpreadM: 0.05, minEpochs: 5 });
  assert.equal(r.occupations, 1);
  assert.equal(r.discardedEpochs, 4);
  assert.ok(Math.abs(r.points[0].easting - 100.0025) < 1e-9);
});

test('Cross-sections on a planar DEM give exact areas and volumes', () => {
  // plane z = 10 + 0.1 * x over 0..100 m, 1 m cells
  const cols = 101;
  const rows = 101;
  const values: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) values.push(10 + 0.1 * c);
  const dem = { cellSizeM: 1, cols, rows, minX: -0.5, minY: -0.5, maxX: 100.5, maxY: 100.5, values, noDataValue: -9999 } as unknown as DemRaster;
  const secs = computeCrossSections(dem, [[50, 10], [50, 90]], { intervalM: 20, halfWidthM: 10, stepM: 1, designZ: 15 });
  assert.equal(secs.length, 5);
  assert.ok(secs[0].centerZ !== null && Math.abs((secs[0].centerZ as number) - 15) < 1e-6);
  // symmetric around the design level: cut = fill = 0.5 × 10 × 1 = 5 m² (triangles)
  assert.ok(Math.abs((secs[0].cutAreaM2 as number) - 5) < 1e-6);
  assert.ok(Math.abs((secs[0].fillAreaM2 as number) - 5) < 1e-6);
  const v = crossSectionVolumes(secs);
  assert.ok(Math.abs((v.cutM3 as number) - 400) < 1e-6);
});

test('Traverse: closed square traverse with a known misclosure is distributed (Bowditch)', () => {
  const r = computeTraverse({
    start: { easting: 0, northing: 0 },
    startAzimuthGrads: 100,
    legs: [
      { angleGrads: 0, distanceM: 100 },
      { angleGrads: 100, distanceM: 100 },
      { angleGrads: 100, distanceM: 100.04 },
      { angleGrads: 100, distanceM: 100 },
    ],
    closeTo: { easting: 0, northing: 0 },
  });
  assert.ok(r.linearMisclosureM > 0.03 && r.linearMisclosureM < 0.05);
  const last = r.points[r.points.length - 1];
  assert.ok(Math.abs(last.easting) < 1e-9 && Math.abs(last.northing) < 1e-9);
  const p = computePolarPoint({ easting: 0, northing: 0, elevation: 10 }, 100, 50, 2);
  assert.ok(Math.abs(p.easting - 50) < 1e-9 && Math.abs(p.northing) < 1e-9 && p.elevation === 12);
});

// ---------------- VRD / BOQ ----------------
test('VRD gravity pipe: slope, Manning capacity, cover and adverse-slope error', () => {
  const net: VrdNetwork = {
    id: 'n1', projectId: 'p', type: 'sewer', name: 'EU', updatedAt: '',
    nodes: [
      { id: 'a', label: 'R1', x: 0, y: 0, groundZ: 102, invertZ: 100 },
      { id: 'b', label: 'R2', x: 50, y: 0, groundZ: 101.5, invertZ: 99.5 },
      { id: 'c', label: 'R3', x: 100, y: 0, groundZ: 101.5, invertZ: 99.8 },
    ],
    segments: [
      { id: 's1', fromNodeId: 'a', toNodeId: 'b', diameterMm: 300, manningN: 0.013, trenchWidthM: 0.8 },
      { id: 's2', fromNodeId: 'b', toNodeId: 'c', diameterMm: 300, manningN: 0.013, trenchWidthM: 0.8 },
    ],
  };
  const r = computeVrdNetwork(net);
  assert.equal(r.segments[0].lengthM, 50);
  assert.ok(Math.abs((r.segments[0].slopePct as number) - 1) < 1e-9);
  const q = manningFullFlow(0.3, 0.01, 0.013).q * 1000;
  assert.ok(Math.abs((r.segments[0].capacityLs as number) - q) < 1e-9);
  assert.ok(Math.abs((r.segments[0].coverFromM as number) - 1.7) < 1e-9);
  assert.ok(r.segments[1].issues.some((i) => i.includes('adverse')));
  assert.ok(r.errors >= 1);
  const boq = vrdNetworkToBoqItems(net, 'p', 's');
  assert.ok(boq.every((b) => b.unitPriceDZD === 0), 'no invented prices');
  assert.equal(boq.find((b) => b.unit === 'ml')!.quantity, 100);
});

test('BOQ: total = quantity × unit price; CSV round trip; unpriced lines counted', () => {
  const items: QuantityTakeoffItem[] = [
    { id: '1', projectId: 'p', category: 'terrassement', itemCode: 'A', description: 'Déblai', unit: 'm³', quantity: 120.5, unitPriceDZD: 400, totalDZD: 999999 },
    { id: '2', projectId: 'p', category: 'voirie_chaussee', itemCode: 'B', description: 'Chaussée', unit: 'm²', quantity: 50, unitPriceDZD: 0, totalDZD: 0 },
  ];
  assert.equal(lineTotal(items[0]), 48200);
  const t = computeBoqTotals(items, 19);
  assert.equal(t.totalHT, 48200);
  assert.equal(t.tax, 9158);
  assert.equal(t.unpricedLines, 1);
  const back = parseBoqCsv(boqToCsv(items), 'p');
  assert.equal(back.items.length, 2);
  assert.equal(back.items[0].quantity, 120.5);
});

// ---------------- Construction ----------------
test('Construction: CPM critical path and progress only from validated measurements', () => {
  const T = (id: string, d: number, pred: string[] = [], boq: string[] = []): ConstructionTask => ({ id, projectId: 'p', code: id, name: id, durationDays: d, predecessorIds: pred, status: 'not_started', boqItemIds: boq });
  const tasks = [T('A', 5), T('B', 10, ['A'], ['q1']), T('C', 3, ['A']), T('D', 2, ['B', 'C'])];
  const sch = computeSchedule(tasks, '2026-01-01');
  assert.ok(sch.ok);
  assert.equal(sch.projectDurationDays, 17);
  assert.deepEqual(sch.criticalPath, ['A', 'B', 'D']);
  assert.equal(sch.tasks.get('C')!.totalFloat, 7);
  const cyc = computeSchedule([T('X', 1, ['Y']), T('Y', 1, ['X'])], '2026-01-01');
  assert.equal(cyc.ok, false);

  const boq: QuantityTakeoffItem[] = [{ id: 'q1', projectId: 'p', category: 'terrassement', itemCode: 'q1', description: 'x', unit: 'm³', quantity: 100, unitPriceDZD: 10, totalDZD: 1000 }];
  const reports = [
    { id: 'r1', projectId: 'p', date: '2026-01-07', workDone: 'x', measurements: [{ boqItemId: 'q1', quantity: 40 }], photoDocumentIds: [], author: '', validated: true, createdAt: '' },
    { id: 'r2', projectId: 'p', date: '2026-01-08', workDone: 'x', measurements: [{ boqItemId: 'q1', quantity: 30 }], photoDocumentIds: [], author: '', validated: false, createdAt: '' },
  ];
  const ex = executedQuantitiesFromReports(reports);
  assert.equal(ex.get('q1'), 40, 'unvalidated report ignored');
  const prog = computeTaskProgress({ tasks: tasks.map((t) => (t.id === 'C' ? { ...t, status: 'in_progress' } : t)), schedule: sch, boqItems: boq, executed: ex, asOf: '2026-01-10' });
  assert.equal(prog.tasks.find((t) => t.taskId === 'B')!.actualPct, 40);
  assert.equal(prog.tasks.find((t) => t.taskId === 'C')!.actualPct, null, 'in-progress task without measurements is not guessed');
  assert.equal(prog.actualPct, null);
});

// ---------------- Design ----------------
test('Parametric design: geometry inside AOI, shares computed, invalid brief refused', () => {
  const site = square(3.0, 36.7, 0.006); // ~535 m × 667 m
  const brief = { intent: '', source: 'user' as const, ...DESIGN_PRESETS.balanced };
  const r = generateLayout({ aoi: site, brief });
  assert.ok(r.ok);
  assert.ok(r.metrics.blocks > 10);
  assert.ok(r.geojson.features.some((f) => f.properties.kind === 'building'));
  assert.ok(r.geojson.features.some((f) => f.properties.kind === 'street'));
  assert.ok(r.checks.find((c) => c.id === 'slope')!.status === 'not_evaluated');
  assert.ok(validateBrief({ ...brief, coverageRatio: 2 }).length > 0);
  assert.equal(generateLayout({ aoi: [], brief }).ok, false);
});

// ---------------- Misc ----------------
test('Notifications are derived only from records', () => {
  assert.equal(buildNotifications({ today: '2026-11-23', invoices: [], equipment: [], missions: [], events: [], issues: [], tasks: [], language: 'en' }).length, 0);
  const n = buildNotifications({
    today: '2026-11-23',
    invoices: [{ id: 'i', reference: 'F1', clientId: '', projectId: '', date: '2026-01-01', dueDate: '2026-02-01', items: [], subtotal: 0, taxRate: 0, taxAmount: 0, total: 100, amountPaid: 0, balanceDue: 100, status: 'impayee', payments: [] } as any],
    equipment: [],
    missions: [],
    events: [],
    issues: [],
    tasks: [],
    language: 'en',
  });
  assert.equal(n.length, 1);
});

test('Drone image QC detects JPEG and EXIF GPS pointer', () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 0x08, 0, 0, 0, 0x01, 0, 0x25, 0x88, 0x04, 0, 1, 0, 0, 0, 0x1a, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const h = inspectJpegHeader(bytes);
  assert.ok(h.isJpeg && h.hasExif && h.hasGps);
  assert.equal(inspectJpegHeader(new Uint8Array([0x89, 0x50])).isJpeg, false);
});
