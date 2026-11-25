/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Multi-Format GIS File Acquisition Parser:
 * Supports GeoJSON (.geojson, .json), Shapefile (.zip / .shp), GeoPackage (.gpkg), and CSV (coordinates or WKT).
 * Performs CRS detection, validation, reprojection to WGS84/Analysis CRS, and geometry validation.
 */

import shp from 'shpjs';
import { EpicGeoCollection } from '../../types/index.ts';
import { CrsDetectionResult, normalizeGeoJsonCrsToWgs84 } from './crsEngine.ts';
import { parseUserGeoData } from './epicSourcesEngine.ts';

export type SupportedGisUploadFormat = 'geojson' | 'overpass_json' | 'shapefile' | 'geopackage' | 'csv';

export interface ParsedGisUploadResult {
  fileName: string;
  format: SupportedGisUploadFormat;
  detectedCrs: CrsDetectionResult;
  collection: EpicGeoCollection;
  warnings: string[];
}

function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseSimpleWkt(wktRaw: string): any | null {
  const wkt = wktRaw.trim().replace(/^SRID=\d+;/i, '');
  const upper = wkt.toUpperCase();
  const parsePairList = (txt: string): [number, number][] =>
    txt
      .split(',')
      .map((s) => s.trim().split(/\s+/).map(Number))
      .filter((n) => n.length >= 2 && isFinite(n[0]) && isFinite(n[1]))
      .map((n) => [n[0], n[1]]);

  if (upper.startsWith('POINT')) {
    const m = wkt.match(/\(([^)]+)\)/);
    if (!m) return null;
    const pts = parsePairList(m[1]);
    return pts[0] ? { type: 'Point', coordinates: pts[0] } : null;
  }
  if (upper.startsWith('LINESTRING')) {
    const m = wkt.match(/\(([^)]+)\)/);
    if (!m) return null;
    const pts = parsePairList(m[1]);
    return pts.length >= 2 ? { type: 'LineString', coordinates: pts } : null;
  }
  if (upper.startsWith('POLYGON')) {
    const inner = wkt.slice(wkt.indexOf('((') + 2, wkt.lastIndexOf('))'));
    if (!inner) return null;
    const rings = inner.split('),(').map(parsePairList).filter((r) => r.length >= 4);
    return rings.length > 0 ? { type: 'Polygon', coordinates: rings } : null;
  }
  return null;
}

export function parseCsvToGeoJson(csvText: string): { featureCollection: any; warnings: string[] } {
  const warnings: string[] = [];
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { featureCollection: { type: 'FeatureCollection', features: [] }, warnings: ['ملف CSV فارغ أو لا يحتوي على صفوف بيانات.'] };
  }

  const headerLine = lines[0];
  const delim = headerLine.includes(';') ? ';' : headerLine.includes('\t') ? '\t' : ',';
  const headers = splitCsvLine(headerLine, delim).map((h) => h.toLowerCase());

  const wktIdx = headers.findIndex((h) => h === 'wkt' || h === 'geom' || h === 'geometry' || h === 'the_geom');
  const lonIdx = headers.findIndex((h) => /^(lon|lng|longitude|x|easting|coord_x)$/.test(h));
  const latIdx = headers.findIndex((h) => /^(lat|latitude|y|northing|coord_y)$/.test(h));

  if (wktIdx < 0 && (lonIdx < 0 || latIdx < 0)) {
    warnings.push('لم يتم العثور على أعمدة إحداثيات قياسية (X/Y أو Lon/Lat أو WKT) في ملف CSV.');
    return { featureCollection: { type: 'FeatureCollection', features: [] }, warnings };
  }

  const features: any[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delim);
    const props: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (idx !== wktIdx) props[h] = cols[idx] ?? '';
    });

    if (wktIdx >= 0 && cols[wktIdx]) {
      const geom = parseSimpleWkt(cols[wktIdx]);
      if (geom) {
        features.push({ type: 'Feature', properties: props, geometry: geom });
      }
    } else if (lonIdx >= 0 && latIdx >= 0) {
      const x = parseFloat(cols[lonIdx]);
      const y = parseFloat(cols[latIdx]);
      if (isFinite(x) && isFinite(y)) {
        features.push({
          type: 'Feature',
          properties: props,
          geometry: { type: 'Point', coordinates: [x, y] },
        });
      }
    }
  }

  return { featureCollection: { type: 'FeatureCollection', features }, warnings };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Parses uploaded GIS file (GeoJSON, Overpass JSON, Shapefile .zip/.shp, GeoPackage .gpkg, CSV).
 * Runs CRS detection, validation, and reprojection into WGS84 for unified spatial analysis.
 */
