/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Deterministic spatial urban diagnosis.
 *
 * Consumes ONLY computed results:
 *   EPIC analysis cells (indicators) + programming synthesis + configured standards.
 * Every finding lists the cells concerned (so it can be located on the map),
 * the metric, the threshold and its source. Missing data produce DATA GAPS,
 * never deficits.
 */

import type { EngineStatus, EpicAnalysisResult, ProgrammingSynthesis, EquipmentNormSpec, NormSectorId } from '../../types/index.ts';
import { URBAN_EQUIPMENT_NORMS } from '../../data/urbanStandardsDZ.ts';

export type FindingKind =
  | 'facility_access_gap'
  | 'high_density'
  | 'low_green'
  | 'no_road_access'
  | 'development_opportunity'
  | 'programming_deficit'
  | 'programming_surplus';

export interface SpatialFinding {
  id: string;
  kind: FindingKind;
  severity: 'high' | 'medium' | 'low';
  /** Cells concerned (empty for non-spatial programming findings). */
  cellIds: string[];
  metric: string;
  value: string;
  threshold?: string;
  standardRef?: string;
  label: { ar: string; fr: string; en: string };
}

export interface DataGap {
  id: string;
  label: { ar: string; fr: string; en: string };
}

export interface SpatialDiagnosisResult {
  status: EngineStatus;
  findings: SpatialFinding[];
  dataGaps: DataGap[];
  builtCells: number;
  totalCells: number;
}

const L = (ar: string, fr: string, en: string) => ({ ar, fr, en });

/** Smallest configured service radius for a sector (most local facility), with its citation. */
export function sectorServiceRadius(sector: NormSectorId, norms: EquipmentNormSpec[] = URBAN_EQUIPMENT_NORMS): { radiusM: number; ref: string } | null {
  const candidates = norms.filter((n) => n.sector === sector && Number.isFinite(n.serviceRadiusMaxM as number) && (n.serviceRadiusMaxM as number) > 0);
  if (!candidates.length) return null;
  const best = candidates.reduce((a, b) => ((a.serviceRadiusMaxM as number) <= (b.serviceRadiusMaxM as number) ? a : b));
  return { radiusM: best.serviceRadiusMaxM as number, ref: `${best.code} — ${best.sourceCitation}` };
}

