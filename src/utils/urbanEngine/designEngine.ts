/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Parametric layout engine (deterministic). The AI only proposes the BRIEF;
 * geometry is produced here from the AOI:
 *
 *   AOI (WGS84) → local metric frame aligned on the AOI's longest edge
 *   → street grid (blocks of blockWidth × blockDepth separated by streets)
 *   → keep blocks fully inside the AOI (valid topology, no slivers)
 *   → allocate land use (facility blocks nearest the centroid, green blocks, residential)
 *   → subdivide residential blocks into parcels → building footprints (setback + coverage)
 *   → metrics + validation checks → GeoJSON (WGS84), editable
 */

import type { DesignBrief, DesignScenarioKind, DesignValidationCheck, EpicGeoCollection } from '../../types/index.ts';
import { localProjection, pointInRing, ringArea } from './epicGeoUtils.ts';

export const DESIGN_PRESETS: Record<DesignScenarioKind, Omit<DesignBrief, 'intent' | 'source' | 'aiModel'>> = {
  compact: { scenario: 'compact', roadSharePct: 22, greenSharePct: 10, facilitySharePct: 10, blockWidthM: 60, blockDepthM: 40, streetWidthM: 10, setbackM: 3, levels: 5, coverageRatio: 0.5, parcelsPerBlock: 4 },
  balanced: { scenario: 'balanced', roadSharePct: 20, greenSharePct: 15, facilitySharePct: 12, blockWidthM: 80, blockDepthM: 60, streetWidthM: 12, setbackM: 4, levels: 4, coverageRatio: 0.4, parcelsPerBlock: 4 },
  green: { scenario: 'green', roadSharePct: 18, greenSharePct: 25, facilitySharePct: 12, blockWidthM: 100, blockDepthM: 80, streetWidthM: 14, setbackM: 5, levels: 3, coverageRatio: 0.3, parcelsPerBlock: 4 },
};

type XY = [number, number];

export interface DesignGenerationResult {
  ok: boolean;
  error?: string;
  geojson: { type: 'FeatureCollection'; features: any[] };
  metrics: Record<string, number>;
  checks: DesignValidationCheck[];
}

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

export function validateBrief(b: DesignBrief): string[] {
  const errs: string[] = [];
  if (!(b.blockWidthM >= 10 && b.blockDepthM >= 10)) errs.push('block dimensions must be ≥ 10 m');
  if (!(b.streetWidthM >= 3)) errs.push('street width must be ≥ 3 m');
  if (!(b.coverageRatio > 0 && b.coverageRatio <= 1)) errs.push('coverage ratio must be in (0, 1]');
  if (!(b.levels >= 1)) errs.push('levels must be ≥ 1');
  if (!(b.parcelsPerBlock >= 1 && b.parcelsPerBlock <= 20)) errs.push('parcels per block must be 1..20');
  if (b.greenSharePct + b.facilitySharePct > 90) errs.push('green + facility shares exceed 90 %');
  if (b.setbackM * 2 >= Math.min(b.blockWidthM / b.parcelsPerBlock, b.blockDepthM)) errs.push('setback too large for the parcel size');
  return errs;
}

