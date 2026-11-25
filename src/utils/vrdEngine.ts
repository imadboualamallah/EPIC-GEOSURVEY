/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * VRD network calculations (deterministic, traceable).
 *   - Gravity pipes (stormwater / sewer): slope, Manning full-flow capacity & velocity, cover depth,
 *     trench excavation (when ground & invert levels are known), design-flow check.
 *   - Roads: length, longitudinal grade, carriageway area, pavement structure volume.
 *   - Pressure / other networks: lengths by diameter.
 * Missing inputs leave results null with an explicit reason – nothing is assumed.
 */

import type { QuantityTakeoffItem, VrdNetwork, VrdNode, VrdSegment } from '../types/index.ts';

export interface VrdSegmentResult {
  segmentId: string;
  from: string;
  to: string;
  lengthM: number | null;
  slopePct: number | null;
  capacityLs: number | null;
  velocityMs: number | null;
  coverFromM: number | null;
  coverToM: number | null;
  excavationM3: number | null;
  carriagewayAreaM2: number | null;
  pavementVolumeM3: number | null;
  issues: string[];
}

export interface VrdNetworkSummary {
  totalLengthM: number;
  segments: VrdSegmentResult[];
  lengthByDiameter: Record<string, number>;
  totalExcavationM3: number | null;
  totalCarriagewayM2: number | null;
  totalPavementM3: number | null;
  errors: number;
}

const isGravity = (t: VrdNetwork['type']) => t === 'stormwater' || t === 'sewer';

export function segmentLength(seg: VrdSegment, a?: VrdNode, b?: VrdNode): number | null {
  if (seg.lengthM && seg.lengthM > 0) return seg.lengthM;
  if (a && b && [a.x, a.y, b.x, b.y].every((v) => Number.isFinite(v))) return Math.hypot((b.x as number) - (a.x as number), (b.y as number) - (a.y as number));
  return null;
}

/** Manning full-flow for a circular pipe. D in metres, S in m/m. Returns Q (m³/s) and V (m/s). */
export function manningFullFlow(diameterM: number, slope: number, n: number): { q: number; v: number } {
  const A = (Math.PI * diameterM * diameterM) / 4;
  const R = diameterM / 4;
  const v = (1 / n) * Math.pow(R, 2 / 3) * Math.sqrt(slope);
  return { q: v * A, v };
}

export function computeVrdNetwork(net: VrdNetwork): VrdNetworkSummary {
  const nodes = new Map(net.nodes.map((n) => [n.id, n]));
  const results: VrdSegmentResult[] = [];
  const lengthByDiameter: Record<string, number> = {};
  let totalLength = 0;
  let exc = 0;
  let excKnown = true;
  let carr = 0;
  let carrKnown = true;
  let pav = 0;
  let pavKnown = true;
  let errors = 0;

  for (const s of net.segments) {
    const a = nodes.get(s.fromNodeId);
    const b = nodes.get(s.toNodeId);
    const issues: string[] = [];
    const L = segmentLength(s, a, b);
    if (L === null) issues.push('length unknown (no length and no node coordinates)');
    else totalLength += L;

    let slopePct: number | null = null;
    let capacityLs: number | null = null;
    let velocityMs: number | null = null;
    let coverFromM: number | null = null;
    let coverToM: number | null = null;
    let excavationM3: number | null = null;
    let carriagewayAreaM2: number | null = null;
    let pavementVolumeM3: number | null = null;

    const hasInv = a && b && Number.isFinite(a.invertZ) && Number.isFinite(b.invertZ);
    if (L && hasInv) slopePct = (((a!.invertZ as number) - (b!.invertZ as number)) / L) * 100;

    if (s.diameterMm && s.diameterMm > 0 && L) {
      const k = `Ø${s.diameterMm}`;
      lengthByDiameter[k] = (lengthByDiameter[k] || 0) + L;
    }

    if (isGravity(net.type)) {
      if (slopePct === null) issues.push('slope unknown (invert levels missing)');
      else if (slopePct <= 0) {
        issues.push('adverse or zero slope: gravity flow impossible');
        errors++;
      }
      if (!s.diameterMm) issues.push('diameter missing');
      if (!s.manningN) issues.push('Manning n missing');
      if (slopePct !== null && slopePct > 0 && s.diameterMm && s.manningN) {
        const r = manningFullFlow(s.diameterMm / 1000, slopePct / 100, s.manningN);
        capacityLs = r.q * 1000;
        velocityMs = r.v;
        if (net.designFlowLs && net.designFlowLs > capacityLs) {
          issues.push(`design flow ${net.designFlowLs} L/s exceeds full-flow capacity`);
          errors++;
        }
      }
      const D = s.diameterMm ? s.diameterMm / 1000 : null;
      if (D !== null && a && Number.isFinite(a.groundZ) && Number.isFinite(a.invertZ)) coverFromM = (a.groundZ as number) - (a.invertZ as number) - D;
      if (D !== null && b && Number.isFinite(b.groundZ) && Number.isFinite(b.invertZ)) coverToM = (b.groundZ as number) - (b.invertZ as number) - D;
      if (coverFromM !== null && coverFromM < 0) {
        issues.push('pipe above ground at upstream node');
        errors++;
      }
      if (coverToM !== null && coverToM < 0) {
        issues.push('pipe above ground at downstream node');
        errors++;
      }
    }

    if (net.type !== 'road') {
      const depthA = a && Number.isFinite(a.groundZ) && Number.isFinite(a.invertZ) ? (a.groundZ as number) - (a.invertZ as number) : null;
      const depthB = b && Number.isFinite(b.groundZ) && Number.isFinite(b.invertZ) ? (b.groundZ as number) - (b.invertZ as number) : null;
      if (L && s.trenchWidthM && depthA !== null && depthB !== null) excavationM3 = L * s.trenchWidthM * ((depthA + depthB) / 2);
      else excKnown = false;
      if (excavationM3 !== null) exc += excavationM3;
    } else {
      if (L && s.carriagewayWidthM) {
        carriagewayAreaM2 = L * s.carriagewayWidthM;
        carr += carriagewayAreaM2;
        if (s.pavementThicknessM) {
          pavementVolumeM3 = carriagewayAreaM2 * s.pavementThicknessM;
          pav += pavementVolumeM3;
        } else pavKnown = false;
      } else {
        carrKnown = false;
        pavKnown = false;
        issues.push('carriageway width missing');
      }
    }

    results.push({
      segmentId: s.id,
      from: a?.label || s.fromNodeId,
      to: b?.label || s.toNodeId,
      lengthM: L,
      slopePct,
      capacityLs,
      velocityMs,
      coverFromM,
      coverToM,
      excavationM3,
      carriagewayAreaM2,
      pavementVolumeM3,
      issues,
    });
  }

  return {
    totalLengthM: totalLength,
    segments: results,
    lengthByDiameter,
    totalExcavationM3: net.type === 'road' ? null : excKnown && net.segments.length ? exc : exc > 0 ? exc : null,
    totalCarriagewayM2: net.type === 'road' ? (carrKnown ? carr : carr > 0 ? carr : null) : null,
    totalPavementM3: net.type === 'road' ? (pavKnown ? pav : pav > 0 ? pav : null) : null,
    errors,
  };
}

