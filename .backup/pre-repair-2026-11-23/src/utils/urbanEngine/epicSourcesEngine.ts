/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Port of EPIC Lab sources.js & sample.js + Study-GIS extraction bridge +
 * Regional Python Pipeline (geoai_pipeline.py) & Sentinel-2 STAC abstraction.
 */

import {
  EpicAmenityFeature,
  EpicBuildingFeature,
  EpicDataAcquisitionReport,
  EpicDataSourceMode,
  EpicDomainKey,
  EpicDomainSourceStatus,
  EpicGeoCollection,
  EpicLandCoverPolygon,
  EpicQualityRating,
  EpicRoadFeature,
  EpicSpectralStatus,
  GisLayer,
  UrbanStudy,
} from '../../types/index.ts';
import { localMetersToLatLon } from '../urbanMath.ts';
import { computeAnalysisUtmCrs } from './crsEngine.ts';
import {
  bboxOfPoints,
  cleanRingCoords,
  geodesicPolygonAreaM2,
  localProjection,
  mulberry32,
  ringCentroid,
} from './epicGeoUtils.ts';

export const EPIC_OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export const EPIC_STAC_URL = 'https://earth-search.aws.element84.com/v1/search';

const HIGHWAYS =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
export const MAJOR_HIGHWAYS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'motorway_link',
  'trunk_link',
  'primary_link',
  'secondary_link',
]);
const EDUCATION = new Set(['school', 'kindergarten', 'college', 'university', 'childcare']);
const HEALTH = new Set(['hospital', 'clinic', 'doctors', 'pharmacy', 'dentist', 'health_post']);

const closeRing = (r: [number, number][]): [number, number][] => {
  if (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) {
    return [...r, [r[0][0], r[0][1]]];
  }
  return r;
};

/**
 * Parse Overpass JSON into typed EPIC GeoCollection.
 */
export function parseOSMJson(json: any): EpicGeoCollection {
  const out: EpicGeoCollection = {
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    rawCount: Array.isArray(json?.elements) ? json.elements.length : 0,
  };

  for (const el of json?.elements || []) {
    const t = el.tags || {};
    const geomRing: [number, number][] | null = el.geometry
      ? el.geometry.map((g: any) => [Number(g.lon), Number(g.lat)] as [number, number])
      : null;

    let isBuilding = false;
    if (t.building && el.type === 'way' && geomRing) {
      out.buildings.push({
        type: 'Feature',
        properties: {
          source: 'OSM',
          osm_id: 'w' + el.id,
          levels: parseFloat(t['building:levels']) || null,
          kind: String(t.building),
        },
        geometry: {
          type: 'Polygon',
          coordinates: [closeRing(geomRing)],
        },
      });
      isBuilding = true;
    } else if (t.building && el.type === 'relation' && Array.isArray(el.members)) {
      for (const m of el.members) {
        if (m.role === 'outer' && Array.isArray(m.geometry) && m.geometry.length > 3) {
          out.buildings.push({
            type: 'Feature',
            properties: {
              source: 'OSM',
              osm_id: 'r' + el.id,
              levels: parseFloat(t['building:levels']) || null,
              kind: String(t.building),
            },
            geometry: {
              type: 'Polygon',
              coordinates: [
                closeRing(m.geometry.map((g: any) => [Number(g.lon), Number(g.lat)] as [number, number])),
              ],
            },
          });
        }
      }
      isBuilding = true;
    }

    if (isBuilding && !(t.amenity || t.healthcare || t.shop)) continue;

    if (t.highway && el.type === 'way' && geomRing) {
      out.roads.push({
        type: 'Feature',
        properties: {
          osm_id: el.id,
          highway: String(t.highway),
          major: MAJOR_HIGHWAYS.has(t.highway),
          name: t.name || null,
          nodes: el.nodes || [],
        },
        geometry: { type: 'LineString', coordinates: geomRing },
      });
      continue;
    }

    if (t.amenity || t.healthcare || t.shop) {
      let lon: number | undefined;
      let lat: number | undefined;
      if (el.type === 'node') {
        lon = Number(el.lon);
        lat = Number(el.lat);
      } else if (el.bounds) {
        lon = (Number(el.bounds.minlon) + Number(el.bounds.maxlon)) / 2;
        lat = (Number(el.bounds.minlat) + Number(el.bounds.maxlat)) / 2;
      }
      if (lon === undefined || lat === undefined || !isFinite(lon) || !isFinite(lat)) continue;
      const a = String(t.amenity || '');
      const cat = EDUCATION.has(a)
        ? 'education'
        : HEALTH.has(a) || t.healthcare
        ? 'health'
        : t.shop
        ? 'shop:' + t.shop
        : 'amenity:' + a;
      out.amenities.push({
        type: 'Feature',
        properties: {
          osm_id: String(el.type?.[0] || 'n') + el.id,
          category: cat,
          name: t.name || null,
          tag: String(a || t.healthcare || t.shop || ''),
        },
        geometry: { type: 'Point', coordinates: [lon, lat] },
      });
      continue;
    }

    if (geomRing && geomRing.length > 3 && el.type === 'way') {
      const isWater =
        t.natural === 'water' ||
        t.natural === 'wetland' ||
        t.landuse === 'reservoir' ||
        t.landuse === 'basin';
      const ring = closeRing(geomRing);
      if (ring.length < 4) continue;
      const feat: EpicLandCoverPolygon = {
        type: 'Feature',
        properties: { osm_id: el.id, kind: t.leisure || t.landuse || t.natural },
        geometry: { type: 'Polygon', coordinates: [ring] },
      };
      if (isWater) out.water.push(feat);
      else out.green.push(feat);
    }
  }
  return out;
}

/**
 * Parse GeoJSON or Overpass JSON uploaded by user (Overture, Microsoft, Google, QuickOSM, etc.).
 * Automatically converts local study metric coordinates (|x| > 180) to WGS84 lon/lat when needed.
 */
