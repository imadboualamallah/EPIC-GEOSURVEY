/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Plus, Trash2, Upload, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { Parcel, GeoPoint, Project } from '../../types/index.ts';
import {
  calculatePolygonAreaAndPerimeter,
  formatArea,
  parseCoordinateCSV,
} from '../../utils/topoMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';

interface ParcelFormModalProps {
  parcel?: Parcel | null;
  projects: Project[];
  language?: Language;
  onSave: (savedParcel: Parcel) => void | Promise<void>;
  onClose: () => void;
}

export const ParcelFormModal: React.FC<ParcelFormModalProps> = ({
  parcel,
  projects,
  language = 'ar',
  onSave,
  onClose,
}) => {
  const [reference, setReference] = useState(parcel?.reference || '');
  const [titleNumber, setTitleNumber] = useState(parcel?.titleNumber || '');
  const [ownerName, setOwnerName] = useState(parcel?.ownerName || '');
  const [projectId, setProjectId] = useState(parcel?.projectId || (projects[0]?.id || ''));
  const [location, setLocation] = useState(parcel?.location || '');
  const [crs, setCrs] = useState(parcel?.crs || 'Voirol 1875 / Nord Algérie (EPSG:3055)');
  const [notes, setNotes] = useState(parcel?.notes || '');
  const [points, setPoints] = useState<GeoPoint[]>(
    parcel?.points && parcel.points.length > 0
      ? parcel.points
      : [
          { id: '1', name: 'B1', easting: 504120.0, northing: 364630.0, elevation: 142.5, code: 'BORNE', description: 'Borne Nord-Ouest' },
          { id: '2', name: 'B2', easting: 504320.0, northing: 364630.0, elevation: 143.1, code: 'BORNE', description: 'Borne Nord-Est' },
          { id: '3', name: 'B3', easting: 504320.0, northing: 364480.0, elevation: 144.0, code: 'BORNE', description: 'Borne Sud-Est' },
          { id: '4', name: 'B4', easting: 504120.0, northing: 364480.0, elevation: 143.2, code: 'BORNE', description: 'Borne Sud-Ouest' },
        ]
  );

  const [csvInput, setCsvInput] = useState('');
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const geometryCalc = calculatePolygonAreaAndPerimeter(points);

  const handlePointChange = (index: number, field: keyof GeoPoint, value: any) => {
    const updated = [...points];
    updated[index] = { ...updated[index], [field]: value };
    setPoints(updated);
  };

  const handleAddPoint = () => {
    const nextIdx = points.length + 1;
    setPoints([
      ...points,
      {
        id: `pt_${Date.now()}_${nextIdx}`,
        name: `B${nextIdx}`,
        easting: 0,
        northing: 0,
        elevation: 0,
        code: 'BORNE',
        description: '',
      },
    ]);
  };

  const handleRemovePoint = (index: number) => {
    if (points.length <= 3) {
      setErrorMsg(msg(language, 'يجب أن تحتوي القطعة على 3 حدود/نقاط على الأقل.', 'Une parcelle doit comporter au moins 3 sommets.', 'A parcel must have at least 3 vertices.'));
      return;
    }
    setPoints(points.filter((_, i) => i !== index));
    setErrorMsg('');
  };

  const handleImportCsv = () => {
    if (!csvInput.trim()) {
      setErrorMsg(msg(language, 'يرجى لصق إحداثيات ملف CSV/TXT.', 'Veuillez coller les coordonnées CSV/TXT.', 'Please paste CSV/TXT coordinates.'));
      return;
    }
    const { points: parsedPoints, errors } = parseCoordinateCSV(csvInput);
    if (errors.length > 0) {
      setErrorMsg(errors.join('\n'));
      return;
    }
    if (parsedPoints.length < 3) {
      setErrorMsg(msg(language, 'يجب أن يحتوي الملف على 3 نقاط صالحة على الأقل.', 'Le fichier doit contenir au moins 3 points valides.', 'File must contain at least 3 valid points.'));
      return;
    }
    setPoints(parsedPoints);
    setShowCsvImport(false);
    setCsvInput('');
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!reference.trim()) {
      setErrorMsg(msg(language, 'المرجع المساحي إلزامي (مثال: القسم 14 - قطعة 102).', 'La référence cadastrale est obligatoire.', 'Cadastral reference is required.'));
      return;
    }
    if (!ownerName.trim()) {
      setErrorMsg(msg(language, 'اسم المالك أو المستفيد إلزامي.', 'Le nom du propriétaire est requis.', 'Owner name is required.'));
      return;
    }
    if (points.length < 3) {
      setErrorMsg(msg(language, 'يلزم 3 نقاط على الأقل لحساب المساحة.', 'Au moins 3 sommets valides sont requis.', 'At least 3 vertices are required.'));
      return;
    }

    const newParcel: Parcel = {
      id: parcel?.id || `parc_${Date.now()}`,
      reference: reference.trim(),
      titleNumber: titleNumber.trim() || undefined,
      ownerName: ownerName.trim(),
      projectId: projectId || undefined,
      areaM2: geometryCalc.areaM2,
      perimeterM: geometryCalc.perimeterM,
      location: location.trim() || msg(language, 'الجزائر', 'Alger', 'Algiers'),
      crs,
      points,
      status: parcel?.status || 'actif',
      notes: notes.trim() || undefined,
      createdAt: parcel?.createdAt || new Date().toISOString().split('T')[0],
    };

    try {
      setIsSaving(true);
      await onSave(newParcel);
    } catch {
      setErrorMsg(msg(language, 'حدث خطأ أثناء حفظ القطعة.', 'Erreur lors de l’enregistrement.', 'Error saving parcel.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="parcel-modal">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {parcel
                ? msg(language, 'تعديل القطعة الأرضية', 'Modifier la Parcelle Cadastrale', 'Edit Cadastral Parcel')
                : msg(language, 'إضافة قطعة أرضية وتحديد جديد', 'Nouvelle Parcelle & Bornage', 'New Parcel & Boundary')}
            </h3>
            <p className="text-xs text-slate-500">
              {msg(language, 'إدخال إحداثيات الحدود الطوبوغرافية وحساب المساحة والمحيط آلياً', 'Saisie des bornes et calcul automatique de la contenance', 'Enter boundary coordinates for automatic area & perimeter calculation')}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-xs text-red-700" data-testid="form-error">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div className="whitespace-pre-line">{errorMsg}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex-1 overflow-auto p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'المرجع المساحي *', 'Référence Cadastrale *', 'Cadastral Ref *')}
              </label>
              <input
                type="text"
                placeholder={msg(language, 'مثال: القسم 14 - جزر 08 - قطعة 102', 'Ex: Section 14 - Îlot 08 - Parcelle 102', 'e.g. Sec 14 - Lot 08')}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'رقم الدفتر العقاري / السند', 'Livret Foncier / Titre', 'Title Deed No.')}
              </label>
              <input
                type="text"
                placeholder="LF-004812/Alger"
                value={titleNumber}
                onChange={(e) => setTitleNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'اسم المالك / المستفيد *', 'Propriétaire / Bénéficiaire *', 'Owner Name *')}
              </label>
              <input
                type="text"
                placeholder={msg(language, 'مثال: ش.ذ.م.م الترقية العقارية الجزائر', 'Ex: EURL Promotion Immobilière', 'e.g. Owner / Company')}
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'الملف / المشروع المرتبط', 'Dossier Projet Associé', 'Associated Project')}
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 bg-white"
              >
                <option value="">{msg(language, '-- بدون ملف --', '-- Aucun dossier --', '-- None --')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.reference} - {p.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'الموقع (البلدية، الولاية)', 'Localisation (Commune, Wilaya)', 'Location')}
              </label>
              <input
                type="text"
                placeholder={msg(language, 'مثال: حيدرة، الجزائر العاصمة', 'Ex: Hydra, Alger', 'e.g. Hydra, Algiers')}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {msg(language, 'نظام الإحداثيات (CRS)', 'Système de Coordonnées (CRS)', 'Coordinate System (CRS)')}
              </label>
              <select
                value={crs}
                onChange={(e) => setCrs(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 bg-white"
              >
                <option value="Voirol 1875 / Nord Algérie (EPSG:3055)">Voirol 1875 / Nord Algérie (EPSG:3055)</option>
                <option value="Nord Sahara 1959 / UTM Zone 31N (EPSG:30731)">Nord Sahara 1959 / UTM 31N (EPSG:30731)</option>
                <option value="WGS 84 / UTM Zone 31N (EPSG:32631)">WGS 84 / UTM Zone 31N (EPSG:32631)</option>
                <option value="WGS 84 / UTM Zone 32N (EPSG:32632)">WGS 84 / UTM Zone 32N (EPSG:32632)</option>
                <option value="WGS 84 (GPS EPSG:4326)">WGS 84 (GPS EPSG:4326)</option>
              </select>
            </div>
          </div>

          {/* Dynamic Points Table */}
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>{msg(language, 'النقاط والأنصاب المحددة', 'Sommets & Bornes de Délimitation', 'Boundary Vertices')}</span>
                  <span className="text-xs font-normal text-slate-500 font-mono">({points.length})</span>
                </h4>
                <p className="text-xs text-slate-500">
                  {msg(language, 'إحداثيات مسقطة بالمتر (X شرقاً، Y شمالاً، Z ارتفاع)', 'Coordonnées métriques (X, Y, Z)', 'Metric coordinates (X, Y, Z)')}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvImport(!showCsvImport)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 shadow-2xs"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>{msg(language, 'استيراد CSV / TXT', 'Importer CSV / TXT', 'Import CSV / TXT')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddPoint}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{msg(language, 'إضافة نقطة', 'Ajouter borne', 'Add Vertex')}</span>
                </button>
              </div>
            </div>

            {showCsvImport && (
              <div className="mb-4 p-4 bg-blue-50/50 border border-blue-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-900">NOM;X;Y;Z;CODE;DESC</span>
                  <button type="button" onClick={() => setShowCsvImport(false)} className="text-slate-400 hover:text-slate-700 text-xs">
                    {msg(language, 'إغلاق', 'Fermer', 'Close')}
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={csvInput}
                  onChange={(e) => setCsvInput(e.target.value)}
                  placeholder={`B1;504120.00;364630.00;142.50;BORNE;Angle NW\nB2;504320.00;364630.00;143.10;BORNE;Angle NE\nB3;504320.00;364480.00;144.00;BORNE;Angle SE`}
                  className="w-full p-2.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button type="button" onClick={handleImportCsv} className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">
                  {msg(language, 'تحميل النقاط', 'Charger ces sommets', 'Load Vertices')}
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider font-semibold">
                    <th className="py-2 px-2 w-20">{msg(language, 'النصب', 'Borne', 'Pt')}</th>
                    <th className="py-2 px-2">X (Easting)</th>
                    <th className="py-2 px-2">Y (Northing)</th>
                    <th className="py-2 px-2">Z (Alt)</th>
                    <th className="py-2 px-2 w-28">{msg(language, 'الرمز', 'Code', 'Code')}</th>
                    <th className="py-2 px-2">{msg(language, 'الوصف', 'Description', 'Desc')}</th>
                    <th className="py-2 px-2 w-10 text-center">-</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 font-mono">
                  {points.map((p, idx) => (
                    <tr key={p.id || idx} className="hover:bg-white/80">
                      <td className="py-1.5 px-2">
                        <input type="text" value={p.name} onChange={(e) => handlePointChange(idx, 'name', e.target.value)} className="w-full px-2 py-1 bg-white border border-slate-200 rounded font-bold text-slate-900" />
                      </td>
                      <td className="py-1.5 px-2">
                        <input type="number" step="any" value={p.easting} onChange={(e) => handlePointChange(idx, 'easting', parseFloat(e.target.value) || 0)} className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-slate-800" />
                      </td>
                      <td className="py-1.5 px-2">
                        <input type="number" step="any" value={p.northing} onChange={(e) => handlePointChange(idx, 'northing', parseFloat(e.target.value) || 0)} className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-slate-800" />
                      </td>
                      <td className="py-1.5 px-2">
                        <input type="number" step="any" value={p.elevation} onChange={(e) => handlePointChange(idx, 'elevation', parseFloat(e.target.value) || 0)} className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-slate-500" />
                      </td>
                      <td className="py-1.5 px-2 font-sans">
                        <select value={p.code || 'BORNE'} onChange={(e) => handlePointChange(idx, 'code', e.target.value)} className="w-full px-1.5 py-1 bg-white border border-slate-200 rounded text-slate-700 text-xs">
                          <option value="BORNE">BORNE</option>
                          <option value="PIQUET">PIQUET</option>
                          <option value="ANGLE">ANGLE</option>
                          <option value="CLOTURE">CLOTURE</option>
                          <option value="BATIMENT">BATIMENT</option>
                        </select>
                      </td>
                      <td className="py-1.5 px-2 font-sans">
                        <input type="text" value={p.description || ''} onChange={(e) => handlePointChange(idx, 'description', e.target.value)} className="w-full px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 text-xs" />
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <button type="button" onClick={() => handleRemovePoint(idx)} className="p-1 text-slate-400 hover:text-red-600 rounded">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <span className="text-xs text-emerald-900 font-semibold">
                    {msg(language, 'المساحة المحسوبة (غاوص):', 'Superficie calculée (Gauss) :', 'Computed Area (Gauss):')}
                  </span>
                  <div className="text-base font-bold text-emerald-800">{formatArea(geometryCalc.areaM2)}</div>
                </div>
              </div>
              <div>
                <span className="text-xs text-slate-600">{msg(language, 'المحيط الكلي:', 'Périmètre :', 'Perimeter:')}</span>
                <div className="text-sm font-bold text-slate-800 font-mono">{geometryCalc.perimeterM.toLocaleString('fr-FR')} m</div>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {msg(language, 'ملاحظات تقنية', 'Notes techniques', 'Technical Notes')}
            </label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-blue-500" />
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button type="button" disabled={isSaving} onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-xl transition-colors">
            {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
          </button>
          <button type="button" disabled={isSaving} onClick={handleSubmit} data-testid="save-parcel-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-60">
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{msg(language, 'حفظ القطعة', 'Enregistrer la Parcelle', 'Save Parcel')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
