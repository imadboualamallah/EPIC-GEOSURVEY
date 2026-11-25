/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Port of EPIC Lab config.js + features.js + model.js + pipeline.js + report.js:
 * - 30 urban & spatial indicators per Mercator analysis cell (100 / 250 / 500 m)
 * - Automatic stratified seed labels + manual label override
 * - 100-tree CART Random Forest classifier (70/30 stratified validation, Confusion Matrix, Kappa, Macro F1, Gini importance)
 * - Multi-epoch Change Detection (intensified / new_development / declined / stable)
 * - Direct Urban Diagnosis bridge into Programmation Urbaine
 */

import { ClassificationMethod, computeBreaks } from './classification.ts';
import {
  EpicAmenityFeature,
  EpicAnalysisCell,
  EpicAnalysisConfig,
  EpicAnalysisResult,
  EpicBuildingFeature,
  EpicBuiltUpClass,
  EpicChangeDetectionSummary,
  EpicDataAcquisitionReport,
  EpicDataSourceMode,
  EpicGeoCollection,
  EpicIndicatorDefinition,
  EpicIndicatorGroup,
  EpicIndicatorKey,
  EpicIndicatorSummaryStats,
  EpicLandCoverPolygon,
  EpicModelSummary,
  EpicRandomForestValidation,
  EpicRoadFeature,
  EpicSpectralStatus,
  EpicThematicClassification,
  EpicThematicLegendItem,
  EpicThematicMode,
  EpicToProgrammingHandoff,
  NormSectorId,
  UrbanDiagnosisSummary,
  UrbanStudy,
} from '../../types/index.ts';
import {
  EpicGrid,
  EpicGridCellGeometry,
  LocalProjection,
  PointIndex,
  bboxOfPoints,
  bboxesIntersect,
  geodesicPolygonAreaM2,
  localProjection,
  median,
  mulberry32,
  pointInRing,
  polygonIntersectsRing,
  ringCentroid,
  std,
  toMerc,
} from './epicGeoUtils.ts';
import {
  fuseAndDeduplicateBuildings,
  prepareLandCoverPolys,
  prepareRoads,
} from './epicQualityEngine.ts';

export const EPIC_CLASSES: EpicBuiltUpClass[] = ['Low', 'Medium', 'High'];

export const EPIC_CLASS_COLORS: Record<EpicBuiltUpClass, string> = {
  Low: '#F3DE8A',
  Medium: '#EE8B3A',
  High: '#B8233A',
};

export const EPIC_RF_CONFIG = {
  cellSize: 250 as const,
  maxAoiKm2: 60,
  warnAoiKm2: 20,
  smallBuilding: 50,
  largeBuilding: 500,
  distanceCap: 5000,
  trees: 100,
  maxDepth: 12,
  minLeaf: 2,
  testShare: 0.3,
  seed: 42,
};

export const EPIC_SEED_KEYS: EpicIndicatorKey[] = [
  'coverage_ratio',
  'bld_density',
  'floor_area_ratio',
  'road_density',
];

export const EPIC_INDICATOR_GROUPS: Record<
  EpicIndicatorGroup,
  { labelAr: string; labelFr: string }
> = {
  building: { labelAr: 'مورفولوجيا البنايات', labelFr: 'Morphologie du bâti' },
  distribution: { labelAr: 'التوزيع المكاني', labelFr: 'Distribution spatiale' },
  road: { labelAr: 'شبكة الطرق', labelFr: 'Réseau viaire' },
  service: { labelAr: 'الخدمات الحضرية', labelFr: 'Services & Équipements' },
  environment: { labelAr: 'البيئة والمؤشرات الطيفية', labelFr: 'Environnement & Spectral' },
};

export const EPIC_INDICATORS: EpicIndicatorDefinition[] = [
  {
    key: 'bld_count',
    labelAr: 'عدد البنايات',
    labelFr: 'Nombre de bâtiments',
    group: 'building',
    unit: '',
    formula: 'N_bat dans la cellule',
  },
  {
    key: 'bld_density',
    labelAr: 'كثافة البنايات',
    labelFr: 'Densité du bâti',
    group: 'building',
    unit: '/كم²',
    formula: 'N_bat / Aire_cellule(km²)',
  },
  {
    key: 'builtup_area',
    labelAr: 'المساحة المبنية',
    labelFr: 'Emprise bâtie',
    group: 'building',
    unit: 'م²',
    formula: 'Σ Aire_empreinte (m²)',
  },
  {
    key: 'coverage_ratio',
    labelAr: 'نسبة التغطية بالبنايات',
    labelFr: 'Taux d’emprise au sol (CES)',
    group: 'building',
    unit: '%',
    pct: true,
    formula: 'min(1, Emprise_bâtie / Aire_cellule)',
  },
  {
    key: 'mean_footprint',
    labelAr: 'متوسط مساحة البناية',
    labelFr: 'Emprise moyenne',
    group: 'building',
    unit: 'م²',
    formula: 'Emprise_bâtie / N_bat',
  },
  {
    key: 'median_footprint',
    labelAr: 'وسيط مساحة البناية',
    labelFr: 'Emprise médiane',
    group: 'building',
    unit: 'م²',
    formula: 'Médiane(Aire_empreinte)',
  },
  {
    key: 'std_footprint',
    labelAr: 'الانحراف المعياري للمساحة',
    labelFr: 'Écart-type des emprises',
    group: 'building',
    unit: 'م²',
    formula: 'σ(Aire_empreinte)',
  },
  {
    key: 'max_footprint',
    labelAr: 'أكبر مساحة بناية',
    labelFr: 'Emprise maximale',
    group: 'building',
    unit: 'م²',
    formula: 'max(Aire_empreinte)',
  },
  {
    key: 'small_bld_share',
    labelAr: 'البنايات الصغيرة (< 50 م²)',
    labelFr: 'Part petits bâtiments (<50 m²)',
    group: 'building',
    unit: '%',
    pct: true,
    formula: 'N(Aire < 50 m²) / N_bat',
  },
  {
    key: 'large_bld_share',
    labelAr: 'البنايات الكبيرة (> 500 م²)',
    labelFr: 'Part grands bâtiments (>500 m²)',
    group: 'building',
    unit: '%',
    pct: true,
    formula: 'N(Aire > 500 m²) / N_bat',
  },
  {
    key: 'mean_perimeter',
    labelAr: 'متوسط المحيط',
    labelFr: 'Périmètre moyen',
    group: 'building',
    unit: 'م',
    formula: 'Σ Périmètre / N_bat',
  },
  {
    key: 'mean_compactness',
    labelAr: 'متوسط الانضغاطية',
    labelFr: 'Compacité moyenne (Isopérimétrique)',
    group: 'building',
    unit: '0–1',
    formula: '4π × Aire / Périmètre²',
  },
  {
    key: 'mean_levels',
    labelAr: 'متوسط عدد الطوابق',
    labelFr: 'Hauteur moyenne (niveaux)',
    group: 'building',
    unit: 'طوابق',
    formula: 'Moyenne(niveaux renseignés ou 1)',
  },
  {
    key: 'floor_area_ratio',
    labelAr: 'معامل مساحة الطوابق (FAR)',
    labelFr: 'COS / Floor Area Ratio (FAR)',
    group: 'building',
    unit: '',
    formula: 'Σ(Aire × Niveaux) / Aire_cellule',
  },
  {
    key: 'mean_nn_dist',
    labelAr: 'متوسط المسافة لأقرب بناية',
    labelFr: 'Distance au plus proche voisin',
    group: 'distribution',
    unit: 'م',
    formula: 'Moyenne min_j≠i dist(b_i, b_j) ≤ 500 m',
  },
  {
    key: 'neighbour_coverage',
    labelAr: 'تغطية الجوار',
    labelFr: 'Couverture bâtie du voisinage (3×3)',
    group: 'distribution',
    unit: '%',
    pct: true,
    formula: 'Moyenne(coverage_ratio des 8 cellules voisines)',
  },
  {
    key: 'road_length',
    labelAr: 'طول الطرق',
    labelFr: 'Linéaire de voirie',
    group: 'road',
    unit: 'م',
    formula: 'Σ Longueur segments ≤20 m dans cellule',
  },
  {
    key: 'road_density',
    labelAr: 'كثافة الطرق',
    labelFr: 'Densité viaire',
    group: 'road',
    unit: 'كم/كم²',
    formula: 'Linéaire(km) / Aire_cellule(km²)',
  },
  {
    key: 'intersection_count',
    labelAr: 'عدد التقاطعات',
    labelFr: 'Nombre de carrefours',
    group: 'road',
    unit: '',
    formula: 'Nœuds partagés par ≥ 2 tronçons',
  },
  {
    key: 'intersection_density',
    labelAr: 'كثافة التقاطعات',
    labelFr: 'Densité de carrefours',
    group: 'road',
    unit: '/كم²',
    formula: 'Carrefours / Aire_cellule(km²)',
  },
  {
    key: 'major_road_share',
    labelAr: 'حصة الطرق الرئيسية',
    labelFr: 'Part voirie structurante',
    group: 'road',
    unit: '%',
    pct: true,
    formula: 'Linéaire_majeur / Linéaire_total',
  },
  {
    key: 'dist_major_road',
    labelAr: 'المسافة لأقرب طريق رئيسي',
    labelFr: 'Distance axe structurant',
    group: 'road',
    unit: 'م',
    formula: 'min dist(centre_cellule, route_majeure) ≤ 5000 m',
  },
  {
    key: 'amenity_count',
    labelAr: 'الخدمات والمرافق',
    labelFr: 'Nombre d’équipements/services',
    group: 'service',
    unit: '',
    formula: 'N_points(amenity/healthcare/shop) dans cellule',
  },
  {
    key: 'service_diversity',
    labelAr: 'تنوع الخدمات',
    labelFr: 'Diversité fonctionnelle',
    group: 'service',
    unit: 'أنواع',
    formula: 'Nb catégories distinctes dans cellule',
  },
  {
    key: 'dist_school',
    labelAr: 'المسافة لأقرب مدرسة',
    labelFr: 'Distance école la plus proche',
    group: 'service',
    unit: 'م',
    formula: 'min dist(centre_cellule, équipement_éducation) ≤ 5000 m',
  },
  {
    key: 'dist_health',
    labelAr: 'المسافة لأقرب مرفق صحي',
    labelFr: 'Distance structure santé',
    group: 'service',
    unit: 'م',
    formula: 'min dist(centre_cellule, équipement_santé) ≤ 5000 m',
  },
  {
    key: 'green_share',
    labelAr: 'حصة المساحات الخضراء',
    labelFr: 'Taux d’espaces verts',
    group: 'environment',
    unit: '%',
    pct: true,
    formula: 'Échantillonnage 6×6 points dans polygones verts',
  },
  {
    key: 'water_share',
    labelAr: 'حصة المسطحات المائية',
    labelFr: 'Taux surfaces en eau',
    group: 'environment',
    unit: '%',
    pct: true,
    formula: 'Échantillonnage 6×6 points dans polygones eau',
  },
  {
    key: 'ndvi_mean',
    labelAr: 'متوسط NDVI (الغطاء النباتي)',
    labelFr: 'NDVI moyen (Sentinel-2)',
    group: 'environment',
    unit: '',
    spectral: true,
    formula: '(B08 - B04) / (B08 + B04) — null si couche raster absente',
  },
  {
    key: 'ndbi_mean',
    labelAr: 'متوسط NDBI (المناطق المبنية)',
    labelFr: 'NDBI moyen (Sentinel-2)',
    group: 'environment',
    unit: '',
    spectral: true,
    formula: '(B11 - B08) / (B11 + B08) — null si couche raster absente',
  },
];

