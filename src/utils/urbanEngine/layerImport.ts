/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Converts an imported WGS84 FeatureCollection into study GisLayers (one layer per
 * source / CAD layer and geometry family), preserving attributes and provenance.
 */

import type { GisFeature, GisLayer } from '../../types/index.ts';
import { classifyLayerName } from './layerSemantics.ts';
import { geodesicPolygonAreaM2, hasSelfIntersection, localProjection } from './epicGeoUtils.ts';

const COLORS: Record<string, string> = {
  building: '#475569',
  road: '#dc2626',
  parcel: '#7c3aed',
  block: '#a855f7',
  facility: '#2563eb',
  green: '#16a34a',
  water: '#0284c7',
  aoi: '#f59e0b',
  text: '#64748b',
  other: '#0f766e',
};

function lineLengthM(coords: number[][]): number {
  if (coords.length < 2) return 0;
  const proj = localProjection(coords[0][0], coords[0][1]);
  let L = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = proj.fwd(coords[i - 1][0], coords[i - 1][1]);
    const b = proj.fwd(coords[i][0], coords[i][1]);
    L += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return L;
}

export interface LayerQuality {
  total: number;
  invalid: number;
  selfIntersecting: number;
  missingZ: number;
}

export function buildStudyLayersFromImport(params: {
  featureCollection: { features: any[] };
  studyId: string;
  fileName: string;
  sourceCrs: string;
  units?: string;
}): { layers: GisLayer[]; quality: Record<string, LayerQuality> } {
  const groups = new Map<string, { type: GisLayer['type']; layerName: string; features: GisFeature[]; q: LayerQuality }>();
  const ts = Date.now();
  let seq = 0;

  const push = (layerName: string, type: GisLayer['type'], f: GisFeature, invalid: boolean, selfX: boolean, missingZ: boolean) => {
    const key = `${layerName}::${type}`;
    const g = groups.get(key) || { type, layerName, features: [], q: { total: 0, invalid: 0, selfIntersecting: 0, missingZ: 0 } };
    g.q.total++;
    if (invalid) g.q.invalid++;
    if (selfX) g.q.selfIntersecting++;
    if (missingZ) g.q.missingZ++;
    if (!invalid) g.features.push(f);
    groups.set(key, g);
  };

  for (const feat of params.featureCollection.features) {
    const g = feat?.geometry;
    if (!g) continue;
    const props = { ...(feat.properties || {}) };
    const layerName = String(props.cad_layer || props.layer || params.fileName.replace(/\.[^.]+$/, ''));
    const name = String(props.name || props.text || props.block || props.point_id || `${layerName} ${seq + 1}`);
    const category = String(props.category || props.type || props.cad_layer || props.layer || '');
    const base = () => ({ id: `feat_${ts}_${seq++}`, name, category, properties: props });

    const handlePolygon = (rings: number[][][]) => {
      const outer = rings?.[0];
      const valid = Array.isArray(outer) && outer.length >= 4 && outer.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
      const ring2 = valid ? (outer.map((c) => [c[0], c[1]]) as [number, number][]) : [];
      const selfX = valid ? hasSelfIntersection(ring2) : false;
      push(layerName, 'vector_polygon', { ...base(), coordinates: outer, areaM2: valid ? geodesicPolygonAreaM2(ring2) : undefined }, !valid, selfX, false);
    };
    const handleLine = (coords: number[][]) => {
      const valid = Array.isArray(coords) && coords.length >= 2 && coords.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
      push(layerName, 'vector_line', { ...base(), coordinates: coords, lengthM: valid ? lineLengthM(coords) : undefined }, !valid, false, false);
    };
    const handlePoint = (c: number[]) => {
      const valid = Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]);
      push(layerName, 'vector_point', { ...base(), coordinates: c }, !valid, false, valid && c.length < 3 && props.z === undefined);
    };

    switch (g.type) {
      case 'Polygon':
        handlePolygon(g.coordinates);
        break;
      case 'MultiPolygon':
        (g.coordinates || []).forEach(handlePolygon);
        break;
      case 'LineString':
        handleLine(g.coordinates);
        break;
      case 'MultiLineString':
        (g.coordinates || []).forEach(handleLine);
        break;
      case 'Point':
        handlePoint(g.coordinates);
        break;
      case 'MultiPoint':
        (g.coordinates || []).forEach(handlePoint);
        break;
    }
  }

  const layers: GisLayer[] = [];
  const quality: Record<string, LayerQuality> = {};
  let li = 0;
  for (const g of groups.values()) {
    const semantic = classifyLayerName(g.layerName);
    const id = `layer_${ts}_${li++}`;
    const suffix = groups.size > 1 && [...groups.values()].filter((x) => x.layerName === g.layerName).length > 1 ? ` (${g.type.replace('vector_', '')})` : '';
    layers.push({
      id,
      studyId: params.studyId,
      name: `${g.layerName}${suffix}`,
      type: g.type,
      color: COLORS[semantic] || COLORS.other,
      visible: true,
      opacity: 0.85,
      featuresCount: g.features.length,
      crs: 'EPSG:4326',
      features: g.features,
      source: `${params.fileName} (source CRS ${params.sourceCrs})`,
      cadLayerName: g.layerName,
      units: params.units,
      description: semantic,
    });
    quality[id] = g.q;
  }
  return { layers, quality };
}
