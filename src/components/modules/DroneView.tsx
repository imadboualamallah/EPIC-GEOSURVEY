/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drone photogrammetry workflow:
 *   images → QC → NodeODM processing → orthophoto / DSM / DTM / point cloud → Document Center.
 * If no NodeODM engine is configured the module says so: nothing is simulated,
 * no fake terrain, no fake volumes.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Plane, Upload, Play, RefreshCw, Download, Trash2, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import type { DroneMission, TerrainModelItem, UrbanStudy } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { runImageQc, ImageQcItem } from '../../utils/droneImageQc.ts';
import { fetchEngineStatus } from '../../services/engineStatus.ts';
import { createDocumentWithFile } from '../../services/documentStore.ts';

const PRODUCTS: Array<{ asset: string; kind: DroneMission['products'][number]['kind']; label: string }> = [
  { asset: 'orthophoto.tif', kind: 'orthophoto', label: 'Orthophoto (GeoTIFF)' },
  { asset: 'dsm.tif', kind: 'dsm', label: 'DSM (GeoTIFF)' },
  { asset: 'dtm.tif', kind: 'dtm', label: 'DTM (GeoTIFF)' },
  { asset: 'georeferenced_model.laz', kind: 'point_cloud', label: 'Point cloud (LAZ)' },
  { asset: 'report.pdf', kind: 'report', label: 'Processing report (PDF)' },
];

// NodeODM status codes: 10 queued, 20 running, 30 failed, 40 completed, 50 canceled
const ODM_STATE: Record<number, DroneMission['state']> = { 10: 'queued', 20: 'running', 30: 'failed', 40: 'completed', 50: 'canceled' };