function emptyIndicatorRecord(): Record<EpicIndicatorKey, number | null> {
  return {
    bld_count: 0,
    bld_density: 0,
    builtup_area: 0,
    coverage_ratio: 0,
    mean_footprint: 0,
    median_footprint: 0,
    std_footprint: 0,
    max_footprint: 0,
    small_bld_share: 0,
    large_bld_share: 0,
    mean_perimeter: 0,
    mean_compactness: 0,
    mean_levels: 0,
    floor_area_ratio: 0,
    mean_nn_dist: 500,
    neighbour_coverage: 0,
    road_length: 0,
    road_density: 0,
    intersection_count: 0,
    intersection_density: 0,
    major_road_share: 0,
    dist_major_road: 5000,
    amenity_count: 0,
    service_diversity: 0,
    dist_school: 5000,
    dist_health: 5000,
    green_share: 0,
    water_share: 0,
    ndvi_mean: null,
    ndbi_mean: null,
  };
}

function cellPolyIndex(
  grid: EpicGrid,
  polys: EpicLandCoverPolygon[]
): Map<string, EpicLandCoverPolygon[]> {
  const idx = new Map<string, EpicLandCoverPolygon[]>();
  for (const f of polys) {
    const ring = f.geometry.coordinates[0];
    if (!ring || ring.length === 0) continue;
    const bb = bboxOfPoints(ring);
    const [x0, y0] = toMerc(bb[0], bb[1]);
    const [x1, y1] = toMerc(bb[2], bb[3]);
    const i0 = Math.floor(x0 / grid.step);
    const i1 = Math.floor(x1 / grid.step);
    const j0 = Math.floor(y0 / grid.step);
    const j1 = Math.floor(y1 / grid.step);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const id = `${i}_${j}`;
        if (!grid.byId.has(id)) continue;
        let arr = idx.get(id);
        if (!arr) {
          arr = [];
          idx.set(id, arr);
        }
        arr.push(f);
      }
    }
  }
  return idx;
}

function samplePointsInCell(
  grid: EpicGrid,
  cell: EpicGridCellGeometry,
  n: number
): [number, number][] {
  const [w, s, e, nn] = cell.bounds;
  const pts: [number, number][] = [];
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      const lon = w + ((a + 0.5) / n) * (e - w);
      const lat = s + ((b + 0.5) / n) * (nn - s);
      if (grid.insideAoi(cell, lon, lat)) pts.push([lon, lat]);
    }
  }
  return pts;
}

/**
 * Compute all 30 urban & spatial indicators for each cell of the grid.
 */
