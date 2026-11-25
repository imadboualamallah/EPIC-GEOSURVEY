/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure-TypeScript port of EPIC Lab quality.js:
 * geometry validation and repair, clipping to AOI,
 * multi-source building fusion, and IoU spatial deduplication.
 */

import {
  EpicBuildingFeature,
  EpicBuildingQualityReport,
  EpicLandCoverPolygon,
  EpicRoadFeature,
  EpicRoadQualityReport,
} from '../../types/index.ts';
import {
  LocalProjection,
  PointIndex,
  bboxOfPoints,
  cleanRingCoords,
  hasSelfIntersection,
  pointInRing,
  polygonIntersectsRing,
  polygonOverlapAreaMeters,
  polylineIntersectsRing,
  repairSelfIntersectingRing,
  ringArea,
  ringCentroid,
  ringPerimeter,
} from './epicGeoUtils.ts';

export interface BuildingValidationOutcome {
  status:
    | 'ok'
    | 'repaired'
    | 'dropped:too_few_vertices'
    | 'dropped:bad_coordinates'
    | 'dropped:self_intersection';
  feature?: EpicBuildingFeature;
}

export function validateBuildingRing(f: EpicBuildingFeature): BuildingValidationOutcome {
  const rawRing = f.geometry?.coordinates?.[0];
  if (!Array.isArray(rawRing)) return { status: 'dropped:too_few_vertices' };
  let ring = cleanRingCoords(rawRing);
  if (ring.length < 4) return { status: 'dropped:too_few_vertices' };
  if (
    ring.some(
      (c) => !isFinite(c[0]) || !isFinite(c[1]) || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90
    )
  ) {
    return { status: 'dropped:bad_coordinates' };
  }

  let status: BuildingValidationOutcome['status'] = 'ok';
  if (ring.length <= 400 && hasSelfIntersection(ring)) {
    const repaired = repairSelfIntersectingRing(ring);
    if (!repaired || repaired.length < 4) {
      return { status: 'dropped:self_intersection' };
    }
    ring = repaired;
    status = 'repaired';
  }

  return {
    status,
    feature: {
      type: 'Feature',
      properties: { ...f.properties },
      geometry: { type: 'Polygon', coordinates: [ring] },
    },
  };
}

export function measureBuildingFeature(
  f: EpicBuildingFeature,
  proj: LocalProjection
): EpicBuildingFeature {
  const pts = f.geometry.coordinates[0].map((c) => proj.fwd(c[0], c[1]));
  const area = ringArea(pts);
  const perim = ringPerimeter(pts);
  const cen = ringCentroid(pts);
  const ll = proj.inv(cen[0], cen[1]);
  return {
    ...f,
    _m: {
      pts,
      area,
      perim,
      cx: cen[0],
      cy: cen[1],
      bb: bboxOfPoints(pts),
      lon: ll[0],
      lat: ll[1],
    },
  };
}

/**
 * Fuse building sets (in priority order) and remove spatial duplicates.
 * Two footprints are duplicates when IoU >= 0.5, or when the smaller one's
 * centroid falls inside the larger and overlap/small >= 0.8 & small/big >= 0.6.
 * Higher-priority source (lower priority index) or larger footprint wins.
 */
