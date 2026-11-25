/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Facility site suitability on EPIC analysis cells.
 * Each criterion uses an actual indicator; a criterion whose data or standard is
 * missing is reported as NOT EVALUATED (it never passes or fails by default).
 */

import type { EpicAnalysisCell, EpicAnalysisResult, NormSectorId } from '../../types/index.ts';
import { URBAN_EQUIPMENT_NORMS } from '../../data/urbanStandardsDZ.ts';
import { sectorServiceRadius } from './diagnosisEngine.ts';

export type FacilityKind = 'school' | 'health' | 'park' | 'sports' | 'market' | 'public_service';

export const FACILITY_KIND_SECTOR: Record<FacilityKind, NormSectorId> = {
  school: 'enseignement',
  health: 'sante',
  park: 'voirie_espaces_verts',
  sports: 'jeunesse_sport',
  market: 'commerce_services',
  public_service: 'administration_securite',
};

export type CriterionStatus = 'pass' | 'warn' | 'fail' | 'not_evaluated';
export type SuitabilityVerdict = 'suitable' | 'conditional' | 'not_suitable';

export interface CriterionResult {
  id: 'area' | 'road_access' | 'existing_service' | 'demand' | 'water_constraint' | 'slope';
  status: CriterionStatus;
  detail: string;
}

export interface CellSuitability {
  cellId: string;
  verdict: SuitabilityVerdict;
  score: number; // share of evaluated criteria that pass (warn = 0.5)
  freeAreaM2: number;
  criteria: CriterionResult[];
}

export interface SuitabilityResult {
  status: 'success' | 'no_data';
  kind: FacilityKind;
  requiredAreaM2: number | null;
  requiredAreaRef: string | null;
  serviceRadiusM: number | null;
  serviceRadiusRef: string | null;
  cells: CellSuitability[];
}

/** Smallest configured site area for the sector (unit surface of the most local facility). */
export function sectorRequiredArea(sector: NormSectorId): { areaM2: number; ref: string } | null {
  const c = URBAN_EQUIPMENT_NORMS.filter((n) => n.sector === sector && Number.isFinite(n.unitSurfaceM2 as number) && (n.unitSurfaceM2 as number) > 0);
  if (!c.length) return null;
  const best = c.reduce((a, b) => ((a.unitSurfaceM2 as number) <= (b.unitSurfaceM2 as number) ? a : b));
  return { areaM2: best.unitSurfaceM2 as number, ref: `${best.code} — ${best.sourceCitation}` };
}

function neighbours(cells: EpicAnalysisCell[]): Map<string, EpicAnalysisCell[]> {
  const byIJ = new Map(cells.map((c) => [`${c.i},${c.j}`, c]));
  const out = new Map<string, EpicAnalysisCell[]>();
  for (const c of cells) {
    const list: EpicAnalysisCell[] = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const n = byIJ.get(`${c.i + di},${c.j + dj}`);
        if (n) list.push(n);
      }
    out.set(c.id, list);
  }
  return out;
}

