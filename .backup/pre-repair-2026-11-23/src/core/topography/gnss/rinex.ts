/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official RINEX (v2 / v3 / v4) header parser & GNSS file-role auto-detector.
 */

import { GnssFileRole, RinexFileMetadata } from '../../../types/index.ts';

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;

export function ecefToWgs84(x: number, y: number, z: number): { lat: number; lon: number; height: number } | null {
  if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return null;
  if (Math.hypot(x, y, z) < 1000) return null; // (0,0,0) approx unset
  const p = Math.hypot(x, y);
  if (p < 1e-6) return null;
  const lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1 - WGS84_E2));
  let h = 0;
  for (let i = 0; i < 6; i++) {
    const sinLat = Math.sin(lat);
    const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    h = p / Math.cos(lat) - n;
    lat = Math.atan2(z, p * (1 - (WGS84_E2 * n) / (n + h)));
  }
  return {
    lat: Number(((lat * 180) / Math.PI).toFixed(8)),
    lon: Number(((lon * 180) / Math.PI).toFixed(8)),
    height: Number(h.toFixed(3)),
  };
}

export function detectGnssFileRole(fileName: string, contentSample: string, hintRole?: 'rover' | 'base'): GnssFileRole {
  const lower = fileName.toLowerCase();
  const upperSample = contentSample.slice(0, 4096).toUpperCase();

  // Check RTKLIB .pos header signature first
  if (
    upperSample.includes('% PROGRAM   : RTKPOST') ||
    upperSample.includes('% PROGRAM   : RNX2RTKP') ||
    (upperSample.includes('% POS MODE') && upperSample.includes('% GPST')) ||
    (upperSample.includes('% GPST') && upperSample.includes('LAT(DEG)')) ||
    lower.endsWith('.pos')
  ) {
    return 'pos_solution';
  }

  // SP3 precise orbit file
  if (lower.endsWith('.sp3') || /^#C|#D|#A/m.test(upperSample.slice(0, 120))) {
    return 'sp3';
  }

  // Parse RINEX VERSION / TYPE header line if present
  const lines = contentSample.split(/\r?\n/).slice(0, 80);
  for (const line of lines) {
    if (line.includes('RINEX VERSION / TYPE')) {
      const typeChar = line.slice(20, 40).trim().toUpperCase();
      if (typeChar.startsWith('N') || typeChar.includes('NAV')) {
        return 'nav';
      }
      if (typeChar.startsWith('O') || typeChar.includes('OBS')) {
        if (hintRole === 'base' || lower.includes('base') || lower.includes('ref')) {
          return 'base_obs';
        }
        return 'rover_obs';
      }
    }
  }

  // Fallback by extension (.24o, .25o, .obs, .rnx, .24n, .25n, .nav, .p, .g)
  if (/\.(obs|\d{2}o|rnx)$/i.test(lower)) {
    return hintRole === 'base' || lower.includes('base') || lower.includes('ref')
      ? 'base_obs'
      : 'rover_obs';
  }
  if (/\.(nav|\d{2}n|\d{2}p|\d{2}g|\d{2}l)$/i.test(lower)) {
    return 'nav';
  }

  return 'unknown';
}

