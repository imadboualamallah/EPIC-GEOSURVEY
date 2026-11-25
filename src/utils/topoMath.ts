/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GeoPoint, Parcel } from '../types/index.ts';

/**
 * Calculates 2D Euclidean horizontal distance between two projected coordinates in meters
 */
export function calculateDistance2D(
  p1: { easting: number; northing: number },
  p2: { easting: number; northing: number }
): number {
  const dx = p2.easting - p1.easting;
  const dy = p2.northing - p1.northing;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Calculates 3D slope distance between two survey points
 */
export function calculateDistance3D(p1: GeoPoint, p2: GeoPoint): number {
  const dx = p2.easting - p1.easting;
  const dy = p2.northing - p1.northing;
  const dz = (p2.elevation || 0) - (p1.elevation || 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Calculates elevation difference Delta Z (Z2 - Z1)
 */
export function calculateDeltaZ(p1: GeoPoint, p2: GeoPoint): number {
  return (p2.elevation || 0) - (p1.elevation || 0);
}

/**
 * Calculates slope percentage: (Delta Z / Dist2D) * 100
 */
export function calculateSlopePercent(p1: GeoPoint, p2: GeoPoint): number {
  const d2d = calculateDistance2D(p1, p2);
  if (d2d === 0) return 0;
  return (calculateDeltaZ(p1, p2) / d2d) * 100;
}

/**
 * Calculates slope angle in degrees
 */
export function calculateSlopeAngleDeg(p1: GeoPoint, p2: GeoPoint): number {
  const d2d = calculateDistance2D(p1, p2);
  if (d2d === 0) return 0;
  const rad = Math.atan(Math.abs(calculateDeltaZ(p1, p2)) / d2d);
  return (rad * 180) / Math.PI;
}

/**
 * Calculates survey bearing / azimuth (Gisement) from North clockwise
 * In geodesy/surveying: X = Easting, Y = Northing. G = atan2(dx, dy)
 * Returns degrees [0, 360) and grads/gon [0, 400)
 */
export function calculateBearing(
  p1: { easting: number; northing: number },
  p2: { easting: number; northing: number }
): { degrees: number; grads: number } {
  const dx = p2.easting - p1.easting;
  const dy = p2.northing - p1.northing;

  if (dx === 0 && dy === 0) {
    return { degrees: 0, grads: 0 };
  }

  let rad = Math.atan2(dx, dy);
  if (rad < 0) {
    rad += 2 * Math.PI;
  }

  const deg = (rad * 180) / Math.PI;
  const grad = (rad * 200) / Math.PI;

  return {
    degrees: Number(deg.toFixed(4)),
    grads: Number(grad.toFixed(4)),
  };
}

/**
 * Calculates polygon area using the Gauss Shoelace formula and perimeter
 * Supports vertices in clockwise or counterclockwise order
 */
export function calculatePolygonAreaAndPerimeter(points: GeoPoint[]): {
  areaM2: number;
  perimeterM: number;
} {
  const n = points.length;
  if (n < 3) {
    return { areaM2: 0, perimeterM: 0 };
  }

  let areaSum = 0;
  let perimeterSum = 0;

  for (let i = 0; i < n; i++) {
    const pCurrent = points[i];
    const pNext = points[(i + 1) % n];

    // Gauss shoelace term
    areaSum += pCurrent.easting * pNext.northing - pNext.easting * pCurrent.northing;

    // Euclidean perimeter segment
    perimeterSum += calculateDistance2D(pCurrent, pNext);
  }

  const areaM2 = Math.abs(areaSum) / 2.0;

  return {
    areaM2: Number(areaM2.toFixed(2)),
    perimeterM: Number(perimeterSum.toFixed(2)),
  };
}

/**
 * Formats area according to topographic conventions:
 * e.g. "50 000 m² (5.00 ha)" or "850 m²" exactly matching the reference screenshot
 */
export function formatArea(areaM2: number): string {
  if (isNaN(areaM2) || areaM2 <= 0) return '0 m²';

  const intFormatted = Math.round(areaM2).toLocaleString('fr-FR');

  if (areaM2 >= 10000) {
    const ha = (areaM2 / 10000).toFixed(2);
    return `${intFormatted} m² (${ha} ha)`;
  }

  return `${intFormatted} m²`;
}

/**
 * Formats currency (e.g. "2 000 FCFA", "1 500 €")
 */
export function formatCurrency(amount: number, currency = 'DZD'): string {
  const numFormatted = Math.round(amount).toLocaleString('fr-FR');
  return `${numFormatted} ${currency}`;
}

/**
 * Export points list to standard surveying CSV format (ID,X,Y,Z,CODE,DESCRIPTION)
 */
export function exportPointsToCSV(points: GeoPoint[]): string {
  const headers = ['POINT_ID', 'EASTING_X', 'NORTHING_Y', 'ELEVATION_Z', 'CODE', 'DESCRIPTION'];
  const rows = points.map((p) => [
    `"${p.name}"`,
    p.easting.toFixed(4),
    p.northing.toFixed(4),
    p.elevation.toFixed(4),
    `"${p.code || 'BORNE'}"`,
    `"${(p.description || '').replace(/"/g, '""')}"`,
  ]);

  return [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}

/**
 * Robust CSV/TXT coordinate parser
 * Detects headers, delimiters (;, comma, tab, space), validates numeric values, and flags errors
 */
export function parseCoordinateCSV(csvText: string): {
  points: GeoPoint[];
  errors: string[];
  warnings: string[];
} {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const points: GeoPoint[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenIds = new Set<string>();

  if (lines.length === 0) {
    return { points, errors: ['Le fichier est vide.'], warnings };
  }

  // Detect delimiter from first row
  const firstLine = lines[0];
  let delimiter = ',';
  if (firstLine.includes(';')) delimiter = ';';
  else if (firstLine.includes('\t')) delimiter = '\t';
  else if (firstLine.includes(' ') && !firstLine.includes(',')) delimiter = ' ';

  let startIndex = 0;
  // Check if first line contains header text
  if (/[a-zA-Z]/.test(firstLine) && !firstLine.match(/^\s*[0-9]/)) {
    startIndex = 1;
  }

  for (let i = startIndex; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine) continue;

    // Split handling spaces or quotes
    const parts = delimiter === ' '
      ? rawLine.split(/\s+/)
      : rawLine.split(delimiter).map((p) => p.replace(/^"|"$/g, '').trim());

    if (parts.length < 3) {
      errors.push(`Ligne ${i + 1}: Données insuffisantes (minimum Requis: Nom, X, Y) -> "${rawLine}"`);
      continue;
    }

    const name = parts[0] || `P${i + 1}`;
    const x = parseFloat(parts[1].replace(',', '.'));
    const y = parseFloat(parts[2].replace(',', '.'));
    // Missing Z stays missing (NaN) – never replaced by 0.
    const z = parts.length > 3 ? parseFloat(parts[3].replace(',', '.')) : NaN;
    const code = parts.length > 4 ? parts[4] : '';
    const desc = parts.length > 5 ? parts.slice(5).join(' ') : '';

    if (isNaN(x) || isNaN(y)) {
      errors.push(`Ligne ${i + 1}: Coordonnées invalides pour le point "${name}" (X="${parts[1]}", Y="${parts[2]}")`);
      continue;
    }

    if (seenIds.has(name)) {
      warnings.push(`Ligne ${i + 1}: Identifiant en double détecté "${name}". Un index automatique a été ajouté.`);
    }
    seenIds.add(name);
    if (isNaN(z)) warnings.push(`Ligne ${i + 1}: "${name}" sans altitude (Z manquant).`);

    points.push({
      id: `pt_${Date.now()}_${i}`,
      name,
      easting: x,
      northing: y,
      elevation: z,
      code,
      description: desc,
    });
  }

  return { points, errors, warnings };
}

/**
 * Exports a parcel and its boundary points to standard GeoJSON FeatureCollection
 */
export function exportParcelToGeoJSON(parcel: Parcel): string {
  const polygonCoordinates: number[][] = parcel.points.map((p) => [p.easting, p.northing]);
  if (polygonCoordinates.length >= 3) {
    // GeoJSON polygons must be closed
    polygonCoordinates.push([...polygonCoordinates[0]]);
  }

  const pointFeatures = parcel.points.map((p) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [p.easting, p.northing, p.elevation || 0],
    },
    properties: {
      pointId: p.name,
      code: p.code || 'BORNE',
      description: p.description || '',
      elevation: p.elevation || 0,
    },
  }));

  const polygonFeature = {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [polygonCoordinates],
    },
    properties: {
      reference: parcel.reference,
      owner: parcel.ownerName,
      areaM2: parcel.areaM2,
      perimeterM: parcel.perimeterM,
      crs: parcel.crs,
      location: parcel.location,
    },
  };

  const geoJson = {
    type: 'FeatureCollection',
    name: parcel.reference,
    crs: {
      type: 'name',
      properties: { name: parcel.crs },
    },
    features: [polygonFeature, ...pointFeatures],
  };

  return JSON.stringify(geoJson, null, 2);
}

