/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DemographyInput,
  DemographyResult,
  DemographyScenarioOutput,
  HistoricalPopulationPoint,
} from '../../types/index.ts';

/**
 * Calcule le taux d'accroissement annuel moyen (TCAM / CAGR) et la tendance linéaire
 * à partir d'une série de recensements historiques.
 */
export function computeHistoricalGrowthRate(points: HistoricalPopulationPoint[]): {
  cagrPct: number | null;
  annualDeltaHab: number | null;
  spanYears: number;
  note: string;
} {
  const valid = [...(points || [])]
    .filter((p) => Number.isFinite(p.year) && Number.isFinite(p.population) && p.population > 0)
    .sort((a, b) => a.year - b.year);

  if (valid.length < 2) {
    return {
      cagrPct: null,
      annualDeltaHab: null,
      spanYears: 0,
      note: 'Données historiques insuffisantes (au moins 2 recensements requis).',
    };
  }

  const first = valid[0];
  const last = valid[valid.length - 1];
  const spanYears = last.year - first.year;
  if (spanYears <= 0 || first.population <= 0) {
    return {
      cagrPct: null,
      annualDeltaHab: null,
      spanYears: 0,
      note: 'Années historiques invalides ou identiques.',
    };
  }

  const cagr = (Math.pow(last.population / first.population, 1 / spanYears) - 1) * 100;
  const annualDeltaHab = (last.population - first.population) / spanYears;

  return {
    cagrPct: Number(cagr.toFixed(3)),
    annualDeltaHab: Number(annualDeltaHab.toFixed(1)),
    spanYears,
    note: `Calculé sur ${first.year} (${first.population.toLocaleString()} hab.) → ${last.year} (${last.population.toLocaleString()} hab.) sur ${spanYears} ans.`,
  };
}

/**
 * Moteur démographique complet :
 *  - Méthode géométrique : P(t) = P0 × (1 + r)^t
 *  - Méthode linéaire :    P(t) = P0 + r_lin × t (r exprimé en % annuel de P0 ou ΔP annuel)
 *  - Méthode historique :  taux déduit des données historiques appliqué géométriquement
 */
export function runDemographyEngine(input: DemographyInput): DemographyResult {
  const warnings: string[] = [];
  const p0 = Number.isFinite(input.populationActuelle) ? input.populationActuelle : 0;
  if (p0 < 0) {
    warnings.push('La population actuelle ne peut pas être négative (ramenée à 0).');
  }
  const safeP0 = Math.max(0, p0);

  const computedHorizon =
    Number.isFinite(input.horizonAnnees) && input.horizonAnnees >= 0
      ? input.horizonAnnees
      : Math.max(0, (input.anneeCible || 0) - (input.anneeReference || 0));

  const safeHorizon = Math.max(0, computedHorizon);
  const tailleMenage =
    Number.isFinite(input.tailleMenage) && input.tailleMenage > 0 ? input.tailleMenage : 5.0;
  if (!Number.isFinite(input.tailleMenage) || input.tailleMenage <= 0) {
    warnings.push('Taille moyenne du ménage invalide ou absente : calcul effectué avec hypothèse 5.0.');
  }

  const hist = computeHistoricalGrowthRate(input.historicalData || []);
  let effectiveRatePct = Number.isFinite(input.tauxAccroissementPct)
    ? input.tauxAccroissementPct
    : 0;

  if (input.methode === 'historique') {
    if (hist.cagrPct !== null) {
      effectiveRatePct = hist.cagrPct;
    } else {
      warnings.push(
        'Méthode historique sélectionnée sans série suffisante : repli sur le taux saisi manuellement.'
      );
    }
  }

  const r = effectiveRatePct / 100;
  let projected = safeP0;
  let formule = '';
  const hypotheses: string[] = [];

  if (input.methode === 'lineaire') {
    const annualIncrement = safeP0 * r;
    projected = Math.max(0, Math.round(safeP0 + annualIncrement * safeHorizon));
    formule = `P(${safeHorizon}) = ${safeP0.toLocaleString()} + (${effectiveRatePct}% × ${safeP0.toLocaleString()}) × ${safeHorizon} = ${projected.toLocaleString()} hab.`;
    hypotheses.push(
      `Croissance linéaire constante de ${Math.round(annualIncrement).toLocaleString()} hab./an (${effectiveRatePct}% de P0/an).`,
      `Horizon de projection : ${safeHorizon} ans (${input.anneeReference} → ${input.anneeReference + safeHorizon}).`
    );
  } else {
    projected = Math.max(0, Math.round(safeP0 * Math.pow(1 + r, safeHorizon)));
    formule = `P(${safeHorizon}) = ${safeP0.toLocaleString()} × (1 + ${effectiveRatePct}/100)^${safeHorizon} = ${projected.toLocaleString()} hab.`;
    hypotheses.push(
      input.methode === 'historique' && hist.cagrPct !== null
        ? `Taux annuel moyen historique déduit : ${hist.cagrPct}% (${hist.note})`
        : `Taux d’accroissement géométrique constant : ${effectiveRatePct}% / an.`,
      `Horizon de projection : ${safeHorizon} ans (${input.anneeReference} → ${input.anneeReference + safeHorizon}).`
    );
  }

  if (safeP0 === 0) {
    warnings.push('Population actuelle égale à 0 : veuillez saisir la population de référence.');
  }

  // Comparaison de 3 scénarios démographiques (Faible -0.7%, Moyen = taux actif, Fort +0.8%)
  const buildScenario = (
    id: 'faible' | 'moyen' | 'fort',
    labelAr: string,
    labelFr: string,
    ratePct: number
  ): DemographyScenarioOutput => {
    const safeRate = Math.max(-5, ratePct);
    const pop =
      input.methode === 'lineaire'
        ? Math.max(0, Math.round(safeP0 + safeP0 * (safeRate / 100) * safeHorizon))
        : Math.max(0, Math.round(safeP0 * Math.pow(1 + safeRate / 100, safeHorizon)));
    return {
      id,
      labelAr,
      labelFr,
      tauxAccroissementPct: Number(safeRate.toFixed(2)),
      populationProjetee: pop,
      menagesEstimes: Math.round(pop / tailleMenage),
      formule:
        input.methode === 'lineaire'
          ? `P = ${safeP0.toLocaleString()} + (${safeRate.toFixed(2)}% × P0 × ${safeHorizon})`
          : `P = ${safeP0.toLocaleString()} × (1 + ${safeRate.toFixed(2)}%)^${safeHorizon}`,
    };
  };

  const scenariosComparatifs: DemographyScenarioOutput[] = [
    buildScenario('faible', 'سيناريو منخفض', 'Scénario faible', Math.max(0.2, effectiveRatePct - 0.7)),
    buildScenario('moyen', 'سيناريو متوسط (مرجعي)', 'Scénario moyen (référence)', effectiveRatePct),
    buildScenario('fort', 'سيناريو مرتفع', 'Scénario fort', effectiveRatePct + 0.8),
  ];

  return {
    populationActuelle: safeP0,
    populationProjetee: projected,
    tauxAccroissementPct: Number(effectiveRatePct.toFixed(3)),
    tauxHistoriqueCalculePct: hist.cagrPct,
    horizonAnnees: safeHorizon,
    methodeUtilisee: input.methode,
    formule,
    hypotheses,
    menagesActuels: Math.round(safeP0 / tailleMenage),
    menagesProjetes: Math.round(projected / tailleMenage),
    scenariosComparatifs,
    warnings,
  };
}
