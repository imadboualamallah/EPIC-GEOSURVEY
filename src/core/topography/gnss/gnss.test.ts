/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectGnssFileRole,
  ecefToWgs84,
  parseRinexHeaderMetadata,
} from './rinex.ts';
import {
  convertGnssEpochsToParcelPoints,
  exportGnssEpochsToCSV,
  exportGnssEpochsToDXF,
  exportGnssEpochsToGeoJSON,
  parseRtklibPosFile,
  wgs84ToUtm,
  wgs84ToVoirol1875,
} from './solutionParser.ts';
import { evaluateGnssSolutionQuality } from './quality.ts';
import {
  resolveRtklibExecutable,
  RTKLIB_MISSING_ERROR,
  validateExecutablePath,
} from './rtkpost.ts';
import { processGnssWithRtklib } from './rtkEngine.ts';

const SAMPLE_RINEX_OBS = `     3.04           OBSERVATION DATA    M: MIXED            RINEX VERSION / TYPE
TRIMBLE NETR9       5.45                                    REC # / TYPE / VERS
TRM57971.00     NONE                                        ANT # / TYPE
ALGR00DZA                                                   MARKER NAME
  5041234.1234   258912.4567  3798123.7890                  APPROX POSITION XYZ
        1.6500        0.0000        0.0000                  ANTENNA: DELTA H/E/N
G    4 C1C L1C C2W L2W                                      SYS / # / OBS TYPES
     1.000                                                  INTERVAL
  2026    04    10    08    00   00.0000000     GPS         TIME OF FIRST OBS
                                                            END OF HEADER
> 2026 04 10 08 00 00.0000000  0 10
`;

const SAMPLE_RINEX_NAV = `     3.04           NAVIGATION DATA     M: MIXED            RINEX VERSION / TYPE
                                                            END OF HEADER
`;

const SAMPLE_POS = `% program   : rnx2rtkp ver.2.4.3
% pos mode  : kinematic
% GPST                  latitude(deg) longitude(deg)  height(m)   Q  ns   sdn(m)   sde(m)   sdu(m)  sdne(m)  sdeu(m)  sdun(m) age(s)  ratio
2026/04/10 08:00:00.000   36.75380000    3.05880000    120.450   1  12   0.0060   0.0050   0.0120   0.0010   0.0020   0.0010   1.00   45.2
2026/04/10 08:00:01.000   36.75381000    3.05881000    120.460   1  12   0.0070   0.0060   0.0130   0.0010   0.0020   0.0010   1.00   42.1
2026/04/10 08:00:02.000   36.75382000    3.05882000    120.470   2   9   0.0850   0.0920   0.1800   0.0100   0.0200   0.0150   2.00    2.1
2026/04/10 08:01:05.000   36.75383000    3.05883000    175.470   5   4   1.2500   1.4000   2.8000   0.1000   0.2000   0.1500   0.00    0.0
`;

test('RINEX auto-detection and header parsing extract marker, antenna, and WGS84 approx coords', () => {
  assert.equal(detectGnssFileRole('rover_cheraga.26o', SAMPLE_RINEX_OBS), 'rover_obs');
  assert.equal(detectGnssFileRole('base_alger.26o', SAMPLE_RINEX_OBS), 'base_obs');
  assert.equal(detectGnssFileRole('brdc1000.26n', SAMPLE_RINEX_NAV), 'nav');
  assert.equal(detectGnssFileRole('result.pos', SAMPLE_POS), 'pos_solution');

  const meta = parseRinexHeaderMetadata('base_alger.26o', SAMPLE_RINEX_OBS, 1024);
  assert.equal(meta.detectedRole, 'base_obs');
  assert.equal(meta.rinexVersion, '3.04');
  assert.equal(meta.markerName, 'ALGR00DZA');
  assert.equal(meta.antennaDeltaH, 1.65);
  assert.ok(meta.approxLatLonH !== null);
  assert.ok(meta.obsTypes.includes('C1C'));

  const llh = ecefToWgs84(5041234.1234, 258912.4567, 3798123.789);
  assert.ok(llh && Math.abs(llh.lat - 36.8) < 1.5 && Math.abs(llh.lon - 2.94) < 1.0);
});

