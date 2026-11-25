/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Survey points from files (total station / GNSS exports): CSV, TXT, XYZ.
 *   Accepted layouts (separator: space, tab, comma, semicolon):
 *     P,X,Y,Z[,code]   |   X,Y,Z[,code]   |   header row with columns (id/point, x/e/easting, y/n/northing, z/h/elev, code)
 * Coordinates are kept in the file's projected CRS (declared by the user). No geoid / height
 * transformation is applied. Points without Z are kept but flagged invalid for terrain.
 *
 * Also: GNSS trajectory → survey points by averaging static occupations, and
 *       cross-sections perpendicular to an alignment.
 */

import type { DemRaster, TerrainSurveyPoint } from '../../../types/index.ts';
import { sampleDemElevation } from './dem.ts';

export interface SurveyFileParseResult {
  points: TerrainSurveyPoint[];
  warnings: string[];
  duplicates: number;
  missingZ: number;
  layout: string;
}

function makePoint(id: string, x: number, y: number, z: number, code: string | undefined, idx: number): TerrainSurveyPoint {
  const hasZ = Number.isFinite(z);
  return {
    id: `sf_${idx}_${id}`,
    pointId: id,
    easting: x,
    northing: y,
    height: hasZ ? z : NaN,
    elevation: hasZ ? z : NaN,
    heightSource: 'Survey_File_Height_AsIs',
    latitude: NaN,
    longitude: NaN,
    quality: 1,
    status: 'Fix',
    timestamp: '',
    sdHorizM: NaN,
    sdVertM: NaN,
    satellites: 0,
    ratio: 0,
    isValid: Number.isFinite(x) && Number.isFinite(y) && hasZ,
    invalidReason: !Number.isFinite(x) || !Number.isFinite(y) ? 'invalid_coordinates' : !hasZ ? 'missing_z' : undefined,
    origin: 'survey_file',
    code,
  };
}

export function parseSurveyPointsFile(text: string): SurveyFileParseResult {
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
  if (!lines.length) return { points: [], warnings: ['Empty file.'], duplicates: 0, missingZ: 0, layout: 'empty' };

  const split = (l: string) => l.split(/[;\t,]+|\s+/).map((s) => s.trim()).filter((s) => s.length > 0);
  const first = split(lines[0]);
  const headerLike = first.some((t) => /^[a-zA-Z_]/.test(t) && !/^[+-]?\d/.test(t)) && first.filter((t) => Number.isFinite(Number(t))).length < 2;

  let idx = { id: -1, x: -1, y: -1, z: -1, code: -1 };
  let start = 0;
  let layout = '';
  if (headerLike) {
    const h = first.map((t) => t.toLowerCase());
    idx = {
      id: h.findIndex((c) => /^(id|p|pt|point|name|nom|num|no)$/.test(c)),
      x: h.findIndex((c) => /^(x|e|easting|est|east)$/.test(c)),
      y: h.findIndex((c) => /^(y|n|northing|nord|north)$/.test(c)),
      z: h.findIndex((c) => /^(z|h|elev|elevation|alt|altitude|cote)$/.test(c)),
      code: h.findIndex((c) => /^(code|desc|description|type)$/.test(c)),
    };
    start = 1;
    layout = 'header';
    if (idx.x < 0 || idx.y < 0) return { points: [], warnings: ['Header found but no X/Y (E/N) columns.'], duplicates: 0, missingZ: 0, layout };
  } else {
    const firstNum = Number(first[0]);
    // "P X Y Z code": first token non numeric, or 4+ numeric tokens where the first is a small integer id
    if (!Number.isFinite(firstNum) || (first.length >= 4 && Number.isInteger(firstNum) && Math.abs(Number(first[1])) > 1000 && Math.abs(firstNum) < 1e6)) {
      idx = { id: 0, x: 1, y: 2, z: 3, code: 4 };
      layout = 'P,X,Y,Z[,code]';
    } else {
      idx = { id: -1, x: 0, y: 1, z: 2, code: 3 };
      layout = 'X,Y,Z[,code]';
    }
  }

  const points: TerrainSurveyPoint[] = [];
  const seen = new Map<string, number>();
  let duplicates = 0;
  let missingZ = 0;
  let bad = 0;
  for (let i = start; i < lines.length; i++) {
    const t = split(lines[i]);
    const x = Number(t[idx.x]);
    const y = Number(t[idx.y]);
    const z = idx.z >= 0 ? Number(t[idx.z]) : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      bad++;
      continue;
    }
    const id = idx.id >= 0 && t[idx.id] ? t[idx.id] : String(points.length + 1);
    const key = `${x.toFixed(3)},${y.toFixed(3)}`;
    if (seen.has(key)) duplicates++;
    seen.set(key, (seen.get(key) || 0) + 1);
    if (!Number.isFinite(z)) missingZ++;
    points.push(makePoint(id, x, y, z, idx.code >= 0 ? t[idx.code] : undefined, i));
  }
  if (bad) warnings.push(`${bad} line(s) without valid X/Y skipped.`);
  if (duplicates) warnings.push(`${duplicates} duplicate planimetric position(s) (same X/Y at mm level).`);
  if (missingZ) warnings.push(`${missingZ} point(s) without elevation (excluded from terrain).`);
  const geographic = points.length > 0 && points.every((p) => Math.abs(p.easting) <= 180 && Math.abs(p.northing) <= 90);
  if (geographic) warnings.push('Coordinates look geographic (degrees). Terrain modelling requires projected metric coordinates.');
  return { points, warnings, duplicates, missingZ, layout };
}

