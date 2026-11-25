/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official RTKLIB .pos solution parser + WGS84 <-> UTM Zone 30N/31N/32N &
 * Algerian Voirol 1875 (Nord/Sud Algérie) geodetic transformations + CSV/GeoJSON/DXF exporters.
 */

import {
  GeoPoint,
  GnssCrsId,
  GnssSolutionEpoch,
  GnssSolutionQualityCode,
} from '../../../types/index.ts';
import { ecefToWgs84 } from './rinex.ts';

const D2R = Math.PI / 180;
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;

// Clarke 1880 IGN (Voirol 1875 / Nord & Sud Algérie)
const CLARKE_A = 6378249.2;
const CLARKE_B = 6356515.0;
const CLARKE_E2 = (CLARKE_A * CLARKE_A - CLARKE_B * CLARKE_B) / (CLARKE_A * CLARKE_A);

export function qCodeToStatusLabel(q: number): GnssSolutionEpoch['statusLabel'] {
  switch (q) {
    case 1:
      return 'Fix';
    case 2:
      return 'Float';
    case 3:
      return 'SBAS';
    case 4:
      return 'DGPS';
    case 6:
      return 'PPP';
    case 5:
    default:
      return 'Single';
  }
}

/**
 * Real WGS84 Ellipsoidal -> Transverse Mercator UTM (Zones 30N / 31N / 32N).
 */
export function wgs84ToUtm(
  latDeg: number,
  lonDeg: number,
  zone: 30 | 31 | 32
): { easting: number; northing: number } {
  const lat = latDeg * D2R;
  const lon = lonDeg * D2R;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D2R;
  const k0 = 0.9996;
  const ep2 = WGS84_E2 / (1 - WGS84_E2);

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const t = tanLat * tanLat;
  const c = ep2 * cosLat * cosLat;
  const a = cosLat * (lon - lon0);

  const m =
    WGS84_A *
    ((1 - WGS84_E2 / 4 - (3 * WGS84_E2 ** 2) / 64 - (5 * WGS84_E2 ** 3) / 256) * lat -
      ((3 * WGS84_E2) / 8 + (3 * WGS84_E2 ** 2) / 32 + (45 * WGS84_E2 ** 3) / 1024) * Math.sin(2 * lat) +
      ((15 * WGS84_E2 ** 2) / 256 + (45 * WGS84_E2 ** 3) / 1024) * Math.sin(4 * lat) -
      ((35 * WGS84_E2 ** 3) / 3072) * Math.sin(6 * lat));

  const easting =
    500000 +
    k0 *
      n *
      (a +
        ((1 - t + c) * a ** 3) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * a ** 5) / 120);

  const northing =
    k0 *
    (m +
      n *
        tanLat *
        ((a * a) / 2 +
          ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * a ** 6) / 720));

  return {
    easting: Number(easting.toFixed(4)),
    northing: Number(northing.toFixed(4)),
  };
}

/**
 * WGS84 (lat, lon, h) -> Algerian Voirol 1875 Nord/Sud Lambert Conic Conformal (EPSG:3055 / EPSG:3056).
 * Uses 3-parameter Molodensky/Helmert datum shift dX=-73m, dY=-247m, dZ=+227m onto Clarke 1880 IGN.
 */