export function parseUserGeoData(json: any, sourceName = 'User GeoJSON'): EpicGeoCollection {
  if (json && Array.isArray(json.elements)) return parseOSMJson(json);

  const feats =
    json?.type === 'FeatureCollection'
      ? json.features
      : json?.type === 'Feature'
      ? [json]
      : [];

  const out: EpicGeoCollection = {
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    rawCount: feats.length,
  };

  const normalizePt = (c: any): [number, number] => {
    const x = Number(c[0]) || 0;
    const y = Number(c[1]) || 0;
    if (Math.abs(x) <= 180 && Math.abs(y) <= 90) return [x, y];
    const ll = localMetersToLatLon(x, y);
    return [ll.lon, ll.lat];
  };

  const key = (c: [number, number]) => c[0].toFixed(7) + ',' + c[1].toFixed(7);
  let rid = 0;

  for (const f of feats) {
    if (!f || !f.geometry) continue;
    const t = { ...(f.properties || {}), ...((f.properties && f.properties.tags) || {}) };
    const gt = f.geometry.type;
    const polys =
      gt === 'Polygon'
        ? [f.geometry.coordinates]
        : gt === 'MultiPolygon'
        ? f.geometry.coordinates
        : [];
    const lines =
      gt === 'LineString'
        ? [f.geometry.coordinates]
        : gt === 'MultiLineString'
        ? f.geometry.coordinates
        : [];

    const svc = t.amenity || t.healthcare || t.shop;
    const isWater =
      t.natural === 'water' ||
      t.natural === 'wetland' ||
      t.landuse === 'reservoir' ||
      t.landuse === 'basin' ||
      t.waterway === 'riverbank';
    const isGreen = Boolean(
      (t.leisure && /park|garden|nature_reserve|recreation_ground|golf_course/.test(t.leisure)) ||
        (t.landuse &&
          /grass|forest|meadow|recreation_ground|village_green|orchard|farmland|cemetery/.test(
            t.landuse
          )) ||
        (t.natural && /wood|scrub|grassland|heath|beach/.test(t.natural))
    );

    if (svc || gt === 'Point' || gt === 'MultiPoint') {
      const rawPt =
        gt === 'Point'
          ? f.geometry.coordinates
          : gt === 'MultiPoint'
          ? f.geometry.coordinates[0]
          : ringCentroid((polys[0]?.[0] || [[0, 0]]) as [number, number][]);
      const pt = normalizePt(rawPt);
      const a = String(t.amenity || '');
      const cat = EDUCATION.has(a)
        ? 'education'
        : HEALTH.has(a) || t.healthcare
        ? 'health'
        : t.shop
        ? 'shop:' + t.shop
        : 'amenity:' + (a || t.category || t.class || 'other');
      out.amenities.push({
        type: 'Feature',
        properties: {
          category: cat,
          name: t.name || null,
          tag: String(a || t.healthcare || t.shop || t.category || ''),
        },
        geometry: { type: 'Point', coordinates: pt },
      });
      if (!t.building || !polys.length) continue;
    }

    if (polys.length) {
      for (const pc of polys) {
        if (!pc[0] || pc[0].length < 4) continue;
        const ring = closeRing(pc[0].map((c: any) => normalizePt(c)));
        if (isWater) {
          out.water.push({
            type: 'Feature',
            properties: { kind: t.natural || t.landuse },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        } else if (isGreen && !t.building) {
          out.green.push({
            type: 'Feature',
            properties: { kind: t.leisure || t.landuse || t.natural },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        } else if (t.building || !(t.landuse || t.leisure || t.natural || t.highway)) {
          const lv =
            parseFloat(t['building:levels'] || t.num_floors || t.levels || (t.height ? t.height / 3.2 : '')) ||
            null;
          out.buildings.push({
            type: 'Feature',
            properties: {
              source: sourceName,
              ext_id: t.id || t['@id'] || null,
              levels: lv,
              kind: String(t.building || t.class || 'building'),
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        }
      }
      continue;
    }

    for (const ln of lines) {
      if (!Array.isArray(ln) || ln.length < 2) continue;
      const normLine = ln.map((c: any) => normalizePt(c));
      const hw = String(t.highway || t.class || t.fclass || 'road');
      out.roads.push({
        type: 'Feature',
        properties: {
          osm_id: 'u' + rid++,
          highway: hw,
          major: MAJOR_HIGHWAYS.has(hw) || /^(motorway|trunk|primary|secondary)/.test(hw),
          name: t.name || null,
          nodes: normLine.map(key),
        },
        geometry: { type: 'LineString', coordinates: normLine },
      });
    }
  }

  return out;
}

export function mergeGeoCollections(
  a: EpicGeoCollection | null,
  b: EpicGeoCollection
): EpicGeoCollection {
  if (!a) return b;
  return {
    buildings: a.buildings.concat(b.buildings),
    roads: a.roads.concat(b.roads),
    amenities: a.amenities.concat(b.amenities),
    green: a.green.concat(b.green),
    water: a.water.concat(b.water),
    rawCount: a.rawCount + b.rawCount,
  };
}

export interface OverpassRequestOptions {
  mirrors?: string[];
  timeoutMs?: number;
  maxRetriesPerMirror?: number;
  preferBackendProxy?: boolean;
  customFetch?: typeof fetch;
}

export interface LiveOverpassResilientResult {
  collection: EpicGeoCollection;
  domainSuccess: Record<EpicDomainKey, boolean>;
  domainErrors: Partial<Record<EpicDomainKey, string>>;
  mirrorUsed: string | null;
  logs: string[];
  failedCompletely: boolean;
  failureReason: string | null;
}

function normalizeAbortError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' && (!err.message || /aborted without reason/i.test(err.message))) {
      return 'Overpass request aborted (timeout exceeded)';
    }
    return err.message || err.name;
  }
  const s = String(err || '');
  if (!s || /aborted without reason/i.test(s)) {
    return 'Overpass request aborted (timeout exceeded)';
  }
  return s;
}

async function sleepBackoff(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeOverpassQuery(
  query: string,
  timeoutMs: number,
  options: OverpassRequestOptions
): Promise<{ json: any; mirrorUsed: string; attemptsLog: string[] }> {
  const fetcher = options.customFetch || fetch;
  const mirrors = options.mirrors?.length ? options.mirrors : EPIC_OVERPASS_MIRRORS;
  const attemptsLog: string[] = [];

  // Prefer server-side proxy in browser runtime to eliminate CORS issues & inject User-Agent
  const canUseBackendProxy =
    options.preferBackendProxy !== false &&
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    /^https?:/i.test(window.location.origin) &&
    !options.customFetch;

  if (canUseBackendProxy) {
    const proxyTimeoutMs = timeoutMs + 15_000;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort(new Error(`Overpass proxy timeout after ${proxyTimeoutMs}ms`));
    }, proxyTimeoutMs);

    try {
      const res = await fetcher('/api/urban/overpass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, timeoutMs, mirrors }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.ok && payload.data && Array.isArray(payload.data.elements)) {
        return {
          json: payload.data,
          mirrorUsed: String(payload.mirrorUsed || mirrors[0]),
          attemptsLog: [`Proxy OK via ${payload.mirrorUsed}`],
        };
      }
      const proxyErr = payload?.error || `HTTP ${res.status}`;
      attemptsLog.push(`Proxy failed: ${proxyErr}`);
      // Only fall through to direct mirror fetch if proxy route was missing (404)
      if (res.status !== 404) {
        throw new Error(proxyErr);
      }
    } catch (err) {
      clearTimeout(timer);
      const reason = normalizeAbortError(err);
      attemptsLog.push(`Proxy error: ${reason}`);
      if (!/404/.test(reason) && !/Failed to fetch/i.test(reason)) {
        throw new Error(reason);
      }
    }
  }

  // Direct Overpass mirrors with explicit timeout reason + retry & backoff
  const maxRetries = Math.max(1, options.maxRetriesPerMirror ?? 2);
  let lastError = 'All Overpass endpoints failed';

  for (let m = 0; m < mirrors.length; m++) {
    const url = mirrors[m];
    const mirrorRetries = m === 0 ? maxRetries : 1;
    for (let r = 0; r < mirrorRetries; r++) {
      if (r > 0 || m > 0) {
        await sleepBackoff(r > 0 ? 1200 * r : 600);
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => {
        ctrl.abort(new Error(`Overpass request timeout after ${timeoutMs}ms (${url})`));
      }, timeoutMs);

      try {
        const res = await fetcher(url, {
          method: 'POST',
          body: 'data=' + encodeURIComponent(query),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          lastError = `HTTP ${res.status} from ${url}`;
          attemptsLog.push(lastError);
          continue;
        }
        const json = await res.json();
        if (json?.remark && (!Array.isArray(json.elements) || json.elements.length === 0)) {
          if (/timed out|error|busy/i.test(String(json.remark))) {
            lastError = String(json.remark);
            attemptsLog.push(lastError);
            continue;
          }
        }
        if (!Array.isArray(json?.elements)) {
          lastError = `Invalid Overpass payload from ${url}`;
          attemptsLog.push(lastError);
          continue;
        }
        return { json, mirrorUsed: url, attemptsLog };
      } catch (err) {
        clearTimeout(timer);
        lastError = normalizeAbortError(err);
        attemptsLog.push(`${url} attempt ${r + 1}: ${lastError}`);
      }
    }
  }

  throw new Error(lastError);
}

/**
 * Resilient Live Overpass API fetcher:
 * - Adaptive 1.5–2.0 km tiling for large AOIs
 * - 60–120s timeout with explicit Error abort reasons (never "signal is aborted without reason")
 * - Server proxy + automatic fallback Overpass mirror failover + retry backoff
 * - Per-domain tracking so failure in one query group does not crash the entire pipeline.
 */
export async function fetchLiveOverpassResilient(
  aoiRing: [number, number][],
  date?: string | null,
  onStatus?: (msg: string) => void,
  options: OverpassRequestOptions = {}
): Promise<LiveOverpassResilientResult> {
  const bb = bboxOfPoints(aoiRing);
  const areaKm2 = geodesicPolygonAreaM2(aoiRing) / 1e6;
  const lat = (bb[1] + bb[3]) / 2;
  const wKm = (bb[2] - bb[0]) * 111.32 * Math.cos((lat * Math.PI) / 180);
  const hKm = (bb[3] - bb[1]) * 110.57;

  // Tile large AOIs cleanly (1.5km for >6 km², else 2.0km)
  const tileStepKm = areaKm2 > 6 ? 1.5 : 2.0;
  const nx = Math.max(1, Math.ceil(wKm / tileStepKm));
  const ny = Math.max(1, Math.ceil(hKm / tileStepKm));
  const timeoutMs =
    options.timeoutMs ??
    Math.min(120_000, Math.max(60_000, Math.round(60_000 + areaKm2 * 4000)));
  const qlTimeoutSec = Math.max(55, Math.floor(timeoutMs / 1000) - 5);

  const tileBboxes: [number, number, number, number][] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      tileBboxes.push([
        bb[0] + ((bb[2] - bb[0]) * i) / nx,
        bb[1] + ((bb[3] - bb[1]) * j) / ny,
        bb[0] + ((bb[2] - bb[0]) * (i + 1)) / nx,
        bb[1] + ((bb[3] - bb[1]) * (j + 1)) / ny,
      ]);
    }
  }

  const groups: Array<{
    name: string;
    domains: EpicDomainKey[];
    body: (b: string) => string;
  }> = [
    {
      name: 'buildings',
      domains: ['buildings'],
      body: (b: string) => `way["building"](${b});relation["building"]["type"="multipolygon"](${b});`,
    },
    {
      name: 'roads',
      domains: ['roads'],
      body: (b: string) => `way["highway"~"^(${HIGHWAYS})$"](${b});`,
    },
    {
      name: 'services and land cover',
      domains: ['services', 'green'],
      body: (b: string) =>
        `nwr["amenity"](${b});nwr["healthcare"](${b});node["shop"](${b});way["leisure"~"^(park|garden|nature_reserve|recreation_ground|golf_course)$"](${b});way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|orchard|farmland|cemetery|reservoir|basin)$"](${b});way["natural"~"^(wood|scrub|grassland|heath|water|wetland|beach)$"](${b});`,
    },
  ];

  const seen = new Set<string>();
  const elements: any[] = [];
  const logs: string[] = [
    `Overpass tiling: ${nx}×${ny} tiles (${tileBboxes.length} total), timeout=${Math.round(timeoutMs / 1000)}s`,
  ];

  const domainSuccess: Record<EpicDomainKey, boolean> = {
    buildings: false,
    roads: false,
    services: false,
    green: false,
  };
  const domainErrors: Partial<Record<EpicDomainKey, string>> = {};
  let mirrorUsed: string | null = null;
  let anySuccess = false;

  for (let ti = 0; ti < tileBboxes.length; ti++) {
    const t = tileBboxes[ti];
    const bStr = `${t[1].toFixed(6)},${t[0].toFixed(6)},${t[3].toFixed(6)},${t[2].toFixed(6)}`;
    for (const g of groups) {
      const settings =
        `[out:json][timeout:${qlTimeoutSec}][maxsize:134217728]` +
        (date ? `[date:"${date}T00:00:00Z"]` : '');
      const query = `${settings};(${g.body(bStr)});out geom qt;`;
      onStatus?.(`Overpass ${g.name} (tile ${ti + 1}/${tileBboxes.length})...`);

      try {
        const res = await executeOverpassQuery(query, timeoutMs, options);
        anySuccess = true;
        mirrorUsed = res.mirrorUsed;
        for (const d of g.domains) domainSuccess[d] = true;
        for (const el of res.json.elements || []) {
          const k = String(el.type || 'x') + String(el.id);
          if (!seen.has(k)) {
            seen.add(k);
            elements.push(el);
          }
        }
      } catch (err) {
        const errMsg = normalizeAbortError(err);
        logs.push(`Overpass group "${g.name}" tile ${ti + 1} failed: ${errMsg}`);
        for (const d of g.domains) {
          if (!domainSuccess[d] && !domainErrors[d]) {
            domainErrors[d] = errMsg;
          }
        }
      }
    }
  }

  const collection = parseOSMJson({ elements });
  const failedCompletely = !anySuccess;
  const failureReason = failedCompletely
    ? domainErrors.buildings || domainErrors.roads || 'OSM request failed'
    : null;

  return {
    collection,
    domainSuccess,
    domainErrors,
    mirrorUsed,
    logs,
    failedCompletely,
    failureReason,
  };
}

/**
 * Backward-compatible Overpass fetcher (fixed abort reason + mirror failover).
 */
export async function fetchLiveOverpass(
  aoiRing: [number, number][],
  date?: string | null,
  onStatus?: (msg: string) => void
): Promise<EpicGeoCollection> {
  const res = await fetchLiveOverpassResilient(aoiRing, date, onStatus);
  if (res.failedCompletely) {
    throw new Error(`OSM request failed (${res.failureReason || 'Overpass endpoints unreachable'})`);
  }
  return res.collection;
}

/**
 * Sentinel-2 STAC Scene Discovery + Spectral Abstraction.
 * Never fabricates NDVI/NDBI values: returns STAC scene metadata when reachable or skipped status.
 */
export async function querySentinel2Stac(
  aoiRing: [number, number][],
  startDate: string,
  endDate: string
): Promise<EpicSpectralStatus> {
  try {
    const bb = bboxOfPoints(aoiRing);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort(new Error('Sentinel-2 STAC request timeout after 12000ms'));
    }, 12000);
    const res = await fetch(EPIC_STAC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        collections: ['sentinel-2-l2a'],
        bbox: bb,
        datetime: `${startDate}T00:00:00Z/${endDate}T23:59:59Z`,
        query: { 'eo:cloud_cover': { lt: 30 } },
        sortby: [{ field: 'properties.eo:cloud_cover', direction: 'asc' }],
        limit: 6,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`STAC HTTP ${res.status}`);
    const data = await res.json();
    const scenes = (data.features || []).slice(0, 4).map((f: any) => ({
      id: f.id,
      date: String(f.properties?.datetime || '').slice(0, 10),
      cloud: Math.round(Number(f.properties?.['eo:cloud_cover'] ?? 0)),
      bbox: f.bbox,
    }));
    if (scenes.length === 0) {
      return {
        mode: 'skipped',
        scenes: [],
        noteAr: 'لم يتم العثور على مشاهد Sentinel-2 L2A بسحب أقل من 30% في هذه الفترة.',
        noteFr: 'Aucune scène Sentinel-2 L2A (<30% nuages) trouvée sur la période.',
      };
    }
    return {
      mode: 'stac_metadata_only',
      scenes,
      noteAr: `تم رصد ${scenes.length} مشاهد Sentinel-2 L2A في STAC (قراءة بكسلات COG الثنائية تتطلب خدمة Python geoai_pipeline.py أو طبقة طيفية محلية). المؤشرات الـ28 غير الطيفية محسوبة بالكامل.`,
      noteFr: `${scenes.length} scènes Sentinel-2 L2A découvertes via STAC (l'extraction pixel COG binaire s'exécute via Python odc-stac; les 28 indicateurs vectoriels restent complets).`,
    };
  } catch {
    return {
      mode: 'skipped',
      scenes: [],
      noteAr: 'تعذر الوصول إلى كتالوج Sentinel-2 STAC أو تم التشغيل دون اتصال؛ لا يتم اختراع قيم NDVI/NDBI.',
      noteFr: 'Catalogue STAC Sentinel-2 inaccessible hors-ligne ; aucune valeur NDVI/NDBI n’est inventée.',
    };
  }
}

