/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  UrbanZoningAllocation,
  UrbanPlanningRatios,
  QuantityTakeoffItem,
  QuantityCategory,
} from '../types/index.ts';

export interface ZoningItemParam {
  areaM2?: number;
  ces?: number;
  cos?: number;
  [key: string]: any;
}

export interface LandBalanceResult {
  totalAreaM2: number;
  totalAreaHa: number;
  proportions: {
    residentialCollectivePercent: number;
    residentialIndividualPercent: number;
    publicFacilitiesPercent: number;
    roadsCirculationPercent: number;
    greenSpacesParksPercent: number;
    commercialActivitiesPercent: number;
    undevelopedReservePercent: number;
  };
}

/**
 * Calculates total land balance and percentage allocation for an urban study / POS (using UrbanZoningAllocation)
 */
export function calculateUrbanLandBalance(zoning: UrbanZoningAllocation): LandBalanceResult {
  const totalAreaM2 =
    (zoning.residentialCollectiveM2 || 0) +
    (zoning.residentialIndividualM2 || 0) +
    (zoning.publicFacilitiesM2 || 0) +
    (zoning.roadsCirculationM2 || 0) +
    (zoning.greenSpacesParksM2 || 0) +
    (zoning.commercialActivitiesM2 || 0) +
    (zoning.undevelopedReserveM2 || 0);

  const totalAreaHa = totalAreaM2 / 10000;

  const pct = (val: number) => (totalAreaM2 > 0 ? Number(((val / totalAreaM2) * 100).toFixed(2)) : 0);

  return {
    totalAreaM2,
    totalAreaHa: Number(totalAreaHa.toFixed(2)),
    proportions: {
      residentialCollectivePercent: pct(zoning.residentialCollectiveM2 || 0),
      residentialIndividualPercent: pct(zoning.residentialIndividualM2 || 0),
      publicFacilitiesPercent: pct(zoning.publicFacilitiesM2 || 0),
      roadsCirculationPercent: pct(zoning.roadsCirculationM2 || 0),
      greenSpacesParksPercent: pct(zoning.greenSpacesParksM2 || 0),
      commercialActivitiesPercent: pct(zoning.commercialActivitiesM2 || 0),
      undevelopedReservePercent: pct(zoning.undevelopedReserveM2 || 0),
    },
  };
}

/**
 * Calculates zoning balance from an array of ZoningCategoryItem[]
 */
export function calculateZoningBalance(
  zones: ZoningItemParam[] = [],
  totalStudyAreaM2 = 0
): {
  allocatedAreaM2: number;
  allocatedAreaHa: number;
  discrepancyM2: number;
  isValid: boolean;
} {
  const allocatedAreaM2 = zones.reduce((sum, z) => sum + (z.areaM2 || 0), 0);
  const allocatedAreaHa = Number((allocatedAreaM2 / 10000).toFixed(2));
  const discrepancyM2 = Math.abs(totalStudyAreaM2 - allocatedAreaM2);
  const isValid = discrepancyM2 <= 10; // within 10 m² tolerance

  return {
    allocatedAreaM2,
    allocatedAreaHa,
    discrepancyM2,
    isValid,
  };
}

/**
 * Calculates urban densities and urban planning indicators (COS, CES, hab/ha, m²/hab)
 * Supports both signatures:
 * 1) calculatePlanningIndicators(grossAreaHa, targetPopulation, totalDwellings, zoning: UrbanZoningAllocation)
 * 2) calculatePlanningIndicators(totalStudyAreaM2, zones: ZoningCategoryItem[], targetPopulation, totalDwellings)
 */
