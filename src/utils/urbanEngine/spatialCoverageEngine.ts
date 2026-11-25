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

// Legacy importer removed: use parseMultiFormatGisFile (gisFileParser.ts), which never invents coordinates.