/**
 * Exact port of sample.js synthetic multi-epoch city generator (2026 & 2018 snapshots),
 * allowing offline end-to-end verification of building fusion, deduplication, 30 indicators,
 * Random Forest classification, and multi-epoch Change Detection.
 */
export function generateSyntheticEpicCitySnapshot(
  year: number,
  lon0 = 3.012, // Chéraga / Alger sector default or custom
  lat0 = 36.768
): { aoiRing: [number, number][]; data: EpicGeoCollection } {
  const proj = localProjection(lon0, lat0);
  const rnd = mulberry32(year);
  const W = 2200;
  const H = 2000;
  const elements: any[] = [];
  let id = year * 1_000_000;

  const pt = (x: number, y: number) => {
    const [lon, lat] = proj.inv(x, y);
    return { lon, lat };
  };
  const rect = (x: number, y: number, w: number, h: number) => [
    pt(x, y),
    pt(x + w, y),
    pt(x + w, y + h),
    pt(x, y + h),
    pt(x, y),
  ];

  const centres: Array<[number, number, number]> = [
    [1100, 1000, 620],
    [1850, 420, 320],
    [350, 1550, 280],
  ];
  const dens = (x: number, y: number) =>
    Math.min(
      1,
      centres.reduce((s, [cx, cy, r]) => s + Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r)), 0)
    );

  // Buildings
  for (let x = 20; x < W - 20; x += 24) {
    for (let y = 20; y < H - 20; y += 24) {
      let p = 0.05 + dens(x, y) * 0.88;
      const ringDist = Math.hypot(x - 1100, y - 1000);
      if (year > 2020 && ringDist > 600 && ringDist < 900) p += 0.3;
      if (x > 1650 && x < 1950 && y > 1400 && y < 1700) p = 0.94;
      if (year < 2020 && x < 1000 && y > 1550) p = 0; // newly urbanized post-2018
      if (rnd() > p) continue;

      const informal = x > 1650 && x < 1950 && y > 1400 && y < 1700;
      const s = informal ? 4.5 + rnd() * 2.5 : 8 + rnd() * 9 + dens(x, y) * 4;
      const tags: Record<string, string> = { building: informal ? 'hut' : 'yes' };
      if (dens(x, y) > 0.72 && rnd() < 0.7) {
        tags['building:levels'] = String(3 + Math.floor(rnd() * 7));
      }
      elements.push({
        type: 'way',
        id: id++,
        tags,
        geometry: rect(x, y, s, s * (0.8 + rnd() * 0.35)),
      });
      // Inject ~1.5% deliberate spatial duplicates to exercise EPIC deduplication
      if (rnd() < 0.018) {
        elements.push({
          type: 'way',
          id: id++,
          tags: { building: 'yes' },
          geometry: rect(x + 0.4, y + 0.3, s, s),
        });
      }
    }
  }

  // Road grid with shared node IDs (junctions)
  const nid = (i: number, j: number) => year * 10_000_000 + i * 1000 + j;
  const step = 200;
  const nx = Math.floor(W / step);
  const ny = Math.floor(H / step);
  for (let j = 0; j <= ny; j++) {
    if (year < 2020 && j * step > 1750) continue;
    const nodes: number[] = [];
    const geom: any[] = [];
    for (let i = 0; i <= nx; i++) {
      nodes.push(nid(i, j));
      geom.push(pt(i * step, j * step));
    }
    elements.push({
      type: 'way',
      id: id++,
      nodes,
      tags: { highway: j === 5 ? 'primary' : 'residential', name: `Rue ${j}` },
      geometry: geom,
    });
  }
  for (let i = 0; i <= nx; i++) {
    const nodes: number[] = [];
    const geom: any[] = [];
    for (let j = 0; j <= ny; j++) {
      if (year < 2020 && j * step > 1750) continue;
      nodes.push(nid(i, j));
      geom.push(pt(i * step, j * step));
    }
    elements.push({
      type: 'way',
      id: id++,
      nodes,
      tags: { highway: i === 6 ? 'secondary' : 'residential' },
      geometry: geom,
    });
  }

  // Urban services
  const services: Array<[number, number, string]> = [
    [550, 500, 'school'],
    [1600, 750, 'school'],
    [1150, 1020, 'hospital'],
    [1080, 950, 'pharmacy'],
    [1180, 990, 'cafe'],
    [1050, 1100, 'bank'],
    [1820, 460, 'clinic'],
    [1300, 900, 'restaurant'],
  ];
  services.forEach(([x, y, a]) => {
    const p = pt(x, y);
    elements.push({
      type: 'node',
      id: id++,
      lon: p.lon,
      lat: p.lat,
      tags: { amenity: a, name: a[0].toUpperCase() + a.slice(1) },
    });
  });

  // Green & water polygons
  elements.push({ type: 'way', id: id++, tags: { leisure: 'park' }, geometry: rect(180, 180, 320, 280) });
  elements.push({ type: 'way', id: id++, tags: { landuse: 'grass' }, geometry: rect(950, 820, 140, 110) });
  elements.push({ type: 'way', id: id++, tags: { natural: 'water' }, geometry: rect(1900, 1650, 240, 300) });

  const sw = proj.inv(0, 0);
  const ne = proj.inv(W, H);
  const aoiRing: [number, number][] = [
    [sw[0], sw[1]],
    [ne[0], sw[1]],
    [ne[0], ne[1]],
    [sw[0], ne[1]],
    [sw[0], sw[1]],
  ];

  return {
    aoiRing,
    data: parseOSMJson({ elements }),
  };
}

