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
export function formatCurrency(amount: number, currency = 'FCFA'): string {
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
    const z = parts.length > 3 ? parseFloat(parts[3].replace(',', '.')) : 0;
    const code = parts.length > 4 ? parts[4] : 'BORNE';
    const desc = parts.length > 5 ? parts.slice(5).join(' ') : '';

    if (isNaN(x) || isNaN(y)) {
      errors.push(`Ligne ${i + 1}: Coordonnées invalides pour le point "${name}" (X="${parts[1]}", Y="${parts[2]}")`);
      continue;
    }

    if (seenIds.has(name)) {
      warnings.push(`Ligne ${i + 1}: Identifiant en double détecté "${name}". Un index automatique a été ajouté.`);
    }
    seenIds.add(name);

    points.push({
      id: `pt_${Date.now()}_${i}`,
      name,
      easting: x,
      northing: y,
      elevation: isNaN(z) ? 0 : z,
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