test('RTKLIB .pos parser, Algerian CRS transforms, QC & exporters work accurately', () => {
  const utm = wgs84ToUtm(36.7538, 3.0588, 31);
  assert.ok(utm.easting > 500000 && utm.easting < 515000);
  assert.ok(utm.northing > 4065000 && utm.northing < 4075000);

  const voirol = wgs84ToVoirol1875(36.7538, 3.0588, 120.45, 'NORD');
  assert.ok(voirol.easting > 520000 && voirol.easting < 545000);
  assert.ok(voirol.northing > 370000 && voirol.northing < 395000);

  const parsed = parseRtklibPosFile(SAMPLE_POS, 'EPSG:3055_NORD');
  assert.equal(parsed.epochs.length, 4);
  assert.equal(parsed.epochs[0].statusLabel, 'Fix');
  assert.equal(parsed.epochs[2].statusLabel, 'Float');
  assert.equal(parsed.epochs[3].statusLabel, 'Single');

  const qc = evaluateGnssSolutionQuality(parsed.epochs);
  assert.equal(qc.fixedCount, 2);
  assert.equal(qc.floatCount, 1);
  assert.equal(qc.singleCount, 1);
  assert.equal(qc.fixRatioPct, 50);
  assert.equal(qc.missingGapsCount, 1); // 63s gap
  assert.equal(qc.heightAnomaliesCount, 1); // +55m jump
  assert.equal(qc.verdict, 'WARN');

  const csv = exportGnssEpochsToCSV(parsed.epochs, 'EPSG:3055_NORD');
  assert.ok(csv.includes('GNSS-0001'));
  const geo = JSON.parse(exportGnssEpochsToGeoJSON(parsed.epochs, 'Test'));
  assert.equal(geo.features.length, 5); // 4 points + 1 track
  const dxf = exportGnssEpochsToDXF(parsed.epochs);
  assert.ok(dxf.includes('POLYLINE') && dxf.includes('GNSS_FIX'));

  const fixedPts = convertGnssEpochsToParcelPoints(parsed.epochs, true);
  assert.equal(fixedPts.length, 2);
});

test('resolveRtklibExecutable never falls back to simulation or C:\\RTKLIB and rejects unsafe paths', () => {
  const missing = resolveRtklibExecutable('/non/existent/path/to/rnx2rtkp');
  assert.equal(missing.found, false);
  assert.equal(missing.error, RTKLIB_MISSING_ERROR);

  const injection = validateExecutablePath('/usr/bin/rnx2rtkp; rm -rf /');
  assert.equal(injection.valid, false);

  const wrongBin = validateExecutablePath('/bin/sh');
  assert.equal(wrongBin.valid, false);
});

test('processGnssWithRtklib returns exact Arabic error when unconfigured and executes real binary via execFile when configured', async (t) => {
  // 1. Missing executable -> strict failure, zero simulation
  const unconfigured = await processGnssWithRtklib({
    rtklibPath: '/does/not/exist/rnx2rtkp',
    mode: 'kinematic',
    crs: 'UTM_31N',
    elevationMaskDeg: 15,
    frequencies: 'l1+l2',
    roverFile: { fileName: 'rover.26o', content: SAMPLE_RINEX_OBS },
    baseFile: { fileName: 'base.26o', content: SAMPLE_RINEX_OBS },
    navFile: { fileName: 'brdc.26n', content: SAMPLE_RINEX_NAV },
  });
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.error, RTKLIB_MISSING_ERROR);
  assert.equal(unconfigured.epochs.length, 0);

  // 2. Real subprocess execution with temporary POSIX rnx2rtkp executable in test dir
  //    (a #!/bin/sh script cannot be executed by execFile on Windows).
  if (process.platform === 'win32') {
    t.skip('POSIX shell stub cannot run on Windows');
    return;
  }
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtklib-bin-test-'));
  const binPath = path.join(binDir, 'rnx2rtkp');
  const script = `#!/bin/sh
OUT=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    OUT="$2"
    shift 2
  else
    shift 1
  fi
done
cat <<'EOF' > "$OUT"
% program   : rnx2rtkp ver.2.4.3
% pos mode  : kinematic
% GPST                  latitude(deg) longitude(deg)  height(m)   Q  ns   sdn(m)   sde(m)   sdu(m)  sdne(m)  sdeu(m)  sdun(m) age(s)  ratio
2026/04/10 08:00:00.000   36.75380000    3.05880000    120.450   1  11   0.0050   0.0050   0.0110   0.0010   0.0010   0.0010   1.00   50.0
2026/04/10 08:00:01.000   36.75385000    3.05885000    120.480   1  11   0.0050   0.0050   0.0110   0.0010   0.0010   0.0010   1.00   52.0
2026/04/10 08:00:02.000   36.75390000    3.05890000    120.510   1  11   0.0050   0.0050   0.0110   0.0010   0.0010   0.0010   1.00   55.0
EOF
echo "RTKLIB test run complete"
`;
  try {
    fs.writeFileSync(binPath, script, { mode: 0o755 });
    const res = await processGnssWithRtklib({
      rtklibPath: binPath,
      mode: 'kinematic',
      crs: 'EPSG:3055_NORD',
      elevationMaskDeg: 15,
      frequencies: 'l1+l2',
      roverFile: { fileName: 'rover.26o', content: SAMPLE_RINEX_OBS },
      baseFile: { fileName: 'base.26o', content: SAMPLE_RINEX_OBS },
      navFile: { fileName: 'brdc.26n', content: SAMPLE_RINEX_NAV },
    });
    assert.equal(res.ok, true);
    assert.equal(res.epochs.length, 3);
    assert.equal(res.quality?.fixRatioPct, 100);
    assert.equal(res.quality?.verdict, 'PASS');
  } finally {
    fs.rmSync(binDir, { recursive: true, force: true });
  }
});
