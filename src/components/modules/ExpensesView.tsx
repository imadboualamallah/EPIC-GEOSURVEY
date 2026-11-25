/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Trash2,
  Edit,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import { Expense, Project, ExpenseCategory, OfficeSettings } from '../../types/index.ts';
import { formatCurrency } from '../../utils/topoMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface ExpensesViewProps {
  expenses: Expense[];
  projects: Project[];
  settings: OfficeSettings;
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveExpense: (expense: Expense) => void | Promise<void>;
  onDeleteExpense: (id: string) => void | Promise<void>;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  expenses,
  projects,
  settings,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveExpense,
  onDeleteExpense,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [viewingExpense, setViewingExpense] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [reference, setReference] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('carburant');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('5000');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [paymentMethod, setPaymentMethod] = useState('especes');
  const [receiptNumber, setReceiptNumber] = useState('');

  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filtered = expenses.filter((e) => {
    const matchesSearch =
      !effectiveSearch ||
      e.reference.toLowerCase().includes(effectiveSearch) ||
      e.description.toLowerCase().includes(effectiveSearch);
    const matchesCat = categoryFilter === 'all' || e.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const getProjectRef = (pid?: string) => {
    if (!pid) return '-';
    const p = projects.find((proj) => proj.id === pid);
    return p ? p.reference : pid;
  };

  const categoryLabel = (cat: ExpenseCategory) => {
    const map: Record<ExpenseCategory, string> = {
      carburant: msg(language, 'وقود وتنقلات', 'Carburant & Déplacement', 'Fuel & Travel'),
      materiel_consommables: msg(language, 'أنصاب تحديد ومستهلكات', 'Bornes & Consommables', 'Markers & Supplies'),
      maintenance_etalonnage: msg(language, 'صيانة ومعايرة الأجهزة', 'Maintenance & Étalonnage', 'Calibration & Maint.'),
      frais_mission: msg(language, 'مصاريف المهام الميدانية', 'Frais de Mission Terrain', 'Field Mission Costs'),
      logiciels_licences: msg(language, 'تراخيص وبرامج GIS', 'Logiciels & SIG', 'Software & GIS'),
      salaires_honoraires: msg(language, 'أجور ومناولة تقنية', 'Salaires & Sous-traitance', 'Salaries & Subcontract'),
      autre: msg(language, 'مصاريف أخرى', 'Autre charge', 'Other'),
    };
    return map[cat] || cat;
  };

  const openCreateModal = () => {
    setEditingExpense(null);
    setFormError('');
    setReference(`DEP-${new Date().getFullYear()}-DZ${String(expenses.length + 1).padStart(2, '0')}`);
    setCategory('carburant');
    setDescription('');
    setAmount('5000');
    setDate(new Date().toISOString().split('T')[0]);
    setProjectId(projects[0]?.id || '');
    setPaymentMethod('especes');
    setReceiptNumber('');
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (e: Expense) => {
    setEditingExpense(e);
    setFormError('');
    setReference(e.reference);
    setCategory(e.category);
    setDescription(e.description);
    setAmount(String(e.amount));
    setDate(e.date);
    setProjectId(e.projectId || '');
    setPaymentMethod(e.paymentMethod);
    setReceiptNumber(e.receiptNumber || '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const numAmt = parseFloat(amount);

    if (!reference.trim()) {
      setFormError(msg(language, 'يرجى إدخال مرجع المصروف.', 'Veuillez saisir la référence.', 'Reference is required.'));
      return;
    }
    if (!description.trim()) {
      setFormError(msg(language, 'يرجى إدخال وصف المصروف.', 'Veuillez saisir une description.', 'Description is required.'));
      return;
    }
    if (isNaN(numAmt) || numAmt <= 0) {
      setFormError(msg(language, 'المبلغ يجب أن يكون أكبر من 0.', 'Le montant doit être > 0.', 'Amount must be > 0.'));
      return;
    }

    try {
      setIsSaving(true);
      await onSaveExpense({
        id: editingExpense?.id || `dep_${Date.now()}`,
        reference: reference.trim(),
        category,
        description: description.trim(),
        amount: numAmt,
        date,
        projectId: projectId || undefined,
        paymentMethod,
        receiptNumber: receiptNumber.trim() || undefined,
      });
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ المصروف.', 'Erreur lors de la sauvegarde.', 'Failed to save expense.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingExpense) return;
    try {
      setIsDeleting(true);
      await onDeleteExpense(deletingExpense.id);
      setDeletingExpense(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header & Summary */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'المصاريف وتكاليف التشغيل الميداني', "Dépenses & Charges d'Exploitation", 'Operating Expenses & Field Costs')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {msg(language, 'إجمالي التكاليف المسجلة:', 'Total des charges enregistrées :', 'Total recorded expenses:')}{' '}
            <strong className="text-rose-600 font-mono">
              {formatCurrency(totalExpenses, settings.currency)}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
            className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 outline-none"
          >
            <option value="all">{msg(language, 'كل الفئات', 'Toutes catégories', 'All Categories')}</option>
            <option value="carburant">{categoryLabel('carburant')}</option>
            <option value="materiel_consommables">{categoryLabel('materiel_consommables')}</option>
            <option value="maintenance_etalonnage">{categoryLabel('maintenance_etalonnage')}</option>
            <option value="frais_mission">{categoryLabel('frais_mission')}</option>
            <option value="logiciels_licences">{categoryLabel('logiciels_licences')}</option>
            <option value="salaires_honoraires">{categoryLabel('salaires_honoraires')}</option>
            <option value="autre">{categoryLabel('autre')}</option>
          </select>

          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث في المصاريف...', 'Rechercher dépense...', 'Search expenses...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            data-testid="add-expense-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ مصروف جديد', '+ Nouvelle Dépense', '+ New Expense')}</span>
          </button>
        </div>
      </div>

      {/* Expenses Table */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px] tracking-wider font-semibold">
                <th className="py-3 px-6">{msg(language, 'المرجع والتاريخ', 'RÉF & DATE', 'REF & DATE')}</th>
                <th className="py-3 px-6">{msg(language, 'الفئة', 'CATÉGORIE', 'CATEGORY')}</th>
                <th className="py-3 px-6">{msg(language, 'البيان', 'DESCRIPTION', 'DESCRIPTION')}</th>
                <th className="py-3 px-6">{msg(language, 'الملف المرتبط', 'DOSSIER ASSOCIÉ', 'PROJECT')}</th>
                <th className="py-3 px-6 text-end">{msg(language, 'المبلغ', 'MONTANT', 'AMOUNT')}</th>
                <th className="py-3 px-6 text-center">{msg(language, 'إجراءات', 'ACTIONS', 'ACTIONS')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {filtered.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-4 px-6 font-mono font-bold text-slate-900">
                    {exp.reference}
                    <div className="text-[10px] text-slate-400 font-normal">{exp.date}</div>
                  </td>
                  <td className="py-4 px-6">
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold">
                      {categoryLabel(exp.category)}
                    </span>
                  </td>
                  <td className="py-4 px-6 font-medium text-slate-800">
                    {exp.description}
                    {exp.receiptNumber && (
                      <span className="text-[10px] text-slate-400 block font-mono">
                        {msg(language, 'وصل:', 'Reçu:', 'Receipt:')} {exp.receiptNumber}
                      </span>
                    )}
                  </td>
                  <td className="py-4 px-6 font-mono text-slate-600">{getProjectRef(exp.projectId)}</td>
                  <td className="py-4 px-6 text-end font-bold text-rose-700 font-mono text-[13px]">
                    {formatCurrency(exp.amount, settings.currency)}
                  </td>
                  <td className="py-4 px-6 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <button type="button" onClick={() => setViewingExpense(exp)} className="p-1.5 text-slate-400 hover:text-blue-600 rounded" title={msg(language, 'عرض', 'Voir', 'View')}><Eye className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => openEditModal(exp)} className="p-1.5 text-slate-400 hover:text-amber-600 rounded" title={msg(language, 'تعديل', 'Modifier', 'Edit')}><Edit className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setDeletingExpense(exp)} className="p-1.5 text-slate-400 hover:text-red-600 rounded" title={msg(language, 'حذف', 'Supprimer', 'Delete')}><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="p-8 text-center text-slate-400">{msg(language, 'لا توجد مصاريف مطابقة.', 'Aucune dépense.', 'No expenses found.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Expense Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="expense-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingExpense ? msg(language, 'تعديل المصروف', 'Modifier Dépense', 'Edit Expense') : msg(language, 'تسجيل مصروف جديد', 'Nouvelle Dépense', 'New Expense')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">{formError}</div>}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المرجع *', 'Réf. *', 'Ref *')}</label>
                  <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الفئة', 'Catégorie', 'Category')}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    <option value="carburant">{categoryLabel('carburant')}</option>
                    <option value="materiel_consommables">{categoryLabel('materiel_consommables')}</option>
                    <option value="maintenance_etalonnage">{categoryLabel('maintenance_etalonnage')}</option>
                    <option value="frais_mission">{categoryLabel('frais_mission')}</option>
                    <option value="logiciels_licences">{categoryLabel('logiciels_licences')}</option>
                    <option value="salaires_honoraires">{categoryLabel('salaires_honoraires')}</option>
                    <option value="autre">{categoryLabel('autre')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'وصف المصروف *', 'Description *', 'Description *')}</label>
                <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={msg(language, 'مثال: وقود سيارة الميدان بالشراقة', 'Ex: Carburant 4x4 mission terrain', 'e.g. Field vehicle fuel')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, `المبلغ (${settings.currency}) *`, `Montant (${settings.currency}) *`, `Amount (${settings.currency}) *`)}</label>
                  <input type="number" step="any" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'التاريخ', 'Date', 'Date')}</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الملف المرتبط', 'Dossier associé', 'Project')}</label>
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    <option value="">{msg(language, '-- مصاريف عامة للمكتب --', '-- Frais généraux --', '-- General Overhead --')}</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'رقم الوصل / الفاتورة', 'N° Reçu / Facture', 'Receipt No.')}</label>
                  <input type="text" value={receiptNumber} onChange={(e) => setReceiptNumber(e.target.value)} placeholder="NAFTAL-0492" className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} data-testid="save-expense-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Expense Modal */}
      {viewingExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{viewingExpense.reference}</h3>
              <button type="button" onClick={() => setViewingExpense(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'الفئة', 'Catégorie', 'Category')}</span><strong>{categoryLabel(viewingExpense.category)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'التاريخ', 'Date', 'Date')}</span><strong className="font-mono">{viewingExpense.date}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'المبلغ', 'Montant', 'Amount')}</span><strong className="font-mono text-rose-700">{formatCurrency(viewingExpense.amount, settings.currency)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الملف', 'Dossier', 'Project')}</span><strong className="font-mono">{getProjectRef(viewingExpense.projectId)}</strong></div>
              <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'الوصف', 'Description', 'Description')}</span><strong>{viewingExpense.description}</strong></div>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const e = viewingExpense; setViewingExpense(null); openEditModal(e); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">{msg(language, 'تعديل', 'Modifier', 'Edit')}</button>
              <button type="button" onClick={() => setViewingExpense(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingExpense)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف المصروف "${deletingExpense?.reference}"؟`, `Supprimer la dépense "${deletingExpense?.reference}" ?`, `Delete expense "${deletingExpense?.reference}"?`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingExpense(null)}
      />
    </div>
  );
};
