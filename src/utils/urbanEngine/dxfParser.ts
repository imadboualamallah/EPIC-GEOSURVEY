/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ASCII DXF reader (AutoCAD R12 → 2018 ASCII files).
 *
 * Supported entities: LINE, LWPOLYLINE, POLYLINE/VERTEX/SEQEND (2D & 3D),
 * POINT, CIRCLE, ARC, TEXT, MTEXT, INSERT (as a point with the block name), 3DFACE, SOLID.
 * Unsupported entities (HATCH, SPLINE, DIMENSION, ...) are counted and reported, never invented.
 *
 * Preserved per feature: CAD layer name, entity type, handle, colour, Z values,
 * text content, block name, closed flag, extended attributes found on INSERT (ATTRIB).
 *
 * DXF files carry NO coordinate reference system. Coordinates are returned exactly as
 * stored (drawing units); the caller must obtain the source CRS from the user.
 * Binary DXF and DWG are rejected with an explicit error.
 */

export interface DxfFeature {
  type: 'Feature';
  properties: {
    cad_layer: string;
    entity_type: string;
    handle?: string;
    color?: number;
    text?: string;
    block?: string;
    closed?: boolean;
    z?: number | null;
    approximated?: boolean;
    attributes?: Record<string, string>;
  };
  geometry:
    | { type: 'Point'; coordinates: number[] }
    | { type: 'LineString'; coordinates: number[][] }
    | { type: 'Polygon'; coordinates: number[][][] };
}

export interface DxfParseResult {
  /** $INSUNITS value as text (e.g. 'm', 'mm', 'unitless'). */
  units: string;
  insUnitsCode: number | null;
  extents: { min: [number, number]; max: [number, number] } | null;
  layers: Array<{ name: string; featureCount: number; geometryTypes: string[] }>;
  features: DxfFeature[];
  unsupported: Record<string, number>;
  warnings: string[];
}

const INSUNITS: Record<number, string> = {
  0: 'unitless',
  1: 'in',
  2: 'ft',
  3: 'mi',
  4: 'mm',
  5: 'cm',
  6: 'm',
  7: 'km',
  10: 'yd',
  14: 'dm',
};

/** Scale factor converting drawing units to metres (null when unitless/unknown). */
export function dxfUnitsToMetres(code: number | null): number | null {
  switch (code) {
    case 1:
      return 0.0254;
    case 2:
      return 0.3048;
    case 4:
      return 0.001;
    case 5:
      return 0.01;
    case 6:
      return 1;
    case 7:
      return 1000;
    case 10:
      return 0.9144;
    case 14:
      return 0.1;
    default:
      return null;
  }
}

type Pair = { code: number; value: string };

function readPairs(text: string): Pair[] {
  const lines = text.split(/\r?\n/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) {
      // Resynchronise on malformed lines
      i -= 1;
      continue;
    }
    pairs.push({ code, value: lines[i + 1].replace(/\s+$/, '') });
  }
  return pairs;
}

function num(v: string | undefined): number {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : NaN;
}

