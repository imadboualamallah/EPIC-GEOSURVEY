/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Marching Squares Contour Extraction Engine from DEM Raster.
 * Supports intervals 0.25 / 0.5 / 1 / 2 / 5 / 10 m, handles NODATA cells cleanly,
 * classifies Major vs Minor contours, and chains segments into continuous polylines.
 */

import type {
  ContourGenerationResult,
  ContourIntervalOption,
  ContourLineFeature,
  DemRaster,
} from '../../../types/index.ts';

interface Segment2D {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export function defaultMajorContourInterval(intervalM: number): number {
  if (intervalM <= 0.25) return 1;
  if (intervalM <= 0.5) return 2.5;
  if (intervalM <= 1) return 5;
  if (intervalM <= 2) return 10;
  if (intervalM <= 5) return 25;
  return 50;
}

function isMultipleOf(value: number, step: number): boolean {
  if (step <= 0) return false;
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-4;
}

function interpEdge(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  level: number
): [number, number] {
  const dz = z2 - z1;
  if (Math.abs(dz) < 1e-12) return [(x1 + x2) / 2, (y1 + y2) / 2];
  const t = Math.max(0, Math.min(1, (level - z1) / dz));
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

/**
 * Chains unordered 2D line segments into continuous polylines using spatial endpoint keys.
 */
function chainSegments(segments: Segment2D[]): [number, number][][] {
  if (segments.length === 0) return [];
  const keyOf = (x: number, y: number) => `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;

  const adj = new Map<string, number[]>();
  const addAdj = (k: string, segIdx: number) => {
    const arr = adj.get(k);
    if (arr) arr.push(segIdx);
    else adj.set(k, [segIdx]);
  };

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    addAdj(keyOf(s.ax, s.ay), i);
    addAdj(keyOf(s.bx, s.by), i);
  }

  const used = new Uint8Array(segments.length);
  const polylines: [number, number][][] = [];

  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const seg = segments[startIdx];
    const line: [number, number][] = [
      [seg.ax, seg.ay],
      [seg.bx, seg.by],
    ];

    // Extend forward from tail
    while (true) {
      const tail = line[line.length - 1];
      const candidates = adj.get(keyOf(tail[0], tail[1])) || [];
      let nextIdx = -1;
      for (const ci of candidates) {
        if (!used[ci]) {
          nextIdx = ci;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const ns = segments[nextIdx];
      const tailKey = keyOf(tail[0], tail[1]);
      if (keyOf(ns.ax, ns.ay) === tailKey) {
        line.push([ns.bx, ns.by]);
      } else {
        line.push([ns.ax, ns.ay]);
      }
    }

    // Extend backward from head
    while (true) {
      const head = line[0];
      const candidates = adj.get(keyOf(head[0], head[1])) || [];
      let prevIdx = -1;
      for (const ci of candidates) {
        if (!used[ci]) {
          prevIdx = ci;
          break;
        }
      }
      if (prevIdx === -1) break;
      used[prevIdx] = 1;
      const ps = segments[prevIdx];
      const headKey = keyOf(head[0], head[1]);
      if (keyOf(ps.bx, ps.by) === headKey) {
        line.unshift([ps.ax, ps.ay]);
      } else {
        line.unshift([ps.bx, ps.by]);
      }
    }

    if (line.length >= 2) {
      polylines.push(line);
    }
  }

  return polylines;
}

function polylineLengthM(pts: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return Number(len.toFixed(2));
}

export function generateContoursFromDem(
  dem: DemRaster,
  intervalM: ContourIntervalOption | number = 1,
  majorIntervalM?: number
): ContourGenerationResult {
  const step = intervalM > 0 ? intervalM : 1;
  const majorStep =
    majorIntervalM && majorIntervalM >= step
      ? majorIntervalM
      : defaultMajorContourInterval(step);

  const startLevel = Math.ceil(dem.minElevationM / step) * step;
  const endLevel = Math.floor(dem.maxElevationM / step) * step;

  const contours: ContourLineFeature[] = [];
  let majorCount = 0;
  let minorCount = 0;

  // Guard maximum contour levels in case of huge noise spikes
  const levelCount = Math.min(400, Math.max(0, Math.floor((endLevel - startLevel) / step) + 1));

  for (let li = 0; li < levelCount; li++) {
    const level = Number((startLevel + li * step).toFixed(4));
    if (level <= dem.minElevationM + 1e-6 || level >= dem.maxElevationM - 1e-6) {
      // Allow exact interior levels; skip degenerate single-point extrema
      if (level < dem.minElevationM || level > dem.maxElevationM) continue;
    }

    const segments: Segment2D[] = [];

    // Iterate over 2x2 cell-center quads (r, c) -> (r+1, c+1)
    for (let r = 0; r < dem.rows - 1; r++) {
      const y0 = dem.minY + (r + 0.5) * dem.cellSizeM;
      const y1 = dem.minY + (r + 1.5) * dem.cellSizeM;
      for (let c = 0; c < dem.cols - 1; c++) {
        const zBL = dem.values[r * dem.cols + c];
        const zBR = dem.values[r * dem.cols + (c + 1)];
        const zTR = dem.values[(r + 1) * dem.cols + (c + 1)];
        const zTL = dem.values[(r + 1) * dem.cols + c];

        // Skip any quad touching NODATA so contours never wrap around boundary artificially
        if (
          !Number.isFinite(zBL) ||
          !Number.isFinite(zBR) ||
          !Number.isFinite(zTR) ||
          !Number.isFinite(zTL)
        ) {
          continue;
        }

        const x0 = dem.minX + (c + 0.5) * dem.cellSizeM;
        const x1 = dem.minX + (c + 1.5) * dem.cellSizeM;

        // Bitmask: BL=1, BR=2, TR=4, TL=8
        const b0 = zBL >= level ? 1 : 0;
        const b1 = zBR >= level ? 2 : 0;
        const b2 = zTR >= level ? 4 : 0;
        const b3 = zTL >= level ? 8 : 0;
        const code = b0 | b1 | b2 | b3;
        if (code === 0 || code === 15) continue;

        // Edges: 0=bottom(BL-BR), 1=right(BR-TR), 2=top(TR-TL), 3=left(TL-BL)
        const edgePt = (edge: number): [number, number] => {
          switch (edge) {
            case 0:
              return interpEdge(x0, y0, zBL, x1, y0, zBR, level);
            case 1:
              return interpEdge(x1, y0, zBR, x1, y1, zTR, level);
            case 2:
              return interpEdge(x1, y1, zTR, x0, y1, zTL, level);
            case 3:
            default:
              return interpEdge(x0, y1, zTL, x0, y0, zBL, level);
          }
        };

        const addSeg = (eA: number, eB: number) => {
          const pA = edgePt(eA);
          const pB = edgePt(eB);
          if (Math.hypot(pA[0] - pB[0], pA[1] - pB[1]) > 1e-6) {
            segments.push({ ax: pA[0], ay: pA[1], bx: pB[0], by: pB[1] });
          }
        };

        switch (code) {
          case 1:
          case 14:
            addSeg(3, 0);
            break;
          case 2:
          case 13:
            addSeg(0, 1);
            break;
          case 3:
          case 12:
            addSeg(3, 1);
            break;
          case 4:
          case 11:
            addSeg(1, 2);
            break;
          case 5: {
            const centerZ = (zBL + zBR + zTR + zTL) / 4;
            if (centerZ >= level) {
              addSeg(3, 2);
              addSeg(0, 1);
            } else {
              addSeg(3, 0);
              addSeg(1, 2);
            }
            break;
          }
          case 6:
          case 9:
            addSeg(0, 2);
            break;
          case 7:
          case 8:
            addSeg(3, 2);
            break;
          case 10: {
            const centerZ = (zBL + zBR + zTR + zTL) / 4;
            if (centerZ >= level) {
              addSeg(3, 0);
              addSeg(1, 2);
            } else {
              addSeg(3, 2);
              addSeg(0, 1);
            }
            break;
          }
        }
      }
    }

    const polylines = chainSegments(segments);
    const contourType: 'major' | 'minor' = isMultipleOf(level, majorStep) ? 'major' : 'minor';

    for (let pi = 0; pi < polylines.length; pi++) {
      const poly = polylines[pi];
      const lengthM = polylineLengthM(poly);
      if (lengthM <= 0) continue;
      if (contourType === 'major') majorCount += 1;
      else minorCount += 1;

      contours.push({
        id: `cnt_${level}_${pi}`,
        elevation: level,
        contourType,
        geometry: poly.map(([px, py]) => [Number(px.toFixed(4)), Number(py.toFixed(4))]),
        lengthM,
        sourceDemId: dem.id,
      });
    }
  }

  return {
    intervalM: step,
    majorIntervalM: majorStep,
    sourceDemId: dem.id,
    contours,
    majorCount,
    minorCount,
    minElevationM: dem.minElevationM,
    maxElevationM: dem.maxElevationM,
  };
}
