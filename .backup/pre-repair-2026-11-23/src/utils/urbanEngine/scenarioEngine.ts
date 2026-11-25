/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  PlanningScenario,
  ScenarioComparatorResult,
  ScenarioComparisonRow,
} from '../../types/index.ts';
import { CNERU_DEFAULT_TOL, CNERU_CITY_CLASSES } from '../../data/urbanStandardsDZ.ts';

/**
 * Moteur de comparaison de scénarios (S1..S4+) sans boîte noire :
 * évalue chaque scénario sur des critères explicites :
 *   1) Équilibre foncier (pas de dépassement > 100%)
 *   2) Respect des espaces verts (proche de la norme CNERU/Msila)
 *   3) Résorption du déficit logements / adéquation capacité d'accueil
 */
export function comparePlanningScenarios(
  scenarios: PlanningScenario[],
  tol: number = CNERU_DEFAULT_TOL
): ScenarioComparatorResult {
  if (!scenarios || scenarios.length === 0) {
    return {
      rows: [],
      recommendedScenarioId: null,
      recommendationReasonAr: 'لا توجد سيناريوهات للمقارنة.',
      recommendationReasonFr: 'Aucun scénario à comparer.',
      criteriaUsed: [],
      tradeoffsAr: '',
      tradeoffsFr: '',
    };
  }

  const safeTol = tol > 0 ? tol : CNERU_DEFAULT_TOL;

  // Evaluate each scenario
  const scored = scenarios.map((sc) => {
    const totM2 = Math.max(1, Number(sc.superficieTotaleM2) || 1);
    const areaHa = totM2 / 10000;
    const pop = Math.max(0, Number(sc.population) || 0);
    const log = Math.max(0, Number(sc.logements) || 0);
    const consM2 = Math.max(0, Number(sc.surfaceConsommeeM2) || 0);

    const densiteBruteHabHa = areaHa > 0 ? Number((pop / areaHa).toFixed(1)) : 0;
    const espacesVertsM2Hab = pop > 0 ? Number((sc.espacesVertsM2 / pop).toFixed(2)) : 0;
    const expectedLogTol = Math.round(pop / safeTol);
    const deficitLogements = Math.max(0, expectedLogTol - log);
    const tauxCouvertureFoncierPct = Number(((consM2 / totM2) * 100).toFixed(1));

    const cls =
      CNERU_CITY_CLASSES.find((c) => pop >= c.minPop && (c.maxPop === null || pop <= c.maxPop)) ||
      CNERU_CITY_CLASSES[0];
    const targetGreen = cls.greenSpaceM2PerHab ?? 10;

    // Composite objective evaluation score (transparent!)
    let score = 0;
    // 1. Land balance compliance (<= 100%)
    if (tauxCouvertureFoncierPct <= 100) score += 35;
    else score -= (tauxCouvertureFoncierPct - 100) * 1.5;

    // 2. Green space ratio attainment
    const greenAttainment = targetGreen > 0 ? Math.min(1, espacesVertsM2Hab / targetGreen) : 1;
    score += greenAttainment * 30;

    // 3. Housing adequacy
    const housingAttainment = expectedLogTol > 0 ? Math.min(1, log / expectedLogTol) : 1;
    score += housingAttainment * 25;

    // 4. Equipment provision
    if (sc.equipementsCount > 0) score += 10;

    // Slight distinction if it's a proposed scenario vs baseline
    if (sc.type === 'projet') score += 2;

    return {
      sc,
      row: {
        scenarioId: sc.id,
        nameAr: sc.nameAr,
        nameFr: sc.nameFr,
        population: pop,
        logements: log,
        equipementsCount: sc.equipementsCount,
        surfaceConsommeeHa: Number((consM2 / 10000).toFixed(2)),
        densiteBruteHabHa,
        espacesVertsM2Hab,
        deficitLogements,
        tauxCouvertureFoncierPct,
        isRecommended: false,
      } as ScenarioComparisonRow,
      score,
      targetGreen,
    };
  });

  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const winner = sorted[0];
  const runnerUp = sorted[1];

  const rows: ScenarioComparisonRow[] = scored.map((item) => ({
    ...item.row,
    isRecommended: winner ? item.sc.id === winner.sc.id : false,
  }));

  const criteriaUsed = [
    'Équilibre foncier (Surface consommée <= 100% du périmètre)',
    'Couverture en logements par rapport au T.O.L de référence',
    'Ratio d’espaces verts par habitant (m²/hab vs CNERU)',
    'Dotation en équipements publics programmés',
  ];

  const recommendationReasonAr = winner
    ? `تم ترجيح «${winner.sc.nameAr}» (${winner.row.tauxCouvertureFoncierPct}% استهلاك عقاري، ${winner.row.espacesVertsM2Hab} م²/ساكن مساحات خضراء، عجز سكني: ${winner.row.deficitLogements}) لأنه يحقق أفضل توازن بين استيعاب السكان واحترام السقف العقاري ومعايير الفضاءات الخضراء.`
    : '';

  const recommendationReasonFr = winner
    ? `"${winner.sc.nameFr}" est recommandé (${winner.row.tauxCouvertureFoncierPct}% de consommation foncière, ${winner.row.espacesVertsM2Hab} m²/hab. d'espaces verts, déficit logements : ${winner.row.deficitLogements}) car il optimise simultanément l'accueil résidentiel et le respect des équilibres fonciers et paysagers.`
    : '';

  const tradeoffsAr =
    winner && runnerUp
      ? `المفاضلة: مقارنةً بـ «${runnerUp.sc.nameAr}» (كثافة ${runnerUp.row.densiteBruteHabHa} نسمة/هـ، عجز ${runnerUp.row.deficitLogements} مسكن)، يوفر السيناريو الموصى به استدامة عمرانية أفضل دون استهلاك مفرط للعقار.`
      : 'سجل سيناريوهات متعددة لتحليل المفاضلات بين الكثافة والضغط العقاري.';

  const tradeoffsFr =
    winner && runnerUp
      ? `Compromis : face à "${runnerUp.sc.nameFr}" (densité ${runnerUp.row.densiteBruteHabHa} hab/ha, déficit ${runnerUp.row.deficitLogements} logts), le scénario recommandé préserve l'équilibre foncier tout en couvrant les besoins.`
      : 'Ajoutez plusieurs scénarios pour analyser les compromis densité / consommation foncière.';

  return {
    rows,
    recommendedScenarioId: winner?.sc.id || null,
    recommendationReasonAr,
    recommendationReasonFr,
    criteriaUsed,
    tradeoffsAr,
    tradeoffsFr,
  };
}