export function calculatePlanningIndicators(
  arg1: number,
  arg2: any,
  arg3?: number,
  arg4?: any
): any {
  // Check if second argument is an array of ZoningCategoryItem[]
  if (Array.isArray(arg2)) {
    const totalStudyAreaM2 = arg1;
    const zones: ZoningItemParam[] = arg2;
    const targetPopulation: number = arg3 || 0;
    const totalDwellings: number = arg4 || 0;

    const grossAreaHa = totalStudyAreaM2 / 10000;
    const grossPopDensityHabHa = grossAreaHa > 0 ? Math.round(targetPopulation / grossAreaHa) : 0;
    const grossHousingDensityLogHa = grossAreaHa > 0 ? Math.round(totalDwellings / grossAreaHa) : 0;

    // Residential zones area
    const residentialAreaM2 = zones
      .filter((z) => z.type === 'residential_collective' || z.type === 'residential_individual')
      .reduce((s, z) => s + (z.areaM2 || 0), 0);
    const residentialAreaHa = residentialAreaM2 / 10000;
    const netHousingDensityLogHa = residentialAreaHa > 0 ? Math.round(totalDwellings / residentialAreaHa) : 0;

    // Green spaces
    const greenM2 = zones
      .filter((z) => z.type === 'green_spaces')
      .reduce((s, z) => s + (z.areaM2 || 0), 0);
    const greenSpaceRatioPerHab = targetPopulation > 0 ? Number((greenM2 / targetPopulation).toFixed(1)) : 0;

    // Weighted CES and COS
    let weightedCesSum = 0;
    let weightedCosSum = 0;
    let totalZoningArea = 0;

    for (const z of zones) {
      weightedCesSum += (z.areaM2 || 0) * (z.ces ?? 0.3);
      weightedCosSum += (z.areaM2 || 0) * (z.cos ?? 1.0);
      totalZoningArea += z.areaM2 || 0;
    }

    const averageCes = totalZoningArea > 0 ? Number((weightedCesSum / totalZoningArea).toFixed(2)) : 0.35;
    const averageCos = totalZoningArea > 0 ? Number((weightedCosSum / totalZoningArea).toFixed(2)) : 1.15;

    return {
      grossPopDensityHabHa,
      grossHousingDensityLogHa,
      netHousingDensityLogHa,
      greenSpaceRatioPerHab,
      averageCes,
      averageCos,
    };
  }

  // Classic UrbanZoningAllocation signature
  const grossAreaHa: number = arg1;
  const targetPopulation: number = arg2;
  const totalDwellings: number = arg3 || 0;
  const zoning: UrbanZoningAllocation = arg4 || {};

  const grossAreaM2 = grossAreaHa * 10000;
  const grossDensity = grossAreaHa > 0 ? targetPopulation / grossAreaHa : 0;
  const dwellingsDensity = grossAreaHa > 0 ? totalDwellings / grossAreaHa : 0;

  // Net residential area in Ha
  const netResidentialM2 = (zoning.residentialCollectiveM2 || 0) + (zoning.residentialIndividualM2 || 0);
  const netResidentialHa = netResidentialM2 / 10000;
  const netDensity = netResidentialHa > 0 ? targetPopulation / netResidentialHa : 0;

  // Green space per capita
  const greenSpacePerCapita = targetPopulation > 0 ? (zoning.greenSpacesParksM2 || 0) / targetPopulation : 0;

  // Estimated CES
  const builtFootprintM2 =
    (zoning.residentialCollectiveM2 || 0) * 0.4 +
    (zoning.residentialIndividualM2 || 0) * 0.5 +
    (zoning.publicFacilitiesM2 || 0) * 0.45 +
    (zoning.commercialActivitiesM2 || 0) * 0.6;

  const ces = grossAreaM2 > 0 ? builtFootprintM2 / grossAreaM2 : 0;

  // Estimated COS
  const floorAreaM2 =
    (zoning.residentialCollectiveM2 || 0) * 0.4 * 5 +
    (zoning.residentialIndividualM2 || 0) * 0.5 * 2 +
    (zoning.publicFacilitiesM2 || 0) * 0.45 * 2 +
    (zoning.commercialActivitiesM2 || 0) * 0.6 * 2;

  const cos = grossAreaM2 > 0 ? floorAreaM2 / grossAreaM2 : 0;

  return {
    cos: Number(cos.toFixed(2)),
    ces: Number(ces.toFixed(2)),
    grossDensityHabHa: Number(grossDensity.toFixed(1)),
    netDensityHabHa: Number(netDensity.toFixed(1)),
    dwellingsPerHa: Number(dwellingsDensity.toFixed(1)),
    greenSpacePerCapitaM2: Number(greenSpacePerCapita.toFixed(1)),
  };
}