function arcPoints(cx: number, cy: number, r: number, a0Deg: number, a1Deg: number, segs = 48): number[][] {
  let a1 = a1Deg;
  if (a1 <= a0Deg) a1 += 360;
  const n = Math.max(4, Math.ceil(((a1 - a0Deg) / 360) * segs));
  const out: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const a = ((a0Deg + ((a1 - a0Deg) * k) / n) * Math.PI) / 180;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/** Converts a bulge between two vertices into intermediate arc points (excluding endpoints). */
function bulgePoints(p0: number[], p1: number[], bulge: number): number[][] {
  if (!bulge) return [];
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const chord = Math.hypot(dx, dy);
  if (chord === 0) return [];
  const theta = 4 * Math.atan(bulge); // signed sweep, + = counter-clockwise
  const half = chord / 2;
  // distance midpoint -> centre along the left normal, and radius
  const d = (half * (1 - bulge * bulge)) / (2 * bulge);
  const radius = (half * (1 + bulge * bulge)) / (2 * Math.abs(bulge));
  const nx = -dy / chord;
  const ny = dx / chord;
  const cx = (p0[0] + p1[0]) / 2 + nx * d;
  const cy = (p0[1] + p1[1]) / 2 + ny * d;
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  const steps = Math.max(2, Math.ceil((Math.abs(theta) / (2 * Math.PI)) * 32));
  const out: number[][] = [];
  for (let k = 1; k < steps; k++) {
    const a = a0 + (theta * k) / steps;
    out.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
  }
  return out;
}

export function parseDxf(text: string): DxfParseResult {
  if (text.startsWith('AutoCAD Binary DXF')) {
    throw new Error('Binary DXF is not supported. Save the drawing as ASCII DXF.');
  }
  if (/^AC10\d\d/.test(text.slice(0, 6))) {
    throw new Error('This is a DWG file, not DXF. Convert it to DXF (server converter or CAD software).');
  }

  const pairs = readPairs(text);
  const warnings: string[] = [];
  const unsupported: Record<string, number> = {};
  const features: DxfFeature[] = [];
  let insUnitsCode: number | null = null;
  let extMin: [number, number] | null = null;
  let extMax: [number, number] | null = null;

  // ---- HEADER ----
  let section = '';
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    if (p.code === 0 && p.value === 'SECTION' && pairs[i + 1]?.code === 2) {
      section = pairs[i + 1].value;
      continue;
    }
    if (p.code === 0 && p.value === 'ENDSEC') {
      section = '';
      continue;
    }
    if (section === 'HEADER' && p.code === 9) {
      if (p.value === '$INSUNITS' && pairs[i + 1]?.code === 70) insUnitsCode = parseInt(pairs[i + 1].value, 10);
      if (p.value === '$EXTMIN') extMin = [num(pairs[i + 1]?.value), num(pairs[i + 2]?.value)];
      if (p.value === '$EXTMAX') extMax = [num(pairs[i + 1]?.value), num(pairs[i + 2]?.value)];
    }
  }

  // ---- ENTITIES ----
  const start = pairs.findIndex((p, i) => p.code === 2 && p.value === 'ENTITIES' && pairs[i - 1]?.value === 'SECTION');
  if (start < 0) {
    warnings.push('No ENTITIES section found.');
  }

  // Group entity records
  type Rec = { type: string; codes: Pair[] };
  const records: Rec[] = [];
  if (start >= 0) {
    let cur: Rec | null = null;
    for (let i = start + 1; i < pairs.length; i++) {
      const p = pairs[i];
      if (p.code === 0) {
        if (cur) records.push(cur);
        if (p.value === 'ENDSEC') {
          cur = null;
          break;
        }
        cur = { type: p.value, codes: [] };
      } else if (cur) {
        cur.codes.push(p);
      }
    }
    if (cur) records.push(cur);
  }

  const common = (r: Rec) => {
    const get = (c: number) => r.codes.find((x) => x.code === c)?.value;
    const color = get(62);
    return {
      cad_layer: (get(8) || '0').trim(),
      entity_type: r.type,
      handle: get(5),
      color: color !== undefined ? parseInt(color, 10) : undefined,
    };
  };

  for (let k = 0; k < records.length; k++) {
    const r = records[k];
    const get = (c: number) => r.codes.find((x) => x.code === c)?.value;
    const all = (c: number) => r.codes.filter((x) => x.code === c).map((x) => x.value);
    switch (r.type) {
      case 'LINE': {
        const a = [num(get(10)), num(get(20))];
        const b = [num(get(11)), num(get(21))];
        const za = num(get(30));
        const zb = num(get(31));
        if ([...a, ...b].some((v) => !Number.isFinite(v))) break;
        const hasZ = Number.isFinite(za) && Number.isFinite(zb) && (za !== 0 || zb !== 0);
        features.push({
          type: 'Feature',
          properties: { ...common(r), z: hasZ ? za : null },
          geometry: { type: 'LineString', coordinates: hasZ ? [[...a, za], [...b, zb]] : [a, b] },
        });
        break;
      }
      case 'LWPOLYLINE': {
        const flags = parseInt(get(70) || '0', 10);
        const closed = (flags & 1) === 1;
        const elev = num(get(38));
        const verts: number[][] = [];
        const bulges: number[] = [];
        let pendingX: number | null = null;
        let lastBulge = 0;
        for (const c of r.codes) {
          if (c.code === 10) {
            if (pendingX !== null) {
              /* x without y – skip */
            }
            pendingX = num(c.value);
          } else if (c.code === 20 && pendingX !== null) {
            verts.push([pendingX, num(c.value)]);
            bulges.push(0);
            pendingX = null;
          } else if (c.code === 42 && verts.length > 0) {
            lastBulge = num(c.value) || 0;
            bulges[verts.length - 1] = lastBulge;
          }
        }
        void lastBulge;
        if (verts.length < 2) break;
        const pts: number[][] = [];
        let approximated = false;
        for (let v = 0; v < verts.length; v++) {
          pts.push(verts[v]);
          const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
          if (nextIdx >= 0 && bulges[v]) {
            pts.push(...bulgePoints(verts[v], verts[nextIdx], bulges[v]));
            approximated = true;
          }
        }
        const hasZ = Number.isFinite(elev) && elev !== 0;
        const withZ = (p: number[]) => (hasZ ? [p[0], p[1], elev] : p);
        if (closed && pts.length >= 3) {
          const ring = [...pts, pts[0]].map(withZ);
          features.push({ type: 'Feature', properties: { ...common(r), closed: true, z: hasZ ? elev : null, approximated }, geometry: { type: 'Polygon', coordinates: [ring] } });
        } else {
          features.push({ type: 'Feature', properties: { ...common(r), closed: false, z: hasZ ? elev : null, approximated }, geometry: { type: 'LineString', coordinates: pts.map(withZ) } });
        }
        break;
      }
      case 'POLYLINE': {
        const flags = parseInt(get(70) || '0', 10);
        if (flags & 16 || flags & 64) {
          unsupported['POLYLINE(mesh)'] = (unsupported['POLYLINE(mesh)'] || 0) + 1;
          // skip following vertices
          while (records[k + 1] && records[k + 1].type === 'VERTEX') k++;
          break;
        }
        const closed = (flags & 1) === 1;
        const verts: number[][] = [];
        let anyZ = false;
        while (records[k + 1] && records[k + 1].type === 'VERTEX') {
          k++;
          const vr = records[k];
          const vget = (c: number) => vr.codes.find((x) => x.code === c)?.value;
          const x = num(vget(10));
          const y = num(vget(20));
          const z = num(vget(30));
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          if (Number.isFinite(z) && z !== 0) anyZ = true;
          verts.push([x, y, Number.isFinite(z) ? z : 0]);
        }
        if (records[k + 1]?.type === 'SEQEND') k++;
        if (verts.length < 2) break;
        const pts = anyZ ? verts : verts.map((v) => [v[0], v[1]]);
        if (closed && pts.length >= 3) {
          features.push({ type: 'Feature', properties: { ...common(r), closed: true, z: anyZ ? verts[0][2] : null }, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });
        } else {
          features.push({ type: 'Feature', properties: { ...common(r), closed: false, z: anyZ ? verts[0][2] : null }, geometry: { type: 'LineString', coordinates: pts } });
        }
        break;
      }
      case 'POINT': {
        const x = num(get(10));
        const y = num(get(20));
        const z = num(get(30));
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        const hasZ = Number.isFinite(z);
        features.push({ type: 'Feature', properties: { ...common(r), z: hasZ ? z : null }, geometry: { type: 'Point', coordinates: hasZ ? [x, y, z] : [x, y] } });
        break;
      }
      case 'CIRCLE':
      case 'ARC': {
        const cx = num(get(10));
        const cy = num(get(20));
        const rad = num(get(40));
        if (![cx, cy, rad].every(Number.isFinite) || rad <= 0) break;
        if (r.type === 'CIRCLE') {
          const ring = arcPoints(cx, cy, rad, 0, 360, 64);
          ring[ring.length - 1] = ring[0];
          features.push({ type: 'Feature', properties: { ...common(r), closed: true, approximated: true }, geometry: { type: 'Polygon', coordinates: [ring] } });
        } else {
          features.push({ type: 'Feature', properties: { ...common(r), approximated: true }, geometry: { type: 'LineString', coordinates: arcPoints(cx, cy, rad, num(get(50)) || 0, num(get(51)) || 0) } });
        }
        break;
      }
      case 'TEXT':
      case 'MTEXT': {
        const x = num(get(10));
        const y = num(get(20));
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        const txt = [...all(3), get(1) || '']
          .join('')
          .replace(/\\P/g, '\n')
          .replace(/\{\\[^;]*;|\}/g, '')
          .trim();
        features.push({ type: 'Feature', properties: { ...common(r), text: txt }, geometry: { type: 'Point', coordinates: [x, y] } });
        break;
      }
      case 'INSERT': {
        const x = num(get(10));
        const y = num(get(20));
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        const attributes: Record<string, string> = {};
        const hasAttribs = get(66) === '1';
        if (hasAttribs) {
          while (records[k + 1] && records[k + 1].type === 'ATTRIB') {
            k++;
            const ar = records[k];
            const tag = ar.codes.find((c) => c.code === 2)?.value;
            const val = ar.codes.find((c) => c.code === 1)?.value;
            if (tag) attributes[tag] = val ?? '';
          }
          if (records[k + 1]?.type === 'SEQEND') k++;
        }
        features.push({
          type: 'Feature',
          properties: { ...common(r), block: get(2), attributes: Object.keys(attributes).length ? attributes : undefined },
          geometry: { type: 'Point', coordinates: [x, y] },
        });
        break;
      }
      case '3DFACE':
      case 'SOLID': {
        const corners: number[][] = [];
        for (const [cx, cy, cz] of [
          [10, 20, 30],
          [11, 21, 31],
          [12, 22, 32],
          [13, 23, 33],
        ]) {
          const x = num(get(cx));
          const y = num(get(cy));
          const z = num(get(cz));
          if (Number.isFinite(x) && Number.isFinite(y)) corners.push(Number.isFinite(z) ? [x, y, z] : [x, y]);
        }
        const uniq = corners.filter((c, i) => i === 0 || c[0] !== corners[i - 1][0] || c[1] !== corners[i - 1][1]);
        if (uniq.length >= 3) {
          features.push({ type: 'Feature', properties: { ...common(r), closed: true }, geometry: { type: 'Polygon', coordinates: [[...uniq, uniq[0]]] } });
        }
        break;
      }
      case 'VERTEX':
      case 'SEQEND':
      case 'ATTRIB':
        break;
      default:
        unsupported[r.type] = (unsupported[r.type] || 0) + 1;
    }
  }

  const layerMap = new Map<string, { count: number; types: Set<string> }>();
  for (const f of features) {
    const e = layerMap.get(f.properties.cad_layer) || { count: 0, types: new Set<string>() };
    e.count++;
    e.types.add(f.geometry.type);
    layerMap.set(f.properties.cad_layer, e);
  }

  const unsupportedList = Object.entries(unsupported);
  if (unsupportedList.length) {
    warnings.push(`Unsupported DXF entities ignored: ${unsupportedList.map(([t, n]) => `${t}×${n}`).join(', ')}`);
  }
  if (insUnitsCode === null || insUnitsCode === 0) {
    warnings.push('Drawing units are not declared ($INSUNITS). Coordinates are used as stored.');
  }

  return {
    units: insUnitsCode !== null ? INSUNITS[insUnitsCode] || `code ${insUnitsCode}` : 'undeclared',
    insUnitsCode,
    extents: extMin && extMax && extMin.every(Number.isFinite) && extMax.every(Number.isFinite) ? { min: extMin, max: extMax } : null,
    layers: [...layerMap.entries()].map(([name, e]) => ({ name, featureCount: e.count, geometryTypes: [...e.types] })),
    features,
    unsupported,
    warnings,
  };
}
