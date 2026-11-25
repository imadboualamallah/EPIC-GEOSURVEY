/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  FileSpreadsheet,
  MapPin,
  Navigation,
  Download,
  Eye,
  Edit,
  Trash2,
  FileCode,
  Layers,
} from 'lucide-react';
import { Parcel, Project } from '../../types/index.ts';
import {
  formatArea,
  exportPointsToCSV,
  exportParcelToGeoJSON,
  exportParcelToDXF,
} from '../../utils/topoMath.ts';
import { CadastralMapModal } from '../gis/CadastralMapModal.tsx';
import { ParcelFormModal } from '../gis/ParcelFormModal.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { Language, translations } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';

interface ParcelsViewProps {
  parcels: Parcel[];
  projects: Project[];
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveParcel: (parcel: Parcel) => void | Promise<void>;
  onDeleteParcel: (id: string) => void | Promise<void>;
}

export const ParcelsView: React.FC<ParcelsViewProps> = ({
  parcels,
  projects,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveParcel,
  onDeleteParcel,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMapParcel, setSelectedMapParcel] = useState<Parcel | null>(null);
  const [editingParcel, setEditingParcel] = useState<Parcel | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [exportMenuParcelId, setExportMenuParcelId] = useState<string | null>(null);
  const [deletingParcel, setDeletingParcel] = useState<Parcel | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const t = translations[language];

  useEffect(() => {
    if (quickCreateNonce > 0) {
      setEditingParcel(null);
      setIsCreating(true);
    }
  }, [quickCreateNonce]);

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filteredParcels = parcels.filter((p) => {
    if (!effectiveSearch) return true;
    return (
      p.reference.toLowerCase().includes(effectiveSearch) ||
      p.ownerName.toLowerCase().includes(effectiveSearch) ||
      p.location.toLowerCase().includes(effectiveSearch) ||
      (p.titleNumber && p.titleNumber.toLowerCase().includes(effectiveSearch)) ||
      (p.projectId && p.projectId.toLowerCase().includes(effectiveSearch))
    );
  });

  const getProjectRef = (projectId?: string) => {
    if (!projectId) return null;
    const proj = projects.find((p) => p.id === projectId);
    return proj ? proj.reference : projectId;
  };

  const handleExportAllCsv = () => {
    const allRows = [
      ['REF_CADASTRALE', 'LIVRET_FONCIER', 'PROPRIETAIRE', 'SUPERFICIE_M2', 'PERIMETRE_M', 'LOCALISATION', 'NB_BORNES', 'CRS'].join(';'),
      ...parcels.map((p) =>
        [
          `"${p.reference}"`,
          `"${p.titleNumber || ''}"`,
          `"${p.ownerName}"`,
          p.areaM2,
          p.perimeterM,
          `"${p.location}"`,
          p.points.length,
          `"${p.crs}"`,
        ].join(';')
      ),
    ].join('\n');

    const blob = new Blob([allRows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Registre_Cadastre_EPIC_Lab_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadFile = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmDelete = async () => {
    if (!deletingParcel) return;
    try {
      setIsDeleting(true);
      await onDeleteParcel(deletingParcel.id);
      setDeletingParcel(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden">
        <div className="p-6 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">{t.parcels.title}</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-600 text-xs font-semibold">
              {filteredParcels.length} {t.parcels.totalCount}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] md:min-w-[280px]">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder={t.parcels.searchPlaceholder}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white placeholder-slate-400"
              />
            </div>

            <button
              type="button"
              onClick={handleExportAllCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors shadow-2xs"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>{t.parcels.btnExcel}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCreating(true)}
              data-testid="add-parcel-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.parcels.btnNew}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-500 uppercase text-[11px] tracking-wider font-semibold">
                <th className="py-3 px-6">{t.parcels.colRef}</th>
                <th className="py-3 px-6">{t.parcels.colOwner}</th>
                <th className="py-3 px-6">{t.parcels.colArea}</th>
                <th className="py-3 px-6">{t.parcels.colLocation}</th>
                <th className="py-3 px-6">{t.parcels.colGps}</th>
                <th className="py-3 px-6 text-center">{t.parcels.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {filteredParcels.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <p className="text-sm font-medium">{t.parcels.emptyText}</p>
                    <p className="text-xs text-slate-400 mt-1">{t.parcels.emptySubtext}</p>
                  </td>
                </tr>
              ) : (
                filteredParcels.map((parcel) => {
                  const projRef = getProjectRef(parcel.projectId);
                  return (
                    <tr key={parcel.id} className="hover:bg-slate-50/70 transition-colors group">
                      <td className="py-4 px-6 align-middle">
                        <div className="font-semibold text-blue-600 hover:underline cursor-pointer" onClick={() => setSelectedMapParcel(parcel)}>
                          {parcel.reference}
                        </div>
                        {parcel.titleNumber && <div className="text-[11px] text-slate-500 font-medium">{parcel.titleNumber}</div>}
                        {projRef && <div className="text-[10.5px] text-slate-400 font-mono mt-0.5">{language === 'ar' ? `الملف: ${projRef}` : `Dossier: ${projRef}`}</div>}
                      </td>
                      <td className="py-4 px-6 align-middle font-medium text-slate-800">{parcel.ownerName}</td>
                      <td className="py-4 px-6 align-middle"><span className="text-emerald-600 font-bold text-[13px]">{formatArea(parcel.areaM2)}</span></td>
                      <td className="py-4 px-6 align-middle text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{parcel.location}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 align-middle">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-blue-600">{parcel.points.length} {t.parcels.bornesCount}</span>
                          <button type="button" onClick={() => setSelectedMapParcel(parcel)} className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 hover:underline font-medium text-[11px]">
                            <Navigation className="w-3 h-3 rotate-45" />
                            <span>{t.parcels.btnMap}</span>
                          </button>
                        </div>
                      </td>
                      <td className="py-4 px-6 align-middle text-center">
                        <div className="flex items-center justify-center gap-1.5 text-slate-400">
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setExportMenuParcelId(exportMenuParcelId === parcel.id ? null : parcel.id)}
                              className="p-1.5 hover:text-blue-600 hover:bg-slate-100 rounded-lg transition-colors"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            {exportMenuParcelId === parcel.id && (
                              <div className="absolute end-0 mt-1 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-20 text-start" onMouseLeave={() => setExportMenuParcelId(null)}>
                                <button type="button" onClick={() => { downloadFile(exportParcelToDXF(parcel), `${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.dxf`, 'application/dxf'); setExportMenuParcelId(null); }} className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                                  <FileCode className="w-3.5 h-3.5 text-amber-600" /><span>AutoCAD DXF</span>
                                </button>
                                <button type="button" onClick={() => { downloadFile(exportParcelToGeoJSON(parcel), `${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.geojson`, 'application/geo+json'); setExportMenuParcelId(null); }} className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                                  <Layers className="w-3.5 h-3.5 text-blue-600" /><span>GeoJSON SIG</span>
                                </button>
                                <button type="button" onClick={() => { downloadFile(exportPointsToCSV(parcel.points), `Bornes_${parcel.reference.replace(/[/\\?%*:|"<>]/g, '_')}.csv`, 'text/csv'); setExportMenuParcelId(null); }} className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /><span>CSV</span>
                                </button>
                              </div>
                            )}
                          </div>
                          <button type="button" onClick={() => setSelectedMapParcel(parcel)} className="p-1.5 hover:text-slate-800 hover:bg-slate-100 rounded-lg" title={msg(language, 'عرض الخريطة', 'Voir carte', 'View Map')}>
                            <Eye className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setEditingParcel(parcel)} className="p-1.5 hover:text-blue-600 hover:bg-slate-100 rounded-lg" title={msg(language, 'تعديل', 'Modifier', 'Edit')}>
                            <Edit className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => setDeletingParcel(parcel)} className="p-1.5 hover:text-red-600 hover:bg-slate-100 rounded-lg" title={msg(language, 'حذف', 'Supprimer', 'Delete')}>
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedMapParcel && (
        <CadastralMapModal parcel={selectedMapParcel} onClose={() => setSelectedMapParcel(null)} />
      )}

      {(isCreating || editingParcel) && (
        <ParcelFormModal
          parcel={editingParcel}
          projects={projects}
          language={language}
          onSave={async (p) => {
            await onSaveParcel(p);
            setIsCreating(false);
            setEditingParcel(null);
          }}
          onClose={() => {
            setIsCreating(false);
            setEditingParcel(null);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingParcel)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل أنت متأكد من حذف القطعة "${deletingParcel?.reference}" نهائياً؟`,
          `Confirmer la suppression définitive de la parcelle "${deletingParcel?.reference}" ?`,
          `Permanently delete parcel "${deletingParcel?.reference}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingParcel(null)}
      />
    </div>
  );
};