/**
 * Calculates Quantity Takeoff totals grouped by category
 */
export function calculateQuantityTakeoffTotals(
  items: QuantityTakeoffItem[],
  taxRatePercent = 19
): {
  subtotalByCategory: Record<QuantityCategory, number>;
  grandTotalHT: number;
  taxAmount: number;
  grandTotalTTC: number;
} {
  const subtotalByCategory: Record<QuantityCategory, number> = {
    terrassement: 0,
    voirie_chaussee: 0,
    assainissement_pluvial: 0,
    eau_potable_aep: 0,
    eclairage_public: 0,
    espaces_verts: 0,
    equipements_batiment: 0,
  };

  let grandTotalHT = 0;

  for (const item of items) {
    const total = (item as any).totalPriceDZD ?? item.totalDZD ?? ((item.quantity || 0) * (item.unitPriceDZD || 0));
    const cat = item.category as QuantityCategory;
    if (subtotalByCategory[cat] !== undefined) {
      subtotalByCategory[cat] += total;
    }
    grandTotalHT += total;
  }

  const taxAmount = (grandTotalHT * taxRatePercent) / 100;
  const grandTotalTTC = grandTotalHT + taxAmount;

  return {
    subtotalByCategory,
    grandTotalHT: Math.round(grandTotalHT),
    taxAmount: Math.round(taxAmount),
    grandTotalTTC: Math.round(grandTotalTTC),
  };
}

/**
 * Summary helper for Quantity Takeoff View
 */
export function calculateQuantityTakeoffSummary(
  items: QuantityTakeoffItem[],
  taxRateFraction = 0.19
): {
  subtotalHT: number;
  taxAmount: number;
  totalTTC: number;
} {
  let subtotalHT = 0;
  for (const item of items) {
    subtotalHT += (item as any).totalPriceDZD ?? item.totalDZD ?? ((item.quantity || 0) * (item.unitPriceDZD || 0));
  }
  const taxAmount = Math.round(subtotalHT * taxRateFraction);
  const totalTTC = subtotalHT + taxAmount;

  return {
    subtotalHT: Math.round(subtotalHT),
    taxAmount,
    totalTTC,
  };
}

/**
 * Calculates cut-and-fill balance from surface measurements
 */
export function calculateCutAndFillSummary(
  cutM3: number,
  fillM3: number
): {
  netM3: number;
  status: 'excedent_deblai' | 'deficit_remblai' | 'equilibre';
  recommendation: string;
} {
  const net = fillM3 - cutM3;
  if (Math.abs(net) < 10) {
    return {
      netM3: 0,
      status: 'equilibre',
      recommendation: 'Équilibre parfait entre déblais et remblais sur le site d’aménagement.',
    };
  }
  if (net > 0) {
    return {
      netM3: net,
      status: 'deficit_remblai',
      recommendation: `Déficit de remblai : Nécessité d’apport extérieur de ${Math.round(net).toLocaleString('fr-FR')} m³ d’emprunt.`,
    };
  }
  return {
    netM3: Math.abs(net),
    status: 'excedent_deblai',
    recommendation: `Excédent de déblai : Évacuation en décharge publique ou réutilisation de ${Math.round(Math.abs(net)).toLocaleString('fr-FR')} m³.`,
  };
}

/**
 * Calculates Cut and Fill volume from a 2D elevation grid and target datum Z
 */
export function calculateCutAndFillVolume(
  elevationGrid: number[][],
  cellSizeM = 5.0,
  targetDatumZ = 143.5
): {
  cutVolumeM3: number;
  fillVolumeM3: number;
  netVolumeM3: number;
} {
  const cellArea = cellSizeM * cellSizeM;
  let cutVolumeM3 = 0;
  let fillVolumeM3 = 0;

  for (const row of elevationGrid) {
    for (const z of row) {
      const delta = z - targetDatumZ;
      if (delta > 0) {
        cutVolumeM3 += delta * cellArea;
      } else if (delta < 0) {
        fillVolumeM3 += Math.abs(delta) * cellArea;
      }
    }
  }

  return {
    cutVolumeM3: Math.round(cutVolumeM3),
    fillVolumeM3: Math.round(fillVolumeM3),
    netVolumeM3: Math.round(cutVolumeM3 - fillVolumeM3),
  };
}

