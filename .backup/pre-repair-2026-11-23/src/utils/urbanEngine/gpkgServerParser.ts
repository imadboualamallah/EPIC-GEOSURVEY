/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side GeoPackage (.gpkg) reader using Node 22 built-in `node:sqlite`
 * and an OGC GeoPackage Binary / WKB geometry decoder -> GeoJSON FeatureCollection.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface WkbReadState {
  offset: number;
}

function readUInt32(buf: Buffer, state: WkbReadState, le: boolean): number {
  const v = le ? buf.readUInt32LE(state.offset) : buf.readUInt32BE(state.offset);
  state.offset += 4;
  return v;
}

function readDouble(buf: Buffer, state: WkbReadState, le: boolean): number {
  const v = le ? buf.readDoubleLE(state.offset) : buf.readDoubleBE(state.offset);
  state.offset += 8;
  return v;
}

function decodeWkbGeometry(buf: Buffer, state: WkbReadState): any | null {
  if (state.offset + 5 > buf.length) return null;
  const byteOrder = buf.readUInt8(state.offset);
  state.offset += 1;
  const le = byteOrder === 1;

  let rawType = readUInt32(buf, state, le);
  let hasZ = false;
  let hasM = false;

  // Handle ISO/OGC WKB (1000/2000/3000 offsets) & EWKB (0x80000000 / 0x40000000 / 0x20000000 flags)
  if (rawType & 0x80000000) hasZ = true;
  if (rawType & 0x40000000) hasM = true;
  const hasSridFlag = (rawType & 0x20000000) !== 0;
  rawType = rawType & 0x0fffffff;

  if (hasSridFlag) {
    state.offset += 4;
  }

  if (rawType >= 3000 && rawType < 4000) {
    hasZ = true;
    hasM = true;
    rawType -= 3000;
  } else if (rawType >= 2000 && rawType < 3000) {
    hasM = true;
    rawType -= 2000;
  } else if (rawType >= 1000 && rawType < 2000) {
    hasZ = true;
    rawType -= 1000;
  }

  const readCoord = (): [number, number] => {
    const x = readDouble(buf, state, le);
    const y = readDouble(buf, state, le);
    if (hasZ) state.offset += 8;
    if (hasM) state.offset += 8;
    return [x, y];
  };

  const readRing = (): [number, number][] => {
    const count = readUInt32(buf, state, le);
    const pts: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      pts.push(readCoord());
    }
    return pts;
  };

  switch (rawType) {
    case 1: {
      // Point
      return { type: 'Point', coordinates: readCoord() };
    }
    case 2: {
      // LineString
      return { type: 'LineString', coordinates: readRing() };
    }
    case 3: {
      // Polygon
      const numRings = readUInt32(buf, state, le);
      const rings: [number, number][][] = [];
      for (let r = 0; r < numRings; r++) {
        rings.push(readRing());
      }
      return { type: 'Polygon', coordinates: rings };
    }
    case 4: {
      // MultiPoint
      const count = readUInt32(buf, state, le);
      const coords: [number, number][] = [];
      for (let i = 0; i < count; i++) {
        const g = decodeWkbGeometry(buf, state);
        if (g?.coordinates) coords.push(g.coordinates);
      }
      return { type: 'MultiPoint', coordinates: coords };
    }
    case 5: {
      // MultiLineString
      const count = readUInt32(buf, state, le);
      const lines: [number, number][][] = [];
      for (let i = 0; i < count; i++) {
        const g = decodeWkbGeometry(buf, state);
        if (g?.coordinates) lines.push(g.coordinates);
      }
      return { type: 'MultiLineString', coordinates: lines };
    }
    case 6: {
      // MultiPolygon
      const count = readUInt32(buf, state, le);
      const polys: [number, number][][][] = [];
      for (let i = 0; i < count; i++) {
        const g = decodeWkbGeometry(buf, state);
        if (g?.coordinates) polys.push(g.coordinates);
      }
      return { type: 'MultiPolygon', coordinates: polys };
    }
    default:
      return null;
  }
}

