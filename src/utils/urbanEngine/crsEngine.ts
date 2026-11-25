/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Real Coordinate Reference System (CRS) Detection, Validation & Reprojection Engine
 * powered by proj4 with full Algerian (Voirol 1875 / Nord & Sud, UTM 30/31/32N) support.
 */

import proj4 from 'proj4';

// Register official Algerian & standard global CRS definitions
proj4.defs('EPSG:4326', '+proj=longlat +datum=WGS84 +no_defs +type=crs');
proj4.defs('WGS84', '+proj=longlat +datum=WGS84 +no_defs +type=crs');
proj4.defs(
  'EPSG:3857',
  '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs +type=crs'
);
proj4.defs('EPSG:32629', '+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs +type=crs');
proj4.defs('EPSG:32630', '+proj=utm +zone=30 +datum=WGS84 +units=m +no_defs +type=crs');
proj4.defs('EPSG:32631', '+proj=utm +zone=31 +datum=WGS84 +units=m +no_defs +type=crs');
proj4.defs('EPSG:32632', '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs +type=crs');

// Algerian Voirol 1875 / Nord & Sud Algérie (Clarke 1880 IGN + EPSG:1195 Helmert shift)
proj4.defs(
  'EPSG:3055',
  '+proj=lcc +lat_1=36 +lat_0=36 +lon_0=2.7 +k_0=0.999625544 +x_0=500000 +y_0=300000 +a=6378249.2 +b=6356515 +towgs84=-73,-247,227,0,0,0,0 +units=m +no_defs +type=crs'
);
proj4.defs(
  'EPSG:3056',
  '+proj=lcc +lat_1=33.3 +lat_0=33.3 +lon_0=2.7 +k_0=0.999625769 +x_0=500000 +y_0=300000 +a=6378249.2 +b=6356515 +towgs84=-73,-247,227,0,0,0,0 +units=m +no_defs +type=crs'
);
// Nord Sahara 1959 / UTM Zone 31N & 32N
proj4.defs(
  'EPSG:30791',
  '+proj=utm +zone=31 +a=6378249.2 +b=6356515 +towgs84=-186,-93,310,0,0,0,0 +units=m +no_defs +type=crs'
);
proj4.defs(
  'EPSG:30792',
  '+proj=utm +zone=32 +a=6378249.2 +b=6356515 +towgs84=-186,-93,310,0,0,0,0 +units=m +no_defs +type=crs'
);

export interface CrsDetectionResult {
  crs: string;
  source: 'explicit_metadata' | 'wkt_prj' | 'srid' | 'heuristic_coords' | 'user';
  isProjected: boolean;
  isValid: boolean;
  warning?: string;
  /**
   * True when the CRS was only GUESSED from coordinate ranges for projected data.
   * Such a guess is never applied silently: the user must confirm / choose the CRS.
   */
  needsConfirmation?: boolean;
}

/** Thrown when projected coordinates have no CRS metadata and the user has not chosen one. */
export class CrsConfirmationRequiredError extends Error {
  candidate: string | null;
  constructor(candidate: string | null) {
    super(
      candidate && candidate !== 'UNKNOWN'
        ? `CRS_REQUIRED: projected coordinates without CRS metadata (coordinates look like ${candidate}). Select the source CRS to import.`
        : 'CRS_REQUIRED: projected coordinates without CRS metadata. Select the source CRS to import.'
    );
    this.candidate = candidate && candidate !== 'UNKNOWN' ? candidate : null;
  }
}

/**
 * Ensures any UTM EPSG:326xx / EPSG:327xx zone is registered in proj4 and returns the canonical EPSG code.
 */
export function ensureUtmCrsRegistered(zone: number, north = true): string {
  const safeZone = Math.max(1, Math.min(60, Math.round(zone)));
  const epsg = north ? `EPSG:${32600 + safeZone}` : `EPSG:${32700 + safeZone}`;
  try {
    proj4.defs(epsg);
  } catch {
    // ignore
  }
  if (!proj4.defs(epsg)) {
    proj4.defs(
      epsg,
      `+proj=utm +zone=${safeZone} ${north ? '' : '+south '}+datum=WGS84 +units=m +no_defs +type=crs`
    );
  }
  return epsg;
}

