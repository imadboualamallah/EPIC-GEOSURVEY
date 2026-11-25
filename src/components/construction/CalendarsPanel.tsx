/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Working calendars: work week, holidays / closures, worked exceptions, default calendar.
 * Presets are offered for the user to choose — none is applied silently.
 */

import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { WorkCalendar } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { CALENDAR_PRESETS } from '../../utils/scheduling/index.ts';

const DAYS: Record<'ar' | 'fr' | 'en', string[]> = {
  ar: ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'],
  fr: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

export const CalendarsPanel: React.FC<{
  calendars: WorkCalendar[];
  defaultCalendarId?: string;
  language: Language;
  onSave: (calendars: WorkCalendar[], defaultId?: string) => void;
}> = ({ calendars, defaultCalendarId, language: L, onSave }) => {
  const [preset, setPreset] = useState('sun_thu');
  const [hDate, setHDate] = useState('');
  const [hName, setHName] = useState('');
  const [sel, setSel] = useState<string | null>(calendars[0]?.id || null);
  const cal = calendars.find((c) => c.id === sel);
  const upd = (patch: Partial<WorkCalendar>) => cal && onSave(calendars.map((c) => (c.id === cal.id ? { ...c, ...patch } : c)), defaultCalendarId);

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4" data-testid="calendars-panel">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
        <div className="flex gap-1.5">
          <select value={preset} onChange={(e) => setPreset(e.target.value)} className="flex-1 px-2 py-1 border border-slate-200 rounded-lg">
            {Object.entries(CALENDAR_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
          </select>
          <button
            type="button"
            data-testid="cal-add"
            onClick={() => {
              const c: WorkCalendar = { id: `cal_${Date.now()}`, ...CALENDAR_PRESETS[preset], holidays: [] };
              onSave([...calendars, c], defaultCalendarId || c.id);
              setSel(c.id);
            }}
            className="px-2 rounded-lg bg-blue-600 text-white"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {calendars.map((c) => (
          <button key={c.id} type="button" onClick={() => setSel(c.id)} className={`w-full text-start px-3 py-2 rounded-xl border ${sel === c.id ? 'border-blue-300 bg-blue-50 font-bold' : 'border-slate-200'}`}>
            {c.name} {defaultCalendarId === c.id && <span className="text-[10px] text-emerald-700">· {msg(L, 'افتراضي', 'défaut', 'default')}</span>}
          </button>
        ))}
        {!calendars.length && <p className="text-amber-800">{msg(L, 'بدون تقويم: تُحسب المدد بالأيام التقويمية (7/7).', 'Sans calendrier : durées en jours calendaires (7/7).', 'No calendar: durations count calendar days (7/7).')}</p>}
      </div>
      {cal && (
        <div className="md:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex gap-2 items-center">
            <input value={cal.name} onChange={(e) => upd({ name: e.target.value })} className="flex-1 px-2 py-1.5 border border-slate-200 rounded-lg font-bold" />
            <button type="button" onClick={() => onSave(calendars, cal.id)} disabled={defaultCalendarId === cal.id} className="px-3 py-1.5 rounded-lg bg-slate-100 font-semibold disabled:opacity-40">
              {msg(L, 'جعله افتراضياً', 'Définir par défaut', 'Set as default')}
            </button>
            <button type="button" onClick={() => { onSave(calendars.filter((c) => c.id !== cal.id), defaultCalendarId === cal.id ? undefined : defaultCalendarId); setSel(null); }} className="p-1.5 rounded-lg border border-rose-200 text-rose-600">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DAYS[L].map((d, i) => (
              <label key={i} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${cal.workingWeekdays.includes(i) ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-200'}`}>
                <input type="checkbox" className="hidden" checked={cal.workingWeekdays.includes(i)} onChange={(e) => upd({ workingWeekdays: e.target.checked ? [...cal.workingWeekdays, i].sort() : cal.workingWeekdays.filter((x) => x !== i) })} />
                {d}
              </label>
            ))}
          </div>
          <div className="space-y-1">
            <div className="font-semibold">{msg(L, 'العطل والإغلاقات', 'Jours fériés / fermetures', 'Holidays / closures')}</div>
            <div className="flex gap-1.5">
              <input type="date" value={hDate} onChange={(e) => setHDate(e.target.value)} className="px-2 py-1 border border-slate-200 rounded-lg" data-testid="cal-holiday-date" />
              <input value={hName} onChange={(e) => setHName(e.target.value)} placeholder={msg(L, 'الاسم', 'Nom', 'Name')} className="flex-1 px-2 py-1 border border-slate-200 rounded-lg" />
              <button type="button" data-testid="cal-holiday-add" disabled={!hDate} onClick={() => { upd({ holidays: [...cal.holidays.filter((h) => h.date !== hDate), { date: hDate, name: hName || undefined }].sort((a, b) => a.date.localeCompare(b.date)) }); setHDate(''); setHName(''); }} className="px-2 rounded-lg bg-slate-900 text-white disabled:opacity-40">
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {cal.holidays.map((h) => (
              <div key={h.date} className="flex justify-between font-mono">
                <span>{h.date} {h.name || ''}</span>
                <button type="button" onClick={() => upd({ holidays: cal.holidays.filter((x) => x.date !== h.date) })} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <div className="font-semibold">{msg(L, 'أيام عمل استثنائية', 'Jours travaillés exceptionnels', 'Exceptional working days')}</div>
            <input type="date" className="px-2 py-1 border border-slate-200 rounded-lg" onChange={(e) => e.target.value && upd({ workingExceptions: [...new Set([...(cal.workingExceptions || []), e.target.value])].sort() })} />
            {(cal.workingExceptions || []).map((d) => (
              <div key={d} className="flex justify-between font-mono">
                <span>{d}</span>
                <button type="button" onClick={() => upd({ workingExceptions: (cal.workingExceptions || []).filter((x) => x !== d) })} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