export async function parseMultiFormatGisFile(file: File): Promise<ParsedGisUploadResult> {
  const name = file.name;
  const lower = name.toLowerCase();
  const warnings: string[] = [];

  // 1. GeoPackage (.gpkg) -> Backend SQLite + WKB parser
  if (lower.endsWith('.gpkg')) {
    const buf = await file.arrayBuffer();
    const res = await fetch('/api/urban/parse-gis-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: name,
        format: 'gpkg',
        base64Content: arrayBufferToBase64(buf),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'تعذر قراءة ملف GeoPackage (.gpkg).');
    }
    const normalized = normalizeGeoJsonCrsToWgs84(data.geojson, data.srid || data.crsWkt);
    if (normalized.detectedCrs.warning) warnings.push(normalized.detectedCrs.warning);
    if (Array.isArray(data.warnings)) warnings.push(...data.warnings);
    const collection = parseUserGeoData(normalized.featureCollection, name);
    return {
      fileName: name,
      format: 'geopackage',
      detectedCrs: normalized.detectedCrs,
      collection,
      warnings,
    };
  }

  // 2. Shapefile (.zip or .shp) via shpjs
  if (lower.endsWith('.zip') || lower.endsWith('.shp')) {
    const buf = await file.arrayBuffer();
    const parsedShp = await shp(buf);
    const mergedFeatures: any[] = [];
    if (Array.isArray(parsedShp)) {
      for (const layer of parsedShp) {
        if (layer?.features) mergedFeatures.push(...layer.features);
      }
    } else if (parsedShp?.features) {
      mergedFeatures.push(...parsedShp.features);
    }
    const fc = { type: 'FeatureCollection', features: mergedFeatures };
    const normalized = normalizeGeoJsonCrsToWgs84(fc);
    if (normalized.detectedCrs.warning) warnings.push(normalized.detectedCrs.warning);
    const collection = parseUserGeoData(normalized.featureCollection, name);
    return {
      fileName: name,
      format: 'shapefile',
      detectedCrs: normalized.detectedCrs,
      collection,
      warnings,
    };
  }

  // 3. CSV with coordinates / WKT
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const csvParsed = parseCsvToGeoJson(text);
    warnings.push(...csvParsed.warnings);
    const normalized = normalizeGeoJsonCrsToWgs84(csvParsed.featureCollection);
    if (normalized.detectedCrs.warning) warnings.push(normalized.detectedCrs.warning);
    const collection = parseUserGeoData(normalized.featureCollection, name);
    return {
      fileName: name,
      format: 'csv',
      detectedCrs: normalized.detectedCrs,
      collection,
      warnings,
    };
  }

  // 4. GeoJSON / Overpass JSON
  const jsonText = await file.text();
  const json = JSON.parse(jsonText);
  if (json && Array.isArray(json.elements)) {
    const collection = parseUserGeoData(json, name);
    return {
      fileName: name,
      format: 'overpass_json',
      detectedCrs: {
        crs: 'EPSG:4326',
        source: 'explicit_metadata',
        isProjected: false,
        isValid: true,
      },
      collection,
      warnings,
    };
  }

  const normalized = normalizeGeoJsonCrsToWgs84(json);
  if (normalized.detectedCrs.warning) warnings.push(normalized.detectedCrs.warning);
  const collection = parseUserGeoData(normalized.featureCollection, name);
  return {
    fileName: name,
    format: 'geojson',
    detectedCrs: normalized.detectedCrs,
    collection,
    warnings,
  };
}
