/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  Layers,
  Compass,
  FileCode,
  FileSpreadsheet,
} from 'lucide-react';
import { Parcel, GeoPoint } from '../../types/index.ts';
import {
  calculateDistance2D,
  calculateBearing,
  formatArea,
  exportParcelToGeoJSON,
  exportParcelToDXF,
  exportPointsToCSV,
} from '../../utils/topoMath.ts';

interface CadastralMapModalProps {
  parcel: Parcel;
  onClose: () => void;
}

export const CadastralMapModal: React.FC<CadastralMapModalProps> = ({ parcel, onClose }) => {
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showBearings, setShowBearings] = useState(true);
  const [activeTab, setActiveTab] = useState<'carte' | 'points' | 'segments'>('carte');

  // Compute bounding box
  const bounds = useMemo(() => {
    if (!parcel.points || parcel.points.length === 0) {
      return { minX: 0, maxX: 100, minY: 0, maxY: 100, width: 100, height: 100, cx: 50, cy: 50 };
    }
    const xs = parcel.points.map((p) => p.easting);
    const ys = parcel.points.map((p) => p.northing);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(maxX - minX, 10);
    const height = Math.max(maxY - minY, 10);
    return {
      minX,
      maxX,
      minY,
      maxY,
      width,
      height,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    };
  }, [parcel.points]);

  // SVG coordinates transformation (flip Y so North is UP)
  const svgPadding = 60;
  const svgWidth = 800;
  const svgHeight = 560;

  const scale = useMemo(() => {
    const scaleX = (svgWidth - svgPadding * 2) / bounds.width;
    const scaleY = (svgHeight - svgPadding * 2) / bounds.height;
    return Math.min(scaleX, scaleY) * zoom;
  }, [bounds, zoom]);

  const toSvgCoords = (x: number, y: number) => {
    const svgX = svgWidth / 2 + (x - bounds.cx) * scale;
    const svgY = svgHeight / 2 - (y - bounds.cy) * scale; // invert Y
    return { x: svgX, y: svgY };
  };

  const polygonPath = useMemo(() => {
    if (parcel.points.length < 3) return '';
    return (
      parcel.points
        .map((p, idx) => {
          const pt = toSvgCoords(p.easting, p.northing);
          return `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`;
        })
        .join(' ') + ' Z'
    );
  }, [parcel.points, scale, bounds]);

  // Segments info (distance and bearing between vertices)
  const segments = useMemo(() => {
    const segs = [];
    const n = parcel.points.length;
    for (let i = 0; i < n; i++) {
      const p1 = parcel.points[i];
      const p2 = parcel.points[(i + 1) % n];
      const dist = calculateDistance2D(p1, p2);
      const bearing = calculateBearing(p1, p2);
      const svgP1 = toSvgCoords(p1.easting, p1.northing);
      const svgP2 = toSvgCoords(p2.easting, p2.northing);
      const midX = (svgP1.x + svgP2.x) / 2;
      const midY = (svgP1.y + svgP2.y) / 2;
      segs.push({
        id: `${p1.name}-${p2.name}`,
        from: p1.name,
        to: p2.name,
        dist,
        bearing,
        midX,
        midY,
      });
    }
    return segs;
  }, [parcel.points, scale, bounds]);

  const downloadFile = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/75">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-slate-900">{parcel.reference}</h3>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  {formatArea(parcel.areaM2)}
                </span>
                <span className="text-xs text-slate-500 font-mono">Périmètre: {parcel.perimeterM.toLocaleString('fr-FR')} m</span>
              </div>
              <p className="text-xs text-slate-500">
                Propriétaire: <strong className="text-slate-700">{parcel.ownerName}</strong> &middot; {parcel.location} &middot; CRS: {parcel.crs}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => downloadFile(exportParcelToDXF(parcel), `${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.dxf`, 'application/dxf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-2xs transition-colors"
              title="Exporter fichier DXF AutoCAD / QGIS"
            >
              <FileCode className="w-3.5 h-3.5 text-amber-600" />
              <span>DXF AutoCAD</span>
            </button>
            <button
              onClick={() => downloadFile(exportParcelToGeoJSON(parcel), `${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.geojson`, 'application/geo+json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-2xs transition-colors"
              title="Exporter format GeoJSON SIG"
            >
              <Download className="w-3.5 h-3.5 text-blue-600" />
              <span>GeoJSON</span>
            </button>
            <button
              onClick={() => downloadFile(exportPointsToCSV(parcel.points), `Points_${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.csv`, 'text/csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-2xs transition-colors"
              title="Exporter coordonnées CSV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>CSV Bornes</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors ml-2"
              title="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* View mode navigation tabs */}
        <div className="flex items-center justify-between px-6 py-2 bg-white border-b border-slate-200 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('carte')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                activeTab === 'carte' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Plan Cadastral Graphique
            </button>
            <button
              onClick={() => setActiveTab('points')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                activeTab === 'points' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Tableau des Bornes ({parcel.points.length})
            </button>
            <button
              onClick={() => setActiveTab('segments')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                activeTab === 'segments' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Distances & Gisements ({segments.length})
            </button>
          </div>

          {activeTab === 'carte' && (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-600 font-medium">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Grille métrique
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-600 font-medium ml-2">
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(e) => setShowLabels(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Noms & Bornes
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-600 font-medium ml-2">
                <input
                  type="checkbox"
                  checked={showBearings}
                  onChange={(e) => setShowBearings(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Cotes & Longueurs
              </label>
              <div className="h-4 w-px bg-slate-200 mx-1" />
              <button
                onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}
                className="p-1 rounded hover:bg-slate-100 text-slate-600"
                title="Zoom arrière"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-[11px] font-mono text-slate-500 w-12 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(3, z + 0.2))}
                className="p-1 rounded hover:bg-slate-100 text-slate-600"
                title="Zoom avant"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom(1)}
                className="p-1 rounded hover:bg-slate-100 text-slate-600"
                title="Ajuster vue"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Content Viewport */}
        <div className="flex-1 overflow-auto bg-slate-900/5 p-4 flex items-center justify-center relative">
          {activeTab === 'carte' && (
            <div className="w-full h-full bg-white rounded-xl shadow-inner border border-slate-200 relative overflow-hidden flex items-center justify-center">
              {/* North Arrow Widget */}
              <div className="absolute top-4 right-4 bg-white/90 backdrop-blur-xs p-2 rounded-xl shadow-xs border border-slate-200 flex flex-col items-center pointer-events-none z-10">
                <span className="text-[11px] font-bold text-red-600 mb-0.5">N</span>
                <div className="w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[18px] border-b-red-600" />
                <div className="w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[14px] border-t-slate-800 -mt-1" />
              </div>

              {/* Cadastral Cartouche Widget */}
              <div className="absolute bottom-4 left-4 bg-white/95 backdrop-blur-xs px-3 py-2 rounded-xl shadow-xs border border-slate-200 text-xs text-slate-700 pointer-events-none z-10">
                <div className="font-bold text-slate-900">{parcel.reference}</div>
                <div className="text-emerald-700 font-semibold">{formatArea(parcel.areaM2)}</div>
                <div className="text-[10px] text-slate-500 font-mono">
                  Bornage rattaché | {parcel.points.length} sommets
                </div>
              </div>

              <svg
                width={svgWidth}
                height={svgHeight}
                className="select-none max-w-full max-h-full"
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              >
                <defs>
                  {/* Subtle cadastral hatch pattern */}
                  <pattern id="cadastralHatch" width="20" height="20" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                    <line x1="0" y1="0" x2="0" y2="20" stroke="#93c5fd" strokeWidth="0.8" opacity="0.35" />
                  </pattern>
                </defs>

                {/* Metric background grid */}
                {showGrid && (
                  <g className="stroke-slate-200" strokeWidth="0.5" strokeDasharray="3 3">
                    {Array.from({ length: 9 }).map((_, i) => (
                      <line key={`gx-${i}`} x1={i * 100} y1="0" x2={i * 100} y2={svgHeight} />
                    ))}
                    {Array.from({ length: 7 }).map((_, i) => (
                      <line key={`gy-${i}`} x1="0" y1={i * 100} x2={svgWidth} y2={i * 100} />
                    ))}
                  </g>
                )}

                {/* Parcel Boundary Polygon */}
                {polygonPath && (
                  <path
                    d={polygonPath}
                    fill="url(#cadastralHatch)"
                    stroke="#2563eb"
                    strokeWidth="3"
                    strokeLinejoin="round"
                    className="drop-shadow-xs"
                  />
                )}

                {/* Segment dimensions and bearings */}
                {showBearings &&
                  segments.map((seg) => (
                    <g key={seg.id} className="cursor-default">
                      <rect
                        x={seg.midX - 35}
                        y={seg.midY - 10}
                        width="70"
                        height="20"
                        rx="4"
                        fill="#ffffff"
                        stroke="#cbd5e1"
                        strokeWidth="1"
                        className="opacity-90 shadow-2xs"
                      />
                      <text
                        x={seg.midX}
                        y={seg.midY + 3.5}
                        fontSize="9.5"
                        fontWeight="600"
                        textAnchor="middle"
                        fill="#1e293b"
                        fontFamily="monospace"
                      >
                        {seg.dist.toFixed(2)} m
                      </text>
                    </g>
                  ))}

                {/* Boundary Points Vertices */}
                {parcel.points.map((p) => {
                  const pt = toSvgCoords(p.easting, p.northing);
                  return (
                    <g key={p.id} className="cursor-pointer group">
                      {/* Pulse circle */}
                      <circle cx={pt.x} cy={pt.y} r="8" fill="#ef4444" opacity="0.2" />
                      {/* Vertex target */}
                      <circle cx={pt.x} cy={pt.y} r="4.5" fill="#dc2626" stroke="#ffffff" strokeWidth="1.5" />
                      {/* Point label */}
                      {showLabels && (
                        <g>
                          <rect
                            x={pt.x + 8}
                            y={pt.y - 18}
                            width="55"
                            height="18"
                            rx="4"
                            fill="#0f172a"
                            opacity="0.85"
                          />
                          <text
                            x={pt.x + 35}
                            y={pt.y - 6}
                            fontSize="9.5"
                            fill="#ffffff"
                            fontWeight="bold"
                            textAnchor="middle"
                            fontFamily="monospace"
                          >
                            {p.name}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {activeTab === 'points' && (
            <div className="w-full h-full bg-white rounded-xl shadow-xs border border-slate-200 p-4 overflow-auto">
              <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center justify-between">
                <span>Coordonnées Rattachées des Bornes (Système: {parcel.crs})</span>
                <span className="text-xs text-slate-500 font-normal">{parcel.points.length} sommets répertoriés</span>
              </h4>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
                    <th className="py-2.5 px-3">Borne / Point</th>
                    <th className="py-2.5 px-3 text-right">Easting (X) m</th>
                    <th className="py-2.5 px-3 text-right">Northing (Y) m</th>
                    <th className="py-2.5 px-3 text-right">Altitude (Z) m</th>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Description Terrain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {parcel.points.map((p, idx) => (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-3 font-bold text-slate-900 font-sans flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-red-100 text-red-700 text-[10px] flex items-center justify-center font-bold">
                          {idx + 1}
                        </span>
                        {p.name}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-700">
                        {p.easting.toFixed(3)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-700">
                        {p.northing.toFixed(3)}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-500">
                        {p.elevation.toFixed(3)}
                      </td>
                      <td className="py-2 px-3 font-sans">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium">
                          {p.code || 'BORNE'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-500">
                        {p.description || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'segments' && (
            <div className="w-full h-full bg-white rounded-xl shadow-xs border border-slate-200 p-4 overflow-auto">
              <h4 className="text-sm font-bold text-slate-800 mb-3 flex items-center justify-between">
                <span>Polygonation & Côtés de Bornage</span>
                <span className="text-xs text-slate-500 font-normal">Périmètre total: {parcel.perimeterM.toLocaleString('fr-FR')} m</span>
              </h4>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px] tracking-wider">
                    <th className="py-2.5 px-3">Segment (De → Vers)</th>
                    <th className="py-2.5 px-3 text-right">Distance Horizontale</th>
                    <th className="py-2.5 px-3 text-right">Gisement (Degrés °)</th>
                    <th className="py-2.5 px-3 text-right">Gisement (Grades gon)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {segments.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 font-bold text-slate-900 font-sans">
                        {s.from} &rarr; {s.to}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-blue-700">
                        {s.dist.toFixed(3)} m
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700">
                        {s.bearing.degrees.toFixed(2)}&deg;
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500">
                        {s.bearing.grads.toFixed(2)} gon
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