/**
 * Extracts explicit GIS layers (buildings, roads, amenities, green, water) from study GisLayers
 * WITHOUT synthesizing POS zoning blocks — used as a pure Local GIS Layer source for fallback chains.
 */
export function extractExplicitLocalGisLayers(
  study: UrbanStudy,
  layers: GisLayer[]
): { aoiRing: [number, number][] | null; data: EpicGeoCollection; hasExplicitBuildings: boolean } {
  return buildEpicCollectionFromStudyGis(study, layers, { includeZoningDerivation: false });
}

/**
 * Extracts a spatial EpicGeoCollection + AOI polygon strictly from the active study's GIS layers
 * (turning local EPSG:3055 meter layers, roads, equipment points, and green/water zones into EPIC features).
 * Returns aoiRing = null when the study has no explicit boundaryGeoJson or AOI polygon layer.
 */
export function buildEpicCollectionFromStudyGis(
  study: UrbanStudy,
  layers: GisLayer[],
  options?: { includeZoningDerivation?: boolean }
): { aoiRing: [number, number][] | null; data: EpicGeoCollection; hasExplicitBuildings: boolean } {
  const includeZoningDerivation = options?.includeZoningDerivation === true;
  const studyLayers = layers.filter((l) => l.visible && l.studyId === study.id);
  const out: EpicGeoCollection = {
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    rawCount: 0,
  };

  const toLonLat = (pt: [number, number]): [number, number] => {
    if (Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90) return [pt[0], pt[1]];
    const ll = localMetersToLatLon(pt[0], pt[1]);
    return [ll.lon, ll.lat];
  };

  let aoiRing: [number, number][] | null = null;
  if (study.boundaryGeoJson) {
    try {
      const parsed = JSON.parse(study.boundaryGeoJson);
      const rawRing =
        parsed?.geometry?.coordinates?.[0] ||
        parsed?.coordinates?.[0] ||
        parsed?.features?.[0]?.geometry?.coordinates?.[0];
      if (Array.isArray(rawRing) && rawRing.length >= 3) {
        aoiRing = cleanRingCoords((rawRing as [number, number][]).map(toLonLat));
      }
    } catch {
      // Ignore malformed boundaryGeoJson
    }
  }

  const polyLayer = studyLayers.find((l) => l.type === 'vector_polygon' && l.features.length > 0);
  if (!aoiRing && polyLayer) {
    const rawCoords = polyLayer.features[0].coordinates;
    const ringRaw: [number, number][] = Array.isArray(rawCoords[0]?.[0])
      ? rawCoords[0]
      : rawCoords;
    if (Array.isArray(ringRaw) && ringRaw.length >= 3) {
      aoiRing = cleanRingCoords(ringRaw.map(toLonLat));
    }
  }

  // Extract GIS vector features
  const nodeKey = (c: [number, number]) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`;
  let hasExplicitBuildings = false;

  for (const l of studyLayers) {
    for (const f of l.features) {
      out.rawCount++;
      if (l.type === 'vector_line' && Array.isArray(f.coordinates) && f.coordinates.length >= 2) {
        const coords = (f.coordinates as [number, number][]).map(toLonLat);
        const cat = String(f.category || '').toLowerCase();
        const major = cat.includes('principal') || cat.includes('primary') || cat.includes('second');
        out.roads.push({
          type: 'Feature',
          properties: {
            osm_id: f.id,
            highway: major ? 'primary' : 'residential',
            major,
            name: f.name || null,
            nodes: coords.map(nodeKey),
          },
          geometry: { type: 'LineString', coordinates: coords },
        });
      } else if (l.type === 'vector_point' && Array.isArray(f.coordinates) && typeof f.coordinates[0] === 'number') {
        const pt = toLonLat([f.coordinates[0], f.coordinates[1]]);
        const catRaw = String(f.category || '').toLowerCase();
        const cat = catRaw.includes('educ')
          ? 'education'
          : catRaw.includes('sant') || catRaw.includes('health')
          ? 'health'
          : `amenity:${catRaw || 'public'}`;
        out.amenities.push({
          type: 'Feature',
          properties: { osm_id: f.id, category: cat, name: f.name || null, tag: catRaw },
          geometry: { type: 'Point', coordinates: pt },
        });
      } else if (l.type === 'vector_polygon' && f.category !== 'perimetre_etude') {
        const rawRing: [number, number][] = Array.isArray(f.coordinates[0]?.[0])
          ? f.coordinates[0]
          : f.coordinates;
        if (!Array.isArray(rawRing) || rawRing.length < 3) continue;
        const ring = closeRing(rawRing.map(toLonLat));
        const cat = String(f.category || '').toLowerCase();
        if (cat.includes('green') || cat.includes('vert') || cat.includes('park')) {
          out.green.push({
            type: 'Feature',
            properties: { osm_id: f.id, kind: 'park' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        } else if (cat.includes('water') || cat.includes('eau')) {
          out.water.push({
            type: 'Feature',
            properties: { osm_id: f.id, kind: 'water' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        } else {
          hasExplicitBuildings = true;
          out.buildings.push({
            type: 'Feature',
            properties: {
              source: 'GIS_Study_Layer',
              ext_id: f.id,
              levels: Number(f.properties?.levels || f.properties?.etages) || null,
              kind: cat || 'building',
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          });
        }
      }
    }
  }

  // If the study has zoning / built area but no explicit building polygons drawn yet,
  // generate deterministic urban block footprints inside the study AOI proportional to zoning & target dwellings
  // ONLY inside the active polygon and explicitly tagged as `source: 'POS_Zoning_Derivation'` for transparency.
  if (includeZoningDerivation && !hasExplicitBuildings && study.zoning && aoiRing) {
    const bb = bboxOfPoints(aoiRing);
    const cen = ringCentroid(aoiRing);
    const proj = localProjection(cen[0], cen[1]);
    const polyM = aoiRing.map((p) => proj.fwd(p[0], p[1]));
    const pBb = bboxOfPoints(polyM);
    const builtTargetM2 =
      study.dssState?.surfaceBatieM2 ||
      Math.round((study.zoning.residentialCollectiveM2 + study.zoning.residentialIndividualM2) * 0.42);
    const avgLevels = study.dssState?.nombreEtages || 4;
    const cols = 10;
    const rows = 8;
    const dx = (pBb[2] - pBb[0]) / cols;
    const dy = (pBb[3] - pBb[1]) / rows;
    const rnd = mulberry32(study.id.split('').reduce((s, c) => s + c.charCodeAt(0), 101));

    let accumulatedArea = 0;
    for (let ix = 0; ix < cols; ix++) {
      for (let iy = 0; iy < rows; iy++) {
        if (accumulatedArea >= builtTargetM2) break;
        const bx = pBb[0] + (ix + 0.2) * dx;
        const by = pBb[1] + (iy + 0.2) * dy;
        const distNorm = Math.hypot(ix - cols / 2, iy - rows / 2) / Math.hypot(cols / 2, rows / 2);
        const fillFactor = Math.max(0.28, 0.72 - distNorm * 0.35);
        const bw = dx * 0.58 * fillFactor;
        const bh = dy * 0.58 * fillFactor;
        const footprint = [
          proj.inv(bx, by),
          proj.inv(bx + bw, by),
          proj.inv(bx + bw, by + bh),
          proj.inv(bx, by + bh),
          proj.inv(bx, by),
        ];
        accumulatedArea += bw * bh;
        out.buildings.push({
          type: 'Feature',
          properties: {
            source: 'POS_Zoning_Derivation',
            ext_id: `zb_${ix}_${iy}`,
            levels: distNorm < 0.45 ? avgLevels + 1 : Math.max(1, Math.round(avgLevels * (0.6 + rnd() * 0.4))),
            kind: distNorm < 0.5 ? 'residential_collective' : 'residential_individual',
          },
          geometry: { type: 'Polygon', coordinates: [footprint] },
        });
      }
    }

    // Add green zone polygon representing zoning.greenSpacesParksM2 if none drawn
    if (out.green.length === 0 && study.zoning.greenSpacesParksM2 > 0) {
      const gw = Math.sqrt(study.zoning.greenSpacesParksM2);
      const gx0 = pBb[0] + (pBb[2] - pBb[0]) * 0.65;
      const gy0 = pBb[1] + (pBb[3] - pBb[1]) * 0.12;
      out.green.push({
        type: 'Feature',
        properties: { osm_id: 'pos_green_01', kind: 'park' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              proj.inv(gx0, gy0),
              proj.inv(gx0 + gw, gy0),
              proj.inv(gx0 + gw, gy0 + gw),
              proj.inv(gx0, gy0 + gw),
              proj.inv(gx0, gy0),
            ],
          ],
        },
      });
    }
    void bb;
  }

  return { aoiRing, data: out, hasExplicitBuildings };
}

export interface AcquireEpicDataParams {
  aoiRing: [number, number][];
  sourceMode: EpicDataSourceMode;
  study?: UrbanStudy | null;
  gisLayers: GisLayer[];
  uploadedCollection?: EpicGeoCollection | null;
  uploadedSourceName?: string | null;
  uploadedCrs?: string | null;
  overpassOptions?: OverpassRequestOptions;
  onStatus?: (msg: string) => void;
}

export interface AcquireEpicDataResult {
  collection: EpicGeoCollection;
  report: EpicDataAcquisitionReport;
}

function emptyEpicGeoCollection(): EpicGeoCollection {
  return {
    buildings: [],
    roads: [],
    amenities: [],
    green: [],
    water: [],
    rawCount: 0,
  };
}

/**
 * Multi-Source Priority Data Acquisition Pipeline:
 * Supports Local GIS Layers, Uploaded GIS Data (GeoJSON/GPKG/SHP/CSV), OSM Overpass, and OSM Fallback.
 * Never crashes or halts Urban Analysis when Overpass fails; logs exact error, triggers automatic
 * fallback per domain, and distinguishes `Unavailable` (`featureCount = null`) from `0 buildings`.
 */
export async function acquireEpicStudyData(
  params: AcquireEpicDataParams
): Promise<AcquireEpicDataResult> {
  const {
    aoiRing,
    sourceMode,
    study,
    gisLayers,
    uploadedCollection,
    uploadedSourceName,
    uploadedCrs,
    overpassOptions,
    onStatus,
  } = params;

  const cen = ringCentroid(aoiRing);
  const analysisCrs = computeAnalysisUtmCrs(cen[0], cen[1]);
  const storageCrs = 'EPSG:4326';
  const nowIso = new Date().toISOString();
  const attemptedSources: string[] = [];
  const log: string[] = [];
  const warnings: string[] = [];

  const explicitLocal = study
    ? extractExplicitLocalGisLayers(study, gisLayers)
    : { aoiRing, data: emptyEpicGeoCollection(), hasExplicitBuildings: false };

  const mkEmptyDomain = (domain: EpicDomainKey): EpicDomainSourceStatus => ({
    domain,
    sourceLabel: 'None',
    sourceType: 'none',
    status: 'missing',
    featureCount: 0,
    crs: storageCrs,
    lastUpdate: nowIso,
    quality: 'Poor',
  });

  const domains: Record<EpicDomainKey, EpicDomainSourceStatus> = {
    buildings: mkEmptyDomain('buildings'),
    roads: mkEmptyDomain('roads'),
    services: mkEmptyDomain('services'),
    green: mkEmptyDomain('green'),
  };

  let fallbackApplied = false;
  let fallbackReason: string | undefined;
  let effectiveSourceLabel = 'Local GIS Layers';
  let resultCollection = emptyEpicGeoCollection();

  if (sourceMode === 'uploaded_files') {
    const label = uploadedSourceName || 'Uploaded GIS File';
    const srcCrsLabel = uploadedCrs ? `${uploadedCrs} → ${storageCrs} / ${analysisCrs}` : `${storageCrs} / ${analysisCrs}`;
    attemptedSources.push(label);

    if (uploadedCollection) {
      resultCollection = { ...uploadedCollection };
      effectiveSourceLabel = label;

      const assignUploaded = (d: EpicDomainKey, cnt: number) => {
        if (cnt > 0) {
          domains[d] = {
            domain: d,
            sourceLabel: label,
            sourceType: 'uploaded',
            status: 'available',
            featureCount: cnt,
            crs: srcCrsLabel,
            lastUpdate: nowIso,
            quality: 'Good',
          };
        } else {
          // Per-domain supplement from Local GIS Layers if uploaded file omits roads/services/green
          const localCnt =
            d === 'buildings'
              ? explicitLocal.data.buildings.length
              : d === 'roads'
              ? explicitLocal.data.roads.length
              : d === 'services'
              ? explicitLocal.data.amenities.length
              : explicitLocal.data.green.length;

          if (localCnt > 0) {
            if (d === 'buildings') resultCollection.buildings = explicitLocal.data.buildings;
            if (d === 'roads') resultCollection.roads = explicitLocal.data.roads;
            if (d === 'services') resultCollection.amenities = explicitLocal.data.amenities;
            if (d === 'green') resultCollection.green = explicitLocal.data.green;
            fallbackApplied = true;
            domains[d] = {
              domain: d,
              sourceLabel: 'Local GIS Layers',
              sourceType: 'local',
              status: 'available',
              featureCount: localCnt,
              crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
              lastUpdate: nowIso,
              quality: 'Good',
              fallbackUsed: `Supplemented from Local GIS Layers (0 in ${label})`,
            };
          } else {
            domains[d] = {
              domain: d,
              sourceLabel: label,
              sourceType: 'uploaded',
              status: 'missing',
              featureCount: 0,
              crs: srcCrsLabel,
              lastUpdate: nowIso,
              quality: d === 'buildings' ? 'Poor' : 'Warning',
              reason: `0 ${d} features found in ${label}`,
            };
          }
        }
      };

      assignUploaded('buildings', uploadedCollection.buildings.length);
      assignUploaded('roads', uploadedCollection.roads.length);
      assignUploaded('services', uploadedCollection.amenities.length);
      assignUploaded('green', uploadedCollection.green.length);
      resultCollection.rawCount =
        resultCollection.buildings.length +
        resultCollection.roads.length +
        resultCollection.amenities.length +
        resultCollection.green.length +
        resultCollection.water.length;
      log.push(`Loaded Uploaded GIS (${label}): ${resultCollection.buildings.length} buildings, ${resultCollection.roads.length} roads.`);
    } else {
      // Auto-fallback to Local GIS Layers if no uploaded file was loaded yet
      fallbackApplied = true;
      fallbackReason = 'No uploaded file loaded; checked Local GIS Layers.';
      attemptedSources.push('Local GIS Layers');
      resultCollection = { ...explicitLocal.data };
      effectiveSourceLabel = 'Local GIS Layers (Fallback)';
      const domainCounts: Record<EpicDomainKey, number> = {
        buildings: explicitLocal.data.buildings.length,
        roads: explicitLocal.data.roads.length,
        services: explicitLocal.data.amenities.length,
        green: explicitLocal.data.green.length,
      };
      (['buildings', 'roads', 'services', 'green'] as EpicDomainKey[]).forEach((d) => {
        const cnt = domainCounts[d];
        domains[d] = {
          domain: d,
          sourceLabel: cnt > 0 ? 'Local GIS Layers' : 'None',
          sourceType: cnt > 0 ? 'local' : 'none',
          status: cnt > 0 ? 'available' : 'missing',
          featureCount: cnt > 0 ? cnt : d === 'buildings' ? null : 0,
          crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
          lastUpdate: nowIso,
          quality: cnt > 0 ? 'Good' : d === 'buildings' ? 'Unavailable' : 'Warning',
          reason: cnt > 0 ? undefined : 'No uploaded file selected and no explicit local GIS layer found',
          fallbackUsed: cnt > 0 ? 'Automatic fallback → Local GIS Layers' : undefined,
        };
      });
      warnings.push('لم يتم رفع ملف GIS بعد؛ تم التحقق تلقائياً من طبقات الدراسة المحلية.');
    }
  } else if (sourceMode === 'study_layers' || sourceMode === 'sample_city') {
    attemptedSources.push('Local GIS Layers');
    resultCollection = { ...explicitLocal.data };
    effectiveSourceLabel = 'Local GIS Layers';

    domains.buildings = {
      domain: 'buildings',
      sourceLabel: resultCollection.buildings.length > 0 ? 'Local GIS Layers' : 'None',
      sourceType: resultCollection.buildings.length > 0 ? 'local' : 'none',
      status: resultCollection.buildings.length > 0 ? 'available' : 'missing',
      featureCount: resultCollection.buildings.length,
      crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
      lastUpdate: nowIso,
      quality: resultCollection.buildings.length > 0 ? 'Good' : 'Poor',
      reason:
        resultCollection.buildings.length === 0
          ? 'Building layer not loaded.'
          : undefined,
    };

    domains.roads = {
      domain: 'roads',
      sourceLabel: resultCollection.roads.length > 0 ? 'Local GIS Layers' : 'None',
      sourceType: resultCollection.roads.length > 0 ? 'local' : 'none',
      status: resultCollection.roads.length > 0 ? 'available' : 'missing',
      featureCount: resultCollection.roads.length,
      crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
      lastUpdate: nowIso,
      quality: resultCollection.roads.length > 0 ? 'Good' : 'Warning',
      reason: resultCollection.roads.length === 0 ? '0 roads mapped in Local GIS Layers' : undefined,
    };

    domains.services = {
      domain: 'services',
      sourceLabel: resultCollection.amenities.length > 0 ? 'Local GIS Layers' : 'None',
      sourceType: resultCollection.amenities.length > 0 ? 'local' : 'none',
      status: resultCollection.amenities.length > 0 ? 'available' : 'missing',
      featureCount: resultCollection.amenities.length,
      crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
      lastUpdate: nowIso,
      quality: resultCollection.amenities.length > 0 ? 'Good' : 'Warning',
      reason: resultCollection.amenities.length === 0 ? '0 amenities mapped in Local GIS Layers' : undefined,
    };

    domains.green = {
      domain: 'green',
      sourceLabel: resultCollection.green.length > 0 ? 'Local GIS Layers' : 'None',
      sourceType: resultCollection.green.length > 0 ? 'local' : 'none',
      status: resultCollection.green.length > 0 ? 'available' : 'missing',
      featureCount: resultCollection.green.length,
      crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
      lastUpdate: nowIso,
      quality: resultCollection.green.length > 0 ? 'Good' : 'Warning',
      reason: resultCollection.green.length === 0 ? '0 green polygons mapped in Local GIS Layers' : undefined,
    };
    log.push(`Local GIS Layers loaded: ${resultCollection.buildings.length} buildings, ${resultCollection.roads.length} roads.`);
  } else {
    // ====================================================
    // LIVE OSM OVERPASS WITH PRIORITY AUTOMATIC FALLBACK
    // Priority for fallback on Overpass failure:
    // 1. Local GIS Layers (explicit features)
    // 2. Uploaded GIS Data (GeoJSON / GPKG / SHP / CSV)
    // 3. OpenStreetMap Overpass (+ fallback mirrors)
    // Never halt Urban Analysis or report "Buildings = 0" if OSM failed!
    // ====================================================
    attemptedSources.push('OpenStreetMap Overpass', 'OSM Fallback Mirrors');
    onStatus?.('جاري جلب البيانات الحية من OpenStreetMap Overpass (مع دعم التكرار والمرايا الاحتياطية)...');
    const osmRes = await fetchLiveOverpassResilient(aoiRing, null, onStatus, overpassOptions);
    log.push(...osmRes.logs);
    resultCollection = { ...osmRes.collection };
    effectiveSourceLabel = osmRes.mirrorUsed
      ? `OSM Overpass (${new URL(osmRes.mirrorUsed).hostname})`
      : 'OSM Overpass';

    const resolveDomainWithFallback = (
      domain: EpicDomainKey,
      osmFeatures: any[],
      localFeatures: any[],
      uploadedFeatures: any[],
      assignToResult: (feats: any[]) => void
    ) => {
      const osmSucceeded = osmRes.domainSuccess[domain];
      const osmError = osmRes.domainErrors[domain];

      if (osmSucceeded) {
        if (osmFeatures.length > 0) {
          domains[domain] = {
            domain,
            sourceLabel: 'OpenStreetMap Overpass',
            sourceType: 'osm',
            status: 'available',
            featureCount: osmFeatures.length,
            crs: `${storageCrs} → ${analysisCrs}`,
            lastUpdate: nowIso,
            quality: 'Good',
          };
          return;
        }
        // OSM succeeded cleanly, genuinely 0 features mapped in OSM -> check if Local/Uploaded enriches it
        if (localFeatures.length > 0) {
          assignToResult(localFeatures);
          fallbackApplied = true;
          domains[domain] = {
            domain,
            sourceLabel: 'Local GIS Layers',
            sourceType: 'local',
            status: 'available',
            featureCount: localFeatures.length,
            crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
            lastUpdate: nowIso,
            quality: 'Good',
            fallbackUsed: `Local GIS Layers (0 ${domain} mapped in OSM)`,
          };
          return;
        }
        if (uploadedFeatures.length > 0) {
          assignToResult(uploadedFeatures);
          fallbackApplied = true;
          domains[domain] = {
            domain,
            sourceLabel: uploadedSourceName || 'Uploaded GIS File',
            sourceType: 'uploaded',
            status: 'available',
            featureCount: uploadedFeatures.length,
            crs: `${uploadedCrs || storageCrs} → ${analysisCrs}`,
            lastUpdate: nowIso,
            quality: 'Good',
            fallbackUsed: `Uploaded Data (0 ${domain} mapped in OSM)`,
          };
          return;
        }
        // Genuinely empty area in OSM and no fallback
        domains[domain] = {
          domain,
          sourceLabel: 'OpenStreetMap Overpass',
          sourceType: 'osm',
          status: 'available',
          featureCount: 0,
          crs: `${storageCrs} → ${analysisCrs}`,
          lastUpdate: nowIso,
          quality: domain === 'buildings' ? 'Poor' : 'Warning',
          reason: `0 ${domain} mapped in OpenStreetMap for this AOI`,
        };
        return;
      }

      // Overpass request FAILED for this domain!
      const exactError = `OSM request failed${osmError ? `: ${osmError}` : ''}`;
      fallbackApplied = true;
      if (!fallbackReason) fallbackReason = exactError;

      // Priority 1: Local GIS Layers (explicit features)
      if (localFeatures.length > 0) {
        if (!attemptedSources.includes('Local GIS Layers')) attemptedSources.push('Local GIS Layers');
        assignToResult(localFeatures);
        domains[domain] = {
          domain,
          sourceLabel: 'Local GIS Layers',
          sourceType: 'local',
          status: 'available',
          featureCount: localFeatures.length,
          crs: `EPSG:3055 → ${storageCrs} / ${analysisCrs}`,
          lastUpdate: nowIso,
          quality: 'Warning',
          reason: exactError,
          fallbackUsed: 'Automatic fallback → Local GIS Layers',
        };
        return;
      }

      // Priority 2: Uploaded GIS Data
      if (uploadedFeatures.length > 0) {
        const upName = uploadedSourceName || 'Uploaded GIS File';
        if (!attemptedSources.includes(upName)) attemptedSources.push(upName);
        assignToResult(uploadedFeatures);
        domains[domain] = {
          domain,
          sourceLabel: upName,
          sourceType: 'uploaded',
          status: 'available',
          featureCount: uploadedFeatures.length,
          crs: `${uploadedCrs || storageCrs} → ${analysisCrs}`,
          lastUpdate: nowIso,
          quality: 'Warning',
          reason: exactError,
          fallbackUsed: `Automatic fallback → ${upName}`,
        };
        return;
      }

      // No fallback available: mark explicitly FAILED with featureCount = null (NEVER 0!)
      domains[domain] = {
        domain,
        sourceLabel: 'OpenStreetMap Overpass',
        sourceType: 'osm',
        status: 'failed',
        featureCount: null,
        crs: storageCrs,
        lastUpdate: nowIso,
        quality: 'Unavailable',
        reason: exactError,
      };
    };

    const up = uploadedCollection || emptyEpicGeoCollection();
    resolveDomainWithFallback(
      'buildings',
      osmRes.collection.buildings,
      explicitLocal.data.buildings,
      up.buildings,
      (f) => {
        resultCollection.buildings = f;
      }
    );
    resolveDomainWithFallback(
      'roads',
      osmRes.collection.roads,
      explicitLocal.data.roads,
      up.roads,
      (f) => {
        resultCollection.roads = f;
      }
    );
    resolveDomainWithFallback(
      'services',
      osmRes.collection.amenities,
      explicitLocal.data.amenities,
      up.amenities,
      (f) => {
        resultCollection.amenities = f;
      }
    );
    resolveDomainWithFallback(
      'green',
      osmRes.collection.green,
      explicitLocal.data.green,
      up.green,
      (f) => {
        resultCollection.green = f;
      }
    );

    // Water fallback if OSM failed completely and local/uploaded water exists
    if (resultCollection.water.length === 0) {
      if (explicitLocal.data.water.length > 0) resultCollection.water = explicitLocal.data.water;
      else if (up.water.length > 0) resultCollection.water = up.water;
    }

    resultCollection.rawCount =
      resultCollection.buildings.length +
      resultCollection.roads.length +
      resultCollection.amenities.length +
      resultCollection.green.length +
      resultCollection.water.length;

    if (domains.buildings.status === 'failed') {
      warnings.push(
        `بيانات المباني غير متوفرة: تعذر جلب المباني من OpenStreetMap (${domains.buildings.reason}) ولا توجد طبقات مباني محلية أو مرفوعة بديلة. يستمر التحليل بباقي المؤشرات المتوفرة دون افتراض خلو المنطقة.`
      );
    } else if (fallbackApplied) {
      effectiveSourceLabel = `${domains.buildings.sourceLabel} (Fallback)`;
      warnings.push(
        `فشل جلب بعض بيانات Overpass (${fallbackReason})؛ تم التبديل التلقائي إلى المصادر البديلة (${domains.buildings.sourceLabel}).`
      );
    }
  }

  // Compute overall acquisition quality rating
  const bStatus = domains.buildings;
  let overallQuality: EpicQualityRating = 'Good';
  if (bStatus.status === 'failed') {
    overallQuality =
      domains.roads.status === 'available' || domains.services.status === 'available'
        ? 'Poor'
        : 'Unavailable';
  } else if (bStatus.quality === 'Poor') {
    overallQuality = 'Poor';
  } else if (
    bStatus.quality === 'Warning' ||
    domains.roads.status !== 'available' ||
    domains.services.status !== 'available'
  ) {
    overallQuality = 'Warning';
  }

  return {
    collection: resultCollection,
    report: {
      requestedMode: sourceMode,
      effectiveSourceLabel,
      analysisCrs,
      storageCrs,
      attemptedSources,
      fallbackApplied,
      fallbackReason,
      overallQuality,
      domains,
      log,
      warnings,
    },
  };
}

/**
 * Abstraction for the companion regional Python pipeline (`geoai_pipeline.py`),
 * covering >60 km² AOIs, Overture Maps fusion, and `odc-stac` Sentinel-2 median composites.
 */
export function buildRegionalPythonPipelineSpec(params: {
  studyRef: string;
  cellSize: number;
  baselineDate?: string;
  useOverture?: boolean;
  useSentinel2?: boolean;
}) {
  const args = [
    `python python/geoai_pipeline.py`,
    `--aoi ${params.studyRef.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}_aoi.geojson`,
    `--out results/${params.studyRef}`,
    `--cell-size ${params.cellSize}`,
  ];
  if (params.useOverture) args.push('--overture');
  if (params.useSentinel2) args.push('--sentinel2');
  if (params.baselineDate) args.push(`--baseline ${params.baselineDate}`);

  return {
    cliCommand: args.join(' '),
    outputFiles: [
      'geoai_cells.geojson',
      'geoai_cells.csv',
      'geoai_buildings_clean.geojson',
      'geoai_metrics.json',
    ],
    schemaCompatible: true,
    noteAr:
      'ينتج خط معالجة Python الإقليمي نفس المخطط ذي 30 مؤشراً (EPSG:4326) ويمكن استيراد مخرجاته مباشرة في المنصة.',
    noteFr:
      'Le pipeline Python régional génère exactement le même schéma à 30 indicateurs (EPSG:4326), directement réimportable.',
  };
}
