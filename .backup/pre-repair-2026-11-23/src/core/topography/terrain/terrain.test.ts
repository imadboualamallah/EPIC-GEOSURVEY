/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseRtklibPosFile } from '../gnss/solutionParser.ts';
import { buildSurveyPointsFromGnssEpochs } from './surveyPoints.ts';
import { validateTerrainSurveyPoints } from './qualityControl.ts';
import { generateDemFromSurveyPoints, sampleDemElevation } from './dem.ts';
import { generateContoursFromDem } from './contours.ts';
import { computeSlopeAndAspect } from './slopeAspect.ts';
import { computeTerrainProfile } from './profiles.ts';
import { computeDemCutAndFill } from './cutFill.ts';
import {
  exportContoursToDxf,
  exportContoursToGeoJson,
  exportDemToGeoTiff,
  exportSurveyPointsToCsv,
  exportSurveyPointsToGeoJson,
} from './exporters.ts';
import { buildContoursGeoPackageBuffer } from './gpkgExporter.ts';
import type { GnssSolutionEpoch } from '../../../types/index.ts';

const GRID_POS = `% program   : rnx2rtkp ver.2.4.3
% pos mode  : kinematic
% GPST                  latitude(deg) longitude(deg)  height(m)   Q  ns   sdn(m)   sde(m)   sdu(m)  sdne(m)  sdeu(m)  sdun(m) age(s)  ratio
2026/04/10 08:00:00.000   36.75380000    3.05880000    600.000   1  12   0.0060   0.0050   0.0120   0.0010   0.0020   0.0010   1.00   45.2
2026/04/10 08:00:01.000   36.75380000    3.05925000    604.000   1  12   0.0070   0.0060   0.0130   0.0010   0.0020   0.0010   1.00   42.1
2026/04/10 08:00:02.000   36.75415000    3.05925000    610.000   1  11   0.0080   0.0070   0.0140   0.0010   0.0020   0.0010   1.00   40.0
2026/04/10 08:00:03.000   36.75415000    3.05880000    606.000   2  10   0.0450   0.0420   0.0900   0.0050   0.0050   0.0050   2.00   5.5
2026/04/10 08:00:04.000   36.75398000    3.05902000    605.200   1  12   0.0060   0.0050   0.0110   0.0010   0.0010   0.0010   1.00   48.0
`;

function makeMetricEpochs(pts: Array<{ x: number; y: number; z: number; q?: 1 | 2 | 5 }>): GnssSolutionEpoch[] {
  return pts.map((p, idx) => ({
    pointId: `P-${idx + 1}`,
    timestamp: `2026-04-10 08:00:0${idx}.000`,
    epochMs: 1775808000000 + idx * 1000,
    latitude: 36.75 + idx * 0.0001,
    longitude: 3.05 + idx * 0.0001,
    height: p.z,
    easting: p.x,
    northing: p.y,
    elevation: p.z,
    q: p.q || 1,
    statusLabel: p.q === 2 ? 'Float' : p.q === 5 ? 'Single' : 'Fix',
    ns: 11,
    sdn: 0.01,
    sde: 0.01,
    sdu: 0.02,
    sdTot: 0.014,
    age: 1,
    ratio: 35,
    isValid: true,
    anomalyFlags: [],
  }));
}

test('Survey Points preserve raw POS height by default and apply explicit transforms only when requested', () => {
  const parsed = parseRtklibPosFile(GRID_POS, 'UTM_31N');
  assert.equal(parsed.epochs.length, 5);

  const rawPts = buildSurveyPointsFromGnssEpochs(parsed.epochs, 'UTM_31N');
  assert.equal(rawPts.length, 5);
  assert.equal(rawPts[0].elevation, 600);
  assert.equal(rawPts[0].height, 600);
  assert.equal(rawPts[0].heightSource, 'RTKLIB_POS_Height_AsIs');

  const geoidPts = buildSurveyPointsFromGnssEpochs(parsed.epochs, 'UTM_31N', {
    verticalConfig: { mode: 'geoid_n', offsetM: 0, geoidUndulationN: 42.5 },
  });
  assert.equal(geoidPts[0].height, 600); // raw POS height untouched
  assert.equal(geoidPts[0].elevation, 557.5); // H = h - N
  assert.equal(geoidPts[0].heightSource, 'RTKLIB_POS_With_Explicit_Geoid_N');
});

