/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side OGC GeoPackage (.gpkg) Writer for Topography Contours
 * using Node 22 built-in `node:sqlite` + GPKG Binary WKB LineStringZ geometries.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ContourLineFeature } from '../../../types/index.ts';

function encodeGpkgLineStringZ(pts: [number, number][], elevation: number, srsId: number): Buffer {
  // OGC GeoPackage Binary Header:
  // 'GP' (2B), version=0 (1B), flags=0x03 (1B: little-endian=1, no-envelope=0 -> 0x01; wait: bit0 is endianness 1=LE), srs_id (4B int32)
  // Wait: GeoPackage Spec flags byte:
  // bit 0: 1 (little-endian), bits 1-3: 000 (no envelope), bit 4: 0 (standard), bit 5: 0 (non-empty) => 0x01
  const headerSize = 8;
  // WKB LineStringZ (type = 1002):
  // byteOrder (1B) + wkbType (4B) + numPoints (4B) + numPoints * 24B (X, Y, Z float64)
  const wkbSize = 1 + 4 + 4 + pts.length * 24;
  const buf = Buffer.allocUnsafe(headerSize + wkbSize);

  buf.write('GP', 0, 'ascii');
  buf.writeUInt8(0, 2); // version
  buf.writeUInt8(0x01, 3); // little endian, no envelope
  buf.writeInt32LE(srsId, 4);

  let off = headerSize;
  buf.writeUInt8(1, off); // WKB little-endian
  off += 1;
  buf.writeUInt32LE(1002, off); // wkbLineStringZ (ISO 1002)
  off += 4;
  buf.writeUInt32LE(pts.length, off);
  off += 4;

  for (const [x, y] of pts) {
    buf.writeDoubleLE(x, off);
    buf.writeDoubleLE(y, off + 8);
    buf.writeDoubleLE(elevation, off + 16);
    off += 24;
  }

  return buf;
}

export function buildContoursGeoPackageBuffer(
  contours: ContourLineFeature[],
  epsgCode: number,
  tableName = 'contours'
): Buffer {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urbanplan-gpkg-'));
  const gpkgPath = path.join(tmpDir, `${tableName}.gpkg`);
  const safeEpsg = Number.isFinite(epsgCode) && epsgCode > 0 ? Math.round(epsgCode) : 32631;

  try {
    const db = new DatabaseSync(gpkgPath);

    db.exec(`
      PRAGMA application_id = 0x47504B47;
      PRAGMA user_version = 10300;

      CREATE TABLE gpkg_spatial_ref_sys (
        srs_name TEXT NOT NULL,
        srs_id INTEGER NOT NULL PRIMARY KEY,
        organization TEXT NOT NULL,
        organization_coordsys_id INTEGER NOT NULL,
        definition TEXT NOT NULL,
        description TEXT
      );

      CREATE TABLE gpkg_contents (
        table_name TEXT NOT NULL PRIMARY KEY,
        data_type TEXT NOT NULL,
        identifier TEXT UNIQUE,
        description TEXT DEFAULT '',
        last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        min_x DOUBLE,
        min_y DOUBLE,
        max_x DOUBLE,
        max_y DOUBLE,
        srs_id INTEGER
      );

      CREATE TABLE gpkg_geometry_columns (
        table_name TEXT NOT NULL,
        column_name TEXT NOT NULL,
        geometry_type_name TEXT NOT NULL,
        srs_id INTEGER NOT NULL,
        z TINYINT NOT NULL,
        m TINYINT NOT NULL,
        CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name)
      );

      CREATE TABLE "${tableName}" (
        fid INTEGER PRIMARY KEY AUTOINCREMENT,
        geom BLOB,
        contour_id TEXT,
        elevation DOUBLE,
        contour_type TEXT,
        length_m DOUBLE,
        source_dem_id TEXT
      );
    `);

    const insertSrs = db.prepare(`
      INSERT INTO gpkg_spatial_ref_sys (srs_name, srs_id, organization, organization_coordsys_id, definition, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertSrs.run('Undefined Cartesian SRS', -1, 'NONE', -1, 'undefined', '');
    insertSrs.run('Undefined Geographic SRS', 0, 'NONE', 0, 'undefined', '');
    insertSrs.run(
      'WGS 84 geodetic',
      4326,
      'EPSG',
      4326,
      'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]',
      'WGS 84'
    );
    if (safeEpsg !== 4326) {
      insertSrs.run(
        `Projected EPSG:${safeEpsg}`,
        safeEpsg,
        'EPSG',
        safeEpsg,
        `PROJCS["EPSG_${safeEpsg}",UNIT["metre",1],AUTHORITY["EPSG","${safeEpsg}"]]`,
        `Projected CRS EPSG:${safeEpsg}`
      );
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const insertRow = db.prepare(`
      INSERT INTO "${tableName}" (geom, contour_id, elevation, contour_type, length_m, source_dem_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const c of contours) {
      if (!c.geometry || c.geometry.length < 2) continue;
      for (const [x, y] of c.geometry) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const wkb = encodeGpkgLineStringZ(c.geometry, c.elevation, safeEpsg);
      insertRow.run(wkb, c.id, c.elevation, c.contourType, c.lengthM, c.sourceDemId);
    }

    db.prepare(`
      INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id)
      VALUES (?, 'features', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tableName,
      tableName,
      'Topography contours generated from GNSS/RTKLIB DEM',
      Number.isFinite(minX) ? minX : 0,
      Number.isFinite(minY) ? minY : 0,
      Number.isFinite(maxX) ? maxX : 0,
      Number.isFinite(maxY) ? maxY : 0,
      safeEpsg
    );

    db.prepare(`
      INSERT INTO gpkg_geometry_columns (table_name, column_name, geometry_type_name, srs_id, z, m)
      VALUES (?, 'geom', 'LINESTRING', ?, 1, 0)
    `).run(tableName, safeEpsg);

    db.close();
    return fs.readFileSync(gpkgPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
