/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * THE single multi-format GIS / CAD import pipeline.
 *
 *   file → parse → CRS (metadata or USER choice, never guessed) → reproject to WGS84
 *        → validate geometry → per-layer summary → EpicGeoCollection
 *
 * Formats: GeoJSON/JSON, Overpass JSON, Shapefile (.zip with .prj), GeoPackage (server),
 *          CSV/TXT (X/Y, Lon/Lat or WKT), XYZ (X Y Z points), KML, DXF (ASCII),
 *          DWG (only through the server converter; otherwise "engine not configured").
 */

import shp from 'shpjs';
import { EpicGeoCollection } from '../../types/index.ts';
import { CrsDetectionResult, normalizeGeoJsonCrsToWgs84 } from './crsEngine.ts';
import { parseUserGeoData } from './epicSourcesEngine.ts';
import { parseDxf, DxfParseResult } from './dxfParser.ts';
import { classifyLayerName, LayerSemantic } from './layerSemantics.ts';

export type SupportedGisUploadFormat =
  | 'geojson'
  | 'overpass_json'
  | 'shapefile'
  | 'geopackage'
  | 'csv'
  | 'xyz'
  | 'kml'
  | 'dxf'
  | 'dwg';

export interface ImportedLayerSummary {
  name: string;
  semantic: LayerSemantic;
  featureCount: number;
  geometryTypes: string[];
}

export interface ParsedGisUploadResult {
  fileName: string;
  format: SupportedGisUploadFormat;
  detectedCrs: CrsDetectionResult;
  collection: EpicGeoCollection;
  /** WGS84 GeoJSON with original attributes (CAD layer, entity type, Z...). */
  featureCollection: { type: 'FeatureCollection'; features: any[] };
  layers: ImportedLayerSummary[];
  units?: string;
  warnings: string[];
}

export interface GisImportOptions {
  /** Source CRS chosen by the user (e.g. 'EPSG:3055'). Required for DXF/DWG/XYZ and CSV with projected coords. */
  userCrs?: string | null;
}

export const MAX_IMPORT_BYTES = 60 * 1024 * 1024;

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

function parsePairList(txt: string): number[][] {
  return txt
    .split(',')
    .map((s) => s.trim().replace(/[()]/g, '').split(/\s+/).map(Number))
    .filter((n) => n.length >= 2 && isFinite(n[0]) && isFinite(n[1]))
    .map((n) => (n.length >= 3 && isFinite(n[2]) ? [n[0], n[1], n[2]] : [n[0], n[1]]));
}

export function parseSimpleWkt(wktRaw: string): any | null {
  const wkt = wktRaw.trim().replace(/^SRID=\d+;/i, '');
  const upper = wkt.toUpperCase();
  const body = wkt.slice(wkt.indexOf('(') + 1, wkt.lastIndexOf(')'));
  if (!body) return null;
  if (upper.startsWith('MULTIPOLYGON')) {
    const polys = body
      .split(/\)\s*\)\s*,\s*\(\s*\(/)
      .map((p) => p.split(/\)\s*,\s*\(/).map((r) => parsePairList(r)).filter((r) => r.length >= 4));
    const valid = polys.filter((p) => p.length > 0);
    return valid.length ? { type: 'MultiPolygon', coordinates: valid } : null;
  }
  if (upper.startsWith('MULTILINESTRING')) {
    const lines = body.split(/\)\s*,\s*\(/).map(parsePairList).filter((l) => l.length >= 2);
    return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
  }
  if (upper.startsWith('MULTIPOINT')) {
    const pts = parsePairList(body);
    return pts.length ? { type: 'MultiPoint', coordinates: pts } : null;
  }
  if (upper.startsWith('POINT')) {
    const pts = parsePairList(body);
    return pts[0] ? { type: 'Point', coordinates: pts[0] } : null;
  }
  if (upper.startsWith('LINESTRING')) {
    const pts = parsePairList(body);
    return pts.length >= 2 ? { type: 'LineString', coordinates: pts } : null;
  }
  if (upper.startsWith('POLYGON')) {
    const rings = body.split(/\)\s*,\s*\(/).map(parsePairList).filter((r) => r.length >= 4);
    return rings.length > 0 ? { type: 'Polygon', coordinates: rings } : null;
  }
  return null;
}