/**
 * Formats area in m² and hectares
 */
export function formatAreaWithUnit(areaM2: number): string {
  if (areaM2 >= 10000) {
    return `${(areaM2 / 10000).toFixed(2)} هكتار (${areaM2.toLocaleString()} م²)`;
  }
  return `${areaM2.toLocaleString()} م²`;
}

/**
 * Formats currency in Algerian Dinars (DZD / دج)
 */
export function formatCurrencyDZD(val: number): string {
  return `${Math.round(val).toLocaleString()} دج`;
}

// ==========================================
// GIS POLYGON & COMPREHENSIVE URBAN ANALYSIS
// ==========================================

export type UrbanTypologyProfile = 'collective' | 'semi_collective' | 'individual' | 'mixed_pos' | 'equipment_hub';

export interface UrbanZoneAnalysisResult {
  areaM2: number;
  areaHa: number;
  perimeterM: number;
  compactnessIndex: number; // Gravelius Kc = 0.28 * P / sqrt(A) (circle = 1.0)
  centroid: { x: number; y: number; lat: number; lon: number };
  ces: number;
  cos: number;
  builtFootprintM2: number;
  buildableFloorAreaM2: number;
  estimatedDwellings: number;
  estimatedPopulation: number;
  grossDensityHabHa: number;
  housingDensityLogHa: number;
  recommendedBreakdown: {
    housingAreaM2: number;
    facilitiesAreaM2: number;
    roadsAreaM2: number;
    greenSpacesAreaM2: number;
  };
  greenSpacePerCapitaM2: number;
  roadDensityKmKm2: number;
  facilityNeeds: {
    primarySchools: number;
    cemMiddleSchools: number;
    healthCenters: number;
    mosques: number;
    sportsGrounds: number;
  };
  intersectedFacilitiesCount: number;
  intersectedRoadsLengthM: number;
  complianceStatus: 'conforme' | 'a_optimiser' | 'sous_dote';
}

// Local Alger / Chéraga tangent plane reference (Voirol 1875 study origin)
export const STUDY_ORIGIN_METERS = { x: 504250, y: 364750 };
export const STUDY_ORIGIN_LATLON = { lat: 36.758, lon: 2.952 };
const METERS_PER_DEG_LAT = 110970;
const METERS_PER_DEG_LON = 111320 * Math.cos((STUDY_ORIGIN_LATLON.lat * Math.PI) / 180);

export function localMetersToLatLon(x: number, y: number): { lat: number; lon: number } {
  const dx = x - STUDY_ORIGIN_METERS.x;
  const dy = y - STUDY_ORIGIN_METERS.y;
  return {
    lat: Number((STUDY_ORIGIN_LATLON.lat + dy / METERS_PER_DEG_LAT).toFixed(6)),
    lon: Number((STUDY_ORIGIN_LATLON.lon + dx / METERS_PER_DEG_LON).toFixed(6)),
  };
}

export function latLonToLocalMeters(lat: number, lon: number): { x: number; y: number } {
  const dy = (lat - STUDY_ORIGIN_LATLON.lat) * METERS_PER_DEG_LAT;
  const dx = (lon - STUDY_ORIGIN_LATLON.lon) * METERS_PER_DEG_LON;
  return {
    x: Number((STUDY_ORIGIN_METERS.x + dx).toFixed(2)),
    y: Number((STUDY_ORIGIN_METERS.y + dy).toFixed(2)),
  };
}

