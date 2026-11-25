/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure-TypeScript port of EPIC Lab geo.js + computational geometry helpers
 * (projections, spatial hash index, Mercator-aligned 100/250/500m grid,
 * self-intersection detection/repair, and polygon intersection/clipping).
 */

const EARTH_RADIUS_M = 6378137;
const D2R = Math.PI / 180;

export function toMerc(lon: number, lat: number): [number, number] {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  return [
    EARTH_RADIUS_M * lon * D2R,
    EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + (clampedLat * D2R) / 2)),
  ];
}

export function fromMerc(x: number, y: number): [number, number] {
  return [
    x / EARTH_RADIUS_M / D2R,
    (2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2) / D2R,
  ];
}

export interface LocalProjection {
  lon0: number;
  lat0: number;
  kx: number;
  ky: number;
  fwd: (lon: number, lat: number) => [number, number];
  inv: (x: number, y: number) => [number, number];
}

export function localProjection(lon0: number, lat0: number): LocalProjection {
  const kx = 111320 * Math.cos(lat0 * D2R);
  const ky = 110574;
  return {
    lon0,
    lat0,
    kx,
    ky,
    fwd: (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky],
    inv: (x, y) => [lon0 + x / kx, lat0 + y / ky],
  };
}

export function ringArea(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0, n = pts.length, j = n - 1; i < n; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a / 2);
}