export function computeEpicIndicators(params: {
  grid: EpicGrid;
  proj: LocalProjection;
  buildings: EpicBuildingFeature[];
  roads: EpicRoadFeature[];
  amenities: EpicAmenityFeature[];
  green: EpicLandCoverPolygon[];
  water: EpicLandCoverPolygon[];
  spectralSampler?: ((lon: number, lat: number) => { ndvi: number; ndbi: number } | null) | null;
}): EpicAnalysisCell[] {
  const { grid, proj, buildings, roads, amenities, green, water, spectralSampler } = params;
  const cap = EPIC_RF_CONFIG.distanceCap;

  interface CellAcc {
    areas: number[];
    perims: number[];
    compact: number[];
    levels: number[];
    /** Levels explicitly provided by the source (building:levels / height). */
    knownLevels: number[];
    floorKnown: number;
    footprintKnown: number;
    floor: number;
    nn: number[];
    roadLen: number;
    majorLen: number;
    inter: number;
    amen: number;
    types: Set<string>;
  }

  const acc = new Map<string, CellAcc>();
  const analysisCells: EpicAnalysisCell[] = grid.cells.map((c) => {
    acc.set(c.id, {
      areas: [],
      perims: [],
      compact: [],
      levels: [],
      knownLevels: [],
      floorKnown: 0,
      footprintKnown: 0,
      floor: 0,
      nn: [],
      roadLen: 0,
      majorLen: 0,
      inter: 0,
      amen: 0,
      types: new Set(),
    });
    return {
      ...c,
      ind: emptyIndicatorRecord(),
      flags: [],
      score: 0,
      seedLabel: null,
      manualLabel: null,
      pred: 'Low',
      prob: 1,
      probs: [1, 0, 0],
    };
  });
  const byCellId = new Map<string, EpicAnalysisCell>(analysisCells.map((c) => [c.id, c]));

  // ---- Buildings ----
  const bIdx = new PointIndex<number>(50);
  buildings.forEach((b, i) => {
    if (b._m) bIdx.add(b._m.cx, b._m.cy, i);
  });

  // Precompute cell planar footprints for boundary-crossing buildings whose centroids lie outside AOI
  const cellPlanarCache = grid.cells.map((cg) => {
    const ring = cg.clipped || cg.polygon;
    const pts = ring.map((p) => proj.fwd(p[0], p[1]));
    return { cg, pts, bb: bboxOfPoints(pts) };
  });

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const m = b._m;
    if (!m) continue;
    let cellGeom = grid.cellAt(m.lon, m.lat);
    if (!cellGeom) {
      // Check vertices first
      const ring = b.geometry.coordinates[0];
      for (let v = 0; v < ring.length && !cellGeom; v++) {
        cellGeom = grid.cellAt(ring[v][0], ring[v][1]);
      }
      // Check true polygon intersection against AOI-clipped grid cells
      if (!cellGeom) {
        let bestDist = Infinity;
        for (const cp of cellPlanarCache) {
          if (!bboxesIntersect(m.bb, cp.bb)) continue;
          if (polygonIntersectsRing(m.pts, m.bb, cp.pts, cp.bb)) {
            const cCen = ringCentroid(cp.pts);
            const d = Math.hypot(cCen[0] - m.cx, cCen[1] - m.cy);
            if (d < bestDist) {
              bestDist = d;
              cellGeom = cp.cg;
            }
          }
        }
      }
    }
    b._cell = cellGeom ? cellGeom.id : null;
    if (!cellGeom) continue;
    const a = acc.get(cellGeom.id);
    if (!a) continue;

    a.areas.push(m.area);
    a.perims.push(m.perim);
    a.compact.push(m.perim > 0 ? Math.min(1, (4 * Math.PI * m.area) / (m.perim * m.perim)) : 0);
    const hasLevels = !!(b.properties.levels && b.properties.levels > 0);
    const lv = hasLevels ? Math.min(b.properties.levels as number, 200) : 1;
    a.levels.push(lv);
    a.floor += m.area * lv;
    if (hasLevels) {
      a.knownLevels.push(lv);
      a.floorKnown += m.area * lv;
      a.footprintKnown += m.area;
    }
    const nn = bIdx.nearest(m.cx, m.cy, 500, i);
    a.nn.push(nn ? nn.d : 500);
  }

  // ---- Roads (segments <= 20 m assigned by midpoint) ----
  const majorIdx = new PointIndex<number>(250);
  let majorCount = 0;
  const nodeWays = new Map<string | number, number>();
  const nodePos = new Map<string | number, [number, number]>();

  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const pts = road._m?.pts || road.geometry.coordinates.map((p) => proj.fwd(p[0], p[1]));
    const ll = road.geometry.coordinates;

    for (let k = 1; k < pts.length; k++) {
      const dx = pts[k][0] - pts[k - 1][0];
      const dy = pts[k][1] - pts[k - 1][1];
      const L = Math.hypot(dx, dy);
      if (!L) continue;
      const n = Math.max(1, Math.ceil(L / 20));
      for (let q = 0; q < n; q++) {
        const t = (q + 0.5) / n;
        const x = pts[k - 1][0] + dx * t;
        const y = pts[k - 1][1] + dy * t;
        const [lon, lat] = proj.inv(x, y);
        if (road.properties.major) {
          majorIdx.add(x, y, r);
          majorCount++;
        }
        const cellGeom = grid.cellAt(lon, lat);
        if (!cellGeom || !grid.insideAoi(cellGeom, lon, lat)) continue;
        const a = acc.get(cellGeom.id);
        if (!a) continue;
        a.roadLen += L / n;
        if (road.properties.major) a.majorLen += L / n;
      }
    }

    const nodes = road.properties.nodes || [];
    const seen = new Set<string | number>();
    nodes.forEach((nid, k) => {
      if (seen.has(nid)) return;
      seen.add(nid);
      nodeWays.set(nid, (nodeWays.get(nid) || 0) + 1);
      if (!nodePos.has(nid) && ll[k]) nodePos.set(nid, ll[k]);
    });
  }

  for (const [nid, cnt] of nodeWays) {
    if (cnt < 2) continue;
    const p = nodePos.get(nid);
    if (!p) continue;
    const cellGeom = grid.cellAt(p[0], p[1]);
    if (cellGeom && grid.insideAoi(cellGeom, p[0], p[1])) {
      const a = acc.get(cellGeom.id);
      if (a) a.inter++;
    }
  }

  // ---- Services & Amenities ----
  const schoolIdx = new PointIndex<number>(250);
  const healthIdx = new PointIndex<number>(250);
  let schoolCount = 0;
  let healthCount = 0;
  for (const f of amenities) {
    const [lon, lat] = f.geometry.coordinates;
    const [x, y] = proj.fwd(lon, lat);
    const cat = f.properties.category;
    if (cat === 'education') {
      schoolIdx.add(x, y, 1);
      schoolCount++;
    }
    if (cat === 'health') {
      healthIdx.add(x, y, 1);
      healthCount++;
    }
    const cellGeom = grid.cellAt(lon, lat);
    if (!cellGeom || !grid.insideAoi(cellGeom, lon, lat)) continue;
    const a = acc.get(cellGeom.id);
    if (!a) continue;
    a.amen++;
    a.types.add(cat.split(':')[0] === 'shop' ? 'shop' : cat);
  }

  // ---- Environment & Spectral ----
  const gIdx = cellPolyIndex(grid, green);
  const wIdx = cellPolyIndex(grid, water);
  const inAny = (list: EpicLandCoverPolygon[] | undefined, x: number, y: number): boolean => {
    if (!list) return false;
    for (const f of list) {
      if (!f._m) continue;
      const bb = f._m.bb;
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
      if (pointInRing(x, y, f._m.pts)) return true;
    }
    return false;
  };

  for (const cell of analysisCells) {
    const a = acc.get(cell.id)!;
    const I = cell.ind;
    const km2 = cell.area / 1e6;
    const n = a.areas.length;
    const built = a.areas.reduce((s, v) => s + v, 0);

    I.bld_count = n;
    I.bld_density = km2 > 0 ? n / km2 : 0;
    I.builtup_area = built;
    I.coverage_ratio = cell.area > 0 ? Math.min(1, built / cell.area) : 0;
    I.mean_footprint = n ? built / n : 0;
    I.median_footprint = median(a.areas);
    I.std_footprint = std(a.areas);
    I.max_footprint = n ? Math.max(...a.areas) : 0;
    I.small_bld_share = n ? a.areas.filter((v) => v < EPIC_RF_CONFIG.smallBuilding).length / n : 0;
    I.large_bld_share = n ? a.areas.filter((v) => v > EPIC_RF_CONFIG.largeBuilding).length / n : 0;
    I.mean_perimeter = n ? a.perims.reduce((s, v) => s + v, 0) / n : 0;
    I.mean_compactness = n ? a.compact.reduce((s, v) => s + v, 0) / n : 0;
    // Levels / FAR are only computed from levels actually present in the data.
    // Insufficient data (no levels, or < 50 % of buildings with levels) => null, never an assumed value.
    const nKnown = a.knownLevels.length;
    I.mean_levels = n === 0 ? 0 : nKnown > 0 ? a.knownLevels.reduce((s, v) => s + v, 0) / nKnown : null;
    if (n === 0) I.floor_area_ratio = 0;
    else if (cell.area <= 0 || nKnown / n < 0.5) I.floor_area_ratio = null;
    else {
      // Buildings with levels contribute exactly; the remaining footprint (< 50 %) is extrapolated
      // with the mean of the known levels in the same cell.
      const meanKnown = a.knownLevels.reduce((s, v) => s + v, 0) / nKnown;
      const residualFootprint = Math.max(0, built - a.footprintKnown);
      I.floor_area_ratio = (a.floorKnown + residualFootprint * meanKnown) / cell.area;
    }
    I.mean_nn_dist = n ? a.nn.reduce((s, v) => s + v, 0) / n : null;

    I.road_length = a.roadLen;
    I.road_density = km2 > 0 ? a.roadLen / 1000 / km2 : 0;
    I.intersection_count = a.inter;
    I.intersection_density = km2 > 0 ? a.inter / km2 : 0;
    I.major_road_share = a.roadLen > 0 ? a.majorLen / a.roadLen : 0;

    const cxy = proj.fwd(
      (cell.bounds[0] + cell.bounds[2]) / 2,
      (cell.bounds[1] + cell.bounds[3]) / 2
    );
    // No major road / school / health facility in the loaded data => indicator is "insufficient data" (null),
    // NOT a distance cap that would later be read as a deficit.
    const dm = majorCount > 0 ? majorIdx.nearest(cxy[0], cxy[1], cap) : null;
    I.dist_major_road = majorCount > 0 ? (dm ? dm.d : cap) : null;

    I.amenity_count = a.amen;
    I.service_diversity = a.types.size;
    const ds = schoolCount > 0 ? schoolIdx.nearest(cxy[0], cxy[1], cap) : null;
    I.dist_school = schoolCount > 0 ? (ds ? ds.d : cap) : null;
    const dh = healthCount > 0 ? healthIdx.nearest(cxy[0], cxy[1], cap) : null;
    I.dist_health = healthCount > 0 ? (dh ? dh.d : cap) : null;

    const pts = samplePointsInCell(grid, cell, 6);
    let g = 0;
    let w = 0;
    const nd: number[] = [];
    const nb: number[] = [];
    const gl = gIdx.get(cell.id);
    const wl = wIdx.get(cell.id);

    for (const [lon, lat] of pts) {
      const [x, y] = proj.fwd(lon, lat);
      if (inAny(wl, x, y)) w++;
      else if (inAny(gl, x, y)) g++;
      if (spectralSampler) {
        const s = spectralSampler(lon, lat);
        if (s) {
          nd.push(s.ndvi);
          nb.push(s.ndbi);
        }
      }
    }

    I.green_share = pts.length ? g / pts.length : 0;
    I.water_share = pts.length ? w / pts.length : 0;
    I.ndvi_mean = nd.length ? nd.reduce((s, v) => s + v, 0) / nd.length : null;
    I.ndbi_mean = nb.length ? nb.reduce((s, v) => s + v, 0) / nb.length : null;

    if (
      (I.road_length ?? 0) > 400 &&
      n === 0 &&
      (I.water_share ?? 0) < 0.5 &&
      (I.green_share ?? 0) < 0.5
    ) {
      cell.flags.push('possible_missing_buildings');
    }
  }

  // Contextual: mean coverage of the 8 neighbouring cells
  for (const cell of analysisCells) {
    const nbCells: EpicAnalysisCell[] = [];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (di === 0 && dj === 0) continue;
        const nb = byCellId.get(`${cell.i + di}_${cell.j + dj}`);
        if (nb) nbCells.push(nb);
      }
    }
    cell.ind.neighbour_coverage = nbCells.length
      ? nbCells.reduce((s, c) => s + (c.ind.coverage_ratio ?? 0), 0) / nbCells.length
      : cell.ind.coverage_ratio;
  }

  return analysisCells;
}

export function summariseEpicIndicators(
  cells: EpicAnalysisCell[]
): Record<EpicIndicatorKey, EpicIndicatorSummaryStats | null> {
  const out = {} as Record<EpicIndicatorKey, EpicIndicatorSummaryStats | null>;
  for (const d of EPIC_INDICATORS) {
    const v = cells
      .map((c) => c.ind[d.key])
      .filter((x): x is number => x !== null && isFinite(x));
    if (!v.length) {
      out[d.key] = null;
      continue;
    }
    const s = [...v].sort((a, b) => a - b);
    out[d.key] = {
      min: s[0],
      max: s[s.length - 1],
      mean: v.reduce((a, b) => a + b, 0) / v.length,
      median: median(s),
      n: v.length,
    };
  }
  return out;
}

// ==========================================
// CART RANDOM FOREST (PORT OF model.js)
// ==========================================

interface RfTreeNode {
  leaf?: boolean;
  dist?: number[];
  f?: number;
  thr?: number;
  l?: RfTreeNode;
  r?: RfTreeNode;
}

function giniImpurity(counts: number[], n: number): number {
  if (!n) return 0;
  let s = 0;
  for (const c of counts) s += (c / n) * (c / n);
  return 1 - s;
}

function buildRfTree(
  X: number[][],
  y: number[],
  idx: number[],
  K: number,
  opt: { maxDepth: number; minLeaf: number },
  rnd: () => number,
  depth: number,
  imp: number[]
): RfTreeNode {
  const counts = new Array(K).fill(0);
  for (const i of idx) counts[y[i]]++;
  const n = idx.length;
  const makeLeaf = (): RfTreeNode => ({
    leaf: true,
    dist: n ? counts.map((c) => c / n) : counts.map(() => 1 / K),
  });

  if (depth >= opt.maxDepth || n < 2 * opt.minLeaf || counts.some((c) => c === n)) {
    return makeLeaf();
  }

  const p = X[0].length;
  const mtry = Math.max(1, Math.round(Math.sqrt(p)));
  const pool = Array.from({ length: p }, (_, i) => i);
  const feats: number[] = [];
  for (let k = 0; k < mtry; k++) {
    const r = k + Math.floor(rnd() * (p - k));
    [pool[k], pool[r]] = [pool[r], pool[k]];
    feats.push(pool[k]);
  }

  const parentG = giniImpurity(counts, n);
  let best: { gain: number; f: number; thr: number } | null = null;

  for (const f of feats) {
    const sorted = idx.slice().sort((a, b) => X[a][f] - X[b][f]);
    const left = new Array(K).fill(0);
    const right = counts.slice();

    for (let k = 0; k < n - 1; k++) {
      const c = y[sorted[k]];
      left[c]++;
      right[c]--;
      const nl = k + 1;
      const nr = n - nl;
      const v0 = X[sorted[k]][f];
      const v1 = X[sorted[k + 1]][f];
      if (v0 === v1 || nl < opt.minLeaf || nr < opt.minLeaf) continue;

      const g = (nl / n) * giniImpurity(left, nl) + (nr / n) * giniImpurity(right, nr);
      const gain = parentG - g;
      let thr = v0 + (v1 - v0) / 2;
      if (!(thr < v1)) thr = v0;
      if (!best || gain > best.gain) best = { gain, f, thr };
    }
  }

  if (!best || best.gain <= 1e-12) return makeLeaf();
  imp[best.f] += best.gain * n;

  const L: number[] = [];
  const R: number[] = [];
  for (const i of idx) {
    if (X[i][best.f] <= best.thr) L.push(i);
    else R.push(i);
  }
  if (!L.length || !R.length) return makeLeaf();

  return {
    f: best.f,
    thr: best.thr,
    l: buildRfTree(X, y, L, K, opt, rnd, depth + 1, imp),
    r: buildRfTree(X, y, R, K, opt, rnd, depth + 1, imp),
  };
}