test('Quality Control blocks non-metric CRS, <3 points, collinear surveys, and non-overlapping AOI', () => {
  const parsed = parseRtklibPosFile(GRID_POS, 'UTM_31N');
  const pts = buildSurveyPointsFromGnssEpochs(parsed.epochs, 'UTM_31N');

  // 1. Non-metric WGS84 blocked
  const wgsQc = validateTerrainSurveyPoints(
    buildSurveyPointsFromGnssEpochs(parsed.epochs, 'WGS84'),
    'WGS84'
  );
  assert.equal(wgsQc.canGenerateDem, false);
  assert.equal(wgsQc.isMetricCrs, false);

  // 2. < 3 points blocked
  const twoPtsQc = validateTerrainSurveyPoints(pts.slice(0, 2), 'UTM_31N');
  assert.equal(twoPtsQc.canGenerateDem, false);

  // 3. Collinear points blocked
  const collinearEpochs: GnssSolutionEpoch[] = [
    { ...parsed.epochs[0], latitude: 36.75, longitude: 3.05, height: 100 },
    { ...parsed.epochs[0], pointId: 'C2', latitude: 36.7501, longitude: 3.05, height: 101 },
    { ...parsed.epochs[0], pointId: 'C3', latitude: 36.7502, longitude: 3.05, height: 102 },
    { ...parsed.epochs[0], pointId: 'C4', latitude: 36.7503, longitude: 3.05, height: 103 },
  ];
  const colPts = buildSurveyPointsFromGnssEpochs(collinearEpochs, 'UTM_31N');
  const colRes = generateDemFromSurveyPoints({ points: colPts, crs: 'UTM_31N', method: 'TIN', cellSizeM: 1 });
  assert.equal(colRes.ok, false);
  assert.equal(colRes.quality.isCollinear, true);
  assert.equal(colRes.dem, null);

  // 4. Non-overlapping AOI blocked
  const farAoi: [number, number][] = [
    [100, 100],
    [200, 100],
    [200, 200],
    [100, 200],
  ];
  const aoiFail = generateDemFromSurveyPoints({
    points: pts,
    crs: 'UTM_31N',
    boundaryPolygon: farAoi,
  });
  assert.equal(aoiFail.ok, false);
});

test('TIN and IDW generate clipped DEM, accurate contours, slope/aspect, profiles, and cut/fill', () => {
  // Build deterministic planar tilted terrain: z(x, y) = 600 + 0.10 * (x - 500000) -> exact 10% slope East-upward (aspect West = 270 deg)
  const epochs: GnssSolutionEpoch[] = [];
  let idx = 0;
  for (let dx = 0; dx <= 40; dx += 10) {
    for (let dy = 0; dy <= 40; dy += 10) {
      idx += 1;
      const x = 500000 + dx;
      const y = 4000000 + dy;
      const z = 600 + 0.1 * dx;
      epochs.push({
        pointId: `PT-${idx}`,
        timestamp: `2026-04-10 08:00:${String(idx).padStart(2, '0')}.000`,
        epochMs: 1775808000000 + idx * 1000,
        latitude: 36.0 + dy * 0.00001,
        longitude: 3.0 + dx * 0.00001,
        height: z,
        easting: x,
        northing: y,
        elevation: z,
        q: 1,
        statusLabel: 'Fix',
        ns: 12,
        sdn: 0.005,
        sde: 0.005,
        sdu: 0.01,
        sdTot: 0.007,
        age: 1,
        ratio: 50,
        isValid: true,
        anomalyFlags: [],
      });
    }
  }

  // Test directly via SurveyPoints using exact metric Easting/Northing
  const surveyPts = makeMetricEpochs(
    epochs.map((e) => ({ x: e.easting, y: e.northing, z: e.height }))
  ).map((ep, i) => ({
    id: `id_${i}`,
    pointId: ep.pointId,
    easting: ep.easting,
    northing: ep.northing,
    height: ep.height,
    elevation: ep.elevation,
    heightSource: 'RTKLIB_POS_Height_AsIs' as const,
    latitude: ep.latitude,
    longitude: ep.longitude,
    quality: ep.q,
    status: ep.statusLabel,
    timestamp: ep.timestamp,
    sdHorizM: ep.sdTot,
    sdVertM: ep.sdu,
    satellites: ep.ns,
    ratio: ep.ratio,
    isValid: true,
  }));

  // 1. TIN DEM (1m cell size)
  const tinRes = generateDemFromSurveyPoints({
    points: surveyPts,
    crs: 'UTM_31N',
    method: 'TIN',
    cellSizeM: 1,
  });
  assert.equal(tinRes.ok, true);
  assert.ok(tinRes.dem !== null);
  const dem = tinRes.dem!;
  assert.equal(dem.cols, 40);
  assert.equal(dem.rows, 40);
  assert.ok(Math.abs(dem.minElevationM - 600.05) < 0.15);
  assert.ok(Math.abs(dem.maxElevationM - 603.95) < 0.15);
  assert.ok(Math.abs(dem.meanElevationM - 602.0) < 0.15);

  // Sample exact interior elevation & confirm strict no-extrapolation outside hull
  const midZ = sampleDemElevation(dem, 500020, 4000020);
  assert.ok(midZ !== null && Math.abs(midZ - 602.0) < 0.05);
  assert.equal(sampleDemElevation(dem, 499990, 4000020), null);

  // 2. IDW DEM
  const idwRes = generateDemFromSurveyPoints({
    points: surveyPts,
    crs: 'UTM_31N',
    method: 'IDW',
    cellSizeM: 2,
  });
  assert.equal(idwRes.ok, true);
  assert.ok(idwRes.dem !== null && idwRes.dem.validCellCount > 0);

  // 3. Contours (1m interval + 5m major -> 601, 602, 603 minor) + (0.5m interval -> includes major or 1m major)
  const cntRes = generateContoursFromDem(dem, 1, 5);
  assert.ok(cntRes.contours.length >= 3);
  assert.ok(cntRes.contours.every((c) => c.sourceDemId === dem.id));

  const cntHalf = generateContoursFromDem(dem, 0.5, 2);
  assert.ok(cntHalf.majorCount >= 1);
  assert.ok(cntHalf.minorCount >= 1);

  // 4. Slope & Aspect: z = 600 + 0.1*dx -> 10% slope (~5.71 deg), downslope West (270 deg)
  const sa = computeSlopeAndAspect(dem);
  assert.ok(Math.abs(sa.meanSlopePct - 10) < 0.5);
  assert.ok(Math.abs(sa.meanSlopeDeg - 5.71) < 0.3);
  const centerIdx = 20 * dem.cols + 20;
  assert.ok(Math.abs(sa.aspectDeg[centerIdx] - 270) < 1.0);

  // 5. Profile W -> E
  const prof = computeTerrainProfile(dem, [
    [500002, 4000020],
    [500038, 4000020],
  ], { designDatumZ: 602 });
  assert.equal(prof.totalLength2DM, 36);
  assert.ok(prof.elevationGainM > 3.2 && prof.elevationGainM < 3.9);
  assert.ok(prof.stations.length >= 10);

  // 6. Cut & Fill at mean Z (602.0) -> exact analytical integral is 800 m³ cut & 800 m³ fill, balanced Net ~= 0
  const cf = computeDemCutAndFill(dem, { mode: 'flat_datum', datumElevationM: 602.0 });
  assert.ok(cf.cutVolumeM3 > 750 && cf.cutVolumeM3 < 850);
  assert.ok(cf.fillVolumeM3 > 750 && cf.fillVolumeM3 < 850);
  assert.ok(Math.abs(cf.netVolumeM3) < 25);
});

