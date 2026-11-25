/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Bill of quantities: Total = Quantity × Unit price (always recomputed, never read from a stale field).
 */

import type { OfficeSettings, QuantityCategory, QuantityTakeoffItem } from '../types/index.ts';

export const BOQ_CATEGORIES: QuantityCategory[] = [
  'terrassement',
  'voirie_chaussee',
  'assainissement_pluvial',
  'eau_potable_aep',
  'eclairage_public',
  'espaces_verts',
  'equipements_batiment',
];

export const BOQ_UNITS: QuantityTakeoffItem['unit'][] = ['m³', 'm²', 'ml', 'u', 'forfait', 'tonne', 'kg'];

export const lineTotal = (it: Pick<QuantityTakeoffItem, 'quantity' | 'unitPriceDZD'>) =>
  Math.round((Number(it.quantity) || 0) * (Number(it.unitPriceDZD) || 0) * 100) / 100;

export interface BoqTotals {
  byCategory: Record<string, number>;
  totalHT: number;
  taxRatePct: number;
  tax: number;
  totalTTC: number;
  unpricedLines: number;
  executedValue: number;
  progressPct: number | null;
}

export function computeBoqTotals(items: QuantityTakeoffItem[], taxRatePct: number): BoqTotals {
  const byCategory: Record<string, number> = {};
  let ht = 0;
  let unpriced = 0;
  let executed = 0;
  for (const it of items) {
    const t = lineTotal(it);
    byCategory[it.category] = (byCategory[it.category] || 0) + t;
    ht += t;
    if (!(it.unitPriceDZD > 0)) unpriced++;
    if (it.executedQuantity !== undefined) executed += Math.min(it.executedQuantity, it.quantity) * (it.unitPriceDZD || 0);
  }
  const tax = Math.round(ht * taxRatePct) / 100;
  return {
    byCategory,
    totalHT: Math.round(ht * 100) / 100,
    taxRatePct,
    tax,
    totalTTC: Math.round((ht + tax) * 100) / 100,
    unpricedLines: unpriced,
    executedValue: Math.round(executed * 100) / 100,
    progressPct: ht > 0 ? (executed / ht) * 100 : null,
  };
}

const CSV_HEAD = ['code', 'description', 'category', 'unit', 'quantity', 'unit_price', 'total'];

export function boqToCsv(items: QuantityTakeoffItem[]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [CSV_HEAD.join(';'), ...items.map((i) => [i.itemCode, i.description, i.category, i.unit, i.quantity, i.unitPriceDZD, lineTotal(i)].map(esc).join(';'))].join('\n');
}

