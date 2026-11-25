/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Real Geospatial Exporters for Topography Terrain Analysis:
 *  - DEM -> Binary IEEE Float32 GeoTIFF (.tif) with full GeoTIFF Projection & Tiepoint tags
 *  - Contours -> GeoJSON (.geojson, WGS84 RFC7946), DXF (.dxf, 3D metric polylines + labels)
 *  - Survey Points -> CSV (.csv) & GeoJSON (.geojson)
 */

import type {
  ContourGenerationResult,
  DemRaster,
  GnssCrsId,
  TerrainSurveyPoint,
} from '../../../types/index.ts';
import { reprojectPointToWgs84 } from '../../../utils/urbanEngine/crsEngine.ts';
import { gnssCrsToEpsgCode } from './surveyPoints.ts';

function gnssCrsToProj4Code(crs: GnssCrsId): string {
  const epsg = gnssCrsToEpsgCode(crs);
  return epsg ? `EPSG:${epsg}` : 'EPSG:4326';
}

/**
 * Generates a valid, uncompressed 32-bit IEEE Float GeoTIFF (.tif) buffer
 * readable by QGIS, GDAL, ArcGIS, and Global Mapper.
 */
export function exportDemToGeoTiff(dem: DemRaster): Uint8Array {
  return buildGeoTiffBuffer(dem);
}

function buildGeoTiffBuffer(dem: DemRaster): Uint8Array {
  const { cols, rows, cellSizeM, minX, maxY, values, noDataValue } = dem;
  const epsg = dem.epsgCode || gnssCrsToEpsgCode(dem.crs) || 32631;
  const pixelBytesLen = cols * rows * 4;

  const pixelScale = [cellSizeM, cellSizeM, 0];
  const tiepoint = [0, 0, 0, minX, maxY, 0];
  const geoKeys = [
    1, 1, 0, 3,
    1024, 0, 1, 1,
    1025, 0, 1, 1,
    3072, 0, 1, epsg,
  ];
  const noDataStr = `${noDataValue}\0`;
  const noDataPaddedLen = noDataStr.length + (noDataStr.length % 2);

  const numTags = 14;
  const ifdOffset = 8;
  const ifdSize = 2 + numTags * 12 + 4;
  const extraOffset = ifdOffset + ifdSize;

  const pixelScaleOffset = extraOffset; // 24 bytes
  const tiepointOffset = pixelScaleOffset + 24; // 48 bytes
  const geoKeysOffset = tiepointOffset + 48; // 32 bytes
  const noDataOffset = geoKeysOffset + 32;
  const pixelDataOffset = noDataOffset + noDataPaddedLen;
  const totalBytes = pixelDataOffset + pixelBytesLen;

  const buf = new ArrayBuffer(totalBytes);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);

  u8[0] = 0x49;
  u8[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  let cursor = ifdOffset;
  view.setUint16(cursor, numTags, true);
  cursor += 2;

  const writeTag = (tag: number, type: number, count: number, valueOrOffset: number) => {
    view.setUint16(cursor, tag, true);
    view.setUint16(cursor + 2, type, true);
    view.setUint32(cursor + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(cursor + 8, valueOrOffset, true);
      view.setUint16(cursor + 10, 0, true);
    } else {
      view.setUint32(cursor + 8, valueOrOffset, true);
    }
    cursor += 12;
  };

  writeTag(256, 4, 1, cols);
  writeTag(257, 4, 1, rows);
  writeTag(258, 3, 1, 32);
  writeTag(259, 3, 1, 1);
  writeTag(262, 3, 1, 1);
  writeTag(273, 4, 1, pixelDataOffset);
  writeTag(277, 3, 1, 1);
  writeTag(278, 4, 1, rows);
  writeTag(279, 4, 1, pixelBytesLen);
  writeTag(339, 3, 1, 3);
  writeTag(33550, 12, 3, pixelScaleOffset);
  writeTag(33922, 12, 6, tiepointOffset);
  writeTag(34735, 3, geoKeys.length, geoKeysOffset);
  writeTag(42113, 2, noDataStr.length, noDataOffset);

  // Next IFD = 0
  view.setUint32(cursor, 0, true);

  // Extra data sections
  for (let i = 0; i < pixelScale.length; i++) {
    view.setFloat64(pixelScaleOffset + i * 8, pixelScale[i], true);
  }
  for (let i = 0; i < tiepoint.length; i++) {
    view.setFloat64(tiepointOffset + i * 8, tiepoint[i], true);
  }
  for (let i = 0; i < geoKeys.length; i++) {
    view.setUint16(geoKeysOffset + i * 2, geoKeys[i], true);
  }
  for (let i = 0; i < noDataStr.length; i++) {
    u8[noDataOffset + i] = noDataStr.charCodeAt(i);
  }

  // Pixel values: North-up (row 0 = top / maxY, row rows-1 = bottom / minY)
  let pOffset = pixelDataOffset;
  for (let imgRow = 0; imgRow < rows; imgRow++) {
    const srcRow = rows - 1 - imgRow;
    for (let c = 0; c < cols; c++) {
      const z = values[srcRow * cols + c];
      view.setFloat32(pOffset, Number.isFinite(z) ? z : noDataValue, true);
      pOffset += 4;
    }
  }

  return u8;
}

