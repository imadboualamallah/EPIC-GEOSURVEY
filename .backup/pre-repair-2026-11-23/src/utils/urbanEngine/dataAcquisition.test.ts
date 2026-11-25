/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unit & Integration Tests for the Urban Analysis Data Acquisition Pipeline:
 * - CRS Detection, Validation & proj4 Reprojection (EPSG:4326, EPSG:32631, EPSG:3055)
 * - Multi-Format Parsers (GeoJSON, CSV/WKT, GeoPackage SQLite+WKB)
 * - True Spatial Intersection (intersects(AOI)) preserving boundary-crossing buildings & roads
 * - Resilient Overpass Fetching (explicit Error abort reasons, mirror failover, retries)
 * - Priority Multi-Source Fallback & Failure Transparency (Unavailable vs 0 buildings)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import proj4 from 'proj4';

import {
  acquireEpicStudyData,
  computeAnalysisUtmCrs,
  computeThematicClassification,
  detectCrsFromGeoData,
  fetchLiveOverpassResilient,
  fuseAndDeduplicateBuildings,
  normalizeGeoJsonCrsToWgs84,
  parseCsvToGeoJson,
  parseUserGeoData,
  prepareRoads,
  reprojectPointToWgs84,
  reprojectWgs84ToProjected,
  runFullEpicPipeline,
} from './index.ts';
import { parseGeoPackageBuffer } from './gpkgServerParser.ts';
import type { GisLayer, UrbanStudy } from '../../types/index.ts';

const ALGIERS_AOI: [number, number][] = [
  [3.04, 36.75],
  [3.05, 36.75],
  [3.05, 36.76],
  [3.04, 36.76],
  [3.04, 36.75],
];

const dummyStudy: UrbanStudy = {
  id: 'st_acq_test',
  reference: 'POS-TEST-01',
  title: 'Test Study Acquisition',
  studyAreaName: 'Algiers Test Sector',
  commune: 'Alger',
  wilaya: 'Alger',
  planningStage: 'pos_pau',
  grossAreaHa: 120,
  targetPopulation: 7500,
  householdSize: 4.5,
  totalDwellings: 1667,
  zoning: {
    residentialCollectiveM2: 400000,
    residentialIndividualM2: 100000,
    publicFacilitiesM2: 120000,
    roadsCirculationM2: 200000,
    greenSpacesParksM2: 80000,
    commercialActivitiesM2: 80000,
    undevelopedReserveM2: 20000,
  },
  ratios: {
    cos: 0.85,
    ces: 0.35,
    grossDensityHabHa: 62.5,
    netDensityHabHa: 95,
    dwellingsPerHa: 14,
    greenSpacePerCapitaM2: 10.6,
  },
  crs: 'EPSG:3055',
  updatedAt: '2026-01-01',
};

test('1. CRS Engine detects, validates, and reprojects UTM 31N & Voirol 1875 to/from WGS84', () => {
  const utmCode = computeAnalysisUtmCrs(3.045, 36.755);
  assert.equal(utmCode, 'EPSG:32631');

  // Project Algiers coordinate [3.045, 36.755] -> UTM 31N -> back to WGS84
  const utmPt = reprojectWgs84ToProjected([3.045, 36.755], 'EPSG:32631');
  assert.ok(utmPt[0] > 400_000 && utmPt[0] < 600_000, 'Expected valid UTM Easting');
  assert.ok(utmPt[1] > 4_000_000 && utmPt[1] < 4_200_000, 'Expected valid UTM Northing');

  const detected = detectCrsFromGeoData(undefined, [utmPt]);
  assert.equal(detected.crs, 'EPSG:32631');
  assert.equal(detected.isProjected, true);
  assert.equal(detected.isValid, true);

  const wgsBack = reprojectPointToWgs84(utmPt, 'EPSG:32631');
  assert.ok(wgsBack !== null);
  assert.ok(Math.abs(wgsBack[0] - 3.045) < 1e-5);
  assert.ok(Math.abs(wgsBack[1] - 36.755) < 1e-5);

  // Explicit EPSG:3055 GeoJSON normalization
  const voirolPt = proj4('EPSG:4326', 'EPSG:3055', [3.045, 36.755]) as [number, number];
  const fc3055 = {
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name: 'EPSG:3055' } },
    features: [
      {
        type: 'Feature',
        properties: { building: 'yes' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              voirolPt,
              [voirolPt[0] + 20, voirolPt[1]],
              [voirolPt[0] + 20, voirolPt[1] + 15],
              [voirolPt[0], voirolPt[1] + 15],
              voirolPt,
            ],
          ],
        },
      },
    ],
  };
  const norm = normalizeGeoJsonCrsToWgs84(fc3055);
  assert.equal(norm.detectedCrs.crs, 'EPSG:3055');
  const firstCoord = norm.featureCollection.features[0].geometry.coordinates[0][0];
  assert.ok(Math.abs(firstCoord[0] - 3.045) < 1e-4);
  assert.ok(Math.abs(firstCoord[1] - 36.755) < 1e-4);
});