function predictRfTree(node: RfTreeNode, x: number[]): number[] {
  let cur = node;
  while (!cur.leaf) {
    cur = x[cur.f!] <= cur.thr! ? cur.l! : cur.r!;
  }
  return cur.dist!;
}

export class RandomForestClassifier {
  opt: { trees: number; maxDepth: number; minLeaf: number; seed: number };
  K = 3;
  trees: RfTreeNode[] = [];
  importance: number[] = [];

  constructor(opt?: Partial<{ trees: number; maxDepth: number; minLeaf: number; seed: number }>) {
    this.opt = {
      trees: opt?.trees ?? EPIC_RF_CONFIG.trees,
      maxDepth: opt?.maxDepth ?? EPIC_RF_CONFIG.maxDepth,
      minLeaf: opt?.minLeaf ?? EPIC_RF_CONFIG.minLeaf,
      seed: opt?.seed ?? EPIC_RF_CONFIG.seed,
    };
  }

  fit(X: number[][], y: number[], K: number): this {
    const rnd = mulberry32(this.opt.seed);
    this.K = K;
    this.trees = [];
    const p = X[0].length;
    const imp = new Array(p).fill(0);

    for (let t = 0; t < this.opt.trees; t++) {
      const idx = Array.from({ length: X.length }, () => Math.floor(rnd() * X.length));
      this.trees.push(buildRfTree(X, y, idx, K, this.opt, rnd, 0, imp));
    }

    const tot = imp.reduce((a, b) => a + b, 0) || 1;
    this.importance = imp.map((v) => v / tot);
    return this;
  }

  predictProba(x: number[]): number[] {
    const out = new Array(this.K).fill(0);
    for (const t of this.trees) {
      const d = predictRfTree(t, x);
      for (let k = 0; k < this.K; k++) out[k] += d[k];
    }
    return out.map((v) => v / Math.max(1, this.trees.length));
  }

  predict(x: number[]): number {
    const p = this.predictProba(x);
    return p.indexOf(Math.max(...p));
  }
}

export function computeValidationMetrics(
  yTrue: number[],
  yPred: number[],
  K: number,
  names: EpicBuiltUpClass[],
  trainSize: number,
  testSize: number
): EpicRandomForestValidation {
  const cm = Array.from({ length: K }, () => new Array(K).fill(0));
  yTrue.forEach((t, i) => {
    cm[t][yPred[i]]++;
  });
  const n = yTrue.length;
  const correct = cm.reduce((s, r, i) => s + r[i], 0);
  const perClass = names.map((name, k) => {
    const tp = cm[k][k];
    const fp = cm.reduce((s, r, i) => s + (i !== k ? r[k] : 0), 0);
    const fn = cm[k].reduce((s, v, j) => s + (j !== k ? v : 0), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { name, precision, recall, f1, support: tp + fn };
  });
  const po = n ? correct / n : 0;
  let pe = 0;
  if (n > 0) {
    for (let k = 0; k < K; k++) {
      const rowSum = cm[k].reduce((a, b) => a + b, 0);
      const colSum = cm.reduce((s, r) => s + r[k], 0);
      pe += (rowSum / n) * (colSum / n);
    }
  }
  return {
    confusion: cm,
    accuracy: po,
    kappa: pe < 1 ? (po - pe) / (1 - pe) : 0,
    macroF1: perClass.reduce((s, c) => s + c.f1, 0) / K,
    perClass,
    trainSize,
    testSize,
  };
}

function pctRank(values: number[]): number[] {
  const s = values.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const r = new Array(values.length).fill(0);
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j + 1 < s.length && s[j + 1][0] === s[i][0]) j++;
    const rank = (i + j) / 2 / Math.max(1, s.length - 1);
    for (let k = i; k <= j; k++) r[s[k][1]] = rank;
    i = j + 1;
  }
  return r;
}

export function assignSeedLabels(
  cells: EpicAnalysisCell[],
  manualLabels?: Record<string, EpicBuiltUpClass>
) {
  if (!cells.length) return { q25: 0, q40: 0, q60: 0, q75: 0 };
  const ranks = EPIC_SEED_KEYS.map((k) => pctRank(cells.map((c) => c.ind[k] || 0)));
  cells.forEach((c, i) => {
    c.score = ranks.reduce((s, r) => s + r[i], 0) / ranks.length;
  });
  const sorted = cells.map((c) => c.score).sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  const q25 = q(0.25);
  const q40 = q(0.4);
  const q60 = q(0.6);
  const q75 = q(0.75);

  for (const c of cells) {
    c.seedLabel = null;
    if ((c.ind.bld_count ?? 0) === 0 || c.score <= q25) c.seedLabel = 'Low';
    else if (c.score >= q75) c.seedLabel = 'High';
    else if (c.score >= q40 && c.score <= q60) c.seedLabel = 'Medium';

    if (manualLabels && manualLabels[c.id]) {
      c.manualLabel = manualLabels[c.id];
    }
  }
  return { q25, q40, q60, q75 };
}

export function activeFeatureKeys(cells: EpicAnalysisCell[]): EpicIndicatorKey[] {
  return EPIC_INDICATORS.map((d) => d.key).filter((k) =>
    cells.some((c) => c.ind[k] !== null && isFinite(c.ind[k] as number))
  );
}

function buildFeatureMatrix(
  cells: EpicAnalysisCell[],
  keys: EpicIndicatorKey[],
  medians: number[]
): number[][] {
  return cells.map((c) =>
    keys.map((k, j) => {
      const v = c.ind[k];
      return v === null || !isFinite(v) ? medians[j] : v;
    })
  );
}

export interface TrainedEpicModelBundle {
  ok: boolean;
  reason?: string;
  rf?: RandomForestClassifier;
  medians: number[];
  summary: EpicModelSummary;
}

