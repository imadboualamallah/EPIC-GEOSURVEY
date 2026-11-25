/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  LayoutDashboard,
  Users,
  FolderKanban,
  Building2,
  MapPin,
  Mountain,
  Receipt,
  HardHat,
  Banknote,
  Archive,
  Settings,
  BookMarked,
  Cpu,
  Scale,
  Stethoscope,
  Target,
  Route,
  Construction,
  Plane,
  Boxes,
  Sparkles,
  CalendarDays,
  ClipboardList,
  Layers,
} from 'lucide-react';
import { OfficeSettings, UrbanStudy } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { AppTab, NAV_LABELS, SHELL_TEXT, tr } from '../../i18n/nav.ts';
import { StudyModuleId, resolveEnabledModules } from '../../domain/studyTypes.ts';

/** Kept as an alias so legacy components typing `NavTab` still compile. */
export type NavTab = AppTab;

interface SidebarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  settings: OfficeSettings;
  activeStudy: UrbanStudy | null;
  language: Language;
}

type Item = { id: AppTab; icon: React.ComponentType<{ className?: string }>; module?: StudyModuleId };

const OFFICE_ITEMS: Item[] = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'projects', icon: FolderKanban },
  { id: 'clients', icon: Users },
  { id: 'missions', icon: ClipboardList },
  { id: 'planning', icon: CalendarDays },
  { id: 'personnel', icon: HardHat },
  { id: 'factures', icon: Banknote },
  { id: 'documents', icon: Archive },
  { id: 'referentiel', icon: BookMarked },
];

const PROJECT_ITEMS: Item[] = [
  { id: 'studies', icon: Layers },
  { id: 'epic_analysis', icon: Cpu, module: 'epic_analysis' },
  { id: 'diagnosis', icon: Stethoscope, module: 'diagnosis' },
  { id: 'programming', icon: Building2, module: 'programming' },
  { id: 'urban_dss', icon: Scale, module: 'urban_dss' },
  { id: 'site_suitability', icon: Target, module: 'site_suitability' },
  { id: 'topography', icon: Mountain, module: 'topography' },
  { id: 'vrd', icon: Route, module: 'vrd' },
  { id: 'quantities', icon: Receipt, module: 'boq' },
  { id: 'construction', icon: Construction, module: 'construction' },
  { id: 'drone', icon: Plane, module: 'drone' },
  { id: 'digital_twin', icon: Boxes, module: 'digital_twin' },
  { id: 'ai_design', icon: Sparkles, module: 'ai_design' },
  { id: 'parcelles', icon: MapPin, module: 'parcels' },
];

export const TAB_TO_MODULE: Partial<Record<AppTab, StudyModuleId>> = Object.fromEntries(
  PROJECT_ITEMS.filter((i) => i.module).map((i) => [i.id, i.module!])
) as Partial<Record<AppTab, StudyModuleId>>;

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onSelectTab, settings, activeStudy, language }) => {
  const enabled = new Set(resolveEnabledModules(activeStudy));
  const projectItems = activeStudy ? PROJECT_ITEMS.filter((i) => !i.module || enabled.has(i.module)) : [];

  const renderItem = (item: Item) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`nav-${item.id}`}
        onClick={() => onSelectTab(item.id)}
        className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
          isActive ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
        <span className="truncate">{tr(language, NAV_LABELS[item.id])}</span>
      </button>
    );
  };

  return (
    <aside className="w-60 bg-white border-e border-slate-200 flex flex-col justify-between shrink-0 select-none h-screen sticky top-0 print:hidden">
      <div className="flex flex-col overflow-y-auto">
        <div className="px-5 py-4 flex items-center gap-3 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-slate-900 flex items-center justify-center text-amber-400 shrink-0">
            <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-current fill-none" strokeWidth="1.8">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3v18M3 12h18" strokeDasharray="2 2" />
              <polygon points="12,6 15,12 12,18 9,12" fill="currentColor" opacity="0.4" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-sm font-black text-slate-900 truncate">{settings.officeName || 'EPIC Lab'}</div>
            {settings.subTitle && <div className="text-[10px] text-slate-500 truncate">{settings.subTitle}</div>}
          </div>
        </div>

        <div className="px-5 pt-4 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          {tr(language, SHELL_TEXT.officeSection)}
        </div>
        <nav className="px-3 py-1 space-y-0.5">{OFFICE_ITEMS.map(renderItem)}</nav>

        {activeStudy && (
          <>
            <div className="px-5 pt-4 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              {tr(language, SHELL_TEXT.projectSection)}
            </div>
            <nav className="px-3 py-1 space-y-0.5" data-testid="project-modules-nav">
              {projectItems.map(renderItem)}
            </nav>
          </>
        )}
      </div>

      <div className="p-3 border-t border-slate-100">{renderItem({ id: 'settings', icon: Settings })}</div>
    </aside>
  );
};
