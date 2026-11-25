/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Digital Elevation Model (DEM) Raster Generator & Bilinear Sampler.
 * Strictly clips DEM cells to survey convex hull AND optional AOI boundary
 * (never extrapolates outside survey points or boundary).
 */

import type {
  DemRaster,
  GnssCrsId,
  TerrainInterpolationMethod,
  TerrainQualityControlReport,
  TerrainSurveyPoint,
  TinSurface,
} from '../../../types/index.ts';
import {
  computeConvexHull2D,
  gnssCrsToEpsgCode,
  pointInPolygon2D,
} from './surveyPoints.ts';
import {
  deduplicateSurveyVertices,
  validateTerrainSurveyPoints,
} from './qualityControl.ts';
import { buildDelaunayTin, interpolateTinElevation } from './tin.ts';
import { interpolateIdwElevation } from './idw.ts';

export interface GenerateDemOptions {
  points: TerrainSurveyPoint[];
  crs: GnssCrsId;
  method?: TerrainInterpolationMethod; // default 'TIN'
  cellSizeM?: number; // default 1.0
  boundaryPolygon?: [number, number][] | null;
  idwPower?: number;
}

export interface GenerateDemResult {
  ok: boolean;
  dem: DemRaster | null;
  tin: TinSurface | null;
  quality: TerrainQualityControlReport;
}

export function generateDemFromSurveyPoints(options: GenerateDemOptions): GenerateDemResult {
  const method: TerrainInterpolationMethod = options.method || 'TIN';
  const cellSizeM = options.cellSizeM && options.cellSizeM > 0 ? options.cellSizeM : 1;
  const boundary =
    options.boundaryPolygon && options.boundaryPolygon.length >= 3
      ? options.boundaryPolygon
      : null;

  const quality = validateTerrainSurveyPoints(options.points, options.crs, {
    boundaryPolygon: boundary,
    cellSizeM,
  });

  if (!quality.canGenerateDem) {
    return { ok: false, dem: null, tin: null, quality };
  }

  const validPoints = options.points.filter(
    (p) =>
      p.isValid &&
      Number.isFinite(p.easting) &&
      Number.isFinite(p.northing) &&
      Number.isFinite(p.elevation)
  );
  const { vertices } = deduplicateSurveyVertices(validPoints);
  const convexHull = computeConvexHull2D(vertices);
  const tin = buildDelaunayTin(vertices);

  // Determine clipped bounding box (survey convex hull ∩ boundary AOI if provided)
  const hullXs = convexHull.map((p) => p[0]);
  const hullYs = convexHull.map((p) => p[1]);
  let minX = Math.min(...hullXs);
  let maxX = Math.max(...hullXs);
  let minY = Math.min(...hullYs);
  let maxY = Math.max(...hullYs);

  if (boundary) {
    const bXs = boundary.map((p) => p[0]);
    const bYs = boundary.map((p) => p[1]);
    minX = Math.max(minX, Math.min(...bXs));
    maxX = Math.min(maxX, Math.max(...bXs));
    minY = Math.max(minY, Math.min(...bYs));
    maxY = Math.min(maxY, Math.max(...bYs));
  }

  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSizeM));
  const rows = Math.max(1, Math.ceil((maxY - minY) / cellSizeM));
  // Align maxX / maxY exactly to grid step
  const alignedMaxX = minX + cols * cellSizeM;
  const alignedMaxY = minY + rows * cellSizeM;

  const totalCellCount = cols * rows;
  const values = new Array<number>(totalCellCount).fill(NaN);

  let validCellCount = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;
  let sumElev = 0;

  for (let r = 0; r < rows; r++) {
    const cy = minY + (r + 0.5) * cellSizeM;
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * cellSizeM;

      // Strict containment inside BOTH convexHull AND optional boundary AOI
      if (!pointInPolygon2D(cx, cy, convexHull)) continue;
      if (boundary && !pointInPolygon2D(cx, cy, boundary)) continue;

      let z: number | null = null;
      if (method === 'TIN') {
        z = interpolateTinElevation(tin, cx, cy);
      } else {
        z = interpolateIdwElevation(vertices, cx, cy, {
          power: options.idwPower || 2,
          maxNeighbors: 16,
        });
      }

      if (z === null || !Number.isFinite(z)) continue;

      const idx = r * cols + c;
      values[idx] = z;
      validCellCount += 1;
      sumElev += z;
      if (z < minElev) minElev = z;
      if (z > maxElev) maxElev = z;
    }
  }

  if (validCellCount === 0) {
    const failedQc: TerrainQualityControlReport = {
      ...quality,
      canGenerateDem: false,
      verdict: 'FAIL',
      blockingReasonsAr: [
        ...quality.blockingReasonsAr,
        'لم تقع أي خلية صالحة داخل تقاطع نقاط الرفع والحدود (AOI) بهذه الدقة. جرّب تقليل حجم الخلية أو تعديل الحدود.',
      ],
      blockingReasonsFr: [
        ...quality.blockingReasonsFr,
        'Aucune cellule valide dans l’intersection points/AOI à cette résolution. Réduisez la taille de cellule ou ajustez l’AOI.',
      ],
    };
    return { ok: false, dem: null, tin, quality: failedQc };
  }

  const meanElev = sumElev / validCellCount;
  const dem: DemRaster = {
    id: `dem_${Date.now()}`,
    crs: options.crs,
    epsgCode: gnssCrsToEpsgCode(options.crs),
    method,
    cellSizeM,
    cols,
    rows,
    minX,
    minY,
    maxX: alignedMaxX,
    maxY: alignedMaxY,
    noDataValue: -9999,
    values,
    minElevationM: Number(minElev.toFixed(4)),
    maxElevationM: Number(maxElev.toFixed(4)),
    meanElevationM: Number(meanElev.toFixed(4)),
    reliefM: Number((maxElev - minElev).toFixed(4)),
    validCellCount,
    totalCellCount,
    coveredAreaM2: Number((validCellCount * cellSizeM * cellSizeM).toFixed(2)),
    sourcePointCount: vertices.length,
    convexHull,
    boundaryPolygon: boundary,
    quality,
    tin,
    createdAt: new Date().toISOString(),
  };

  return { ok: true, dem, tin, quality };
}