/**
 * Exports a parcel and its boundary points to AutoCAD ASCII DXF (R12/2000 compatible)
 * Directly readable in AutoCAD, Civil 3D, and QGIS!
 */
export function exportParcelToDXF(parcel: Parcel): string {
  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1009', // R11/R12 ASCII DXF
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE',
    '2', 'LAYER',
    '70', '2',
    '0', 'LAYER',
    '2', 'CADASTRE_LIMITES',
    '70', '64',
    '62', '3', // Green
    '6', 'CONTINUOUS',
    '0', 'LAYER',
    '2', 'BORNES_POINTS',
    '70', '64',
    '62', '1', // Red
    '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  // 1. Closed Polyline for parcel boundary
  if (parcel.points.length >= 3) {
    lines.push(
      '0', 'POLYLINE',
      '8', 'CADASTRE_LIMITES',
      '66', '1',
      '70', '1' // 1 = closed polyline
    );

    for (const p of parcel.points) {
      lines.push(
        '0', 'VERTEX',
        '8', 'CADASTRE_LIMITES',
        '10', p.easting.toFixed(4),
        '20', p.northing.toFixed(4),
        '30', (p.elevation || 0).toFixed(4)
      );
    }
    lines.push('0', 'SEQEND');
  }

  // 2. Individual Point Markers & Text Labels
  for (const p of parcel.points) {
    // Point entity
    lines.push(
      '0', 'POINT',
      '8', 'BORNES_POINTS',
      '10', p.easting.toFixed(4),
      '20', p.northing.toFixed(4),
      '30', (p.elevation || 0).toFixed(4)
    );

    // Text label
    lines.push(
      '0', 'TEXT',
      '8', 'BORNES_POINTS',
      '10', (p.easting + 0.8).toFixed(4),
      '20', (p.northing + 0.8).toFixed(4),
      '30', (p.elevation || 0).toFixed(4),
      '40', '1.5', // Text height in meters
      '1', `${p.name} (${p.code || 'BORNE'})`
    );
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

// ==========================================
// Polar point (radiation) and traverse adjustment
// ==========================================

/** Coordinates of a point from a station, an azimuth (grads, from North clockwise) and a horizontal distance. */
export function computePolarPoint(
  station: { easting: number; northing: number; elevation?: number },
  azimuthGrads: number,
  horizontalDistanceM: number,
  deltaZ?: number
): { easting: number; northing: number; elevation: number | null } {
  const a = (azimuthGrads * Math.PI) / 200;
  return {
    easting: station.easting + horizontalDistanceM * Math.sin(a),
    northing: station.northing + horizontalDistanceM * Math.cos(a),
    elevation: Number.isFinite(station.elevation) && Number.isFinite(deltaZ) ? (station.elevation as number) + (deltaZ as number) : null,
  };
}

export interface TraverseLeg {
  /** Horizontal angle measured at the station (grads, clockwise from back-sight to fore-sight). */
  angleGrads: number;
  distanceM: number;
}

export interface TraverseResult {
  points: Array<{ easting: number; northing: number; rawEasting: number; rawNorthing: number }>;
  angularMisclosureGrads: number | null;
  linearMisclosureM: number;
  misclosureE: number;
  misclosureN: number;
  totalLengthM: number;
  relativePrecision: number | null; // 1 / N
}

/**
 * Traverse computation with Bowditch (compass rule) adjustment.
 *  - start: known first station, startAzimuthGrads: azimuth of the first leg (from start to station 2)
 *  - legs[i].angleGrads is the angle measured at station i+1 (used for leg i+1); legs[0].angleGrads is ignored
 *  - closeTo: known coordinates of the last station (closed / connected traverse). If absent, open traverse (no adjustment).
 *  - closingAzimuthGrads: known azimuth after the last station, to compute and distribute the angular misclosure.
 */
export function computeTraverse(params: {
  start: { easting: number; northing: number };
  startAzimuthGrads: number;
  legs: TraverseLeg[];
  closeTo?: { easting: number; northing: number } | null;
  closingAzimuthGrads?: number | null;
  closingAngleGrads?: number | null;
}): TraverseResult {
  const { start, legs } = params;
  const n = legs.length;
  // azimuths
  const az: number[] = [];
  let current = params.startAzimuthGrads;
  for (let i = 0; i < n; i++) {
    if (i > 0) current = current + legs[i].angleGrads - 200;
    current = ((current % 400) + 400) % 400;
    az.push(current);
  }
  let angularMis: number | null = null;
  if (params.closingAzimuthGrads != null && params.closingAngleGrads != null && n > 0) {
    let finalAz = az[n - 1] + params.closingAngleGrads - 200;
    finalAz = ((finalAz % 400) + 400) % 400;
    angularMis = finalAz - params.closingAzimuthGrads;
    if (angularMis > 200) angularMis -= 400;
    if (angularMis < -200) angularMis += 400;
    // distribute equally over the n+1 measured angles
    for (let i = 0; i < n; i++) az[i] -= (angularMis * (i + 1)) / (n + 1);
  }
  const raw: Array<{ e: number; nn: number }> = [{ e: start.easting, nn: start.northing }];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = (az[i] * Math.PI) / 200;
    const prev = raw[raw.length - 1];
    raw.push({ e: prev.e + legs[i].distanceM * Math.sin(a), nn: prev.nn + legs[i].distanceM * Math.cos(a) });
    total += legs[i].distanceM;
  }
  const last = raw[raw.length - 1];
  const fE = params.closeTo ? last.e - params.closeTo.easting : 0;
  const fN = params.closeTo ? last.nn - params.closeTo.northing : 0;
  let cum = 0;
  const points = raw.map((p, i) => {
    if (i > 0) cum += legs[i - 1].distanceM;
    const k = params.closeTo && total > 0 ? cum / total : 0;
    return { easting: p.e - fE * k, northing: p.nn - fN * k, rawEasting: p.e, rawNorthing: p.nn };
  });
  const lin = Math.hypot(fE, fN);
  return {
    points,
    angularMisclosureGrads: angularMis,
    linearMisclosureM: lin,
    misclosureE: fE,
    misclosureN: fN,
    totalLengthM: total,
    relativePrecision: params.closeTo && lin > 0 ? total / lin : null,
  };
}

/** Linear interpolation of Z at distance d along A→B. */
export function interpolateElevation(a: GeoPoint, b: GeoPoint, distanceFromA: number): number | null {
  const d = calculateDistance2D(a, b);
  if (!(d > 0) || !Number.isFinite(a.elevation) || !Number.isFinite(b.elevation)) return null;
  return a.elevation + ((b.elevation - a.elevation) * distanceFromA) / d;
}