export function ringPerimeter(pts: [number, number][]): number {
  let p = 0;
  for (let i = 1; i < pts.length; i++) {
    p += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return p;
}

export function ringCentroid(pts: [number, number][]): [number, number] {
  if (pts.length === 0) return [0, 0];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, n = pts.length, j = n - 1; i < n; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    a += f;
    cx += (pts[j][0] + pts[i][0]) * f;
    cy += (pts[j][1] + pts[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const m = pts.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
    return [m[0] / pts.length, m[1] / pts.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function bboxOfPoints(pts: [number, number][]): [number, number, number, number] {
  let a = Infinity;
  let b = Infinity;
  let c = -Infinity;
  let d = -Infinity;
  for (const p of pts) {
    if (p[0] < a) a = p[0];
    if (p[1] < b) b = p[1];
    if (p[0] > c) c = p[0];
    if (p[1] > d) d = p[1];
  }
  return [a, b, c, d];
}

export function bboxesIntersect(
  a: [number, number, number, number],
  b: [number, number, number, number]
): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function cleanRingCoords(ring: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const c of ring) {
    const p = out[out.length - 1];
    if (!p || p[0] !== c[0] || p[1] !== c[1]) {
      out.push([c[0], c[1]]);
    }
  }
  if (
    out.length > 0 &&
    (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])
  ) {
    out.push([out[0][0], out[0][1]]);
  }
  return out;
}

export function segmentsIntersect(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): [number, number] | null {
  const d1x = a2[0] - a1[0];
  const d1y = a2[1] - a1[1];
  const d2x = b2[0] - b1[0];
  const d2y = b2[1] - b1[1];
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((b1[0] - a1[0]) * d2y - (b1[1] - a1[1]) * d2x) / denom;
  const u = ((b1[0] - a1[0]) * d1y - (b1[1] - a1[1]) * d1x) / denom;
  if (t > 1e-7 && t < 1 - 1e-7 && u > 1e-7 && u < 1 - 1e-7) {
    return [a1[0] + t * d1x, a1[1] + t * d1y];
  }
  return null;
}

/**
 * True spatial intersection (intersects(AOI), NOT strict within(AOI)).
 * Handles polygons fully inside AOI, crossing AOI edges, or containing AOI vertices.
 */
export function polygonIntersectsRing(
  polyPts: [number, number][],
  polyBb: [number, number, number, number],
  aoiPts: [number, number][],
  aoiBb: [number, number, number, number]
): boolean {
  if (!bboxesIntersect(polyBb, aoiBb)) return false;
  if (polyPts.length < 3 || aoiPts.length < 3) return false;

  for (let i = 0; i < polyPts.length; i++) {
    if (pointInRing(polyPts[i][0], polyPts[i][1], aoiPts)) return true;
  }
  for (let j = 0; j < aoiPts.length; j++) {
    if (pointInRing(aoiPts[j][0], aoiPts[j][1], polyPts)) return true;
  }
  const cen = ringCentroid(polyPts);
  if (pointInRing(cen[0], cen[1], aoiPts)) return true;

  for (let i = 0; i < polyPts.length - 1; i++) {
    for (let j = 0; j < aoiPts.length - 1; j++) {
      if (segmentsIntersect(polyPts[i], polyPts[i + 1], aoiPts[j], aoiPts[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * True spatial intersection between a polyline and AOI polygon ring.
 */
export function polylineIntersectsRing(
  linePts: [number, number][],
  lineBb: [number, number, number, number],
  aoiPts: [number, number][],
  aoiBb: [number, number, number, number]
): boolean {
  if (!bboxesIntersect(lineBb, aoiBb)) return false;
  if (linePts.length < 2 || aoiPts.length < 3) return false;

  for (let i = 0; i < linePts.length; i++) {
    if (pointInRing(linePts[i][0], linePts[i][1], aoiPts)) return true;
  }
  for (let i = 0; i < linePts.length - 1; i++) {
    const mx = (linePts[i][0] + linePts[i + 1][0]) / 2;
    const my = (linePts[i][1] + linePts[i + 1][1]) / 2;
    if (pointInRing(mx, my, aoiPts)) return true;
    for (let j = 0; j < aoiPts.length - 1; j++) {
      if (segmentsIntersect(linePts[i], linePts[i + 1], aoiPts[j], aoiPts[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

export function hasSelfIntersection(ring: [number, number][]): boolean {
  const n = ring.length - 1;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(ring[i], ring[i + 1], ring[j], ring[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Simple bowtie/self-intersection repair: splits at the first crossing and retains the larger simple loop.
 */
export function repairSelfIntersectingRing(ring: [number, number][]): [number, number][] | null {
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const cross = segmentsIntersect(ring[i], ring[i + 1], ring[j], ring[j + 1]);
      if (cross) {
        const loop1 = cleanRingCoords([cross, ...ring.slice(i + 1, j + 1), cross]);
        const loop2 = cleanRingCoords([
          ...ring.slice(0, i + 1),
          cross,
          ...ring.slice(j + 1),
        ]);
        const a1 = loop1.length >= 4 ? ringArea(loop1) : 0;
        const a2 = loop2.length >= 4 ? ringArea(loop2) : 0;
        const chosen = a1 >= a2 ? loop1 : loop2;
        if (chosen.length >= 4 && !hasSelfIntersection(chosen)) {
          return chosen;
        }
        return chosen.length >= 4 ? chosen : null;
      }
    }
  }
  return ring;
}

/**
 * Sutherland-Hodgman clip of polygon ring against an axis-aligned rectangle [minX, minY, maxX, maxY].
 */
export function clipRingToRect(
  ring: [number, number][],
  rect: [number, number, number, number]
): [number, number][] {
  const [minX, minY, maxX, maxY] = rect;
  let output = ring.slice(0, ring.length - 1);
  if (output.length < 3) return [];

  const clipEdge = (
    pts: [number, number][],
    inside: (p: [number, number]) => boolean,
    intersect: (a: [number, number], b: [number, number]) => [number, number]
  ): [number, number][] => {
    const res: [number, number][] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) res.push(intersect(prev, cur));
        res.push(cur);
      } else if (prevIn) {
        res.push(intersect(prev, cur));
      }
    }
    return res;
  };

  output = clipEdge(output, (p) => p[0] >= minX, (a, b) => {
    const t = (minX - a[0]) / (b[0] - a[0] || 1e-12);
    return [minX, a[1] + t * (b[1] - a[1])];
  });
  output = clipEdge(output, (p) => p[0] <= maxX, (a, b) => {
    const t = (maxX - a[0]) / (b[0] - a[0] || 1e-12);
    return [maxX, a[1] + t * (b[1] - a[1])];
  });
  output = clipEdge(output, (p) => p[1] >= minY, (a, b) => {
    const t = (minY - a[1]) / (b[1] - a[1] || 1e-12);
    return [a[0] + t * (b[0] - a[0]), minY];
  });
  output = clipEdge(output, (p) => p[1] <= maxY, (a, b) => {
    const t = (maxY - a[1]) / (b[1] - a[1] || 1e-12);
    return [a[0] + t * (b[0] - a[0]), maxY];
  });

  if (output.length < 3) return [];
  return cleanRingCoords(output);
}

/**
 * Deterministic sub-grid overlap area estimation between two planar polygons in metres.
 * Fast, numerically rock-solid, immune to degenerate vertices for IoU deduplication.
 */
export function polygonOverlapAreaMeters(
  ptsA: [number, number][],
  bbA: [number, number, number, number],
  ptsB: [number, number][],
  bbB: [number, number, number, number]
): number {
  const minX = Math.max(bbA[0], bbB[0]);
  const minY = Math.max(bbA[1], bbB[1]);
  const maxX = Math.min(bbA[2], bbB[2]);
  const maxY = Math.min(bbA[3], bbB[3]);
  if (maxX <= minX || maxY <= minY) return 0;

  const w = maxX - minX;
  const h = maxY - minY;
  const steps = 10;
  const cellArea = (w / steps) * (h / steps);
  let hits = 0;
  for (let ix = 0; ix < steps; ix++) {
    const x = minX + ((ix + 0.5) / steps) * w;
    for (let iy = 0; iy < steps; iy++) {
      const y = minY + ((iy + 0.5) / steps) * h;
      if (pointInRing(x, y, ptsA) && pointInRing(x, y, ptsB)) {
        hits++;
      }
    }
  }
  return hits * cellArea;
}

/**
 * Point spatial hash bucket index for fast nearest-neighbor queries.
 */
export class PointIndex<T = number> {
  size: number;
  map = new Map<string, Array<[number, number, T]>>();
  n = 0;

  constructor(size: number) {
    this.size = size;
  }

  add(x: number, y: number, data: T): void {
    const k = Math.floor(x / this.size) + ',' + Math.floor(y / this.size);
    let b = this.map.get(k);
    if (!b) {
      b = [];
      this.map.set(k, b);
    }
    b.push([x, y, data]);
    this.n++;
  }

  nearest(
    x: number,
    y: number,
    maxDist: number,
    skip?: T
  ): { d: number; p: [number, number, T] } | null {
    if (!this.n) return null;
    const s = this.size;
    const cx = Math.floor(x / s);
    const cy = Math.floor(y / s);
    let best: [number, number, T] | null = null;
    let bestD = Infinity;
    const maxRing = Math.ceil(maxDist / s) + 1;
    for (let r = 0; r <= maxRing; r++) {
      for (let i = cx - r; i <= cx + r; i++) {
        for (let j = cy - r; j <= cy + r; j++) {
          if (r > 0 && i !== cx - r && i !== cx + r && j !== cy - r && j !== cy + r) continue;
          const b = this.map.get(i + ',' + j);
          if (!b) continue;
          for (const p of b) {
            if (skip !== undefined && p[2] === skip) continue;
            const d = Math.hypot(p[0] - x, p[1] - y);
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
        }
      }
      if (best && bestD <= r * s) break;
    }
    return best && bestD <= maxDist ? { d: bestD, p: best } : null;
  }
}

export function geodesicPolygonAreaM2(lonLatRing: [number, number][]): number {
  if (lonLatRing.length < 3) return 0;
  const cen = ringCentroid(lonLatRing);
  const proj = localProjection(cen[0], cen[1]);
  const pts = lonLatRing.map((p) => proj.fwd(p[0], p[1]));
  return ringArea(pts);
}

export interface EpicGridCellGeometry {
  id: string;
  i: number;
  j: number;
  bounds: [number, number, number, number];
  polygon: [number, number][];
  clipped: [number, number][] | null;
  area: number;
  fullArea: number;
}

/**
 * Fixed-origin Web Mercator grid scaled by 1/cos(latRef), identical to geo.js Grid.
 * Ensures stable cell_id (`i_j`) across current and baseline time snapshots.
 */
export class EpicGrid {
  size: number;
  latRef: number;
  step: number;
  aoiRing: [number, number][];
  cells: EpicGridCellGeometry[] = [];
  byId = new Map<string, EpicGridCellGeometry>();

  constructor(aoiLonLatRing: [number, number][], size: number) {
    this.size = size;
    this.aoiRing = cleanRingCoords(aoiLonLatRing);
    const tb = bboxOfPoints(this.aoiRing);
    this.latRef = Math.round(((tb[1] + tb[3]) / 2) * 2) / 2;
    this.step = size / Math.cos(this.latRef * D2R);

    const [x0, y0] = toMerc(tb[0], tb[1]);
    const [x1, y1] = toMerc(tb[2], tb[3]);
    const i0 = Math.floor(x0 / this.step);
    const i1 = Math.floor(x1 / this.step);
    const j0 = Math.floor(y0 / this.step);
    const j1 = Math.floor(y1 / this.step);

    // Clip in Mercator space cleanly
    const aoiMerc = this.aoiRing.map((p) => toMerc(p[0], p[1]));
    const proj = localProjection((tb[0] + tb[2]) / 2, (tb[1] + tb[3]) / 2);

    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const mx0 = i * this.step;
        const my0 = j * this.step;
        const mx1 = (i + 1) * this.step;
        const my1 = (j + 1) * this.step;

        const sw = fromMerc(mx0, my0);
        const ne = fromMerc(mx1, my1);
        const poly: [number, number][] = [
          [sw[0], sw[1]],
          [ne[0], sw[1]],
          [ne[0], ne[1]],
          [sw[0], ne[1]],
          [sw[0], sw[1]],
        ];
        const fullArea = ringArea(poly.map((p) => proj.fwd(p[0], p[1])));

        // Check if all 4 corners are inside AOI and AOI has no edge crossing cell
        const clippedMerc = clipRingToRect(aoiMerc, [mx0, my0, mx1, my1]);
        let areaIn = 0;
        let clippedLonLat: [number, number][] | null = null;

        if (clippedMerc.length >= 4) {
          clippedLonLat = clippedMerc.map((m) => fromMerc(m[0], m[1]));
          areaIn = ringArea(clippedLonLat.map((p) => proj.fwd(p[0], p[1])));
        } else {
          // Check if square lies wholly inside AOI
          const allCornersIn = poly.slice(0, 4).every((c) => pointInRing(c[0], c[1], this.aoiRing));
          if (allCornersIn) {
            areaIn = fullArea;
          }
        }

        if (areaIn < 1) continue;
        // If clipped area covers >=99% of full square, no clipped override needed
        const isFull = Math.abs(areaIn - fullArea) / Math.max(1, fullArea) < 0.01;
        const cell: EpicGridCellGeometry = {
          id: `${i}_${j}`,
          i,
          j,
          bounds: [sw[0], sw[1], ne[0], ne[1]],
          polygon: poly,
          clipped: isFull ? null : clippedLonLat,
          area: areaIn,
          fullArea,
        };
        this.cells.push(cell);
        this.byId.set(cell.id, cell);
      }
    }
  }

  cellIdAt(lon: number, lat: number): string {
    const [x, y] = toMerc(lon, lat);
    return `${Math.floor(x / this.step)}_${Math.floor(y / this.step)}`;
  }

  cellAt(lon: number, lat: number): EpicGridCellGeometry | null {
    return this.byId.get(this.cellIdAt(lon, lat)) || null;
  }

  insideAoi(cell: EpicGridCellGeometry, lon: number, lat: number): boolean {
    if (!cell.clipped) return true;
    return pointInRing(lon, lat, cell.clipped);
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function std(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = arr.reduce((a, b) => a + b, 0) / arr.length;
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
}
