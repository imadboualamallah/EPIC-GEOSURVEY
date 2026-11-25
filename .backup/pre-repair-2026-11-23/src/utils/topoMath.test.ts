/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDistance2D,
  calculateDistance3D,
  calculateBearing,
  calculatePolygonAreaAndPerimeter,
  formatArea,
  parseCoordinateCSV,
  exportParcelToDXF,
  exportParcelToGeoJSON,
} from './topoMath.ts';
import { GeoPoint, Parcel } from '../types/index.ts';

test('calculateDistance2D calculates 3-4-5 Pythagorean triangle accurately', () => {
  const p1 = { easting: 100, northing: 200 };
  const p2 = { easting: 130, northing: 240 };
  const d = calculateDistance2D(p1, p2);
  assert.equal(Math.round(d), 50);
});

test('calculateDistance3D accounts for elevation difference', () => {
  const p1: GeoPoint = { id: '1', name: 'A', easting: 0, northing: 0, elevation: 10 };
  const p2: GeoPoint = { id: '2', name: 'B', easting: 30, northing: 40, elevation: 10 };
  const d3d = calculateDistance3D(p1, p2);
  assert.equal(Math.round(d3d), 50);

  const p3: GeoPoint = { id: '3', name: 'C', easting: 0, northing: 0, elevation: 0 };
  const p4: GeoPoint = { id: '4', name: 'D', easting: 0, northing: 0, elevation: 25 };
  assert.equal(calculateDistance3D(p3, p4), 25);
});

test('calculateBearing returns topographic azimuth from North clockwise', () => {
  const origin = { easting: 0, northing: 0 };
  // Due North (dx=0, dy>0) -> 0 deg, 0 gon
  const north = { easting: 0, northing: 50 };
  const bNorth = calculateBearing(origin, north);
  assert.equal(bNorth.degrees, 0);
  assert.equal(bNorth.grads, 0);

  // Due East (dx>0, dy=0) -> 90 deg, 100 gon
  const east = { easting: 50, northing: 0 };
  const bEast = calculateBearing(origin, east);
  assert.equal(bEast.degrees, 90);
  assert.equal(bEast.grads, 100);

  // Due South (dx=0, dy<0) -> 180 deg, 200 gon
  const south = { easting: 0, northing: -50 };
  const bSouth = calculateBearing(origin, south);
  assert.equal(bSouth.degrees, 180);
  assert.equal(bSouth.grads, 200);
});

test('calculatePolygonAreaAndPerimeter computes Gauss shoelace formula for a rectangle', () => {
  // Rectangle 100m x 50m = 5000 m2, perimeter = 300m
  const rectPoints: GeoPoint[] = [
    { id: '1', name: 'B1', easting: 0, northing: 0, elevation: 10 },
    { id: '2', name: 'B2', easting: 100, northing: 0, elevation: 10 },
    { id: '3', name: 'B3', easting: 100, northing: 50, elevation: 12 },
    { id: '4', name: 'B4', easting: 0, northing: 50, elevation: 12 },
  ];

  const result = calculatePolygonAreaAndPerimeter(rectPoints);
  assert.equal(result.areaM2, 5000);
  assert.equal(result.perimeterM, 300);
});

test('formatArea formats hectares and square meters correctly', () => {
  assert.equal(formatArea(50000).includes('5.00 ha'), true);
  assert.equal(formatArea(850).includes('850 m²'), true);
});

test('parseCoordinateCSV parses valid semicolon-separated survey points', () => {
  const csv = `BORNE;X;Y;Z;CODE;DESCRIPTION
B1;390120.50;586230.10;15.20;BORNE;Borne angle Nord
B2;390180.20;586235.80;15.80;BORNE;Borne Est
B3;390175.40;586150.30;14.90;BORNE;Borne Sud`;

  const { points, errors } = parseCoordinateCSV(csv);
  assert.equal(errors.length, 0);
  assert.equal(points.length, 3);
  assert.equal(points[0].name, 'B1');
  assert.equal(points[0].easting, 390120.5);
  assert.equal(points[0].northing, 586230.1);
  assert.equal(points[0].elevation, 15.2);
});

test('exportParcelToGeoJSON and DXF output valid strings', () => {
  const sampleParcel: Parcel = {
    id: 'p1',
    reference: 'TF-28491/Abidjan',
    ownerName: 'Société Immobilière Horizon SARL',
    areaM2: 50000,
    perimeterM: 920,
    location: 'Bingerville, Abidjan',
    crs: 'WGS 84 / UTM Zone 30N',
    status: 'actif',
    createdAt: '2026-03-01',
    points: [
      { id: '1', name: 'B1', easting: 395120, northing: 588230, elevation: 22 },
      { id: '2', name: 'B2', easting: 395370, northing: 588230, elevation: 23 },
      { id: '3', name: 'B3', easting: 395370, northing: 588030, elevation: 21 },
      { id: '4', name: 'B4', easting: 395120, northing: 588030, elevation: 20 },
    ],
  };

  const geoJson = exportParcelToGeoJSON(sampleParcel);
  assert.equal(geoJson.includes('FeatureCollection'), true);
  assert.equal(geoJson.includes('TF-28491/Abidjan'), true);

  const dxf = exportParcelToDXF(sampleParcel);
  assert.equal(dxf.includes('CADASTRE_LIMITES'), true);
  assert.equal(dxf.includes('POLYLINE'), true);
  assert.equal(dxf.includes('BORNES_POINTS'), true);
});
