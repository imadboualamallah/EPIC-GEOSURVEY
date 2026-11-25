/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Real Bowyer-Watson 2D Delaunay Triangulation (TIN) + Barycentric Z Interpolation.
 * Works strictly in projected Easting/Northing meters and returns null outside the TIN hull
 * (zero extrapolation outside survey points).
 */

import type { TinSurface, TinTriangle } from '../../../types/index.ts';
import type { DeduplicatedTerrainVertex } from './qualityControl.ts';
import { computeConvexHull2D } from './surveyPoints.ts';

interface InternalTri {
  a: number;
  b: number;
  c: number;
  cx: number;
  cy: number;
  r2: number;
}

function computeCircumcircle(
  pts: Array<{ x: number; y: number }>,
  ia: number,
  ib: number,
  ic: number
): { cx: number; cy: number; r2: number } | null {
  const ax = pts[ia].x;
  const ay = pts[ia].y;
  const bx = pts[ib].x;
  const by = pts[ib].y;
  const cx = pts[ic].x;
  const cy = pts[ic].y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;

  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;

  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r2 = (ax - ux) * (ax - ux) + (ay - uy) * (ay - uy);
  return { cx: ux, cy: uy, r2 };
}

/**
 * Builds a Delaunay Triangulated Irregular Network (TIN) from unique metric survey vertices.
 */
export function buildDelaunayTin(vertices: DeduplicatedTerrainVertex[]): TinSurface {
  const n = vertices.length;
  const hull = computeConvexHull2D(vertices);
  if (n < 3) {
    return {
      vertices: vertices.map((v) => ({ x: v.x, y: v.y, z: v.z, pointId: v.pointId })),
      triangles: [],
      convexHull: hull,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const v of vertices) {
    if (v.x < minX) minX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.x > maxX) maxX = v.x;
    if (v.y > maxY) maxY = v.y;
  }

  const dx = Math.max(1, maxX - minX);
  const dy = Math.max(1, maxY - minY);
  const dMax = Math.max(dx, dy);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  // Super-triangle vertices appended at indices n, n+1, n+2
  const workPts: Array<{ x: number; y: number }> = vertices.map((v) => ({ x: v.x, y: v.y }));
  workPts.push(
    { x: midX - 20 * dMax, y: midY - dMax },
    { x: midX, y: midY + 20 * dMax },
    { x: midX + 20 * dMax, y: midY - dMax }
  );

  const superCC = computeCircumcircle(workPts, n, n + 1, n + 2)!;
  let triangles: InternalTri[] = [
    { a: n, b: n + 1, c: n + 2, cx: superCC.cx, cy: superCC.cy, r2: superCC.r2 },
  ];

  const eps = Math.max(1e-9, dMax * 1e-11);

  for (let pIdx = 0; pIdx < n; pIdx++) {
    const px = workPts[pIdx].x;
    const py = workPts[pIdx].y;

    const bad: InternalTri[] = [];
    const good: InternalTri[] = [];

    for (const tri of triangles) {
      const dist2 = (px - tri.cx) * (px - tri.cx) + (py - tri.cy) * (py - tri.cy);
      if (dist2 <= tri.r2 + eps) {
        bad.push(tri);
      } else {
        good.push(tri);
      }
    }

    // Collect boundary edges of polygonal hole (edges appearing only once among bad triangles)
    const edgeMap = new Map<string, { u: number; v: number; count: number }>();
    const addEdge = (u: number, v: number) => {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      const prev = edgeMap.get(k);
      if (prev) prev.count += 1;
      else edgeMap.set(k, { u, v, count: 1 });
    };

    for (const tri of bad) {
      addEdge(tri.a, tri.b);
      addEdge(tri.b, tri.c);
      addEdge(tri.c, tri.a);
    }

    triangles = good;
    for (const edge of edgeMap.values()) {
      if (edge.count !== 1) continue;
      const cc = computeCircumcircle(workPts, edge.u, edge.v, pIdx);
      if (!cc) continue; // skip collinear degenerate triangle
      triangles.push({
        a: edge.u,
        b: edge.v,
        c: pIdx,
        cx: cc.cx,
        cy: cc.cy,
        r2: cc.r2,
      });
    }
  }

  // Remove any triangles referencing super-triangle vertices
  const finalTriangles: TinTriangle[] = [];
  for (const t of triangles) {
    if (t.a >= n || t.b >= n || t.c >= n) continue;
    const va = vertices[t.a];
    const vb = vertices[t.b];
    const vc = vertices[t.c];
    // Ensure non-zero area
    const area2 = Math.abs((vb.x - va.x) * (vc.y - va.y) - (vc.x - va.x) * (vb.y - va.y));
    if (area2 < 1e-10) continue;

    finalTriangles.push({
      a: t.a,
      b: t.b,
      c: t.c,
      minX: Math.min(va.x, vb.x, vc.x),
      maxX: Math.max(va.x, vb.x, vc.x),
      minY: Math.min(va.y, vb.y, vc.y),
      maxY: Math.max(va.y, vb.y, vc.y),
    });
  }

  return {
    vertices: vertices.map((v) => ({ x: v.x, y: v.y, z: v.z, pointId: v.pointId })),
    triangles: finalTriangles,
    convexHull: hull,
  };
}

/**
 * Evaluates Z at metric coordinates (x, y) via barycentric interpolation inside the TIN.
 * Returns null if (x, y) lies outside the TIN triangles (strict no-extrapolation).
 */
export function interpolateTinElevation(tin: TinSurface, x: number, y: number): number | null {
  const verts = tin.vertices;
  const tris = tin.triangles;
  const tol = -1e-7;

  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (x < t.minX - 1e-6 || x > t.maxX + 1e-6 || y < t.minY - 1e-6 || y > t.maxY + 1e-6) {
      continue;
    }
    const p1 = verts[t.a];
    const p2 = verts[t.b];
    const p3 = verts[t.c];

    const denom = (p2.y - p3.y) * (p1.x - p3.x) + (p3.x - p2.x) * (p1.y - p3.y);
    if (Math.abs(denom) < 1e-12) continue;

    const w1 = ((p2.y - p3.y) * (x - p3.x) + (p3.x - p2.x) * (y - p3.y)) / denom;
    if (w1 < tol) continue;
    const w2 = ((p3.y - p1.y) * (x - p3.x) + (p1.x - p3.x) * (y - p3.y)) / denom;
    if (w2 < tol) continue;
    const w3 = 1 - w1 - w2;
    if (w3 < tol) continue;

    return w1 * p1.z + w2 * p2.z + w3 * p3.z;
  }

  return null;
}
