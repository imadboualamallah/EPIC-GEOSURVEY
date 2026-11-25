/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shows which external engines are configured on the server.
 * Lives in Settings (not in the work UI) so implementation details stay out of the user's way.
 */

import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { fetchEngineStatus, EngineStatusResponse } from '../../services/engineStatus.ts';

export const EngineStatusPanel: React.FC<{ language: Language; rtklibPath?: string }> = ({ language, rtklibPath }) => {
  const [status, setStatus] = useState<EngineStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await fetchEngineStatus(rtklibPath));
    } catch {
      setError(msg(language, 'تعذر الاتصال بالخادم.', 'Serveur inaccessible.', 'Server unreachable.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows: Array<{ key: keyof EngineStatusResponse; label: string }> = [
    { key: 'rtklib', label: 'GNSS — RTKLIB (rnx2rtkp)' },
    { key: 'gemini', label: 'AI — Gemini' },
    { key: 'nodeodm', label: msg(language, 'الدرون — NodeODM', 'Drone — NodeODM', 'Drone — NodeODM') },
    { key: 'dwg', label: msg(language, 'تحويل DWG → DXF', 'Conversion DWG → DXF', 'DWG → DXF conversion') },
  ];

  return (
    <div className="space-y-2" data-testid="engine-status-panel">
      {error && <div className="text-xs text-rose-700">{error}</div>}
      {rows.map((r) => {
        const s = status?.[r.key];
        return (
          <div key={r.key} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs">
            <span className="font-semibold text-slate-800">{r.label}</span>
            {loading || !s ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
            ) : (
              <span className={`inline-flex items-center gap-1 font-bold ${s.configured ? 'text-emerald-700' : 'text-amber-700'}`}>
                {s.configured ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                {s.configured
                  ? msg(language, 'مهيأ', 'Configuré', 'Configured')
                  : msg(language, 'المحرك غير مهيأ', 'Moteur non configuré', 'Engine not configured')}
              </span>
            )}
          </div>
        );
      })}
      <p className="text-[11px] text-slate-500">
        {msg(
          language,
          'تُضبط المحركات عبر متغيرات البيئة على الخادم: GEMINI_API_KEY ، NODEODM_URL ، DWG_CONVERTER_PATH.',
          'Les moteurs se configurent via les variables d’environnement du serveur : GEMINI_API_KEY, NODEODM_URL, DWG_CONVERTER_PATH.',
          'Engines are configured through server environment variables: GEMINI_API_KEY, NODEODM_URL, DWG_CONVERTER_PATH.'
        )}
      </p>
      <button type="button" onClick={load} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
        <RefreshCw className="w-3.5 h-3.5" />
        {msg(language, 'تحديث', 'Actualiser', 'Refresh')}
      </button>
    </div>
  );
};