test('2. CSV/WKT parser extracts Polygon and Point geometries cleanly', () => {
  const csvWkt = [
    'id,building,levels,wkt',
    'b1,residential,4,"POLYGON((3.042 36.752,3.0425 36.752,3.0425 36.7525,3.042 36.7525,3.042 36.752))"',
  ].join('\n');

  const parsed = parseCsvToGeoJson(csvWkt);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.featureCollection.features.length, 1);
  const col = parseUserGeoData(parsed.featureCollection, 'buildings.csv');
  assert.equal(col.buildings.length, 1);
  assert.equal(col.buildings[0].properties.levels, 4);
});

test('3. GeoPackage (.gpkg) SQLite + WKB binary parser reads layers, SRID, and polygons', () => {
  // Build a real minimal GeoPackage SQLite file in temp dir
  const tmpGpkg = path.join(os.tmpdir(), `epic_test_${Date.now()}.gpkg`);
  const db = new DatabaseSync(tmpGpkg);
  try {
    db.exec(`
      CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT, srs_id INTEGER PRIMARY KEY, organization TEXT, organization_coordsys_id INTEGER, definition TEXT);
      INSERT INTO gpkg_spatial_ref_sys VALUES ('WGS 84', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84"]');
      CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT, srs_id INTEGER);
      INSERT INTO gpkg_contents VALUES ('buildings', 'features', 4326);
      CREATE TABLE gpkg_geometry_columns (table_name TEXT, column_name TEXT, geometry_type_name TEXT, srs_id INTEGER, z TINYINT, m TINYINT);
      INSERT INTO gpkg_geometry_columns VALUES ('buildings', 'geom', 'POLYGON', 4326, 0, 0);
      CREATE TABLE buildings (fid INTEGER PRIMARY KEY, building TEXT, levels INTEGER, geom BLOB);
    `);

    // Construct OGC GeoPackage Binary Header ('GP' + version 0 + flags 0 + srs_id 4326) + Little Endian WKB Polygon (5 pts)
    const header = Buffer.alloc(8);
    header[0] = 0x47; // G
    header[1] = 0x50; // P
    header[2] = 0; // version
    header[3] = 0x01; // little endian, no envelope
    header.writeInt32LE(4326, 4);

    const wkb = Buffer.alloc(1 + 4 + 4 + 4 + 5 * 16);
    let off = 0;
    wkb.writeUInt8(1, off); off += 1; // LE
    wkb.writeUInt32LE(3, off); off += 4; // Polygon
    wkb.writeUInt32LE(1, off); off += 4; // 1 ring
    wkb.writeUInt32LE(5, off); off += 4; // 5 points
    const pts: [number, number][] = [
      [3.044, 36.754],
      [3.0443, 36.754],
      [3.0443, 36.7543],
      [3.044, 36.7543],
      [3.044, 36.754],
    ];
    for (const [x, y] of pts) {
      wkb.writeDoubleLE(x, off); off += 8;
      wkb.writeDoubleLE(y, off); off += 8;
    }

    const blob = Buffer.concat([header, wkb]);
    db.prepare(`INSERT INTO buildings (fid, building, levels, geom) VALUES (?, ?, ?, ?)`).run(
      1,
      'yes',
      3,
      blob
    );
  } finally {
    db.close();
  }

  try {
    const buf = fs.readFileSync(tmpGpkg);
    const out = parseGeoPackageBuffer(buf);
    assert.equal(out.srid, 4326);
    assert.equal(out.geojson.features.length, 1);
    assert.equal(out.geojson.features[0].geometry.type, 'Polygon');
    assert.equal(out.geojson.features[0].properties.levels, 3);
  } finally {
    fs.unlinkSync(tmpGpkg);
  }
});