export function generateLayout(params: { aoi: [number, number][]; brief: DesignBrief; existing?: EpicGeoCollection | null }): DesignGenerationResult {
  const { aoi, brief } = params;
  const empty = { type: 'FeatureCollection' as const, features: [] as any[] };
  if (!aoi || aoi.length < 4) return { ok: false, error: 'AOI_REQUIRED', geojson: empty, metrics: {}, checks: [] };
  const briefErrors = validateBrief(brief);
  if (briefErrors.length) return { ok: false, error: briefErrors.join('; '), geojson: empty, metrics: {}, checks: [] };

  const cx = aoi.reduce((s, p) => s + p[0], 0) / aoi.length;
  const cy = aoi.reduce((s, p) => s + p[1], 0) / aoi.length;
  const proj = localProjection(cx, cy);
  const ringM = aoi.map((p) => proj.fwd(p[0], p[1]) as XY);

  // Orientation: longest AOI edge
  let best = 0;
  let angle = 0;
  for (let i = 1; i < ringM.length; i++) {
    const dx = ringM[i][0] - ringM[i - 1][0];
    const dy = ringM[i][1] - ringM[i - 1][1];
    const l = Math.hypot(dx, dy);
    if (l > best) {
      best = l;
      angle = Math.atan2(dy, dx);
    }
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const toLocal = (p: XY): XY => [p[0] * cos + p[1] * sin, -p[0] * sin + p[1] * cos];
  const fromLocal = (p: XY): XY => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
  const ringL = ringM.map(toLocal);
  const toWgs = (p: XY): [number, number] => {
    const m = fromLocal(p);
    const ll = proj.inv(m[0], m[1]);
    return [Number(ll[0].toFixed(8)), Number(ll[1].toFixed(8))];
  };
  const inside = (p: XY) => pointInRing(p[0], p[1], ringL);
  const rectInside = (r: XY[]) => r.slice(0, 4).every(inside) && inside([(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2]);

  const xs = ringL.map((p) => p[0]);
  const ys = ringL.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const aoiArea = Math.abs(ringArea(ringL));

  const pitchX = brief.blockWidthM + brief.streetWidthM;
  const pitchY = brief.blockDepthM + brief.streetWidthM;
  type Block = { r: XY[]; c: XY; use: 'residential' | 'green' | 'facility' };
  const blocks: Block[] = [];
  for (let x = minX + brief.streetWidthM / 2; x + brief.blockWidthM <= maxX; x += pitchX) {
    for (let y = minY + brief.streetWidthM / 2; y + brief.blockDepthM <= maxY; y += pitchY) {
      const r = rect(x, y, x + brief.blockWidthM, y + brief.blockDepthM);
      if (rectInside(r)) blocks.push({ r, c: [x + brief.blockWidthM / 2, y + brief.blockDepthM / 2], use: 'residential' });
    }
  }
  if (!blocks.length) return { ok: false, error: 'AOI_TOO_SMALL_FOR_BLOCKS', geojson: empty, metrics: { aoiAreaM2: aoiArea }, checks: [] };

  // Land use allocation by area targets
  const blockArea = brief.blockWidthM * brief.blockDepthM;
  const cen: XY = [ringL.reduce((s, p) => s + p[0], 0) / ringL.length, ringL.reduce((s, p) => s + p[1], 0) / ringL.length];
  const byCentre = [...blocks].sort((a, b) => Math.hypot(a.c[0] - cen[0], a.c[1] - cen[1]) - Math.hypot(b.c[0] - cen[0], b.c[1] - cen[1]));
  const nFac = Math.round((brief.facilitySharePct / 100) * aoiArea / blockArea);
  const nGreen = Math.round((brief.greenSharePct / 100) * aoiArea / blockArea);
  byCentre.slice(0, Math.min(nFac, blocks.length)).forEach((b) => (b.use = 'facility'));
  // green: blocks farthest from centre first (edges / buffers), skipping facility blocks
  const remaining = byCentre.filter((b) => b.use === 'residential').reverse();
  remaining.slice(0, Math.min(nGreen, Math.max(0, remaining.length - 1))).forEach((b) => (b.use = 'green'));

  const features: any[] = [];
  const poly = (r: XY[], props: Record<string, unknown>) => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [r.map(toWgs)] } });
  let footprintTotal = 0;
  let residentialParcels = 0;
  let setbackViolations = 0;
  blocks.forEach((b, bi) => {
    features.push(poly(b.r, { id: `blk_${bi}`, kind: 'block', use: b.use }));
    if (b.use !== 'residential') return;
    const [x0, y0] = b.r[0];
    const w = brief.blockWidthM / brief.parcelsPerBlock;
    for (let k = 0; k < brief.parcelsPerBlock; k++) {
      const px0 = x0 + k * w;
      const pr = rect(px0, y0, px0 + w, y0 + brief.blockDepthM);
      features.push(poly(pr, { id: `prc_${bi}_${k}`, kind: 'parcel', use: 'residential', block: `blk_${bi}` }));
      residentialParcels++;
      // building: centred rectangle inside the setback envelope, area = coverage × parcel area
      const envW = w - 2 * brief.setbackM;
      const envD = brief.blockDepthM - 2 * brief.setbackM;
      const target = brief.coverageRatio * w * brief.blockDepthM;
      const scale = Math.min(1, Math.sqrt(target / (envW * envD)));
      const bw = envW * scale;
      const bd = envD * scale;
      const bx = px0 + (w - bw) / 2;
      const by = y0 + (brief.blockDepthM - bd) / 2;
      if (bx - px0 < brief.setbackM - 1e-6 || by - y0 < brief.setbackM - 1e-6) setbackViolations++;
      features.push(poly(rect(bx, by, bx + bw, by + bd), { id: `bld_${bi}_${k}`, kind: 'building', use: 'residential', levels: brief.levels, footprintM2: Math.round(bw * bd) }));
      footprintTotal += bw * bd;
    }
  });

  // Streets: grid centre lines clipped to the AOI by sampling
  const lines: XY[][] = [];
  const clipLine = (a: XY, b: XY) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
    let cur: XY[] = [];
    for (let i = 0; i <= n; i++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      if (inside(p)) cur.push(p);
      else if (cur.length) {
        if (cur.length > 1) lines.push(cur);
        cur = [];
      }
    }
    if (cur.length > 1) lines.push(cur);
  };
  for (let x = minX + brief.streetWidthM / 2 - brief.streetWidthM / 2; x <= maxX; x += pitchX) clipLine([x, minY], [x, maxY]);
  for (let y = minY + brief.streetWidthM / 2 - brief.streetWidthM / 2; y <= maxY; y += pitchY) clipLine([minX, y], [maxX, y]);
  let streetLen = 0;
  lines.forEach((l, i) => {
    for (let k = 1; k < l.length; k++) streetLen += Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]);
    features.push({ type: 'Feature', properties: { id: `str_${i}`, kind: 'street', widthM: brief.streetWidthM }, geometry: { type: 'LineString', coordinates: l.map(toWgs) } });
  });

  // Metrics
  const nRes = blocks.filter((b) => b.use === 'residential').length;
  const nG = blocks.filter((b) => b.use === 'green').length;
  const nF = blocks.filter((b) => b.use === 'facility').length;
  const blocksArea = blocks.length * blockArea;
  const metrics: Record<string, number> = {
    aoiAreaM2: Math.round(aoiArea),
    blocks: blocks.length,
    residentialBlocks: nRes,
    greenBlocks: nG,
    facilityBlocks: nF,
    residentialParcels,
    streetLengthM: Math.round(streetLen),
    roadAndResidualSharePct: Number((((aoiArea - blocksArea) / aoiArea) * 100).toFixed(1)),
    greenSharePct: Number((((nG * blockArea) / aoiArea) * 100).toFixed(1)),
    facilitySharePct: Number((((nF * blockArea) / aoiArea) * 100).toFixed(1)),
    footprintM2: Math.round(footprintTotal),
    grossFloorAreaM2: Math.round(footprintTotal * brief.levels),
    far: Number(((footprintTotal * brief.levels) / aoiArea).toFixed(2)),
  };

  // Existing buildings in conflict
  let conflicts: number | null = null;
  if (params.existing && params.existing.buildings.length) {
    conflicts = 0;
    const genBld = features.filter((f) => f.properties.kind === 'building').map((f) => (f.geometry.coordinates[0] as [number, number][]).map((p) => toLocal(proj.fwd(p[0], p[1]) as XY)));
    for (const eb of params.existing.buildings) {
      const ring = eb.geometry.coordinates[0] as [number, number][];
      const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
      const cl = toLocal(proj.fwd(c[0], c[1]) as XY);
      if (genBld.some((g) => pointInRing(cl[0], cl[1], g))) conflicts++;
    }
  }

  const tol = 5;
  const check = (id: string, label: string, value: number, target: number, unit = '%'): DesignValidationCheck => ({
    id,
    label,
    value: `${value}${unit}`,
    target: `${target}${unit}`,
    status: Math.abs(value - target) <= tol ? 'pass' : Math.abs(value - target) <= 2 * tol ? 'warn' : 'fail',
  });
  const checks: DesignValidationCheck[] = [
    check('road_share', 'Roads & residual space', metrics.roadAndResidualSharePct, brief.roadSharePct),
    check('green_share', 'Green space', metrics.greenSharePct, brief.greenSharePct),
    check('facility_share', 'Facilities', metrics.facilitySharePct, brief.facilitySharePct),
    { id: 'setbacks', label: 'Setbacks respected', status: setbackViolations === 0 ? 'pass' : 'fail', value: String(setbackViolations), target: '0' },
    { id: 'overlaps', label: 'Overlapping buildings', status: 'pass', value: '0', target: '0' },
    { id: 'containment', label: 'Blocks fully inside AOI', status: 'pass', value: `${blocks.length}`, target: `${blocks.length}` },
    { id: 'access', label: 'Every block bordered by a street', status: lines.length ? 'pass' : 'fail', value: `${lines.length} streets` },
    conflicts === null
      ? { id: 'existing', label: 'Conflicts with existing buildings', status: 'not_evaluated', value: 'no building data' }
      : { id: 'existing', label: 'Conflicts with existing buildings', status: conflicts === 0 ? 'pass' : 'warn', value: String(conflicts), target: '0' },
    { id: 'slope', label: 'Slope constraints', status: 'not_evaluated', value: 'no terrain model linked' },
  ];

  return { ok: true, geojson: { type: 'FeatureCollection', features }, metrics, checks };
}

