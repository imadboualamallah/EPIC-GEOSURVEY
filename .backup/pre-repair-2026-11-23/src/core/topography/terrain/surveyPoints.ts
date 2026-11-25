/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Converts RTKLIB GNSS Solution Epochs into Terrain Survey Points with
 * transparent height source tracking and NO automatic vertical/geoid corrections.
 */

import type {
  GnssCrsId,
  GnssSolutionEpoch,
  TerrainHeightSource,
  TerrainSurveyFilterMode,
  TerrainSurveyPoint,
  TerrainVerticalConfig,
} from '../../../types/index.ts';
import { reprojectGnssEpochs } from '../gnss/solutionParser.ts';

export const DEFAULT_VERTICAL_CONFIG: TerrainVerticalConfig = {
  mode: 'none',
  offsetM: 0,
  geoidUndulationN: 0,
};

export function isMetricGnssCrs(crs: GnssCrsId): boolean {
  return crs !== 'WGS84';
}

export function gnssCrsToEpsgCode(crs: GnssCrsId): number | null {
  switch (crs) {
    case 'EPSG:3055_NORD':
      return 3055;
    case 'EPSG:3056_SUD':
      return 3056;
    case 'UTM_30N':
      return 32630;
    case 'UTM_31N':
      return 32631;
    case 'UTM_32N':
      return 32632;
    case 'WGS84':
      return 4326;
    default:
      return null;
  }
}

export function gnssCrsLabel(crs: GnssCrsId): string {
  switch (crs) {
    case 'EPSG:3055_NORD':
      return 'Voirol 1875 / Nord Algérie (EPSG:3055)';
    case 'EPSG:3056_SUD':
      return 'Voirol 1875 / Sud Algérie (EPSG:3056)';
    case 'UTM_30N':
      return 'WGS 84 / UTM Zone 30N (EPSG:32630)';
    case 'UTM_31N':
      return 'WGS 84 / UTM Zone 31N (EPSG:32631)';
    case 'UTM_32N':
      return 'WGS 84 / UTM Zone 32N (EPSG:32632)';
    case 'WGS84':
      return 'WGS 84 Geographic Degrees (EPSG:4326)';
    default:
      return crs;
  }
}

export function computeEffectiveElevation(
  rawHeightM: number,
  verticalConfig: TerrainVerticalConfig = DEFAULT_VERTICAL_CONFIG
): { elevation: number; heightSource: TerrainHeightSource } {
  if (!Number.isFinite(rawHeightM)) {
    return { elevation: NaN, heightSource: 'RTKLIB_POS_Height_AsIs' };
  }
  if (verticalConfig.mode === 'constant_offset') {
    const shift = Number.isFinite(verticalConfig.offsetM) ? verticalConfig.offsetM : 0;
    return {
      elevation: Number((rawHeightM + shift).toFixed(4)),
      heightSource: 'RTKLIB_POS_With_Explicit_Offset',
    };
  }
  if (verticalConfig.mode === 'geoid_n') {
    const nVal = Number.isFinite(verticalConfig.geoidUndulationN) ? verticalConfig.geoidUndulationN : 0;
    // Orthometric height H = h_ellipsoidal - N
    return {
      elevation: Number((rawHeightM - nVal).toFixed(4)),
      heightSource: 'RTKLIB_POS_With_Explicit_Geoid_N',
    };
  }
  // Strictly untouched raw POS height by default
  return {
    elevation: Number(rawHeightM.toFixed(4)),
    heightSource: 'RTKLIB_POS_Height_AsIs',
  };
}

/**
 * Builds TerrainSurveyPoint[] directly from RTKLIB GNSS epochs in the requested CRS.
 * Never applies automatic geoid or vertical shift unless explicitly configured by the user.
 */
export function buildSurveyPointsFromGnssEpochs(
  epochs: GnssSolutionEpoch[],
  crs: GnssCrsId,
  options?: {
    filterMode?: TerrainSurveyFilterMode;
    verticalConfig?: TerrainVerticalConfig;
  }
): TerrainSurveyPoint[] {
  const filterMode: TerrainSurveyFilterMode = options?.filterMode || 'all_valid';
  const verticalConfig: TerrainVerticalConfig = options?.verticalConfig || DEFAULT_VERTICAL_CONFIG;

  const projected = reprojectGnssEpochs(epochs, crs);
  const points: TerrainSurveyPoint[] = [];

  for (let i = 0; i < projected.length; i++) {
    const ep = projected[i];
    if (filterMode === 'fix_only' && ep.q !== 1) continue;
    if (filterMode === 'fix_and_float' && ep.q !== 1 && ep.q !== 2) continue;

    const hasValidXY =
      ep.isValid &&
      Number.isFinite(ep.easting) &&
      Number.isFinite(ep.northing) &&
      !(ep.easting === 0 && ep.northing === 0);
    const hasValidZ = Number.isFinite(ep.height);

    let invalidReason: string | undefined;
    if (!ep.isValid || !hasValidXY) invalidReason = 'invalid_coordinates';
    else if (!hasValidZ) invalidReason = 'missing_z';

    const { elevation, heightSource } = computeEffectiveElevation(ep.height, verticalConfig);

    points.push({
      id: `${ep.pointId}_${i}`,
      pointId: ep.pointId,
      easting: ep.easting,
      northing: ep.northing,
      height: ep.height,
      elevation: Number.isFinite(elevation) ? elevation : NaN,
      heightSource,
      latitude: ep.latitude,
      longitude: ep.longitude,
      quality: ep.q,
      status: ep.statusLabel,
      timestamp: ep.timestamp,
      sdHorizM: ep.sdTot,
      sdVertM: ep.sdu,
      satellites: ep.ns,
      ratio: ep.ratio,
      isValid: hasValidXY && hasValidZ && Number.isFinite(elevation),
      invalidReason,
    });
  }

  return points;
}

/**
 * Andrew's Monotone Chain 2D Convex Hull in Easting/Northing meters.
 * Returns closed ring (last point != first point; callers close as needed).
 */
export function computeConvexHull2D(pts: Array<{ x: number; y: number }>): [number, number][] {
  if (pts.length === 0) return [];
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  if (sorted.length <= 2) return sorted.map((p) => [p.x, p.y]);

  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Array<{ x: number; y: number }> = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Array<{ x: number; y: number }> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper].map((p) => [p.x, p.y]);
}

export function polygonArea2D(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

export function pointInPolygon2D(x: number, y: number, ring: [number, number][]): boolean {
  if (ring.length < 3) return false;
  // Also treat boundary vertices/edges within tiny epsilon as inside
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];

    // Edge distance check (1e-6 m tolerance)
    const dx = xj - xi;
    const dy = yj - yi;
    const lenSq = dx * dx + dy * dy;
    if (lenSq > 0) {
      const t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / lenSq));
      const px = xi + t * dx;
      const py = yi + t * dy;
      if (Math.hypot(x - px, y - py) <= 1e-6) return true;
    }

    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
