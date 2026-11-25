/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Application top bar: page title, the SINGLE active-project switcher,
 * search, language, quick create and data-derived alerts.
 */

import React, { useState } from 'react';
import { Search, Plus, Bell, MapPin, FolderPlus, UserPlus, Crosshair, FileText, Languages, FolderOpen, ChevronDown } from 'lucide-react';
import { UrbanStudy, Project } from '../../types/index.ts';
import { Language, translations } from '../../i18n/translations.ts';
import { AppTab, NAV_LABELS, SHELL_TEXT, tr } from '../../i18n/nav.ts';
import { getStudyType } from '../../domain/studyTypes.ts';
import { AppNotification } from '../../services/notifications.ts';
import { ProjectLauncherTab } from '../modules/ProjectLauncherModal.tsx';

export type QuickAction = 'new_parcel' | 'new_project' | 'new_client' | 'new_mission' | 'new_quote';

interface TopBarProps {
  activeTab: AppTab;
  onSearchGlobal: (query: string) => void;
  onQuickAction: (action: QuickAction) => void;
  language: Language;
  onSelectLanguage: (lang: Language) => void;
  activeStudy: UrbanStudy | null;
  activeProject: Project | null;
  studies: UrbanStudy[];
  onSelectStudyId: (id: string) => void;
  onOpenLauncher: (tab: ProjectLauncherTab) => void;
  notifications: AppNotification[];
  onNavigate: (tab: AppTab) => void;
}