export function exportContoursToGeoJson(
  result: ContourGenerationResult,
  crs: GnssCrsId,
  title = 'Topography Contours'
): string {
  const projCode = gnssCrsToProj4Code(crs);
  const features = result.contours.map((cnt) => {
    const coords = cnt.geometry.map(([x, y]) => {
      const ll = reprojectPointToWgs84([x, y], projCode);
      const lon = ll ? Number(ll[0].toFixed(8)) : x;
      const lat = ll ? Number(ll[1].toFixed(8)) : y;
      return [lon, lat, cnt.elevation];
    });
    return {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
      properties: {
        id: cnt.id,
        elevation: cnt.elevation,
        contour_type: cnt.contourType,
        length_m: cnt.lengthM,
        source_dem_id: cnt.sourceDemId,
        source_crs: projCode,
      },
    };
  });

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: title,
      features,
    },
    null,
    2
  );
}

export function exportContoursToDxf(result: ContourGenerationResult): string {
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  for (const cnt of result.contours) {
    if (cnt.geometry.length < 2) continue;
    const layer = cnt.contourType === 'major' ? 'CONTOURS_MAJOR' : 'CONTOURS_MINOR';
    lines.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '0');
    for (const [x, y] of cnt.geometry) {
      lines.push(
        '0',
        'VERTEX',
        '8',
        layer,
        '10',
        x.toFixed(4),
        '20',
        y.toFixed(4),
        '30',
        cnt.elevation.toFixed(3)
      );
    }
    lines.push('0', 'SEQEND');

    if (cnt.contourType === 'major' && cnt.lengthM >= 10) {
      const mid = cnt.geometry[Math.floor(cnt.geometry.length / 2)];
      lines.push(
        '0',
        'TEXT',
        '8',
        'CONTOURS_LABELS',
        '10',
        mid[0].toFixed(3),
        '20',
        mid[1].toFixed(3),
        '30',
        cnt.elevation.toFixed(3),
        '40',
        '1.2',
        '1',
        `${cnt.elevation} m`
      );
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

export function exportSurveyPointsToCsv(
  points: TerrainSurveyPoint[],
  crs: GnssCrsId
): string {
  const headers = [
    'POINT_ID',
    'EASTING_M',
    'NORTHING_M',
    'HEIGHT_RAW_M',
    'ELEVATION_Z_M',
    'HEIGHT_SOURCE',
    'LATITUDE',
    'LONGITUDE',
    'QUALITY_Q',
    'STATUS',
    'SD_HORIZ_M',
    'SD_VERT_M',
    'SATELLITES',
    'TIMESTAMP',
    'CRS',
  ];

  const rows = points.map((p) =>
    [
      p.pointId,
      Number.isFinite(p.easting) ? p.easting.toFixed(4) : '',
      Number.isFinite(p.northing) ? p.northing.toFixed(4) : '',
      Number.isFinite(p.height) ? p.height.toFixed(4) : '',
      Number.isFinite(p.elevation) ? p.elevation.toFixed(4) : '',
      p.heightSource,
      Number.isFinite(p.latitude) ? p.latitude.toFixed(8) : '',
      Number.isFinite(p.longitude) ? p.longitude.toFixed(8) : '',
      p.quality,
      p.status,
      p.sdHorizM.toFixed(4),
      p.sdVertM.toFixed(4),
      p.satellites,
      p.timestamp,
      crs,
    ].join(';')
  );

  return [headers.join(';'), ...rows].join('\n');
}

export function exportSurveyPointsToGeoJson(
  points: TerrainSurveyPoint[],
  crs: GnssCrsId,
  title = 'Terrain Survey Points'
): string {
  const features = points
    .filter((p) => p.isValid)
    .map((p) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [p.longitude, p.latitude, p.elevation],
      },
      properties: {
        pointId: p.pointId,
        easting: p.easting,
        northing: p.northing,
        height: p.height,
        elevation: p.elevation,
        heightSource: p.heightSource,
        latitude: p.latitude,
        longitude: p.longitude,
        quality: p.quality,
        status: p.status,
        sdHorizM: p.sdHorizM,
        sdVertM: p.sdVertM,
        satellites: p.satellites,
        timestamp: p.timestamp,
        crs,
      },
    }));

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: title,
      features,
    },
    null,
    2
  );
}
