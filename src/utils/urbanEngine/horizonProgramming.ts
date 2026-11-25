/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Multi-horizon urban programming (short / medium / long term).
 *
 * For each horizon:  INPUT → STANDARD → FORMULA → RESULT
 *   population projection, housing need, facility units, land requirement,
 *   green / open-space requirement, road & network (infrastructure) requirement.
 * If a standard is missing for the applicable city class the line is reported as
 * "Standard not configured" (value = null) – never replaced with an invented ratio.
 */

import type { DemographicScenarioInput, ProgrammingSynthesis, UrbanFacilityItem, UrbanDiagnosisSummary } from '../../types/index.ts';
import { computeProjectedPopulation, runUrbanProgramming } from '../urbanProgrammingEngine.ts';

export const DEFAULT_HORIZONS = [5, 10, 20] as const;

export interface TraceLine {
  key: string;
  label: { ar: string; fr: string; en: string };
  value: number | null;
  unit: string;
  formula: string;
  standard: string | null;
  status: 'ok' | 'standard_not_configured' | 'input_missing';
}

export interface HorizonResult {
  years: number;
  population: number;
  lines: TraceLine[];
  synthesis: ProgrammingSynthesis;
}

export interface MultiHorizonInput {
  config: DemographicScenarioInput;
  existingDwellings: number;
  facilities: UrbanFacilityItem[];
  diagnosis?: UrbanDiagnosisSummary;
  horizons?: readonly number[];
}

export function validateProgrammingInput(cfg: DemographicScenarioInput): string[] {
  const missing: string[] = [];
  if (!(cfg.populationActuelle > 0)) missing.push('population');
  if (!(cfg.tol > 0)) missing.push('household_size');
  if (!Number.isFinite(cfg.tauxAccroissementPct)) missing.push('growth_rate');
  return missing;
}

export function runMultiHorizonProgramming(input: MultiHorizonInput): { status: 'success' | 'input_missing'; missing: string[]; horizons: HorizonResult[] } {
  const missing = validateProgrammingInput(input.config);
  if (missing.includes('population') || missing.includes('household_size')) {
    return { status: 'input_missing', missing, horizons: [] };
  }
  const horizons = input.horizons || DEFAULT_HORIZONS;
  const p0 = input.config.populationActuelle;
  const r = input.config.tauxAccroissementPct;
  const tol = input.config.tol;

  const out: HorizonResult[] = horizons.map((years) => {
    const cfg: DemographicScenarioInput = { ...input.config, horizonAnnees: years, scenario: 'moyen_terme' };
    const synthesis = runUrbanProgramming(cfg, input.facilities, input.diagnosis);
    const pop = computeProjectedPopulation(p0, r, years);
    const cls = synthesis.appliedCityClass;
    const dwellingsNeeded = Math.ceil(pop / tol);
    const housingNeed = Math.max(0, dwellingsNeeded - Math.max(0, input.existingDwellings || 0));

    const stdLine = (
      key: string,
      label: TraceLine['label'],
      ratio: number | undefined,
      ratioName: string
    ): TraceLine =>
      ratio && ratio > 0
        ? {
            key,
            label,
            value: (pop * ratio) / 10000,
            unit: 'ha',
            formula: `${pop.toLocaleString()} hab × ${ratio} m²/hab ÷ 10 000`,
            standard: `${ratioName} = ${ratio} m²/hab — ${cls.labelFr} (${cls.sourceCitation})`,
            status: 'ok',
          }
        : { key, label, value: null, unit: 'ha', formula: '—', standard: null, status: 'standard_not_configured' };

    const lines: TraceLine[] = [
      {
        key: 'population',
        label: { ar: 'السكان المتوقعون', fr: 'Population projetée', en: 'Projected population' },
        value: pop,
        unit: 'hab',
        formula: `${p0.toLocaleString()} × (1 + ${r}/100)^${years}`,
        standard: null,
        status: 'ok',
      },
      {
        key: 'dwellings',
        label: { ar: 'المساكن اللازمة', fr: 'Logements nécessaires', en: 'Dwellings required' },
        value: dwellingsNeeded,
        unit: 'logts',
        formula: `⌈${pop.toLocaleString()} ÷ TOL ${tol}⌉`,
        standard: `TOL = ${tol} hab/logt`,
        status: 'ok',
      },
      {
        key: 'housing_need',
        label: { ar: 'العجز السكني', fr: 'Besoin en logements', en: 'Housing need' },
        value: housingNeed,
        unit: 'logts',
        formula: `${dwellingsNeeded} − ${input.existingDwellings || 0} (existants)`,
        standard: null,
        status: input.existingDwellings > 0 ? 'ok' : 'input_missing',
      },
      {
        key: 'facility_units',
        label: { ar: 'تجهيزات يجب إنجازها', fr: 'Équipements à réaliser', en: 'Facilities to build' },
        value: synthesis.totals.unitsToCreate,
        unit: 'u',
        formula: 'Σ max(0, besoin théorique − existant) par grille d’équipement',
        standard: `Grille ${input.config.preferredSource}`,
        status: 'ok',
      },
      {
        key: 'facility_land',
        label: { ar: 'العقار للتجهيزات', fr: 'Foncier équipements', en: 'Facility land' },
        value: synthesis.totals.totalSurfaceNeededHa,
        unit: 'ha',
        formula: 'Σ unités à créer × surface unitaire',
        standard: `Grille ${input.config.preferredSource}`,
        status: 'ok',
      },
      stdLine('habitat_land', { ar: 'عقار السكن', fr: 'Foncier habitat', en: 'Housing land' }, cls.habitatM2PerHab, 'Habitat'),
      stdLine('green_land', { ar: 'المساحات الخضراء', fr: 'Espaces verts', en: 'Green / open space' }, cls.greenSpaceM2PerHab, 'Espaces verts'),
      stdLine('infra_land', { ar: 'الطرق والشبكات', fr: 'Voirie & réseaux', en: 'Roads & networks' }, cls.infraM2PerHab, 'Infrastructures'),
    ];

    return { years, population: pop, lines, synthesis };
  });

  return { status: missing.length ? 'input_missing' : 'success', missing, horizons: out };
}
