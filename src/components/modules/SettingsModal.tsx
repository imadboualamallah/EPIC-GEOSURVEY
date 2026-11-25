/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Settings,
  X,
  Database,
  Download,
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  SatelliteDish,
  Loader2,
} from 'lucide-react';
import { OfficeSettings } from '../../types/index.ts';
import {
  exportDatabaseBackup,
  restoreDatabaseBackup,
  removeExampleProjectFromDb,
  validateBackupPayload,
} from '../../db/database.ts';
import { EngineStatusPanel } from './EngineStatusPanel.tsx';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface SettingsModalProps {
  settings: OfficeSettings;
  language?: Language;
  onSaveSettings: (settings: OfficeSettings) => void | Promise<void>;
  onClose: () => void;
  onReloadData: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  language = 'ar',
  onSaveSettings,
  onClose,
  onReloadData,
}) => {
  const [formData, setFormData] = useState<OfficeSettings>(settings);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [checkingRtklib, setCheckingRtklib] = useState(false);
  const [rtklibCheckResult, setRtklibCheckResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleTestRtklibPath = async () => {
    setCheckingRtklib(true);
    setRtklibCheckResult(null);
    try {
      const q = encodeURIComponent(formData.rtklibPath || '');
      const res = await fetch(`/api/gnss/status?rtklibPath=${q}`);
      const data = await res.json();
      setRtklibCheckResult({
        ok: Boolean(data.available),
        message: data.message || (data.available ? 'RTKLIB متاح.' : 'RTKLIB غير مثبت أو مساره غير محدد.'),
      });
    } catch {
      setRtklibCheckResult({
        ok: false,
        message: msg(language, 'تعذر الاتصال بخادم المعالجة للتحقق من RTKLIB.', 'Serveur inaccessible pour vérifier RTKLIB.', 'Cannot reach backend server.'),
      });
    } finally {
      setCheckingRtklib(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(formData);
    setStatusMsg({
      text: msg(language, 'تم حفظ إعدادات المكتب بنجاح.', 'Paramètres du cabinet enregistrés avec succès.', 'Settings saved.'),
      type: 'success',
    });
    setTimeout(() => onClose(), 700);
  };

  const handleExportBackup = async () => {
    try {
      const json = await exportDatabaseBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `EPIC_Lab_Backup_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg({
        text: msg(language, 'تم تصدير النسخة الاحتياطية الكاملة بنجاح.', 'Sauvegarde exportée avec succès.', 'Backup exported.'),
        type: 'success',
      });
    } catch {
      setStatusMsg({
        text: msg(language, 'تعذر تصدير النسخة الاحتياطية.', 'Erreur lors de l’export.', 'Export error.'),
        type: 'error',
      });
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        let parsed: any = null;
        try { parsed = JSON.parse(text); } catch { parsed = null; }
        const pre = validateBackupPayload(parsed);
        if (!pre.ok) {
          setStatusMsg({ text: msg(language, 'ملف النسخة الاحتياطية غير صالح: ', 'Sauvegarde invalide : ', 'Invalid backup: ') + pre.errors.slice(0, 3).join('; '), type: 'error' });
          return;
        }
        const summary = Object.entries(pre.tables).filter(([, n]) => n > 0).map(([t, n]) => `${t}: ${n}`).join(', ');
        if (!window.confirm(msg(language, 'ستستبدل الاستعادة البيانات الحالية بمحتوى الملف (', 'La restauration remplacera les données actuelles par le contenu du fichier (', 'Restoring will replace current data with the file content (') + summary + '). ' + msg(language, 'يُنصح بتصدير نسخة احتياطية أولاً. متابعة؟', 'Exportez d’abord une sauvegarde. Continuer ?', 'Export a backup first. Continue?'))) return;
        const result = await restoreDatabaseBackup(text);
        if (result.ok) {
          setStatusMsg({
            text: msg(language, 'تمت استعادة النسخة بنجاح!', 'Sauvegarde restaurée ! Rechargement...', 'Backup restored!'),
            type: 'success',
          });
          onReloadData();
          setTimeout(() => onClose(), 900);
        } else {
          setStatusMsg({
            text: msg(language, 'ملف النسخة الاحتياطية غير صالح.', 'Fichier de sauvegarde invalide.', 'Invalid backup file.'),
            type: 'error',
          });
        }
      } catch {
        setStatusMsg({
          text: msg(language, 'تعذر قراءة الملف.', 'Erreur lors de la lecture.', 'File read error.'),
          type: 'error',
        });
      }
    };
    reader.readAsText(file);
  };

  // Removes ONLY the optional example project (example-* / ex-* ids). Office data is never touched.
  const handleConfirmResetDemo = async () => {
    try {
      setIsResetting(true);
      await removeExampleProjectFromDb();
      onReloadData();
      setConfirmResetOpen(false);
      setStatusMsg({
        text: msg(language, 'تمت إزالة المشروع التجريبي فقط. لم تُمسّ بيانات المكتب.', 'Projet exemple retiré. Les données du cabinet sont intactes.', 'Example project removed. Office data untouched.'),
        type: 'success',
      });
      setTimeout(() => onClose(), 900);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">
              {msg(language, 'إعدادات المكتب والنسخ الاحتياطي', 'Paramètres du Cabinet & Sauvegarde', 'Office Settings & Backup')}
            </h3>
          </div>
          <button type="button" onClick={onClose}><X className="w-5 h-5 text-slate-400 hover:text-slate-700" /></button>
        </div>

        {statusMsg && (
          <div className={`mx-6 mt-4 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold ${
            statusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
          }`}>
            {statusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6 flex-1">
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {msg(language, '1. هوية مكتب الدراسات التقنية والطوبوغرافية', '1. Identité du Bureau d’Études', '1. Office Identity')}
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'اسم المكتب *', 'Nom du Cabinet *', 'Office Name *')}</label>
                <input type="text" required value={formData.officeName} onChange={(e) => setFormData({ ...formData, officeName: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'التخصص', 'Spécialité', 'Specialty')}</label>
                <input type="text" value={formData.subTitle} onChange={(e) => setFormData({ ...formData, subTitle: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المهندس الخبير المسير', 'Dirigeant', 'Director')}</label>
                <input type="text" value={formData.cabinetLeader} onChange={(e) => setFormData({ ...formData, cabinetLeader: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'رقم الاعتماد', 'N° Agrément / Ordre', 'License No.')}</label>
                <input type="text" value={formData.orderNumber} onChange={(e) => setFormData({ ...formData, orderNumber: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'العنوان', 'Adresse', 'Address')}</label>
              <input type="text" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الهاتف', 'Téléphone', 'Phone')}</label>
                <input type="text" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'البريد الإلكتروني', 'Email', 'Email')}</label>
                <input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {msg(language, '2. العملة ونظام الإحداثيات الافتراضي', '2. Devise & Système SIG', '2. Currency & CRS')}
            </h4>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'العملة', 'Devise', 'Currency')}</label>
                <select value={formData.currency} onChange={(e) => setFormData({ ...formData, currency: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-bold text-blue-700">
                  <option value="DZD">DZD (دينار جزائري)</option>
                  <option value="EUR">EUR (€ Euro)</option>
                  <option value="USD">USD ($ Dollar)</option>
                  <option value="TND">TND</option>
                  <option value="MAD">MAD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'نسبة الرسم TVA %', 'TVA %', 'VAT %')}</label>
                <input type="number" min="0" max="100" step="0.5" value={formData.defaultTaxRate} onChange={(e) => setFormData({ ...formData, defaultTaxRate: Number(e.target.value) || 0 })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'نظام الإحداثيات الافتراضي (CRS)', 'CRS par Défaut', 'Default CRS')}</label>
                <input type="text" value={formData.defaultCRS} onChange={(e) => setFormData({ ...formData, defaultCRS: e.target.value })} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Database className="w-4 h-4 text-emerald-600" />
              <span>{msg(language, '3. النسخ الاحتياطي واستعادة البيانات', '3. Sauvegarde & restauration', '3. Backup & Restore')}</span>
            </h4>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={handleExportBackup} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors">
                <Download className="w-4 h-4 text-blue-600" />
                <span>{msg(language, 'تصدير نسخة JSON', 'Exporter JSON', 'Export JSON')}</span>
              </button>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer">
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>{msg(language, 'استعادة نسخة', 'Restaurer', 'Restore')}</span>
                <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
              </label>

              <button type="button" onClick={() => setConfirmResetOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>{msg(language, 'إزالة المشروع التجريبي', 'Retirer le projet exemple', 'Remove example project')}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-200" data-testid="settings-gnss-section">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <SatelliteDish className="w-4 h-4 text-blue-600" />
              <span>{msg(language, '4. محرك المعالجة الجيوديسية (GNSS Engine / RTKLIB)', '4. Moteur GNSS (RTKLIB)', '4. GNSS Engine (RTKLIB)')}</span>
            </h4>
            <p className="text-[11px] text-slate-500">
              {msg(
                language,
                'حدد المسار الكامل للملف التنفيذي الرسمي rnx2rtkp أو rtkpost (أو اتركه فارغاً لاستخدام PATH النظام).',
                'Spécifiez le chemin vers l’exécutable officiel rnx2rtkp ou rtkpost (ou laissez vide pour utiliser le PATH système).',
                'Specify full path to official rnx2rtkp or rtkpost binary (or leave blank to auto-detect from system PATH).'
              )}
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                dir="ltr"
                data-testid="rtklib-path-input"
                placeholder="rnx2rtkp / /usr/local/bin/rnx2rtkp"
                value={formData.rtklibPath || ''}
                onChange={(e) => {
                  setFormData({ ...formData, rtklibPath: e.target.value });
                  setRtklibCheckResult(null);
                }}
                className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                onClick={handleTestRtklibPath}
                disabled={checkingRtklib}
                data-testid="test-rtklib-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {checkingRtklib ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SatelliteDish className="w-3.5 h-3.5" />}
                <span>{msg(language, 'فحص مسار RTKLIB', 'Tester RTKLIB', 'Test RTKLIB Path')}</span>
              </button>
            </div>
            {rtklibCheckResult && (
              <div
                data-testid="rtklib-check-result"
                className={`p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                  rtklibCheckResult.ok
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {rtklibCheckResult.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />}
                <span>{rtklibCheckResult.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              {msg(language, '5. حالة المحركات الخارجية', '5. État des moteurs externes', '5. External engines status')}
            </h4>
            <EngineStatusPanel language={language} rtklibPath={formData.rtklibPath || ''} />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            <button type="submit" className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl">{msg(language, 'حفظ الإعدادات', 'Enregistrer', 'Save')}</button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        isOpen={confirmResetOpen}
        language={language}
        isLoading={isResetting}
        message={msg(language, 'إزالة سجلات المشروع التجريبي فقط (المعرّفات example-/ex-)؟ لن تُحذف أي بيانات حقيقية.', 'Retirer uniquement les enregistrements du projet exemple (ids example-/ex-) ? Aucune donnée réelle ne sera supprimée.', 'Remove only the example project records (example-/ex- ids)? No real data will be deleted.')}
        onConfirm={handleConfirmResetDemo}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
};
