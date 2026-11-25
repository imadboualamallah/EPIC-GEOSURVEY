/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  GisFeature,
  GisLayer,
  SpatialCoverageResult,
} from '../../types/index.ts';
import {
  calculatePlanarPolygonMetrics,
  isPointInPolygon,
  latLonToLocalMeters,
} from '../urbanMath.ts';

/**
 * Calcule la couverture spatiale réelle des équipements (Rayon d'influence),
 * l'accessibilité (< R vs > R) et le découpage :
 *   - Population bien desservie (<= 0.6 * R)
 *   - Population moyennement desservie (0.6 * R .. 1.0 * R)
 *   - Population sous-desservie (> R)
 * sur une grille régulière d'échantillonnage à l'intérieur du polygone d'étude.
 */
export function computeSpatialEquipmentCoverage(params: {
  studyPolygon: [number, number][] | null;
  facilityPoints: Array<{ name: string; coords: [number, number] }>;
  roadSegments?: [number, number][][];
  radiusM: number;
  totalPopulation: number;
}): SpatialCoverageResult {
  const poly = params.studyPolygon;
  const radiusM = Math.max(50, Number(params.radiusM) || 400);
  const popTotal = Math.max(0, Number(params.totalPopulation) || 0);
  const facilities = params.facilityPoints || [];

  if (!poly || poly.length < 3) {
    return {
      facilityCount: facilities.length,
      radiusM,
      studyAreaM2: 0,
      coveredAreaM2: 0,
      coveragePct: 0,
      populationTotal: popTotal,
      populationBienDesservie: 0,
      populationMoyennementDesservie: 0,
      populationSousDesservie: popTotal,
      roadNetworkLengthInZoneM: 0,
      usesRoadProximityBoost: false,
      zoneStatus: [],
    };
  }

  const metrics = calculatePlanarPolygonMetrics(poly);
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  // Measure roads inside polygon
  let roadLenM = 0;
  const roadMidpoints: [number, number][] = [];
  for (const line of params.roadSegments || []) {
    for (let i = 0; i < line.length - 1; i++) {
      const mid: [number, number] = [
        (line[i][0] + line[i + 1][0]) / 2,
        (line[i][1] + line[i + 1][1]) / 2,
      ];
      if (isPointInPolygon(mid, poly) || isPointInPolygon(line[i], poly)) {
        roadLenM += Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
        roadMidpoints.push(mid);
      }
    }
  }

  // Grid sampling (24 x 24) inside polygon for deterministic, exact geometric coverage
  const steps = 24;
  const dx = (maxX - minX) / steps;
  const dy = (maxY - minY) / steps;

  let insideCells = 0;
  let wellServedCells = 0;
  let mediumServedCells = 0;
  let underServedCells = 0;

  // Quadrant diagnostics (NW, NE, SW, SE)
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const quadrants: Record<string, { label: string; minDistSum: number; count: number }> = {
    NW: { label: 'القطاع الشمالي الغربي / Secteur Nord-Ouest', minDistSum: 0, count: 0 },
    NE: { label: 'القطاع الشمالي الشرقي / Secteur Nord-Est', minDistSum: 0, count: 0 },
    SW: { label: 'القطاع الجنوبي الغربي / Secteur Sud-Ouest', minDistSum: 0, count: 0 },
    SE: { label: 'القطاع الجنوبي الشرقي / Secteur Sud-Est', minDistSum: 0, count: 0 },
  };

  for (let ix = 0; ix < steps; ix++) {
    for (let iy = 0; iy < steps; iy++) {
      const px = minX + (ix + 0.5) * dx;
      const py = minY + (iy + 0.5) * dy;
      if (!isPointInPolygon([px, py], poly)) continue;

      insideCells++;
      let minDist = Infinity;
      for (const f of facilities) {
        const d = Math.hypot(px - f.coords[0], py - f.coords[1]);
        if (d < minDist) minDist = d;
      }

      // If roads exist nearby (< 80m), slight accessibility reduction reflects network connectivity (1.0x vs 1.15x detour off-road)
      let effectiveDist = minDist;
      if (roadMidpoints.length > 0 && Number.isFinite(minDist)) {
        let minRoadDist = Infinity;
        for (const rm of roadMidpoints) {
          const rd = Math.hypot(px - rm[0], py - rm[1]);
          if (rd < minRoadDist) minRoadDist = rd;
        }
        effectiveDist = minRoadDist <= 85 ? minDist : minDist * 1.15;
      }

      if (effectiveDist <= radiusM * 0.6) {
        wellServedCells++;
      } else if (effectiveDist <= radiusM) {
        mediumServedCells++;
      } else {
        underServedCells++;
      }

      const qKey = `${py >= midY ? 'N' : 'S'}${px < midX ? 'W' : 'E'}`;
      if (Number.isFinite(effectiveDist)) {
        quadrants[qKey].minDistSum += effectiveDist;
        quadrants[qKey].count++;
      }
    }
  }

  if (insideCells === 0) {
    return {
      facilityCount: facilities.length,
      radiusM,
      studyAreaM2: metrics.areaM2,
      coveredAreaM2: 0,
      coveragePct: 0,
      populationTotal: popTotal,
      populationBienDesservie: 0,
      populationMoyennementDesservie: 0,
      populationSousDesservie: popTotal,
      roadNetworkLengthInZoneM: Math.round(roadLenM),
      usesRoadProximityBoost: roadMidpoints.length > 0,
      zoneStatus: [],
    };
  }

  const coveredCells = wellServedCells + mediumServedCells;
  const coveragePct = Number(((coveredCells / insideCells) * 100).toFixed(1));
  const coveredAreaM2 = Math.round((metrics.areaM2 * coveredCells) / insideCells);

  const populationBienDesservie = Math.round((popTotal * wellServedCells) / insideCells);
  const populationMoyennementDesservie = Math.round((popTotal * mediumServedCells) / insideCells);
  const populationSousDesservie = Math.max(
    0,
    popTotal - populationBienDesservie - populationMoyennementDesservie
  );

  const zoneStatus = Object.values(quadrants)
    .filter((q) => q.count > 0)
    .map((q) => {
      const avgD = Math.round(q.minDistSum / q.count);
      const tier: 'bien_desservie' | 'moyennement_desservie' | 'sous_desservie' =
        avgD <= radiusM * 0.6
          ? 'bien_desservie'
          : avgD <= radiusM
          ? 'moyennement_desservie'
          : 'sous_desservie';
      return {
        zoneName: q.label,
        minDistanceToFacilityM: Number.isFinite(avgD) ? avgD : null,
        tier,
      };
    });

  return {
    facilityCount: facilities.length,
    radiusM,
    studyAreaM2: metrics.areaM2,
    coveredAreaM2,
    coveragePct,
    populationTotal: popTotal,
    populationBienDesservie,
    populationMoyennementDesservie,
    populationSousDesservie,
    roadNetworkLengthInZoneM: Math.round(roadLenM),
    usesRoadProximityBoost: roadMidpoints.length > 0,
    zoneStatus,
  };
}