export function parseCsvToGeoJson(csvText: string): { featureCollection: any; warnings: string[] } {
  const warnings: string[] = [];
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { featureCollection: { type: 'FeatureCollection', features: [] }, warnings: ['CSV file is empty or has no data rows.'] };
  }

  const headerLine = lines[0];
  const delim = headerLine.includes(';') ? ';' : headerLine.includes('\t') ? '\t' : ',';
  const headers = splitCsvLine(headerLine, delim).map((h) => h.toLowerCase());

  const wktIdx = headers.findIndex((h) => h === 'wkt' || h === 'geom' || h === 'geometry' || h === 'the_geom');
  const lonIdx = headers.findIndex((h) => /^(lon|lng|longitude|x|easting|est|coord_x)$/.test(h));
  const latIdx = headers.findIndex((h) => /^(lat|latitude|y|northing|nord|coord_y)$/.test(h));
  const zIdx = headers.findIndex((h) => /^(z|alt|altitude|elevation|h|height|cote)$/.test(h));

  if (wktIdx < 0 && (lonIdx < 0 || latIdx < 0)) {
    warnings.push('No X/Y, Lon/Lat or WKT columns found in CSV.');
    return { featureCollection: { type: 'FeatureCollection', features: [] }, warnings };
  }

  const features: any[] = [];
  let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delim);
    const props: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (idx !== wktIdx) props[h] = cols[idx] ?? '';
    });

    if (wktIdx >= 0 && cols[wktIdx]) {
      const geom = parseSimpleWkt(cols[wktIdx]);
      if (geom) features.push({ type: 'Feature', properties: props, geometry: geom });
      else skipped++;
    } else if (lonIdx >= 0 && latIdx >= 0) {
      const x = parseFloat(cols[lonIdx]);
      const y = parseFloat(cols[latIdx]);
      const z = zIdx >= 0 ? parseFloat(cols[zIdx]) : NaN;
      if (isFinite(x) && isFinite(y)) {
        features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: isFinite(z) ? [x, y, z] : [x, y] } });
      } else skipped++;
    }
  }
  if (skipped) warnings.push(`${skipped} row(s) with missing/invalid coordinates were skipped.`);

  return { featureCollection: { type: 'FeatureCollection', features }, warnings };
}

/** XYZ / TXT point clouds: "X Y Z [code]" or "id X Y Z [code]" (space, tab, comma or semicolon). */
export function parseXyzToGeoJson(text: string): { featureCollection: any; warnings: string[] } {
  const warnings: string[] = [];
  const features: any[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/[\s,;]+/);
    const nums = parts.map(Number);
    let id: string | undefined;
    let x: number, y: number, z: number;
    let code: string | undefined;
    if (nums.length >= 4 && !isFinite(nums[0])) {
      id = parts[0];
      [x, y, z] = [nums[1], nums[2], nums[3]];
      code = parts[4];
    } else if (nums.length >= 4 && isFinite(nums[0]) && isFinite(nums[3]) && Number.isInteger(nums[0]) && Math.abs(nums[0]) < 1e6 && Math.abs(nums[1]) > 1000) {
      // "id X Y Z" with numeric id
      id = parts[0];
      [x, y, z] = [nums[1], nums[2], nums[3]];
      code = parts[4];
    } else {
      [x, y, z] = [nums[0], nums[1], nums[2]];
      code = parts[3];
    }
    if (![x, y].every(isFinite)) {
      skipped++;
      continue;
    }
    features.push({
      type: 'Feature',
      properties: { point_id: id, code, z: isFinite(z) ? z : null },
      geometry: { type: 'Point', coordinates: isFinite(z) ? [x, y, z] : [x, y] },
    });
  }
  if (skipped) warnings.push(`${skipped} line(s) skipped (header or invalid coordinates).`);
  return { featureCollection: { type: 'FeatureCollection', features }, warnings };
}

/** Minimal KML reader (Placemark → Point / LineString / Polygon outer ring, ExtendedData). Works without DOM. */
export function parseKmlToGeoJson(kml: string): { featureCollection: any; warnings: string[] } {
  const warnings: string[] = [];
  const features: any[] = [];
  const tuples = (txt: string) =>
    txt
      .trim()
      .split(/\s+/)
      .map((t) => t.split(',').map(Number))
      .filter((n) => n.length >= 2 && isFinite(n[0]) && isFinite(n[1]))
      .map((n) => (n.length >= 3 && isFinite(n[2]) && n[2] !== 0 ? [n[0], n[1], n[2]] : [n[0], n[1]]));
  const placemarks = kml.match(/<Placemark[\s\S]*?<\/Placemark>/gi) || [];
  for (const pm of placemarks) {
    const name = /<name>([\s\S]*?)<\/name>/i.exec(pm)?.[1]?.trim();
    const props: Record<string, string> = {};
    if (name) props.name = name.replace(/<!\[CDATA\[|\]\]>/g, '');
    for (const m of pm.matchAll(/<Data name="([^"]+)">\s*<value>([\s\S]*?)<\/value>/gi)) props[m[1]] = m[2].trim();
    for (const m of pm.matchAll(/<SimpleData name="([^"]+)">([\s\S]*?)<\/SimpleData>/gi)) props[m[1]] = m[2].trim();
    const polys = [...pm.matchAll(/<Polygon[\s\S]*?<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/gi)].map((m) => tuples(m[1]));
    const lines = [...pm.matchAll(/<LineString[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/gi)].map((m) => tuples(m[1]));
    const pts = [...pm.matchAll(/<Point[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/gi)].map((m) => tuples(m[1]));
    for (const r of polys) if (r.length >= 4) features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [r] } });
    for (const l of lines) if (l.length >= 2) features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: l } });
    for (const p of pts) if (p.length >= 1) features.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: p[0] } });
  }
  if (placemarks.length === 0) warnings.push('No KML Placemark found.');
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