export function trainAndPredictEpicModel(
  cells: EpicAnalysisCell[],
  opts?: Partial<{
    keys: EpicIndicatorKey[];
    trees: number;
    maxDepth: number;
    minLeaf: number;
    testShare: number;
    seed: number;
  }>
): TrainedEpicModelBundle {
  const names = EPIC_CLASSES;
  const K = names.length;
  const o = {
    trees: opts?.trees ?? EPIC_RF_CONFIG.trees,
    maxDepth: opts?.maxDepth ?? EPIC_RF_CONFIG.maxDepth,
    minLeaf: opts?.minLeaf ?? EPIC_RF_CONFIG.minLeaf,
    testShare: opts?.testShare ?? EPIC_RF_CONFIG.testShare,
    seed: opts?.seed ?? EPIC_RF_CONFIG.seed,
  };
  const keys = opts?.keys || activeFeatureKeys(cells);
  const labelled = cells.filter((c) => c.manualLabel || c.seedLabel);
  const labelOf = (c: EpicAnalysisCell) => names.indexOf((c.manualLabel || c.seedLabel)!);
  const present = new Set(labelled.map(labelOf));

  const medians = keys.map((k) =>
    median(
      cells
        .map((c) => c.ind[k])
        .filter((v): v is number => v !== null && isFinite(v))
    )
  );

  // Fallback for ultra-small sites (<15 cells even at 100m): deterministic quantile classification without faking RF metrics
  if (labelled.length < 15 || present.size < 2) {
    cells.forEach((c) => {
      const cls: EpicBuiltUpClass =
        c.manualLabel ||
        c.seedLabel ||
        (c.score >= 0.66 ? 'High' : c.score >= 0.33 ? 'Medium' : 'Low');
      c.pred = cls;
      c.prob = c.manualLabel ? 1 : 0.72;
      c.probs =
        cls === 'Low'
          ? [0.72, 0.2, 0.08]
          : cls === 'Medium'
          ? [0.14, 0.72, 0.14]
          : [0.08, 0.2, 0.72];
    });
    const labelCounts: Record<string, number> = {};
    labelled.forEach((c) => {
      const l = (c.manualLabel || c.seedLabel)!;
      labelCounts[l] = (labelCounts[l] || 0) + 1;
    });
    return {
      ok: false,
      reason: `عدد الخلايا المصنفة (${labelled.length}) أقل من الحد الأدنى لتدريب Random Forest (15 خلية). تم اعتماد التصنيف الحتمي حسب شدة البناء.`,
      medians,
      summary: {
        keys,
        validation: null,
        importance: keys.map((k) => ({ key: k, value: 1 / Math.max(1, keys.length) })),
        labelled: labelled.length,
        manual: cells.filter((c) => c.manualLabel).length,
        labelCounts,
      },
    };
  }

  // Stratified train / validation split
  const rnd = mulberry32(o.seed);
  const trainIdx: number[] = [];
  const testIdx: number[] = [];
  for (let k = 0; k < K; k++) {
    const group = labelled
      .map((c, i) => [c, i] as [EpicAnalysisCell, number])
      .filter(([c]) => labelOf(c) === k)
      .map(([, i]) => i);
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    const nTest = group.length >= 4 ? Math.round(group.length * o.testShare) : 0;
    testIdx.push(...group.slice(0, nTest));
    trainIdx.push(...group.slice(nTest));
  }

  const X = buildFeatureMatrix(labelled, keys, medians);
  const y = labelled.map(labelOf);
  const pick = <T,>(arr: T[], ids: number[]) => ids.map((i) => arr[i]);

  let validation: EpicRandomForestValidation | null = null;
  if (testIdx.length >= 5) {
    const evalModel = new RandomForestClassifier(o).fit(pick(X, trainIdx), pick(y, trainIdx), K);
    const yp = testIdx.map((i) => evalModel.predict(X[i]));
    validation = computeValidationMetrics(
      pick(y, testIdx),
      yp,
      K,
      names,
      trainIdx.length,
      testIdx.length
    );
    const manualCount = labelled.filter((c) => c.manualLabel).length;
    validation.manualLabelCount = manualCount;
    validation.labelBasis = manualCount === 0 ? 'auto_seed' : manualCount === labelled.length ? 'manual' : 'mixed';
  }

  const rf = new RandomForestClassifier(o).fit(X, y, K);
  const allX = buildFeatureMatrix(cells, keys, medians);
  cells.forEach((c, i) => {
    const p = rf.predictProba(allX[i]);
    const k = p.indexOf(Math.max(...p));
    c.pred = names[k];
    c.prob = p[k];
    c.probs = [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
  });

  const importance = keys
    .map((k, j) => ({ key: k, value: rf.importance[j] ?? 0 }))
    .sort((a, b) => b.value - a.value);

  const labelCounts: Record<string, number> = {};
  const manual = cells.filter((c) => c.manualLabel).length;
  labelled.forEach((c) => {
    const l = (c.manualLabel || c.seedLabel)!;
    labelCounts[l] = (labelCounts[l] || 0) + 1;
  });

  return {
    ok: true,
    rf,
    medians,
    summary: {
      keys,
      validation,
      importance,
      labelled: labelled.length,
      manual,
      labelCounts,
    },
  };
}

export function applyEpicModel(
  rf: RandomForestClassifier | undefined,
  keys: EpicIndicatorKey[],
  medians: number[],
  cells: EpicAnalysisCell[]
) {
  if (!rf) {
    assignSeedLabels(cells);
    cells.forEach((c) => {
      c.pred = c.seedLabel || (c.score >= 0.66 ? 'High' : c.score >= 0.33 ? 'Medium' : 'Low');
      c.prob = 0.7;
    });
    return;
  }
  const X = buildFeatureMatrix(cells, keys, medians);
  cells.forEach((c, i) => {
    const p = rf.predictProba(X[i]);
    const k = p.indexOf(Math.max(...p));
    c.pred = EPIC_CLASSES[k];
    c.prob = p[k];
    c.probs = [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
  });
}

export function computeEpicChangeDetection(
  baseCells: EpicAnalysisCell[],
  curCells: EpicAnalysisCell[],
  baselineDate: string,
  sameSourceNormalized: boolean
): EpicChangeDetectionSummary {
  const names = EPIC_CLASSES;
  const baseMap = new Map(baseCells.map((c) => [c.id, c]));
  const matrix = names.map(() => names.map(() => 0));
  const tally: EpicChangeDetectionSummary['tally'] = {
    intensified: 0,
    declined: 0,
    stable: 0,
    new_development: 0,
  };
  let newBuildings = 0;
  let addedArea = 0;
  let addedRoad = 0;

  for (const c of curCells) {
    const b = baseMap.get(c.id);
    if (!b) continue;
    const i0 = names.indexOf(b.pred);
    const i1 = names.indexOf(c.pred);
    matrix[i0][i1]++;

    const bCount0 = b.ind.bld_count ?? 0;
    const bCount1 = c.ind.bld_count ?? 0;
    const dBld = bCount1 - bCount0;
    const dArea = (c.ind.builtup_area ?? 0) - (b.ind.builtup_area ?? 0);
    const dCov = (c.ind.coverage_ratio ?? 0) - (b.ind.coverage_ratio ?? 0);
    const dRoad = (c.ind.road_length ?? 0) - (b.ind.road_length ?? 0);

    const type: EpicChangeDetectionSummary['tally'] extends Record<infer K, number> ? K : never =
      bCount0 === 0 && bCount1 > 0
        ? 'new_development'
        : i1 > i0
        ? 'intensified'
        : i1 < i0
        ? 'declined'
        : 'stable';

    tally[type]++;
    c.change = {
      from: b.pred,
      to: c.pred,
      type,
      d_bld_count: dBld,
      d_builtup_area: dArea,
      d_coverage: dCov,
      d_road_length: dRoad,
    };
    newBuildings += dBld;
    addedArea += dArea;
    addedRoad += dRoad;
  }

  return {
    baselineDate,
    sameSourceNormalized,
    matrix,
    tally,
    newBuildings,
    addedArea,
    addedRoad,
  };
}

export function computeClassShares(cells: EpicAnalysisCell[]): Record<EpicBuiltUpClass, number> {
  const out: Record<EpicBuiltUpClass, number> = { Low: 0, Medium: 0, High: 0 };
  let tot = 0;
  for (const c of cells) {
    out[c.pred] += c.area;
    tot += c.area;
  }
  if (tot > 0) {
    out.Low /= tot;
    out.Medium /= tot;
    out.High /= tot;
  }
  return out;
}

export function generateEpicInsights(params: {
  cells: EpicAnalysisCell[];
  classShares: Record<EpicBuiltUpClass, number>;
  change: EpicChangeDetectionSummary | null;
}): { insightsAr: string[]; insightsFr: string[] } {
  const { cells, classShares, change } = params;
  const insightsAr: string[] = [];
  const insightsFr: string[] = [];
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  insightsAr.push(
    `${pct(classShares.High)} من المساحة ذات كثافة بناء عالية، و${pct(classShares.Medium)} متوسطة، و${pct(classShares.Low)} منخفضة.`
  );
  insightsFr.push(
    `${pct(classShares.High)} du territoire en densité bâtie élevée, ${pct(classShares.Medium)} moyenne et ${pct(classShares.Low)} faible.`
  );

  const high = cells.filter((c) => c.pred === 'High');
  const farHealth = high.filter((c) => (c.ind.dist_health ?? 0) > 1000).length;
  if (high.length && farHealth > 0) {
    insightsAr.push(
      `${farHealth} من أصل ${high.length} خلايا عالية الكثافة تبعد أكثر من 1 كم عن أقرب مرفق صحي — أولوية لتوطين التجهيزات الصحية.`
    );
    insightsFr.push(
      `${farHealth} sur ${high.length} cellules à forte densité sont à >1 km d’une structure de santé — priorité d’équipement.`
    );
  }

  const farSchool = cells.filter((c) => c.pred !== 'Low' && (c.ind.dist_school ?? 0) > 1000).length;
  if (farSchool > 0) {
    insightsAr.push(
      `${farSchool} خلايا متوسطة أو عالية الكثافة تبعد أكثر من 1 كم عن أقرب مؤسسة تعليمية.`
    );
    insightsFr.push(
      `${farSchool} cellules de densité moyenne ou élevée sont situées à >1 km d’une école.`
    );
  }

  const lowGreen = high.filter(
    (c) => (c.ind.green_share ?? 0) === 0 && (c.ind.ndvi_mean === null || c.ind.ndvi_mean < 0.2)
  ).length;
  if (high.length && lowGreen > 0) {
    insightsAr.push(`${lowGreen} خلايا عالية الكثافة تفتقر تماماً للمساحات الخضراء المسجلة.`);
    insightsFr.push(`${lowGreen} cellules à forte densité ne disposent d’aucun espace vert cartographié.`);
  }

  const smallDense = cells.filter(
    (c) => c.pred !== 'Low' && (c.ind.small_bld_share ?? 0) > 0.5 && (c.ind.mean_nn_dist ?? 999) < 6
  ).length;
  if (smallDense > 0) {
    insightsAr.push(
      `${smallDense} خلايا تجمع بين بصمات بنايات صغيرة وتقارب شديد (<6 م) — نمط يستوجب الفحص الحضري أو إعادة الهيكلة.`
    );
    insightsFr.push(
      `${smallDense} cellules combinent petits bâtiments (<50 m²) et forte proximité (<6 m) — tissu dense/spontané à examiner.`
    );
  }

  if (change) {
    const t = change.tally;
    insightsAr.push(
      `منذ ${change.baselineDate}: ${t.intensified} خلايا تكثّفت، ${t.new_development} توسع عمراني جديد، ${t.declined} تراجعت؛ صافي التغير ${Math.round(change.newBuildings)} بناية.`
    );
    insightsFr.push(
      `Depuis ${change.baselineDate} : ${t.intensified} densifiées, ${t.new_development} nouveaux développements, ${t.declined} en recul (${Math.round(change.newBuildings)} bâtiments nets).`
    );
  }

  const gaps = cells.filter((c) => c.flags.includes('possible_missing_buildings')).length;
  if (gaps > 0) {
    insightsAr.push(
      `${gaps} خلايا تحتوي على شبكة طرق دون بنايات مرصودة — احتمال نقص في بيانات البصمات المرفوعة.`
    );
    insightsFr.push(
      `${gaps} cellules possèdent de la voirie sans bâtiment cartographié — complétude des données à vérifier.`
    );
  }

  const lowConf = cells.filter((c) => c.prob < 0.5).length;
  if (lowConf > 0) {
    insightsAr.push(
      `${lowConf} خلايا بثقة تنبؤ أقل من 50% — يُوصى بمراجعتها أو تصنيفها يدوياً وإعادة تدريب النموذج.`
    );
    insightsFr.push(
      `${lowConf} cellules ont une confiance <50% — labellisation manuelle recommandée avant validation.`
    );
  }

  return { insightsAr, insightsFr };
}

/**
 * Orchestrate full synchronous EPIC Lab 15-step computation:
 * AOI -> Quality Fusion/Dedup -> Analysis Grid -> 30 Indicators -> Seed/Manual Labels ->
 * Random Forest Training/Validation -> Change Detection (if baseline provided) -> Insights.
 */
export function runFullEpicPipeline(params: {
  aoiRing: [number, number][];
  data: EpicGeoCollection;
  config: EpicAnalysisConfig;
  extraBuildingSets?: Array<{ name: string; features: EpicBuildingFeature[] }>;
  baselineData?: EpicGeoCollection | null;
  spectralStatus?: EpicSpectralStatus;
  spectralSampler?: ((lon: number, lat: number) => { ndvi: number; ndbi: number } | null) | null;
  acquisitionReport?: EpicDataAcquisitionReport;
}): EpicAnalysisResult {
  const { aoiRing, data, config, acquisitionReport } = params;
  const warnings: string[] = [...(acquisitionReport?.warnings || [])];
  const areaKm2 = geodesicPolygonAreaM2(aoiRing) / 1e6;
  const cen = ringCentroid(aoiRing);
  const proj = localProjection(cen[0], cen[1]);

  if (areaKm2 > EPIC_RF_CONFIG.warnAoiKm2 && areaKm2 <= EPIC_RF_CONFIG.maxAoiKm2) {
    warnings.push(
      `مساحة منطقة الدراسة (${areaKm2.toFixed(1)} كم²) كبيرة نسبياً للتحليل داخل المتصفح.`
    );
  } else if (areaKm2 > EPIC_RF_CONFIG.maxAoiKm2) {
    warnings.push(
      `مساحة المنطقة (${areaKm2.toFixed(1)} كم²) تتجاوز حد المتصفح (${EPIC_RF_CONFIG.maxAoiKm2} كم²)؛ استخدم خط Python geoai_pipeline.py للمقياس الإقليمي.`
    );
  }

  // Respect explicit grid step (supports 50, 100, 250, 500, or custom meters >= 25m)
  const clampedSize = Math.max(25, Math.min(2000, Math.round(config.cellSize || 100)));
  let effectiveCellSize: number = clampedSize;
  const grid = new EpicGrid(aoiRing, effectiveCellSize);
  if (grid.cells.length < 15) {
    warnings.push(
      `عدد الخلايا (${grid.cells.length}) أقل من 15 عند دقة ${effectiveCellSize} م — يُنصح باختيار شبكة أدق (مثل 50 م) لتحسين تدريب Random Forest.`
    );
  } else if (grid.cells.length > 3500) {
    warnings.push(
      `عدد الخلايا (${grid.cells.length}) كبير عند دقة ${effectiveCellSize} م — يمكنك استخدام 250 م أو 500 م لتسريع المعالجة.`
    );
  }

  const extraSets = params.extraBuildingSets || [];
  const primarySetName =
    config.sourceMode === 'study_layers'
      ? 'GIS_Study_Layer'
      : config.sourceMode === 'uploaded_files'
      ? 'Uploaded_GeoJSON'
      : config.sourceMode === 'sample_city'
      ? 'Sample_City'
      : 'OSM';

  const sets = [{ name: primarySetName, features: data.buildings }, ...extraSets];
  const fused = fuseAndDeduplicateBuildings(sets, aoiRing, proj);
  const roadsPrep = prepareRoads(data.roads, aoiRing, proj);
  const greenPrep = prepareLandCoverPolys(data.green, proj);
  const waterPrep = prepareLandCoverPolys(data.water, proj);

  const cells = computeEpicIndicators({
    grid,
    proj,
    buildings: fused.buildings,
    roads: roadsPrep.roads,
    amenities: data.amenities,
    green: greenPrep,
    water: waterPrep,
    spectralSampler: params.spectralSampler,
  });

  assignSeedLabels(cells, config.manualLabels);

  let keys = activeFeatureKeys(cells);
  if (params.baselineData && !params.spectralSampler) {
    keys = keys.filter((k) => !/^nd[vb]i/.test(k));
  }

  const trained = trainAndPredictEpicModel(cells, { keys });
  if (trained.reason) warnings.push(trained.reason);

  // Change detection with baseline normalization when extra sets were fused into current
  let change: EpicChangeDetectionSummary | null = null;
  if (config.enableChangeDetection && params.baselineData) {
    const baseData = params.baselineData;
    const baseFused = fuseAndDeduplicateBuildings(
      [{ name: 'Baseline', features: baseData.buildings }],
      aoiRing,
      proj
    );
    const baseRoads = prepareRoads(baseData.roads, aoiRing, proj);
    const baseGreen = prepareLandCoverPolys(baseData.green, proj);
    const baseWater = prepareLandCoverPolys(baseData.water, proj);

    const baseCells = computeEpicIndicators({
      grid,
      proj,
      buildings: baseFused.buildings,
      roads: baseRoads.roads,
      amenities: baseData.amenities,
      green: baseGreen,
      water: baseWater,
    });
    assignSeedLabels(baseCells);
    applyEpicModel(trained.rf, trained.summary.keys, trained.medians, baseCells);

    if (extraSets.length > 0) {
      const osmOnlyFused = fuseAndDeduplicateBuildings(
        [{ name: primarySetName, features: data.buildings }],
        aoiRing,
        proj
      );
      const osmOnlyCells = computeEpicIndicators({
        grid,
        proj,
        buildings: osmOnlyFused.buildings,
        roads: roadsPrep.roads,
        amenities: data.amenities,
        green: greenPrep,
        water: waterPrep,
      });
      applyEpicModel(trained.rf, trained.summary.keys, trained.medians, osmOnlyCells);
      change = computeEpicChangeDetection(baseCells, osmOnlyCells, config.baselineDate, true);
      const cmpMap = new Map(osmOnlyCells.map((c) => [c.id, c]));
      cells.forEach((c) => {
        c.change = cmpMap.get(c.id)?.change;
      });
      warnings.push(
        'تم تطبيع كشف التغير على نفس المصدر الأساسي حتى لا تظهر البصمات المضافة كنمو عمراني زائف.'
      );
    } else {
      change = computeEpicChangeDetection(baseCells, cells, config.baselineDate, false);
    }
  }

  const summary = summariseEpicIndicators(cells);
  const classShares = computeClassShares(cells);
  const { insightsAr, insightsFr } = generateEpicInsights({ cells, classShares, change });

  const spectral: EpicSpectralStatus = params.spectralStatus || {
    mode: params.spectralSampler ? 'computed_user_grid' : 'skipped',
    scenes: [],
    noteAr: params.spectralSampler
      ? 'تم حساب مؤشرات NDVI/NDBI من الطبقة الطيفية المزوّدة.'
      : 'لم تُحمّل طبقة Sentinel-2 ثنائية؛ تبقى قيم NDVI/NDBI غير معرفة (null) دون افتراض.',
    noteFr: params.spectralSampler
      ? 'NDVI/NDBI calculés à partir de la grille spectrale fournie.'
      : 'Aucune couche raster Sentinel-2 chargée ; NDVI/NDBI restent null (non inventés).',
  };

  return {
    aoiGeoJson: {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [aoiRing] },
    },
    areaKm2,
    cellSize: effectiveCellSize,
    sourceMode: config.sourceMode,
    acquisitionReport,
    cells,
    buildings: fused.buildings,
    roads: roadsPrep.roads,
    amenities: data.amenities,
    green: greenPrep,
    water: waterPrep,
    quality: {
      buildings: fused.report,
      roads: roadsPrep.report,
    },
    summary,
    classShares,
    model: trained.summary,
    change,
    spectral,
    insightsAr,
    insightsFr,
    warnings,
    runAt: new Date().toISOString(),
  };
}

/**
 * Re-train Random Forest immediately on updated manual cell labels.
 */
export function retrainEpicResult(
  previous: EpicAnalysisResult,
  manualLabels: Record<string, EpicBuiltUpClass>
): EpicAnalysisResult {
  const cells = previous.cells.map((c) => ({
    ...c,
    manualLabel: manualLabels[c.id] || null,
  }));
  const trained = trainAndPredictEpicModel(cells, { keys: previous.model.keys });
  const classShares = computeClassShares(cells);
  const { insightsAr, insightsFr } = generateEpicInsights({
    cells,
    classShares,
    change: previous.change,
  });

  return {
    ...previous,
    cells,
    classShares,
    model: trained.summary,
    insightsAr,
    insightsFr,
    runAt: new Date().toISOString(),
  };
}

/**
 * Bridges EPIC spatial analysis outputs into structured Urban Diagnosis
 * consumed directly by Programmation Urbaine, Deficit Engine, Site Selection, and Decision Support.
 */
export function deriveUrbanDiagnosisFromEpic(epic: EpicAnalysisResult): UrbanDiagnosisSummary {
  const s = epic.summary;
  const cells = epic.cells;

  const high = cells.filter((c) => c.pred === 'High');
  const medium = cells.filter((c) => c.pred === 'Medium');
  const low = cells.filter((c) => c.pred === 'Low');
  const highIntensityFarHealthCells = high.filter((c) => (c.ind.dist_health ?? 0) > 1000).length;
  const denseFarSchoolCells = cells.filter(
    (c) => c.pred !== 'Low' && (c.ind.dist_school ?? 0) > 1000
  ).length;
  const underservedCells = cells.filter(
    (c) =>
      c.pred !== 'Low' &&
      ((c.ind.dist_school ?? 0) > 1000 || (c.ind.dist_health ?? 0) > 1000)
  ).length;
  const developmentCells = cells.filter(
    (c) => c.change?.type === 'new_development' || c.change?.type === 'intensified'
  ).length;
  const highIntensityNoGreenCells = high.filter(
    (c) => (c.ind.green_share ?? 0) === 0 && (c.ind.ndvi_mean === null || c.ind.ndvi_mean < 0.2)
  ).length;
  const informalPatternCells = cells.filter(
    (c) => c.pred !== 'Low' && (c.ind.small_bld_share ?? 0) > 0.5 && (c.ind.mean_nn_dist ?? 999) < 6
  ).length;
  const missingBuildingsFlagCells = cells.filter((c) =>
    c.flags.includes('possible_missing_buildings')
  ).length;
  const lowConfidenceCells = cells.filter((c) => c.prob < 0.5).length;

  const urgentSectors = new Set<NormSectorId>();
  const priorityAlertsAr: string[] = [];
  const priorityAlertsFr: string[] = [];
  const spatialImbalanceNotesAr: string[] = [];
  const spatialImbalanceNotesFr: string[] = [];

  if (denseFarSchoolCells > 0) {
    urgentSectors.add('enseignement');
    priorityAlertsAr.push(
      `عجز إشعاع تربوي: ${denseFarSchoolCells} خلايا سكنية متوسطة/عالية الكثافة تبعد >1 كم عن أقرب مدرسة.`
    );
    priorityAlertsFr.push(
      `Déficit d’accessibilité scolaire : ${denseFarSchoolCells} cellules denses à >1 km d’une école.`
    );
  }
  if (highIntensityFarHealthCells > 0) {
    urgentSectors.add('sante');
    priorityAlertsAr.push(
      `أولوية صحية: ${highIntensityFarHealthCells} خلايا عالية الكثافة تبعد >1 كم عن مرفق صحي.`
    );
    priorityAlertsFr.push(
      `Priorité sanitaire : ${highIntensityFarHealthCells} cellules haute densité à >1 km d’un centre de santé.`
    );
  }
  if (highIntensityNoGreenCells > 0) {
    urgentSectors.add('voirie_espaces_verts');
    priorityAlertsAr.push(
      `نقص بيئي: ${highIntensityNoGreenCells} خلايا عالية الكثافة بلا مساحات خضراء.`
    );
    priorityAlertsFr.push(
      `Déficit végétal : ${highIntensityNoGreenCells} cellules denses sans espace vert cartographié.`
    );
  }
  if (informalPatternCells > 0) {
    urgentSectors.add('voirie_espaces_verts');
    priorityAlertsAr.push(
      `رصد نسيج متراص صغير البصمات في ${informalPatternCells} خلايا يستوجب أولوية التأهيل الشبكي والخدمات الجوارية.`
    );
    priorityAlertsFr.push(
      `Tissu dense à petites emprises (<50 m², <6 m) sur ${informalPatternCells} cellules : priorité de requalification.`
    );
  }

  // Spatial imbalance check (core density vs service concentration)
  if (high.length > 0 && low.length > 0) {
    const highSharePct = Math.round((high.length / Math.max(1, cells.length)) * 100);
    const lowSharePct = Math.round((low.length / Math.max(1, cells.length)) * 100);
    if (highSharePct >= 45 && underservedCells > 0) {
      spatialImbalanceNotesAr.push(
        `عدم توازن مكاني: تركز ${highSharePct}% من الخلايا في الكثافة العالية مقابل عجز خدماتي في ${underservedCells} خلية.`
      );
      spatialImbalanceNotesFr.push(
        `Déséquilibre spatial : ${highSharePct}% de cellules en haute intensité avec ${underservedCells} cellules sous-desservies.`
      );
    } else if (lowSharePct >= 60 && high.length > 0) {
      spatialImbalanceNotesAr.push(
        `تشتت عمراني: ${lowSharePct}% خلايا منخفضة الكثافة مقابل جيوب مركّزة (${high.length} خلايا عالية الكثافة).`
      );
      spatialImbalanceNotesFr.push(
        `Étalement urbain : ${lowSharePct}% de cellules faible densité face à ${high.length} pôles denses.`
      );
    }
  }
  if ((s.green_share?.mean ?? 0) * 100 < 8) {
    spatialImbalanceNotesAr.push(
      `معدل التغطية الخضراء (${((s.green_share?.mean ?? 0) * 100).toFixed(1)}%) دون العتبة المرجعية الحضرية الموصى بها.`
    );
    spatialImbalanceNotesFr.push(
      `Couverture végétale moyenne (${((s.green_share?.mean ?? 0) * 100).toFixed(1)}%) insuffisante pour l’équilibre urbain.`
    );
  }

  const buildingDensityPerKm2 = Math.round(s.bld_density?.mean ?? 0);
  const meanCoverageRatioPct = Math.round((s.coverage_ratio?.mean ?? 0) * 1000) / 10;
  const meanFloorAreaRatio = Math.round((s.floor_area_ratio?.mean ?? 0) * 100) / 100;
  const roadDensityKmKm2 = Math.round((s.road_density?.mean ?? 0) * 10) / 10;
  const meanDistMajorRoadM = Math.round(s.dist_major_road?.mean ?? 0);
  const meanDistSchoolM = Math.round(s.dist_school?.mean ?? 0);
  const meanDistHealthM = Math.round(s.dist_health?.mean ?? 0);
  const greenCoverageMeanPct = Math.round((s.green_share?.mean ?? 0) * 1000) / 10;

  const coveredCells = cells.filter(
    (c) => (c.ind.dist_school ?? 5000) <= 1000 || (c.ind.dist_health ?? 5000) <= 1000
  ).length;
  const servicesCoveragePct = cells.length ? Math.round((coveredCells / cells.length) * 100) : 0;

  return {
    populationSpatialContextAr: `نطاق ${epic.areaKm2.toFixed(2)} كم² (${cells.length} خلية × ${epic.cellSize} م) — ${Math.round(epic.classShares.High * 100)}% نسيج عالي الكثافة، ${epic.quality.buildings.kept.toLocaleString()} بناية نظيفة بعد الدمج.`,
    populationSpatialContextFr: `Territoire ${epic.areaKm2.toFixed(2)} km² (${cells.length} cellules × ${epic.cellSize} m) — ${Math.round(epic.classShares.High * 100)}% haute densité, ${epic.quality.buildings.kept.toLocaleString()} bâtiments nettoyés.`,
    buildingDensityPerKm2,
    meanCoverageRatioPct,
    meanFloorAreaRatio,
    builtUpIntensityShares: epic.classShares,
    roadDensityKmKm2,
    meanDistMajorRoadM,
    meanDistSchoolM,
    meanDistHealthM,
    servicesCoveragePct,
    greenCoverageMeanPct,
    highIntensityCells: high.length,
    mediumIntensityCells: medium.length,
    lowIntensityCells: low.length,
    underservedCells,
    developmentCells,
    highIntensityFarHealthCells,
    denseFarSchoolCells,
    highIntensityNoGreenCells,
    informalPatternCells,
    missingBuildingsFlagCells,
    lowConfidenceCells,
    spatialImbalanceNotesAr,
    spatialImbalanceNotesFr,
    priorityAlertsAr,
    priorityAlertsFr,
    urgentSectors: Array.from(urgentSectors),
  };
}

/**
 * Quantile-break thematic classification and dynamic legend builder for EPIC GeoAI Map View.
 */
export function computeThematicClassification(
  cells: EpicAnalysisCell[],
  mode: EpicThematicMode,
  indicatorKey: EpicIndicatorKey,
  language: 'ar' | 'fr' | 'en' = 'ar',
  classification: { method: ClassificationMethod; customBreaks?: number[] } = { method: 'quantile' }
): EpicThematicClassification {
  const cellColors: Record<string, string> = {};

  if (mode === 'class') {
    const counts = { High: 0, Medium: 0, Low: 0 };
    for (const c of cells) {
      counts[c.pred]++;
      cellColors[c.id] = EPIC_CLASS_COLORS[c.pred];
    }
    return {
      mode,
      titleAr: 'شدة التعمير المصنفة (Random Forest)',
      titleFr: 'Intensité bâtie classifiée (Random Forest)',
      breaks: [],
      cellColors,
      legend: [
        { label: language === 'ar' ? 'كثافة عالية (High)' : 'Haute (High)', color: EPIC_CLASS_COLORS.High, count: counts.High },
        { label: language === 'ar' ? 'كثافة متوسطة (Medium)' : 'Moyenne (Medium)', color: EPIC_CLASS_COLORS.Medium, count: counts.Medium },
        { label: language === 'ar' ? 'كثافة منخفضة (Low)' : 'Faible (Low)', color: EPIC_CLASS_COLORS.Low, count: counts.Low },
      ],
    };
  }

  if (mode === 'confidence') {
    let hi = 0;
    let mid = 0;
    let lo = 0;
    for (const c of cells) {
      if (c.prob >= 0.75) {
        hi++;
        cellColors[c.id] = '#0f766e';
      } else if (c.prob >= 0.5) {
        mid++;
        cellColors[c.id] = '#2563eb';
      } else {
        lo++;
        cellColors[c.id] = '#dc2626';
      }
    }
    return {
      mode,
      titleAr: 'ثقة التنبؤ للنموذج (Model Confidence)',
      titleFr: 'Confiance de prédiction du modèle',
      breaks: [0.5, 0.75],
      cellColors,
      legend: [
        { label: '≥ 75%', color: '#0f766e', count: hi },
        { label: '50% – 75%', color: '#2563eb', count: mid },
        { label: '< 50% (مراجعة)', color: '#dc2626', count: lo },
      ],
    };
  }

  if (mode === 'change') {
    const counts = { new_development: 0, intensified: 0, declined: 0, stable: 0 };
    const palette = {
      new_development: '#7c3aed',
      intensified: '#dc2626',
      declined: '#0284c7',
      stable: '#94a3b8',
    };
    for (const c of cells) {
      const t = c.change?.type || 'stable';
      counts[t]++;
      cellColors[c.id] = palette[t];
    }
    return {
      mode,
      titleAr: 'خريطة كشف التغير العمراني (Change Detection)',
      titleFr: 'Détection de changement urbain',
      breaks: [],
      cellColors,
      legend: [
        { label: language === 'ar' ? 'توسع عمراني جديد' : 'Nouveau développement', color: palette.new_development, count: counts.new_development },
        { label: language === 'ar' ? 'تكثيف عمراني' : 'Intensification', color: palette.intensified, count: counts.intensified },
        { label: language === 'ar' ? 'تراجع' : 'Déclin', color: palette.declined, count: counts.declined },
        { label: language === 'ar' ? 'مستقر' : 'Stable', color: palette.stable, count: counts.stable },
      ],
    };
  }

  if (mode === 'labels') {
    let hi = 0;
    let mid = 0;
    let lo = 0;
    let un = 0;
    for (const c of cells) {
      const lbl = c.manualLabel || c.seedLabel;
      if (lbl === 'High') {
        hi++;
        cellColors[c.id] = '#991b1b';
      } else if (lbl === 'Medium') {
        mid++;
        cellColors[c.id] = '#b45309';
      } else if (lbl === 'Low') {
        lo++;
        cellColors[c.id] = '#166534';
      } else {
        un++;
        cellColors[c.id] = '#cbd5e1';
      }
    }
    return {
      mode,
      titleAr: 'خلايا التدريب والبذور اليدوية',
      titleFr: 'Cellules labellisées (graines + manuel)',
      breaks: [],
      cellColors,
      legend: [
        { label: 'High', color: '#991b1b', count: hi },
        { label: 'Medium', color: '#b45309', count: mid },
        { label: 'Low', color: '#166534', count: lo },
        { label: language === 'ar' ? 'غير مصنف' : 'Non labellisé', color: '#cbd5e1', count: un },
      ],
    };
  }

  // Numeric indicator quantile choropleth
  const def = EPIC_INDICATORS.find((d) => d.key === indicatorKey);
  const ramp: string[] =
    indicatorKey === 'green_share' || indicatorKey === 'water_share' || indicatorKey === 'ndvi_mean'
      ? ['#ecfdf5', '#a7f3d0', '#34d399', '#059669', '#065f46']
      : def?.group === 'road' || def?.group === 'service'
      ? ['#f5f3ff', '#ddd6fe', '#a78bfa', '#7c3aed', '#4c1d95']
      : indicatorKey === 'ndbi_mean' || indicatorKey === 'floor_area_ratio'
      ? ['#fff7ed', '#fed7aa', '#fb923c', '#ea580c', '#9a3412']
      : ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];

  const validVals = cells
    .map((c) => c.ind[indicatorKey])
    .filter((v): v is number => v !== null && isFinite(v))
    .sort((a, b) => a - b);

  if (validVals.length === 0) {
    for (const c of cells) cellColors[c.id] = '#cbd5e1';
    return {
      mode,
      indicatorKey,
      titleAr: def?.labelAr || indicatorKey,
      titleFr: def?.labelFr || indicatorKey,
      breaks: [],
      cellColors,
      legend: [
        {
          label: language === 'ar' ? 'غير متوفر / غير مرصود (Null)' : 'Non disponible (Null)',
          color: '#cbd5e1',
          count: cells.length,
          min: null,
          max: null,
        },
      ],
    };
  }

  const minV = validVals[0];
  const maxV = validVals[validVals.length - 1];
  const breaks: number[] = maxV > minV ? computeBreaks(validVals, classification.method, 5, classification.customBreaks) : [];
  while (breaks.length < 4 && maxV > minV) breaks.push(maxV);

  const fmt = (v: number) => {
    if (def?.pct) return `${(v * 100).toFixed(1)}%`;
    if (Math.abs(v) >= 100) return Math.round(v).toLocaleString();
    return v.toFixed(2);
  };

  const binCounts = [0, 0, 0, 0, 0];
  let nullCount = 0;

  for (const c of cells) {
    const raw = c.ind[indicatorKey];
    if (raw === null || !isFinite(raw)) {
      cellColors[c.id] = '#cbd5e1';
      nullCount++;
      continue;
    }
    if (maxV === minV) {
      cellColors[c.id] = ramp[2];
      binCounts[2]++;
      continue;
    }
    let bin = 0;
    while (bin < breaks.length && raw > breaks[bin]) bin++;
    const safeBin = Math.min(4, bin);
    cellColors[c.id] = ramp[safeBin];
    binCounts[safeBin]++;
  }

  const legend: EpicThematicLegendItem[] = [];
  if (maxV === minV) {
    legend.push({
      label: `${fmt(minV)} ${def?.unit && !def.pct ? def.unit : ''}`.trim(),
      color: ramp[2],
      count: binCounts[2],
      min: minV,
      max: maxV,
    });
  } else {
    const edges = [minV, ...breaks, maxV];
    for (let b = 0; b < 5; b++) {
      const lo = edges[b];
      const hi = edges[b + 1];
      legend.push({
        label: `${fmt(lo)} – ${fmt(hi)}`,
        color: ramp[b],
        count: binCounts[b],
        min: lo,
        max: hi,
      });
    }
  }

  if (nullCount > 0) {
    legend.push({
      label: 'Null / غير مرصود',
      color: '#cbd5e1',
      count: nullCount,
      min: null,
      max: null,
    });
  }

  return {
    mode,
    indicatorKey,
    titleAr: def?.labelAr || indicatorKey,
    titleFr: def?.labelFr || indicatorKey,
    breaks,
    legend,
    cellColors,
    method: classification.method,
  };
}