/**
 * Importateur multi-formats GIS : GeoJSON, CSV (avec coordonnées X,Y ou Lat,Lon), KML
 */
export function parseImportedGisFile(
  fileName: string,
  content: string,
  studyId?: string
): GisLayer {
  const lower = fileName.toLowerCase();

  // 1. GeoJSON
  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    const parsed = JSON.parse(content);
    const rawFeatures = Array.isArray(parsed.features) ? parsed.features : [];
    const firstGeomType = rawFeatures[0]?.geometry?.type || 'Polygon';
    const layerType: GisLayer['type'] =
      firstGeomType === 'Point' || firstGeomType === 'MultiPoint'
        ? 'vector_point'
        : firstGeomType === 'LineString' || firstGeomType === 'MultiLineString'
        ? 'vector_line'
        : 'vector_polygon';

    const feats: GisFeature[] = rawFeatures.map((f: any, idx: number) => {
      let coords = f.geometry?.coordinates || [];
      if (f.geometry?.type === 'Polygon' && Array.isArray(coords[0])) {
        coords = coords[0];
      }
      // Convert WGS84 lon/lat to local study meters if coords look like geographic degrees (|x| <= 180, |y| <= 90)
      const convertIfLatLon = (pt: any): [number, number] => {
        if (Array.isArray(pt) && Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90) {
          const m = latLonToLocalMeters(pt[1], pt[0]);
          return [m.x, m.y];
        }
        return [Number(pt[0]) || 0, Number(pt[1]) || 0];
      };

      const normalizedCoords =
        layerType === 'vector_point'
          ? convertIfLatLon(coords)
          : Array.isArray(coords)
          ? coords.map(convertIfLatLon)
          : [];

      const areaM2 =
        layerType === 'vector_polygon'
          ? calculatePlanarPolygonMetrics(normalizedCoords as [number, number][]).areaM2
          : f.properties?.areaM2;

      return {
        id: `feat-${Date.now()}-${idx}`,
        name: f.properties?.name || f.properties?.nom || `Élément ${idx + 1}`,
        category: f.properties?.category || 'imported',
        areaM2,
        lengthM: f.properties?.lengthM,
        properties: f.properties || {},
        coordinates: normalizedCoords,
      };
    });

    return {
      id: `layer-${Date.now()}`,
      studyId,
      name: fileName.replace(/\.[^/.]+$/, ''),
      type: layerType,
      color: layerType === 'vector_point' ? '#7c3aed' : layerType === 'vector_line' ? '#dc2626' : '#2563eb',
      visible: true,
      opacity: 0.85,
      featuresCount: feats.length,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: feats,
    };
  }

  // 2. CSV with coordinates (supports headers: name/nom, x/easting/lon, y/northing/lat, category)
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new Error('Fichier CSV vide ou sans en-tête.');
    }
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase());
    const idxName = headers.findIndex((h) => ['name', 'nom', 'id', 'label', 'titre'].includes(h));
    const idxX = headers.findIndex((h) => ['x', 'easting', 'lon', 'lng', 'longitude'].includes(h));
    const idxY = headers.findIndex((h) => ['y', 'northing', 'lat', 'latitude'].includes(h));
    const idxCat = headers.findIndex((h) => ['category', 'categorie', 'type'].includes(h));

    if (idxX === -1 || idxY === -1) {
      throw new Error('Colonnes X/Y ou Lon/Lat introuvables dans le CSV.');
    }

    const feats: GisFeature[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim());
      const rawX = parseFloat(cols[idxX]);
      const rawY = parseFloat(cols[idxY]);
      if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;

      let mx = rawX;
      let my = rawY;
      if (Math.abs(rawX) <= 180 && Math.abs(rawY) <= 90) {
        const m = latLonToLocalMeters(rawY, rawX);
        mx = m.x;
        my = m.y;
      }

      feats.push({
        id: `csv-${Date.now()}-${i}`,
        name: idxName >= 0 && cols[idxName] ? cols[idxName] : `Point CSV ${i}`,
        category: idxCat >= 0 && cols[idxCat] ? cols[idxCat] : 'csv_point',
        properties: { sourceX: rawX, sourceY: rawY },
        coordinates: [mx, my],
      });
    }

    return {
      id: `layer-${Date.now()}`,
      studyId,
      name: fileName.replace(/\.[^/.]+$/, ''),
      type: 'vector_point',
      color: '#059669',
      visible: true,
      opacity: 0.9,
      featuresCount: feats.length,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: feats,
    };
  }

  // 3. KML
  if (lower.endsWith('.kml')) {
    const parser = new DOMParser();
    const xml = parser.parseFromString(content, 'application/xml');
    const placemarks = Array.from(xml.getElementsByTagName('Placemark'));
    if (placemarks.length === 0) {
      throw new Error('Aucun Placemark KML trouvé.');
    }

    const feats: GisFeature[] = [];
    let detectedType: GisLayer['type'] = 'vector_polygon';

    placemarks.forEach((pm, idx) => {
      const name = pm.getElementsByTagName('name')[0]?.textContent?.trim() || `KML ${idx + 1}`;
      const coordNode = pm.getElementsByTagName('coordinates')[0]?.textContent?.trim();
      if (!coordNode) return;

      const tuples = coordNode
        .split(/\s+/)
        .map((tuple) => {
          const [lonStr, latStr] = tuple.split(',');
          const lon = parseFloat(lonStr);
          const lat = parseFloat(latStr);
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
          const m = latLonToLocalMeters(lat, lon);
          return [m.x, m.y] as [number, number];
        })
        .filter((x): x is [number, number] => x !== null);

      if (pm.getElementsByTagName('Point').length > 0 && tuples.length > 0) {
        detectedType = 'vector_point';
        feats.push({
          id: `kml-${Date.now()}-${idx}`,
          name,
          category: 'kml_point',
          properties: {},
          coordinates: tuples[0],
        });
      } else if (pm.getElementsByTagName('LineString').length > 0 && tuples.length >= 2) {
        detectedType = 'vector_line';
        feats.push({
          id: `kml-${Date.now()}-${idx}`,
          name,
          category: 'kml_line',
          properties: {},
          coordinates: tuples,
        });
      } else if (tuples.length >= 3) {
        detectedType = 'vector_polygon';
        const metrics = calculatePlanarPolygonMetrics(tuples);
        feats.push({
          id: `kml-${Date.now()}-${idx}`,
          name,
          category: 'kml_polygon',
          areaM2: metrics.areaM2,
          lengthM: metrics.perimeterM,
          properties: {},
          coordinates: tuples,
        });
      }
    });

    return {
      id: `layer-${Date.now()}`,
      studyId,
      name: fileName.replace(/\.[^/.]+$/, ''),
      type: detectedType,
      color: '#d97706',
      visible: true,
      opacity: 0.85,
      featuresCount: feats.length,
      crs: 'Voirol 1875 / Nord Algérie (EPSG:3055)',
      features: feats,
    };
  }

  throw new Error('Format non supporté (utilisez GeoJSON, CSV avec X/Y ou KML).');
}