export function calculatePlanarPolygonMetrics(coords: [number, number][]): {
  areaM2: number;
  perimeterM: number;
  centroid: { x: number; y: number };
  compactnessIndex: number;
} {
  if (!coords || coords.length < 3) {
    return { areaM2: 0, perimeterM: 0, centroid: { x: 0, y: 0 }, compactnessIndex: 0 };
  }

  // Remove duplicate closing point if present for clean iteration
  const pts =
    coords.length > 3 &&
    Math.hypot(coords[0][0] - coords[coords.length - 1][0], coords[0][1] - coords[coords.length - 1][1]) < 1e-6
      ? coords.slice(0, -1)
      : coords;

  let shoelace = 0;
  let perimeterM = 0;
  let cx = 0;
  let cy = 0;
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    shoelace += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
    perimeterM += Math.hypot(x2 - x1, y2 - y1);
  }

  const areaM2 = Math.abs(shoelace) / 2;
  const signedArea = shoelace / 2;

  let centroidX = pts.reduce((s, p) => s + p[0], 0) / n;
  let centroidY = pts.reduce((s, p) => s + p[1], 0) / n;
  if (Math.abs(signedArea) > 1e-6) {
    centroidX = cx / (6 * signedArea);
    centroidY = cy / (6 * signedArea);
  }

  const compactnessIndex = areaM2 > 0 ? Number(((0.28 * perimeterM) / Math.sqrt(areaM2)).toFixed(2)) : 0;

  return {
    areaM2: Math.round(areaM2 * 100) / 100,
    perimeterM: Math.round(perimeterM * 100) / 100,
    centroid: { x: Number(centroidX.toFixed(2)), y: Number(centroidY.toFixed(2)) },
    compactnessIndex,
  };
}

export function isPointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  if (!polygon || polygon.length < 3) return false;
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const TYPOLOGY_PRESETS: Record<
  UrbanTypologyProfile,
  {
    ces: number;
    cos: number;
    avgDwellingAreaM2: number;
    housingShare: number;
    facilitiesShare: number;
    roadsShare: number;
    greenShare: number;
  }
> = {
  collective: {
    ces: 0.35,
    cos: 1.65,
    avgDwellingAreaM2: 110,
    housingShare: 0.48,
    facilitiesShare: 0.16,
    roadsShare: 0.22,
    greenShare: 0.14,
  },
  semi_collective: {
    ces: 0.38,
    cos: 1.15,
    avgDwellingAreaM2: 125,
    housingShare: 0.50,
    facilitiesShare: 0.15,
    roadsShare: 0.21,
    greenShare: 0.14,
  },
  individual: {
    ces: 0.42,
    cos: 0.85,
    avgDwellingAreaM2: 180,
    housingShare: 0.55,
    facilitiesShare: 0.12,
    roadsShare: 0.21,
    greenShare: 0.12,
  },
  mixed_pos: {
    ces: 0.35,
    cos: 1.25,
    avgDwellingAreaM2: 120,
    housingShare: 0.46,
    facilitiesShare: 0.16,
    roadsShare: 0.23,
    greenShare: 0.15,
  },
  equipment_hub: {
    ces: 0.32,
    cos: 0.90,
    avgDwellingAreaM2: 140,
    housingShare: 0.15,
    facilitiesShare: 0.45,
    roadsShare: 0.22,
    greenShare: 0.18,
  },
};