export function decodeGpkgBinaryGeometry(rawBlob: Uint8Array | Buffer): any | null {
  const buf = Buffer.isBuffer(rawBlob) ? rawBlob : Buffer.from(rawBlob);
  if (buf.length < 8) return null;

  // Check OGC GeoPackage Binary Header magic 'GP' (0x47, 0x50)
  if (buf[0] === 0x47 && buf[1] === 0x50) {
    const flags = buf[3];
    const emptyFlag = (flags >> 4) & 0x01;
    if (emptyFlag === 1) return null;
    const envelopeIndicator = (flags >> 1) & 0x07;
    const envelopeBytes =
      envelopeIndicator === 0
        ? 0
        : envelopeIndicator === 1
        ? 32
        : envelopeIndicator === 2 || envelopeIndicator === 3
        ? 48
        : envelopeIndicator === 4
        ? 64
        : 0;
    const wkbStart = 8 + envelopeBytes;
    if (wkbStart >= buf.length) return null;
    return decodeWkbGeometry(buf, { offset: wkbStart });
  }

  // Fallback: raw WKB directly
  return decodeWkbGeometry(buf, { offset: 0 });
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

export interface ParsedGeoPackageOutput {
  geojson: { type: 'FeatureCollection'; features: any[] };
  srid: number | null;
  crsWkt: string | null;
  warnings: string[];
}

export function parseGeoPackageBuffer(gpkgBuffer: Buffer): ParsedGeoPackageOutput {
  const tmpFile = path.join(
    os.tmpdir(),
    `urbanplan_gpkg_${Date.now()}_${Math.random().toString(36).slice(2)}.gpkg`
  );
  fs.writeFileSync(tmpFile, gpkgBuffer);

  const warnings: string[] = [];
  const features: any[] = [];
  let srid: number | null = null;
  let crsWkt: string | null = null;

  try {
    const db = new DatabaseSync(tmpFile, { open: true, readOnly: true });
    try {
      const contents = db
        .prepare(
          `SELECT table_name, srs_id FROM gpkg_contents WHERE data_type = 'features'`
        )
        .all() as Array<{ table_name: string; srs_id: number | null }>;

      if (contents.length === 0) {
        throw new Error('ملف GeoPackage لا يحتوي على أي طبقات اتجاهية (feature layers).');
      }

      const geomCols = db
        .prepare(`SELECT table_name, column_name, srs_id FROM gpkg_geometry_columns`)
        .all() as Array<{ table_name: string; column_name: string; srs_id: number | null }>;

      const srsRows = db
        .prepare(
          `SELECT srs_id, organization, organization_coordsys_id, definition FROM gpkg_spatial_ref_sys`
        )
        .all() as Array<{
          srs_id: number;
          organization: string | null;
          organization_coordsys_id: number | null;
          definition: string | null;
        }>;
      const srsById = new Map(srsRows.map((r) => [r.srs_id, r]));

      for (const layer of contents) {
        const gCol = geomCols.find((g) => g.table_name === layer.table_name);
        const geomColumnName = gCol?.column_name || 'geom';
        const layerSrsId = gCol?.srs_id ?? layer.srs_id ?? null;

        if (srid === null && layerSrsId !== null) {
          const srsInfo = srsById.get(layerSrsId);
          srid = srsInfo?.organization_coordsys_id ?? layerSrsId;
          crsWkt = srsInfo?.definition || null;
        }

        const rows = db
          .prepare(`SELECT * FROM ${quoteIdent(layer.table_name)} LIMIT 50000`)
          .all() as Array<Record<string, unknown>>;

        for (const row of rows) {
          const rawGeom = row[geomColumnName];
          if (!rawGeom || !(rawGeom instanceof Uint8Array)) continue;
          const geometry = decodeGpkgBinaryGeometry(rawGeom);
          if (!geometry) continue;

          const properties: Record<string, unknown> = { gpkg_layer: layer.table_name };
          for (const [k, v] of Object.entries(row)) {
            if (k === geomColumnName) continue;
            if (v instanceof Uint8Array) continue;
            properties[k] = typeof v === 'bigint' ? Number(v) : v;
          }
          features.push({
            type: 'Feature',
            properties,
            geometry,
          });
        }
      }

      if (features.length === 0) {
        warnings.push('تم فتح ملف GeoPackage بنجاح لكنه لا يحتوي على أشكال هندسية صالحة.');
      }
    } finally {
      db.close();
    }
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }

  return {
    geojson: { type: 'FeatureCollection', features },
    srid,
    crsWkt,
    warnings,
  };
}