export function evaluateSiteSuitability(params: {
  epic: EpicAnalysisResult | null | undefined;
  kind: FacilityKind;
  /** Optional user-provided minimum site area (m²) overriding the standard. */
  requiredAreaOverrideM2?: number | null;
  /** Optional maximum slope (%) – only evaluated when a slope value per cell is supplied. */
  slopeByCell?: Record<string, number>;
  maxSlopePct?: number | null;
}): SuitabilityResult {
  const { epic, kind } = params;
  const sector = FACILITY_KIND_SECTOR[kind];
  const stdArea = sectorRequiredArea(sector);
  const requiredAreaM2 = params.requiredAreaOverrideM2 && params.requiredAreaOverrideM2 > 0 ? params.requiredAreaOverrideM2 : stdArea?.areaM2 ?? null;
  const requiredAreaRef = params.requiredAreaOverrideM2 && params.requiredAreaOverrideM2 > 0 ? 'user value' : stdArea?.ref ?? null;
  const radius = sectorServiceRadius(sector);

  const base = {
    kind,
    requiredAreaM2,
    requiredAreaRef,
    serviceRadiusM: radius?.radiusM ?? null,
    serviceRadiusRef: radius?.ref ?? null,
  };
  if (!epic || !epic.cells?.length) return { status: 'no_data', ...base, cells: [] };

  const nb = neighbours(epic.cells);
  const distKey = kind === 'school' ? 'dist_school' : kind === 'health' ? 'dist_health' : null;
  const hasRoads = epic.roads.length > 0;
  const hasBuildings = epic.buildings.length > 0;

  const cells: CellSuitability[] = epic.cells.map((c) => {
    const criteria: CriterionResult[] = [];
    const coverage = c.ind.coverage_ratio ?? 0;
    const freeAreaM2 = Math.max(0, c.area * (1 - coverage) * (1 - (c.ind.water_share ?? 0)));

    // Area
    if (requiredAreaM2 === null) criteria.push({ id: 'area', status: 'not_evaluated', detail: 'Standard not configured (site area)' });
    else if (!hasBuildings) criteria.push({ id: 'area', status: 'not_evaluated', detail: 'No building data: free land unknown' });
    else
      criteria.push({
        id: 'area',
        status: freeAreaM2 >= requiredAreaM2 ? 'pass' : freeAreaM2 >= 0.6 * requiredAreaM2 ? 'warn' : 'fail',
        detail: `${Math.round(freeAreaM2)} m² free / ${requiredAreaM2} m² required`,
      });

    // Road access
    if (!hasRoads) criteria.push({ id: 'road_access', status: 'not_evaluated', detail: 'No road data' });
    else {
      const len = c.ind.road_length ?? 0;
      const dMajor = c.ind.dist_major_road;
      criteria.push({
        id: 'road_access',
        status: len > 0 ? 'pass' : dMajor !== null && dMajor < 300 ? 'warn' : 'fail',
        detail: `road length in cell ${Math.round(len)} m${dMajor !== null ? `, major road at ${Math.round(dMajor)} m` : ''}`,
      });
    }

    // Existing service (is the area already served?)
    if (!distKey) criteria.push({ id: 'existing_service', status: 'not_evaluated', detail: 'No accessibility indicator for this facility type' });
    else {
      const d = c.ind[distKey];
      if (d === null || !radius) criteria.push({ id: 'existing_service', status: 'not_evaluated', detail: d === null ? 'Existing facilities not loaded' : 'Standard not configured (service radius)' });
      else criteria.push({ id: 'existing_service', status: d > radius.radiusM ? 'pass' : d > radius.radiusM / 2 ? 'warn' : 'fail', detail: `nearest existing at ${Math.round(d)} m (radius ${radius.radiusM} m)` });
    }

    // Demand: buildings in the 3×3 neighbourhood
    if (!hasBuildings) criteria.push({ id: 'demand', status: 'not_evaluated', detail: 'No building data' });
    else {
      const nbCount = (nb.get(c.id) || []).reduce((s, n) => s + (n.ind.bld_count ?? 0), 0);
      criteria.push({ id: 'demand', status: nbCount >= 20 ? 'pass' : nbCount > 0 ? 'warn' : 'fail', detail: `${nbCount} buildings in the 3×3 neighbourhood` });
    }

    // Water constraint
    const ws = c.ind.water_share ?? 0;
    criteria.push({ id: 'water_constraint', status: ws > 0.3 ? 'fail' : ws > 0.05 ? 'warn' : 'pass', detail: `water share ${(ws * 100).toFixed(0)} %` });

    // Slope (only with terrain data)
    const slope = params.slopeByCell?.[c.id];
    if (slope === undefined || params.maxSlopePct == null) criteria.push({ id: 'slope', status: 'not_evaluated', detail: 'No terrain model for this area' });
    else criteria.push({ id: 'slope', status: slope <= params.maxSlopePct ? 'pass' : slope <= params.maxSlopePct * 1.5 ? 'warn' : 'fail', detail: `mean slope ${slope.toFixed(1)} % (max ${params.maxSlopePct} %)` });

    const evaluated = criteria.filter((k) => k.status !== 'not_evaluated');
    const score = evaluated.length ? evaluated.reduce((s, k) => s + (k.status === 'pass' ? 1 : k.status === 'warn' ? 0.5 : 0), 0) / evaluated.length : 0;
    const anyFail = evaluated.some((k) => k.status === 'fail');
    const anyWarn = evaluated.some((k) => k.status === 'warn');
    const verdict: SuitabilityVerdict = anyFail || evaluated.length === 0 ? 'not_suitable' : anyWarn ? 'conditional' : 'suitable';
    return { cellId: c.id, verdict, score, freeAreaM2, criteria };
  });

  cells.sort((a, b) => b.score - a.score || b.freeAreaM2 - a.freeAreaM2);
  return { status: 'success', ...base, cells };
}
