/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Site records: daily site reports (validated measurements → BOQ executed quantities, photos → Document
 * Center) and issues / quality / safety / RFI. Moved unchanged from the previous ConstructionView.
 */

import React, { useState } from 'react';
import { Plus, Trash2, Save, CheckCircle2, Camera } from 'lucide-react';
import type { ConstructionTask, DailySiteReport, QuantityTakeoffItem, SiteIssue, UrbanStudy } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { executedQuantitiesFromReports } from '../../utils/constructionEngine.ts';
import { createDocumentWithFile } from '../../services/documentStore.ts';

const cell = 'w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] bg-white';
const today = () => new Date().toISOString().slice(0, 10);

export const SiteRecordsPanel: React.FC<{
  tab: 'daily' | 'issues';
  projectId: string;
  study: UrbanStudy;
  tasks: ConstructionTask[];
  reports: DailySiteReport[];
  issues: SiteIssue[];
  boqItems: QuantityTakeoffItem[];
  language: Language;
  onSaveReport: (r: DailySiteReport) => Promise<void> | void;
  onDeleteReport: (id: string) => Promise<void> | void;
  onSaveIssue: (i: SiteIssue) => Promise<void> | void;
  onDeleteIssue: (id: string) => Promise<void> | void;
  onSaveBoqItems: (i: QuantityTakeoffItem[]) => Promise<void> | void;
}> = (p) => {
  const L = p.language;
  const tab = p.tab;
  const [report, setReport] = useState<DailySiteReport | null>(null);
  const [issue, setIssue] = useState<SiteIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const syncExecutedQuantities = async (reports: DailySiteReport[]) => {
    const ex = executedQuantitiesFromReports(reports);
    const changed = p.boqItems
      .filter((b) => (ex.get(b.id) || 0) !== (b.executedQuantity || 0))
      .map((b) => ({ ...b, executedQuantity: ex.get(b.id) || 0 }));
    if (changed.length) await p.onSaveBoqItems(changed);
  };

  const saveReport = async () => {
    if (!report || !report.workDone.trim()) return;
    await p.onSaveReport(report);
    const all = [...p.reports.filter((r) => r.id !== report.id), report];
    await syncExecutedQuantities(all);
    setReport(null);
  };

  const addPhoto = async (file: File | undefined) => {
    if (!file || !report) return;
    setBusy(true);
    setError('');
    try {
      const doc = await createDocumentWithFile({
        name: `${msg(L, 'صورة ورشة', 'Photo chantier', 'Site photo')} ${report.date} — ${file.name}`,
        category: 'photos',
        projectId: p.projectId,
        studyId: p.study.id,
        author: report.author,
        file,
      });
      setReport({ ...report, photoDocumentIds: [...report.photoDocumentIds, doc.id] });
    } catch (e: any) {
      setError(e?.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {tab === 'daily' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <button
            type="button"
            data-testid="report-add"
            onClick={() => setReport({ id: `dr_${Date.now()}`, projectId: p.projectId, studyId: p.study.id, date: today(), workDone: '', measurements: [], photoDocumentIds: [], author: '', validated: false, createdAt: new Date().toISOString() })}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" /> {msg(L, 'تقرير يومي', 'Rapport journalier', 'Daily report')}
          </button>

          {report && (
            <div className="p-3 rounded-xl border border-blue-300 space-y-2 text-[11px]" data-testid="report-editor">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <label>{msg(L, 'التاريخ', 'Date', 'Date')}<input type="date" className={cell} value={report.date} onChange={(e) => setReport({ ...report, date: e.target.value })} /></label>
                <label>{msg(L, 'المحرر', 'Rédacteur', 'Author')}<input className={cell} value={report.author} onChange={(e) => setReport({ ...report, author: e.target.value })} /></label>
                <label>{msg(L, 'الطقس', 'Météo', 'Weather')}<input className={cell} value={report.weather || ''} onChange={(e) => setReport({ ...report, weather: e.target.value })} /></label>
                <label>{msg(L, 'اليد العاملة', 'Effectif', 'Manpower')}<input type="number" min="0" className={cell} value={report.manpowerCount ?? ''} onChange={(e) => setReport({ ...report, manpowerCount: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
                <label className="flex items-center gap-1 mt-4"><input type="checkbox" data-testid="report-validated" checked={report.validated} onChange={(e) => setReport({ ...report, validated: e.target.checked })} /> {msg(L, 'مُصادق عليه', 'Validé', 'Validated')}</label>
              </div>
              <label className="block">{msg(L, 'الأشغال المنجزة', 'Travaux réalisés', 'Work done')}<textarea rows={2} className={cell} data-testid="report-work" value={report.workDone} onChange={(e) => setReport({ ...report, workDone: e.target.value })} /></label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <label>{msg(L, 'العتاد', 'Matériel', 'Equipment')}<input className={cell} value={report.equipmentNotes || ''} onChange={(e) => setReport({ ...report, equipmentNotes: e.target.value })} /></label>
                <label>{msg(L, 'المواد', 'Matériaux', 'Materials')}<input className={cell} value={report.materialsNotes || ''} onChange={(e) => setReport({ ...report, materialsNotes: e.target.value })} /></label>
              </div>
              <div className="space-y-1">
                <div className="font-bold">{msg(L, 'الكميات المنجزة (قياسات)', 'Quantités exécutées (mesures)', 'Executed quantities (measurements)')}</div>
                {report.measurements.map((m, i) => (
                  <div key={i} className="flex gap-2">
                    <select className={cell} value={m.boqItemId} onChange={(e) => setReport({ ...report, measurements: report.measurements.map((x, k) => (k === i ? { ...x, boqItemId: e.target.value } : x)) })}>
                      {p.boqItems.map((b) => <option key={b.id} value={b.id}>{b.itemCode} {b.description} ({b.unit})</option>)}
                    </select>
                    <input type="number" step="any" className={`${cell} w-28`} value={m.quantity} onChange={(e) => setReport({ ...report, measurements: report.measurements.map((x, k) => (k === i ? { ...x, quantity: Number(e.target.value) || 0 } : x)) })} />
                    <button type="button" onClick={() => setReport({ ...report, measurements: report.measurements.filter((_, k) => k !== i) })} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                <button type="button" disabled={!p.boqItems.length} onClick={() => setReport({ ...report, measurements: [...report.measurements, { boqItemId: p.boqItems[0].id, quantity: 0 }] })} className="text-blue-700 font-semibold disabled:opacity-40">
                  + {msg(L, 'قياس', 'Mesure', 'Measurement')}
                </button>
                {!p.boqItems.length && <span className="ms-2 text-amber-800">{msg(L, 'لا توجد بنود BOQ لهذا المشروع.', 'Aucune ligne de métré pour ce projet.', 'No BOQ lines for this project.')}</span>}
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 cursor-pointer font-semibold">
                  <Camera className="w-3.5 h-3.5" /> {msg(L, 'صورة', 'Photo', 'Photo')}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                <span>{report.photoDocumentIds.length} {msg(L, 'صورة (في مركز الوثائق)', 'photo(s) (Centre documentaire)', 'photo(s) (Document Center)')}</span>
                <div className="ms-auto flex gap-2">
                  <button type="button" onClick={() => setReport(null)} className="px-3 py-1 rounded-lg border border-slate-200">{msg(L, 'إلغاء', 'Annuler', 'Cancel')}</button>
                  <button type="button" disabled={busy} data-testid="report-save" onClick={saveReport} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 text-white font-bold"><Save className="w-3.5 h-3.5" /> {msg(L, 'حفظ', 'Enregistrer', 'Save')}</button>
                </div>
              </div>
              {!report.validated && <p className="text-amber-800">{msg(L, 'لا تُحتسب القياسات في التقدم إلا بعد المصادقة.', 'Les mesures ne comptent dans l’avancement qu’après validation.', 'Measurements count towards progress only once validated.')}</p>}
            </div>
          )}

          {p.reports.map((r) => (
            <div key={r.id} className="p-2.5 rounded-xl border border-slate-200 text-[11px] flex justify-between gap-2 cursor-pointer hover:bg-slate-50" onClick={() => setReport(r)}>
              <div>
                <div className="font-bold">{r.date} {r.validated ? <CheckCircle2 className="inline w-3.5 h-3.5 text-emerald-600" /> : <span className="text-amber-700">({msg(L, 'غير مصادق', 'non validé', 'not validated')})</span>}</div>
                <div className="text-slate-600">{r.workDone}</div>
                <div className="text-slate-400">{r.measurements.length} {msg(L, 'قياس', 'mesure(s)', 'measurement(s)')} · {r.photoDocumentIds.length} photo(s){r.manpowerCount != null ? ` · ${r.manpowerCount} pers.` : ''}</div>
              </div>
              <button type="button" onClick={async (e) => { e.stopPropagation(); if (!window.confirm(msg(L, 'حذف التقرير؟', 'Supprimer le rapport ?', 'Delete report?'))) return; await p.onDeleteReport(r.id); await syncExecutedQuantities(p.reports.filter((x) => x.id !== r.id)); }} className="text-rose-600 self-start"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}

      {tab === 'issues' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <button type="button" data-testid="issue-add" onClick={() => setIssue({ id: `iss_${Date.now()}`, projectId: p.projectId, studyId: p.study.id, kind: 'issue', title: '', severity: 'medium', status: 'open', raisedOn: today() })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">
            <Plus className="w-3.5 h-3.5" /> {msg(L, 'مشكلة / عدم مطابقة', 'Problème / non-conformité', 'Issue / non-conformity')}
          </button>
          {issue && (
            <div className="p-3 rounded-xl border border-blue-300 grid grid-cols-2 md:grid-cols-6 gap-2 text-[11px]">
              <label className="md:col-span-2">{msg(L, 'العنوان', 'Titre', 'Title')}<input className={cell} value={issue.title} onChange={(e) => setIssue({ ...issue, title: e.target.value })} /></label>
              <label>{msg(L, 'النوع', 'Type', 'Type')}
                <select className={cell} value={issue.kind} onChange={(e) => setIssue({ ...issue, kind: e.target.value as SiteIssue['kind'] })}>
                  <option value="issue">{msg(L, 'مشكلة', 'Problème', 'Issue')}</option>
                  <option value="quality_nc">{msg(L, 'عدم مطابقة جودة', 'Non-conformité qualité', 'Quality NC')}</option>
                  <option value="safety">{msg(L, 'سلامة', 'Sécurité', 'Safety')}</option>
                  <option value="rfi">RFI</option>
                </select>
              </label>
              <label>{msg(L, 'الخطورة', 'Gravité', 'Severity')}
                <select className={cell} value={issue.severity} onChange={(e) => setIssue({ ...issue, severity: e.target.value as SiteIssue['severity'] })}>
                  <option value="low">low</option><option value="medium">medium</option><option value="high">high</option><option value="critical">critical</option>
                </select>
              </label>
              <label>{msg(L, 'الحالة', 'Statut', 'Status')}
                <select className={cell} value={issue.status} onChange={(e) => setIssue({ ...issue, status: e.target.value as SiteIssue['status'], closedOn: e.target.value === 'closed' ? today() : undefined })}>
                  <option value="open">{msg(L, 'مفتوحة', 'Ouvert', 'Open')}</option><option value="in_progress">{msg(L, 'قيد المعالجة', 'En traitement', 'In progress')}</option><option value="closed">{msg(L, 'مغلقة', 'Clos', 'Closed')}</option>
                </select>
              </label>
              <label>{msg(L, 'النشاط', 'Activité', 'Task')}
                <select className={cell} value={issue.taskId || ''} onChange={(e) => setIssue({ ...issue, taskId: e.target.value || undefined })}>
                  <option value="">—</option>
                  {p.tasks.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
                </select>
              </label>
              <label className="md:col-span-6">{msg(L, 'الوصف', 'Description', 'Description')}<textarea rows={2} className={cell} value={issue.description || ''} onChange={(e) => setIssue({ ...issue, description: e.target.value })} /></label>
              <div className="md:col-span-6 flex justify-end gap-2">
                <button type="button" onClick={() => setIssue(null)} className="px-3 py-1 rounded-lg border border-slate-200">{msg(L, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="button" onClick={async () => { if (!issue.title.trim()) return; await p.onSaveIssue(issue); setIssue(null); }} className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold">{msg(L, 'حفظ', 'Enregistrer', 'Save')}</button>
              </div>
            </div>
          )}
          {p.issues.map((i) => (
            <div key={i.id} onClick={() => setIssue(i)} className={`p-2.5 rounded-xl border text-[11px] cursor-pointer flex justify-between ${i.status === 'closed' ? 'opacity-60 border-slate-200' : i.severity === 'critical' || i.severity === 'high' ? 'border-rose-200 bg-rose-50' : 'border-slate-200'}`}>
              <span><strong>{i.title}</strong> · {i.kind} · {i.severity} · {i.status} · {i.raisedOn}</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); p.onDeleteIssue(i.id); }} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}

    </>
  );
};
