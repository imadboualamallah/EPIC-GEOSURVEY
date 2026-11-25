/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef } from 'react';
import {
  GisLayer,
  GisFeature,
  UrbanStudy,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import {
  analyzeDrawnUrbanZone,
  localMetersToLatLon,
  STUDY_ORIGIN_METERS,
  UrbanTypologyProfile,
} from '../../utils/urbanMath.ts';
import {
  computeSpatialEquipmentCoverage,
  parseImportedGisFile,
} from '../../utils/urbanEngine/index.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { msg } from '../../utils/validation.ts';
import {
  Layers,
  Eye,
  EyeOff,
  Upload,
  Download,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Compass,
  CircleDot,
  ShieldAlert,
  CheckCircle2,
  Plus,
  Edit,
  Trash2,
  Pentagon,
  Square,
  MousePointer,
  Eraser,
  Save,
  Map as MapIcon,
  Satellite,
  Grid,
  X,
  BarChart3,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface UrbanGisViewProps {
  layers: GisLayer[];
  studies: UrbanStudy[];
  selectedStudyId?: string;
  language: Language;
  onSaveLayer: (layer: GisLayer) => Promise<void> | void;
  onDeleteLayer: (id: string) => Promise<void> | void;
  onSaveStudy?: (study: UrbanStudy) => Promise<void> | void;
  onOpenEpicAnalysis?: () => void;
}

type DrawMode = 'pan' | 'polygon' | 'rectangle';
type BasemapMode = 'osm' | 'satellite' | 'topo_grid';

const TILE_SIZE = 256;

function lonLatToTileCoords(lon: number, lat: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileCoordsToLonLat(tx: number, ty: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lon };
}

export const UrbanGisView: React.FC<UrbanGisViewProps> = ({
  layers,
  studies,
  selectedStudyId,
  language,
  onSaveLayer,
  onDeleteLayer,
  onSaveStudy,
  onOpenEpicAnalysis,
}) => {
  const activeStudy = useMemo(
    () => studies.find((s) => s.id === selectedStudyId) || studies[0] || null,
    [studies, selectedStudyId]
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string>(
    layers.length > 0 ? layers[0].id : ''
  );

  // Map viewport state
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const [mouseCoords, setMouseCoords] = useState<{ x: number; y: number } | null>(null);
  const [basemap, setBasemap] = useState<BasemapMode>('osm');
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});

  // Drawing tools state
  const [drawMode, setDrawMode] = useState<DrawMode>('pan');
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const [rectStart, setRectStart] = useState<[number, number] | null>(null);
  const [hoverPoint, setHoverPoint] = useState<[number, number] | null>(null);
  const [analyzedPolygon, setAnalyzedPolygon] = useState<[number, number][] | null>(null);
  const [typology, setTypology] = useState<UrbanTypologyProfile>('mixed_pos');
  const [householdSize, setHouseholdSize] = useState<number>(5.0);

  // Buffer overlay
  const [showBuffer, setShowBuffer] = useState<boolean>(false);
  const [bufferDistance, setBufferDistance] = useState<number>(150);
  const [activeCrs, setActiveCrs] = useState<string>('EPSG:3055');

  // Layer CRUD modals
  const [isLayerModalOpen, setIsLayerModalOpen] = useState(false);
  const [editingLayer, setEditingLayer] = useState<GisLayer | null>(null);
  const [viewingLayer, setViewingLayer] = useState<GisLayer | null>(null);
  const [deletingLayer, setDeletingLayer] = useState<GisLayer | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [layerFormError, setLayerFormError] = useState('');
  const [gisBannerMsg, setGisBannerMsg] = useState<{ text: string; type: 'error' | 'info' } | null>(null);

  // Layer Form fields
  const [layerName, setLayerName] = useState('');
  const [layerType, setLayerType] = useState<GisLayer['type']>('vector_polygon');
  const [layerColor, setLayerColor] = useState('#2563eb');
  const [layerOpacity, setLayerOpacity] = useState(0.8);
  const [layerCrs, setLayerCrs] = useState('Voirol 1875 / Nord Algérie (EPSG:3055)');
  const [layerStudyId, setLayerStudyId] = useState(studies[0]?.id || '');
  const [layerDesc, setLayerDesc] = useState('');
  const [attachDrawnGeom, setAttachDrawnGeom] = useState(false);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) || layers[0];

  // Map projection window centered on Chéraga Ouest study origin [504250, 364750]
  const svgWidth = 760;
  const svgHeight = 480;
  const baseMetersSpanX = 1200; // 1.2 km viewport width at 1x zoom
  const baseMetersSpanY = (baseMetersSpanX * svgHeight) / svgWidth;

  const viewMinX = STUDY_ORIGIN_METERS.x - baseMetersSpanX / 2 / zoomLevel - panOffset.x;
  const viewMaxX = STUDY_ORIGIN_METERS.x + baseMetersSpanX / 2 / zoomLevel - panOffset.x;
  const viewMinY = STUDY_ORIGIN_METERS.y - baseMetersSpanY / 2 / zoomLevel - panOffset.y;
  const viewMaxY = STUDY_ORIGIN_METERS.y + baseMetersSpanY / 2 / zoomLevel - panOffset.y;

  const projectToSvg = (x: number, y: number) => {
    const px = ((x - viewMinX) / (viewMaxX - viewMinX)) * svgWidth;
    const py = svgHeight - ((y - viewMinY) / (viewMaxY - viewMinY)) * svgHeight;
    return { px, py };
  };

  const svgToMeters = (px: number, py: number): [number, number] => {
    const x = viewMinX + (px / svgWidth) * (viewMaxX - viewMinX);
    const y = viewMinY + ((svgHeight - py) / svgHeight) * (viewMaxY - viewMinY);
    return [Number(x.toFixed(2)), Number(y.toFixed(2))];
  };

  // Compute OSM/Esri basemap tiles covering current viewport
  const basemapTiles = useMemo(() => {
    if (basemap === 'topo_grid') return [];
    const tileZoom = zoomLevel >= 2 ? 17 : zoomLevel >= 1.25 ? 16 : 15;
    const topLeftLL = localMetersToLatLon(viewMinX, viewMaxY);
    const bottomRightLL = localMetersToLatLon(viewMaxX, viewMinY);

    const tlTile = lonLatToTileCoords(topLeftLL.lon, topLeftLL.lat, tileZoom);
    const brTile = lonLatToTileCoords(bottomRightLL.lon, bottomRightLL.lat, tileZoom);

    const minTX = Math.floor(tlTile.x);
    const maxTX = Math.floor(brTile.x);
    const minTY = Math.floor(tlTile.y);
    const maxTY = Math.floor(brTile.y);

    const tiles: { key: string; url: string; left: number; top: number; width: number; height: number }[] = [];
    // Cap tiles to prevent runaway grids at extreme zoom-out
    if ((maxTX - minTX + 1) * (maxTY - minTY + 1) > 36) return [];

    for (let tx = minTX; tx <= maxTX; tx++) {
      for (let ty = minTY; ty <= maxTY; ty++) {
        const nw = tileCoordsToLonLat(tx, ty, tileZoom);
        const se = tileCoordsToLonLat(tx + 1, ty + 1, tileZoom);
        // Convert corners back to viewport %
        const fracLeft = (nw.lon - topLeftLL.lon) / (bottomRightLL.lon - topLeftLL.lon);
        const fracRight = (se.lon - topLeftLL.lon) / (bottomRightLL.lon - topLeftLL.lon);
        const fracTop = (topLeftLL.lat - nw.lat) / (topLeftLL.lat - bottomRightLL.lat);
        const fracBottom = (topLeftLL.lat - se.lat) / (topLeftLL.lat - bottomRightLL.lat);

        const url =
          basemap === 'satellite'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tileZoom}/${ty}/${tx}`
            : `https://tile.openstreetmap.org/${tileZoom}/${tx}/${ty}.png`;

        tiles.push({
          key: `${basemap}-${tileZoom}-${tx}-${ty}`,
          url,
          left: fracLeft * 100,
          top: fracTop * 100,
          width: (fracRight - fracLeft) * 100,
          height: (fracBottom - fracTop) * 100,
        });
      }
    }
    return tiles;
  }, [basemap, zoomLevel, viewMinX, viewMaxX, viewMinY, viewMaxY]);

  // Extract visible GIS facilities & roads for spatial intersection analysis
  const visibleFacilityPointsNamed = useMemo<Array<{ name: string; coords: [number, number] }>>(() => {
    const pts: Array<{ name: string; coords: [number, number] }> = [];
    layers
      .filter((l) => l.visible && l.type === 'vector_point')
      .forEach((l) => {
        l.features.forEach((f) => {
          if (Array.isArray(f.coordinates) && typeof f.coordinates[0] === 'number') {
            pts.push({ name: f.name, coords: [f.coordinates[0], f.coordinates[1]] });
          }
        });
      });
    return pts;
  }, [layers]);

  const visibleFacilityPoints = useMemo<[number, number][]>(
    () => visibleFacilityPointsNamed.map((p) => p.coords),
    [visibleFacilityPointsNamed]
  );

  const visibleRoadSegments = useMemo<[number, number][][]>(() => {
    const lines: [number, number][][] = [];
    layers
      .filter((l) => l.visible && l.type === 'vector_line')
      .forEach((l) => {
        l.features.forEach((f) => {
          if (Array.isArray(f.coordinates) && Array.isArray(f.coordinates[0])) {
            lines.push(f.coordinates as [number, number][]);
          }
        });
      });
    return lines;
  }, [layers]);

  // Fallback default polygon for immediate analysis if user hasn't drawn one yet
  const activeStudyPolygon = useMemo<[number, number][] | null>(() => {
    if (analyzedPolygon && analyzedPolygon.length >= 3) return analyzedPolygon;
    const polyLayer = layers.find((l) => l.visible && l.type === 'vector_polygon' && l.features.length > 0);
    if (!polyLayer) return null;
    const coords = polyLayer.features[0].coordinates;
    if (Array.isArray(coords) && coords.length >= 3) {
      return Array.isArray(coords[0]?.[0]) ? coords[0] : coords;
    }
    return null;
  }, [analyzedPolygon, layers]);

  const urbanAnalysis = useMemo(() => {
    if (!activeStudyPolygon || activeStudyPolygon.length < 3) return null;
    return analyzeDrawnUrbanZone(activeStudyPolygon, {
      typology,
      householdSize,
      facilityPoints: visibleFacilityPoints,
      roadSegments: visibleRoadSegments,
    });
  }, [activeStudyPolygon, typology, householdSize, visibleFacilityPoints, visibleRoadSegments]);

  const spatialCoverage = useMemo(
    () =>
      computeSpatialEquipmentCoverage({
        studyPolygon: activeStudyPolygon,
        facilityPoints: visibleFacilityPointsNamed,
        roadSegments: visibleRoadSegments,
        radiusM: bufferDistance || 400,
        totalPopulation: activeStudy?.targetPopulation || urbanAnalysis?.estimatedPopulation || 5000,
      }),
    [activeStudyPolygon, visibleFacilityPointsNamed, visibleRoadSegments, bufferDistance, activeStudy?.targetPopulation, urbanAnalysis?.estimatedPopulation]
  );

  const getPointerMeters = (e: React.MouseEvent<SVGSVGElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * svgWidth;
    const py = ((e.clientY - rect.top) / rect.height) * svgHeight;
    return svgToMeters(px, py);
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = getPointerMeters(e);

    if (drawMode === 'pan') {
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, origX: panOffset.x, origY: panOffset.y };
      return;
    }

    if (drawMode === 'rectangle') {
      if (!rectStart) {
        setRectStart(pt);
        setHoverPoint(pt);
      } else {
        const minX = Math.min(rectStart[0], pt[0]);
        const maxX = Math.max(rectStart[0], pt[0]);
        const minY = Math.min(rectStart[1], pt[1]);
        const maxY = Math.max(rectStart[1], pt[1]);
        if (Math.abs(maxX - minX) >= 5 && Math.abs(maxY - minY) >= 5) {
          const rectPoly: [number, number][] = [
            [minX, maxY],
            [maxX, maxY],
            [maxX, minY],
            [minX, minY],
            [minX, maxY],
          ];
          setAnalyzedPolygon(rectPoly);
          setRectStart(null);
          setHoverPoint(null);
          setDrawMode('pan');
        }
      }
      return;
    }

    if (drawMode === 'polygon') {
      setDraftPoints((prev) => [...prev, pt]);
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = getPointerMeters(e);
    setMouseCoords({ x: Math.round(pt[0]), y: Math.round(pt[1]) });

    if (drawMode === 'pan' && isPanning && panStartRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const dxPx = e.clientX - panStartRef.current.x;
      const dyPx = e.clientY - panStartRef.current.y;
      const dxM = (dxPx / rect.width) * (viewMaxX - viewMinX);
      const dyM = -(dyPx / rect.height) * (viewMaxY - viewMinY);
      setPanOffset({
        x: panStartRef.current.origX + dxM,
        y: panStartRef.current.origY + dyM,
      });
    } else if (drawMode === 'polygon' || drawMode === 'rectangle') {
      setHoverPoint(pt);
    }
  };

  const handleSvgMouseUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const handleFinishPolygon = () => {
    if (draftPoints.length < 3) {
      setGisBannerMsg({
        text: msg(
          language,
          'يجب تحديد 3 نقاط على الأقل لإغلاق المضلع الهندسي.',
          'Au moins 3 sommets sont requis pour fermer le polygone.'
        ),
        type: 'error',
      });
      return;
    }
    const closed: [number, number][] = [...draftPoints, draftPoints[0]];
    setAnalyzedPolygon(closed);
    setDraftPoints([]);
    setHoverPoint(null);
    setDrawMode('pan');
    setGisBannerMsg(null);
  };

  const handleClearDrawing = () => {
    setDraftPoints([]);
    setRectStart(null);
    setHoverPoint(null);
    setAnalyzedPolygon(null);
    setGisBannerMsg(null);
  };

  // Open Layer Modals
  const openCreateLayerModal = (fromDrawn = false) => {
    setEditingLayer(null);
    setLayerFormError('');
    setLayerName(
      fromDrawn
        ? msg(language, 'نطاق التحليل العمراني المرسوم', 'Zone d’analyse dessinée', 'Drawn Urban Analysis Zone')
        : ''
    );
    setLayerType('vector_polygon');
    setLayerColor('#059669');
    setLayerOpacity(0.8);
    setLayerCrs('Voirol 1875 / Nord Algérie (EPSG:3055)');
    setLayerStudyId(studies[0]?.id || '');
    setLayerDesc(
      fromDrawn && urbanAnalysis
        ? `${urbanAnalysis.areaHa} هكتار — ${urbanAnalysis.estimatedDwellings} سكن متوقع`
        : ''
    );
    setAttachDrawnGeom(fromDrawn && !!analyzedPolygon);
    setIsLayerModalOpen(true);
  };

  const openEditLayerModal = (layer: GisLayer) => {
    setEditingLayer(layer);
    setLayerFormError('');
    setLayerName(layer.name);
    setLayerType(layer.type);
    setLayerColor(layer.color);
    setLayerOpacity(layer.opacity);
    setLayerCrs(layer.crs);
    setLayerStudyId(layer.studyId || studies[0]?.id || '');
    setLayerDesc(layer.description || '');
    setAttachDrawnGeom(false);
    setIsLayerModalOpen(true);
  };

  const handleLayerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!layerName.trim()) {
      setLayerFormError(msg(language, 'اسم الطبقة مطلوب.', 'Le nom de la couche est requis.', 'Layer name is required.'));
      return;
    }
    setLayerFormError('');
    setIsSaving(true);
    try {
      let features: GisFeature[] = editingLayer?.features || [];
      if (!editingLayer && attachDrawnGeom && analyzedPolygon && urbanAnalysis) {
        features = [
          {
            id: `feat-${Date.now()}`,
            name: layerName.trim(),
            category: 'zone_etude',
            areaM2: urbanAnalysis.areaM2,
            lengthM: urbanAnalysis.perimeterM,
            properties: {
              ces: urbanAnalysis.ces,
              cos: urbanAnalysis.cos,
              estimatedDwellings: urbanAnalysis.estimatedDwellings,
              estimatedPopulation: urbanAnalysis.estimatedPopulation,
            },
            coordinates: analyzedPolygon,
          },
        ];
      } else if (!editingLayer && features.length === 0) {
        // Create default bounding zone centered in viewport if manual layer created
        const cx = STUDY_ORIGIN_METERS.x - panOffset.x;
        const cy = STUDY_ORIGIN_METERS.y - panOffset.y;
        const coords =
          layerType === 'vector_point'
            ? [cx, cy]
            : layerType === 'vector_line'
            ? [
                [cx - 120, cy],
                [cx + 120, cy],
              ]
            : [
                [cx - 120, cy + 90],
                [cx + 120, cy + 90],
                [cx + 120, cy - 90],
                [cx - 120, cy - 90],
                [cx - 120, cy + 90],
              ];
        features = [
          {
            id: `feat-${Date.now()}`,
            name: layerName.trim(),
            category: 'custom',
            areaM2: layerType === 'vector_polygon' ? 43200 : undefined,
            lengthM: layerType === 'vector_line' ? 240 : undefined,
            properties: {},
            coordinates: coords,
          },
        ];
      }

      const saved: GisLayer = {
        id: editingLayer?.id || `layer-${Date.now()}`,
        studyId: layerStudyId || undefined,
        name: layerName.trim(),
        type: layerType,
        color: layerColor,
        visible: editingLayer ? editingLayer.visible : true,
        opacity: Number(layerOpacity) || 0.8,
        featuresCount: features.length,
        crs: layerCrs,
        features,
        description: layerDesc.trim() || undefined,
      };
      await onSaveLayer(saved);
      setSelectedLayerId(saved.id);
      setIsLayerModalOpen(false);
    } catch {
      setLayerFormError(msg(language, 'حدث خطأ أثناء حفظ الطبقة.', 'Erreur lors de la sauvegarde.', 'Save error.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDeleteLayer = async () => {
    if (!deletingLayer) return;
    setIsSaving(true);
    try {
      await onDeleteLayer(deletingLayer.id);
      if (selectedLayerId === deletingLayer.id) {
        setSelectedLayerId(layers.find((l) => l.id !== deletingLayer.id)?.id || '');
      }
      setDeletingLayer(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleVisibility = async (layer: GisLayer) => {
    await onSaveLayer({ ...layer, visible: !layer.visible });
  };

  // Export GeoJSON (either drawn zone or selected layer)
  const handleExportGeoJson = (exportDrawn = false) => {
    if (exportDrawn && analyzedPolygon && urbanAnalysis) {
      const geojson = {
        type: 'FeatureCollection',
        name: 'Zone_Analyse_Urbaine_EPIC_Lab',
        features: [
          {
            type: 'Feature',
            properties: {
              areaM2: urbanAnalysis.areaM2,
              areaHa: urbanAnalysis.areaHa,
              perimeterM: urbanAnalysis.perimeterM,
              ces: urbanAnalysis.ces,
              cos: urbanAnalysis.cos,
              estimatedDwellings: urbanAnalysis.estimatedDwellings,
              estimatedPopulation: urbanAnalysis.estimatedPopulation,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [analyzedPolygon],
            },
          },
        ],
      };
      const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Analyse_Urbaine_${new Date().toISOString().split('T')[0]}.geojson`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    if (!selectedLayer || !selectedLayer.features) return;
    const geojson = {
      type: 'FeatureCollection',
      name: selectedLayer.name,
      crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::3055` } },
      features: selectedLayer.features.map((f) => ({
        type: 'Feature',
        id: f.id,
        properties: { name: f.name, category: f.category, areaM2: f.areaM2, lengthM: f.lengthM, ...f.properties },
        geometry: {
          type:
            selectedLayer.type === 'vector_polygon'
              ? 'Polygon'
              : selectedLayer.type === 'vector_line'
              ? 'LineString'
              : 'Point',
          coordinates: f.coordinates,
        },
      })),
    };
    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedLayer.name.replace(/\s+/g, '_')}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Multi-format GIS import (GeoJSON, CSV X/Y or Lon/Lat, KML)
  const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const content = (e.target?.result as string) || '';
        const newLayer = parseImportedGisFile(file.name, content, activeStudy?.id || studies[0]?.id);
        await onSaveLayer(newLayer);
        setSelectedLayerId(newLayer.id);
        setGisBannerMsg(null);
      } catch (err: any) {
        setGisBannerMsg({
          text:
            err?.message ||
            msg(language, 'ملف غير صالح (استخدم GeoJSON أو CSV بإحداثيات X,Y أو KML).', 'Fichier SIG invalide (GeoJSON, CSV X/Y ou KML).', 'Invalid GIS file.'),
          type: 'error',
        });
      }
    };
    reader.readAsText(file);
  };

  // Preview rectangle while drawing
  const previewRectPoints = useMemo<[number, number][] | null>(() => {
    if (drawMode !== 'rectangle' || !rectStart || !hoverPoint) return null;
    const minX = Math.min(rectStart[0], hoverPoint[0]);
    const maxX = Math.max(rectStart[0], hoverPoint[0]);
    const minY = Math.min(rectStart[1], hoverPoint[1]);
    const maxY = Math.max(rectStart[1], hoverPoint[1]);
    return [
      [minX, maxY],
      [maxX, maxY],
      [maxX, minY],
      [minX, minY],
      [minX, maxY],
    ];
  }, [drawMode, rectStart, hoverPoint]);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center font-bold shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {msg(language, 'التحليل العمراني ونظم المعلومات الجغرافية (SIG & GIS)', 'Analyse Spatiale & SIG', 'Urban Analysis & GIS')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(
                language,
                'خريطة أساس تفاعلية مع أدوات رسم المضلعات والمستطيلات وحساب مؤشرات التعمير',
                'Fond de carte interactif, dessin de polygones/rectangles et indicateurs d’urbanisme',
                'Interactive basemap, polygon/rectangle drawing and urban planning indicators'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeCrs}
            onChange={(e) => setActiveCrs(e.target.value)}
            className="text-xs font-semibold bg-slate-50 border border-slate-200 text-slate-700 rounded-xl px-3 py-2 outline-none"
          >
            <option value="EPSG:3055">Voirol 1875 / Nord Algérie (EPSG:3055)</option>
            <option value="EPSG:3056">Voirol 1875 / Sud Algérie (EPSG:3056)</option>
            <option value="EPSG:32631">WGS 84 / UTM Zone 31N (EPSG:32631)</option>
            <option value="EPSG:4326">WGS 84 / Geographic (EPSG:4326)</option>
          </select>

          {onOpenEpicAnalysis && (
            <button
              type="button"
              onClick={onOpenEpicAnalysis}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all shadow-2xs whitespace-nowrap"
            >
              <span>{msg(language, 'فتح محرك EPIC Urban Analysis', 'Ouvrir EPIC Urban Analysis')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openCreateLayerModal(false)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold rounded-xl transition-all shadow-2xs"
          >
            <Plus className="w-4 h-4 text-blue-600" />
            <span>{msg(language, 'طبقة جديدة', 'Nouvelle Couche', 'New Layer')}</span>
          </button>

          <label className="flex items-center gap-2 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer transition-all shadow-xs">
            <Upload className="w-4 h-4" />
            <span>{msg(language, 'استيراد GeoJSON / CSV / KML', 'Importer GeoJSON / CSV / KML', 'Import GIS')}</span>
            <input type="file" accept=".geojson,.json,.csv,.kml,.txt" onChange={handleFileImport} className="hidden" />
          </label>
        </div>
      </div>

      {gisBannerMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{gisBannerMsg.text}</span>
          </div>
          <button onClick={() => setGisBannerMsg(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Grid: Layers Manager (1 col) + Map Canvas (2 cols) + Urban Analysis (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Layer Manager Panel */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>{msg(language, 'الطبقات المكانية', 'Couches SIG', 'GIS Layers')}</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full font-bold">
                {layers.length}
              </span>
            </div>

            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {layers.map((layer) => {
                const isSelected = layer.id === selectedLayerId;
                return (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedLayerId(layer.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleVisibility(layer);
                          }}
                          className="p-1 text-slate-400 hover:text-blue-600 rounded shrink-0"
                          title={layer.visible ? 'إخفاء' : 'إظهار'}
                        >
                          {layer.visible ? (
                            <Eye className="w-4 h-4 text-blue-600" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-slate-300" />
                          )}
                        </button>

                        <span
                          className="w-3 h-3 rounded border border-slate-300 shrink-0"
                          style={{ backgroundColor: layer.color }}
                        />

                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{layer.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {layer.type.replace('vector_', '')} &bull; {layer.featuresCount}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setViewingLayer(layer)}
                          className="p-1 text-slate-400 hover:text-slate-800 rounded"
                          title={msg(language, 'معاينة', 'Détails', 'Details')}
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditLayerModal(layer)}
                          className="p-1 text-slate-400 hover:text-blue-600 rounded"
                          title={msg(language, 'تعديل', 'Modifier', 'Edit')}
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingLayer(layer)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          title={msg(language, 'حذف', 'Supprimer', 'Delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Drawing & Spatial Help */}
          <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-4 text-xs space-y-2 text-blue-950">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{msg(language, 'دليل الرسم والتحليل المكاني', 'Guide de dessin SIG', 'Drawing Guide')}</span>
            </div>
            <p className="text-[11px] text-blue-900/80 leading-relaxed">
              {msg(
                language,
                'اختر "رسم مستطيل" (نقرتان متقابلتان) أو "رسم مضلع" (انقر لتحديد الرؤوس ثم إنهاء المضلع) على خريطة الأساس لحساب المساحة ومعاملات COS/CES واحتياجات التجهيزات فوراً.',
                'Sélectionnez Rectangle (2 clics) ou Polygone (clics puis Terminer) sur le fond de carte pour calculer instantanément surface, COS/CES et besoins en équipements.'
              )}
            </p>
          </div>
        </div>

        {/* Interactive Basemap & Drawing Canvas (2 cols) */}
        <div className="lg:col-span-2 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
            {/* Drawing + Basemap Toolbar */}
            <div className="p-3 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              {/* Drawing Mode Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDrawMode('pan');
                    setRectStart(null);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    drawMode === 'pan'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <MousePointer className="w-3.5 h-3.5" />
                  <span>{msg(language, 'تحريك', 'Naviguer', 'Pan')}</span>
                </button>

                <button
                  type="button"
                  data-testid="draw-polygon-btn"
                  onClick={() => {
                    setDrawMode('polygon');
                    setRectStart(null);
                    setDraftPoints([]);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    drawMode === 'polygon'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <Pentagon className="w-3.5 h-3.5" />
                  <span>{msg(language, 'رسم مضلع', 'Polygone', 'Polygon')}</span>
                </button>

                <button
                  type="button"
                  data-testid="draw-rect-btn"
                  onClick={() => {
                    setDrawMode('rectangle');
                    setDraftPoints([]);
                    setRectStart(null);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    drawMode === 'rectangle'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{msg(language, 'رسم مستطيل', 'Rectangle', 'Rectangle')}</span>
                </button>

                {drawMode === 'polygon' && draftPoints.length >= 3 && (
                  <button
                    type="button"
                    data-testid="finish-polygon-btn"
                    onClick={handleFinishPolygon}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{msg(language, 'إنهاء المضلع', 'Terminer', 'Finish')}</span>
                  </button>
                )}

                {(analyzedPolygon || draftPoints.length > 0 || rectStart) && (
                  <button
                    type="button"
                    onClick={handleClearDrawing}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-rose-200 text-rose-600 hover:bg-rose-50"
                    title={msg(language, 'مسح الرسم', 'Effacer', 'Clear')}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Basemap Switcher + Zoom */}
              <div className="flex items-center gap-1.5">
                <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setBasemap('osm')}
                    className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 ${
                      basemap === 'osm' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title="OpenStreetMap"
                  >
                    <MapIcon className="w-3 h-3" />
                    <span>OSM</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBasemap('satellite')}
                    className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 ${
                      basemap === 'satellite' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title="Satellite"
                  >
                    <Satellite className="w-3 h-3" />
                    <span>SAT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBasemap('topo_grid')}
                    className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 ${
                      basemap === 'topo_grid' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title="Grille Topo"
                  >
                    <Grid className="w-3 h-3" />
                    <span>GRID</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(z + 0.25, 3))}
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(z - 0.25, 0.5))}
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomLevel(1);
                    setPanOffset({ x: 0, y: 0 });
                  }}
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100"
                  title="إعادة الضبط"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Map Viewport: Real Basemap Tiles + Vector Overlay + Drawing SVG */}
            <div
              className={`relative w-full h-[480px] overflow-hidden select-none ${
                basemap === 'topo_grid' ? 'bg-slate-900' : 'bg-slate-200'
              } ${drawMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
            >
              {/* Underlying Slippy Basemap Tile Layer */}
              {basemap !== 'topo_grid' && (
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  {basemapTiles.map((tile) =>
                    failedTiles[tile.key] ? null : (
                      <img
                        key={tile.key}
                        src={tile.url}
                        alt=""
                        loading="eager"
                        onError={() => setFailedTiles((prev) => ({ ...prev, [tile.key]: true }))}
                        style={{
                          position: 'absolute',
                          left: `${tile.left}%`,
                          top: `${tile.top}%`,
                          width: `${tile.width}%`,
                          height: `${tile.height}%`,
                          objectFit: 'fill',
                          opacity: basemap === 'satellite' ? 0.92 : 0.88,
                        }}
                      />
                    )
                  )}
                </div>
              )}

              {/* Vector GIS & Interactive Drawing SVG */}
              <svg
                data-testid="gis-map-svg"
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                preserveAspectRatio="none"
                className="relative z-10 w-full h-full"
                onMouseDown={handleSvgMouseDown}
                onMouseMove={handleSvgMouseMove}
                onMouseUp={handleSvgMouseUp}
                onMouseLeave={() => {
                  setMouseCoords(null);
                  setHoverPoint(null);
                  handleSvgMouseUp();
                }}
                onDoubleClick={() => {
                  if (drawMode === 'polygon' && draftPoints.length >= 3) {
                    handleFinishPolygon();
                  }
                }}
              >
                <defs>
                  <pattern id="gisMetricGrid" width="48" height="48" patternUnits="userSpaceOnUse">
                    <path
                      d="M 48 0 L 0 0 0 48"
                      fill="none"
                      stroke={basemap === 'topo_grid' ? '#334155' : '#64748b'}
                      strokeOpacity={basemap === 'topo_grid' ? 0.6 : 0.22}
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>
                <rect width={svgWidth} height={svgHeight} fill="url(#gisMetricGrid)" />

                {/* Existing GIS Layers */}
                {layers
                  .filter((l) => l.visible)
                  .map((layer) => (
                    <g key={layer.id} opacity={layer.opacity}>
                      {layer.features.map((feat, fIdx) => {
                        const coords = feat.coordinates;

                        if (layer.type === 'vector_polygon' && Array.isArray(coords)) {
                          const pointsList =
                            Array.isArray(coords[0]) && Array.isArray(coords[0][0]) ? coords[0] : coords;
                          const pointsStr = (pointsList as [number, number][])
                            .map(([x, y]) => {
                              const pt = projectToSvg(x, y);
                              return `${pt.px},${pt.py}`;
                            })
                            .join(' ');

                          return (
                            <g key={fIdx}>
                              <polygon
                                points={pointsStr}
                                fill={layer.color}
                                fillOpacity={0.28}
                                stroke={layer.color}
                                strokeWidth={2.5}
                                onClick={(e) => {
                                  if (drawMode === 'pan') {
                                    e.stopPropagation();
                                    setAnalyzedPolygon(pointsList as [number, number][]);
                                  }
                                }}
                                className="cursor-pointer hover:fill-opacity-45 transition-all"
                              />
                            </g>
                          );
                        }

                        if (layer.type === 'vector_line' && Array.isArray(coords)) {
                          const pointsStr = (coords as [number, number][])
                            .map(([x, y]) => {
                              const pt = projectToSvg(x, y);
                              return `${pt.px},${pt.py}`;
                            })
                            .join(' ');

                          return (
                            <polyline
                              key={fIdx}
                              points={pointsStr}
                              fill="none"
                              stroke={layer.color}
                              strokeWidth={3.5}
                              strokeLinecap="round"
                            />
                          );
                        }

                        if (layer.type === 'vector_point' && Array.isArray(coords)) {
                          const [x, y] = coords as [number, number];
                          const pt = projectToSvg(x, y);
                          const radiusPx = (bufferDistance / (viewMaxX - viewMinX)) * svgWidth;
                          return (
                            <g key={fIdx}>
                              {showBuffer && (
                                <circle
                                  cx={pt.px}
                                  cy={pt.py}
                                  r={radiusPx}
                                  fill="#ec4899"
                                  fillOpacity={0.18}
                                  stroke="#ec4899"
                                  strokeWidth={1.5}
                                  strokeDasharray="4 4"
                                />
                              )}
                              <circle
                                cx={pt.px}
                                cy={pt.py}
                                r={6.5}
                                fill={layer.color}
                                stroke="#ffffff"
                                strokeWidth={2}
                              />
                              <text
                                x={pt.px}
                                y={pt.py - 10}
                                textAnchor="middle"
                                fontSize="9.5"
                                fontWeight="bold"
                                fill={basemap === 'topo_grid' ? '#f8fafc' : '#0f172a'}
                                stroke={basemap === 'topo_grid' ? '#0f172a' : '#ffffff'}
                                strokeWidth="2.5"
                                paintOrder="stroke"
                              >
                                {feat.name}
                              </text>
                            </g>
                          );
                        }

                        return null;
                      })}
                    </g>
                  ))}

                {/* Active Analyzed Polygon Highlight */}
                {analyzedPolygon && analyzedPolygon.length >= 3 && (
                  <g>
                    <polygon
                      points={analyzedPolygon
                        .map(([x, y]) => {
                          const pt = projectToSvg(x, y);
                          return `${pt.px},${pt.py}`;
                        })
                        .join(' ')}
                      fill="#10b981"
                      fillOpacity={0.28}
                      stroke="#059669"
                      strokeWidth={3}
                      strokeDasharray="6 3"
                    />
                    {analyzedPolygon.slice(0, -1).map(([x, y], i) => {
                      const pt = projectToSvg(x, y);
                      return (
                        <circle
                          key={i}
                          cx={pt.px}
                          cy={pt.py}
                          r={4.5}
                          fill="#059669"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Draft Polygon In-Progress */}
                {drawMode === 'polygon' && draftPoints.length > 0 && (
                  <g>
                    <polyline
                      points={[...draftPoints, ...(hoverPoint ? [hoverPoint] : [])]
                        .map(([x, y]) => {
                          const pt = projectToSvg(x, y);
                          return `${pt.px},${pt.py}`;
                        })
                        .join(' ')}
                      fill="rgba(37, 99, 235, 0.18)"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      strokeDasharray="4 3"
                    />
                    {draftPoints.map(([x, y], idx) => {
                      const pt = projectToSvg(x, y);
                      return (
                        <circle
                          key={idx}
                          cx={pt.px}
                          cy={pt.py}
                          r={5}
                          fill="#2563eb"
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Draft Rectangle Preview */}
                {previewRectPoints && (
                  <polygon
                    points={previewRectPoints
                      .map(([x, y]) => {
                        const pt = projectToSvg(x, y);
                        return `${pt.px},${pt.py}`;
                      })
                      .join(' ')}
                    fill="rgba(16, 185, 129, 0.22)"
                    stroke="#059669"
                    strokeWidth={2.5}
                    strokeDasharray="5 3"
                  />
                )}
              </svg>

              {/* Active Drawing Hint */}
              {drawMode !== 'pan' && (
                <div className="absolute top-3 left-3 z-20 bg-slate-900/85 text-white px-3 py-1.5 rounded-xl text-[11px] font-semibold shadow-md">
                  {drawMode === 'rectangle'
                    ? rectStart
                      ? msg(language, 'انقر على الزاوية المقابلة لإكمال المستطيل', 'Cliquez sur le coin opposé', 'Click opposite corner')
                      : msg(language, 'انقر على الزاوية الأولى للمستطيل', 'Cliquez sur le 1er coin du rectangle', 'Click first corner')
                    : msg(
                        language,
                        `انقر لإضافة رأس (${draftPoints.length} نقاط) — انقر مزدوجاً أو "إنهاء المضلع"`,
                        `Cliquez pour ajouter un sommet (${draftPoints.length}) — double-clic pour finir`
                      )}
                </div>
              )}

              {/* Coordinates & Scale Overlay */}
              <div className="absolute bottom-3 right-3 z-20 bg-slate-900/85 backdrop-blur-xs border border-slate-700 text-slate-200 px-3 py-1.5 rounded-xl text-[10px] font-mono flex items-center gap-3">
                <div className="flex items-center gap-1">
                  <Compass className="w-3.5 h-3.5 text-blue-400" />
                  <span>{activeCrs}</span>
                </div>
                {mouseCoords && (
                  <div className="border-r border-slate-700 pr-3">
                    X: {mouseCoords.x.toLocaleString()}m | Y: {mouseCoords.y.toLocaleString()}m
                  </div>
                )}
              </div>

              {/* Quick Export & Save Drawn Overlay */}
              <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5">
                {analyzedPolygon && (
                  <button
                    type="button"
                    data-testid="save-drawn-layer-btn"
                    onClick={() => openCreateLayerModal(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg shadow-sm"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{msg(language, 'حفظ النطاق كطبقة', 'Enregistrer zone', 'Save Zone')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportGeoJson(!!analyzedPolygon)}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-white/95 hover:bg-white border border-slate-200 text-slate-800 text-[11px] font-bold rounded-lg shadow-sm"
                >
                  <Download className="w-3.5 h-3.5 text-blue-600" />
                  <span>GeoJSON</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Comprehensive Urban Analysis Panel (1 col) */}
        <div className="lg:col-span-1 space-y-4">
          <div
            data-testid="urban-analysis-panel"
            className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3"
          >
            <div className="border-b border-slate-100 pb-2 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  {msg(language, 'التحليل العمراني الشامل', 'Analyse Urbaine Complète', 'Urban Zone Analysis')}
                </h3>
                <p className="text-[10px] text-slate-500">
                  {analyzedPolygon
                    ? msg(language, 'نتائج المضلع المرسوم على الخريطة', 'Résultats de la zone dessinée', 'Drawn zone results')
                    : msg(language, 'مؤشرات نطاق الدراسة النشط', 'Indicateurs du périmètre actif', 'Active perimeter metrics')}
                </p>
              </div>
              {urbanAnalysis && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    urbanAnalysis.complianceStatus === 'conforme'
                      ? 'bg-emerald-100 text-emerald-800'
                      : urbanAnalysis.complianceStatus === 'a_optimiser'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {urbanAnalysis.complianceStatus === 'conforme'
                    ? msg(language, 'مطابق للمعايير', 'Conforme', 'Compliant')
                    : urbanAnalysis.complianceStatus === 'a_optimiser'
                    ? msg(language, 'قابل للتحسين', 'À optimiser', 'Optimize')
                    : msg(language, 'يحتاج مساحات خضراء', 'Sous-doté', 'Underserved')}
                </span>
              )}
            </div>

            {/* Typology & Household Selector */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  {msg(language, 'نمط التعمير', 'Typologie', 'Typology')}
                </label>
                <select
                  value={typology}
                  onChange={(e) => setTypology(e.target.value as UrbanTypologyProfile)}
                  className="w-full px-2 py-1.5 text-[11px] font-semibold border border-slate-200 rounded-lg bg-slate-50"
                >
                  <option value="mixed_pos">{msg(language, 'مختلط (POS)', 'Mixte POS', 'Mixed POS')}</option>
                  <option value="collective">{msg(language, 'سكن جماعي', 'Collectif', 'Collective')}</option>
                  <option value="semi_collective">{msg(language, 'شبه جماعي', 'Semi-collectif', 'Semi-coll.')}</option>
                  <option value="individual">{msg(language, 'سكن فردي', 'Individuel', 'Individual')}</option>
                  <option value="equipment_hub">{msg(language, 'قطب تجهيزات', 'Équipements', 'Facilities')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  {msg(language, 'أفراد الأسرة', 'Taille ménage', 'Household')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="2"
                  max="10"
                  value={householdSize}
                  onChange={(e) => setHouseholdSize(parseFloat(e.target.value) || 5)}
                  className="w-full px-2 py-1.5 text-[11px] font-mono font-bold border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>
            </div>

            {urbanAnalysis ? (
              <div className="space-y-3">
                {/* Geometric KPIs */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 bg-blue-50/70 border border-blue-100 rounded-xl">
                    <div className="text-[10px] text-blue-700 font-semibold">
                      {msg(language, 'المساحة الإجمالية', 'Superficie', 'Total Area')}
                    </div>
                    <div data-testid="analysis-area" className="text-sm font-black text-blue-950 font-mono">
                      {urbanAnalysis.areaHa} هكتار
                    </div>
                    <div className="text-[10px] text-blue-600 font-mono">
                      {urbanAnalysis.areaM2.toLocaleString()} م²
                    </div>
                  </div>
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[10px] text-slate-500 font-semibold">
                      {msg(language, 'المحيط ومعامل الشكل', 'Périmètre & Kc', 'Perimeter')}
                    </div>
                    <div className="text-sm font-black text-slate-900 font-mono">
                      {urbanAnalysis.perimeterM.toLocaleString()} م
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      Kc = {urbanAnalysis.compactnessIndex}
                    </div>
                  </div>
                </div>

                {/* Urban Ratios & Capacity */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">CES / COS:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {urbanAnalysis.ces} / {urbanAnalysis.cos}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{msg(language, 'المساكن المقدرة:', 'Logements est.:', 'Dwellings:')}</span>
                    <span className="font-bold text-blue-700">{urbanAnalysis.estimatedDwellings.toLocaleString()} سكن</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{msg(language, 'السكان المتوقعون:', 'Population est.:', 'Population:')}</span>
                    <span className="font-bold text-emerald-700">{urbanAnalysis.estimatedPopulation.toLocaleString()} نسمة</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{msg(language, 'الكثافة السكانية:', 'Densité brute:', 'Gross Density:')}</span>
                    <span className="font-mono font-bold text-slate-900">{urbanAnalysis.grossDensityHabHa} ساكن/هـ</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{msg(language, 'نصيب الفرد خضرة:', 'Espaces verts/hab:', 'Green/capita:')}</span>
                    <span className="font-mono font-bold text-emerald-700">{urbanAnalysis.greenSpacePerCapitaM2} م²/ساكن</span>
                  </div>
                </div>

                {/* Recommended Land-Use Allocation */}
                <div className="space-y-1.5 text-[11px]">
                  <div className="font-bold text-slate-700">
                    {msg(language, 'التوزيع التعميري الموصى به:', 'Répartition recommandée :', 'Recommended Land Use:')}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div className="px-2 py-1.5 bg-blue-50 rounded-lg flex justify-between">
                      <span>سكن:</span>
                      <strong>{(urbanAnalysis.recommendedBreakdown.housingAreaM2 / 10000).toFixed(2)} هـ</strong>
                    </div>
                    <div className="px-2 py-1.5 bg-rose-50 rounded-lg flex justify-between">
                      <span>تجهيزات:</span>
                      <strong>{(urbanAnalysis.recommendedBreakdown.facilitiesAreaM2 / 10000).toFixed(2)} هـ</strong>
                    </div>
                    <div className="px-2 py-1.5 bg-slate-100 rounded-lg flex justify-between">
                      <span>طرقات:</span>
                      <strong>{(urbanAnalysis.recommendedBreakdown.roadsAreaM2 / 10000).toFixed(2)} هـ</strong>
                    </div>
                    <div className="px-2 py-1.5 bg-emerald-50 rounded-lg flex justify-between">
                      <span>خضراء:</span>
                      <strong>{(urbanAnalysis.recommendedBreakdown.greenSpacesAreaM2 / 10000).toFixed(2)} هـ</strong>
                    </div>
                  </div>
                </div>

                {/* Spatial Intersection & Facilities Needed */}
                <div className="p-2.5 bg-indigo-50/60 border border-indigo-100 rounded-xl text-[10.5px] space-y-1">
                  <div className="font-bold text-indigo-900">
                    {msg(language, 'التقاطع المكاني واحتياجات المرافق:', 'Intersection & Équipements requis :', 'Overlay & Facility Needs:')}
                  </div>
                  <div className="flex justify-between text-indigo-800">
                    <span>{msg(language, 'تجهيزات داخل النطاق:', 'Équipements inclus:', 'Facilities inside:')}</span>
                    <strong className="font-mono">{urbanAnalysis.intersectedFacilitiesCount}</strong>
                  </div>
                  <div className="flex justify-between text-indigo-800">
                    <span>{msg(language, 'طول الطرق المتقاطعة:', 'Voirie incluse:', 'Roads inside:')}</span>
                    <strong className="font-mono">{urbanAnalysis.intersectedRoadsLengthM} م</strong>
                  </div>
                  <div className="flex justify-between text-indigo-800">
                    <span>{msg(language, 'كثافة الشبكة الطرقية:', 'Densité viaire:', 'Road density:')}</span>
                    <strong className="font-mono">{urbanAnalysis.roadDensityKmKm2} كم/كم²</strong>
                  </div>
                  {(urbanAnalysis.facilityNeeds.primarySchools > 0 ||
                    urbanAnalysis.facilityNeeds.mosques > 0 ||
                    urbanAnalysis.facilityNeeds.cemMiddleSchools > 0) && (
                    <div className="pt-1 border-t border-indigo-200/70 text-[10px] text-indigo-900">
                      مقترح: {urbanAnalysis.facilityNeeds.primarySchools} ابتدائية
                      {urbanAnalysis.facilityNeeds.cemMiddleSchools > 0 && ` • ${urbanAnalysis.facilityNeeds.cemMiddleSchools} متوسطة`}
                      {urbanAnalysis.facilityNeeds.mosques > 0 && ` • ${urbanAnalysis.facilityNeeds.mosques} مسجد`}
                      {urbanAnalysis.facilityNeeds.healthCenters > 0 && ` • ${urbanAnalysis.facilityNeeds.healthCenters} عيادة`}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                {msg(language, 'ارسم مضلعاً أو مستطيلاً على الخريطة لعرض المؤشرات العمرانية.', 'Dessinez un polygone ou rectangle sur la carte.')}
              </div>
            )}

            {/* Service Buffer Overlay Toggle */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={() => setShowBuffer(!showBuffer)}
                className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-xs transition-all ${
                  showBuffer
                    ? 'bg-rose-50 border-rose-300 text-rose-900 font-bold'
                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CircleDot className="w-4 h-4 text-rose-600" />
                  <span>{msg(language, 'نطاق خدمة التجهيزات (Buffer)', 'Zone tampon équipements', 'Service Buffer')}</span>
                </div>
                {showBuffer && <CheckCircle2 className="w-4 h-4 text-rose-600" />}
              </button>

              {showBuffer && (
                <div className="p-2.5 bg-rose-50/50 border border-rose-200 rounded-xl space-y-1.5">
                  <div className="flex justify-between text-[11px] font-bold text-rose-900">
                    <span>{msg(language, 'نصف القطر:', 'Rayon:', 'Radius:')}</span>
                    <span>{bufferDistance} م</span>
                  </div>
                  <input
                    type="range"
                    min="50"
                    max="600"
                    step="25"
                    value={bufferDistance}
                    onChange={(e) => setBufferDistance(parseInt(e.target.value, 10))}
                    className="w-full accent-rose-600"
                  />
                </div>
              )}

              {/* Spatial Equipment Coverage & Underserved Zones Analysis */}
              {activeStudyPolygon && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-[11px]" data-testid="gis-coverage-panel">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{msg(language, 'تحليل التغطية وسهولة الولوج', 'Couverture & Accessibilité', 'Spatial Coverage')}</span>
                    <span className="font-mono text-blue-700">{spatialCoverage.coveragePct}%</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
                    <div className="p-1.5 bg-emerald-50 border border-emerald-200 rounded">
                      <div className="text-emerald-700">{msg(language, 'جيدة', 'Bien', 'Good')}</div>
                      <strong className="font-mono text-emerald-950">{spatialCoverage.populationBienDesservie.toLocaleString()}</strong>
                    </div>
                    <div className="p-1.5 bg-amber-50 border border-amber-200 rounded">
                      <div className="text-amber-700">{msg(language, 'متوسطة', 'Moy.', 'Med')}</div>
                      <strong className="font-mono text-amber-950">{spatialCoverage.populationMoyennementDesservie.toLocaleString()}</strong>
                    </div>
                    <div className="p-1.5 bg-rose-50 border border-rose-200 rounded">
                      <div className="text-rose-700">{msg(language, 'ناقص تغطية', 'Sous-dess.', 'Low')}</div>
                      <strong className="font-mono text-rose-950">{spatialCoverage.populationSousDesservie.toLocaleString()}</strong>
                    </div>
                  </div>
                  {spatialCoverage.zoneStatus.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-slate-200">
                      {spatialCoverage.zoneStatus.slice(0, 4).map((zs, idx) => (
                        <div key={idx} className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-600 truncate max-w-[150px]">{zs.zoneName}</span>
                          <span className={`font-mono font-semibold ${
                            zs.tier === 'bien_desservie' ? 'text-emerald-700' : zs.tier === 'moyennement_desservie' ? 'text-amber-700' : 'text-rose-700'
                          }`}>
                            {zs.minDistanceToFacilityM !== null ? `${zs.minDistanceToFacilityM} m` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Sync Drawn Polygon to Active Study */}
              {onSaveStudy && activeStudy && urbanAnalysis && (
                <button
                  type="button"
                  data-testid="sync-gis-to-study-btn"
                  onClick={() =>
                    onSaveStudy({
                      ...activeStudy,
                      grossAreaHa: urbanAnalysis.areaHa,
                      zoning: {
                        ...activeStudy.zoning,
                        residentialCollectiveM2: Math.round(urbanAnalysis.recommendedBreakdown.housingAreaM2 * 0.65),
                        residentialIndividualM2: Math.round(urbanAnalysis.recommendedBreakdown.housingAreaM2 * 0.35),
                        publicFacilitiesM2: urbanAnalysis.recommendedBreakdown.facilitiesAreaM2,
                        roadsCirculationM2: urbanAnalysis.recommendedBreakdown.roadsAreaM2,
                        greenSpacesParksM2: urbanAnalysis.recommendedBreakdown.greenSpacesAreaM2,
                      },
                      updatedAt: new Date().toISOString().split('T')[0],
                    })
                  }
                  className="w-full flex items-center justify-center gap-1.5 p-2 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-xl transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{msg(language, 'تطبيق المساحة والتوزيع على الدراسة النشطة', 'Appliquer au projet actif', 'Sync to Active Study')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit GIS Layer Modal */}
      {isLayerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingLayer
                  ? msg(language, 'تعديل الطبقة الجغرافية', 'Modifier la Couche SIG', 'Edit GIS Layer')
                  : msg(language, 'إضافة طبقة جغرافية جديدة', 'Nouvelle Couche SIG', 'New GIS Layer')}
              </h3>
              <button onClick={() => setIsLayerModalOpen(false)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-700" />
              </button>
            </div>

            {layerFormError && (
              <div className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{layerFormError}</span>
              </div>
            )}

            <form onSubmit={handleLayerSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {msg(language, 'اسم الطبقة *', 'Nom de la couche *', 'Layer Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={layerName}
                  onChange={(e) => setLayerName(e.target.value)}
                  placeholder={msg(language, 'مثال: نطاق التحليل السكني الغربي', 'ex: Zone d’extension Ouest')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'نوع الهندسة', 'Type géométrie', 'Geometry Type')}
                  </label>
                  <select
                    value={layerType}
                    onChange={(e) => setLayerType(e.target.value as GisLayer['type'])}
                    disabled={!!editingLayer || attachDrawnGeom}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white disabled:bg-slate-100"
                  >
                    <option value="vector_polygon">Polygon (مضلعات)</option>
                    <option value="vector_line">Line (خطوط وشبكات)</option>
                    <option value="vector_point">Point (نقاط ومرافق)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'الدراسة المرتبطة', 'Étude liée', 'Study')}
                  </label>
                  <select
                    value={layerStudyId}
                    onChange={(e) => setLayerStudyId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="">-- بدون ربط --</option>
                    {studies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.reference}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'لون العرض', 'Couleur', 'Color')}
                  </label>
                  <input
                    type="color"
                    value={layerColor}
                    onChange={(e) => setLayerColor(e.target.value)}
                    className="w-full h-9 p-1 border border-slate-200 rounded-xl bg-white cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'الشفافية', 'Opacité', 'Opacity')} ({Math.round(layerOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0.2"
                    max="1"
                    step="0.05"
                    value={layerOpacity}
                    onChange={(e) => setLayerOpacity(parseFloat(e.target.value))}
                    className="w-full accent-blue-600 mt-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {msg(language, 'نظام الإسقاط (CRS)', 'Système CRS', 'CRS')}
                </label>
                <select
                  value={layerCrs}
                  onChange={(e) => setLayerCrs(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                >
                  <option value="Voirol 1875 / Nord Algérie (EPSG:3055)">Voirol 1875 / Nord Algérie (EPSG:3055)</option>
                  <option value="Voirol 1875 / Sud Algérie (EPSG:3056)">Voirol 1875 / Sud Algérie (EPSG:3056)</option>
                  <option value="WGS 84 / UTM Zone 31N (EPSG:32631)">WGS 84 / UTM Zone 31N (EPSG:32631)</option>
                  <option value="WGS 84 (EPSG:4326)">WGS 84 (EPSG:4326)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {msg(language, 'الوصف والملاحظات', 'Description', 'Description')}
                </label>
                <textarea
                  rows={2}
                  value={layerDesc}
                  onChange={(e) => setLayerDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLayerModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ الطبقة', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Layer Details Modal */}
      {viewingLayer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: viewingLayer.color }} />
                <h3 className="text-sm font-bold text-slate-900">{viewingLayer.name}</h3>
              </div>
              <button onClick={() => setViewingLayer(null)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-700" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <span className="text-slate-400 block text-[10px]">النوع:</span>
                  <strong className="text-slate-800">{viewingLayer.type}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">نظام الإسقاط:</span>
                  <strong className="text-slate-800 font-mono">{viewingLayer.crs}</strong>
                </div>
              </div>

              {viewingLayer.description && (
                <p className="text-slate-600 bg-blue-50/50 p-3 rounded-xl border border-blue-100">
                  {viewingLayer.description}
                </p>
              )}

              <div>
                <h4 className="font-bold text-slate-800 mb-2">
                  {msg(language, 'العناصر المضمنة', 'Entités de la couche', 'Layer Features')} ({viewingLayer.features.length})
                </h4>
                <div className="space-y-1.5">
                  {viewingLayer.features.map((f) => (
                    <div key={f.id} className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex justify-between">
                      <div>
                        <div className="font-bold text-slate-900">{f.name}</div>
                        <div className="text-[10px] text-slate-400">{f.category}</div>
                      </div>
                      <div className="text-right font-mono text-[11px] text-slate-600">
                        {f.areaM2 ? `${f.areaM2.toLocaleString()} م²` : f.lengthM ? `${f.lengthM.toLocaleString()} م` : 'نقطة'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  onClick={() => setViewingLayer(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  {msg(language, 'إغلاق', 'Fermer', 'Close')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Layer Dialog */}
      <ConfirmDialog
        isOpen={!!deletingLayer}
        language={language}
        isLoading={isSaving}
        message={msg(
          language,
          `هل أنت متأكد من حذف الطبقة الجغرافية "${deletingLayer?.name}"؟ لا يمكن التراجع عن هذا الإجراء.`,
          `Supprimer définitivement la couche "${deletingLayer?.name}" ?`,
          `Delete GIS layer "${deletingLayer?.name}"?`
        )}
        onConfirm={handleConfirmDeleteLayer}
        onCancel={() => setDeletingLayer(null)}
      />
    </div>
  );
};