export function wgs84ToVoirol1875(
  latDeg: number,
  lonDeg: number,
  heightM: number,
  zone: 'NORD' | 'SUD'
): { easting: number; northing: number } {
  // 1. WGS84 -> ECEF
  const latR = latDeg * D2R;
  const lonR = lonDeg * D2R;
  const nWgs = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(latR) ** 2);
  const xWgs = (nWgs + heightM) * Math.cos(latR) * Math.cos(lonR);
  const yWgs = (nWgs + heightM) * Math.cos(latR) * Math.sin(lonR);
  const zWgs = (nWgs * (1 - WGS84_E2) + heightM) * Math.sin(latR);

  // 2. Inverse Helmert shift WGS84 -> Voirol 1875 (Algeria EPSG:1195: Voirol->WGS84 is +73, +247, -227 -> inverse)
  const xClk = xWgs + 73;
  const yClk = yWgs + 247;
  const zClk = zWgs - 227;

  // 3. ECEF -> Clarke 1880 geodetic lat/lon
  const p = Math.hypot(xClk, yClk);
  const lonClk = Math.atan2(yClk, xClk);
  let latClk = Math.atan2(zClk, p * (1 - CLARKE_E2));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(latClk);
    const nClk = CLARKE_A / Math.sqrt(1 - CLARKE_E2 * s * s);
    const hClk = p / Math.cos(latClk) - nClk;
    latClk = Math.atan2(zClk, p * (1 - (CLARKE_E2 * nClk) / (nClk + hClk)));
  }

  // 4. Lambert Conic Conformal (1SP) Voirol 1875 parameters
  // Nord Algérie (EPSG:3055): lat0=36°N, lon0=2.7°E (3 gr E Paris), k0=0.999625544, FE=500000, FN=300000
  // Sud Algérie (EPSG:3056): lat0=33.3°N, lon0=2.7°E, k0=0.999625769, FE=500000, FN=300000
  const lat0 = (zone === 'NORD' ? 36.0 : 33.3) * D2R;
  const lon0 = 2.7 * D2R;
  const k0 = zone === 'NORD' ? 0.999625544 : 0.999625769;
  const e = Math.sqrt(CLARKE_E2);

  const isometricLat = (phi: number) =>
    Math.log(
      Math.tan(Math.PI / 4 + phi / 2) *
        Math.pow((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi)), e / 2)
    );

  const sin0 = Math.sin(lat0);
  const n0 = CLARKE_A / Math.sqrt(1 - CLARKE_E2 * sin0 * sin0);
  const r0 = (n0 * k0) / Math.tan(lat0);
  const l0 = isometricLat(lat0);
  const l = isometricLat(latClk);
  const r = r0 * Math.exp(-sin0 * (l - l0));
  const gamma = sin0 * (lonClk - lon0);

  const easting = 500000 + r * Math.sin(gamma);
  const northing = 300000 + r0 - r * Math.cos(gamma);

  return {
    easting: Number(easting.toFixed(4)),
    northing: Number(northing.toFixed(4)),
  };
}

export function projectGnssCoordinate(
  lat: number,
  lon: number,
  height: number,
  crs: GnssCrsId
): { easting: number; northing: number; elevation: number } {
  if (!isFinite(lat) || !isFinite(lon)) {
    return { easting: 0, northing: 0, elevation: 0 };
  }
  switch (crs) {
    case 'UTM_30N':
      return { ...wgs84ToUtm(lat, lon, 30), elevation: Number(height.toFixed(4)) };
    case 'UTM_31N':
      return { ...wgs84ToUtm(lat, lon, 31), elevation: Number(height.toFixed(4)) };
    case 'UTM_32N':
      return { ...wgs84ToUtm(lat, lon, 32), elevation: Number(height.toFixed(4)) };
    case 'EPSG:3055_NORD':
      return { ...wgs84ToVoirol1875(lat, lon, height, 'NORD'), elevation: Number(height.toFixed(4)) };
    case 'EPSG:3056_SUD':
      return { ...wgs84ToVoirol1875(lat, lon, height, 'SUD'), elevation: Number(height.toFixed(4)) };
    case 'WGS84':
    default:
      return {
        easting: Number(lon.toFixed(8)),
        northing: Number(lat.toFixed(8)),
        elevation: Number(height.toFixed(4)),
      };
  }
}

function parseEpochTimestampMs(dateStr: string, timeStr: string): number {
  const iso = `${dateStr.replace(/\//g, '-')}T${timeStr}Z`;
  const ms = Date.parse(iso);
  return isFinite(ms) ? ms : 0;
}

/**
 * Parse RTKLIB .pos text output into structured epochs (supports LLH and XYZ formats).
 */