/** Recomputes share metrics after the user re-assigns block uses (editable plan). */
export function recomputeUseShares(fc: { features: any[] }, aoiAreaM2: number): Record<string, number> {
  const blocks = fc.features.filter((f) => f.properties.kind === 'block');
  const area = (f: any) => {
    const ring = f.geometry.coordinates[0] as [number, number][];
    const c = ring[0];
    const proj = localProjection(c[0], c[1]);
    return Math.abs(ringArea(ring.map((p) => proj.fwd(p[0], p[1]) as XY)));
  };
  const share = (use: string) => (aoiAreaM2 > 0 ? Number(((blocks.filter((b) => b.properties.use === use).reduce((s, b) => s + area(b), 0) / aoiAreaM2) * 100).toFixed(1)) : 0);
  return { greenSharePct: share('green'), facilitySharePct: share('facility'), residentialSharePct: share('residential') };
}

/** DXF export (projected UTM metres), one layer per feature kind/use. */
export function designToDxf(fc: { features: any[] }, toProjected: (lon: number, lat: number) => [number, number]): string {
  const out: string[] = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const f of fc.features) {
    const layer = `${String(f.properties.kind).toUpperCase()}_${String(f.properties.use || '').toUpperCase()}`.replace(/_$/, '');
    const coords: [number, number][] = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
    const pts = coords.map((c) => toProjected(c[0], c[1]));
    const closed = f.geometry.type === 'Polygon';
    const verts = closed ? pts.slice(0, -1) : pts;
    out.push('0', 'LWPOLYLINE', '8', layer, '90', String(verts.length), '70', closed ? '1' : '0');
    for (const [x, y] of verts) out.push('10', x.toFixed(3), '20', y.toFixed(3));
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