/**
 * Collapses a GNSS epoch stream into survey points: consecutive epochs whose horizontal
 * spread stays within `maxSpreadM` form one occupation (static / stop-and-go). The mean
 * position is kept only if the occupation has at least `minEpochs` epochs.
 * Kinematic trajectory epochs (moving receiver) are therefore NOT turned into points.
 */
export function aggregateGnssOccupations(
  points: TerrainSurveyPoint[],
  options?: { maxSpreadM?: number; minEpochs?: number }
): { points: TerrainSurveyPoint[]; occupations: number; discardedEpochs: number } {
  const maxSpread = options?.maxSpreadM ?? 0.05;
  const minEpochs = options?.minEpochs ?? 5;
  const out: TerrainSurveyPoint[] = [];
  let group: TerrainSurveyPoint[] = [];
  let discarded = 0;

  const flush = () => {
    if (group.length >= minEpochs) {
      const n = group.length;
      const mean = (f: (p: TerrainSurveyPoint) => number) => group.reduce((s, p) => s + f(p), 0) / n;
      const e = mean((p) => p.easting);
      const nn = mean((p) => p.northing);
      const z = mean((p) => p.elevation);
      const sdZ = Math.sqrt(group.reduce((s, p) => s + (p.elevation - z) ** 2, 0) / n);
      const sdH = Math.sqrt(group.reduce((s, p) => s + (p.easting - e) ** 2 + (p.northing - nn) ** 2, 0) / n);
      const worstQ = group.reduce<number>((q, p) => Math.max(q, p.quality), 1) as TerrainSurveyPoint['quality'];
      out.push({
        ...group[0],
        id: `occ_${out.length + 1}_${group[0].id}`,
        pointId: group[0].pointId || `OCC${out.length + 1}`,
        easting: e,
        northing: nn,
        height: mean((p) => p.height),
        elevation: z,
        latitude: mean((p) => p.latitude),
        longitude: mean((p) => p.longitude),
        quality: worstQ,
        sdHorizM: sdH,
        sdVertM: sdZ,
        isValid: Number.isFinite(e) && Number.isFinite(nn) && Number.isFinite(z),
        origin: 'gnss_occupation',
        epochCount: n,
      });
    } else {
      discarded += group.length;
    }
    group = [];
  };

  for (const p of points) {
    if (!p.isValid) {
      flush();
      discarded++;
      continue;
    }
    if (group.length === 0) {
      group.push(p);
      continue;
    }
    const cx = group.reduce((s, q) => s + q.easting, 0) / group.length;
    const cy = group.reduce((s, q) => s + q.northing, 0) / group.length;
    if (Math.hypot(p.easting - cx, p.northing - cy) <= maxSpread) group.push(p);
    else {
      flush();
      group.push(p);
    }
  }
  flush();
  return { points: out, occupations: out.length, discardedEpochs: discarded };
}