export const DroneView: React.FC<{
  projectId: string;
  study: UrbanStudy;
  missions: DroneMission[];
  terrainModels: TerrainModelItem[];
  language: Language;
  onSaveMission: (m: DroneMission) => Promise<void> | void;
  onSaveMissionSilent: (m: DroneMission) => Promise<void> | void;
  onDeleteMission: (id: string) => Promise<void> | void;
  onDocumentsChanged: () => Promise<void> | void;
  onDeleteTerrainModel: (id: string) => Promise<void> | void;
}> = ({ projectId, study, missions, terrainModels, language: L, onSaveMission, onSaveMissionSilent, onDeleteMission, onDocumentsChanged, onDeleteTerrainModel }) => {
  const [engineOk, setEngineOk] = useState<boolean | null>(null);
  const [title, setTitle] = useState('');
  const [captureDate, setCaptureDate] = useState(new Date().toISOString().slice(0, 10));
  const [qc, setQc] = useState<{ items: ImageQcItem[]; accepted: File[]; totalBytes: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchEngineStatus()
      .then((s) => setEngineOk(s.nodeodm.configured))
      .catch(() => setEngineOk(false));
  }, []);

  const onPick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy('qc');
    setQc(await runImageQc(Array.from(files)));
    setBusy(null);
  };

  const submit = async () => {
    if (!qc || qc.accepted.length < 5) return;
    setError('');
    const mission: DroneMission = {
      id: `drone_${Date.now()}`,
      projectId,
      studyId: study.id,
      title: title.trim() || `${msg(L, 'مهمة درون', 'Mission drone', 'Drone mission')} ${captureDate}`,
      captureDate,
      crs: study.crs,
      imageCount: qc.accepted.length,
      imageQc: {
        checkedAt: new Date().toISOString(),
        total: qc.items.length,
        jpeg: qc.items.filter((i) => i.isJpeg).length,
        rejected: qc.items.filter((i) => i.reason).map((i) => ({ name: i.name, reason: i.reason! })),
        totalBytes: qc.totalBytes,
      },
      engine: 'nodeodm',
      state: 'not_submitted',
      products: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!engineOk) {
      await onSaveMission({ ...mission, state: 'engine_not_configured', lastMessage: 'NODEODM_URL not configured' });
      setQc(null);
      return;
    }
    setBusy('upload');
    try {
      const fd = new FormData();
      qc.accepted.forEach((f) => fd.append('images', f, f.name));
      fd.append('options', JSON.stringify([{ name: 'dsm', value: true }, { name: 'dtm', value: true }]));
      const res = await fetch('/api/drone/task/new', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        await onSaveMission({ ...mission, state: res.status === 501 ? 'engine_not_configured' : 'failed', lastMessage: data.error || `HTTP ${res.status}` });
      } else {
        await onSaveMission({ ...mission, state: 'queued', engineTaskId: data.uuid });
      }
      setQc(null);
    } catch (e: any) {
      setError(e?.message || 'Upload failed');
    } finally {
      setBusy(null);
    }
  };

  const refresh = async (m: DroneMission) => {
    if (!m.engineTaskId) return;
    setBusy(m.id);
    try {
      const res = await fetch(`/api/drone/task/${m.engineTaskId}/info`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const code = data.info?.status?.code as number;
      await onSaveMissionSilent({
        ...m,
        state: ODM_STATE[code] || m.state,
        progressPct: typeof data.info?.progress === 'number' ? data.info.progress : m.progressPct,
        lastMessage: data.info?.status?.errorMessage || undefined,
        updatedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      setError(e?.message || 'Status failed');
    } finally {
      setBusy(null);
    }
  };

  const importProducts = async (m: DroneMission) => {
    if (!m.engineTaskId) return;
    setBusy(m.id);
    const products: DroneMission['products'] = [...m.products];
    const missing: string[] = [];
    for (const p of PRODUCTS) {
      if (products.some((x) => x.fileName === p.asset)) continue;
      const res = await fetch(`/api/drone/task/${m.engineTaskId}/download/${p.asset}`);
      if (!res.ok) {
        missing.push(p.asset);
        continue;
      }
      const blob = await res.blob();
      const file = new File([blob], `${m.title.replace(/[^\w-]+/g, '_')}_${p.asset}`, { type: blob.type || 'application/octet-stream' });
      try {
        const doc = await createDocumentWithFile({ name: `${m.title} — ${p.label}`, category: p.kind === 'report' ? 'reports' : 'gis', projectId, studyId: study.id, author: 'NodeODM', file });
        products.push({ kind: p.kind, documentId: doc.id, fileName: p.asset });
      } catch (e: any) {
        missing.push(`${p.asset} (${e?.message})`);
      }
    }
    await onSaveMission({ ...m, products, lastMessage: missing.length ? `Not available: ${missing.join(', ')}` : undefined, updatedAt: new Date().toISOString() });
    await onDocumentsChanged();
    setBusy(null);
  };

  return (
    <div className="space-y-4" data-testid="drone-view">
      {engineOk === false && (
        <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 flex items-start gap-2" data-testid="drone-engine-not-configured">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>{msg(L, 'المحرك غير مهيأ', 'Moteur non configuré', 'Engine not configured')}</strong> —{' '}
            {msg(
              L,
              'المعالجة الفوتوغرامترية تتطلب خادم NodeODM (متغير البيئة NODEODM_URL). يمكن فحص الصور وتسجيل المهمة، لكن لا تُنتج أي صورة مصححة أو نموذج رقمي.',
              'La photogrammétrie nécessite un serveur NodeODM (variable NODEODM_URL). Vous pouvez contrôler les images et enregistrer la mission, mais aucun orthophoto ni MNT ne sera produit.',
              'Photogrammetry requires a NodeODM server (NODEODM_URL environment variable). You can check images and register the mission, but no orthophoto or DEM will be produced.'
            )}
          </span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="flex-1 min-w-[200px]">
            {msg(L, 'اسم المهمة', 'Nom de la mission', 'Mission name')}
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="block w-full px-2 py-1.5 border border-slate-200 rounded-lg" />
          </label>
          <label>
            {msg(L, 'تاريخ الالتقاط', 'Date de prise de vue', 'Capture date')}
            <input type="date" value={captureDate} onChange={(e) => setCaptureDate(e.target.value)} className="block px-2 py-1.5 border border-slate-200 rounded-lg" />
          </label>
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 font-bold">
            <Upload className="w-4 h-4" /> {msg(L, 'اختيار الصور', 'Choisir les images', 'Select images')}
          </button>
          <input ref={fileRef} type="file" multiple accept="image/jpeg" className="hidden" onChange={(e) => { onPick(e.target.files); e.target.value = ''; }} data-testid="drone-images" />
        </div>

        {busy === 'qc' && <div className="text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 inline animate-spin" /> QC…</div>}
        {qc && (
          <div className="space-y-2" data-testid="drone-qc">
            <div className="text-xs font-mono">
              {qc.items.length} {msg(L, 'صورة', 'images', 'images')} · {qc.accepted.length} {msg(L, 'مقبولة', 'acceptées', 'accepted')} · {(qc.totalBytes / 1048576).toFixed(1)} MB · GPS EXIF: {qc.items.filter((i) => i.hasGps).length}/{qc.items.length}
            </div>
            {qc.items.filter((i) => i.reason || !i.hasGps).slice(0, 10).map((i) => (
              <div key={i.name} className="text-[11px] text-amber-800">• {i.name}: {i.reason || msg(L, 'بدون إحداثيات GPS في EXIF', 'pas de GPS EXIF', 'no GPS in EXIF')}</div>
            ))}
            {qc.accepted.length < 5 && <div className="text-[11px] text-rose-700">{msg(L, 'يلزم 5 صور صالحة على الأقل.', 'Au moins 5 images valides sont nécessaires.', 'At least 5 valid images are required.')}</div>}
            <button type="button" disabled={qc.accepted.length < 5 || busy === 'upload'} onClick={submit} data-testid="drone-submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold disabled:opacity-40">
              {busy === 'upload' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {engineOk ? msg(L, 'إرسال للمعالجة', 'Lancer le traitement', 'Submit for processing') : msg(L, 'تسجيل المهمة (بدون معالجة)', 'Enregistrer la mission (sans traitement)', 'Register mission (no processing)')}
            </button>
          </div>
        )}
        {error && <div className="text-xs text-rose-700">{error}</div>}
      </div>

      <div className="space-y-2">
        {missions.map((m) => (
          <div key={m.id} className="bg-white rounded-2xl border border-slate-200 p-3 text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div>
              <div className="font-bold flex items-center gap-1.5">
                <Plane className="w-4 h-4 text-slate-500" /> {m.title}
              </div>
              <div className="text-slate-500">
                {m.captureDate} · {m.imageCount} img · <strong className={m.state === 'completed' ? 'text-emerald-700' : m.state === 'failed' || m.state === 'engine_not_configured' ? 'text-rose-700' : 'text-blue-700'}>{m.state}</strong>
                {m.progressPct != null && m.state === 'running' ? ` ${m.progressPct.toFixed(0)}%` : ''}
                {m.lastMessage ? ` · ${m.lastMessage}` : ''}
              </div>
              {m.products.length > 0 && <div className="text-emerald-700 mt-1"><CheckCircle2 className="w-3.5 h-3.5 inline" /> {m.products.map((p) => p.kind).join(', ')} → {msg(L, 'مركز الوثائق', 'Centre documentaire', 'Document Center')}</div>}
            </div>
            <div className="flex gap-1.5">
              {m.engineTaskId && m.state !== 'completed' && (
                <button type="button" onClick={() => refresh(m)} disabled={busy === m.id} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 font-semibold">
                  <RefreshCw className={`w-3.5 h-3.5 ${busy === m.id ? 'animate-spin' : ''}`} /> {msg(L, 'الحالة', 'Statut', 'Status')}
                </button>
              )}
              {m.state === 'completed' && (
                <button type="button" onClick={() => importProducts(m)} disabled={busy === m.id} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">
                  <Download className="w-3.5 h-3.5" /> {msg(L, 'استيراد المنتجات', 'Importer les produits', 'Import products')}
                </button>
              )}
              <button type="button" onClick={() => window.confirm(msg(L, 'حذف المهمة؟', 'Supprimer la mission ?', 'Delete mission?')) && onDeleteMission(m.id)} className="p-1.5 rounded-lg border border-rose-200 text-rose-600">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
        {missions.length === 0 && <div className="text-xs text-slate-500 text-center py-4">{msg(L, 'لا توجد مهام درون.', 'Aucune mission drone.', 'No drone missions.')}</div>}
      </div>

      {terrainModels.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <div className="text-xs font-bold text-slate-700">{msg(L, 'سجلات نماذج التضاريس (من تحليل التضاريس أو إدخالات قديمة يدوية)', 'Fiches de modèles de terrain (analyse de terrain ou anciennes saisies manuelles)', 'Terrain model records (from terrain analysis or legacy manual entries)')}</div>
          {terrainModels.map((t) => (
            <div key={t.id} className="flex justify-between text-[11px] border-t border-slate-100 pt-1">
              <span>{t.title} · {t.type} · {t.captureDate}{t.cutVolumeM3 != null ? ` · ${msg(L, 'حجوم مُدخلة يدوياً', 'volumes saisis manuellement', 'manually entered volumes')}` : ''}</span>
              <button type="button" onClick={() => onDeleteTerrainModel(t.id)} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