export function analyzeDrawnUrbanZone(
  polygonCoords: [number, number][],
  options?: {
    typology?: UrbanTypologyProfile;
    householdSize?: number;
    facilityPoints?: [number, number][];
    roadSegments?: [number, number][][];
  }
): UrbanZoneAnalysisResult {
  const typology = options?.typology || 'mixed_pos';
  const householdSize = options?.householdSize && options.householdSize > 0 ? options.householdSize : 5.0;
  const preset = TYPOLOGY_PRESETS[typology];

  const metrics = calculatePlanarPolygonMetrics(polygonCoords);
  const areaM2 = metrics.areaM2;
  const areaHa = Number((areaM2 / 10000).toFixed(3));
  const areaKm2 = areaM2 / 1_000_000;

  const builtFootprintM2 = Math.round(areaM2 * preset.ces);
  const buildableFloorAreaM2 = Math.round(areaM2 * preset.cos);

  const housingFloorAreaM2 = buildableFloorAreaM2 * (preset.housingShare / (preset.housingShare + preset.facilitiesShare));
  const estimatedDwellings = typology === 'equipment_hub' ? 0 : Math.max(0, Math.round(housingFloorAreaM2 / preset.avgDwellingAreaM2));
  const estimatedPopulation = Math.round(estimatedDwellings * householdSize);

  const grossDensityHabHa = areaHa > 0 ? Number((estimatedPopulation / areaHa).toFixed(1)) : 0;
  const housingDensityLogHa = areaHa > 0 ? Number((estimatedDwellings / areaHa).toFixed(1)) : 0;

  const housingAreaM2 = Math.round(areaM2 * preset.housingShare);
  const facilitiesAreaM2 = Math.round(areaM2 * preset.facilitiesShare);
  const roadsAreaM2 = Math.round(areaM2 * preset.roadsShare);
  const greenSpacesAreaM2 = Math.round(areaM2 * preset.greenShare);

  const greenSpacePerCapitaM2 =
    estimatedPopulation > 0 ? Number((greenSpacesAreaM2 / estimatedPopulation).toFixed(1)) : 0;

  // Estimate intersected facilities & roads
  const intersectedFacilitiesCount = (options?.facilityPoints || []).filter((pt) =>
    isPointInPolygon(pt, polygonCoords)
  ).length;

  let intersectedRoadsLengthM = 0;
  for (const line of options?.roadSegments || []) {
    for (let i = 0; i < line.length - 1; i++) {
      const mid: [number, number] = [
        (line[i][0] + line[i + 1][0]) / 2,
        (line[i][1] + line[i + 1][1]) / 2,
      ];
      if (
        isPointInPolygon(line[i], polygonCoords) ||
        isPointInPolygon(line[i + 1], polygonCoords) ||
        isPointInPolygon(mid, polygonCoords)
      ) {
        intersectedRoadsLengthM += Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
      }
    }
  }
  intersectedRoadsLengthM = Math.round(intersectedRoadsLengthM);

  // Typical road density: either measured roads inside zone or standard ~12 km/km² grid estimate
  const roadDensityKmKm2 =
    areaKm2 > 0 && intersectedRoadsLengthM > 0
      ? Number((intersectedRoadsLengthM / 1000 / areaKm2).toFixed(1))
      : areaHa > 0
      ? Number(((roadsAreaM2 / 14) / 1000 / areaKm2).toFixed(1))
      : 0;

  // Algerian Grille d'Équipements Publics thresholds
  const facilityNeeds = {
    primarySchools: estimatedPopulation >= 1200 ? Math.max(1, Math.round(estimatedPopulation / 2500)) : 0,
    cemMiddleSchools: estimatedPopulation >= 3500 ? Math.max(1, Math.round(estimatedPopulation / 6000)) : 0,
    healthCenters: estimatedPopulation >= 5000 ? Math.max(1, Math.round(estimatedPopulation / 12000)) : 0,
    mosques: estimatedPopulation >= 1500 ? Math.max(1, Math.round(estimatedPopulation / 3000)) : 0,
    sportsGrounds: estimatedPopulation >= 1800 ? Math.max(1, Math.round(estimatedPopulation / 3500)) : 0,
  };

  let complianceStatus: 'conforme' | 'a_optimiser' | 'sous_dote' = 'conforme';
  if (greenSpacePerCapitaM2 > 0 && greenSpacePerCapitaM2 < 4.5) {
    complianceStatus = 'sous_dote';
  } else if (metrics.compactnessIndex > 1.75 || (greenSpacePerCapitaM2 > 0 && greenSpacePerCapitaM2 < 6.0)) {
    complianceStatus = 'a_optimiser';
  }

  return {
    areaM2,
    areaHa,
    perimeterM: metrics.perimeterM,
    compactnessIndex: metrics.compactnessIndex,
    centroid: {
      ...metrics.centroid,
      ...localMetersToLatLon(metrics.centroid.x, metrics.centroid.y),
    },
    ces: preset.ces,
    cos: preset.cos,
    builtFootprintM2,
    buildableFloorAreaM2,
    estimatedDwellings,
    estimatedPopulation,
    grossDensityHabHa,
    housingDensityLogHa,
    recommendedBreakdown: {
      housingAreaM2,
      facilitiesAreaM2,
      roadsAreaM2,
      greenSpacesAreaM2,
    },
    greenSpacePerCapitaM2,
    roadDensityKmKm2,
    facilityNeeds,
    intersectedFacilitiesCount,
    intersectedRoadsLengthM,
    complianceStatus,
  };
}

