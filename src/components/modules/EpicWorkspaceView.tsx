/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC ANALYSIS = the single GIS workspace:
 *   - "Map & analysis": AOI, data acquisition, 30 indicators, thematic maps, statistics, QC (EpicUrbanAnalysisView)
 *   - "Layers": study GIS / CAD layers (import with explicit CRS, inspect, toggle, export, delete)
 * The former standalone "Urban GIS" map (local fake-origin coordinates) has been removed.
 */

import React, { useMemo, useState } from 'react';
import { Layers, Map as MapIcon, Upload, Eye, EyeOff, Trash2, Download, AlertTriangle, Loader2 } from 'lucide-react';
import { EpicToProgrammingHandoff, GisLayer, SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { EpicUrbanAnalysisView, GIS_IMPORT_ACCEPT, IMPORT_CRS_OPTIONS, describeImportError } from './EpicUrbanAnalysisView.tsx';
import { parseMultiFormatGisFile, buildStudyLayersFromImport, classifyLayerName } from '../../utils/urbanEngine/index.ts';
import type { AppTab } from '../../i18n/nav.ts';
import type { ProjectLauncherTab } from './ProjectLauncherModal.tsx';

interface Props {
  activeStudy: UrbanStudy;
  studies: UrbanStudy[];
  gisLayers: GisLayer[];
  language: Language;
  lastHandoff: EpicToProgrammingHandoff | null;
  savedWorkspace: SavedEpicWorkspace | null;
  onSaveWorkspace: (ws: SavedEpicWorkspace) => Promise<void> | void;
  onOpenProjectLauncher: (tab: ProjectLauncherTab) => void;
  onSendToProgramming: (h: EpicToProgrammingHandoff) => Promise<void> | void;
  onNavigate: (tab: AppTab) => void;
  onSaveStudy: (s: UrbanStudy) => Promise<void> | void;
  onSelectStudyId: (id: string) => void;
  onSaveLayer: (l: GisLayer) => Promise<void> | void;
  onDeleteLayer: (id: string) => Promise<void> | void;
}

const SEMANTIC_LABEL: Record<string, { ar: string; fr: string; en: string }> = {
  building: { ar: 'مبانٍ', fr: 'Bâtiments', en: 'Buildings' },
  road: { ar: 'طرق', fr: 'Voirie', en: 'Roads' },
  parcel: { ar: 'قطع', fr: 'Parcelles', en: 'Parcels' },
  block: { ar: 'جزر', fr: 'Îlots', en: 'Blocks' },
  facility: { ar: 'تجهيزات', fr: 'Équipements', en: 'Facilities' },
  green: { ar: 'مساحات خضراء', fr: 'Espaces verts', en: 'Green areas' },
  water: { ar: 'مياه', fr: 'Eau', en: 'Water' },
  aoi: { ar: 'حدود الدراسة', fr: 'Périmètre', en: 'Perimeter' },
  text: { ar: 'نصوص', fr: 'Textes', en: 'Text' },
  other: { ar: 'غير مصنّف', fr: 'Non classé', en: 'Unclassified' },
};

export const EpicWorkspaceView: React.FC<Props> = (props) => {
  const { activeStudy, gisLayers, language, onSaveLayer, onDeleteLayer } = props;
  const [tab, setTab] = useState<'analysis' | 'layers'>('analysis');
  const [importCrs, setImportCrs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<string[]>([]);

  const studyLayers = useMemo(() => gisLayers.filter((l) => l.studyId === activeStudy.id), [gisLayers, activeStudy.id]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setReport([]);
    try {
      const parsed = await parseMultiFormatGisFile(file, { userCrs: importCrs || null });
      const { layers, quality } = buildStudyLayersFromImport({
        featureCollection: parsed.featureCollection,
        studyId: activeStudy.id,
        fileName: file.name,
        sourceCrs: parsed.detectedCrs.crs,
        units: parsed.units,
      });
      if (layers.length === 0) {
        setError(msg(language, 'لا توجد عناصر صالحة في الملف.', 'Aucune entité valide dans le fichier.', 'No valid features in the file.'));
        return;
      }
      for (const l of layers) await onSaveLayer(l);
      const lines = [
        `${parsed.format.toUpperCase()} · CRS ${parsed.detectedCrs.crs} (${parsed.detectedCrs.source})${parsed.units ? ` · units ${parsed.units}` : ''}`,
        ...layers.map((l) => {
          const q = quality[l.id];
          return `${l.name}: ${l.featuresCount} ${l.type.replace('vector_', '')}${q?.invalid ? ` · ${q.invalid} invalid (skipped)` : ''}${q?.selfIntersecting ? ` · ${q.selfIntersecting} self-intersecting` : ''}`;
        }),
        ...parsed.warnings,
      ];
      setReport(lines);
    } catch (err: any) {
      setError(describeImportError(err));
    } finally {
      setBusy(false);
    }
  };

  const exportLayer = (l: GisLayer) => {
    const features = l.features.map((f) => ({
      type: 'Feature',
      properties: { name: f.name, category: f.category, ...f.properties },
      geometry:
        l.type === 'vector_point'
          ? { type: 'Point', coordinates: f.coordinates }
          : l.type === 'vector_line'
          ? { type: 'LineString', coordinates: f.coordinates }
          : { type: 'Polygon', coordinates: Array.isArray(f.coordinates?.[0]?.[0]) ? f.coordinates : [f.coordinates] },
    }));
    const isWgs = /4326/.test(l.crs);
    const fc: any = { type: 'FeatureCollection', features };
    if (!isWgs) fc.crs = { type: 'name', properties: { name: l.crs } };
    const blob = new Blob([JSON.stringify(fc)], { type: 'application/geo+json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${l.name.replace(/[^\w-]+/g, '_')}.geojson`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        <button type="button" data-testid="epic-tab-analysis" onClick={() => setTab('analysis')} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold ${tab === 'analysis' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
          <MapIcon className="w-4 h-4" /> {msg(language, 'الخريطة والتحليل', 'Carte & analyse', 'Map & analysis')}
        </button>
        <button type="button" data-testid="epic-tab-layers" onClick={() => setTab('layers')} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold ${tab === 'layers' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
          <Layers className="w-4 h-4" /> {msg(language, 'الطبقات', 'Couches', 'Layers')} ({studyLayers.length})
        </button>
      </div>

      {tab === 'analysis' ? (
        <EpicUrbanAnalysisView
          studies={props.studies}
          selectedStudyId={activeStudy.id}
          onSelectStudyId={props.onSelectStudyId}
          gisLayers={gisLayers}
          language={language}
          lastHandoff={props.lastHandoff}
          savedWorkspace={props.savedWorkspace}
          onSaveWorkspace={props.onSaveWorkspace}
          onOpenProjectLauncher={props.onOpenProjectLauncher}
          onSendToProgramming={props.onSendToProgramming}
          onNavigateToProgramming={() => props.onNavigate('programming')}
          onSaveStudy={props.onSaveStudy}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4" data-testid="layer-manager">
          <div className="flex flex-wrap items-center gap-2">
            <select value={importCrs} onChange={(e) => setImportCrs(e.target.value)} data-testid="layer-import-crs" className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono bg-white">
              <option value="">{msg(language, 'CRS: من بيانات الملف', 'CRS : métadonnées du fichier', 'CRS: from file metadata')}</option>
              {IMPORT_CRS_OPTIONS.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.label}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {msg(language, 'استيراد GIS / CAD', 'Importer SIG / CAO', 'Import GIS / CAD')}
              <input type="file" accept={GIS_IMPORT_ACCEPT} onChange={handleImport} className="hidden" data-testid="layer-import-input" />
            </label>
            <span className="text-[11px] text-slate-500">GeoJSON · GPKG · SHP(zip) · CSV · XYZ · KML · DXF · DWG</span>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-start gap-2" data-testid="layer-import-error">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {report.length > 0 && (
            <ul className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-0.5 font-mono" data-testid="layer-import-report">
              {report.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}

          {studyLayers.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">{msg(language, 'لا توجد طبقات لهذه الدراسة.', 'Aucune couche pour cette étude.', 'No layers for this study.')}</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 text-start border-b border-slate-100">
                  <th className="py-2 text-start">{msg(language, 'الطبقة', 'Couche', 'Layer')}</th>
                  <th className="py-2 text-start">{msg(language, 'الصنف', 'Classe', 'Class')}</th>
                  <th className="py-2 text-start">{msg(language, 'الهندسة', 'Géométrie', 'Geometry')}</th>
                  <th className="py-2 text-end">{msg(language, 'العناصر', 'Entités', 'Features')}</th>
                  <th className="py-2 text-start">CRS</th>
                  <th className="py-2 text-start">{msg(language, 'المصدر', 'Source', 'Source')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {studyLayers.map((l) => {
                  const sem = classifyLayerName(l.description, l.cadLayerName, l.name);
                  return (
                    <tr key={l.id} className="border-b border-slate-50">
                      <td className="py-2 font-semibold text-slate-800">
                        <span className="inline-block w-2.5 h-2.5 rounded-sm me-2 align-middle" style={{ background: l.color }} />
                        {l.name}
                      </td>
                      <td className="py-2">{SEMANTIC_LABEL[sem]?.[language] || sem}</td>
                      <td className="py-2 font-mono">{l.type.replace('vector_', '')}</td>
                      <td className="py-2 text-end font-mono">{l.features.length}</td>
                      <td className="py-2 font-mono text-[10.5px]">{l.crs}</td>
                      <td className="py-2 text-[10.5px] text-slate-500 max-w-[220px] truncate" title={l.source}>
                        {l.source || '—'}
                      </td>
                      <td className="py-2">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => onSaveLayer({ ...l, visible: !l.visible })} className="p-1.5 rounded-lg hover:bg-slate-100" title={msg(language, 'إظهار/إخفاء (يؤثر على التحليل)', 'Afficher/masquer (affecte l’analyse)', 'Show/hide (affects analysis)')}>
                            {l.visible ? <Eye className="w-4 h-4 text-blue-600" /> : <EyeOff className="w-4 h-4 text-slate-400" />}
                          </button>
                          <button type="button" onClick={() => exportLayer(l)} className="p-1.5 rounded-lg hover:bg-slate-100" title="GeoJSON">
                            <Download className="w-4 h-4 text-slate-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(msg(language, `حذف الطبقة "${l.name}"؟`, `Supprimer la couche « ${l.name} » ?`, `Delete layer "${l.name}"?`))) onDeleteLayer(l.id);
                            }}
                            className="p-1.5 rounded-lg hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4 text-rose-600" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="text-[11px] text-slate-500">
            {msg(
              language,
              'الطبقات المرئية تُستعمل كمصدر "طبقات الدراسة" في التحليل. المضلعات غير المصنفة (قطع، جزر، حدود) لا تُحسب كمبانٍ.',
              'Les couches visibles alimentent la source « couches de l’étude ». Les polygones non classés (parcelles, îlots, périmètres) ne sont pas comptés comme bâtiments.',
              'Visible layers feed the "study layers" source of the analysis. Unclassified polygons (parcels, blocks, perimeters) are not counted as buildings.'
            )}
          </p>
        </div>
      )}
    </div>
  );
};