/**
 * Samples DEM elevation at arbitrary metric coordinate (easting, northing) using
 * bilinear interpolation over valid cell centers (falls back to nearest valid cell within 1 cell).
 * Returns null if outside valid DEM cells.
 */
export function sampleDemElevation(dem: DemRaster, easting: number, northing: number): number | null {
  if (
    easting < dem.minX ||
    easting > dem.maxX ||
    northing < dem.minY ||
    northing > dem.maxY
  ) {
    return null;
  }

  const fx = (easting - dem.minX) / dem.cellSizeM - 0.5;
  const fy = (northing - dem.minY) / dem.cellSizeM - 0.5;

  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy);
  const tx = fx - c0;
  const ty = fy - r0;

  const at = (r: number, c: number): number => {
    if (r < 0 || r >= dem.rows || c < 0 || c >= dem.cols) return NaN;
    return dem.values[r * dem.cols + c];
  };

  const z00 = at(r0, c0);
  const z10 = at(r0, c0 + 1);
  const z01 = at(r0 + 1, c0);
  const z11 = at(r0 + 1, c0 + 1);

  if (Number.isFinite(z00) && Number.isFinite(z10) && Number.isFinite(z01) && Number.isFinite(z11)) {
    const zBottom = z00 * (1 - tx) + z10 * tx;
    const zTop = z01 * (1 - tx) + z11 * tx;
    return zBottom * (1 - ty) + zTop * ty;
  }

  // Fallback to exact cell containing (easting, northing)
  const nc = Math.max(0, Math.min(dem.cols - 1, Math.floor((easting - dem.minX) / dem.cellSizeM)));
  const nr = Math.max(0, Math.min(dem.rows - 1, Math.floor((northing - dem.minY) / dem.cellSizeM)));
  const nearest = at(nr, nc);
  return Number.isFinite(nearest) ? nearest : null;
}