export function parseRtklibPosFile(
  posContent: string,
  crs: GnssCrsId = 'EPSG:3055_NORD'
): {
  epochs: GnssSolutionEpoch[];
  headerMeta: Record<string, string>;
  coordFormat: 'llh' | 'xyz' | 'enu';
  warnings: string[];
} {
  const lines = posContent.split(/\r?\n/);
  const headerMeta: Record<string, string> = {};
  const warnings: string[] = [];
  const epochs: GnssSolutionEpoch[] = [];
  let coordFormat: 'llh' | 'xyz' | 'enu' = 'llh';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith('%')) {
      const body = line.slice(1).trim();
      const colonIdx = body.indexOf(':');
      if (colonIdx > 0) {
        const k = body.slice(0, colonIdx).trim();
        const v = body.slice(colonIdx + 1).trim();
        headerMeta[k] = v;
      }
      const lower = body.toLowerCase();
      if (lower.includes('x-ecef(m)')) coordFormat = 'xyz';
      else if (lower.includes('e-baseline(m)')) coordFormat = 'enu';
      else if (lower.includes('latitude(deg)')) coordFormat = 'llh';
      continue;
    }

    const parts = line.split(/\s+/);
    if (parts.length < 7) continue;

    // Standard RTKLIB format: YYYY/MM/DD HH:MM:SS.SSS col1 col2 col3 Q ns sdn sde sdu sdne sdeu sdun age ratio
    const dateStr = parts[0];
    const timeStr = parts[1];
    if (!/^\d{4}[/-]\d{2}[/-]\d{2}$/.test(dateStr)) continue;

    const c1 = parseFloat(parts[2]);
    const c2 = parseFloat(parts[3]);
    const c3 = parseFloat(parts[4]);
    const qRaw = parseInt(parts[5], 10);
    const ns = parseInt(parts[6], 10) || 0;
    const sdn = parseFloat(parts[7] || '0');
    const sde = parseFloat(parts[8] || '0');
    const sdu = parseFloat(parts[9] || '0');
    // parts[10..12] are covariance terms sdne, sdeu, sdun when 15 cols exist
    const age = parts.length >= 14 ? parseFloat(parts[13] || '0') : 0;
    const ratio = parts.length >= 15 ? parseFloat(parts[14] || '0') : 0;

    let lat = c1;
    let lon = c2;
    let height = c3;
    const flags: string[] = [];

    if (coordFormat === 'xyz') {
      const llh = ecefToWgs84(c1, c2, c3);
      if (llh) {
        lat = llh.lat;
        lon = llh.lon;
        height = llh.height;
      } else {
        lat = NaN;
        lon = NaN;
        height = NaN;
      }
    } else if (coordFormat === 'enu') {
      // Relative ENU baseline without ref pos — keep E/N/U directly
      flags.push('enu_baseline');
    }

    const q = (qRaw >= 1 && qRaw <= 6 ? qRaw : 5) as GnssSolutionQualityCode;
    const isCoordValid =
      isFinite(lat) &&
      isFinite(lon) &&
      isFinite(height) &&
      (coordFormat === 'enu' || (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)));

    if (!isCoordValid) flags.push('invalid_coordinate');

    const proj =
      coordFormat === 'enu'
        ? { easting: Number(c1.toFixed(4)), northing: Number(c2.toFixed(4)), elevation: Number(c3.toFixed(4)) }
        : isCoordValid
        ? projectGnssCoordinate(lat, lon, height, crs)
        : { easting: 0, northing: 0, elevation: 0 };

    const sdTot = Number(Math.hypot(isFinite(sdn) ? sdn : 0, isFinite(sde) ? sde : 0).toFixed(4));
    const idx = epochs.length + 1;

    epochs.push({
      pointId: `GNSS-${String(idx).padStart(4, '0')}`,
      timestamp: `${dateStr.replace(/\//g, '-')} ${timeStr}`,
      epochMs: parseEpochTimestampMs(dateStr, timeStr),
      latitude: isCoordValid ? Number(lat.toFixed(8)) : 0,
      longitude: isCoordValid ? Number(lon.toFixed(8)) : 0,
      height: isFinite(height) ? Number(height.toFixed(4)) : 0,
      easting: proj.easting,
      northing: proj.northing,
      elevation: proj.elevation,
      q,
      statusLabel: qCodeToStatusLabel(q),
      ns,
      sdn: isFinite(sdn) ? Number(sdn.toFixed(4)) : 0,
      sde: isFinite(sde) ? Number(sde.toFixed(4)) : 0,
      sdu: isFinite(sdu) ? Number(sdu.toFixed(4)) : 0,
      sdTot,
      age: isFinite(age) ? Number(age.toFixed(2)) : 0,
      ratio: isFinite(ratio) ? Number(ratio.toFixed(2)) : 0,
      isValid: isCoordValid,
      anomalyFlags: flags,
    });
  }

  if (epochs.length === 0) {
    warnings.push('لم يتم العثور على نقاط حل (Epochs) صالحة داخل ملف المخرجات.');
  }
  if (coordFormat === 'enu') {
    warnings.push('الملف بصيغة خط القاعدة النسبي ENU؛ الإحداثيات المعروضة نسبية للمحطة المرجعية.');
  }

  return { epochs, headerMeta, coordFormat, warnings };
}

export function reprojectGnssEpochs(epochs: GnssSolutionEpoch[], crs: GnssCrsId): GnssSolutionEpoch[] {
  return epochs.map((ep) => {
    if (!ep.isValid) return ep;
    const p = projectGnssCoordinate(ep.latitude, ep.longitude, ep.height, crs);
    return {
      ...ep,
      easting: p.easting,
      northing: p.northing,
      elevation: p.elevation,
    };
  });
}

