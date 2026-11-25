/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  FileCheck,
  Download,
  Trash2,
  Printer,
  X,
  Edit,
  Loader2,
} from 'lucide-react';
import { TechnicalReport, Project, OfficeSettings } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface ArchiveViewProps {
  reports: TechnicalReport[];
  projects: Project[];
  settings: OfficeSettings;
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveReport: (report: TechnicalReport) => void | Promise<void>;
  onDeleteReport: (id: string) => void | Promise<void>;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  reports,
  projects,
  settings,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveReport,
  onDeleteReport,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | string>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<TechnicalReport | null>(null);
  const [viewingPv, setViewingPv] = useState<TechnicalReport | null>(null);
  const [deletingReport, setDeletingReport] = useState<TechnicalReport | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [reference, setReference] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TechnicalReport['category']>('pv_bornage');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [author, setAuthor] = useState(settings.cabinetLeader || 'المهندس كريم بلقاسم');
  const [fileFormat, setFileFormat] = useState('PDF / DXF');
  const [fileSize, setFileSize] = useState('3.5 Mo');
  const [notes, setNotes] = useState('');

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filtered = reports.filter((r) => {
    const matchesSearch =
      !effectiveSearch ||
      r.reference.toLowerCase().includes(effectiveSearch) ||
      r.title.toLowerCase().includes(effectiveSearch) ||
      r.author.toLowerCase().includes(effectiveSearch);
    const matchesCat = categoryFilter === 'all' || r.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const getProjectRef = (pid: string) => {
    const p = projects.find((proj) => proj.id === pid);
    return p ? `${p.reference} - ${p.title}` : pid;
  };

  const categoryLabel = (cat: TechnicalReport['category']) => {
    const map: Record<TechnicalReport['category'], string> = {
      pv_bornage: msg(language, 'محضر تحديد وترسيم (PV Bornage)', 'PV de Bornage Contradictoire', 'Boundary Report'),
      plan_recollement: msg(language, 'مخطط مطابقة (Plan de Récolement)', 'Plan de Récolement', 'As-Built Plan'),
      rapport_expertise: msg(language, 'تقرير خبرة عقارية', "Rapport d'Expertise", 'Expertise Report'),
      note_calcul: msg(language, 'مذكرة حسابات طوبوغرافية', 'Note de Calcul Topo', 'Topo Calculation Note'),
      dxf_dwg: msg(language, 'ملف أوتوكاد (DXF/DWG)', 'Fichier DAO (DXF/DWG)', 'CAD File (DXF/DWG)'),
      orthophoto: msg(language, 'صورة جوية مصححة & MNT', 'Orthophoto Drone & MNT', 'Drone Orthophoto & DTM'),
      etude_urbaine_pos: msg(language, 'دراسة عمرانية POS / PDAU', 'Étude Urbaine POS / PDAU', 'Urban Study POS'),
      rapport_environnement: msg(language, 'تقرير الأثر البيئي', 'Rapport Environnemental', 'Environmental Report'),
    };
    return map[cat] || cat;
  };

  const openCreateModal = () => {
    setEditingReport(null);
    setFormError('');
    setReference(`PV-${new Date().getFullYear()}-DZ${String(reports.length + 1).padStart(2, '0')}`);
    setTitle('');
    setCategory('pv_bornage');
    setProjectId(projects[0]?.id || '');
    setAuthor(settings.cabinetLeader);
    setFileFormat('PDF / DXF');
    setFileSize('2.4 Mo');
    setNotes('');
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (r: TechnicalReport) => {
    setEditingReport(r);
    setFormError('');
    setReference(r.reference);
    setTitle(r.title);
    setCategory(r.category);
    setProjectId(r.projectId);
    setAuthor(r.author);
    setFileFormat(r.fileFormat);
    setFileSize(r.fileSize);
    setNotes(r.notes || '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!title.trim() || !reference.trim()) {
      setFormError(msg(language, 'يرجى إدخال المرجع وعنوان الوثيقة.', 'Référence et titre obligatoires.', 'Reference and title are required.'));
      return;
    }

    try {
      setIsSaving(true);
      await onSaveReport({
        id: editingReport?.id || `rep_${Date.now()}`,
        reference: reference.trim(),
        title: title.trim(),
        category,
        projectId,
        author: author.trim() || settings.cabinetLeader,
        date: editingReport?.date || new Date().toISOString().split('T')[0],
        fileFormat,
        fileSize,
        notes: notes.trim() || undefined,
      });
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ الوثيقة.', 'Erreur lors de la sauvegarde.', 'Failed to save report.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingReport) return;
    try {
      setIsDeleting(true);
      await onDeleteReport(deletingReport.id);
      setDeletingReport(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'الأرشيف الرقمي والمحاضر التقنية (PV)', 'Archives Numériques & Procès-Verbaux (PV)', 'Digital Archive & Technical Reports')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {reports.length} {msg(language, 'وثيقة مؤرشفة · محاضر التحديد، مخططات، ودراسات عمرانية', 'documents archivés · PV de bornage, plans & rapports', 'archived documents')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 outline-none"
          >
            <option value="all">{msg(language, 'كل الأنواع', 'Tous types', 'All Types')}</option>
            <option value="pv_bornage">{categoryLabel('pv_bornage')}</option>
            <option value="plan_recollement">{categoryLabel('plan_recollement')}</option>
            <option value="rapport_expertise">{categoryLabel('rapport_expertise')}</option>
            <option value="etude_urbaine_pos">{categoryLabel('etude_urbaine_pos')}</option>
            <option value="dxf_dwg">{categoryLabel('dxf_dwg')}</option>
            <option value="orthophoto">{categoryLabel('orthophoto')}</option>
          </select>

          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث في الأرشيف...', 'Rechercher document, auteur...', 'Search archive...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            data-testid="add-report-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ أرشفة وثيقة', '+ Archiver un Document', '+ Archive Document')}</span>
          </button>
        </div>
      </div>

      {/* Reports Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((report) => (
          <div key={report.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md">{report.reference}</span>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{report.fileFormat}</span>
                  <button type="button" onClick={() => openEditModal(report)} className="p-1 text-slate-400 hover:text-amber-600 rounded" title={msg(language, 'تعديل', 'Modifier', 'Edit')}><Edit className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => setDeletingReport(report)} className="p-1 text-slate-400 hover:text-red-600 rounded" title={msg(language, 'حذف', 'Supprimer', 'Delete')}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>

              <h3 className="text-sm font-bold text-slate-900 leading-snug mb-1">{report.title}</h3>
              <p className="text-xs text-blue-600 font-semibold mb-3">{categoryLabel(report.category)}</p>

              <div className="space-y-1 text-xs text-slate-500 mb-4">
                <div>{msg(language, 'المعد:', 'Auteur:', 'Author:')} <strong className="text-slate-700">{report.author}</strong></div>
                <div>{msg(language, 'التاريخ:', 'Date:', 'Date:')} <span className="font-mono text-slate-700">{report.date}</span> ({report.fileSize})</div>
                <div className="truncate font-mono text-[11px] text-slate-400">{msg(language, 'الملف:', 'Dossier:', 'Project:')} {getProjectRef(report.projectId)}</div>
              </div>

              {report.notes && (
                <div className="p-2.5 rounded-xl bg-slate-50 text-[11px] text-slate-600 border border-slate-100 mb-3">"{report.notes}"</div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button type="button" onClick={() => setViewingPv(report)} className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1">
                <FileCheck className="w-3.5 h-3.5" />
                <span>{msg(language, 'معاينة المحضر الرسمي', 'Voir le PV Officiel', 'View Official PV')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([`ARCHIVE DOCUMENT: ${report.title}\nREF: ${report.reference}\nAUTEUR: ${report.author}\nDATE: ${report.date}\nDOSSIER: ${report.projectId}`], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${report.reference}.txt`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="p-1 text-slate-400 hover:text-blue-600 rounded"
                title={msg(language, 'تحميل', "Télécharger l'archive", 'Download')}
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Official PV preview modal */}
      {viewingPv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <span className="text-xs font-bold text-slate-800">{msg(language, 'محضر التحديد والترسيم العقاري', 'Procès-Verbal Technique & Foncier', 'Official Technical Report')}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">
                  <Printer className="w-3.5 h-3.5" />
                  <span>{msg(language, 'طباعة', 'Imprimer', 'Print')}</span>
                </button>
                <button type="button" onClick={() => setViewingPv(null)}><X className="w-5 h-5 text-slate-400 hover:text-slate-700" /></button>
              </div>
            </div>

            <div className="p-8 overflow-y-auto space-y-5 text-slate-800 text-xs font-sans leading-relaxed">
              <div className="text-center pb-4 border-b border-slate-200">
                <h2 className="text-base font-bold uppercase tracking-wider text-slate-900">
                  الجمهورية الجزائرية الديمقراطية الشعبية
                </h2>
                <p className="text-[11px] text-slate-500 font-semibold">République Algérienne Démocratique et Populaire</p>
                <p className="text-[11px] text-slate-500">وزارة السكن والعمران والمدينة · الوكالة الوطنية لمسح الأراضي والحفظ العقاري</p>
                <div className="text-lg font-black text-blue-900 mt-3 uppercase tracking-wide">{viewingPv.title}</div>
                <div className="font-mono text-xs font-bold text-slate-700">{viewingPv.reference}</div>
              </div>

              <div>
                <p>
                  {msg(
                    language,
                    `حُرر هذا المحضر التقني من طرف المهندس الخبير العقاري ${viewingPv.author}، بخصوص الملف المرجعي رقم ${viewingPv.projectId}.`,
                    `Le présent document a été dressé par ${viewingPv.author}, Géomètre-Expert agréé, concernant le dossier n° ${viewingPv.projectId}.`,
                    `Prepared by ${viewingPv.author} for project ${viewingPv.projectId}.`
                  )}
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 font-mono text-[11px]">
                <div>&bull; {msg(language, 'الملاحظات:', 'Observations :', 'Notes:')} {viewingPv.notes || '-'}</div>
                <div>&bull; {msg(language, 'النظام الإحداثي:', 'Système de projection :', 'CRS:')} {settings.defaultCRS}</div>
                <div>&bull; {msg(language, 'الدقة الهندسية:', 'Tolérance métrique :', 'Tolerance:')} &plusmn; 0.02 m</div>
              </div>

              <div className="pt-6 grid grid-cols-2 gap-8 text-center text-xs">
                <div className="border-t border-slate-300 pt-2">
                  <strong>{msg(language, 'الأطراف والمعنيون', 'Les Parties', 'Parties')}</strong>
                </div>
                <div className="border-t border-slate-300 pt-2">
                  <strong>{msg(language, 'المكتب / المهندس الخبير المعتمد', "Le Géomètre-Expert Agréé", 'Licensed Surveyor')}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Document Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="report-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingReport ? msg(language, 'تعديل الوثيقة', 'Modifier le Document', 'Edit Report') : msg(language, 'أرشفة وثيقة تقنية', 'Archiver un Document Technique', 'Archive Technical Report')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">{formError}</div>}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المرجع *', 'Réf. Document *', 'Ref *')}</label>
                  <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'النوع', 'Type', 'Type')}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as TechnicalReport['category'])} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    <option value="pv_bornage">{categoryLabel('pv_bornage')}</option>
                    <option value="plan_recollement">{categoryLabel('plan_recollement')}</option>
                    <option value="rapport_expertise">{categoryLabel('rapport_expertise')}</option>
                    <option value="etude_urbaine_pos">{categoryLabel('etude_urbaine_pos')}</option>
                    <option value="note_calcul">{categoryLabel('note_calcul')}</option>
                    <option value="dxf_dwg">{categoryLabel('dxf_dwg')}</option>
                    <option value="orthophoto">{categoryLabel('orthophoto')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'عنوان الوثيقة *', 'Titre / Intitulé *', 'Title *')}</label>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={msg(language, 'مثال: محضر تحديد قطعة حيدرة', 'Ex: PV de Bornage Hydra', 'e.g. Survey Report')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الملف المرتبط', 'Dossier Associé', 'Project')}</label>
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المؤلف / الموقع', 'Auteur / Signataire', 'Author')}</label>
                  <input type="text" value={author} onChange={(e) => setAuthor(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'ملاحظات تقنية', 'Notes & Références', 'Notes')}</label>
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} data-testid="save-report-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ في الأرشيف', 'Archiver', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingReport)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف الوثيقة "${deletingReport?.title}"؟`, `Supprimer le document "${deletingReport?.title}" ?`, `Delete report "${deletingReport?.title}"?`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingReport(null)}
      />
    </div>
  );
};