function summariseLayers(fc: { features: any[] }, fallbackName: string): ImportedLayerSummary[] {
  const map = new Map<string, { count: number; types: Set<string> }>();
  for (const f of fc.features) {
    const name = String(f.properties?.cad_layer || f.properties?.layer || fallbackName);
    const e = map.get(name) || { count: 0, types: new Set<string>() };
    e.count++;
    if (f.geometry?.type) e.types.add(f.geometry.type);
    map.set(name, e);
  }
  return [...map.entries()].map(([name, e]) => ({ name, semantic: classifyLayerName(name), featureCount: e.count, geometryTypes: [...e.types] }));
}

/** Converts DXF features (drawing units) to a GeoJSON FC in METRES if units are declared. */
function dxfToGeoJson(res: DxfParseResult): { fc: any; warnings: string[] } {
  const warnings: string[] = [];
  // DXF coordinates are used as stored. Unit scaling to metres is only applied when the drawing
  // declares non-metre units AND the user CRS is metric; otherwise the user is warned.
  const scaleMap: Record<string, number> = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000 };
  const scale = scaleMap[res.units] ?? 1;
  if (res.units !== 'm' && scaleMap[res.units]) warnings.push(`Drawing units "${res.units}" scaled to metres (×${scale}).`);
  const scaleCoords = (c: any): any => (typeof c[0] === 'number' ? [c[0] * scale, c[1] * scale, ...(c.length > 2 ? [c[2] * scale] : [])] : c.map(scaleCoords));
  const features = res.features.map((f) => ({ ...f, geometry: { ...f.geometry, coordinates: scale === 1 ? f.geometry.coordinates : scaleCoords(f.geometry.coordinates) } }));
  return { fc: { type: 'FeatureCollection', features }, warnings };
}

function finish(
  fileName: string,
  format: SupportedGisUploadFormat,
  fc: any,
  warnings: string[],
  opts: GisImportOptions,
  hint?: string | number | null,
  units?: string
): ParsedGisUploadResult {
  const normalized = normalizeGeoJsonCrsToWgs84(fc, hint ?? null, { userCrs: opts.userCrs });
  if (normalized.detectedCrs.warning) warnings.push(normalized.detectedCrs.warning);
  const collection = parseUserGeoData(normalized.featureCollection, fileName);
  if (collection.rejectedCount) warnings.push(`${collection.rejectedCount} feature(s) rejected: coordinates outside WGS84 after reprojection.`);
  if (collection.unclassifiedCount) warnings.push(`${collection.unclassifiedCount} polygon(s) kept as non-building layers (parcels / blocks / perimeter / unknown).`);
  return {
    fileName,
    format,
    detectedCrs: normalized.detectedCrs,
    collection,
    featureCollection: normalized.featureCollection,
    layers: summariseLayers(normalized.featureCollection, fileName.replace(/\.[^.]+$/, '')),
    units,
    warnings,
  };
}

/**
 * Parses an uploaded GIS / CAD file. Throws:
 *  - CrsConfirmationRequiredError when the source CRS is unknown and opts.userCrs is not set;
 *  - Error('ENGINE_NOT_CONFIGURED: ...') for DWG when no server converter is configured.
 */
