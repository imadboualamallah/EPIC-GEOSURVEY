/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateUrbanLandBalance,
  calculatePlanningIndicators,
  calculateQuantityTakeoffTotals,
  calculateCutAndFillSummary,
  calculatePlanarPolygonMetrics,
  isPointInPolygon,
  analyzeDrawnUrbanZone,
  localMetersToLatLon,
  latLonToLocalMeters,
} from './urbanMath.ts';
import { UrbanZoningAllocation, QuantityTakeoffItem } from '../types/index.ts';

test('calculateUrbanLandBalance sums zoning zones and computes correct percentages', () => {
  const sampleZoning: UrbanZoningAllocation = {
    residentialCollectiveM2: 120000,
    residentialIndividualM2: 50000,
    publicFacilitiesM2: 40000,
    roadsCirculationM2: 80000,
    greenSpacesParksM2: 60000,
    commercialActivitiesM2: 30000,
    undevelopedReserveM2: 20000,
  };

  const balance = calculateUrbanLandBalance(sampleZoning);
  assert.equal(balance.totalAreaM2, 400000); // 40 ha
  assert.equal(balance.totalAreaHa, 40);
  assert.equal(balance.proportions.residentialCollectivePercent, 30);
  assert.equal(balance.proportions.roadsCirculationPercent, 20);
  assert.equal(balance.proportions.greenSpacesParksPercent, 15);
});

test('calculatePlanningIndicators calculates density, COS, CES, and green space per capita', () => {
  const zoning: UrbanZoningAllocation = {
    residentialCollectiveM2: 100000,
    residentialIndividualM2: 50000,
    publicFacilitiesM2: 30000,
    roadsCirculationM2: 60000,
    greenSpacesParksM2: 50000,
    commercialActivitiesM2: 10000,
    undevelopedReserveM2: 0,
  };

  const ratios = calculatePlanningIndicators(30, 7500, 1500, zoning);
  assert.equal(ratios.grossDensityHabHa, 250); // 7500 / 30 = 250 hab/ha
  assert.equal(ratios.dwellingsPerHa, 50); // 1500 / 30 = 50 dw/ha
  assert.equal(Math.round(ratios.greenSpacePerCapitaM2), 7); // 50000 / 7500 = 6.67 m2/hab
  assert.equal(ratios.ces > 0, true);
  assert.equal(ratios.cos > ratios.ces, true); // Floor area > footprint
});

test('calculateQuantityTakeoffTotals computes category sums and VAT accurately', () => {
  const items: QuantityTakeoffItem[] = [
    {
      id: '1',
      projectId: 'p1',
      category: 'terrassement',
      itemCode: 'TR-01',
      description: 'Déblais généraux en grande masse',
      unit: 'm³',
      quantity: 10000,
      unitPriceDZD: 450,
      totalDZD: 4500000,
    },
    {
      id: '2',
      projectId: 'p1',
      category: 'voirie_chaussee',
      itemCode: 'VRD-01',
      description: 'Chaussée en grave bitume 0/20 épaisseur 10cm',
      unit: 'm²',
      quantity: 5000,
      unitPriceDZD: 2200,
      totalDZD: 11000000,
    },
  ];

  const totals = calculateQuantityTakeoffTotals(items, 19);
  assert.equal(totals.grandTotalHT, 15500000);
  assert.equal(totals.subtotalByCategory.terrassement, 4500000);
  assert.equal(totals.subtotalByCategory.voirie_chaussee, 11000000);
  assert.equal(totals.taxAmount, 2945000); // 19% of 15.5M
  assert.equal(totals.grandTotalTTC, 18445000);
});

test('calculateCutAndFillSummary determines balance status and recommendations', () => {
  const deficit = calculateCutAndFillSummary(5000, 12000);
  assert.equal(deficit.status, 'deficit_remblai');
  assert.equal(deficit.netM3, 7000);

  const surplus = calculateCutAndFillSummary(15000, 8000);
  assert.equal(surplus.status, 'excedent_deblai');
  assert.equal(surplus.netM3, 7000);

  const balanced = calculateCutAndFillSummary(10000, 10000);
  assert.equal(balanced.status, 'equilibre');
});

test('GIS polygon metrics, point-in-polygon, coordinate conversion, and analyzeDrawnUrbanZone', () => {
  const rect: [number, number][] = [
    [504000, 364600],
    [504500, 364600],
    [504500, 364800],
    [504000, 364800],
    [504000, 364600],
  ];

  const metrics = calculatePlanarPolygonMetrics(rect);
  assert.equal(metrics.areaM2, 100000); // 500m * 200m = 10 ha
  assert.equal(metrics.perimeterM, 1400);
  assert.equal(metrics.centroid.x, 504250);
  assert.equal(metrics.centroid.y, 364700);

  assert.equal(isPointInPolygon([504250, 364700], rect), true);
  assert.equal(isPointInPolygon([503900, 364700], rect), false);

  const ll = localMetersToLatLon(504250, 364750);
  const back = latLonToLocalMeters(ll.lat, ll.lon);
  assert.ok(Math.abs(back.x - 504250) < 1);
  assert.ok(Math.abs(back.y - 364750) < 1);

  const analysis = analyzeDrawnUrbanZone(rect, {
    typology: 'mixed_pos',
    facilityPoints: [[504200, 364700], [503000, 364000]],
    roadSegments: [[[504000, 364700], [504500, 364700]]],
  });

  assert.equal(analysis.areaHa, 10);
  assert.equal(analysis.intersectedFacilitiesCount, 1);
  assert.equal(analysis.intersectedRoadsLengthM, 500);
  assert.ok(analysis.estimatedDwellings > 0);
  assert.ok(analysis.estimatedPopulation > 0);
  assert.ok(analysis.facilityNeeds.primarySchools >= 1);
});