test('4. Spatial intersection (intersects(AOI)) keeps boundary-crossing buildings & roads even when centroid is outside AOI', () => {
  // Building straddles the eastern AOI edge (lon = 3.05): centroid at ~3.0501 (outside), left edge inside at 3.0498
  const col = parseUserGeoData({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { building: 'yes', levels: 2 },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [3.0498, 36.754],
              [3.0504, 36.754],
              [3.0504, 36.7544],
              [3.0498, 36.7544],
              [3.0498, 36.754],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { highway: 'residential', name: 'Boundary Ave' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [3.038, 36.755],
            [3.052, 36.755],
          ],
        },
      },
    ],
  });

  const result = runFullEpicPipeline({
    aoiRing: ALGIERS_AOI,
    data: col,
    config: {
      sourceMode: 'uploaded_files',
      cellSize: 100,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
  });

  // Boundary building & road MUST NOT be dropped
  assert.equal(result.buildings.length, 1);
  assert.equal(result.roads.length, 1);
  const totalCellBuildings = result.cells.reduce((s, c) => s + (c.ind.bld_count ?? 0), 0);
  assert.equal(totalCellBuildings, 1, 'Boundary building must be attributed to intersecting grid cell');

  const thematic = computeThematicClassification(result.cells, 'indicator', 'bld_density', 'fr');
  assert.ok(Object.keys(thematic.cellColors).length === result.cells.length);
});

