/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { QuantityTakeoffItem, QuantityCategory, UrbanStudy } from '../../types/index.ts';
import { calculateQuantityTakeoffTotals, formatCurrencyDZD } from '../../utils/urbanMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import {
  Receipt,
  Plus,
  Trash2,
  Printer,
  Layers,
  Hammer,
  Truck,
  Droplets,
  Zap,
  TreePine,
  Building,
  Eye,
  Edit3,
  X,
  Loader2,
  Search,
} from 'lucide-react';

interface QuantitiesCostViewProps {
  items: QuantityTakeoffItem[];
  studies: UrbanStudy[];
  language: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveItem: (item: QuantityTakeoffItem) => void | Promise<void>;
  onDeleteItem: (id: string) => void | Promise<void>;
}

export const QuantitiesCostView: React.FC<QuantitiesCostViewProps> = ({
  items,
  studies,
  language,
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveItem,
  onDeleteItem,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [taxRatePercent] = useState<number>(19);
  const [localSearch, setLocalSearch] = useState('');

  // CRUD Modal States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<QuantityTakeoffItem | null>(null);
  const [viewingItem, setViewingItem] = useState<QuantityTakeoffItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<QuantityTakeoffItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form Fields
  const [projectId, setProjectId] = useState('');
  const [category, setCategory] = useState<QuantityCategory>('voirie_chaussee');
  const [itemCode, setItemCode] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState<QuantityTakeoffItem['unit']>('m²');
  const [quantity, setQuantity] = useState('100');
  const [unitPriceDZD, setUnitPriceDZD] = useState('2500');
  const [notes, setNotes] = useState('');

  const effectiveSearch = (localSearch || globalSearch).trim().toLowerCase();

  const filteredItems = items.filter((it) => {
    const matchesCat = selectedCategory === 'all' || it.category === selectedCategory;
    const matchesSearch =
      !effectiveSearch ||
      it.itemCode.toLowerCase().includes(effectiveSearch) ||
      it.description.toLowerCase().includes(effectiveSearch);
    return matchesCat && matchesSearch;
  });

  const totals = calculateQuantityTakeoffTotals(items, taxRatePercent);

  const openAddModal = () => {
    setEditingItem(null);
    setFormError('');
    setProjectId(studies[0]?.id || 'study-001');
    setCategory('voirie_chaussee');
    setItemCode(`VRD-${String(items.length + 1).padStart(2, '0')}`);
    setDescription('');
    setUnit('m²');
    setQuantity('100');
    setUnitPriceDZD('2500');
    setNotes('');
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openAddModal();
  }, [quickCreateNonce]);

  const openEditModal = (it: QuantityTakeoffItem) => {
    setEditingItem(it);
    setFormError('');
    setProjectId(it.projectId);
    setCategory(it.category);
    setItemCode(it.itemCode);
    setDescription(it.description);
    setUnit(it.unit);
    setQuantity(String(it.quantity));
    setUnitPriceDZD(String(it.unitPriceDZD));
    setNotes(it.notes || '');
    setIsFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const qtyNum = parseFloat(quantity);
    const priceNum = parseFloat(unitPriceDZD);

    if (!itemCode.trim()) {
      setFormError(msg(language, 'يرجى إدخال رقم البند.', 'Veuillez saisir le code du poste.', 'Please enter item code.'));
      return;
    }
    if (!description.trim()) {
      setFormError(msg(language, 'يرجى إدخال بيان الأشغال.', 'Veuillez saisir la désignation.', 'Please enter item description.'));
      return;
    }
    if (isNaN(qtyNum) || qtyNum <= 0) {
      setFormError(msg(language, 'الكمية يجب أن تكون أكبر من 0.', 'La quantité doit être > 0.', 'Quantity must be > 0.'));
      return;
    }
    if (isNaN(priceNum) || priceNum < 0) {
      setFormError(msg(language, 'السعر الأحادي يجب أن يكون 0 أو أكثر.', 'Le prix unitaire doit être ≥ 0.', 'Unit price must be >= 0.'));
      return;
    }

    const itemToSave: QuantityTakeoffItem = {
      id: editingItem ? editingItem.id : `qty-${Date.now()}`,
      projectId: projectId || studies[0]?.id || 'study-001',
      category,
      itemCode: itemCode.trim(),
      description: description.trim(),
      unit,
      quantity: qtyNum,
      unitPriceDZD: priceNum,
      totalDZD: Math.round(qtyNum * priceNum),
      notes: notes.trim(),
    };

    try {
      setIsSaving(true);
      await onSaveItem(itemToSave);
      setIsFormOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ البند.', 'Erreur lors de la sauvegarde.', 'Failed to save item.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    try {
      setIsDeleting(true);
      await onDeleteItem(deletingItem.id);
      setDeletingItem(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const getCategoryIcon = (cat: QuantityCategory) => {
    switch (cat) {
      case 'terrassement': return <Truck className="w-4 h-4 text-amber-600" />;
      case 'voirie_chaussee': return <Hammer className="w-4 h-4 text-slate-700" />;
      case 'assainissement_pluvial':
      case 'eau_potable_aep': return <Droplets className="w-4 h-4 text-blue-600" />;
      case 'eclairage_public': return <Zap className="w-4 h-4 text-yellow-600" />;
      case 'espaces_verts': return <TreePine className="w-4 h-4 text-emerald-600" />;
      case 'equipements_batiment': return <Building className="w-4 h-4 text-purple-600" />;
      default: return <Layers className="w-4 h-4 text-slate-600" />;
    }
  };

  const categoryLabel = (cat: QuantityCategory) => {
    const map: Record<QuantityCategory, string> = {
      terrassement: msg(language, 'التهيئة والحفر', 'Terrassement', 'Earthworks'),
      voirie_chaussee: msg(language, 'الطرق والأرصفة', 'Voirie & Chaussées', 'Roads & Pavements'),
      assainissement_pluvial: msg(language, 'التطهير وصرف الأمطار', 'Assainissement', 'Drainage & Sewage'),
      eau_potable_aep: msg(language, 'المياه الصالحة (AEP)', 'Alimentation Eau (AEP)', 'Water Supply'),
      eclairage_public: msg(language, 'الإنارة والكهرباء', 'Éclairage Public', 'Street Lighting'),
      espaces_verts: msg(language, 'المساحات الخضراء', 'Espaces Verts', 'Green Spaces'),
      equipements_batiment: msg(language, 'التجهيزات المرافقة', 'Équipements', 'Facilities'),
    };
    return map[cat] || cat;
  };

  const previewTotal = Math.round((parseFloat(quantity) || 0) * (parseFloat(unitPriceDZD) || 0));

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center font-bold">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {msg(language, 'المقايسات وجداول الكميات والتكلفة (VRD & Métré)', 'Quantités & Estimation des Coûts VRD', 'Quantities & Cost Estimation (VRD)')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {msg(language, 'جدول الأسعار الأحادية والتفصيل التقديري لشبكات الطرق والتطهير والمياه', 'Bordereau des prix unitaires (BPU) et détail estimatif VRD', 'Unit price schedule (BPU) & VRD infrastructure cost estimation')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAddModal}
            data-testid="add-quantity-btn"
            className="flex items-center gap-2 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ بند أشغال جديد', '+ Nouveau poste', '+ New Item')}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-xl transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>{msg(language, 'طباعة BPU', 'Imprimer BPU', 'Print BPU')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">{msg(language, 'المجموع الصافي دون رسوم (HT)', 'Total Hors Taxes (HT)', 'Subtotal (Excl. Tax)')}</div>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">{formatCurrencyDZD(totals.grandTotalHT)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">{msg(language, `الرسم على القيمة المضافة (TVA ${taxRatePercent}%)`, `TVA (${taxRatePercent}%)`, `VAT (${taxRatePercent}%)`)}</div>
          <div className="text-xl font-black text-amber-600 mt-1 font-mono">{formatCurrencyDZD(totals.taxAmount)}</div>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-blue-800">{msg(language, 'التكلفة التقديرية الإجمالية (TTC)', 'Total Toutes Taxes (TTC)', 'Grand Total (Incl. Tax)')}</div>
          <div className="text-xl font-black text-blue-700 mt-1 font-mono">{formatCurrencyDZD(totals.grandTotalTTC)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">{msg(language, 'عدد بنود الأشغال', 'Nombre de postes', 'Line Items')}</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{items.length}</div>
        </div>
      </div>

      {/* Category & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'terrassement', 'voirie_chaussee', 'assainissement_pluvial', 'eau_potable_aep', 'eclairage_public', 'espaces_verts', 'equipements_batiment'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                selectedCategory === cat ? 'bg-blue-600 text-white shadow-xs' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat === 'all' ? msg(language, 'كافة بنود الأشغال', 'Tous les postes', 'All') : categoryLabel(cat)}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder={msg(language, 'بحث في البنود...', 'Rechercher un poste...', 'Search items...')}
            className="w-full ps-8 pe-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Takeoff Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
              <tr>
                <th className="p-3">{msg(language, 'رقم البند', 'Code', 'Code')}</th>
                <th className="p-3">{msg(language, 'بيان الأشغال والتوريدات', 'Désignation', 'Description')}</th>
                <th className="p-3">{msg(language, 'الصنف', 'Catégorie', 'Category')}</th>
                <th className="p-3 text-center">{msg(language, 'الوحدة', 'Unité', 'Unit')}</th>
                <th className="p-3 text-center">{msg(language, 'الكمية', 'Qté', 'Qty')}</th>
                <th className="p-3">{msg(language, 'السعر الأحادي (دج)', 'P.U (DZD HT)', 'Unit Price (DZD)')}</th>
                <th className="p-3">{msg(language, 'المجموع (دج)', 'Montant (DZD)', 'Total (DZD)')}</th>
                <th className="p-3 text-center">{msg(language, 'إجراءات', 'Actions', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((it) => (
                <tr key={it.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="p-3 font-mono font-bold text-blue-700">{it.itemCode}</td>
                  <td className="p-3 font-semibold text-slate-900">{it.description}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-1.5 text-slate-600 text-[11px]">
                      {getCategoryIcon(it.category)}
                      <span>{categoryLabel(it.category)}</span>
                    </div>
                  </td>
                  <td className="p-3 text-center font-mono font-bold">{it.unit}</td>
                  <td className="p-3 text-center font-mono font-bold">{it.quantity.toLocaleString()}</td>
                  <td className="p-3 font-mono font-semibold text-slate-700">{it.unitPriceDZD.toLocaleString()}</td>
                  <td className="p-3 font-mono font-black text-slate-900">{it.totalDZD.toLocaleString()} دج</td>
                  <td className="p-3">
                    <div className="flex items-center justify-center gap-1">
                      <button type="button" onClick={() => setViewingItem(it)} className="p-1.5 hover:bg-blue-50 text-slate-500 hover:text-blue-600 rounded-lg">
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => openEditModal(it)} className="p-1.5 hover:bg-amber-50 text-slate-500 hover:text-amber-600 rounded-lg">
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setDeletingItem(it)} className="p-1.5 hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded-lg">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    {msg(language, 'لا توجد بنود أشغال مسجلة.', 'Aucun poste enregistré.', 'No items found.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="quantity-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingItem ? msg(language, 'تعديل بند الأشغال', 'Modifier le poste', 'Edit Work Item') : msg(language, 'إضافة بند أشغال جديد', 'Nouveau poste VRD', 'New Work Item')}
              </h2>
              <button type="button" onClick={() => setIsFormOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'رقم البند *', 'Code *', 'Code *')}</label>
                  <input type="text" value={itemCode} onChange={(e) => setItemCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'القطاع / الصنف', 'Catégorie', 'Category')}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as QuantityCategory)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none">
                    <option value="terrassement">{categoryLabel('terrassement')}</option>
                    <option value="voirie_chaussee">{categoryLabel('voirie_chaussee')}</option>
                    <option value="assainissement_pluvial">{categoryLabel('assainissement_pluvial')}</option>
                    <option value="eau_potable_aep">{categoryLabel('eau_potable_aep')}</option>
                    <option value="eclairage_public">{categoryLabel('eclairage_public')}</option>
                    <option value="espaces_verts">{categoryLabel('espaces_verts')}</option>
                    <option value="equipements_batiment">{categoryLabel('equipements_batiment')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'بيان الأشغال والتوريدات *', 'Désignation des travaux *', 'Description *')}</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={msg(language, 'مثال: طبقة أساس بالحصى المكسور TUF 0/31.5', 'Ex: Couche de base en grave concassée 0/31.5', 'e.g. Crushed aggregate base course')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الوحدة', 'Unité', 'Unit')}</label>
                  <select value={unit} onChange={(e) => setUnit(e.target.value as QuantityTakeoffItem['unit'])} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono bg-white outline-none">
                    <option value="m²">m²</option>
                    <option value="m³">m³</option>
                    <option value="ml">ml</option>
                    <option value="u">u</option>
                    <option value="forfait">forfait</option>
                    <option value="tonne">tonne</option>
                    <option value="kg">kg</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'الكمية *', 'Quantité *', 'Quantity *')}</label>
                  <input type="number" step="0.01" min="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'السعر الأحادي (دج)', 'Prix unitaire (DZD)', 'Unit Price (DZD)')}</label>
                  <input type="number" step="1" min="0" value={unitPriceDZD} onChange={(e) => setUnitPriceDZD(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500" />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex items-center justify-between text-xs">
                <span className="font-bold text-blue-900">{msg(language, 'المبلغ التقديري للبند (HT):', 'Montant total estimé (HT) :', 'Estimated Line Total (HT):')}</span>
                <span className="font-mono font-black text-blue-700 text-sm">{formatCurrencyDZD(previewTotal)}</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{msg(language, 'ملاحظات تقنية', 'Observations techniques', 'Technical Notes')}</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500" />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button type="button" disabled={isSaving} onClick={() => setIsFormOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ البند', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Item Details Modal */}
      {viewingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-600">{viewingItem.itemCode}</span>
                <h2 className="text-sm font-bold text-slate-900">{viewingItem.description}</h2>
              </div>
              <button type="button" onClick={() => setViewingItem(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'الصنف', 'Catégorie', 'Category')}</span><strong>{categoryLabel(viewingItem.category)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الوحدة / الكمية', 'Unité / Qté', 'Unit / Qty')}</span><strong className="font-mono">{viewingItem.quantity.toLocaleString()} {viewingItem.unit}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'السعر الأحادي', 'Prix Unitaire', 'Unit Price')}</span><strong className="font-mono">{formatCurrencyDZD(viewingItem.unitPriceDZD)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الإجمالي (HT)', 'Montant HT', 'Total HT')}</span><strong className="font-mono text-blue-700">{formatCurrencyDZD(viewingItem.totalDZD)}</strong></div>
              {viewingItem.notes && <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'ملاحظات', 'Notes', 'Notes')}</span><p className="text-slate-700">{viewingItem.notes}</p></div>}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const it = viewingItem; setViewingItem(null); openEditModal(it); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingItem(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingItem)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل تريد حذف البند "${deletingItem?.itemCode} - ${deletingItem?.description}"؟`,
          `Supprimer le poste "${deletingItem?.itemCode}" ?`,
          `Delete item "${deletingItem?.itemCode}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingItem(null)}
      />
    </div>
  );
};
