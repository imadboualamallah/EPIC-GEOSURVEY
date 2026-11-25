/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  MulticriteriaCriterion,
  CandidateSite,
  MultiCriteriaResult,
  SiteScoreBreakdown,
} from '../../types/index.ts';

export const DEFAULT_SITE_CRITERIA: MulticriteriaCriterion[] = [
  {
    id: 'crit_access',
    nameAr: 'سهولة الولوج والمحاور الطرقية (Accessibilité)',
    nameFr: 'Accessibilité & Desserte routière',
    weightPct: 25,
    direction: 'maximize',
    unit: '/100',
  },
  {
    id: 'crit_surface',
    nameAr: 'ملاءمة المساحة العقارية (Surface utile)',
    nameFr: 'Surface utile disponible',
    weightPct: 20,
    direction: 'maximize',
    unit: 'm²',
  },
  {
    id: 'crit_pop',
    nameAr: 'القرب من التجمعات السكانية (Proximité pop.)',
    nameFr: 'Proximité / Population desservie',
    weightPct: 20,
    direction: 'maximize',
    unit: 'hab',
  },
  {
    id: 'crit_voirie',
    nameAr: 'التجهيز بالشبكات والطرقات (VRD & Voirie)',
    nameFr: 'Viabilisation VRD & Voirie',
    weightPct: 15,
    direction: 'maximize',
    unit: '/100',
  },
  {
    id: 'crit_nuisance',
    nameAr: 'البعد عن مصادر الإزعاج والأخطار (Éloignement nuisances)',
    nameFr: 'Éloignement nuisances & risques',
    weightPct: 10,
    direction: 'maximize',
    unit: 'm',
  },
  {
    id: 'crit_dispo',
    nameAr: 'الوضعية العقارية والتوفر (Disponibilité foncière)',
    nameFr: 'Disponibilité foncière & statut juridique',
    weightPct: 10,
    direction: 'maximize',
    unit: '/100',
  },
];

/**
 * Moteur d'Analyse Multicritère (AMC / MCA) transparent pour le choix de site.
 * - Normalisation Min-Max sur [0..100]
 * - Pondérations entièrement modifiables par l'utilisateur (normalisées à 100%)
 * - Explication automatique détaillée : pourquoi le Site classé 1er devance le 2ème.
 */
