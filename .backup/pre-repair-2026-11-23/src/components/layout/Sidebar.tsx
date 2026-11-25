/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  LayoutDashboard,
  Users,
  FolderKanban,
  Layers,
  Building2,
  MapPin,
  Calculator,
  Mountain,
  Receipt,
  FileText,
  HardHat,
  Banknote,
  Archive,
  Settings,
  Database,
  Scale,
  BookMarked,
  Cpu,
  SatelliteDish,
} from 'lucide-react';
import { OfficeSettings } from '../../types/index.ts';
import { Language, translations } from '../../i18n/translations.ts';

export type NavTab =
  | 'dashboard'
  | 'clients'
  | 'urban_studies'
  | 'dossiers'
  | 'urban_gis'
  | 'epic_analysis'
  | 'programming'
  | 'urban_dss'
  | 'referentiel'
  | 'parcelles'
  | 'gnss_rtk'
  | 'calculs'
  | 'terrain_drone'
  | 'quantities'
  | 'archive'
  | 'personnel'
  | 'materiel'
  | 'factures'
  | 'depenses'
  | 'documents'
  | 'settings'
  | 'missions'
  | 'planning';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenSettings: () => void;
  settings: OfficeSettings;
  parcelsCount: number;
  language: Language;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenSettings,
  settings,
  parcelsCount,
  language,
}) => {
  const t = translations[language];

  const menuItems = [
    { id: 'dashboard' as NavTab, label: t.sidebar.dashboard, icon: LayoutDashboard },
    { id: 'clients' as NavTab, label: t.sidebar.clients, icon: Users },
    { id: 'urban_studies' as NavTab, label: t.sidebar.urban_studies, icon: FolderKanban },
    { id: 'epic_analysis' as NavTab, label: t.sidebar.epic_analysis, icon: Cpu },
    { id: 'urban_gis' as NavTab, label: t.sidebar.urban_gis, icon: Layers },
    { id: 'programming' as NavTab, label: t.sidebar.programming, icon: Building2 },
    { id: 'urban_dss' as NavTab, label: t.sidebar.urban_dss, icon: Scale },
    { id: 'referentiel' as NavTab, label: t.sidebar.referentiel, icon: BookMarked },
    { id: 'parcelles' as NavTab, label: t.sidebar.parcelles, icon: MapPin, badge: parcelsCount },
    { id: 'gnss_rtk' as NavTab, label: t.sidebar.gnss_rtk, icon: SatelliteDish },
    { id: 'calculs' as NavTab, label: t.sidebar.calculs, icon: Calculator },
    { id: 'terrain_drone' as NavTab, label: t.sidebar.terrain_drone, icon: Mountain },
    { id: 'quantities' as NavTab, label: t.sidebar.quantities, icon: Receipt },
    { id: 'archive' as NavTab, label: t.sidebar.archive, icon: FileText },
    { id: 'personnel' as NavTab, label: t.sidebar.personnel, icon: HardHat },
    { id: 'factures' as NavTab, label: t.sidebar.factures, icon: Banknote },
    { id: 'documents' as NavTab, label: t.sidebar.documents, icon: Archive },
    { id: 'settings' as NavTab, label: t.sidebar.settings, icon: Settings },
  ];

  const isRtl = language === 'ar';

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 select-none h-screen sticky top-0 shadow-2xs">
      <div className="flex flex-col overflow-y-auto">
        {/* Brand Header for EPIC Lab */}
        <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-100">
          {/* Logo badge with gold compass / theodolite crest */}
          <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center shadow-xs text-amber-400 font-bold shrink-0">
            <svg viewBox="0 0 24 24" className="w-6 h-6 stroke-current fill-none" strokeWidth="1.8">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3v18M3 12h18" strokeDasharray="2 2" />
              <polygon points="12,6 15,12 12,18 9,12" fill="currentColor" opacity="0.4" />
            </svg>
          </div>

          <div className="min-w-0">
            <div className="text-base font-black text-slate-900 tracking-tight flex items-center gap-1.5 truncate">
              <span>EPIC Lab</span>
            </div>
            <div className="text-[9.5px] font-bold text-emerald-600 tracking-wider uppercase truncate">
              {language === 'ar'
                ? 'مكتب الدراسات التقنية والطوبوغرافية'
                : language === 'fr'
                ? 'ÉTUDES TECHNIQUES & TOPO'
                : 'TECHNICAL & TOPO OFFICE'}
            </div>
          </div>
        </div>

        {/* Section title */}
        <div className="px-5 pt-4 pb-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {t.modulesTitle}
          </span>
        </div>

        {/* Menu Items List */}
        <nav className="px-3 py-1 space-y-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id ||
              (item.id === 'urban_studies' &&
                (activeTab === 'dossiers' || activeTab === 'missions' || activeTab === 'planning')) ||
              (item.id === 'personnel' && activeTab === 'materiel') ||
              (item.id === 'factures' && activeTab === 'depenses');
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </div>
                {item.badge !== undefined && !isActive && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600 font-bold shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Status Box (IndexedDB + Algerian Currency) */}
      <div className="p-3 border-t border-slate-100">
        <div className="p-3 bg-emerald-50/70 border border-emerald-100 rounded-xl relative group">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-xs font-bold text-emerald-950 flex items-center gap-1">
                <Database className="w-3 h-3 text-emerald-600" />
                IndexedDB Engine
              </span>
            </div>
            <button
              onClick={onOpenSettings}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-white/80 transition-colors"
              title={t.settings.title}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[10.5px] text-emerald-800 leading-tight">
            {t.sidebar.indexedDbStatus} &middot; {settings.currency === 'DZD' ? 'دينار جزائري دج' : settings.currency}
          </p>
        </div>
      </div>
    </aside>
  );
};