/**
 * Structured explicit handoff snapshot pushed ONLY after EPIC Urban Analysis runs
 * into Programmation Urbaine (separating spatial analysis from normative programming).
 */
export function buildEpicToProgrammingHandoff(params: {
  study: UrbanStudy;
  epic: EpicAnalysisResult;
  diagnosis: UrbanDiagnosisSummary;
  completenessScorePct: number;
  rawDataCount: number;
}): EpicToProgrammingHandoff {
  const { study, epic, diagnosis, completenessScorePct, rawDataCount } = params;
  return {
    studyId: study.id,
    studyTitle: study.title,
    transferredAt: new Date().toISOString(),
    areaKm2: Number(epic.areaKm2.toFixed(3)),
    cellSizeM: epic.cellSize,
    cellsCount: epic.cells.length,
    sourceMode: epic.sourceMode,
    completenessScorePct,
    rawDataCount,
    cleanBuildingsCount: epic.quality.buildings.kept,
    cleanRoadsCount: epic.quality.roads.kept,
    amenitiesCount: epic.amenities.length,
    urbanDiagnosis: diagnosis,
    recommendedSectorPriorities: diagnosis.urgentSectors,
    programmingNotesAr: `مخرجات تشخيص EPIC (${epic.cells.length} خلية × ${epic.cellSize}م): تغطية الخدمات ${diagnosis.servicesCoveragePct}%، عجز تربوي في ${diagnosis.denseFarSchoolCells} خلايا، عجز صحي في ${diagnosis.highIntensityFarHealthCells} خلايا، ونقص خضرة في ${diagnosis.highIntensityNoGreenCells} خلايا.`,
    programmingNotesFr: `Diagnostic EPIC (${epic.cells.length} cell. × ${epic.cellSize} m) : desserte ${diagnosis.servicesCoveragePct}%, ${diagnosis.denseFarSchoolCells} cell. école >1 km, ${diagnosis.highIntensityFarHealthCells} cell. santé >1 km.`,
  };
}