const CATEGORY: Record<VrdNetwork['type'], QuantityTakeoffItem['category']> = {
  road: 'voirie_chaussee',
  stormwater: 'assainissement_pluvial',
  sewer: 'assainissement_pluvial',
  water: 'eau_potable_aep',
  lighting: 'eclairage_public',
  other: 'terrassement',
};

/**
 * BOQ lines generated from computed quantities. Unit prices are left at 0:
 * the user enters actual prices (no invented costs).
 */
export function vrdNetworkToBoqItems(net: VrdNetwork, projectId: string, studyId?: string): QuantityTakeoffItem[] {
  const sum = computeVrdNetwork(net);
  const items: QuantityTakeoffItem[] = [];
  const base = (code: string, description: string, unit: QuantityTakeoffItem['unit'], quantity: number, category = CATEGORY[net.type]): QuantityTakeoffItem => ({
    id: `boq_vrd_${net.id}_${code}`,
    projectId,
    studyId,
    category,
    itemCode: code,
    description,
    unit,
    quantity: Math.round(quantity * 100) / 100,
    unitPriceDZD: 0,
    totalDZD: 0,
    sourceRef: { kind: 'vrd_network', id: net.id },
    notes: `Generated from VRD network "${net.name}"`,
  });
  const prefix = net.type.slice(0, 3).toUpperCase();
  if (net.type === 'road') {
    if (sum.totalCarriagewayM2) items.push(base(`${prefix}-CH`, `${net.name} — chaussée (surface)`, 'm²', sum.totalCarriagewayM2));
    if (sum.totalPavementM3) items.push(base(`${prefix}-CS`, `${net.name} — corps de chaussée`, 'm³', sum.totalPavementM3));
    if (sum.totalLengthM) items.push(base(`${prefix}-L`, `${net.name} — linéaire de voie`, 'ml', sum.totalLengthM));
  } else {
    const diam = Object.entries(sum.lengthByDiameter);
    if (diam.length) for (const [d, L] of diam) items.push(base(`${prefix}-${d.replace('Ø', 'D')}`, `${net.name} — conduite ${d}`, 'ml', L));
    else if (sum.totalLengthM) items.push(base(`${prefix}-L`, `${net.name} — linéaire réseau`, 'ml', sum.totalLengthM));
    if (sum.totalExcavationM3) items.push(base(`${prefix}-TR`, `${net.name} — déblai tranchée`, 'm³', sum.totalExcavationM3, 'terrassement'));
    if (isGravity(net.type) || net.type === 'water') {
      const nodesCount = net.nodes.length;
      if (nodesCount) items.push(base(`${prefix}-RG`, `${net.name} — regards / nœuds`, 'u', nodesCount));
    }
  }
  return items;
}
