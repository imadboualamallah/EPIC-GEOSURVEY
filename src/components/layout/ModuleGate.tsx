/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Guards project-scoped modules: requires an active study and, when the module
 * is not part of the study's enabled modules, says so instead of rendering it.
 */

import React from 'react';
import { FolderOpen, FolderPlus, PlusCircle } from 'lucide-react';
import { Language } from '../../i18n/translations.ts';
import { SHELL_TEXT, tr } from '../../i18n/nav.ts';
import { STUDY_MODULE_LABELS, StudyModuleId } from '../../domain/studyTypes.ts';
import { ProjectLauncherTab } from '../modules/ProjectLauncherModal.tsx';
import { msg } from '../../utils/validation.ts';

interface Props {
  language: Language;
  hasStudy: boolean;
  module?: StudyModuleId;
  enabled: boolean;
  onOpenLauncher: (tab: ProjectLauncherTab) => void;
  onEnableModule: (m: StudyModuleId) => void;
  children: React.ReactNode;
}

export const ModuleGate: React.FC<Props> = ({ language, hasStudy, module, enabled, onOpenLauncher, onEnableModule, children }) => {
  if (!hasStudy) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-4" data-testid="module-gate-no-project">
        <p className="text-sm font-semibold text-slate-700">{tr(language, SHELL_TEXT.requiresProject)}</p>
        <div className="flex justify-center gap-2">
          <button type="button" onClick={() => onOpenLauncher('open')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800">
            <FolderOpen className="w-4 h-4" /> {tr(language, SHELL_TEXT.openProject)}
          </button>
          <button type="button" onClick={() => onOpenLauncher('new')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white">
            <FolderPlus className="w-4 h-4" /> {tr(language, SHELL_TEXT.newProject)}
          </button>
        </div>
      </div>
    );
  }
  if (module && !enabled) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4" data-testid="module-gate-disabled">
        <p className="text-sm font-semibold text-slate-700">{tr(language, SHELL_TEXT.moduleDisabled)}</p>
        <button type="button" onClick={() => onEnableModule(module)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white">
          <PlusCircle className="w-4 h-4" />
          {msg(language, 'تفعيل: ', 'Activer : ', 'Enable: ')}
          {STUDY_MODULE_LABELS[module][language]}
        </button>
      </div>
    );
  }
  return <>{children}</>;
};