// ==========================================
// EXPORT HELPERS (GeoJSON / CSV / Metrics JSON)
// ==========================================

function cellExportProps(epic: EpicAnalysisResult, c: EpicAnalysisCell) {
  const p: Record<string, string | number | null> = {
    cell_id: c.id,
    cell_size_m: epic.cellSize,
    area_m2: Math.round(c.area),
    intensity: c.pred,
    confidence: Number(c.prob.toFixed(3)),
    p_low: Number(c.probs[0].toFixed(3)),
    p_medium: Number(c.probs[1].toFixed(3)),
    p_high: Number(c.probs[2].toFixed(3)),
    seed_label: c.seedLabel,
    manual_label: c.manualLabel,
    intensity_score: Number((c.score || 0).toFixed(4)),
  };
  for (const d of EPIC_INDICATORS) {
    const v = c.ind[d.key];
    p[d.key] = v === null ? null : Number(v.toFixed(5));
  }
  if (c.change) {
    p.change_type = c.change.type;
    p.intensity_before = c.change.from;
    p.d_bld_count = c.change.d_bld_count;
    p.d_builtup_area = Number(c.change.d_builtup_area.toFixed(1));
    p.d_coverage = Number(c.change.d_coverage.toFixed(5));
    p.d_road_length = Number(c.change.d_road_length.toFixed(1));
  }
  p.flags = c.flags.join(';') || null;
  return p;
}

