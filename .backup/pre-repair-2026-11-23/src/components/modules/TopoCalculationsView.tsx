/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Calculator,
  Compass,
  Layers,
  ArrowRight,
  Upload,
  Download,
  Plus,
  Trash2,
  CheckCircle2,
  FileSpreadsheet,
} from 'lucide-react';
import { GeoPoint } from '../../types/index.ts';
import {
  calculateDistance2D,
  calculateDistance3D,
  calculateDeltaZ,
  calculateSlopePercent,
  calculateSlopeAngleDeg,
  calculateBearing,
  calculatePolygonAreaAndPerimeter,
  formatArea,
  parseCoordinateCSV,
} from '../../utils/topoMath.ts';

export const TopoCalculationsView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'points2' | 'surface' | 'importer'>('points2');

  // Point-to-Point State
  const [p1, setP1] = useState<GeoPoint>({
    id: 'p1',
    name: 'ST-100',
    easting: 395120.0,
    northing: 588230.0,
    elevation: 24.5,
  });

  const [p2, setP2] = useState<GeoPoint>({
    id: 'p2',
    name: 'ST-101',
    easting: 395370.0,
    northing: 588030.0,
    elevation: 22.0,
  });

  // Multi-point Polygon State
  const [polyPoints, setPolyPoints] = useState<GeoPoint[]>([
    { id: '1', name: 'B1', easting: 395120.0, northing: 588230.0, elevation: 24.5, code: 'BORNE' },
    { id: '2', name: 'B2', easting: 395370.0, northing: 588230.0, elevation: 25.1, code: 'BORNE' },
    { id: '3', name: 'B3', easting: 395370.0, northing: 588030.0, elevation: 22.8, code: 'BORNE' },
    { id: '4', name: 'B4', easting: 395120.0, northing: 588030.0, elevation: 22.0, code: 'BORNE' },
  ]);

  // CSV Import State
  const [csvContent, setCsvContent] = useState('');
  const [importResults, setImportResults] = useState<{
    points: GeoPoint[];
    errors: string[];
    warnings: string[];
  } | null>(null);

  // Calculations
  const dist2D = calculateDistance2D(p1, p2);
  const dist3D = calculateDistance3D(p1, p2);
  const deltaZ = calculateDeltaZ(p1, p2);
  const slopePercent = calculateSlopePercent(p1, p2);
  const slopeAngle = calculateSlopeAngleDeg(p1, p2);
  const bearing = calculateBearing(p1, p2);

  const polyResult = calculatePolygonAreaAndPerimeter(polyPoints);

  const handleAddPolyPoint = () => {
    const idx = polyPoints.length + 1;
    setPolyPoints([
      ...polyPoints,
      {
        id: `pt_${Date.now()}_${idx}`,
        name: `B${idx}`,
        easting: 395120 + idx * 25,
        northing: 588030 + idx * 15,
        elevation: 20,
        code: 'BORNE',
      },
    ]);
  };

  const handleRemovePolyPoint = (index: number) => {
    if (polyPoints.length <= 3) return;
    setPolyPoints(polyPoints.filter((_, i) => i !== index));
  };

  const handleUpdatePolyPoint = (index: number, field: keyof GeoPoint, val: any) => {
    const updated = [...polyPoints];
    updated[index] = { ...updated[index], [field]: val };
    setPolyPoints(updated);
  };

  const handleParseCsv = () => {
    const res = parseCoordinateCSV(csvContent);
    setImportResults(res);
  };

  const handleTransferToPoly = () => {
    if (importResults && importResults.points.length >= 3) {
      setPolyPoints(importResults.points);
      setActiveTab('surface');
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('points2')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            activeTab === 'points2'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Calcul 2 Points (Distance, Dénivelée, Gisement)
        </button>
        <button
          onClick={() => setActiveTab('surface')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            activeTab === 'surface'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Calcul de Superficie de Polygone (Formule de Gauss)
        </button>
        <button
          onClick={() => setActiveTab('importer')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            activeTab === 'importer'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Import & Validation Fichier Coordonnées CSV
        </button>
      </div>

      {/* Tab 1: Point to Point Calculations */}
      {activeTab === 'points2' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Inputs */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-6">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-5 h-5 text-blue-600" />
              <span>Coordonnées des Deux Points</span>
            </h3>

            {/* Point 1 */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Point Origine (Station 1)
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Identifiant</label>
                  <input
                    type="text"
                    value={p1.name}
                    onChange={(e) => setP1({ ...p1, name: e.target.value })}
                    className="w-full p-2 text-xs font-bold bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">X (Easting) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p1.easting}
                    onChange={(e) => setP1({ ...p1, easting: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Y (Northing) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p1.northing}
                    onChange={(e) => setP1({ ...p1, northing: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Z (Altitude) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p1.elevation}
                    onChange={(e) => setP1({ ...p1, elevation: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Point 2 */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Point Visé (Station 2 / Repère)
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Identifiant</label>
                  <input
                    type="text"
                    value={p2.name}
                    onChange={(e) => setP2({ ...p2, name: e.target.value })}
                    className="w-full p-2 text-xs font-bold bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">X (Easting) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p2.easting}
                    onChange={(e) => setP2({ ...p2, easting: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Y (Northing) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p2.northing}
                    onChange={(e) => setP2({ ...p2, northing: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold">Z (Altitude) m</label>
                  <input
                    type="number"
                    step="any"
                    value={p2.elevation}
                    onChange={(e) => setP2({ ...p2, elevation: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Computed Results */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Calculator className="w-5 h-5 text-emerald-600" />
              <span>Résultats des Calculs Topométriques</span>
            </h3>

            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                <span className="text-[11px] text-blue-900 font-medium">Distance Horizontale (D2D)</span>
                <div className="text-xl font-bold text-blue-950 font-mono mt-1">
                  {dist2D.toFixed(3)} m
                </div>
              </div>

              <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200">
                <span className="text-[11px] text-purple-900 font-medium">Distance Suivant la Pente (D3D)</span>
                <div className="text-xl font-bold text-purple-950 font-mono mt-1">
                  {dist3D.toFixed(3)} m
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200">
                <span className="text-[11px] text-amber-900 font-medium">Dénivelée (&Delta;Z)</span>
                <div className="text-xl font-bold text-amber-950 font-mono mt-1">
                  {deltaZ > 0 ? `+${deltaZ.toFixed(3)}` : deltaZ.toFixed(3)} m
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <span className="text-[11px] text-emerald-900 font-medium">Pente (%) & Angle</span>
                <div className="text-xl font-bold text-emerald-950 font-mono mt-1">
                  {slopePercent.toFixed(2)} %
                </div>
                <div className="text-xs text-emerald-700 font-mono mt-0.5">
                  Angle: {slopeAngle.toFixed(2)}&deg;
                </div>
              </div>
            </div>

            {/* Bearing / Gisement Box */}
            <div className="p-4 rounded-xl bg-slate-900 text-white space-y-2">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">
                Gisement Topographique (De {p1.name} vers {p2.name})
              </span>
              <div className="flex items-center justify-between font-mono">
                <div>
                  <span className="text-xs text-slate-400">Degrés sexagésimaux :</span>
                  <div className="text-2xl font-bold text-amber-400">{bearing.degrees.toFixed(4)} &deg;</div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-400">Grades / Gon :</span>
                  <div className="text-2xl font-bold text-emerald-400">{bearing.grads.toFixed(4)} gon</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Polygon Area Calculation (Gauss) */}
      {activeTab === 'surface' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Calcul de Contenance & Périmètre (Méthode des Trapèzes de Gauss)
              </h3>
              <p className="text-xs text-slate-500">
                Formule officielle du cadastre appliquée aux coordonnées planes rattachées
              </p>
            </div>
            <button
              onClick={handleAddPolyPoint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter un sommet</span>
            </button>
          </div>

          {/* Calculated Output Banner */}
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-emerald-900">Superficie calculée :</span>
              <div className="text-2xl font-bold text-emerald-800">
                {formatArea(polyResult.areaM2)}
              </div>
              <div className="text-xs text-emerald-700 font-mono mt-0.5">
                Exactement : {polyResult.areaM2.toLocaleString('fr-FR')} m²
              </div>
            </div>

            <div className="text-right">
              <span className="text-xs font-semibold text-slate-600">Périmètre total :</span>
              <div className="text-xl font-bold text-slate-900 font-mono">
                {polyResult.perimeterM.toLocaleString('fr-FR')} m
              </div>
              <div className="text-xs text-slate-500">{polyPoints.length} côtés fermés</div>
            </div>
          </div>

          {/* Poly points table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-semibold">
                  <th className="py-2.5 px-3 w-12 text-center">N°</th>
                  <th className="py-2.5 px-3">Borne</th>
                  <th className="py-2.5 px-3">X (Easting) m</th>
                  <th className="py-2.5 px-3">Y (Northing) m</th>
                  <th className="py-2.5 px-3">Z (Altitude) m</th>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3 w-16 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {polyPoints.map((pt, idx) => (
                  <tr key={pt.id || idx} className="hover:bg-slate-50">
                    <td className="py-2 px-3 text-center text-slate-400 font-sans">{idx + 1}</td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={pt.name}
                        onChange={(e) => handleUpdatePolyPoint(idx, 'name', e.target.value)}
                        className="px-2 py-1 bg-white border border-slate-200 rounded font-bold text-slate-900 w-24"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="any"
                        value={pt.easting}
                        onChange={(e) => handleUpdatePolyPoint(idx, 'easting', parseFloat(e.target.value) || 0)}
                        className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-800 w-32"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="any"
                        value={pt.northing}
                        onChange={(e) => handleUpdatePolyPoint(idx, 'northing', parseFloat(e.target.value) || 0)}
                        className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-800 w-32"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step="any"
                        value={pt.elevation}
                        onChange={(e) => handleUpdatePolyPoint(idx, 'elevation', parseFloat(e.target.value) || 0)}
                        className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-600 w-24"
                      />
                    </td>
                    <td className="py-2 px-3 font-sans">
                      <input
                        type="text"
                        value={pt.code || 'BORNE'}
                        onChange={(e) => handleUpdatePolyPoint(idx, 'code', e.target.value)}
                        className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 w-24"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        onClick={() => handleRemovePolyPoint(idx)}
                        disabled={polyPoints.length <= 3}
                        className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30 rounded transition-colors"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: CSV Import & Verification */}
      {activeTab === 'importer' && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Import & Validation de Fichiers de Carnet de Terrain
            </h3>
            <p className="text-xs text-slate-500">
              Compatible avec exports Trimble, Leica, Topcon, South, Foif et stations totales
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700">
              Coller le texte du fichier (séparateurs: point-virgule, virgule, tabulation ou espace)
            </label>
            <textarea
              rows={6}
              value={csvContent}
              onChange={(e) => setCsvContent(e.target.value)}
              placeholder={`POINT;EASTING_X;NORTHING_Y;ALTITUDE_Z;CODE;DESCRIPTION\nB1;395120.00;588230.00;24.50;BORNE;Borne Nord-Ouest\nB2;395370.00;588230.00;25.10;BORNE;Borne Nord-Est\nB3;395370.00;588030.00;22.80;BORNE;Borne Sud-Est\nB4;395120.00;588030.00;22.00;BORNE;Borne Sud-Ouest`}
              className="w-full p-3 font-mono text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="flex items-center gap-3">
              <button
                onClick={handleParseCsv}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-colors"
              >
                Vérifier & Valider le fichier
              </button>
            </div>
          </div>

          {importResults && (
            <div className="space-y-4 pt-4 border-t border-slate-100">
              {importResults.errors.length > 0 ? (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 space-y-1">
                  <strong>Erreurs de syntaxe détectées :</strong>
                  {importResults.errors.map((err, i) => (
                    <div key={i}>&bull; {err}</div>
                  ))}
                </div>
              ) : (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span>
                      Fichier valide ! <strong>{importResults.points.length} points</strong> topographiques détectés sans anomalie.
                    </span>
                  </div>
                  <button
                    onClick={handleTransferToPoly}
                    className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-bold hover:bg-emerald-800 transition-colors"
                  >
                    Utiliser pour calcul de superficie &rarr;
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
