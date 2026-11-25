/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  FolderPlus,
  FolderOpen,
  BookOpen,
  Layers,
  MapPin,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { GisLayer, SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ProjectLauncherTab } from '../modules/ProjectLauncherModal.tsx';

interface ProjectWorkspaceBarProps {
  studies: UrbanStudy[];
  activeStudy: UrbanStudy | null;
  gisLayers: GisLayer[];
  activeEpicWorkspace: SavedEpicWorkspace | null;
  language: Language;
  onSelectStudyId: (id: string) => void;
  onOpenLauncher: (tab: ProjectLauncherTab) => void;
}

export const ProjectWorkspaceBar: React.FC<ProjectWorkspaceBarProps> = ({
  studies,
  activeStudy,
  gisLayers,
  activeEpicWorkspace,
  language,
  onSelectStudyId,
  onOpenLauncher,
}) => {
  const projectLayers = activeStudy
    ? gisLayers.filter((l) => l.studyId === activeStudy.id)
    : [];

  const hasAoi = Boolean(
    (activeEpicWorkspace?.aoiRing && activeEpicWorkspace.aoiRing.length >= 4) ||
      activeStudy?.boundaryGeoJson ||
      projectLayers.some((l) => l.visible && l.type === 'vector_polygon' && l.features.length > 0)
  );

  const buildingsCount =
    activeEpicWorkspace?.epicResult?.quality.buildings.kept ??
    activeEpicWorkspace?.rawCollection?.buildings.length ??
    null;

  return (
    <div
      data-testid="project-workspace-bar"
      className="mb-5 bg-white rounded-2xl border border-slate-200/90 px-4 py-3 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden"
    >
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <span className="px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-black tracking-wide uppercase shrink-0">
          {msg(language, 'المشروع النشط', 'CURRENT PROJECT', 'CURRENT PROJECT')}
        </span>

        {activeStudy ? (
          <>
            {studies.length > 1 ? (
              <select
                data-testid="workspace-project-select"
                value={activeStudy.id}
                onChange={(e) => onSelectStudyId(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-900 max-w-[280px] outline-none"
              >
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.isExample ? '[EXAMPLE] ' : ''}
                    {s.reference} — {s.title}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[10px] shrink-0">
                  {activeStudy.reference}
                </span>
                <span className="text-xs font-bold text-slate-900 truncate max-w-[260px]">
                  {activeStudy.title}
                </span>
              </div>
            )}

            {activeStudy.isExample && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                {msg(language, 'مثال اختياري', 'Example Project', 'Example Project')}
              </span>
            )}

            {activeStudy.commune && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500">
                <MapPin className="w-3 h-3 text-slate-400" />
                {activeStudy.commune}
                {activeStudy.wilaya ? `, ${activeStudy.wilaya}` : ''}
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                hasAoi
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {hasAoi ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              <span>{hasAoi ? msg(language, 'AOI جاهزة', 'AOI prête', 'AOI Ready') : msg(language, 'بدون AOI', 'Sans AOI', 'No AOI')}</span>
            </span>

            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-slate-100 text-slate-700">
              <Layers className="w-3 h-3 text-slate-500" />
              <span>
                {projectLayers.length} {msg(language, 'طبقات', 'couches', 'layers')}
                {buildingsCount !== null ? ` • ${buildingsCount} ${msg(language, 'بناية', 'bât.', 'bldgs')}` : ''}
              </span>
            </span>
          </>
        ) : (
          <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1 rounded-xl" data-testid="workspace-no-project-badge">
            {msg(language, 'لا توجد بيانات لهذا المشروع — أنشئ مشروعاً جديداً أو افتح مشروعاً محفوظاً.', 'No data available for this project.', 'No data available for this project.')}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          data-testid="workspace-new-project-btn"
          onClick={() => onOpenLauncher('new')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>{msg(language, 'مشروع جديد', 'New Project', 'New Project')}</span>
        </button>

        <button
          type="button"
          data-testid="workspace-open-project-btn"
          onClick={() => onOpenLauncher('open')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
          <span>{msg(language, 'فتح / الأخيرة', 'Open / Recent', 'Open / Recent')}</span>
        </button>

        <button
          type="button"
          data-testid="workspace-example-project-btn"
          onClick={() => onOpenLauncher('example')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-600" />
          <span>{msg(language, 'مشروع تجريبي', 'Example Project', 'Example Project')}</span>
        </button>
      </div>
    </div>
  );
};