export function exportGnssEpochsToCSV(epochs: GnssSolutionEpoch[], crs: GnssCrsId): string {
  const headers = [
    'POINT_ID',
    'TIMESTAMP_GPST',
    'LATITUDE_DEG',
    'LONGITUDE_DEG',
    'HEIGHT_ELLIPS_M',
    'EASTING_X_M',
    'NORTHING_Y_M',
    'ELEVATION_Z_M',
    'CRS',
    'Q_STATUS',
    'SOLUTION_LABEL',
    'SATELLITES_NS',
    'SD_HORIZ_M',
    'SD_VERT_M',
    'AGE_S',
    'AR_RATIO',
  ];
  const rows = epochs.map((e) =>
    [
      e.pointId,
      e.timestamp,
      e.latitude.toFixed(8),
      e.longitude.toFixed(8),
      e.height.toFixed(4),
      e.easting.toFixed(4),
      e.northing.toFixed(4),
      e.elevation.toFixed(4),
      crs,
      e.q,
      e.statusLabel,
      e.ns,
      e.sdTot.toFixed(4),
      e.sdu.toFixed(4),
      e.age.toFixed(2),
      e.ratio.toFixed(2),
    ].join(';')
  );
  return [headers.join(';'), ...rows].join('\n');
}

export function exportGnssEpochsToGeoJSON(epochs: GnssSolutionEpoch[], title = 'GNSS Solution'): string {
  const valid = epochs.filter((e) => e.isValid);
  const features: any[] = valid.map((e) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [e.longitude, e.latitude, e.height],
    },
    properties: {
      pointId: e.pointId,
      timestamp: e.timestamp,
      easting: e.easting,
      northing: e.northing,
      elevation: e.elevation,
      q: e.q,
      status: e.statusLabel,
      satellites: e.ns,
      sdHorizM: e.sdTot,
      sdVertM: e.sdu,
      age: e.age,
      ratio: e.ratio,
    },
  }));

  if (valid.length >= 2) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: valid.map((e) => [e.longitude, e.latitude, e.height]),
      },
      properties: { name: `${title} Track`, pointsCount: valid.length },
    });
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: title,
      features,
    },
    null,
    2
  );
}

export function exportGnssEpochsToDXF(epochs: GnssSolutionEpoch[]): string {
  const valid = epochs.filter((e) => e.isValid);
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  if (valid.length >= 2) {
    lines.push('0', 'POLYLINE', '8', 'GNSS_TRAJECTORY', '66', '1', '70', '0');
    for (const p of valid) {
      lines.push('0', 'VERTEX', '8', 'GNSS_TRAJECTORY', '10', p.easting.toFixed(4), '20', p.northing.toFixed(4), '30', p.elevation.toFixed(4));
    }
    lines.push('0', 'SEQEND');
  }

  for (const p of valid) {
    lines.push('0', 'POINT', '8', `GNSS_${p.statusLabel.toUpperCase()}`, '10', p.easting.toFixed(4), '20', p.northing.toFixed(4), '30', p.elevation.toFixed(4));
    lines.push('0', 'TEXT', '8', 'GNSS_LABELS', '10', (p.easting + 0.5).toFixed(4), '20', (p.northing + 0.5).toFixed(4), '30', p.elevation.toFixed(4), '40', '0.8', '1', `${p.pointId} (${p.statusLabel})`);
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

export function convertGnssEpochsToParcelPoints(
  epochs: GnssSolutionEpoch[],
  fixedOnly = false,
  maxPoints = 250
): GeoPoint[] {
  const pool = epochs.filter((e) => e.isValid && (!fixedOnly || e.q === 1));
  if (pool.length === 0) return [];
  const step = Math.max(1, Math.ceil(pool.length / maxPoints));
  const sampled: GeoPoint[] = [];
  for (let i = 0; i < pool.length; i += step) {
    const e = pool[i];
    sampled.push({
      id: `gnss_pt_${Date.now()}_${i}`,
      name: e.pointId,
      easting: e.easting,
      northing: e.northing,
      elevation: e.elevation,
      code: e.statusLabel.toUpperCase(),
      description: `GNSS ${e.timestamp} | Q=${e.q} (${e.statusLabel}) | NS=${e.ns} | SD=${e.sdTot}m`,
    });
  }
  return sampled;
}