test('Exporters generate valid GeoTIFF, GeoJSON, DXF, CSV, and OGC GeoPackage (.gpkg)', () => {
  const parsed = parseRtklibPosFile(GRID_POS, 'UTM_31N');
  const pts = buildSurveyPointsFromGnssEpochs(parsed.epochs, 'UTM_31N');
  const res = generateDemFromSurveyPoints({ points: pts, crs: 'UTM_31N', method: 'TIN', cellSizeM: 1 });
  assert.equal(res.ok, true);
  const dem = res.dem!;
  const cnt = generateContoursFromDem(dem, 1, 5);

  // 1. GeoTIFF binary header + Float32 validation
  const tiff = exportDemToGeoTiff(dem);
  assert.equal(tiff[0], 0x49); // 'I'
  assert.equal(tiff[1], 0x49); // 'I'
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  assert.equal(view.getUint16(2, true), 42);
  assert.ok(tiff.byteLength > 200 + dem.cols * dem.rows * 4);

  // 2. Contours GeoJSON & DXF
  const cntGeo = JSON.parse(exportContoursToGeoJson(cnt, 'UTM_31N'));
  assert.equal(cntGeo.type, 'FeatureCollection');
  assert.equal(cntGeo.features.length, cnt.contours.length);
  if (cnt.contours.length > 0) {
    assert.equal(cntGeo.features[0].properties.source_dem_id, dem.id);
  }

  const dxf = exportContoursToDxf(cnt);
  assert.ok(dxf.includes('ENTITIES') && dxf.includes('CONTOURS_'));

  // 3. Survey Points CSV & GeoJSON
  const csv = exportSurveyPointsToCsv(pts, 'UTM_31N');
  assert.ok(csv.includes('RTKLIB_POS_Height_AsIs'));
  const ptsGeo = JSON.parse(exportSurveyPointsToGeoJson(pts, 'UTM_31N'));
  assert.equal(ptsGeo.features.length, 5);

  // 4. GeoPackage (.gpkg) SQLite round-trip validation
  const gpkgBuf = buildContoursGeoPackageBuffer(cnt.contours, 32631, 'contours');
  const tmpFile = path.join(os.tmpdir(), `test-contours-${Date.now()}.gpkg`);
  try {
    fs.writeFileSync(tmpFile, gpkgBuf);
    const db = new DatabaseSync(tmpFile);
    const contents = db.prepare('SELECT table_name, data_type, srs_id FROM gpkg_contents').all() as any[];
    assert.equal(contents.length, 1);
    assert.equal(contents[0].table_name, 'contours');
    assert.equal(contents[0].srs_id, 32631);
    const rows = db.prepare('SELECT contour_id, elevation, contour_type, geom FROM contours').all() as any[];
    assert.equal(rows.length, cnt.contours.length);
    if (rows.length > 0) {
      const blob = Buffer.from(rows[0].geom);
      assert.equal(blob.toString('ascii', 0, 2), 'GP');
    }
    db.close();
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});