export function runMultiCriteriaSiteSelection(
  criteria: MulticriteriaCriterion[],
  sites: CandidateSite[]
): MultiCriteriaResult {
  const warnings: string[] = [];
  if (!criteria || criteria.length === 0) {
    return {
      totalWeightInput: 0,
      weightsNormalized: false,
      rankedSites: [],
      bestSiteId: null,
      comparisonExplanationAr: 'لم يتم تعريف معايير التقييم.',
      comparisonExplanationFr: 'Aucun critère d’évaluation défini.',
      warnings: ['Aucun critère défini.'],
    };
  }
  if (!sites || sites.length === 0) {
    return {
      totalWeightInput: criteria.reduce((s, c) => s + (c.weightPct || 0), 0),
      weightsNormalized: false,
      rankedSites: [],
      bestSiteId: null,
      comparisonExplanationAr: 'لا توجد مواقع مرشحة للمقارنة.',
      comparisonExplanationFr: 'Aucun site candidat saisi.',
      warnings: ['Aucun site candidat saisi.'],
    };
  }

  const totalWeightInput = criteria.reduce((s, c) => s + Math.max(0, Number(c.weightPct) || 0), 0);
  if (totalWeightInput <= 0) {
    warnings.push('La somme des pondérations doit être supérieure à 0%.');
    return {
      totalWeightInput: 0,
      weightsNormalized: false,
      rankedSites: [],
      bestSiteId: null,
      comparisonExplanationAr: 'مجموع الأوزان يساوي 0%. يرجى ضبط الأوزان.',
      comparisonExplanationFr: 'Somme des poids nulle.',
      warnings,
    };
  }

  const weightsNormalized = Math.abs(totalWeightInput - 100) > 0.01;
  if (weightsNormalized) {
    warnings.push(
      `Somme des poids saisie = ${totalWeightInput.toFixed(1)}% (normalisée proportionnellement à 100%).`
    );
  }

  // Min / Max per criterion across sites
  const bounds: Record<string, { min: number; max: number }> = {};
  for (const crit of criteria) {
    const vals = sites.map((s) => Number(s.values[crit.id]) || 0);
    bounds[crit.id] = {
      min: Math.min(...vals),
      max: Math.max(...vals),
    };
  }

  const scored: SiteScoreBreakdown[] = sites.map((site) => {
    let totalScore = 0;
    const contributions = criteria.map((crit) => {
      const rawValue = Number(site.values[crit.id]) || 0;
      const { min, max } = bounds[crit.id];
      const weightNorm = (Math.max(0, Number(crit.weightPct) || 0) / totalWeightInput) * 100;

      let normScore = 100;
      if (max > min) {
        normScore =
          crit.direction === 'maximize'
            ? ((rawValue - min) / (max - min)) * 100
            : ((max - rawValue) / (max - min)) * 100;
      } else {
        // Equal values across all sites -> neutral full score (or 50 if 0)
        normScore = rawValue > 0 ? 100 : 0;
      }

      const weightedContribution = (normScore * weightNorm) / 100;
      totalScore += weightedContribution;

      return {
        criterionId: crit.id,
        nameAr: crit.nameAr,
        nameFr: crit.nameFr,
        rawValue,
        normalizedScore: Number(normScore.toFixed(1)),
        weightNormalizedPct: Number(weightNorm.toFixed(1)),
        weightedContribution: Number(weightedContribution.toFixed(2)),
      };
    });

    const sortedContribs = [...contributions].sort(
      (a, b) => b.weightedContribution - a.weightedContribution
    );
    const top2 = sortedContribs.slice(0, 2);

    return {
      siteId: site.id,
      siteName: site.name,
      totalScore: Number(totalScore.toFixed(1)),
      rank: 0,
      available: site.available,
      contributions,
      explanationAr: `نقاط القوة الرئيسية: ${top2.map((c) => `${c.nameAr} (+${c.weightedContribution})`).join(' و')}.`,
      explanationFr: `Points forts déterminants : ${top2.map((c) => `${c.nameFr} (+${c.weightedContribution} pts)`).join(' et ')}.`,
    };
  });

  scored.sort((a, b) => b.totalScore - a.totalScore);
  scored.forEach((s, idx) => {
    s.rank = idx + 1;
  });

  const best = scored[0];
  const second = scored[1];

  let comparisonExplanationAr = '';
  let comparisonExplanationFr = '';

  if (best && second) {
    // Find criteria where best outperforms second
    const diffs = best.contributions
      .map((bc) => {
        const sc = second.contributions.find((x) => x.criterionId === bc.criterionId);
        return {
          nameAr: bc.nameAr,
          nameFr: bc.nameFr,
          delta: bc.weightedContribution - (sc?.weightedContribution || 0),
        };
      })
      .filter((d) => d.delta > 0.2)
      .sort((a, b) => b.delta - a.delta);

    const gap = (best.totalScore - second.totalScore).toFixed(1);
    comparisonExplanationAr = `يتصدر "${best.siteName}" (${best.totalScore}/100) على "${second.siteName}" (${second.totalScore}/100) بفارق ${gap} نقطة، بفضل تفوقه في: ${
      diffs.slice(0, 3).map((d) => `${d.nameAr} (+${d.delta.toFixed(1)})`).join('، ') || 'التوازن العام للمعايير'
    }.`;
    comparisonExplanationFr = `"${best.siteName}" (${best.totalScore}/100) devance "${second.siteName}" (${second.totalScore}/100) de ${gap} pts grâce à ses avantages sur : ${
      diffs.slice(0, 3).map((d) => `${d.nameFr} (+${d.delta.toFixed(1)} pts)`).join(', ') || 'l’équilibre global des critères'
    }.`;
  } else if (best) {
    comparisonExplanationAr = `الموقع الوحيد المقيّم "${best.siteName}" حقق درجة ${best.totalScore}/100.`;
    comparisonExplanationFr = `Site unique évalué "${best.siteName}" : score ${best.totalScore}/100.`;
  }

  return {
    totalWeightInput: Number(totalWeightInput.toFixed(1)),
    weightsNormalized,
    rankedSites: scored,
    bestSiteId: best?.siteId || null,
    comparisonExplanationAr,
    comparisonExplanationFr,
    warnings,
  };
}
