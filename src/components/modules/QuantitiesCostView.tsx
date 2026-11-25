/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * BOQ / quantities & cost for the ACTIVE project/study only.
 * Total = Quantity × Unit price. Import / export CSV, printable BOQ document.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Download, Upload, Printer, Save, X } from 'lucide-react';
import type { OfficeSettings, QuantityCategory, QuantityTakeoffItem } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { BOQ_CATEGORIES, BOQ_UNITS, boqToCsv, buildBoqPrintHtml, computeBoqTotals, lineTotal, parseBoqCsv } from '../../utils/boqEngine.ts';

interface Props {
  items: QuantityTakeoffItem[];
  projectId: string;
  studyId: string;
  projectTitle: string;
  settings: OfficeSettings;
  language: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveItem: (i: QuantityTakeoffItem) => Promise<void> | void;
  onSaveItems: (i: QuantityTakeoffItem[]) => Promise<void> | void;
  onDeleteItem: (id: string) => Promise<void> | void;
}

const CAT_LABEL: Record<QuantityCategory, { ar: string; fr: string; en: string }> = {
  terrassement: { ar: 'الحفر والتسوية', fr: 'Terrassements', en: 'Earthworks' },
  voirie_chaussee: { ar: 'الطرق والأرصفة', fr: 'Voirie & chaussées', en: 'Roads & pavements' },
  assainissement_pluvial: { ar: 'التطهير وصرف الأمطار', fr: 'Assainissement', en: 'Drainage & sewer' },
  eau_potable_aep: { ar: 'مياه الشرب', fr: 'Eau potable (AEP)', en: 'Water supply' },
  eclairage_public: { ar: 'الإنارة العمومية', fr: 'Éclairage public', en: 'Public lighting' },
  espaces_verts: { ar: 'المساحات الخضراء', fr: 'Espaces verts', en: 'Green areas' },
  equipements_batiment: { ar: 'المباني والتجهيزات', fr: 'Bâtiments & équipements', en: 'Buildings & facilities' },
};

const cell = 'w-full px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white';

