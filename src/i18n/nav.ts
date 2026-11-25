/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Central translation keys for the application shell (navigation, page titles).
 * Every key MUST define ar / fr / en.
 */

import type { Language } from './translations.ts';

export type AppTab =
  // Office (always available)
  | 'dashboard'
  | 'projects'
  | 'clients'
  | 'missions'
  | 'planning'
  | 'personnel'
  | 'factures'
  | 'documents'
  | 'referentiel'
  | 'settings'
  // Project / study modules
  | 'studies'
  | 'epic_analysis'
  | 'diagnosis'
  | 'programming'
  | 'urban_dss'
  | 'site_suitability'
  | 'topography'
  | 'vrd'
  | 'quantities'
  | 'construction'
  | 'drone'
  | 'digital_twin'
  | 'ai_design'
  | 'parcelles';

type Entry = { ar: string; fr: string; en: string };

export const NAV_LABELS: Record<AppTab, Entry> = {
  dashboard: { ar: 'لوحة القيادة', fr: 'Tableau de bord', en: 'Dashboard' },
  projects: { ar: 'المشاريع', fr: 'Projets', en: 'Projects' },
  clients: { ar: 'العملاء', fr: 'Clients', en: 'Clients' },
  missions: { ar: 'المهام الميدانية', fr: 'Missions terrain', en: 'Field missions' },
  planning: { ar: 'الرزنامة', fr: 'Agenda', en: 'Calendar' },
  personnel: { ar: 'الموظفون والعتاد', fr: 'Personnel & matériel', en: 'Staff & equipment' },
  factures: { ar: 'الفوترة والمصاريف', fr: 'Facturation & dépenses', en: 'Billing & expenses' },
  documents: { ar: 'مركز الوثائق', fr: 'Centre documentaire', en: 'Document Center' },
  referentiel: { ar: 'قاعدة المعايير', fr: 'Base des normes', en: 'Standards' },
  settings: { ar: 'الإعدادات', fr: 'Paramètres', en: 'Settings' },
  studies: { ar: 'دراسات المشروع', fr: 'Études du projet', en: 'Project studies' },
  epic_analysis: { ar: 'تحليل EPIC (GIS)', fr: 'Analyse EPIC (SIG)', en: 'EPIC Analysis (GIS)' },
  diagnosis: { ar: 'التشخيص', fr: 'Diagnostic', en: 'Diagnosis' },
  programming: { ar: 'البرمجة العمرانية', fr: 'Programmation', en: 'Programming' },
  urban_dss: { ar: 'دعم القرار', fr: 'Aide à la décision', en: 'Decision support' },
  site_suitability: { ar: 'ملاءمة المواقع', fr: 'Aptitude des sites', en: 'Site suitability' },
  topography: { ar: 'الطبوغرافيا و GNSS', fr: 'Topographie & GNSS', en: 'Topography & GNSS' },
  vrd: { ar: 'VRD', fr: 'VRD', en: 'VRD' },
  quantities: { ar: 'الكميات والتكلفة', fr: 'Métré & coûts', en: 'BOQ & cost' },
  construction: { ar: 'متابعة الورشة', fr: 'Suivi de chantier', en: 'Construction' },
  drone: { ar: 'الدرون و 3D', fr: 'Drone & 3D', en: 'Drone & 3D' },
  digital_twin: { ar: 'التوأم الرقمي', fr: 'Jumeau numérique', en: 'Digital twin' },
  ai_design: { ar: 'التصميم بمساعدة AI', fr: 'Conception assistée AI', en: 'AI-assisted design' },
  parcelles: { ar: 'القطع العقارية', fr: 'Parcelles', en: 'Parcels' },
};

export const SHELL_TEXT = {
  officeSection: { ar: 'المكتب', fr: 'Cabinet', en: 'Office' },
  projectSection: { ar: 'المشروع النشط', fr: 'Projet actif', en: 'Active project' },
  noActiveProject: { ar: 'لا يوجد مشروع نشط', fr: 'Aucun projet actif', en: 'No active project' },
  newProject: { ar: 'مشروع جديد', fr: 'Nouveau projet', en: 'New project' },
  openProject: { ar: 'فتح مشروع', fr: 'Ouvrir un projet', en: 'Open project' },
  exampleBadge: { ar: 'مثال', fr: 'Exemple', en: 'Example' },
  loading: { ar: 'جاري التحميل...', fr: 'Chargement...', en: 'Loading...' },
  search: { ar: 'بحث...', fr: 'Rechercher...', en: 'Search...' },
  notifications: { ar: 'التنبيهات', fr: 'Alertes', en: 'Alerts' },
  noNotifications: { ar: 'لا توجد تنبيهات', fr: 'Aucune alerte', en: 'No alerts' },
  moduleDisabled: {
    ar: 'هذه الوحدة غير مفعّلة لنوع الدراسة الحالي. فعّلها من إعدادات الدراسة.',
    fr: 'Ce module n’est pas activé pour le type d’étude actuel. Activez-le dans les paramètres de l’étude.',
    en: 'This module is not enabled for the current study type. Enable it in the study settings.',
  },
  requiresProject: {
    ar: 'افتح أو أنشئ مشروعاً لاستعمال هذه الوحدة.',
    fr: 'Ouvrez ou créez un projet pour utiliser ce module.',
    en: 'Open or create a project to use this module.',
  },
} satisfies Record<string, Entry>;

export function tr(lang: Language, entry: Entry): string {
  return entry[lang] || entry.en;
}

/** Old tab ids still emitted by legacy components (Dashboard shortcuts, etc.). */
export function normalizeLegacyTab(tab: string): AppTab {
  switch (tab) {
    case 'urban_studies':
      return 'studies';
    case 'dossiers':
      return 'projects';
    case 'urban_gis':
      return 'epic_analysis';
    case 'gnss_rtk':
    case 'calculs':
      return 'topography';
    case 'terrain_drone':
      return 'drone';
    case 'archive':
      return 'documents';
    case 'materiel':
      return 'personnel';
    case 'depenses':
      return 'factures';
    default:
      return tab as AppTab;
  }
}