export function runSpatialDiagnosis(params: {
  epic: EpicAnalysisResult | null | undefined;
  programming?: ProgrammingSynthesis | null;
  norms?: EquipmentNormSpec[];
  /** Coverage ratio above which a cell is flagged as dense. User-configurable; null disables the rule. */
  denseCoverageThreshold?: number | null;
}): SpatialDiagnosisResult {
  const { epic, programming } = params;
  const findings: SpatialFinding[] = [];
  const dataGaps: DataGap[] = [];

  if (!epic || !epic.cells || epic.cells.length === 0) {
    return { status: 'no_data', findings, dataGaps: [{ id: 'no_analysis', label: L('لم يُشغّل تحليل EPIC بعد.', 'L’analyse EPIC n’a pas encore été lancée.', 'EPIC analysis has not been run yet.') }], builtCells: 0, totalCells: 0 };
  }

  const cells = epic.cells;
  const built = cells.filter((c) => (c.ind.bld_count ?? 0) > 0);
  const allNull = (k: keyof (typeof cells)[number]['ind']) => cells.every((c) => c.ind[k] === null);

  if (epic.buildings.length === 0) {
    dataGaps.push({ id: 'buildings', label: L('لا توجد بيانات مبانٍ: لا يمكن تقييم الكثافة.', 'Aucune donnée bâtiment : densité non évaluable.', 'No building data: density cannot be assessed.') });
  }
  if (allNull('dist_school')) dataGaps.push({ id: 'schools', label: L('لا توجد مؤسسات تعليمية في البيانات المحمّلة.', 'Aucun établissement scolaire dans les données chargées.', 'No education facilities in the loaded data.') });
  if (allNull('dist_health')) dataGaps.push({ id: 'health', label: L('لا توجد مرافق صحية في البيانات المحمّلة.', 'Aucun équipement de santé dans les données chargées.', 'No health facilities in the loaded data.') });
  if (epic.roads.length === 0) dataGaps.push({ id: 'roads', label: L('لا توجد شبكة طرق في البيانات المحمّلة.', 'Aucune voirie dans les données chargées.', 'No road network in the loaded data.') });
  if (epic.green.length === 0) dataGaps.push({ id: 'green', label: L('لا توجد مساحات خضراء مرسومة: نسبة الخضرة غير قابلة للتفسير.', 'Aucun espace vert cartographié : part verte non interprétable.', 'No mapped green areas: green share cannot be interpreted.') });
  if (allNull('mean_levels') && epic.buildings.length > 0) dataGaps.push({ id: 'levels', label: L('عدد الطوابق غير متوفر: معامل شغل الأرض (FAR) غير محسوب.', 'Nombre de niveaux absent : COS (FAR) non calculé.', 'Building levels missing: floor-area ratio not computed.') });

  const share = (n: number) => (built.length ? n / built.length : 0);
  const sev = (r: number): SpatialFinding['severity'] => (r >= 0.3 ? 'high' : r >= 0.1 ? 'medium' : 'low');

  // 1. Facility accessibility gaps (radius from the standards database)
  const accessRules: Array<{ key: 'dist_school' | 'dist_health'; sector: NormSectorId; label: (n: number, r: number) => { ar: string; fr: string; en: string } }> = [
    { key: 'dist_school', sector: 'enseignement', label: (n, r) => L(`${n} خلية مبنية تبعد أكثر من ${r} م عن أقرب مؤسسة تعليمية`, `${n} cellules bâties à plus de ${r} m d’un établissement scolaire`, `${n} built cells farther than ${r} m from a school`) },
    { key: 'dist_health', sector: 'sante', label: (n, r) => L(`${n} خلية مبنية تبعد أكثر من ${r} م عن أقرب مرفق صحي`, `${n} cellules bâties à plus de ${r} m d’un équipement de santé`, `${n} built cells farther than ${r} m from a health facility`) },
  ];
  for (const rule of accessRules) {
    if (allNull(rule.key)) continue;
    const std = sectorServiceRadius(rule.sector, params.norms);
    if (!std) {
      dataGaps.push({ id: `std_${rule.sector}`, label: L(`المعيار غير مهيأ: نصف قطر خدمة قطاع ${rule.sector}.`, `Norme non configurée : rayon de desserte (${rule.sector}).`, `Standard not configured: service radius (${rule.sector}).`) });
      continue;
    }
    const far = built.filter((c) => (c.ind[rule.key] ?? -1) > std.radiusM);
    if (far.length) {
      findings.push({
        id: `access_${rule.key}`,
        kind: 'facility_access_gap',
        severity: sev(share(far.length)),
        cellIds: far.map((c) => c.id),
        metric: rule.key,
        value: `${far.length}/${built.length}`,
        threshold: `> ${std.radiusM} m`,
        standardRef: std.ref,
        label: rule.label(far.length, std.radiusM),
      });
    }
  }

  // 2. Built-up intensity (classifier output) + optional coverage threshold
  const high = cells.filter((c) => c.pred === 'High' && (c.ind.bld_count ?? 0) > 0);
  if (high.length) {
    findings.push({
      id: 'high_intensity',
      kind: 'high_density',
      severity: sev(share(high.length)),
      cellIds: high.map((c) => c.id),
      metric: 'pred = High',
      value: `${high.length}/${cells.length}`,
      label: L(`${high.length} خلية مصنفة عالية الكثافة العمرانية`, `${high.length} cellules classées à forte intensité bâtie`, `${high.length} cells classified as high built-up intensity`),
    });
  }
  if (params.denseCoverageThreshold != null) {
    const t = params.denseCoverageThreshold;
    const dense = built.filter((c) => (c.ind.coverage_ratio ?? 0) > t);
    if (dense.length) {
      findings.push({
        id: 'coverage_over',
        kind: 'high_density',
        severity: sev(share(dense.length)),
        cellIds: dense.map((c) => c.id),
        metric: 'coverage_ratio',
        value: `${dense.length}`,
        threshold: `> ${(t * 100).toFixed(0)} %`,
        standardRef: 'user threshold',
        label: L(`${dense.length} خلية تتجاوز نسبة الإشغال ${(t * 100).toFixed(0)}٪`, `${dense.length} cellules au-delà de ${(t * 100).toFixed(0)} % d’emprise`, `${dense.length} cells above ${(t * 100).toFixed(0)} % ground coverage`),
      });
    }
  }

  // 3. Low green (only interpretable when green areas were loaded)
  if (epic.green.length > 0) {
    const noGreen = built.filter((c) => (c.ind.green_share ?? 0) === 0 && (c.pred === 'High' || c.pred === 'Medium'));
    if (noGreen.length) {
      findings.push({
        id: 'low_green',
        kind: 'low_green',
        severity: sev(share(noGreen.length)),
        cellIds: noGreen.map((c) => c.id),
        metric: 'green_share = 0',
        value: `${noGreen.length}`,
        label: L(`${noGreen.length} خلية متوسطة/عالية الكثافة بدون أي مساحة خضراء مرسومة`, `${noGreen.length} cellules moyennes/denses sans espace vert cartographié`, `${noGreen.length} medium/high cells without any mapped green area`),
      });
    }
  }

  // 4. Road access (only when roads were loaded)
  if (epic.roads.length > 0) {
    const noRoad = built.filter((c) => (c.ind.road_length ?? 0) === 0);
    if (noRoad.length) {
      findings.push({
        id: 'no_road',
        kind: 'no_road_access',
        severity: sev(share(noRoad.length)),
        cellIds: noRoad.map((c) => c.id),
        metric: 'road_length = 0',
        value: `${noRoad.length}`,
        label: L(`${noRoad.length} خلية مبنية بدون أي مقطع طريق مرسوم`, `${noRoad.length} cellules bâties sans tronçon de voirie cartographié`, `${noRoad.length} built cells without any mapped road segment`),
      });
    }
  }

  // 5. Development opportunity: unbuilt cells with road frontage and no water (verify land status!)
  if (epic.buildings.length > 0 && epic.roads.length > 0) {
    const opp = cells.filter((c) => (c.ind.bld_count ?? 0) === 0 && (c.ind.road_length ?? 0) > 0 && (c.ind.water_share ?? 0) < 0.2 && c.area > 0.5 * c.fullArea);
    if (opp.length) {
      findings.push({
        id: 'opportunity',
        kind: 'development_opportunity',
        severity: 'low',
        cellIds: opp.map((c) => c.id),
        metric: 'bld_count = 0 & road_length > 0',
        value: `${opp.length}`,
        label: L(`${opp.length} خلية غير مبنية ومخدومة بطريق (للتحقق من الوضعية العقارية)`, `${opp.length} cellules non bâties desservies par une voie (statut foncier à vérifier)`, `${opp.length} unbuilt cells with road frontage (verify land status)`),
      });
    }
  }

  // 6. Programming deficits / surpluses (non-spatial, from the calculation engine)
  if (programming && programming.populationReference > 0) {
    for (const r of programming.rows) {
      if (r.deficitUnits > 0) {
        findings.push({
          id: `deficit_${r.normId}`,
          kind: 'programming_deficit',
          severity: r.deficitUnits >= 2 ? 'high' : 'medium',
          cellIds: [],
          metric: r.code,
          value: `${r.deficitUnits}`,
          threshold: `${r.theoreticalUnits} required / ${r.existingUnits} existing`,
          standardRef: r.sourceCitation,
          label: L(`عجز ${r.deficitUnits} وحدة: ${r.nameAr}`, `Déficit de ${r.deficitUnits} unité(s) : ${r.nameFr}`, `Deficit of ${r.deficitUnits} unit(s): ${r.nameEn}`),
        });
      } else if (r.surplusUnits > 0) {
        findings.push({
          id: `surplus_${r.normId}`,
          kind: 'programming_surplus',
          severity: 'low',
          cellIds: [],
          metric: r.code,
          value: `${r.surplusUnits}`,
          standardRef: r.sourceCitation,
          label: L(`فائض ${r.surplusUnits} وحدة: ${r.nameAr}`, `Excédent de ${r.surplusUnits} unité(s) : ${r.nameFr}`, `Surplus of ${r.surplusUnits} unit(s): ${r.nameEn}`),
        });
      }
    }
  } else {
    dataGaps.push({ id: 'population', label: L('لا يوجد تعداد سكاني: لا تُحسب الاحتياجات من التجهيزات.', 'Population non renseignée : besoins en équipements non calculés.', 'No population provided: facility needs are not computed.') });
  }

  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { status: dataGaps.length ? 'partial' : 'success', findings, dataGaps, builtCells: built.length, totalCells: cells.length };
}