export const QuantitiesCostView: React.FC<Props> = ({ items, projectId, studyId, projectTitle, settings, language, globalSearch = '', quickCreateNonce = 0, onSaveItem, onSaveItems, onDeleteItem }) => {
  const [editing, setEditing] = useState<QuantityTakeoffItem | null>(null);
  const [importMsg, setImportMsg] = useState<string[]>([]);
  const catLabel = (c: QuantityCategory) => CAT_LABEL[c]?.[language] || c;
  const q = globalSearch.trim().toLowerCase();
  const shown = useMemo(() => items.filter((i) => !q || i.description.toLowerCase().includes(q) || i.itemCode.toLowerCase().includes(q)), [items, q]);
  const totals = computeBoqTotals(items, settings.defaultTaxRate ?? 0);
  const money = (v: number) => v.toLocaleString(language === 'en' ? 'en-US' : 'fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const newItem = (): QuantityTakeoffItem => ({
    id: `boq_${Date.now()}`,
    projectId,
    studyId,
    category: 'terrassement',
    itemCode: `ART-${String(items.length + 1).padStart(2, '0')}`,
    description: '',
    unit: 'm³',
    quantity: 0,
    unitPriceDZD: 0,
    totalDZD: 0,
    sourceRef: { kind: 'manual' },
  });

  useEffect(() => {
    if (quickCreateNonce > 0) setEditing(newItem());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickCreateNonce]);

  const save = async () => {
    if (!editing || !editing.description.trim()) return;
    await onSaveItem({ ...editing, totalDZD: lineTotal(editing) });
    setEditing(null);
  };

  const download = (content: string, name: string, type: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { items: imported, errors } = parseBoqCsv(await file.text(), projectId, studyId);
    if (imported.length) await onSaveItems(imported);
    setImportMsg([`${imported.length} ${msg(language, 'بند مستورد', 'ligne(s) importée(s)', 'line(s) imported')}`, ...errors.slice(0, 8)]);
  };

  const print = () => {
    const html = buildBoqPrintHtml({
      items,
      settings,
      projectTitle,
      categoryLabel: catLabel,
      dir: language === 'ar' ? 'rtl' : 'ltr',
      labels: {
        title: msg(language, 'جدول الكميات والأسعار', 'Devis quantitatif et estimatif', 'Bill of quantities'),
        code: msg(language, 'الرمز', 'N°', 'Code'),
        designation: msg(language, 'التعيين', 'Désignation', 'Description'),
        unit: msg(language, 'الوحدة', 'U', 'Unit'),
        qty: msg(language, 'الكمية', 'Quantité', 'Quantity'),
        price: msg(language, 'السعر الوحدوي', 'P.U.', 'Unit price'),
        total: msg(language, 'المبلغ', 'Montant', 'Amount'),
        subtotal: msg(language, 'المجموع الجزئي', 'Sous-total', 'Subtotal'),
        ht: msg(language, 'المجموع خارج الرسوم', 'Total HT', 'Total excl. tax'),
        tax: msg(language, 'الرسم على القيمة المضافة', 'TVA', 'VAT'),
        ttc: msg(language, 'المجموع بكل الرسوم', 'Total TTC', 'Total incl. tax'),
        date: msg(language, 'التاريخ', 'Date', 'Date'),
      },
    });
    const w = window.open('', '_blank');
    if (!w) {
      download(html, `BOQ_${projectTitle.replace(/[^\w-]+/g, '_')}.html`, 'text/html');
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  return (
    <div className="space-y-4" data-testid="boq-view">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-2">
        <button type="button" data-testid="boq-add" onClick={() => setEditing(newItem())} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">
          <Plus className="w-4 h-4" /> {msg(language, 'بند جديد', 'Nouvelle ligne', 'New line')}
        </button>
        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
          <Upload className="w-4 h-4" /> {msg(language, 'استيراد CSV', 'Importer CSV', 'Import CSV')}
          <input type="file" accept=".csv,.txt" onChange={handleImport} className="hidden" data-testid="boq-import" />
        </label>
        <button type="button" onClick={() => download('﻿' + boqToCsv(items), `BOQ_${projectTitle.replace(/[^\w-]+/g, '_')}.csv`, 'text/csv')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-xs font-bold">
          <Download className="w-4 h-4" /> CSV
        </button>
        <button type="button" disabled={!items.length} onClick={print} data-testid="boq-print" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> PDF
        </button>
        <span className="ms-auto text-[11px] text-slate-500">CSV: code;description;category;unit;quantity;unit_price</span>
      </div>

      {importMsg.length > 0 && (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-0.5">
          {importMsg.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
        </div>
      )}

      {editing && (
        <div className="bg-white rounded-2xl border border-blue-300 p-4 grid grid-cols-2 md:grid-cols-7 gap-2 items-end text-xs" data-testid="boq-editor">
          <label>{msg(language, 'الرمز', 'Code', 'Code')}<input className={cell} value={editing.itemCode} onChange={(e) => setEditing({ ...editing, itemCode: e.target.value })} /></label>
          <label className="md:col-span-2">{msg(language, 'التعيين', 'Désignation', 'Description')}<input className={cell} data-testid="boq-desc" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
          <label>{msg(language, 'الفئة', 'Lot', 'Category')}
            <select className={cell} value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as QuantityCategory })}>
              {BOQ_CATEGORIES.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
            </select>
          </label>
          <label>{msg(language, 'الوحدة', 'Unité', 'Unit')}
            <select className={cell} value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value as QuantityTakeoffItem['unit'] })}>
              {BOQ_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label>{msg(language, 'الكمية', 'Quantité', 'Quantity')}<input type="number" step="any" className={cell} data-testid="boq-qty" value={editing.quantity} onChange={(e) => setEditing({ ...editing, quantity: Number(e.target.value) || 0 })} /></label>
          <label>{msg(language, 'السعر الوحدوي', 'P.U.', 'Unit price')}<input type="number" step="any" className={cell} data-testid="boq-price" value={editing.unitPriceDZD} onChange={(e) => setEditing({ ...editing, unitPriceDZD: Number(e.target.value) || 0 })} /></label>
          <div className="md:col-span-7 flex items-center justify-between">
            <span className="font-mono">= {editing.quantity} × {editing.unitPriceDZD} = <strong>{money(lineTotal(editing))}</strong></span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border border-slate-200"><X className="w-4 h-4" /></button>
              <button type="button" onClick={save} data-testid="boq-save" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold"><Save className="w-4 h-4" /> {msg(language, 'حفظ', 'Enregistrer', 'Save')}</button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 overflow-x-auto">
        {items.length === 0 ? (
          <div className="text-xs text-slate-500 text-center py-8">{msg(language, 'لا توجد بنود لهذا المشروع.', 'Aucune ligne pour ce projet.', 'No lines for this project.')}</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="py-2 text-start">{msg(language, 'الرمز', 'Code', 'Code')}</th>
                <th className="py-2 text-start">{msg(language, 'التعيين', 'Désignation', 'Description')}</th>
                <th className="py-2 text-start">{msg(language, 'الفئة', 'Lot', 'Category')}</th>
                <th className="py-2">{msg(language, 'الوحدة', 'U', 'Unit')}</th>
                <th className="py-2 text-end">{msg(language, 'الكمية', 'Qté', 'Qty')}</th>
                <th className="py-2 text-end">{msg(language, 'ب.و', 'P.U.', 'Unit price')}</th>
                <th className="py-2 text-end">{msg(language, 'المبلغ', 'Montant', 'Amount')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((it) => (
                <tr key={it.id} className="border-b border-slate-50 hover:bg-slate-50 cursor-pointer" onClick={() => setEditing(it)}>
                  <td className="py-1.5 font-mono">{it.itemCode}</td>
                  <td className="py-1.5">{it.description}{it.sourceRef?.kind === 'vrd_network' && <span className="ms-1 text-[10px] text-emerald-700">VRD</span>}</td>
                  <td className="py-1.5 text-slate-500">{catLabel(it.category)}</td>
                  <td className="py-1.5 text-center">{it.unit}</td>
                  <td className="py-1.5 text-end font-mono">{money(it.quantity)}</td>
                  <td className={`py-1.5 text-end font-mono ${it.unitPriceDZD > 0 ? '' : 'text-amber-700'}`}>{it.unitPriceDZD > 0 ? money(it.unitPriceDZD) : msg(language, 'غير مسعّر', 'non chiffré', 'unpriced')}</td>
                  <td className="py-1.5 text-end font-mono font-bold">{money(lineTotal(it))}</td>
                  <td className="py-1.5 text-end">
                    <button type="button" onClick={(e) => { e.stopPropagation(); if (window.confirm(msg(language, 'حذف البند؟', 'Supprimer la ligne ?', 'Delete line?'))) onDeleteItem(it.id); }} className="p-1 text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="font-bold">
              <tr><td colSpan={6} className="pt-3 text-end">{msg(language, 'المجموع خارج الرسوم', 'Total HT', 'Total excl. tax')}</td><td className="pt-3 text-end font-mono">{money(totals.totalHT)}</td><td /></tr>
              <tr><td colSpan={6} className="text-end">TVA {totals.taxRatePct}%</td><td className="text-end font-mono">{money(totals.tax)}</td><td /></tr>
              <tr><td colSpan={6} className="text-end">{msg(language, 'المجموع بكل الرسوم', 'Total TTC', 'Total incl. tax')}</td><td className="text-end font-mono" data-testid="boq-ttc">{money(totals.totalTTC)} {settings.currency}</td><td /></tr>
            </tfoot>
          </table>
        )}
        {totals.unpricedLines > 0 && <p className="mt-2 text-[11px] text-amber-800">{totals.unpricedLines} {msg(language, 'بند بدون سعر: المجموع غير مكتمل.', 'ligne(s) sans prix : total incomplet.', 'line(s) without price: total is incomplete.')}</p>}
      </div>
    </div>
  );
};