function parseRinexObsTimeField(raw: string): string | null {
  const tokens = raw.slice(0, 44).trim().split(/\s+/);
  if (tokens.length < 5) return null;
  const yr = parseInt(tokens[0], 10);
  const mo = parseInt(tokens[1], 10);
  const dy = parseInt(tokens[2], 10);
  const hr = parseInt(tokens[3], 10);
  const mn = parseInt(tokens[4], 10);
  const sc = parseFloat(tokens[5] || '0');
  if (!isFinite(yr) || !isFinite(mo) || !isFinite(dy)) return null;
  const fullYear = yr < 80 ? 2000 + yr : yr < 100 ? 1900 + yr : yr;
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${fullYear}-${pad(mo)}-${pad(dy)} ${pad(hr)}:${pad(mn)}:${sc.toFixed(1).padStart(4, '0')}`;
}

export function parseRinexHeaderMetadata(
  fileName: string,
  content: string,
  fileSizeBytes: number,
  hintRole?: 'rover' | 'base'
): RinexFileMetadata {
  const detectedRole = detectGnssFileRole(fileName, content, hintRole);
  const warnings: string[] = [];

  let rinexVersion: string | null = null;
  let rinexType: string | null = null;
  let markerName: string | null = null;
  let markerNumber: string | null = null;
  let receiverType: string | null = null;
  let antennaType: string | null = null;
  let antennaDeltaH: number | null = null;
  let antennaDeltaE: number | null = null;
  let antennaDeltaN: number | null = null;
  let approxPositionXYZ: [number, number, number] | null = null;
  let firstObsTime: string | null = null;
  let lastObsTime: string | null = null;
  let intervalSec: number | null = null;
  const obsTypes: string[] = [];

  const lines = content.split(/\r?\n/);
  let foundHeader = false;

  for (let i = 0; i < Math.min(lines.length, 400); i++) {
    const line = lines[i];
    const label = line.slice(60).trim();

    if (label === 'END OF HEADER' || line.includes('END OF HEADER')) {
      foundHeader = true;
      break;
    }

    if (label.startsWith('RINEX VERSION / TYPE')) {
      rinexVersion = line.slice(0, 12).trim() || null;
      rinexType = line.slice(20, 42).trim() || null;
      foundHeader = true;
    } else if (label.startsWith('MARKER NAME')) {
      markerName = line.slice(0, 60).trim() || null;
    } else if (label.startsWith('MARKER NUMBER')) {
      markerNumber = line.slice(0, 60).trim() || null;
    } else if (label.startsWith('REC # / TYPE / VERS')) {
      receiverType = line.slice(20, 40).trim() || line.slice(0, 60).trim() || null;
    } else if (label.startsWith('ANT # / TYPE')) {
      antennaType = line.slice(20, 40).trim() || line.slice(0, 60).trim() || null;
    } else if (label.startsWith('APPROX POSITION XYZ')) {
      const parts = line.slice(0, 60).trim().split(/\s+/).map(Number);
      if (parts.length >= 3 && parts.slice(0, 3).every((v) => isFinite(v))) {
        approxPositionXYZ = [parts[0], parts[1], parts[2]];
      }
    } else if (label.startsWith('ANTENNA: DELTA H/E/N')) {
      const parts = line.slice(0, 60).trim().split(/\s+/).map(Number);
      if (parts.length >= 3) {
        antennaDeltaH = isFinite(parts[0]) ? parts[0] : null;
        antennaDeltaE = isFinite(parts[1]) ? parts[1] : null;
        antennaDeltaN = isFinite(parts[2]) ? parts[2] : null;
      }
    } else if (label.startsWith('INTERVAL')) {
      const iv = parseFloat(line.slice(0, 20).trim());
      if (isFinite(iv)) intervalSec = iv;
    } else if (label.startsWith('TIME OF FIRST OBS')) {
      firstObsTime = parseRinexObsTimeField(line) || line.slice(0, 44).trim();
    } else if (label.startsWith('TIME OF LAST OBS')) {
      lastObsTime = parseRinexObsTimeField(line) || line.slice(0, 44).trim();
    } else if (label.startsWith('SYS / # / OBS TYPES') || label.startsWith('# / TYPES OF OBSERV')) {
      const tokens = line.slice(0, 60).trim().split(/\s+/);
      for (const tok of tokens) {
        if (/^[GCREJSI]?[CLSDF]\d[A-Z]?$/i.test(tok) || /^[CLDP]\d$/i.test(tok)) {
          if (!obsTypes.includes(tok)) obsTypes.push(tok);
        }
      }
    }
  }

  const approxLatLonH = approxPositionXYZ
    ? ecefToWgs84(approxPositionXYZ[0], approxPositionXYZ[1], approxPositionXYZ[2])
    : null;

  if ((detectedRole === 'rover_obs' || detectedRole === 'base_obs') && !foundHeader) {
    warnings.push('ترويسة RINEX غير مكتملة أو غير قياسية (END OF HEADER مفقودة).');
  }
  if ((detectedRole === 'rover_obs' || detectedRole === 'base_obs') && !approxLatLonH) {
    warnings.push('الإحداثيات التقريبية APPROX POSITION XYZ غير محددة أو صفرية في ملف الملاحظات.');
  }

  return {
    fileName,
    fileSizeBytes,
    detectedRole,
    rinexVersion,
    rinexType,
    markerName,
    markerNumber,
    receiverType,
    antennaType,
    antennaDeltaH,
    antennaDeltaE,
    antennaDeltaN,
    approxPositionXYZ,
    approxLatLonH,
    firstObsTime,
    lastObsTime,
    intervalSec,
    obsTypes,
    warnings,
  };
}
