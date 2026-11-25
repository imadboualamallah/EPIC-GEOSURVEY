/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Banknote,
  FileText,
  Plus,
  Search,
  Printer,
  Trash2,
  Edit,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import {
  Quote,
  Invoice,
  Client,
  Project,
  LineItem,
  PaymentRecord,
  OfficeSettings,
} from '../../types/index.ts';
import { formatCurrency } from '../../utils/topoMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg, isValidDateRange } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface BillingViewProps {
  quotes: Quote[];
  invoices: Invoice[];
  clients: Client[];
  projects: Project[];
  settings: OfficeSettings;
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveQuote: (quote: Quote) => void | Promise<void>;
  onDeleteQuote: (id: string) => void | Promise<void>;
  onSaveInvoice: (invoice: Invoice) => void | Promise<void>;
  onDeleteInvoice: (id: string) => void | Promise<void>;
}

const DEFAULT_LINE_ITEMS = (): LineItem[] => [
  { id: '1', description: 'رفع طوبوغرافي ميداني وربط جغرافي', quantity: 1, unit: 'ha', unitPrice: 80000, total: 80000 },
  { id: '2', description: 'تحديد الحدود ووضع الأنصاب العقارية', quantity: 4, unit: 'borne', unitPrice: 12000, total: 48000 },
];