/** Parses a CSV (code;description;category;unit;quantity;unit_price). Invalid rows are reported, not guessed. */
export function parseBoqCsv(text: string, projectId: string, studyId?: string): { items: QuantityTakeoffItem[]; errors: string[] } {
  const errors: string[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { items: [], errors: ['Empty file'] };
  const delim = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const split = (l: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') {
        if (q && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (c === delim && !q) {
        out.push(cur);
        cur = '';
      } else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const has = head.includes('description') || head.includes('code');
  const idx = (names: string[], def: number) => {
    const i = head.findIndex((h) => names.includes(h));
    return has ? i : def;
  };
  const iCode = idx(['code', 'item', 'n°'], 0);
  const iDesc = idx(['description', 'designation', 'désignation'], 1);
  const iCat = idx(['category', 'categorie', 'catégorie', 'lot'], 2);
  const iUnit = idx(['unit', 'unite', 'unité', 'u'], 3);
  const iQty = idx(['quantity', 'quantite', 'quantité', 'qte'], 4);
  const iPrice = idx(['unit_price', 'pu', 'prix', 'price'], 5);
  const items: QuantityTakeoffItem[] = [];
  const ts = Date.now();
  for (let r = has ? 1 : 0; r < lines.length; r++) {
    const c = split(lines[r]);
    const qty = Number(String(c[iQty] ?? '').replace(/\s/g, '').replace(',', '.'));
    const price = Number(String(c[iPrice] ?? '0').replace(/\s/g, '').replace(',', '.'));
    const desc = c[iDesc] || '';
    if (!desc || !Number.isFinite(qty)) {
      errors.push(`Row ${r + 1}: missing description or invalid quantity`);
      continue;
    }
    const cat = (BOQ_CATEGORIES as string[]).includes(c[iCat]) ? (c[iCat] as QuantityCategory) : 'terrassement';
    if (!(BOQ_CATEGORIES as string[]).includes(c[iCat])) errors.push(`Row ${r + 1}: unknown category "${c[iCat] ?? ''}" → terrassement`);
    const unit = (BOQ_UNITS as string[]).includes(c[iUnit]) ? (c[iUnit] as QuantityTakeoffItem['unit']) : 'u';
    const it: QuantityTakeoffItem = {
      id: `boq_imp_${ts}_${r}`,
      projectId,
      studyId,
      category: cat,
      itemCode: c[iCode] || `IMP-${r}`,
      description: desc,
      unit,
      quantity: qty,
      unitPriceDZD: Number.isFinite(price) ? price : 0,
      totalDZD: 0,
      sourceRef: { kind: 'import' },
    };
    it.totalDZD = lineTotal(it);
    items.push(it);
  }
  return { items, errors };
}

const escHtml = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Builds a standalone printable BOQ document (A4, real table – not a screenshot of the app). */
export function buildBoqPrintHtml(params: {
  items: QuantityTakeoffItem[];
  settings: OfficeSettings;
  projectTitle: string;
  categoryLabel: (c: QuantityCategory) => string;
  labels: { title: string; code: string; designation: string; unit: string; qty: string; price: string; total: string; subtotal: string; ht: string; tax: string; ttc: string; date: string };
  dir: 'rtl' | 'ltr';
}): string {
  const { items, settings, labels } = params;
  const totals = computeBoqTotals(items, settings.defaultTaxRate ?? 0);
  const money = (v: number) => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const groups = BOQ_CATEGORIES.filter((c) => items.some((i) => i.category === c));
  const rows = groups
    .map((c) => {
      const its = items.filter((i) => i.category === c);
      return (
        `<tr class="cat"><td colspan="6">${escHtml(params.categoryLabel(c))}</td></tr>` +
        its
          .map(
            (i) =>
              `<tr><td>${escHtml(i.itemCode)}</td><td>${escHtml(i.description)}</td><td class="c">${escHtml(i.unit)}</td><td class="n">${money(i.quantity)}</td><td class="n">${money(i.unitPriceDZD)}</td><td class="n">${money(lineTotal(i))}</td></tr>`
          )
          .join('') +
        `<tr class="sub"><td colspan="5">${escHtml(labels.subtotal)} — ${escHtml(params.categoryLabel(c))}</td><td class="n">${money(totals.byCategory[c] || 0)}</td></tr>`
      );
    })
    .join('');
  return `<!doctype html><html dir="${params.dir}"><head><meta charset="utf-8"><title>${escHtml(labels.title)} — ${escHtml(params.projectTitle)}</title>
<style>
@page{size:A4;margin:14mm}body{font-family:Arial,'Segoe UI',sans-serif;font-size:11px;color:#111}
h1{font-size:16px;margin:0 0 4px}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px}th{background:#eee}
td.n{text-align:right;font-family:monospace;white-space:nowrap}td.c{text-align:center}tr.cat td{background:#f3f4f6;font-weight:bold}
tr.sub td{font-weight:bold;background:#fafafa}.tot td{font-weight:bold}.tot td:first-child{text-align:right}
</style></head><body>
<div class="hdr"><div><strong>${escHtml(settings.officeName)}</strong><br>${escHtml(settings.address)}<br>${escHtml(settings.phone)} ${escHtml(settings.email)}<br>${escHtml(settings.taxId)}</div>
<div style="text-align:end"><h1>${escHtml(labels.title)}</h1>${escHtml(params.projectTitle)}<br>${escHtml(labels.date)}: ${new Date().toISOString().slice(0, 10)}</div></div>
<table><thead><tr><th>${escHtml(labels.code)}</th><th>${escHtml(labels.designation)}</th><th>${escHtml(labels.unit)}</th><th>${escHtml(labels.qty)}</th><th>${escHtml(labels.price)}</th><th>${escHtml(labels.total)}</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot class="tot"><tr><td colspan="5">${escHtml(labels.ht)}</td><td class="n">${money(totals.totalHT)}</td></tr>
<tr><td colspan="5">${escHtml(labels.tax)} (${totals.taxRatePct}%)</td><td class="n">${money(totals.tax)}</td></tr>
<tr><td colspan="5">${escHtml(labels.ttc)}</td><td class="n">${money(totals.totalTTC)} ${escHtml(settings.currency)}</td></tr></tfoot></table>
<script>window.onload=function(){window.print()}</script></body></html>`;
}
