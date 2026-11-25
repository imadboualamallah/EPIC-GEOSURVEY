/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  StandardNormEntry,
  AuditLogEntry,
  StandardOrigin,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  CURRENT_REFERENTIEL_VERSION,
  createAuditLogEntry,
  exportCsvRows,
  exportExcelHtmlWorkbook,
  formatUrbanValue,
} from '../../utils/urbanEngine/index.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import {
  BookMarked,
  Plus,
  Search,
  Edit3,
  Power,
  History,
  FileSpreadsheet,
  Download,
  AlertCircle,
  X,
  Loader2,
  GitBranch,
  Trash2,
} from 'lucide-react';

interface ReferentielManagerViewProps {
  norms: StandardNormEntry[];
  customNormIds: Set<string>;
  auditLogs: AuditLogEntry[];
  activeStudyId?: string;
  language: Language;
  onSaveCustomNorm: (entry: StandardNormEntry, audit: AuditLogEntry) => Promise<void>;
  onDeleteCustomNorm: (id: string, audit: AuditLogEntry) => Promise<void>;
}

export const ReferentielManagerView: React.FC<ReferentielManagerViewProps> = ({
  norms,
  customNormIds,
  auditLogs,
  activeStudyId,
  language,
  onSaveCustomNorm,
  onDeleteCustomNorm,
}) => {
  const [subTab, setSubTab] = useState<'catalog' | 'audit'>('catalog');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState<'all' | StandardOrigin | 'non_defini'>('all');
  const [showInactive, setShowInactive] = useState(false);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<StandardNormEntry | null>(null);
  const [isNewVersionMode, setIsNewVersionMode] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<StandardNormEntry | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Form state
  const [code, setCode] = useState('');
  const [nameFr, setNameFr] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [category, setCategory] = useState('Réglementation POS/PDAU');
  const [valueStr, setValueStr] = useState('');
  const [unit, setUnit] = useState('ratio');
  const [formula, setFormula] = useState('');
  const [origin, setOrigin] = useState<StandardOrigin>('valeur_utilisateur');
  const [sourceDoc, setSourceDoc] = useState('');
  const [sourcePage, setSourcePage] = useState('');
  const [sourceArticle, setSourceArticle] = useState('');
  const [applicability, setApplicability] = useState('');
  const [version, setVersion] = useState(CURRENT_REFERENTIEL_VERSION);
  const [notes, setNotes] = useState('');
  const [auditReason, setAuditReason] = useState('');

  const categories = useMemo(
    () => Array.from(new Set(norms.map((n) => n.category))).sort(),
    [norms]
  );

  const filteredNorms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return norms.filter((n) => {
      if (!showInactive && !n.active) return false;
      if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
      if (originFilter === 'non_defini' && n.value !== null) return false;
      if (originFilter !== 'all' && originFilter !== 'non_defini' && n.origin !== originFilter) {
        return false;
      }
      if (!q) return true;
      return (
        n.code.toLowerCase().includes(q) ||
        n.name.toLowerCase().includes(q) ||
        (n.nameAr || '').toLowerCase().includes(q) ||
        n.source_document.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
      );
    });
  }, [norms, showInactive, categoryFilter, originFilter, search]);

  const stats = useMemo(() => {
    const activeCount = norms.filter((n) => n.active).length;
    const officialCount = norms.filter((n) => n.origin === 'norme_officielle').length;
    const undefinedCount = norms.filter((n) => n.value === null).length;
    const userCount = norms.filter((n) => customNormIds.has(n.id)).length;
    return { activeCount, officialCount, undefinedCount, userCount };
  }, [norms, customNormIds]);

  const originLabel = (o: StandardOrigin) => {
    const map: Record<StandardOrigin, string> = {
      norme_officielle: msg(language, 'معيار رسمي (CNERU/المسيلة)', 'Norme officielle', 'Official Norm'),
      reference_externe: msg(language, 'مرجع قانوني خارجي', 'Référence externe', 'External Ref'),
      hypothese: msg(language, 'فرضية تقنية', 'Hypothèse bureau', 'Hypothesis'),
      valeur_utilisateur: msg(language, 'قيمة مخصصة للمستخدم', 'Valeur utilisateur', 'User Value'),
    };
    return map[o];
  };

  const openCreateModal = () => {
    setEditingEntry(null);
    setIsNewVersionMode(false);
    setFormError('');
    setCode(`USR-${Date.now().toString().slice(-4)}`);
    setNameFr('');
    setNameAr('');
    setCategory('Réglementation POS/PDAU');
    setValueStr('');
    setUnit('ratio');
    setFormula('');
    setOrigin('valeur_utilisateur');
    setSourceDoc(msg(language, 'تعديل مكتب الدراسات / مخطط التهيئة POS', 'Cahier des charges POS / Bureau d’études', 'POS Regulation'));
    setSourcePage('Article local');
    setSourceArticle('');
    setApplicability('Périmètre d’étude actif');
    setVersion('v2.0-custom');
    setNotes('');
    setAuditReason(msg(language, 'إضافة قاعدة معيارية جديدة للمشروع', 'Création d’une règle normative', 'New norm created'));
    setIsModalOpen(true);
  };

  const openEditModal = (entry: StandardNormEntry, asNewVersion = false) => {
    setEditingEntry(entry);
    setIsNewVersionMode(asNewVersion);
    setFormError('');
    setCode(asNewVersion ? `${entry.code}-V2` : entry.code);
    setNameFr(entry.name);
    setNameAr(entry.nameAr || '');
    setCategory(entry.category);
    setValueStr(entry.value !== null ? String(entry.value) : '');
    setUnit(entry.unit);
    setFormula(entry.formula || '');
    setOrigin(entry.origin === 'norme_officielle' ? 'valeur_utilisateur' : entry.origin);
    setSourceDoc(entry.source_document);
    setSourcePage(entry.source_page);
    setSourceArticle(entry.source_article || '');
    setApplicability(entry.applicability);
    setVersion(asNewVersion ? `${entry.version.split('-')[0]}.1-custom` : entry.version);
    setNotes(entry.notes || '');
    setAuditReason('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!nameFr.trim() && !nameAr.trim()) {
      setFormError(msg(language, 'يرجى إدخال اسم المعيار.', 'Nom du paramètre requis.', 'Name is required.'));
      return;
    }
    if (!sourceDoc.trim()) {
      setFormError(msg(language, 'يجب تحديد الوثيقة المرجعية أو مصدر القيمة.', 'Source documentaire obligatoire.', 'Source is required.'));
      return;
    }
    if (editingEntry && !auditReason.trim()) {
      setFormError(msg(language, 'يرجى ذكر سبب التعديل لتسجيله في سجل المراجعة (Audit Trail).', 'Le motif de modification est obligatoire pour la traçabilité.', 'Modification reason is required.'));
      return;
    }

    const parsedNum = valueStr.trim() === '' ? null : Number(valueStr);
    if (valueStr.trim() !== '' && !Number.isFinite(parsedNum)) {
      setFormError(msg(language, 'القيمة يجب أن تكون رقماً صالحاً أو فارغة لتبقى Non défini.', 'Valeur numérique invalide.', 'Invalid numeric value.'));
      return;
    }

    const newId =
      editingEntry && !isNewVersionMode
        ? editingEntry.id
        : `std_custom_${Date.now()}`;

    const updated: StandardNormEntry = {
      id: newId,
      code: code.trim() || 'STD-USR',
      name: (nameFr || nameAr).trim(),
      nameAr: (nameAr || nameFr).trim(),
      category: category.trim(),
      value: parsedNum,
      unit: unit.trim() || '-',
      formula: formula.trim() || '-',
      source_document: sourceDoc.trim(),
      source_page: sourcePage.trim() || 'Non défini',
      source_article: sourceArticle.trim() || '-',
      source_table: editingEntry?.source_table || '-',
      applicability: applicability.trim() || 'Périmètre du projet',
      version: version.trim() || 'v2.0',
      effective_date: new Date().toISOString().split('T')[0],
      origin,
      active: true,
      notes: notes.trim() || undefined,
    };

    const audit = createAuditLogEntry({
      studyId: activeStudyId,
      action: isNewVersionMode
        ? 'NOUVELLE_VERSION_NORME'
        : editingEntry
        ? 'MODIFICATION_NORME'
        : 'CREATION_NORME',
      parameter: `${updated.code} (${updated.name})`,
      oldValue: editingEntry ? `${formatUrbanValue(editingEntry.value, editingEntry.unit)} [${editingEntry.origin}]` : '—',
      newValue: `${formatUrbanValue(updated.value, updated.unit)} [${updated.origin}]`,
      reason: auditReason.trim() || 'Création manuelle',
      source: `${updated.source_document} (${updated.source_page})`,
    });

    try {
      setIsSaving(true);
      await onSaveCustomNorm(updated, audit);
      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (entry: StandardNormEntry) => {
    const toggled: StandardNormEntry = {
      ...entry,
      active: !entry.active,
      effective_date: new Date().toISOString().split('T')[0],
    };
    const audit = createAuditLogEntry({
      studyId: activeStudyId,
      action: toggled.active ? 'ACTIVATION_NORME' : 'DESACTIVATION_NORME',
      parameter: `${entry.code} (${entry.name})`,
      oldValue: entry.active ? 'Actif' : 'Inactif',
      newValue: toggled.active ? 'Actif' : 'Inactif',
      reason: toggled.active ? 'Réactivation manuelle dans le référentiel' : 'Désactivation dans le référentiel',
      source: entry.source_document,
    });
    await onSaveCustomNorm(toggled, audit);
  };

  const handleExportNorms = (mode: 'csv' | 'excel') => {
    const headers = ['Code', 'Nom FR', 'Nom AR', 'Catégorie', 'Valeur', 'Unité', 'Origine', 'Source', 'Page/Article', 'Version', 'Statut'];
    const rows = filteredNorms.map((n) => [
      n.code,
      n.name,
      n.nameAr || '',
      n.category,
      n.value === null ? 'Non défini' : n.value,
      n.unit,
      n.origin,
      n.source_document,
      `${n.source_page} ${n.source_article || ''}`.trim(),
      n.version,
      n.active ? 'Actif' : 'Inactif',
    ]);
    if (mode === 'csv') {
      exportCsvRows(`Referentiel_EPIC_Lab_${new Date().toISOString().split('T')[0]}`, headers, rows);
    } else {
      exportExcelHtmlWorkbook(`Referentiel_EPIC_Lab_${new Date().toISOString().split('T')[0]}`, [
        { sheetName: 'Référentiel Réglementaire', headers, rows },
        {
          sheetName: 'Audit Trail',
          headers: ['Date', 'Action', 'Paramètre', 'Ancienne Valeur', 'Nouvelle Valeur', 'Motif', 'Source'],
          rows: auditLogs.map((a) => [a.date, a.action, a.parameter, a.oldValue, a.newValue, a.reason, a.source]),
        },
      ]);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <BookMarked className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {msg(
                language,
                'إدارة المرجع التنظيمي والمعياري (Référentiel & Audit Trail)',
                'Gestion du Référentiel Réglementaire & Traçabilité',
                'Regulatory Standards Referentiel & Audit Log'
              )}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(
                language,
                'القواعد المستخرجة حصراً من الوثائق الجزائرية الثلاث (CNERU 1995 / المسيلة) — أي قاعدة غائبة تبقى «Non défini» ولا تُخترع تلقائياً.',
                'Paramètres extraits exclusivement des 3 PDF de référence — toute règle absente reste explicitement « Non défini ».',
                'Grounded strictly on the 3 official PDFs — missing rules remain "Non défini" unless entered by the planner.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openCreateModal}
            data-testid="add-custom-norm-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ معيار / فرضية جديدة', '+ Nouvelle règle', '+ New Standard')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportNorms('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportNorms('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-blue-600" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">{msg(language, 'إجمالي المعايير النشطة', 'Règles actives', 'Active Rules')}</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">{stats.activeCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5 font-mono">{CURRENT_REFERENTIEL_VERSION}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">{msg(language, 'معايير رسمية (CNERU/المسيلة)', 'Normes officielles', 'Official PDF Norms')}</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1">{stats.officialCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{msg(language, 'موثقة بالصفحة والجدول', 'Sourcé PDF 1 / 2 / 3', 'Page cited')}</div>
        </div>
        <div className="bg-white rounded-xl border border-amber-200 bg-amber-50/40 p-4">
          <div className="text-[11px] font-semibold text-amber-800">{msg(language, 'قيم «غير معرفة» (Non défini)', 'Valeurs « Non défini »', '"Non défini" Parameters')}</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-900 mt-1" data-testid="kpi-non-defini-count">{stats.undefinedCount}</div>
          <div className="text-[11px] text-amber-700 mt-0.5">{msg(language, 'مثل COS/CES ومواقف السيارات', 'COS / CES / Stationnement', 'COS/CES/Parking')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">{msg(language, 'سجل التعديلات والمراجعة', 'Journal d’audit', 'Audit Log Entries')}</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1" data-testid="kpi-audit-count">{auditLogs.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{stats.userCount} {msg(language, 'تعديل مستخدم محفوظ', 'modifications locales', 'custom entries')}</div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-xl border border-slate-200 w-fit">
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          data-testid="ref-tab-catalog"
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'catalog' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          {msg(language, `كتالوج المعايير (${filteredNorms.length})`, `Catalogue des normes (${filteredNorms.length})`, `Standards (${filteredNorms.length})`)}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('audit')}
          data-testid="ref-tab-audit"
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'audit' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>{msg(language, `سجل المراجعة والتعديل (${auditLogs.length})`, `Audit Trail (${auditLogs.length})`, `Audit Trail (${auditLogs.length})`)}</span>
        </button>
      </div>

      {subTab === 'catalog' ? (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none"
              >
                <option value="all">{msg(language, 'كل القطاعات والتصنيفات', 'Toutes catégories', 'All Categories')}</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value as any)}
                data-testid="ref-origin-filter"
                className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none"
              >
                <option value="all">{msg(language, 'كل المصادر', 'Toutes origines', 'All Origins')}</option>
                <option value="norme_officielle">{msg(language, 'معايير رسمية (PDF)', 'Normes officielles', 'Official')}</option>
                <option value="valeur_utilisateur">{msg(language, 'قيم المستخدم', 'Valeurs utilisateur', 'User Values')}</option>
                <option value="hypothese">{msg(language, 'فرضيات / Non défini', 'Hypothèses', 'Hypotheses')}</option>
                <option value="non_defini">{msg(language, 'غير محدد (Non défini) فقط', 'Seulement « Non défini »', 'Non défini only')}</option>
              </select>

              <label className="flex items-center gap-1.5 text-xs text-slate-600 font-medium px-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>{msg(language, 'إظهار المعطلة', 'Afficher inactives', 'Show inactive')}</span>
              </label>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={msg(language, 'بحث بالرمز، الاسم أو المرجع...', 'Rechercher code, nom, source...', 'Search...')}
                className="w-full ps-8 pe-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs" data-testid="referentiel-table">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-3">{msg(language, 'الرمز والإصدار', 'Code / Ver.', 'Code')}</th>
                    <th className="p-3">{msg(language, 'المعيار والتصنيف', 'Paramètre & Catégorie', 'Parameter')}</th>
                    <th className="p-3">{msg(language, 'القيمة والوحدة', 'Valeur & Unité', 'Value')}</th>
                    <th className="p-3">{msg(language, 'المصدر والأصل', 'Source & Origine', 'Source & Origin')}</th>
                    <th className="p-3">{msg(language, 'نطاق التطبيق', 'Applicabilité', 'Scope')}</th>
                    <th className="p-3 text-center">{msg(language, 'إجراءات', 'Actions', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredNorms.map((n) => (
                    <tr
                      key={n.id}
                      data-testid={`norm-row-${n.id}`}
                      className={`hover:bg-slate-50/70 ${!n.active ? 'opacity-50 bg-slate-50' : ''} ${n.value === null ? 'bg-amber-50/20' : ''}`}
                    >
                      <td className="p-3 align-top">
                        <div className="font-mono font-bold text-slate-900">{n.code}</div>
                        <div className="font-mono text-[10px] text-slate-400">{n.version}</div>
                      </td>
                      <td className="p-3 align-top max-w-[260px]">
                        <div className="font-semibold text-slate-900">{language === 'ar' ? (n.nameAr || n.name) : n.name}</div>
                        <div className="text-[11px] text-slate-500">{n.category}</div>
                        {n.formula && (
                          <div className="text-[10px] font-mono text-slate-500 mt-1 truncate" title={n.formula}>
                            f: {n.formula}
                          </div>
                        )}
                      </td>
                      <td className="p-3 align-top whitespace-nowrap">
                        {n.value === null ? (
                          <span className="font-mono font-bold text-amber-800 border border-amber-300 bg-amber-50 px-2 py-0.5 rounded text-[11px]">
                            Non défini
                          </span>
                        ) : (
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {n.value.toLocaleString()} <span className="text-slate-500 font-normal">{n.unit}</span>
                          </span>
                        )}
                      </td>
                      <td className="p-3 align-top max-w-[240px]">
                        <div className="text-[11px] font-semibold text-slate-800">{originLabel(n.origin)}</div>
                        <div className="text-[11px] text-slate-500">
                          {n.source_document} &middot; {n.source_page}
                        </div>
                      </td>
                      <td className="p-3 align-top text-[11px] text-slate-600 max-w-[180px]">
                        {n.applicability}
                      </td>
                      <td className="p-3 align-top">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(n, false)}
                            data-testid={`edit-norm-${n.id}`}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded"
                            title={msg(language, 'تعديل القيمة والمرجع', 'Modifier', 'Edit')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(n, true)}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded"
                            title={msg(language, 'إنشاء نسخة جديدة (Version)', 'Nouvelle version', 'New Version')}
                          >
                            <GitBranch className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(n)}
                            className={`p-1.5 rounded ${n.active ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-400 hover:bg-slate-100'}`}
                            title={n.active ? msg(language, 'تعطيل', 'Désactiver', 'Deactivate') : msg(language, 'تفعيل', 'Activer', 'Activate')}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          {customNormIds.has(n.id) && (
                            <button
                              type="button"
                              onClick={() => setDeletingEntry(n)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded"
                              title={msg(language, 'حذف التعديل وإرجاع الأصل', 'Supprimer surcharge', 'Revert')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Audit Trail Table */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden" data-testid="audit-trail-panel">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              {msg(language, 'سجل التعديلات والمراجعة (Audit Trail)', 'Historique des modifications (Audit Trail)', 'Audit Trail')}
            </h2>
            <span className="text-xs font-mono text-slate-500">{auditLogs.length} {msg(language, 'عملية مسجلة', 'entrées', 'entries')}</span>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              {msg(language, 'لم يتم تسجيل أي تعديل على المرجع المعياري بعد.', 'Aucune modification enregistrée sur le référentiel.', 'No audit entries yet.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px]">
                  <tr>
                    <th className="p-3">{msg(language, 'التاريخ', 'Date', 'Date')}</th>
                    <th className="p-3">{msg(language, 'العملية', 'Action', 'Action')}</th>
                    <th className="p-3">{msg(language, 'المعيار', 'Paramètre', 'Parameter')}</th>
                    <th className="p-3">{msg(language, 'القيمة السابقة', 'Ancienne', 'Old')}</th>
                    <th className="p-3">{msg(language, 'القيمة الجديدة', 'Nouvelle', 'New')}</th>
                    <th className="p-3">{msg(language, 'السبب والمصدر', 'Motif & Source', 'Reason & Source')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {log.date.replace('T', ' ').slice(0, 16)}
                      </td>
                      <td className="p-3 font-mono font-bold text-blue-700">{log.action}</td>
                      <td className="p-3 font-semibold text-slate-900">{log.parameter}</td>
                      <td className="p-3 font-mono text-rose-700">{log.oldValue}</td>
                      <td className="p-3 font-mono text-emerald-700 font-semibold">{log.newValue}</td>
                      <td className="p-3 text-[11px] text-slate-600">
                        <div className="font-semibold text-slate-800">{log.reason}</div>
                        <div className="text-slate-400">{log.source}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Norm Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="norm-edit-modal">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {isNewVersionMode
                  ? msg(language, 'إنشاء نسخة معيارية جديدة', 'Créer une nouvelle version', 'Create New Version')
                  : editingEntry
                  ? msg(language, 'تعديل معيار في المرجع', 'Modifier le paramètre', 'Edit Standard')
                  : msg(language, 'إضافة معيار أو فرضية جديدة', 'Nouveau paramètre', 'Add Standard')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Code *</label>
                  <input type="text" value={code} onChange={(e) => setCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Version</label>
                  <input type="text" value={version} onChange={(e) => setVersion(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الاسم بالعربية', 'Nom (AR)', 'Name AR')}</label>
                  <input type="text" value={nameAr} onChange={(e) => setNameAr(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الاسم بالفرنسية *', 'Nom (FR) *', 'Name FR *')}</label>
                  <input type="text" value={nameFr} onChange={(e) => setNameFr(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'القيمة (اتركها فارغة لـ Non défini)', 'Valeur (vide = Non défini)', 'Value')}</label>
                  <input
                    type="number"
                    step="any"
                    data-testid="norm-value-input"
                    value={valueStr}
                    onChange={(e) => setValueStr(e.target.value)}
                    placeholder="Non défini"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الوحدة', 'Unité', 'Unit')}</label>
                  <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الأصل / الطبيعة', 'Origine *', 'Origin *')}</label>
                  <select value={origin} onChange={(e) => setOrigin(e.target.value as StandardOrigin)} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold">
                    <option value="valeur_utilisateur">{msg(language, 'قيمة مستخدم', 'Valeur utilisateur', 'User Value')}</option>
                    <option value="hypothese">{msg(language, 'فرضية مكتب', 'Hypothèse', 'Hypothesis')}</option>
                    <option value="reference_externe">{msg(language, 'مرجع خارجي (جريدة رسمية/POS)', 'Référence externe', 'External Ref')}</option>
                    <option value="norme_officielle">{msg(language, 'معيار رسمي', 'Norme officielle', 'Official')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الوثيقة المصدرية *', 'Document source *', 'Source Doc *')}</label>
                  <input type="text" value={sourceDoc} onChange={(e) => setSourceDoc(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'الصفحة / المادة', 'Page / Article', 'Page / Article')}</label>
                  <input type="text" value={sourcePage} onChange={(e) => setSourcePage(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">{msg(language, 'المعادلة', 'Formule', 'Formula')}</label>
                <input type="text" value={formula} onChange={(e) => setFormula(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {msg(language, 'سبب التعديل / التبرير (يُسجل في Audit Trail) *', 'Motif de modification (Audit Trail) *', 'Reason for Audit Log *')}
                </label>
                <input
                  type="text"
                  data-testid="norm-audit-reason-input"
                  value={auditReason}
                  onChange={(e) => setAuditReason(e.target.value)}
                  placeholder={msg(language, 'مثال: اعتماد معامل POS لبلدية الشراقة', 'Ex: Règlement POS Chéraga approuvé', 'e.g. Approved local land-use regulation')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-semibold">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  data-testid="save-norm-btn"
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ في المرجع', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deletingEntry}
        language={language}
        isLoading={isSaving}
        message={msg(
          language,
          `حذف التعديل المخصص "${deletingEntry?.nameAr || deletingEntry?.name}" والعودة إلى المرجع الأصلي؟`,
          `Supprimer la surcharge "${deletingEntry?.name}" ?`,
          `Remove custom rule "${deletingEntry?.name}"?`
        )}
        onConfirm={async () => {
          if (!deletingEntry) return;
          setIsSaving(true);
          try {
            const audit = createAuditLogEntry({
              studyId: activeStudyId,
              action: 'SUPPRESSION_SURCHARGE',
              parameter: `${deletingEntry.code} (${deletingEntry.name})`,
              oldValue: `${formatUrbanValue(deletingEntry.value, deletingEntry.unit)}`,
              newValue: 'Retour au référentiel initial',
              reason: 'Réinitialisation manuelle vers le standard de base',
              source: deletingEntry.source_document,
            });
            await onDeleteCustomNorm(deletingEntry.id, audit);
            setDeletingEntry(null);
          } finally {
            setIsSaving(false);
          }
        }}
        onCancel={() => setDeletingEntry(null)}
      />
    </div>
  );
};