test('5. Resilient Overpass never produces "signal is aborted without reason" and fails over to secondary mirror', async () => {
  let calls = 0;
  const mockFetch: typeof fetch = async (input: any) => {
    calls++;
    const url = String(input);
    if (url.includes('primary-fail.example')) {
      const err = new Error('');
      err.name = 'AbortError';
      throw err;
    }
    return new Response(
      JSON.stringify({
        elements: [
          {
            type: 'way',
            id: 101,
            tags: { building: 'yes', 'building:levels': '3' },
            geometry: [
              { lon: 3.042, lat: 36.752 },
              { lon: 3.0424, lat: 36.752 },
              { lon: 3.0424, lat: 36.7524 },
              { lon: 3.042, lat: 36.7524 },
              { lon: 3.042, lat: 36.752 },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await fetchLiveOverpassResilient(ALGIERS_AOI, null, undefined, {
    mirrors: ['https://primary-fail.example/api', 'https://fallback-ok.example/api'],
    maxRetriesPerMirror: 1,
    customFetch: mockFetch,
  });

  assert.ok(calls >= 2);
  assert.equal(res.failedCompletely, false);
  assert.equal(res.mirrorUsed, 'https://fallback-ok.example/api');
  assert.equal(res.collection.buildings.length, 1);
});

test('6. Priority Fallback & Failure Transparency: Overpass fail -> Local GIS -> Uploaded -> Unavailable (never Buildings=0)', async () => {
  const failingFetch: typeof fetch = async () => {
    throw new Error('ECONNREFUSED upstream Overpass');
  };

  const uploadedData = parseUserGeoData({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { building: 'yes' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [3.043, 36.753],
              [3.0433, 36.753],
              [3.0433, 36.7533],
              [3.043, 36.7533],
              [3.043, 36.753],
            ],
          ],
        },
      },
    ],
  }, 'fallback_buildings.geojson');

  const localLayersWithBld: GisLayer[] = [
    {
      id: 'layer_bld',
      studyId: dummyStudy.id,
      name: 'Local Buildings',
      type: 'vector_polygon',
      visible: true,
      opacity: 0.8,
      featuresCount: 1,
      crs: 'EPSG:4326',
      color: '#333',
      features: [
        {
          id: 'lb1',
          name: 'Bloc A',
          category: 'building',
          properties: { levels: 3 },
          coordinates: [
            [3.044, 36.754],
            [3.0442, 36.754],
            [3.0442, 36.7542],
            [3.044, 36.7542],
            [3.044, 36.754],
          ],
        },
      ],
    },
  ];

  // Case A: Overpass fails -> falls back first to Local GIS Layers
  const caseA = await acquireEpicStudyData({
    aoiRing: ALGIERS_AOI,
    sourceMode: 'live_osm',
    study: dummyStudy,
    gisLayers: localLayersWithBld,
    uploadedCollection: uploadedData,
    uploadedSourceName: 'fallback_buildings.geojson',
    overpassOptions: {
      mirrors: ['https://down.example/api'],
      maxRetriesPerMirror: 1,
      customFetch: failingFetch,
    },
  });
  assert.equal(caseA.report.fallbackApplied, true);
  assert.equal(caseA.report.domains.buildings.sourceType, 'local');
  assert.equal(caseA.report.domains.buildings.featureCount, 1);
  assert.match(caseA.report.domains.buildings.reason || '', /OSM request failed/);

  // Case B: Overpass fails + no Local GIS -> falls back to Uploaded Data
  const caseB = await acquireEpicStudyData({
    aoiRing: ALGIERS_AOI,
    sourceMode: 'live_osm',
    study: dummyStudy,
    gisLayers: [],
    uploadedCollection: uploadedData,
    uploadedSourceName: 'fallback_buildings.geojson',
    overpassOptions: {
      mirrors: ['https://down.example/api'],
      maxRetriesPerMirror: 1,
      customFetch: failingFetch,
    },
  });
  assert.equal(caseB.report.fallbackApplied, true);
  assert.equal(caseB.report.domains.buildings.sourceType, 'uploaded');
  assert.equal(caseB.report.domains.buildings.featureCount, 1);

  // Case C: Overpass fails + NO fallback data -> status='failed', featureCount=null, quality='Unavailable' (NOT 0!)
  const caseC = await acquireEpicStudyData({
    aoiRing: ALGIERS_AOI,
    sourceMode: 'live_osm',
    study: dummyStudy,
    gisLayers: [],
    uploadedCollection: null,
    overpassOptions: {
      mirrors: ['https://down.example/api'],
      maxRetriesPerMirror: 1,
      customFetch: failingFetch,
    },
  });
  assert.equal(caseC.report.domains.buildings.status, 'failed');
  assert.equal(caseC.report.domains.buildings.featureCount, null);
  assert.equal(caseC.report.domains.buildings.quality, 'Unavailable');
  assert.match(caseC.report.domains.buildings.reason || '', /OSM request failed/);

  // Pipeline still completes cleanly with acquisitionReport attached
  const epicWhenFailed = runFullEpicPipeline({
    aoiRing: ALGIERS_AOI,
    data: caseC.collection,
    config: {
      sourceMode: 'live_osm',
      cellSize: 250,
      enableChangeDetection: false,
      baselineDate: '2018-01-01',
      enableSpectralQuery: false,
      manualLabels: {},
    },
    acquisitionReport: caseC.report,
  });
  assert.ok(epicWhenFailed.cells.length > 0);
  assert.equal(epicWhenFailed.acquisitionReport?.domains.buildings.featureCount, null);

  // Case D: Overpass succeeds on an empty area -> featureCount = 0 (not null/failed!)
  const emptySuccessFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ elements: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  const caseD = await acquireEpicStudyData({
    aoiRing: ALGIERS_AOI,
    sourceMode: 'live_osm',
    study: dummyStudy,
    gisLayers: [],
    uploadedCollection: null,
    overpassOptions: {
      mirrors: ['https://ok-empty.example/api'],
      maxRetriesPerMirror: 1,
      customFetch: emptySuccessFetch,
    },
  });
  assert.equal(caseD.report.domains.buildings.status, 'available');
  assert.equal(caseD.report.domains.buildings.featureCount, 0);
  assert.match(caseD.report.domains.buildings.reason || '', /0 buildings mapped/);
});
