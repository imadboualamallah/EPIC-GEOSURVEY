/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Document Center (replaces Archive + Documents): real files stored locally,
 * categories, metadata, versions, search / filter, preview and download.
 */

import React, { useMemo, useState } from 'react';
import { Upload, Download, Eye, Trash2, Plus, X, FileText, Loader2 } from 'lucide-react';
import type { DocumentCategory, DocumentRecord, DocumentStatus, Project } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { addDocumentVersion, createDocumentWithFile, deleteDocumentAndFiles, getDocumentBlob } from '../../services/documentStore.ts';

export const DOC_CATEGORIES: Record<DocumentCategory, { ar: string; fr: string; en: string }> = {
  plans: { ar: 'مخططات', fr: 'Plans', en: 'Plans' },
  reports: { ar: 'تقارير', fr: 'Rapports', en: 'Reports' },
  contracts: { ar: 'عقود', fr: 'Contrats', en: 'Contracts' },
  invoices: { ar: 'فواتير', fr: 'Factures', en: 'Invoices' },
  pv: { ar: 'محاضر', fr: 'PV', en: 'Minutes (PV)' },
  site_minutes: { ar: 'محاضر الورشة', fr: 'CR de chantier', en: 'Site minutes' },
  boq: { ar: 'جداول الكميات', fr: 'Métrés / DQE', en: 'BOQ' },
  cad: { ar: 'CAD', fr: 'CAO / DAO', en: 'CAD' },
  gis: { ar: 'GIS', fr: 'SIG', en: 'GIS' },
  photos: { ar: 'صور', fr: 'Photos', en: 'Photos' },
  technical: { ar: 'وثائق تقنية', fr: 'Documents techniques', en: 'Technical documents' },
  administrative: { ar: 'وثائق إدارية', fr: 'Documents administratifs', en: 'Administrative documents' },
};

const STATUS: Record<DocumentStatus, { ar: string; fr: string; en: string }> = {
  draft: { ar: 'مسودة', fr: 'Brouillon', en: 'Draft' },
  in_review: { ar: 'قيد المراجعة', fr: 'En revue', en: 'In review' },
  approved: { ar: 'معتمد', fr: 'Approuvé', en: 'Approved' },
  archived: { ar: 'مؤرشف', fr: 'Archivé', en: 'Archived' },
};