const LANGS: Array<{ id: Language; label: string }> = [
  { id: 'ar', label: 'العربية' },
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSearchGlobal,
  onQuickAction,
  language,
  onSelectLanguage,
  activeStudy,
  activeProject,
  studies,
  onSelectStudyId,
  onOpenLauncher,
  notifications,
  onNavigate,
}) => {
  const [openMenu, setOpenMenu] = useState<null | 'quick' | 'lang' | 'alerts' | 'project'>(null);
  const [searchValue, setSearchValue] = useState('');
  const t = translations[language];
  const toggle = (m: typeof openMenu) => setOpenMenu((cur) => (cur === m ? null : m));

  const studiesOfProject = activeStudy?.projectId ? studies.filter((s) => s.projectId === activeStudy.projectId) : [];

  const quickItems: Array<{ id: QuickAction; icon: React.ComponentType<{ className?: string }>; label: string }> = [
    { id: 'new_project', icon: FolderPlus, label: tr(language, SHELL_TEXT.newProject) },
    { id: 'new_client', icon: UserPlus, label: t.quickNewOptions.client },
    { id: 'new_mission', icon: Crosshair, label: t.quickNewOptions.mission },
    { id: 'new_quote', icon: FileText, label: t.quickNewOptions.quote },
    { id: 'new_parcel', icon: MapPin, label: t.quickNewOptions.parcel },
  ];

  return (
    <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30 select-none print:hidden">
      <div className="px-6 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-lg font-bold text-slate-900 tracking-tight shrink-0">{tr(language, NAV_LABELS[activeTab])}</h1>

          {/* Single active project / study switcher */}
          <div className="relative min-w-0">
            <button
              type="button"
              data-testid="active-project-switcher"
              onClick={() => toggle('project')}
              className="inline-flex items-center gap-2 max-w-[420px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs"
            >
              {activeStudy ? (
                <>
                  <span className="font-mono font-bold text-blue-700 shrink-0">{activeStudy.reference}</span>
                  <span className="font-semibold text-slate-800 truncate">{activeStudy.title}</span>
                  <span className="hidden md:inline text-[10px] text-slate-500 shrink-0">
                    {getStudyType(activeStudy.studyType).label[language]}
                  </span>
                  {activeStudy.isExample && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold shrink-0">
                      {tr(language, SHELL_TEXT.exampleBadge)}
                    </span>
                  )}
                </>
              ) : (
                <span className="font-semibold text-slate-500">{tr(language, SHELL_TEXT.noActiveProject)}</span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openMenu === 'project' && (
              <div className="absolute start-0 mt-1.5 w-96 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-50" onMouseLeave={() => setOpenMenu(null)}>
                {activeProject && (
                  <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase">
                    {activeProject.reference} — {activeProject.title}
                  </div>
                )}
                {studiesOfProject.length > 1 &&
                  studiesOfProject.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectStudyId(s.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full text-start px-3 py-1.5 rounded-lg text-xs ${s.id === activeStudy?.id ? 'bg-blue-50 text-blue-700 font-bold' : 'hover:bg-slate-50 text-slate-700'}`}
                    >
                      {s.title} <span className="text-[10px] text-slate-400">({getStudyType(s.studyType).label[language]})</span>
                    </button>
                  ))}
                <div className="flex gap-2 pt-2 mt-1 border-t border-slate-100">
                  <button type="button" onClick={() => { onOpenLauncher('open'); setOpenMenu(null); }} className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800">
                    <FolderOpen className="w-3.5 h-3.5" /> {tr(language, SHELL_TEXT.openProject)}
                  </button>
                  <button type="button" data-testid="topbar-new-project" onClick={() => { onOpenLauncher('new'); setOpenMenu(null); }} className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white">
                    <FolderPlus className="w-3.5 h-3.5" /> {tr(language, SHELL_TEXT.newProject)}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-[200px] lg:min-w-[260px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={tr(language, SHELL_TEXT.search)}
              value={searchValue}
              onChange={(e) => {
                setSearchValue(e.target.value);
                onSearchGlobal(e.target.value);
              }}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 bg-slate-50/60"
            />
          </div>

          <div className="relative">
            <button type="button" data-testid="language-switcher" onClick={() => toggle('lang')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl">
              <Languages className="w-3.5 h-3.5 text-blue-600" />
              <span>{LANGS.find((l) => l.id === language)?.label}</span>
            </button>
            {openMenu === 'lang' && (
              <div className="absolute end-0 mt-1.5 w-36 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50" onMouseLeave={() => setOpenMenu(null)}>
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    data-testid={`lang-${l.id}`}
                    onClick={() => {
                      onSelectLanguage(l.id);
                      setOpenMenu(null);
                    }}
                    className={`w-full px-3 py-1.5 text-xs text-start hover:bg-blue-50 ${language === l.id ? 'text-blue-600 font-bold' : 'text-slate-700'}`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            <button type="button" onClick={() => toggle('quick')} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl">
              <Plus className="w-4 h-4" />
              <span>{t.quickNew}</span>
            </button>
            {openMenu === 'quick' && (
              <div className="absolute end-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-40" onMouseLeave={() => setOpenMenu(null)}>
                {quickItems.map((q) => {
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        onQuickAction(q.id);
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 flex items-center gap-2.5 text-start"
                    >
                      <Icon className="w-4 h-4 text-blue-600" />
                      <span>{q.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative">
            <button type="button" data-testid="alerts-button" onClick={() => toggle('alerts')} className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl relative" title={tr(language, SHELL_TEXT.notifications)}>
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <span className="absolute top-1 end-1 min-w-4 h-4 px-0.5 bg-red-500 text-white rounded-full text-[9.5px] font-bold flex items-center justify-center leading-none">
                  {notifications.length}
                </span>
              )}
            </button>
            {openMenu === 'alerts' && (
              <div className="absolute end-0 mt-2 w-80 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40" onMouseLeave={() => setOpenMenu(null)}>
                <div className="text-xs font-bold text-slate-900 pb-2 border-b border-slate-100 mb-2">{tr(language, SHELL_TEXT.notifications)}</div>
                {notifications.length === 0 ? (
                  <div className="text-xs text-slate-500 py-3 text-center">{tr(language, SHELL_TEXT.noNotifications)}</div>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          onNavigate(n.tab);
                          setOpenMenu(null);
                        }}
                        className={`w-full text-start p-2 rounded-xl text-xs border ${
                          n.severity === 'critical' ? 'bg-rose-50 border-rose-200' : n.severity === 'warning' ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <strong className="block text-[11px] text-slate-800">{n.title}</strong>
                        <span className="text-[11px] text-slate-600">{n.detail}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