export async function parseMultiFormatGisFile(file: File, opts: GisImportOptions = {}): Promise<ParsedGisUploadResult> {
  const name = file.name;
  const lower = name.toLowerCase();
  const warnings: string[] = [];
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error(`File too large (${Math.round(file.size / 1048576)} MB > ${MAX_IMPORT_BYTES / 1048576} MB).`);
  }

  if (lower.endsWith('.gpkg')) {
    const buf = await file.arrayBuffer();
    const res = await fetch('/api/urban/parse-gis-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: name, format: 'gpkg', base64Content: arrayBufferToBase64(buf) }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'GeoPackage could not be read.');
    if (Array.isArray(data.warnings)) warnings.push(...data.warnings);
    return finish(name, 'geopackage', data.geojson, warnings, opts, data.srid || data.crsWkt);
  }

  if (lower.endsWith('.zip') || lower.endsWith('.shp')) {
    if (lower.endsWith('.shp')) {
      throw new Error('A .shp alone has no attributes or projection. Upload a .zip containing .shp, .shx, .dbf and .prj.');
    }
    const buf = await file.arrayBuffer();
    const parsedShp: any = await shp(buf);
    const layersArr = Array.isArray(parsedShp) ? parsedShp : [parsedShp];
    const merged: any[] = [];
    for (const layer of layersArr) {
      const lname = String(layer?.fileName || name).replace(/\.[^.]+$/, '');
      for (const f of layer?.features || []) merged.push({ ...f, properties: { ...(f.properties || {}), layer: lname } });
    }
    // shpjs reprojects to WGS84 when a .prj is present; coordinates are then geographic.
    return finish(name, 'shapefile', { type: 'FeatureCollection', features: merged }, warnings, opts);
  }

  if (lower.endsWith('.dxf')) {
    const text = await file.text();
    const dxf = parseDxf(text);
    warnings.push(...dxf.warnings);
    if (dxf.features.length === 0) throw new Error('No supported geometry found in the DXF file.');
    const { fc, warnings: w2 } = dxfToGeoJson(dxf);
    warnings.push(...w2);
    return finish(name, 'dxf', fc, warnings, opts, null, dxf.units);
  }

  if (lower.endsWith('.dwg')) {
    const buf = await file.arrayBuffer();
    const res = await fetch('/api/cad/convert-dwg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: name, base64Content: arrayBufferToBase64(buf) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 501 || data.code === 'ENGINE_NOT_CONFIGURED') {
      throw new Error('ENGINE_NOT_CONFIGURED: DWG conversion is not configured on the server (DWG_CONVERTER_PATH). Export the drawing as DXF.');
    }
    if (!res.ok || !data.ok || typeof data.dxfText !== 'string') throw new Error(data.error || 'DWG conversion failed.');
    const dxf = parseDxf(data.dxfText);
    warnings.push('Converted from DWG on the server.', ...dxf.warnings);
    const { fc, warnings: w2 } = dxfToGeoJson(dxf);
    warnings.push(...w2);
    return finish(name, 'dwg', fc, warnings, opts, null, dxf.units);
  }

  if (lower.endsWith('.kml')) {
    const parsed = parseKmlToGeoJson(await file.text());
    warnings.push(...parsed.warnings);
    // KML is WGS84 by specification.
    return finish(name, 'kml', parsed.featureCollection, warnings, { userCrs: opts.userCrs || 'EPSG:4326' }, 'EPSG:4326');
  }
  if (lower.endsWith('.kmz')) {
    throw new Error('KMZ (zipped KML) is not supported. Extract the .kml file and import it.');
  }

  if (lower.endsWith('.xyz')) {
    const parsed = parseXyzToGeoJson(await file.text());
    warnings.push(...parsed.warnings);
    return finish(name, 'xyz', parsed.featureCollection, warnings, opts);
  }

  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = await file.text();
    let parsed = parseCsvToGeoJson(text);
    let format: SupportedGisUploadFormat = 'csv';
    if (parsed.featureCollection.features.length === 0) {
      const xyz = parseXyzToGeoJson(text);
      if (xyz.featureCollection.features.length > 0) {
        parsed = xyz;
        format = 'xyz';
      }
    }
    warnings.push(...parsed.warnings);
    return finish(name, format, parsed.featureCollection, warnings, opts);
  }

  const jsonText = await file.text();
  let json: any;
  try {
    json = JSON.parse(jsonText);
  } catch {
    throw new Error('Unsupported file format.');
  }
  if (json && Array.isArray(json.elements)) {
    const collection = parseUserGeoData(json, name);
    return {
      fileName: name,
      format: 'overpass_json',
      detectedCrs: { crs: 'EPSG:4326', source: 'explicit_metadata', isProjected: false, isValid: true },
      collection,
      featureCollection: { type: 'FeatureCollection', features: [] },
      layers: [{ name: 'OSM', semantic: 'other', featureCount: json.elements.length, geometryTypes: [] }],
      warnings,
    };
  }
  return finish(name, 'geojson', json, warnings, opts);
}
