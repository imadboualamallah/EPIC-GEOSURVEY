/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProjectedPopulation,
  detectCitySizeClass,
  runUrbanProgramming,
  DEFAULT_DEMOGRAPHIC_SCENARIO,
} from './urbanProgrammingEngine.ts';
import { UrbanFacilityItem } from '../types/index.ts';

test('computeProjectedPopulation computes exponential growth P(t) = P0 * (1+r)^t', () => {
  const p = computeProjectedPopulation(18000, 2.5, 10);
  // 18000 * 1.025^10 = 23041.52 -> 23042
  assert.equal(p, 23042);
});

test('detectCitySizeClass selects correct CNERU stratum including >350k special case', () => {
  assert.equal(detectCitySizeClass(18500).id, 'cat1_lt25k');
  assert.equal(detectCitySizeClass(35000).id, 'cat2_25_50k');
  assert.equal(detectCitySizeClass(100000).id, 'cat3_50_150k');
  assert.equal(detectCitySizeClass(200000).id, 'cat4_150_250k');
  assert.equal(detectCitySizeClass(300000).id, 'cat5_250_350k');
  const special = detectCitySizeClass(420000);
  assert.equal(special.id, 'cat6_gt350k');
  assert.equal(special.isSpecialCase, true);
});

test('CNERU threshold and rounding rules avoid blind Math.ceil', () => {
  // Population = 15,000 hab (scenario actuelle)
  const synth = runUrbanProgramming(
    {
      ...DEFAULT_DEMOGRAPHIC_SCENARIO,
      populationActuelle: 15000,
      scenario: 'actuelle',
      preferredSource: 'cneru_1995',
    },
    []
  );

  // Lycée threshold is 16,500 hab -> must be 0 units below threshold
  const lycee = synth.rows.find((r) => r.normId === 'norm_lycee');
  assert.ok(lycee);
  assert.equal(lycee.theoreticalUnits, 0);

  // Centre de santé (1/12,000, threshold 10,000): 15,000/12,000 = 1.25, remainder 3,000 < 10,000 -> 1 unit
  const cds = synth.rows.find((r) => r.normId === 'norm_centre_sante');
  assert.ok(cds);
  assert.equal(cds.theoreticalUnits, 1);

  // AEF (6-12 ans in cat1 = 18.99% -> 2849 pupils). Type D = 432 -> 2849/432 = 6.59, rem = 257 >= 108 -> 7 units
  const aef = synth.rows.find((r) => r.normId === 'norm_aef');
  assert.ok(aef);
  assert.equal(aef.targetPopulationCount, 2849);
  assert.equal(aef.theoreticalUnits, 7);
});

test('Existing facilities inventory computes accurate deficits and surpluses', () => {
  const existing: UrbanFacilityItem[] = [
    {
      id: 'ex-1',
      studyId: 'study-001',
      category: 'education',
      name: 'مدرسة ابتدائية حي النصر',
      standardNorm: 'CNERU AEF Type D',
      requiredAreaM2: 3396,
      providedAreaM2: 3500,
      capacity: '432 تلميذ',
      status: 'existant',
      locationZone: 'القطاع الشمالي',
      normId: 'norm_aef',
      unitsCount: 2,
      capacityNumeric: 432,
    },
    {
      id: 'ex-2',
      studyId: 'study-001',
      category: 'sante',
      name: 'مركز صحي متعدد',
      standardNorm: 'CNERU',
      requiredAreaM2: 800,
      providedAreaM2: 900,
      capacity: '12000 ساكن',
      status: 'existant',
      locationZone: 'المركز',
      normId: 'norm_centre_sante',
      unitsCount: 2,
    },
  ];

  const synth = runUrbanProgramming(
    {
      ...DEFAULT_DEMOGRAPHIC_SCENARIO,
      populationActuelle: 15000,
      scenario: 'actuelle',
      preferredSource: 'cneru_1995',
    },
    existing
  );

  const aef = synth.rows.find((r) => r.normId === 'norm_aef')!;
  assert.equal(aef.existingUnits, 2);
  assert.equal(aef.deficitUnits, 5);
  assert.equal(aef.surplusUnits, 0);
  assert.equal(aef.unitsToCreate, 5);
  assert.equal(aef.surfaceNeededM2, 5 * 3396);

  const cds = synth.rows.find((r) => r.normId === 'norm_centre_sante')!;
  assert.equal(cds.existingUnits, 2);
  assert.equal(cds.theoreticalUnits, 1);
  assert.equal(cds.deficitUnits, 0);
  assert.equal(cds.surplusUnits, 1);
});

test('Switching preferred normative source resolves conflicts transparently', () => {
  const cneru = runUrbanProgramming(
    { ...DEFAULT_DEMOGRAPHIC_SCENARIO, populationActuelle: 25000, scenario: 'actuelle', preferredSource: 'cneru_1995' },
    []
  );
  const msila = runUrbanProgramming(
    { ...DEFAULT_DEMOGRAPHIC_SCENARIO, populationActuelle: 25000, scenario: 'actuelle', preferredSource: 'msila_2020' },
    []
  );

  const mosqCneru = cneru.rows.find((r) => r.normId === 'norm_mosquee')!;
  const mosqMsila = msila.rows.find((r) => r.normId === 'norm_mosquee')!;
  assert.equal(mosqCneru.activeSource, 'cneru_1995');
  assert.equal(mosqMsila.activeSource, 'msila_2020');
  assert.notEqual(mosqCneru.unitSurfaceM2, mosqMsila.unitSurfaceM2);
});