const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} kB`);

export const DocumentCenterView: React.FC<{
  documents: DocumentRecord[];
  projects: Project[];
  activeProjectId: string;
  activeStudyId?: string;
  language: Language;
  globalSearch?: string;
  onSaveDocument: (d: DocumentRecord) => Promise<void> | void;
  onDeleteDocument: (id: string) => Promise<void> | void;
  onRefresh: () => Promise<void> | void;
}> = ({ documents, projects, activeProjectId, activeStudyId, language: L, globalSearch = '', onSaveDocument, onRefresh }) => {
  const [projectFilter, setProjectFilter] = useState<string>(activeProjectId || 'all');
  const [catFilter, setCatFilter] = useState<DocumentCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<null | { name: string; category: DocumentCategory; projectId: string; author: string; description: string; file: File | null }>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; type: string; name: string } | null>(null);
  const projectName = (id: string) => projects.find((p) => p.id === id)?.title || id || '—';

  const q = (search || globalSearch).trim().toLowerCase();
  const shown = useMemo(
    () =>
      documents.filter(
        (d) =>
          (projectFilter === 'all' || d.projectId === projectFilter) &&
          (catFilter === 'all' || d.category === catFilter) &&
          (!q || d.name.toLowerCase().includes(q) || d.reference.toLowerCase().includes(q) || (d.description || '').toLowerCase().includes(q))
      ),
    [documents, projectFilter, catFilter, q]
  );

  const submit = async () => {
    if (!form || !form.name.trim() || !form.projectId) return;
    setBusy(true);
    setError('');
    try {
      await createDocumentWithFile({ name: form.name.trim(), category: form.category, projectId: form.projectId, studyId: form.projectId === activeProjectId ? activeStudyId : undefined, author: form.author, description: form.description, file: form.file });
      await onRefresh();
      setForm(null);
    } catch (e: any) {
      setError(e?.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const addVersion = async (d: DocumentRecord, file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await addDocumentVersion(d, file, d.author);
      await onRefresh();
    } catch (e: any) {
      setError(e?.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const openBlob = async (d: DocumentRecord, mode: 'preview' | 'download', versionIdx?: number) => {
    const v = d.versions[versionIdx ?? d.versions.length - 1];
    if (!v) return;
    const blob = await getDocumentBlob(v.blobId);
    if (!blob) {
      setError(msg(L, 'الملف غير موجود في التخزين المحلي.', 'Fichier introuvable dans le stockage local.', 'File not found in local storage.'));
      return;
    }
    const url = URL.createObjectURL(blob);
    if (mode === 'download') {
      const a = document.createElement('a');
      a.href = url;
      a.download = v.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else setPreview({ url, type: v.mimeType, name: v.fileName });
  };

  const remove = async (d: DocumentRecord) => {
    if (!window.confirm(msg(L, `حذف "${d.name}" وكل نسخه نهائياً؟`, `Supprimer définitivement « ${d.name} » et toutes ses versions ?`, `Permanently delete "${d.name}" and all its versions?`))) return;
    await deleteDocumentAndFiles(d);
    await onRefresh();
  };

  return (
    <div className="space-y-4" data-testid="document-center">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-2 text-xs">
        <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="px-2 py-1.5 border border-slate-200 rounded-lg">
          <option value="all">{msg(L, 'كل المشاريع', 'Tous les projets', 'All projects')}</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.reference} — {p.title}</option>)}
        </select>
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value as DocumentCategory | 'all')} className="px-2 py-1.5 border border-slate-200 rounded-lg">
          <option value="all">{msg(L, 'كل الفئات', 'Toutes catégories', 'All categories')}</option>
          {(Object.keys(DOC_CATEGORIES) as DocumentCategory[]).map((c) => <option key={c} value={c}>{DOC_CATEGORIES[c][L]}</option>)}
        </select>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={msg(L, 'بحث…', 'Rechercher…', 'Search…')} className="px-2 py-1.5 border border-slate-200 rounded-lg flex-1 min-w-[160px]" />
        <button type="button" data-testid="doc-add" onClick={() => setForm({ name: '', category: 'reports', projectId: activeProjectId || projects[0]?.id || '', author: '', description: '', file: null })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">
          <Plus className="w-4 h-4" /> {msg(L, 'وثيقة', 'Document', 'Document')}
        </button>
      </div>

      {error && <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}

      {form && (
        <div className="bg-white rounded-2xl border border-blue-300 p-4 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs" data-testid="doc-form">
          <label className="md:col-span-2">{msg(L, 'الاسم', 'Nom', 'Name')}<input data-testid="doc-name" className="w-full px-2 py-1.5 border border-slate-200 rounded-lg" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>{msg(L, 'الفئة', 'Catégorie', 'Category')}
            <select className="w-full px-2 py-1.5 border border-slate-200 rounded-lg" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as DocumentCategory })}>
              {(Object.keys(DOC_CATEGORIES) as DocumentCategory[]).map((c) => <option key={c} value={c}>{DOC_CATEGORIES[c][L]}</option>)}
            </select>
          </label>
          <label>{msg(L, 'المشروع', 'Projet', 'Project')}
            <select className="w-full px-2 py-1.5 border border-slate-200 rounded-lg" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.reference} — {p.title}</option>)}
            </select>
          </label>
          <label>{msg(L, 'المؤلف', 'Auteur', 'Author')}<input className="w-full px-2 py-1.5 border border-slate-200 rounded-lg" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} /></label>
          <label className="md:col-span-2">{msg(L, 'الوصف', 'Description', 'Description')}<input className="w-full px-2 py-1.5 border border-slate-200 rounded-lg" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label className="inline-flex items-center gap-1 mt-4 px-2 py-1.5 rounded-lg bg-slate-100 cursor-pointer font-semibold truncate">
            <Upload className="w-4 h-4 shrink-0" /> {form.file ? form.file.name : msg(L, 'الملف', 'Fichier', 'File')}
            <input type="file" className="hidden" data-testid="doc-file" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })} />
          </label>
          <div className="md:col-span-4 flex justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className="px-3 py-1.5 rounded-lg border border-slate-200">{msg(L, 'إلغاء', 'Annuler', 'Cancel')}</button>
            <button type="button" disabled={busy || !form.projectId} data-testid="doc-save" onClick={submit} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-50">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {msg(L, 'حفظ', 'Enregistrer', 'Save')}
            </button>
          </div>
          {!projects.length && <p className="md:col-span-4 text-amber-800">{msg(L, 'أنشئ مشروعاً أولاً.', 'Créez d’abord un projet.', 'Create a project first.')}</p>}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        {shown.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">{msg(L, 'لا توجد وثائق.', 'Aucun document.', 'No documents.')}</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="p-2 text-start">{msg(L, 'الوثيقة', 'Document', 'Document')}</th>
                <th className="p-2 text-start">{msg(L, 'الفئة', 'Catégorie', 'Category')}</th>
                <th className="p-2 text-start">{msg(L, 'المشروع', 'Projet', 'Project')}</th>
                <th className="p-2">{msg(L, 'التاريخ', 'Date', 'Date')}</th>
                <th className="p-2">{msg(L, 'النسخة', 'Version', 'Version')}</th>
                <th className="p-2">{msg(L, 'الحالة', 'Statut', 'Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => {
                const v = d.versions[d.versions.length - 1];
                return (
                  <tr key={d.id} className="border-b border-slate-50">
                    <td className="p-2">
                      <div className="font-semibold text-slate-800 flex items-center gap-1"><FileText className="w-3.5 h-3.5 text-slate-400" /> {d.name}</div>
                      <div className="text-[10.5px] text-slate-500 font-mono">{d.reference}{v ? ` · ${v.fileName} · ${fmtSize(v.sizeBytes)}` : ` · ${msg(L, 'بدون ملف (بيانات وصفية)', 'sans fichier (métadonnées)', 'no file (metadata only)')}`}{d.author ? ` · ${d.author}` : ''}</div>
                    </td>
                    <td className="p-2">{DOC_CATEGORIES[d.category]?.[L] || d.category}</td>
                    <td className="p-2 text-slate-600 max-w-[180px] truncate">{projectName(d.projectId)}</td>
                    <td className="p-2 text-center font-mono">{d.date}</td>
                    <td className="p-2 text-center">
                      {d.versions.length > 1 ? (
                        <select className="px-1 py-0.5 border border-slate-200 rounded" defaultValue="" onChange={(e) => e.target.value !== '' && openBlob(d, 'download', Number(e.target.value))}>
                          <option value="">v{v?.version}</option>
                          {d.versions.map((x, i) => <option key={x.blobId} value={i}>v{x.version} — {x.uploadedAt.slice(0, 10)}</option>)}
                        </select>
                      ) : v ? `v${v.version}` : '—'}
                    </td>
                    <td className="p-2 text-center">
                      <select value={d.status} onChange={(e) => onSaveDocument({ ...d, status: e.target.value as DocumentStatus, updatedAt: new Date().toISOString() })} className="px-1 py-0.5 border border-slate-200 rounded">
                        {(Object.keys(STATUS) as DocumentStatus[]).map((s) => <option key={s} value={s}>{STATUS[s][L]}</option>)}
                      </select>
                    </td>
                    <td className="p-2">
                      <div className="flex justify-end gap-1">
                        {v && <button type="button" title={msg(L, 'معاينة', 'Aperçu', 'Preview')} onClick={() => openBlob(d, 'preview')} className="p-1 hover:bg-slate-100 rounded"><Eye className="w-3.5 h-3.5" /></button>}
                        {v && <button type="button" title={msg(L, 'تحميل', 'Télécharger', 'Download')} onClick={() => openBlob(d, 'download')} className="p-1 hover:bg-slate-100 rounded"><Download className="w-3.5 h-3.5" /></button>}
                        <label title={msg(L, 'نسخة جديدة', 'Nouvelle version', 'New version')} className="p-1 hover:bg-slate-100 rounded cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <input type="file" className="hidden" onChange={(e) => { addVersion(d, e.target.files?.[0]); e.target.value = ''; }} />
                        </label>
                        <button type="button" onClick={() => remove(d)} className="p-1 hover:bg-rose-50 rounded text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-6" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-2 border-b border-slate-200 flex justify-between items-center text-xs font-bold">
              {preview.name}
              <button type="button" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}><X className="w-4 h-4" /></button>
            </div>
            {preview.type.startsWith('image/') ? (
              <img src={preview.url} alt={preview.name} className="flex-1 object-contain min-h-0" />
            ) : preview.type === 'application/pdf' || preview.type.startsWith('text/') ? (
              <iframe title={preview.name} src={preview.url} className="flex-1" sandbox="" />
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-500">{msg(L, 'لا تتوفر معاينة لهذا النوع؛ استعمل التحميل.', 'Aperçu indisponible pour ce type ; utilisez le téléchargement.', 'No preview for this type; use download.')}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