export interface CrossSectionSample {
  offsetM: number; // negative = left of alignment
  groundZ: number | null;
}

export interface CrossSection {
  chainageM: number;
  centerE: number;
  centerN: number;
  centerZ: number | null;
  samples: CrossSectionSample[];
  /** Design level at the centre (flat) and the resulting cut / fill areas (m²) when provided. */
  designZ: number | null;
  cutAreaM2: number | null;
  fillAreaM2: number | null;
}

/**
 * Cross-sections perpendicular to a polyline alignment, sampled on the DEM.
 * If designZ is provided, cut/fill areas are integrated with the trapezoidal rule
 * over the sampled half-width (flat design platform).
 */
export function computeCrossSections(
  dem: DemRaster,
  alignment: [number, number][],
  options: { intervalM: number; halfWidthM: number; stepM?: number; designZ?: number | null }
): CrossSection[] {
  if (alignment.length < 2 || !(options.intervalM > 0) || !(options.halfWidthM > 0)) return [];
  const step = options.stepM && options.stepM > 0 ? options.stepM : Math.max(0.25, dem.cellSizeM / 2);
  const segs: Array<{ a: [number, number]; b: [number, number]; len: number; start: number }> = [];
  let total = 0;
  for (let i = 1; i < alignment.length; i++) {
    const a = alignment[i - 1];
    const b = alignment[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > 1e-6) segs.push({ a, b, len, start: total });
    total += len;
  }
  const out: CrossSection[] = [];
  const designZ = options.designZ ?? null;
  for (let ch = 0; ch <= total + 1e-6; ch += options.intervalM) {
    const seg = segs.find((s) => ch >= s.start - 1e-9 && ch <= s.start + s.len + 1e-9) || segs[segs.length - 1];
    const t = Math.min(1, Math.max(0, (ch - seg.start) / seg.len));
    const cx = seg.a[0] + (seg.b[0] - seg.a[0]) * t;
    const cy = seg.a[1] + (seg.b[1] - seg.a[1]) * t;
    const ux = (seg.b[0] - seg.a[0]) / seg.len;
    const uy = (seg.b[1] - seg.a[1]) / seg.len;
    const nx = -uy; // left normal
    const ny = ux;
    const samples: CrossSectionSample[] = [];
    for (let o = -options.halfWidthM; o <= options.halfWidthM + 1e-9; o += step) {
      samples.push({ offsetM: o, groundZ: sampleDemElevation(dem, cx + nx * o, cy + ny * o) });
    }
    let cut: number | null = null;
    let fill: number | null = null;
    if (designZ !== null && samples.every((s) => s.groundZ !== null)) {
      cut = 0;
      fill = 0;
      for (let k = 1; k < samples.length; k++) {
        const d0 = (samples[k - 1].groundZ as number) - designZ;
        const d1 = (samples[k].groundZ as number) - designZ;
        const w = samples[k].offsetM - samples[k - 1].offsetM;
        cut += (w * (Math.max(0, d0) + Math.max(0, d1))) / 2;
        fill += (w * (Math.max(0, -d0) + Math.max(0, -d1))) / 2;
      }
    }
    out.push({ chainageM: ch, centerE: cx, centerN: cy, centerZ: sampleDemElevation(dem, cx, cy), samples, designZ, cutAreaM2: cut, fillAreaM2: fill });
  }
  return out;
}

/** Average-end-area earthwork volumes between consecutive cross-sections. */
export function crossSectionVolumes(sections: CrossSection[]): { cutM3: number | null; fillM3: number | null } {
  if (sections.length < 2 || sections.some((s) => s.cutAreaM2 === null || s.fillAreaM2 === null)) return { cutM3: null, fillM3: null };
  let cut = 0;
  let fill = 0;
  for (let i = 1; i < sections.length; i++) {
    const L = sections[i].chainageM - sections[i - 1].chainageM;
    cut += (L * ((sections[i - 1].cutAreaM2 as number) + (sections[i].cutAreaM2 as number))) / 2;
    fill += (L * ((sections[i - 1].fillAreaM2 as number) + (sections[i].fillAreaM2 as number))) / 2;
  }
  return { cutM3: cut, fillM3: fill };
}
