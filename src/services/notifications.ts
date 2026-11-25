/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Notifications are DERIVED from real records only (no static messages).
 */

import type { Equipment, Invoice, SurveyMission, CalendarEvent, SiteIssue, ConstructionTask } from '../types/index.ts';
import type { Language } from '../i18n/translations.ts';
import type { AppTab } from '../i18n/nav.ts';

export interface AppNotification {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  tab: AppTab;
}

const t = (lang: Language, ar: string, fr: string, en: string) => (lang === 'ar' ? ar : lang === 'fr' ? fr : en);

export function buildNotifications(params: {
  today: string; // YYYY-MM-DD
  invoices: Invoice[];
  equipment: Equipment[];
  missions: SurveyMission[];
  events: CalendarEvent[];
  issues: SiteIssue[];
  tasks: ConstructionTask[];
  language: Language;
}): AppNotification[] {
  const { today, language: L } = params;
  const out: AppNotification[] = [];

  for (const inv of params.invoices) {
    if (inv.balanceDue > 0 && inv.dueDate && inv.dueDate < today) {
      out.push({
        id: `inv_${inv.id}`,
        severity: 'warning',
        title: t(L, 'فاتورة متأخرة', 'Facture en retard', 'Overdue invoice'),
        detail: `${inv.reference} — ${inv.balanceDue.toLocaleString()} (${inv.dueDate})`,
        tab: 'factures',
      });
    }
  }

  const oneYearAgo = new Date(new Date(today).getTime() - 365 * 86400000).toISOString().slice(0, 10);
  for (const eq of params.equipment) {
    if (eq.lastCalibrationDate && eq.lastCalibrationDate < oneYearAgo && eq.condition !== 'hors_service') {
      out.push({
        id: `cal_${eq.id}`,
        severity: 'warning',
        title: t(L, 'معايرة منتهية', 'Étalonnage échu', 'Calibration overdue'),
        detail: `${eq.name} ${eq.model} — ${eq.lastCalibrationDate}`,
        tab: 'personnel',
      });
    }
  }

  for (const m of params.missions) {
    if (m.status === 'planifiee' && m.datePlanned === today) {
      out.push({
        id: `mis_${m.id}`,
        severity: 'info',
        title: t(L, 'مهمة اليوم', 'Mission du jour', 'Mission today'),
        detail: `${m.reference} — ${m.title}`,
        tab: 'missions',
      });
    } else if (m.status === 'planifiee' && m.datePlanned && m.datePlanned < today) {
      out.push({
        id: `misl_${m.id}`,
        severity: 'warning',
        title: t(L, 'مهمة مخططة لم تُنجز', 'Mission planifiée non réalisée', 'Planned mission not done'),
        detail: `${m.reference} — ${m.datePlanned}`,
        tab: 'missions',
      });
    }
  }

  for (const e of params.events) {
    if (e.date === today) {
      out.push({ id: `evt_${e.id}`, severity: 'info', title: t(L, 'موعد اليوم', 'Rendez-vous du jour', 'Today'), detail: `${e.startTime} — ${e.title}`, tab: 'planning' });
    }
  }

  for (const i of params.issues) {
    if (i.status !== 'closed' && (i.severity === 'critical' || i.severity === 'high')) {
      out.push({
        id: `iss_${i.id}`,
        severity: i.severity === 'critical' ? 'critical' : 'warning',
        title: t(L, 'مشكلة ورشة مفتوحة', 'Problème chantier ouvert', 'Open site issue'),
        detail: i.title,
        tab: 'construction',
      });
    }
  }

  return out;
}