export function fuseAndDeduplicateBuildings(
  sets: Array<{ name: string; features: EpicBuildingFeature[] }>,
  aoiRing: [number, number][],
  proj: LocalProjection
): { buildings: EpicBuildingFeature[]; report: EpicBuildingQualityReport } {
  const report: EpicBuildingQualityReport = {
    input: {},
    dropped: {},
    repaired: 0,
    outsideAoi: 0,
    slivers: 0,
    oversized: 0,
    duplicates: 0,
    duplicatesBySource: {},
    kept: 0,
    withLevels: 0,
    bySource: {},
  };

  const all: EpicBuildingFeature[] = [];
  sets.forEach((set, priority) => {
    report.input[set.name] = set.features.length;
    for (const f of set.features) {
      const v = validateBuildingRing(f);
      if (!v.feature) {
        report.dropped[v.status] = (report.dropped[v.status] || 0) + 1;
        continue;
      }
      if (v.status === 'repaired') report.repaired++;
      const g = measureBuildingFeature(v.feature, proj);
      if (!g._m) continue;
      if (g._m.area < 2) {
        report.slivers++;
        continue;
      }
      if (g._m.area > 50000) report.oversized++;
      g._priority = priority;
      all.push(g);
    }
  });

  // Spatial intersection with actual AOI polygon (intersects(AOI), preserving boundary-crossing buildings)
  const aoiPts = aoiRing.map((c) => proj.fwd(c[0], c[1]));
  const aoiBb = bboxOfPoints(aoiPts);
  const inside: EpicBuildingFeature[] = [];
  for (const f of all) {
    if (f._m && polygonIntersectsRing(f._m.pts, f._m.bb, aoiPts, aoiBb)) {
      inside.push(f);
    } else {
      report.outsideAoi++;
    }
  }

  // Spatial hash on centroids (40 m bucket)
  const idx = new PointIndex<number>(40);
  inside.forEach((f, i) => {
    if (f._m) idx.add(f._m.cx, f._m.cy, i);
  });

  // Process higher priority / larger footprints first
  const order = inside
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (inside[a]._priority ?? 0) - (inside[b]._priority ?? 0) ||
        (inside[b]._m?.area ?? 0) - (inside[a]._m?.area ?? 0)
    );

  const removed = new Uint8Array(inside.length);
  for (const i of order) {
    if (removed[i]) continue;
    const a = inside[i];
    if (!a._m) continue;
    const bb = a._m.bb;
    const s = idx.size;

    outer: for (let gx = Math.floor(bb[0] / s) - 1; gx <= Math.floor(bb[2] / s) + 1; gx++) {
      for (let gy = Math.floor(bb[1] / s) - 1; gy <= Math.floor(bb[3] / s) + 1; gy++) {
        const bucket = idx.map.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (const [x, y, j] of bucket) {
          if (j === i || removed[j]) continue;
          const b = inside[j];
          if (!b._m) continue;
          if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
          if (!pointInRing(x, y, a._m.pts)) continue;

          const small = Math.min(a._m.area, b._m.area);
          const big = Math.max(a._m.area, b._m.area);
          const ov = polygonOverlapAreaMeters(a._m.pts, a._m.bb, b._m.pts, b._m.bb);
          const union = a._m.area + b._m.area - ov;
          const iou = union > 0 ? ov / union : 0;

          if (iou >= 0.5 || (small > 0 && ov / small >= 0.8 && small / big >= 0.6)) {
            const bPrio: number = b._priority ?? 0;
            const aPrio: number = a._priority ?? 0;
            const bArea: number = b._m.area;
            const aArea: number = a._m.area;
            const bLoses: boolean = bPrio > aPrio || (bPrio === aPrio && bArea <= aArea);
            const loser: number = bLoses ? j : i;
            removed[loser] = 1;
            report.duplicates++;
            const src = inside[loser].properties.source || 'unknown';
            report.duplicatesBySource[src] = (report.duplicatesBySource[src] || 0) + 1;
            if (!bLoses) break outer;
          }
        }
      }
    }
  }

  const kept = inside.filter((_, i) => !removed[i]);
  report.kept = kept.length;
  report.withLevels = kept.filter((f) => f.properties.levels !== null && f.properties.levels > 0).length;
  kept.forEach((f) => {
    const src = f.properties.source || 'unknown';
    report.bySource[src] = (report.bySource[src] || 0) + 1;
  });

  return { buildings: kept, report };
}

export function prepareRoads(
  roads: EpicRoadFeature[],
  aoiRing: [number, number][],
  proj: LocalProjection
): { roads: EpicRoadFeature[]; report: EpicRoadQualityReport } {
  const aoiPts = aoiRing.map((p) => proj.fwd(p[0], p[1]));
  const aoiBb = bboxOfPoints(aoiPts);
  const out: EpicRoadFeature[] = [];
  let dropped = 0;
  let named = 0;

  for (const r of roads) {
    const c = r.geometry?.coordinates;
    if (!Array.isArray(c) || c.length < 2) {
      dropped++;
      continue;
    }
    const pts = c.map((p) => proj.fwd(p[0], p[1]));
    const len = ringPerimeter(pts);
    if (len < 0.5) {
      dropped++;
      continue;
    }
    const rBb = bboxOfPoints(pts);
    if (!polylineIntersectsRing(pts, rBb, aoiPts, aoiBb)) {
      dropped++;
      continue;
    }
    if (r.properties.name) named++;
    out.push({
      ...r,
      _m: { pts, len },
    });
  }

  return {
    roads: out,
    report: {
      kept: out.length,
      dropped,
      namedShare: out.length ? named / out.length : 0,
    },
  };
}

export function prepareLandCoverPolys(
  polys: EpicLandCoverPolygon[],
  proj: LocalProjection
): EpicLandCoverPolygon[] {
  const out: EpicLandCoverPolygon[] = [];
  for (const f of polys) {
    const rawRing = f.geometry?.coordinates?.[0];
    if (!Array.isArray(rawRing)) continue;
    const ring = cleanRingCoords(rawRing);
    if (ring.length < 4) continue;
    const pts = ring.map((c) => proj.fwd(c[0], c[1]));
    out.push({
      ...f,
      geometry: { type: 'Polygon', coordinates: [ring] },
      _m: { pts, bb: bboxOfPoints(pts) },
    });
  }
  return out;
}