export function computeAnalysisUtmCrs(lon: number, lat: number): string {
  const zone = Math.floor((lon + 180) / 6) + 1;
  return ensureUtmCrsRegistered(zone, lat >= 0);
}

export function extractEpsgFromCrsName(raw?: string | number | null): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && isFinite(raw) && raw > 0) {
    if (raw >= 32601 && raw <= 32660) return ensureUtmCrsRegistered(raw - 32600, true);
    if (raw >= 32701 && raw <= 32760) return ensureUtmCrsRegistered(raw - 32700, false);
    return `EPSG:${raw}`;
  }
  const text = String(raw).trim();
  if (!text) return null;
  const upper = text.toUpperCase();
  if (upper.includes('CRS84') || upper === 'WGS84' || upper === '4326') {
    return 'EPSG:4326';
  }
  const match = upper.match(/(?:EPSG[:/]+|AUTHORITY\["EPSG","?)(\d{4,5})/);
  if (match) {
    const code = Number(match[1]);
    if (code >= 32601 && code <= 32660) return ensureUtmCrsRegistered(code - 32600, true);
    if (code >= 32701 && code <= 32760) return ensureUtmCrsRegistered(code - 32700, false);
    return `EPSG:${code}`;
  }
  if (upper.includes('VOIROL') && upper.includes('SUD')) return 'EPSG:3056';
  if (upper.includes('VOIROL') && (upper.includes('NORD') || upper.includes('NORTH'))) return 'EPSG:3055';
  if (upper.includes('UTM') && upper.includes('31N')) return 'EPSG:32631';
  if (upper.includes('UTM') && upper.includes('30N')) return 'EPSG:32630';
  if (upper.includes('UTM') && upper.includes('32N')) return 'EPSG:32632';
  if (upper.includes('WEB MERCATOR') || upper.includes('PSEUDO-MERCATOR')) return 'EPSG:3857';
  return null;
}

export function validateCrsCode(crsCode: string): boolean {
  if (!crsCode) return false;
  if (crsCode === 'LOCAL_STUDY_M' || crsCode === 'UNKNOWN') return false;
  if (proj4.defs(crsCode)) return true;
  // Attempt dynamic WKT parsing if WKT string passed
  if (crsCode.startsWith('GEOGCS[') || crsCode.startsWith('PROJCS[') || crsCode.startsWith('+proj=')) {
    try {
      proj4(crsCode, 'EPSG:4326', [0, 0]);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Inspects GeoJSON metadata / PRJ / SRID + coordinate magnitudes to detect and validate CRS.
 */
export function detectCrsFromGeoData(
  metadataHint: string | number | null | undefined,
  samplePoints: Array<[number, number]>
): CrsDetectionResult {
  const explicit = extractEpsgFromCrsName(metadataHint);
  if (explicit) {
    const isValid = validateCrsCode(explicit);
    return {
      crs: explicit,
      source: typeof metadataHint === 'number' ? 'srid' : 'explicit_metadata',
      isProjected: explicit !== 'EPSG:4326',
      isValid,
      warning: isValid ? undefined : `تعريف النظام المرجعي ${explicit} غير معروف؛ سيتم التحقق من الإحداثيات.`,
    };
  }

  // Raw WKT string check
  if (typeof metadataHint === 'string' && (metadataHint.includes('PROJCS[') || metadataHint.includes('GEOGCS['))) {
    const validWkt = validateCrsCode(metadataHint);
    if (validWkt) {
      return {
        crs: metadataHint,
        source: 'wkt_prj',
        isProjected: metadataHint.includes('PROJCS['),
        isValid: true,
      };
    }
  }

  // Inspect sample coordinate ranges
  const finitePts = samplePoints.filter(([x, y]) => isFinite(x) && isFinite(y));
  if (finitePts.length === 0) {
    return {
      crs: 'EPSG:4326',
      source: 'heuristic_coords',
      isProjected: false,
      isValid: true,
      warning: 'تعذر استخلاص عينة إحداثيات صالحة؛ افترض النظام EPSG:4326 مؤقتاً.',
    };
  }

  const allGeographic = finitePts.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90);
  if (allGeographic) {
    return {
      crs: 'EPSG:4326',
      source: 'heuristic_coords',
      isProjected: false,
      isValid: true,
    };
  }

  const avgX = finitePts.reduce((s, p) => s + p[0], 0) / finitePts.length;
  const avgY = finitePts.reduce((s, p) => s + p[1], 0) / finitePts.length;

  // UTM Northern Algeria range (E: 150,000 - 900,000, N: 3,000,000 - 4,400,000)
  if (avgX > 150_000 && avgX < 900_000 && avgY > 2_500_000 && avgY < 4_500_000) {
    return {
      crs: 'EPSG:32631',
      source: 'heuristic_coords',
      isProjected: true,
      isValid: true,
      warning: 'Coordinates are in the range of WGS84 / UTM 31N (EPSG:32631) – confirmation required.',
      needsConfirmation: true,
    };
  }

  // Algerian Voirol 1875 range (E: 100,000 - 1,100,000, N: 50,000 - 500,000)
  if (avgX > 100_000 && avgX < 1_100_000 && avgY > 50_000 && avgY < 600_000) {
    return {
      crs: 'EPSG:3055',
      source: 'heuristic_coords',
      isProjected: true,
      isValid: true,
      warning: 'Coordinates are in the range of Voirol 1875 Nord Algérie (EPSG:3055) – confirmation required.',
      needsConfirmation: true,
    };
  }

  // Web Mercator EPSG:3857 (large coordinates around 300k..20M)
  if (Math.abs(avgX) > 1000 && Math.abs(avgY) > 4_400_000) {
    return {
      crs: 'EPSG:3857',
      source: 'heuristic_coords',
      isProjected: true,
      isValid: true,
      warning: 'Coordinates are in the range of Web Mercator (EPSG:3857) – confirmation required.',
      needsConfirmation: true,
    };
  }

  return {
    crs: 'UNKNOWN',
    source: 'heuristic_coords',
    isProjected: true,
    isValid: false,
    warning: 'Unknown projected / local coordinate system.',
    needsConfirmation: true,
  };
}

/**
 * Reprojects a single coordinate tuple [x, y] from sourceCrs into WGS84 [lon, lat].
 */
export function reprojectPointToWgs84(
  pt: [number, number],
  sourceCrs: string
): [number, number] | null {
  const x = Number(pt[0]);
  const y = Number(pt[1]);
  if (!isFinite(x) || !isFinite(y)) return null;

  if (sourceCrs === 'EPSG:4326' || sourceCrs === 'WGS84') {
    // Metric values labelled 4326 are invalid – never "repaired" with an invented origin.
    return Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null;
  }

  if (sourceCrs === 'LOCAL_STUDY_M' || sourceCrs === 'UNKNOWN') return null;

  try {
    const res = proj4(sourceCrs, 'EPSG:4326', [x, y]);
    if (isFinite(res[0]) && isFinite(res[1]) && Math.abs(res[0]) <= 180 && Math.abs(res[1]) <= 90) {
      return [res[0], res[1]];
    }
  } catch {
    // Fallback if WKT failed
  }

  return null;
}

/**
 * Reprojects a WGS84 [lon, lat] point into a target projected Analysis CRS (e.g. EPSG:32631).
 */
export function reprojectWgs84ToProjected(
  lonLat: [number, number],
  targetCrs: string
): [number, number] {
  const [lon, lat] = lonLat;
  if (!isFinite(lon) || !isFinite(lat)) return [0, 0];
  if (!targetCrs || targetCrs === 'EPSG:4326' || targetCrs === 'WGS84') return [lon, lat];
  try {
    if (targetCrs.startsWith('EPSG:326')) {
      ensureUtmCrsRegistered(Number(targetCrs.slice(8)), true);
    } else if (targetCrs.startsWith('EPSG:327')) {
      ensureUtmCrsRegistered(Number(targetCrs.slice(8)), false);
    }
    const out = proj4('EPSG:4326', targetCrs, [lon, lat]);
    if (isFinite(out[0]) && isFinite(out[1])) return [out[0], out[1]];
  } catch {
    // ignore
  }
  return [lon, lat];
}

function collectSampleCoordsFromGeoJson(json: any, maxSamples = 25): Array<[number, number]> {
  const samples: Array<[number, number]> = [];
  const features =
    json?.type === 'FeatureCollection'
      ? json.features || []
      : json?.type === 'Feature'
      ? [json]
      : [];

  const scan = (coords: any) => {
    if (samples.length >= maxSamples || !Array.isArray(coords)) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      samples.push([coords[0], coords[1]]);
      return;
    }
    for (const item of coords) {
      scan(item);
      if (samples.length >= maxSamples) break;
    }
  };

  for (const f of features) {
    if (f?.geometry?.coordinates) scan(f.geometry.coordinates);
    if (samples.length >= maxSamples) break;
  }
  return samples;
}

/**
 * Detects CRS of any GeoJSON object, validates it, and normalizes all geometries into WGS84 (EPSG:4326).
 */
export function normalizeGeoJsonCrsToWgs84(
  json: any,
  explicitHint?: string | number | null,
  options?: { userCrs?: string | null }
): {
  featureCollection: any;
  detectedCrs: CrsDetectionResult;
  droppedFeatures: number;
} {
  const crsMeta = explicitHint ?? json?.crs?.properties?.name ?? json?.crs?.properties?.code ?? null;
  const samples = collectSampleCoordsFromGeoJson(json);
  let detectedCrs: CrsDetectionResult;
  const userCode = options?.userCrs ? extractEpsgFromCrsName(options.userCrs) || options.userCrs : null;
  if (userCode) {
    detectedCrs = { crs: userCode, source: 'user', isProjected: userCode !== 'EPSG:4326', isValid: validateCrsCode(userCode) };
    if (!detectedCrs.isValid) throw new Error(`Unsupported CRS: ${options?.userCrs}`);
  } else {
    detectedCrs = detectCrsFromGeoData(crsMeta, samples);
    if (detectedCrs.needsConfirmation) throw new CrsConfirmationRequiredError(detectedCrs.crs);
  }

  let failed = false;
  const transformCoords = (coords: any): any => {
    if (!Array.isArray(coords)) return coords;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      const p = reprojectPointToWgs84([coords[0], coords[1]], detectedCrs.crs);
      if (!p) {
        failed = true;
        return [NaN, NaN];
      }
      return coords.length > 2 && Number.isFinite(coords[2]) ? [p[0], p[1], coords[2]] : p;
    }
    return coords.map(transformCoords);
  };

  const features =
    json?.type === 'FeatureCollection'
      ? json.features || []
      : json?.type === 'Feature'
      ? [json]
      : [];

  let droppedFeatures = 0;
  const normalizedFeatures = features
    .filter((f: any) => f && f.geometry && f.geometry.coordinates)
    .map((f: any) => {
      failed = false;
      const coordinates = transformCoords(f.geometry.coordinates);
      if (failed) {
        droppedFeatures++;
        return null;
      }
      return { ...f, geometry: { ...f.geometry, coordinates } };
    })
    .filter(Boolean);

  if (droppedFeatures > 0) {
    detectedCrs = {
      ...detectedCrs,
      warning: [detectedCrs.warning, `${droppedFeatures} feature(s) could not be reprojected and were not imported.`].filter(Boolean).join(' '),
    };
  }

  return {
    featureCollection: {
      type: 'FeatureCollection',
      features: normalizedFeatures,
    },
    detectedCrs,
    droppedFeatures,
  };
}
