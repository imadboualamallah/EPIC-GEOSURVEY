/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pre-DEM Quality Control Engine for Topography Terrain Analysis.
 * Verifies:
 *  - metric CRS (meters, never lat/lon degrees)
 *  - missing Z values
 *  - invalid coordinates
 *  - duplicate XY points (within 1 cm tolerance)
 *  - minimum number of unique valid points (>= 3)
 *  - 2D point distribution (blocks collinear / 1D line surveys)
 *  - interpolation extent & optional Boundary / AOI overlap & safe raster dimensions
 */

import type {
  GnssCrsId,
  TerrainQualityCheckItem,
  TerrainQualityControlReport,
  TerrainSurveyPoint,
} from '../../../types/index.ts';
import {
  computeConvexHull2D,
  isMetricGnssCrs,
  pointInPolygon2D,
  polygonArea2D,
} from './surveyPoints.ts';

export interface DeduplicatedTerrainVertex {
  x: number;
  y: number;
  z: number;
  pointId: string;
  mergedCount: number;
}

const DUPLICATE_XY_TOLERANCE_M = 0.01; // 1 cm XY coincidence threshold
export const MAX_DEM_CELLS = 260_000; // Safe browser cap (~510x510 cells)

export function deduplicateSurveyVertices(points: TerrainSurveyPoint[]): {
  vertices: DeduplicatedTerrainVertex[];
  duplicatePointsCount: number;
} {
  const valid = points.filter(
    (p) =>
      p.isValid &&
      Number.isFinite(p.easting) &&
      Number.isFinite(p.northing) &&
      Number.isFinite(p.elevation)
  );

  // Spatial bucket hash at 1 cm cell resolution for fast deterministic dedup
  const buckets = new Map<string, { sumX: number; sumY: number; sumZ: number; count: number; bestQ: number; pointId: string }>();

  for (const p of valid) {
    const gx = Math.round(p.easting / DUPLICATE_XY_TOLERANCE_M);
    const gy = Math.round(p.northing / DUPLICATE_XY_TOLERANCE_M);
    const key = `${gx}:${gy}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        sumX: p.easting,
        sumY: p.northing,
        sumZ: p.elevation,
        count: 1,
        bestQ: p.quality,
        pointId: p.pointId,
      });
    } else {
      existing.count += 1;
      // Prefer Fix (Q=1) elevations over lower-quality duplicates; average if same quality tier
      if (p.quality < existing.bestQ) {
        existing.sumX = p.easting;
        existing.sumY = p.northing;
        existing.sumZ = p.elevation;
        existing.bestQ = p.quality;
        existing.pointId = p.pointId;
      } else if (p.quality === existing.bestQ) {
        existing.sumX += p.easting;
        existing.sumY += p.northing;
        existing.sumZ += p.elevation;
      }
    }
  }

  const vertices: DeduplicatedTerrainVertex[] = [];
  let duplicatePointsCount = 0;

  for (const b of buckets.values()) {
    if (b.count > 1) duplicatePointsCount += b.count - 1;
    // Note: if higher quality point replaced lower quality, count may be >1 while sum only started at replacement; handle cleanly:
    // Recompute accurately if replaced: let's keep a cleaner group list
  }

  // Exact group-based dedup for exact mean Z of best quality tier
  const groups = new Map<string, TerrainSurveyPoint[]>();
  for (const p of valid) {
    const gx = Math.round(p.easting / DUPLICATE_XY_TOLERANCE_M);
    const gy = Math.round(p.northing / DUPLICATE_XY_TOLERANCE_M);
    const key = `${gx}:${gy}`;
    const arr = groups.get(key);
    if (arr) arr.push(p);
    else groups.set(key, [p]);
  }

  vertices.length = 0;
  duplicatePointsCount = 0;

  for (const arr of groups.values()) {
    if (arr.length > 1) duplicatePointsCount += arr.length - 1;
    const minQ = Math.min(...arr.map((p) => p.quality));
    const bestTier = arr.filter((p) => p.quality === minQ);
    const n = bestTier.length;
    vertices.push({
      x: bestTier.reduce((s, p) => s + p.easting, 0) / n,
      y: bestTier.reduce((s, p) => s + p.northing, 0) / n,
      z: bestTier.reduce((s, p) => s + p.elevation, 0) / n,
      pointId: bestTier[0].pointId,
      mergedCount: arr.length,
    });
  }

  return { vertices, duplicatePointsCount };
}

/**
 * Evaluates all Quality Control gates prior to surface & DEM generation.
 */
export function validateTerrainSurveyPoints(
  points: TerrainSurveyPoint[],
  crs: GnssCrsId,
  options?: {
    boundaryPolygon?: [number, number][] | null;
    cellSizeM?: number;
  }
): TerrainQualityControlReport {
  const cellSizeM = options?.cellSizeM && options.cellSizeM > 0 ? options.cellSizeM : 1;
  const boundary = options?.boundaryPolygon && options.boundaryPolygon.length >= 3 ? options.boundaryPolygon : null;

  const totalInputPoints = points.length;
  let missingZCount = 0;
  let invalidCoordCount = 0;
  const validPointsList: TerrainSurveyPoint[] = [];

  for (const p of points) {
    const xyOk = Number.isFinite(p.easting) && Number.isFinite(p.northing) && !(p.easting === 0 && p.northing === 0);
    const zOk = Number.isFinite(p.elevation);
    if (!xyOk) invalidCoordCount += 1;
    else if (!zOk) missingZCount += 1;
    else if (p.isValid) validPointsList.push(p);
    else invalidCoordCount += 1;
  }

  const { vertices, duplicatePointsCount } = deduplicateSurveyVertices(validPointsList);
  const uniquePoints = vertices.length;
  const isMetricCrs = isMetricGnssCrs(crs);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }

  const extentWidthM = uniquePoints > 0 ? Number((maxX - minX).toFixed(3)) : 0;
  const extentHeightM = uniquePoints > 0 ? Number((maxY - minY).toFixed(3)) : 0;
  const convexHull = computeConvexHull2D(vertices);
  const convexHullAreaM2 = Number(polygonArea2D(convexHull).toFixed(3));

  // Collinearity / 2D spread check via 2D covariance eigenvalues + convex hull area
  let isCollinear = false;
  if (uniquePoints >= 3) {
    const mx = vertices.reduce((s, v) => s + v.x, 0) / uniquePoints;
    const my = vertices.reduce((s, v) => s + v.y, 0) / uniquePoints;
    let cxx = 0;
    let cyy = 0;
    let cxy = 0;
    for (const v of vertices) {
      const dx = v.x - mx;
      const dy = v.y - my;
      cxx += dx * dx;
      cyy += dy * dy;
      cxy += dx * dy;
    }
    cxx /= uniquePoints;
    cyy /= uniquePoints;
    cxy /= uniquePoints;
    const trace = cxx + cyy;
    const det = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, trace * trace - 4 * det));
    const lambdaMax = (trace + disc) / 2;
    const lambdaMin = Math.max(0, (trace - disc) / 2);
    const minorSpreadRatio = lambdaMax > 0 ? Math.sqrt(lambdaMin / lambdaMax) : 0;

    if (convexHullAreaM2 < 0.25 || minorSpreadRatio < 0.015) {
      isCollinear = true;
    }
  } else if (uniquePoints > 0) {
    isCollinear = true;
  }

  const pointsInsideBoundaryCount = boundary
    ? vertices.filter((v) => pointInPolygon2D(v.x, v.y, boundary)).length
    : uniquePoints;

  // Grid cell size & extent check
  let effMinX = minX;
  let effMaxX = maxX;
  let effMinY = minY;
  let effMaxY = maxY;
  if (boundary) {
    const bXs = boundary.map((p) => p[0]);
    const bYs = boundary.map((p) => p[1]);
    effMinX = Math.max(minX, Math.min(...bXs));
    effMaxX = Math.min(maxX, Math.max(...bXs));
    effMinY = Math.max(minY, Math.min(...bYs));
    effMaxY = Math.min(maxY, Math.max(...bYs));
  }
  const effW = Math.max(0, effMaxX - effMinX);
  const effH = Math.max(0, effMaxY - effMinY);
  const estCols = cellSizeM > 0 ? Math.ceil(effW / cellSizeM) : 0;
  const estRows = cellSizeM > 0 ? Math.ceil(effH / cellSizeM) : 0;
  const estTotalCells = estCols * estRows;
  const recommendedMinCellSizeM =
    effW * effH > 0 ? Number(Math.max(0.25, Math.sqrt((effW * effH) / MAX_DEM_CELLS)).toFixed(2)) : 1;

  const checks: TerrainQualityCheckItem[] = [];
  const blockingReasonsAr: string[] = [];
  const blockingReasonsFr: string[] = [];
  const warningsAr: string[] = [];
  const warningsFr: string[] = [];

  // 1. CRS check
  if (!isMetricCrs) {
    const ar = 'النظام المرجعي الحالي (WGS84 Lat/Lon) بالدرجات وليس بالمتر. اختر إسقاطاً مترياً (Voirol 1875 أو UTM).';
    const fr = 'Le CRS actuel (WGS84 Lat/Lon) est en degrés. Sélectionnez une projection métrique (Voirol 1875 ou UTM).';
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'crs',
      labelAr: 'نظام الإحداثيات (CRS)',
      labelFr: 'Système de coordonnées (CRS)',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else {
    checks.push({
      id: 'crs',
      labelAr: 'نظام الإحداثيات (CRS)',
      labelFr: 'Système de coordonnées (CRS)',
      status: 'pass',
      detailAr: `نظام متري صالح (${crs})`,
      detailFr: `Projection métrique valide (${crs})`,
    });
  }

  // 2. Minimum valid points check
  if (uniquePoints < 3) {
    const ar = `عدد النقاط الفريدة الصالحة (${uniquePoints}) أقل من الحد الأدنى المطلوب (3 نقاط على الأقل).`;
    const fr = `Nombre de points valides uniques (${uniquePoints}) insuffisant (minimum 3 points requis).`;
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'min_points',
      labelAr: 'الحد الأدنى للنقاط الصالحة',
      labelFr: 'Nombre minimum de points',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else {
    checks.push({
      id: 'min_points',
      labelAr: 'الحد الأدنى للنقاط الصالحة',
      labelFr: 'Nombre minimum de points',
      status: 'pass',
      detailAr: `${uniquePoints} نقطة فريدة صالحة من أصل ${totalInputPoints}`,
      detailFr: `${uniquePoints} points uniques valides sur ${totalInputPoints}`,
    });
  }

  // 3. Invalid coordinates & missing Z
  if (invalidCoordCount > 0 || missingZCount > 0) {
    const ar = `تم استبعاد ${invalidCoordCount} نقطة بإحداثيات غير صالحة و ${missingZCount} نقطة بدون منسوب Z.`;
    const fr = `${invalidCoordCount} coordonnées invalides et ${missingZCount} points sans altitude Z exclus.`;
    warningsAr.push(ar);
    warningsFr.push(fr);
    checks.push({
      id: 'coords_z',
      labelAr: 'سلامة الإحداثيات والمنسوب Z',
      labelFr: 'Validité XY & Altitude Z',
      status: 'warn',
      detailAr: ar,
      detailFr: fr,
    });
  } else {
    checks.push({
      id: 'coords_z',
      labelAr: 'سلامة الإحداثيات والمنسوب Z',
      labelFr: 'Validité XY & Altitude Z',
      status: 'pass',
      detailAr: 'جميع النقاط تملك إحداثيات XY ومنسوب Z صالحاً',
      detailFr: 'Tous les points ont des coordonnées XY et Z valides',
    });
  }

  // 4. Duplicate points
  if (duplicatePointsCount > 0) {
    const ar = `رُصدت ${duplicatePointsCount} نقطة مكررة مكانياً (ضمن < 1 سم) وتم دمجها بأعلى جودة.`;
    const fr = `${duplicatePointsCount} doublons spatiaux (< 1 cm) fusionnés selon la meilleure qualité.`;
    warningsAr.push(ar);
    warningsFr.push(fr);
    checks.push({
      id: 'duplicates',
      labelAr: 'النقاط المكررة (Duplicates)',
      labelFr: 'Points dupliqués',
      status: 'warn',
      detailAr: ar,
      detailFr: fr,
    });
  } else {
    checks.push({
      id: 'duplicates',
      labelAr: 'النقاط المكررة (Duplicates)',
      labelFr: 'Points dupliqués',
      status: 'pass',
      detailAr: 'لا توجد نقاط متطابقة مكانياً',
      detailFr: 'Aucun doublon spatial détecté',
    });
  }

  // 5. Point distribution / collinearity
  if (uniquePoints >= 3 && isCollinear) {
    const ar = 'توزيع النقاط خطي (على استقامة واحدة تقريباً)؛ لا يمكن بناء سطح تضاريس ثنائي الأبعاد أو مثلثات TIN صالحة.';
    const fr = 'Points colinéaires (alignés sur une droite) ; impossible de construire une surface MNT 2D valide.';
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'distribution',
      labelAr: 'توزيع النقاط الهندسي (2D Distribution)',
      labelFr: 'Distribution spatiale 2D',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else if (uniquePoints >= 3) {
    checks.push({
      id: 'distribution',
      labelAr: 'توزيع النقاط الهندسي (2D Distribution)',
      labelFr: 'Distribution spatiale 2D',
      status: 'pass',
      detailAr: `مساحة الغلاف المحدب: ${convexHullAreaM2.toLocaleString()} م² (${extentWidthM.toFixed(1)}×${extentHeightM.toFixed(1)} م)`,
      detailFr: `Enveloppe convexe : ${convexHullAreaM2.toLocaleString()} m² (${extentWidthM.toFixed(1)}×${extentHeightM.toFixed(1)} m)`,
    });
  }

  // 6. Interpolation extent & Boundary / Cell size
  if (boundary && effW <= 0 && effH <= 0) {
    const ar = 'حدود منطقة الدراسة (AOI) لا تتقاطع مع نطاق نقاط الرفع الميداني.';
    const fr = 'Le polygone AOI ne chevauche pas l’étendue des points levés.';
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'extent',
      labelAr: 'نطاق الاستيفاء والحدود (AOI)',
      labelFr: 'Étendue d’interpolation & AOI',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else if (boundary && pointsInsideBoundaryCount < 3) {
    const ar = `عدد النقاط داخل Boundary / AOI هو ${pointsInsideBoundaryCount} فقط (مطلوب ≥ 3 نقاط داخل النطاق).`;
    const fr = `Seulement ${pointsInsideBoundaryCount} points à l’intérieur de l’AOI (minimum 3 requis).`;
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'extent',
      labelAr: 'نطاق الاستيفاء والحدود (AOI)',
      labelFr: 'Étendue d’interpolation & AOI',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else if (estTotalCells > MAX_DEM_CELLS) {
    const ar = `دقة الخلية (${cellSizeM} م) تنتج ${estTotalCells.toLocaleString()} خلية وتجاوزت الحد الآمن (${MAX_DEM_CELLS.toLocaleString()}). اختر حجماً ≥ ${recommendedMinCellSizeM} م.`;
    const fr = `La taille de cellule (${cellSizeM} m) génère ${estTotalCells.toLocaleString()} cellules (> max ${MAX_DEM_CELLS.toLocaleString()}). Utilisez ≥ ${recommendedMinCellSizeM} m.`;
    blockingReasonsAr.push(ar);
    blockingReasonsFr.push(fr);
    checks.push({
      id: 'extent',
      labelAr: 'نطاق الاستيفاء وحجم الخلية',
      labelFr: 'Étendue & Taille de cellule',
      status: 'fail',
      detailAr: ar,
      detailFr: fr,
    });
  } else {
    checks.push({
      id: 'extent',
      labelAr: 'نطاق الاستيفاء والحدود',
      labelFr: 'Étendue d’interpolation',
      status: 'pass',
      detailAr: `الشبكة التقديرية ${estCols}×${estRows} خلية بدقة ${cellSizeM} م (بدون استقراء خارج النقاط)`,
      detailFr: `Grille estimée ${estCols}×${estRows} à ${cellSizeM} m (sans extrapolation)`,
    });
  }

  const canGenerateDem = blockingReasonsAr.length === 0;
  const verdict: TerrainQualityControlReport['verdict'] = !canGenerateDem
    ? 'FAIL'
    : warningsAr.length > 0
    ? 'WARN'
    : 'PASS';

  return {
    canGenerateDem,
    verdict,
    totalInputPoints,
    validPoints: validPointsList.length,
    uniquePoints,
    duplicatePointsCount,
    missingZCount,
    invalidCoordCount,
    crs,
    isMetricCrs,
    extentWidthM,
    extentHeightM,
    convexHullAreaM2,
    isCollinear,
    pointsInsideBoundaryCount,
    recommendedMinCellSizeM,
    checks,
    blockingReasonsAr,
    blockingReasonsFr,
    warningsAr,
    warningsFr,
  };
}