export const BillingView: React.FC<BillingViewProps> = ({
  quotes,
  invoices,
  clients,
  projects,
  settings,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveQuote,
  onDeleteQuote,
  onSaveInvoice,
  onDeleteInvoice,
}) => {
  const [activeTab, setActiveTab] = useState<'factures' | 'devis'>('factures');
  const [searchTerm, setSearchTerm] = useState('');

  // Modals
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null);

  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [activeInvoiceForPayment, setActiveInvoiceForPayment] = useState<Invoice | null>(null);

  const [viewingDoc, setViewingDoc] = useState<{ type: 'devis' | 'facture'; doc: Quote | Invoice } | null>(null);
  const [printDoc, setPrintDoc] = useState<{ type: 'devis' | 'facture'; doc: Quote | Invoice; client: Client | null } | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<{ type: 'devis' | 'facture'; id: string; ref: string } | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Shared Quote/Invoice Form State
  const [docRef, setDocRef] = useState('');
  const [docClientId, setDocClientId] = useState(clients[0]?.id || '');
  const [docProjectId, setDocProjectId] = useState(projects[0]?.id || '');
  const [docDate, setDocDate] = useState(new Date().toISOString().split('T')[0]);
  const [docDueOrValidDate, setDocDueOrValidDate] = useState('');
  const [docTaxRate, setDocTaxRate] = useState(settings.defaultTaxRate ?? 19);
  const [docStatus, setDocStatus] = useState<string>('accepte');
  const [docNotes, setDocNotes] = useState('');
  const [docItems, setDocItems] = useState<LineItem[]>(DEFAULT_LINE_ITEMS());

  // Payment Form
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<'virement' | 'cheque' | 'especes' | 'mobile_money'>('virement');
  const [payRef, setPayRef] = useState('');

  const getClient = (cid: string) => clients.find((c) => c.id === cid) || null;
  const getProject = (pid?: string) => projects.find((p) => p.id === pid) || null;

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filteredInvoices = invoices.filter((inv) => {
    if (!effectiveSearch) return true;
    const cName = getClient(inv.clientId)?.name.toLowerCase() || '';
    return inv.reference.toLowerCase().includes(effectiveSearch) || cName.includes(effectiveSearch);
  });

  const filteredQuotes = quotes.filter((q) => {
    if (!effectiveSearch) return true;
    const cName = getClient(q.clientId)?.name.toLowerCase() || '';
    return q.reference.toLowerCase().includes(effectiveSearch) || cName.includes(effectiveSearch);
  });

  const openCreateQuote = () => {
    setActiveTab('devis');
    setEditingQuote(null);
    setFormError('');
    const today = new Date().toISOString().split('T')[0];
    const valid = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    setDocRef(`DEV-${new Date().getFullYear()}-DZ${String(quotes.length + 1).padStart(2, '0')}`);
    setDocClientId(clients[0]?.id || '');
    setDocProjectId(projects[0]?.id || '');
    setDocDate(today);
    setDocDueOrValidDate(valid);
    setDocTaxRate(settings.defaultTaxRate ?? 19);
    setDocStatus('envoye');
    setDocNotes('');
    setDocItems(DEFAULT_LINE_ITEMS());
    setIsQuoteModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateQuote();
  }, [quickCreateNonce]);

  const openEditQuote = (q: Quote) => {
    setEditingQuote(q);
    setFormError('');
    setDocRef(q.reference);
    setDocClientId(q.clientId);
    setDocProjectId(q.projectId || '');
    setDocDate(q.date);
    setDocDueOrValidDate(q.validUntil);
    setDocTaxRate(q.taxRate);
    setDocStatus(q.status);
    setDocNotes(q.notes || '');
    setDocItems(q.items.length > 0 ? q.items : DEFAULT_LINE_ITEMS());
    setIsQuoteModalOpen(true);
  };

  const openCreateInvoice = () => {
    setActiveTab('factures');
    setEditingInvoice(null);
    setFormError('');
    const today = new Date().toISOString().split('T')[0];
    const due = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    setDocRef(`FAC-${new Date().getFullYear()}-DZ${String(invoices.length + 1).padStart(2, '0')}`);
    setDocClientId(clients[0]?.id || '');
    setDocProjectId(projects[0]?.id || '');
    setDocDate(today);
    setDocDueOrValidDate(due);
    setDocTaxRate(settings.defaultTaxRate ?? 19);
    setDocStatus('impayee');
    setDocNotes('');
    setDocItems(DEFAULT_LINE_ITEMS());
    setIsInvoiceModalOpen(true);
  };

  const openEditInvoice = (inv: Invoice) => {
    setEditingInvoice(inv);
    setFormError('');
    setDocRef(inv.reference);
    setDocClientId(inv.clientId);
    setDocProjectId(inv.projectId || '');
    setDocDate(inv.date);
    setDocDueOrValidDate(inv.dueDate);
    setDocTaxRate(inv.taxRate);
    setDocStatus(inv.status);
    setDocNotes(inv.notes || '');
    setDocItems(inv.items.length > 0 ? inv.items : DEFAULT_LINE_ITEMS());
    setIsInvoiceModalOpen(true);
  };

  const handleItemChange = (idx: number, field: keyof LineItem, val: any) => {
    const updated = [...docItems];
    updated[idx] = { ...updated[idx], [field]: val };
    if (field === 'quantity' || field === 'unitPrice') {
      const q = field === 'quantity' ? Number(val) : updated[idx].quantity;
      const p = field === 'unitPrice' ? Number(val) : updated[idx].unitPrice;
      updated[idx].total = q * p;
    }
    setDocItems(updated);
  };

  const handleAddItem = () => {
    setDocItems([
      ...docItems,
      { id: `it_${Date.now()}`, description: '', quantity: 1, unit: 'forfait', unitPrice: 50000, total: 50000 },
    ]);
  };

  const handleRemoveItem = (idx: number) => {
    if (docItems.length <= 1) return;
    setDocItems(docItems.filter((_, i) => i !== idx));
  };

  const subtotal = docItems.reduce((sum, it) => sum + (it.total || 0), 0);
  const taxAmount = Math.round((subtotal * docTaxRate) / 100);
  const total = Math.round(subtotal + taxAmount);

  const validateDocForm = () => {
    if (!docRef.trim()) {
      setFormError(msg(language, 'يرجى إدخال المرجع.', 'Veuillez saisir la référence.', 'Reference is required.'));
      return false;
    }
    if (!docClientId) {
      setFormError(msg(language, 'يرجى اختيار العميل.', 'Veuillez sélectionner un client.', 'Client is required.'));
      return false;
    }
    if (docItems.some((it) => !it.description.trim() || it.quantity <= 0)) {
      setFormError(msg(language, 'تحقق من وصف وكمية كل بند (الكمية > 0).', 'Vérifiez la désignation et quantité (> 0) de chaque ligne.', 'Each line item needs a description and quantity > 0.'));
      return false;
    }
    if (docDueOrValidDate && !isValidDateRange(docDate, docDueOrValidDate)) {
      setFormError(msg(language, 'تاريخ الصلاحية/الاستحقاق يجب أن يكون بعد أو يساوي تاريخ الإصدار.', 'La date limite doit être ≥ date d’émission.', 'Due/valid date must be on or after issue date.'));
      return false;
    }
    return true;
  };

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!validateDocForm()) return;

    const savedQuote: Quote = {
      id: editingQuote?.id || `dev_${Date.now()}`,
      reference: docRef.trim(),
      clientId: docClientId,
      projectId: docProjectId || undefined,
      date: docDate,
      validUntil: docDueOrValidDate || docDate,
      items: docItems,
      subtotal,
      taxRate: docTaxRate,
      taxAmount,
      discountPercent: editingQuote?.discountPercent || 0,
      total,
      status: (docStatus as Quote['status']) || 'envoye',
      notes: docNotes.trim() || undefined,
    };

    try {
      setIsSaving(true);
      await onSaveQuote(savedQuote);
      setIsQuoteModalOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ عرض الأسعار.', 'Erreur lors de l’enregistrement.', 'Failed to save quote.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!validateDocForm()) return;

    const existingPaid = editingInvoice?.amountPaid || 0;
    const balance = Math.max(0, total - existingPaid);
    const computedStatus: Invoice['status'] =
      balance === 0 ? 'payee' : existingPaid > 0 ? 'partielle' : (docStatus as Invoice['status']) || 'impayee';

    const savedInvoice: Invoice = {
      id: editingInvoice?.id || `fac_${Date.now()}`,
      reference: docRef.trim(),
      quoteId: editingInvoice?.quoteId,
      clientId: docClientId,
      projectId: docProjectId || undefined,
      date: docDate,
      dueDate: docDueOrValidDate || docDate,
      items: docItems,
      subtotal,
      taxRate: docTaxRate,
      taxAmount,
      total,
      amountPaid: existingPaid,
      balanceDue: balance,
      status: computedStatus,
      payments: editingInvoice?.payments || [],
      notes: docNotes.trim() || undefined,
    };

    try {
      setIsSaving(true);
      await onSaveInvoice(savedInvoice);
      setIsInvoiceModalOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ الفاتورة.', 'Erreur lors de l’enregistrement.', 'Failed to save invoice.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConvertQuoteToInvoice = async (q: Quote) => {
    const newInvoice: Invoice = {
      id: `fac_${Date.now()}`,
      reference: `FAC-${new Date().getFullYear()}-DZ${String(invoices.length + 1).padStart(2, '0')}`,
      quoteId: q.id,
      clientId: q.clientId,
      projectId: q.projectId,
      date: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
      items: q.items,
      subtotal: q.subtotal,
      taxRate: q.taxRate,
      taxAmount: q.taxAmount,
      total: q.total,
      amountPaid: 0,
      balanceDue: q.total,
      status: 'impayee',
      payments: [],
      notes: `${msg(language, 'محولة من عرض الأسعار', 'Émise suite au devis', 'Issued from quote')} ${q.reference}`,
    };
    await onSaveInvoice(newInvoice);
    setActiveTab('factures');
  };

  const handleAddPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInvoiceForPayment || payAmount <= 0) return;

    const newPayment: PaymentRecord = {
      id: `pay_${Date.now()}`,
      date: new Date().toISOString().split('T')[0],
      amount: Number(payAmount),
      method: payMethod,
      reference: payRef.trim() || undefined,
    };

    const newAmountPaid = activeInvoiceForPayment.amountPaid + Number(payAmount);
    const newBalance = Math.max(0, activeInvoiceForPayment.total - newAmountPaid);
    const newStatus: Invoice['status'] = newBalance === 0 ? 'payee' : newAmountPaid > 0 ? 'partielle' : 'impayee';

    await onSaveInvoice({
      ...activeInvoiceForPayment,
      amountPaid: newAmountPaid,
      balanceDue: newBalance,
      status: newStatus,
      payments: [...activeInvoiceForPayment.payments, newPayment],
    });
    setIsPaymentModalOpen(false);
    setActiveInvoiceForPayment(null);
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget) return;
    try {
      setIsDeleting(true);
      if (deletingTarget.type === 'facture') {
        await onDeleteInvoice(deletingTarget.id);
      } else {
        await onDeleteQuote(deletingTarget.id);
      }
      setDeletingTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header & Tabs */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('factures')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'factures' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            <Banknote className="w-4 h-4 text-emerald-600" />
            <span>{msg(language, `الفواتير والتحصيلات (${invoices.length})`, `Factures & Règlements (${invoices.length})`, `Invoices (${invoices.length})`)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('devis')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'devis' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>{msg(language, `عروض الأتعاب (${quotes.length})`, `Devis d'Honoraires (${quotes.length})`, `Quotes (${quotes.length})`)}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث بالمرجع أو العميل...', 'Rechercher référence, client...', 'Search ref, client...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateQuote}
            data-testid="add-quote-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, 'عرض أتعاب جديد', 'Nouveau Devis', 'New Quote')}</span>
          </button>

          <button
            type="button"
            onClick={openCreateInvoice}
            data-testid="add-invoice-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, 'فاتورة جديدة', 'Nouvelle Facture', 'New Invoice')}</span>
          </button>
        </div>
      </div>

      {/* Invoices Table */}
      {activeTab === 'factures' && (
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px] tracking-wider font-semibold">
                  <th className="py-3 px-6">{msg(language, 'مرجع الفاتورة', 'RÉF. FACTURE', 'INVOICE REF')}</th>
                  <th className="py-3 px-6">{msg(language, 'العميل والمشروع', 'CLIENT & PROJET', 'CLIENT & PROJECT')}</th>
                  <th className="py-3 px-6">{msg(language, 'المبلغ الكلي TTC', 'TOTAL TTC', 'TOTAL')}</th>
                  <th className="py-3 px-6">{msg(language, 'المدفوع', 'ENCAISSÉ', 'PAID')}</th>
                  <th className="py-3 px-6">{msg(language, 'المتبقي', 'SOLDE DÛ', 'DUE')}</th>
                  <th className="py-3 px-6 text-center">{msg(language, 'الحالة', 'STATUT', 'STATUS')}</th>
                  <th className="py-3 px-6 text-center">{msg(language, 'إجراءات', 'ACTIONS', 'ACTIONS')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {filteredInvoices.map((inv) => {
                  const client = getClient(inv.clientId);
                  const proj = getProject(inv.projectId);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-6 font-mono font-bold text-blue-600">
                        {inv.reference}
                        <div className="text-[10px] text-slate-400 font-normal">{inv.date}</div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-900">{client?.name || 'Client'}</div>
                        {proj && <div className="text-[11px] text-slate-500 font-mono">{proj.reference} - {proj.title}</div>}
                      </td>
                      <td className="py-4 px-6 font-bold text-slate-900 font-mono">{formatCurrency(inv.total, settings.currency)}</td>
                      <td className="py-4 px-6 font-bold text-emerald-600 font-mono">{formatCurrency(inv.amountPaid, settings.currency)}</td>
                      <td className="py-4 px-6 font-bold text-rose-600 font-mono">{formatCurrency(inv.balanceDue, settings.currency)}</td>
                      <td className="py-4 px-6 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          inv.status === 'payee' ? 'bg-emerald-100 text-emerald-800' : inv.status === 'partielle' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {inv.status === 'payee' ? msg(language, 'مدفوعة', 'Payée', 'Paid') : inv.status === 'partielle' ? msg(language, 'دفعة جزئية', 'Partielle', 'Partial') : msg(language, 'غير مدفوعة', 'Impayée', 'Unpaid')}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {inv.balanceDue > 0 && (
                            <button
                              type="button"
                              onClick={() => { setActiveInvoiceForPayment(inv); setPayAmount(inv.balanceDue); setPayRef(''); setIsPaymentModalOpen(true); }}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                            >
                              + {msg(language, 'تحصيل', 'Encaisser', 'Pay')}
                            </button>
                          )}
                          <button type="button" onClick={() => setViewingDoc({ type: 'facture', doc: inv })} className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-lg" title={msg(language, 'عرض', 'Voir', 'View')}><Eye className="w-4 h-4" /></button>
                          <button type="button" onClick={() => openEditInvoice(inv)} className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-slate-100 rounded-lg" title={msg(language, 'تعديل', 'Modifier', 'Edit')}><Edit className="w-4 h-4" /></button>
                          <button type="button" onClick={() => setPrintDoc({ type: 'facture', doc: inv, client })} className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg" title={msg(language, 'طباعة', 'Imprimer', 'Print')}><Printer className="w-4 h-4" /></button>
                          <button type="button" onClick={() => setDeletingTarget({ type: 'facture', id: inv.id, ref: inv.reference })} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-slate-100 rounded-lg" title={msg(language, 'حذف', 'Supprimer', 'Delete')}><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredInvoices.length === 0 && (
                  <tr><td colSpan={7} className="p-8 text-center text-slate-400">{msg(language, 'لا توجد فواتير مسجلة.', 'Aucune facture.', 'No invoices found.')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quotes Table */}
      {activeTab === 'devis' && (
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px] tracking-wider font-semibold">
                  <th className="py-3 px-6">{msg(language, 'مرجع العرض', 'RÉF. DEVIS', 'QUOTE REF')}</th>
                  <th className="py-3 px-6">{msg(language, 'العميل والمشروع', 'CLIENT & MISSION', 'CLIENT & PROJECT')}</th>
                  <th className="py-3 px-6">{msg(language, 'الصافي HT', 'MONTANT HT', 'SUBTOTAL')}</th>
                  <th className="py-3 px-6">{msg(language, 'الإجمالي TTC', 'TOTAL TTC', 'TOTAL')}</th>
                  <th className="py-3 px-6 text-center">{msg(language, 'الحالة', 'STATUT', 'STATUS')}</th>
                  <th className="py-3 px-6 text-center">{msg(language, 'إجراءات', 'ACTIONS', 'ACTIONS')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {filteredQuotes.map((q) => {
                  const client = getClient(q.clientId);
                  const proj = getProject(q.projectId);
                  return (
                    <tr key={q.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-6 font-mono font-bold text-blue-600">
                        {q.reference}
                        <div className="text-[10px] text-slate-400 font-normal">{q.validUntil}</div>
                      </td>
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-900">{client?.name || 'Client'}</div>
                        {proj && <div className="text-[11px] text-slate-500 font-mono">{proj.reference} - {proj.title}</div>}
                      </td>
                      <td className="py-4 px-6 font-medium text-slate-700 font-mono">{formatCurrency(q.subtotal, settings.currency)}</td>
                      <td className="py-4 px-6 font-bold text-slate-900 font-mono">{formatCurrency(q.total, settings.currency)}</td>
                      <td className="py-4 px-6 text-center">
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold">{q.status}</span>
                      </td>
                      <td className="py-4 px-6 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button type="button" onClick={() => handleConvertQuoteToInvoice(q)} className="px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
                            {msg(language, 'تحويل لفاتورة', 'Facturer →', 'Invoice →')}
                          </button>
                          <button type="button" onClick={() => setViewingDoc({ type: 'devis', doc: q })} className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-lg"><Eye className="w-4 h-4" /></button>
                          <button type="button" onClick={() => openEditQuote(q)} className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-slate-100 rounded-lg"><Edit className="w-4 h-4" /></button>
                          <button type="button" onClick={() => setPrintDoc({ type: 'devis', doc: q, client })} className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg"><Printer className="w-4 h-4" /></button>
                          <button type="button" onClick={() => setDeletingTarget({ type: 'devis', id: q.id, ref: q.reference })} className="p-1.5 text-slate-400 hover:text-red-600 rounded"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredQuotes.length === 0 && (
                  <tr><td colSpan={6} className="p-8 text-center text-slate-400">{msg(language, 'لا توجد عروض أتعاب.', 'Aucun devis.', 'No quotes found.')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quote or Invoice Form Modal */}
      {(isQuoteModalOpen || isInvoiceModalOpen) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid={isInvoiceModalOpen ? 'invoice-modal' : 'quote-modal'}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                {isInvoiceModalOpen
                  ? (editingInvoice ? msg(language, 'تعديل الفاتورة', 'Modifier la Facture', 'Edit Invoice') : msg(language, 'إنشاء فاتورة جديدة', 'Nouvelle Facture', 'New Invoice'))
                  : (editingQuote ? msg(language, 'تعديل عرض الأتعاب', 'Modifier le Devis', 'Edit Quote') : msg(language, 'إنشاء عرض أتعاب جديد', 'Nouveau Devis', 'New Quote'))}
              </h3>
              <button type="button" onClick={() => { setIsQuoteModalOpen(false); setIsInvoiceModalOpen(false); }}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-700" />
              </button>
            </div>

            <form onSubmit={isInvoiceModalOpen ? handleInvoiceSubmit : handleQuoteSubmit} className="p-6 overflow-y-auto space-y-4 flex-1">
              {formError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">{formError}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المرجع *', 'Référence *', 'Reference *')}</label>
                  <input type="text" value={docRef} onChange={(e) => setDocRef(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'العميل *', 'Client *', 'Client *')}</label>
                  <select value={docClientId} onChange={(e) => setDocClientId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المشروع', 'Projet', 'Project')}</label>
                  <select value={docProjectId} onChange={(e) => setDocProjectId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    <option value="">--</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.reference} - {p.title}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'تاريخ الإصدار', 'Date d’émission', 'Issue Date')}</label>
                  <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{isInvoiceModalOpen ? msg(language, 'تاريخ الاستحقاق', 'Échéance', 'Due Date') : msg(language, 'صالح إلى غاية', 'Valide jusqu’au', 'Valid Until')}</label>
                  <input type="date" value={docDueOrValidDate} onChange={(e) => setDocDueOrValidDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الرسم TVA (%)', 'TVA (%)', 'VAT (%)')}</label>
                  <input type="number" min="0" max="50" value={docTaxRate} onChange={(e) => setDocTaxRate(parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
                </div>
              </div>

              {/* Line Items */}
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800">{msg(language, 'بنود الخدمات والأتعاب', 'Lignes de prestations', 'Service Line Items')}</span>
                  <button type="button" onClick={handleAddItem} className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{msg(language, 'إضافة سطر', 'Ajouter ligne', 'Add Line')}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {docItems.map((it, idx) => (
                    <div key={it.id || idx} className="grid grid-cols-12 gap-2 items-center">
                      <input type="text" value={it.description} onChange={(e) => handleItemChange(idx, 'description', e.target.value)} placeholder={msg(language, 'بيان الخدمة', 'Désignation', 'Description')} className="col-span-5 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg" />
                      <input type="number" step="any" min="0.01" value={it.quantity} onChange={(e) => handleItemChange(idx, 'quantity', parseFloat(e.target.value) || 0)} className="col-span-2 px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg" />
                      <input type="text" value={it.unit} onChange={(e) => handleItemChange(idx, 'unit', e.target.value)} className="col-span-1 px-1.5 py-1.5 text-xs text-center bg-white border border-slate-200 rounded-lg" />
                      <input type="number" step="any" min="0" value={it.unitPrice} onChange={(e) => handleItemChange(idx, 'unitPrice', parseFloat(e.target.value) || 0)} className="col-span-2 px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg" />
                      <div className="col-span-1 text-end font-mono font-bold text-xs text-slate-800">{Math.round(it.total).toLocaleString()}</div>
                      <button type="button" onClick={() => handleRemoveItem(idx)} className="col-span-1 p-1 text-slate-400 hover:text-red-600 rounded"><Trash2 className="w-3.5 h-3.5 mx-auto" /></button>
                    </div>
                  ))}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap justify-end gap-6 text-xs font-mono">
                  <div><span className="text-slate-500">HT:</span> <strong className="text-slate-800">{formatCurrency(subtotal, settings.currency)}</strong></div>
                  <div><span className="text-slate-500">TVA ({docTaxRate}%):</span> <strong className="text-slate-800">{formatCurrency(taxAmount, settings.currency)}</strong></div>
                  <div><span className="text-slate-900 font-bold">TTC:</span> <strong className="text-blue-700 text-sm">{formatCurrency(total, settings.currency)}</strong></div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الشروط والملاحظات', 'Conditions & Notes', 'Terms & Notes')}</label>
                <textarea rows={2} value={docNotes} onChange={(e) => setDocNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => { setIsQuoteModalOpen(false); setIsInvoiceModalOpen(false); }} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} data-testid="save-billing-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ المستند', 'Enregistrer', 'Save Document')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Document Details Modal */}
      {viewingDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-600">{viewingDoc.type === 'facture' ? msg(language, 'فاتورة', 'FACTURE', 'INVOICE') : msg(language, 'عرض أتعاب', 'DEVIS', 'QUOTE')}</span>
                <h3 className="text-base font-bold text-slate-900">{viewingDoc.doc.reference}</h3>
              </div>
              <button type="button" onClick={() => setViewingDoc(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs bg-slate-50/50">
              <div className="grid grid-cols-2 gap-3">
                <div><span className="text-slate-400 block">{msg(language, 'العميل', 'Client', 'Client')}</span><strong>{getClient(viewingDoc.doc.clientId)?.name || '-'}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'التاريخ', 'Date', 'Date')}</span><strong className="font-mono">{viewingDoc.doc.date}</strong></div>
                <div><span className="text-slate-400 block">HT</span><strong className="font-mono">{formatCurrency(viewingDoc.doc.subtotal, settings.currency)}</strong></div>
                <div><span className="text-slate-400 block">TTC</span><strong className="font-mono text-blue-700">{formatCurrency(viewingDoc.doc.total, settings.currency)}</strong></div>
              </div>
              <div className="border border-slate-200 rounded-xl bg-white p-3 space-y-1">
                {viewingDoc.doc.items.map((it, i) => (
                  <div key={i} className="flex justify-between text-[11px]">
                    <span>{it.description} ({it.quantity} {it.unit})</span>
                    <span className="font-mono font-bold">{formatCurrency(it.total, settings.currency)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => setPrintDoc({ type: viewingDoc.type, doc: viewingDoc.doc, client: getClient(viewingDoc.doc.clientId) })} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">
                {msg(language, 'معاينة للطباعة', 'Imprimer', 'Print Preview')}
              </button>
              <button type="button" onClick={() => setViewingDoc(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {isPaymentModalOpen && activeInvoiceForPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <h3 className="text-base font-bold text-slate-900 mb-1">{msg(language, 'تسجيل دفعة مالية', 'Enregistrer un Règlement', 'Record Payment')}</h3>
            <p className="text-xs text-slate-500 mb-4">
              {activeInvoiceForPayment.reference} &middot; {msg(language, 'المتبقي:', 'Reste dû :', 'Due:')}{' '}
              <strong className="text-rose-600">{formatCurrency(activeInvoiceForPayment.balanceDue, settings.currency)}</strong>
            </p>
            <form onSubmit={handleAddPaymentSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, `المبلغ المحصل (${settings.currency}) *`, `Montant Reçu (${settings.currency}) *`, `Amount (${settings.currency}) *`)}</label>
                <input type="number" step="any" required value={payAmount} onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)} max={activeInvoiceForPayment.balanceDue} className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'طريقة الدفع', 'Mode de Paiement', 'Method')}</label>
                <select value={payMethod} onChange={(e: any) => setPayMethod(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                  <option value="virement">{msg(language, 'تحويل بنكي / CCP', 'Virement Bancaire', 'Bank Transfer')}</option>
                  <option value="cheque">{msg(language, 'صك بنكي', 'Chèque', 'Cheque')}</option>
                  <option value="especes">{msg(language, 'نقداً', 'Espèces', 'Cash')}</option>
                  <option value="mobile_money">{msg(language, 'دفع إلكتروني (بريدي موب)', 'Paiement mobile', 'Mobile Payment')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'مرجع العملية', 'Référence Transaction', 'Transaction Ref')}</label>
                <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl" />
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setIsPaymentModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl">{msg(language, 'تأكيد التحصيل', 'Confirmer', 'Confirm')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Print Preview */}
      {printDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 print:hidden">
              <span className="text-xs font-bold text-slate-800">{printDoc.doc.reference}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">
                  <Printer className="w-3.5 h-3.5" />
                  <span>{msg(language, 'طباعة', 'Imprimer PDF', 'Print PDF')}</span>
                </button>
                <button type="button" onClick={() => setPrintDoc(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded"><X className="w-5 h-5" /></button>
              </div>
            </div>
            <div className="p-8 overflow-y-auto space-y-6 text-slate-800 font-sans">
              <div className="flex justify-between items-start border-b border-slate-200 pb-6">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{settings.officeName}</h2>
                  <p className="text-xs text-slate-600">{settings.subTitle}</p>
                  <p className="text-xs text-slate-500 mt-1">{settings.cabinetLeader} &middot; {settings.orderNumber}</p>
                  <p className="text-xs text-slate-500">{settings.address}</p>
                </div>
                <div className="text-end">
                  <div className="text-2xl font-black text-blue-700 font-mono">{printDoc.type === 'facture' ? 'FACTURE' : 'DEVIS'}</div>
                  <div className="text-xs font-bold font-mono text-slate-800 mt-1">N° {printDoc.doc.reference}</div>
                  <div className="text-xs text-slate-500 font-mono">{printDoc.doc.date}</div>
                </div>
              </div>
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">{msg(language, 'العميل', 'CLIENT', 'CLIENT')}</span>
                <div className="text-sm font-bold text-slate-900 mt-0.5">{printDoc.client?.name || 'Client'}</div>
                <div className="text-xs text-slate-600">{printDoc.client?.address}</div>
              </div>
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-800 text-slate-800 text-[10px] font-bold">
                    <th className="py-2">{msg(language, 'البيان', 'Désignation', 'Description')}</th>
                    <th className="py-2 text-center w-16">{msg(language, 'الكمية', 'Qté', 'Qty')}</th>
                    <th className="py-2 text-center w-16">{msg(language, 'الوحدة', 'Unité', 'Unit')}</th>
                    <th className="py-2 text-end w-28">{msg(language, 'السعر', 'P.U', 'Price')}</th>
                    <th className="py-2 text-end w-28">{msg(language, 'المبلغ', 'Total HT', 'Total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono">
                  {printDoc.doc.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 font-sans font-medium text-slate-900">{it.description}</td>
                      <td className="py-2.5 text-center">{it.quantity}</td>
                      <td className="py-2.5 text-center font-sans">{it.unit}</td>
                      <td className="py-2.5 text-end">{Math.round(it.unitPrice).toLocaleString()}</td>
                      <td className="py-2.5 text-end font-bold">{Math.round(it.total).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-end pt-4 border-t border-slate-200">
                <div className="w-64 space-y-1.5 text-xs font-mono">
                  <div className="flex justify-between"><span>HT:</span><span>{formatCurrency(printDoc.doc.subtotal, settings.currency)}</span></div>
                  <div className="flex justify-between"><span>TVA ({printDoc.doc.taxRate}%):</span><span>{formatCurrency(printDoc.doc.taxAmount, settings.currency)}</span></div>
                  <div className="flex justify-between text-base font-bold pt-2 border-t border-slate-300">
                    <span>TTC:</span>
                    <span className="text-blue-700 font-black">{formatCurrency(printDoc.doc.total, settings.currency)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingTarget)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل أنت متأكد من حذف المستند "${deletingTarget?.ref}"؟`, `Supprimer définitivement "${deletingTarget?.ref}" ?`, `Delete document "${deletingTarget?.ref}"?`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingTarget(null)}
      />
    </div>
  );
};