export function buildEpicCellsGeoJson(epic: EpicAnalysisResult) {
  return {
    type: 'FeatureCollection',
    name: 'epic_geoai_cells',
    metadata: {
      generator: 'EPIC Lab GeoAI Engine',
      run_at: epic.runAt,
      aoi_km2: Number(epic.areaKm2.toFixed(3)),
      cell_size_m: epic.cellSize,
      source_mode: epic.sourceMode,
      crs: 'EPSG:4326',
    },
    features: epic.cells.map((c) => ({
      type: 'Feature',
      properties: cellExportProps(epic, c),
      geometry: {
        type: 'Polygon',
        coordinates: [c.clipped || c.polygon],
      },
    })),
  };
}

export function buildEpicBuildingsGeoJson(epic: EpicAnalysisResult) {
  return {
    type: 'FeatureCollection',
    name: 'epic_geoai_buildings_clean',
    features: epic.buildings.map((b) => ({
      type: 'Feature',
      properties: {
        source: b.properties.source,
        id: b.properties.osm_id || b.properties.ext_id || null,
        levels: b.properties.levels,
        area_m2: b._m ? Number(b._m.area.toFixed(1)) : null,
        cell_id: b._cell || null,
      },
      geometry: b.geometry,
    })),
  };
}

export function buildEpicCellsCsv(epic: EpicAnalysisResult): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = epic.cells.map((c) => {
    const cen = ringCentroid(c.clipped || c.polygon);
    return {
      lon: Number(cen[0].toFixed(6)),
      lat: Number(cen[1].toFixed(6)),
      ...cellExportProps(epic, c),
    };
  });
  const cols = rows.length ? Object.keys(rows[0]) : ['cell_id'];
  return [cols.join(',')]
    .concat(rows.map((r) => cols.map((k) => esc((r as Record<string, unknown>)[k])).join(',')))
    .join('\n');
}

export function buildEpicMetricsJson(epic: EpicAnalysisResult) {
  return {
    run_at: epic.runAt,
    source_mode: epic.sourceMode,
    aoi_km2: epic.areaKm2,
    cell_size_m: epic.cellSize,
    cells: epic.cells.length,
    labelled_cells: epic.model.labelled,
    manual_labels: epic.model.manual,
    label_counts: epic.model.labelCounts,
    model: {
      type: 'RandomForest',
      trees: EPIC_RF_CONFIG.trees,
      max_depth: EPIC_RF_CONFIG.maxDepth,
      features: epic.model.keys,
    },
    validation: epic.model.validation,
    feature_importance: epic.model.importance,
    quality: epic.quality,
    change: epic.change,
    spectral: epic.spectral,
    warnings: epic.warnings,
  };
}
