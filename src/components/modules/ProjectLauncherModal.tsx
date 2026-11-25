/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * THE single entry point to create / open a Project and its Studies.
 * Inputs are adapted to the selected study type (Study Type Registry):
 * population / household / CES-COS are only requested when relevant.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { FolderPlus, FolderOpen, BookOpen, X, Trash2, MapPin, Clock, AlertCircle, Loader2 } from 'lucide-react';
import { Client, Project, SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import { CreateEmptyProjectInput } from '../../data/exampleProjectData.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import {
  ALL_STUDY_MODULES,
  STUDY_MODULE_LABELS,
  STUDY_TYPES,
  StudyModuleId,
  StudyTypeId,
  getStudyType,
  studyRequiresInput,
} from '../../domain/studyTypes.ts';

export type ProjectLauncherTab = 'new' | 'open' | 'example';

interface ProjectLauncherModalProps {
  isOpen: boolean;
  initialTab?: ProjectLauncherTab;
  studies: UrbanStudy[];
  projects: Project[];
  clients: Client[];
  epicWorkspaces: SavedEpicWorkspace[];
  activeStudyId: string;
  language: Language;
  onClose: () => void;
  onCreateNewProject: (input: CreateEmptyProjectInput) => Promise<void> | void;
  onOpenProject: (studyId: string) => Promise<void> | void;
  onDeleteStudy: (studyId: string) => Promise<void> | void;
  onLoadExampleProject: () => Promise<void> | void;
}

const input = 'w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500 bg-white';
const label = 'block text-xs font-bold text-slate-700 mb-1';

export const ProjectLauncherModal: React.FC<ProjectLauncherModalProps> = ({
  isOpen,
  initialTab = 'open',
  studies,
  projects,
  clients,
  epicWorkspaces,
  activeStudyId,
  language,
  onClose,
  onCreateNewProject,
  onOpenProject,
  onDeleteStudy,
  onLoadExampleProject,
}) => {
  const [tab, setTab] = useState<ProjectLauncherTab>(initialTab);
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const [studyType, setStudyType] = useState<StudyTypeId>('custom');
  const [modules, setModules] = useState<StudyModuleId[]>(getStudyType('custom').defaultModules);
  const [clientId, setClientId] = useState('');
  const [parentProjectId, setParentProjectId] = useState('');
  const [commune, setCommune] = useState('');
  const [wilaya, setWilaya] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [crs, setCrs] = useState('EPSG:4326 (WGS 84)');
  const [grossAreaHa, setGrossAreaHa] = useState('');
  const [targetPopulation, setTargetPopulation] = useState('');
  const [householdSize, setHouseholdSize] = useState('');
  const [formError, setFormError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [deletingStudy, setDeletingStudy] = useState<UrbanStudy | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setFormError('');
      setReference(`PRJ-${new Date().getFullYear()}-${String(projects.filter((p) => !p.isExample).length + 1).padStart(2, '0')}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab]);

  const needsProgramming = studyRequiresInput({ studyType, enabledModules: modules }, 'urban_programming');
  const needsArea = needsProgramming || studyRequiresInput({ studyType }, 'site_area');

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const userStudies = useMemo(
    () =>
      [...studies]
        .filter((s) => !s.isExample)
        .sort((a, b) => (b.lastOpenedAt || b.updatedAt || '').localeCompare(a.lastOpenedAt || a.updatedAt || '')),
    [studies]
  );
  const exampleStudy = useMemo(() => studies.find((s) => s.isExample) || null, [studies]);
  const wsByStudy = useMemo(() => new Map(epicWorkspaces.map((w) => [w.studyId, w])), [epicWorkspaces]);

  if (!isOpen) return null;

  const pickType = (id: StudyTypeId) => {
    setStudyType(id);
    setModules(getStudyType(id).defaultModules);
  };

  const toggleModule = (m: StudyModuleId) =>
    setModules((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]));

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!title.trim()) {
      setFormError(msg(language, 'يرجى إدخال اسم المشروع.', 'Veuillez saisir le nom du projet.', 'Project name is required.'));
      return;
    }
    if (modules.length === 0) {
      setFormError(msg(language, 'اختر وحدة واحدة على الأقل.', 'Sélectionnez au moins un module.', 'Select at least one module.'));
      return;
    }
    setIsBusy(true);
    try {
      await onCreateNewProject({
        title: title.trim(),
        reference: reference.trim() || undefined,
        studyType,
        enabledModules: modules,
        clientId: clientId || undefined,
        existingProjectId: parentProjectId || undefined,
        description: description.trim() || undefined,
        objectives: objectives.trim() || undefined,
        commune: commune.trim(),
        wilaya: wilaya.trim(),
        crs,
        grossAreaHa: needsArea && grossAreaHa ? parseFloat(grossAreaHa) : undefined,
        targetPopulation: needsProgramming && targetPopulation ? parseInt(targetPopulation, 10) : undefined,
        householdSize: needsProgramming && householdSize ? parseFloat(householdSize) : undefined,
      });
      setTitle('');
      setDescription('');
      setObjectives('');
      setGrossAreaHa('');
      setTargetPopulation('');
      setHouseholdSize('');
      onClose();
    } catch {
      setFormError(msg(language, 'تعذر إنشاء المشروع.', 'Erreur lors de la création du projet.', 'Failed to create project.'));
    } finally {
      setIsBusy(false);
    }
  };

  const tabBtn = (id: ProjectLauncherTab, Icon: React.ComponentType<{ className?: string }>, text: string) => (
    <button
      type="button"
      data-testid={`launcher-tab-${id}`}
      onClick={() => setTab(id)}
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold ${
        tab === id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
      }`}
    >
      <Icon className="w-4 h-4" />
      <span>{text}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" data-testid="project-launcher-modal">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h2 className="text-base font-black text-slate-900">{msg(language, 'المشاريع والدراسات', 'Projets & études', 'Projects & studies')}</h2>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-3 pb-2 border-b border-slate-100 flex flex-wrap gap-2">
          {tabBtn('new', FolderPlus, msg(language, 'مشروع / دراسة جديدة', 'Nouveau projet / étude', 'New project / study'))}
          {tabBtn('open', FolderOpen, `${msg(language, 'فتح', 'Ouvrir', 'Open')} (${userStudies.length})`)}
          {tabBtn('example', BookOpen, msg(language, 'مثال تعليمي', 'Exemple pédagogique', 'Learning example'))}
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'new' && (
            <form onSubmit={handleCreateSubmit} className="space-y-4" data-testid="new-project-form">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className={label}>{msg(language, 'الاسم *', 'Nom *', 'Name *')}</label>
                  <input type="text" required data-testid="new-project-title" value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
                </div>
                <div>
                  <label className={label}>{msg(language, 'المرجع', 'Référence', 'Reference')}</label>
                  <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className={`${input} font-mono`} />
                </div>
              </div>

              <div>
                <label className={label}>{msg(language, 'نوع المشروع / الدراسة', 'Type de projet / étude', 'Project / study type')}</label>
                <select data-testid="new-project-type" value={studyType} onChange={(e) => pickType(e.target.value as StudyTypeId)} className={input}>
                  {STUDY_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label[language]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>{msg(language, 'العميل', 'Client', 'Client')}</label>
                  <select data-testid="new-project-client" value={clientId} onChange={(e) => setClientId(e.target.value)} className={input}>
                    <option value="">{msg(language, '— بدون —', '— Aucun —', '— None —')}</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>{msg(language, 'المشروع الأم', 'Projet parent', 'Parent project')}</label>
                  <select data-testid="new-project-parent" value={parentProjectId} onChange={(e) => setParentProjectId(e.target.value)} className={input}>
                    <option value="">{msg(language, 'إنشاء مشروع جديد', 'Créer un nouveau projet', 'Create a new project')}</option>
                    {projects
                      .filter((p) => !p.isExample && p.status !== 'archive')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {msg(language, 'إضافة دراسة إلى: ', 'Ajouter une étude à : ', 'Add study to: ')}
                          {p.reference} — {p.title}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={label}>{msg(language, 'البلدية', 'Commune', 'Municipality')}</label>
                  <input type="text" data-testid="new-project-commune" value={commune} onChange={(e) => setCommune(e.target.value)} className={input} />
                </div>
                <div>
                  <label className={label}>{msg(language, 'الولاية', 'Wilaya', 'Province')}</label>
                  <input type="text" data-testid="new-project-wilaya" value={wilaya} onChange={(e) => setWilaya(e.target.value)} className={input} />
                </div>
                <div>
                  <label className={label}>CRS</label>
                  <select value={crs} onChange={(e) => setCrs(e.target.value)} className={`${input} font-mono`}>
                    <option value="EPSG:4326 (WGS 84)">WGS 84 (EPSG:4326)</option>
                    <option value="Voirol 1875 / Nord Algérie (EPSG:3055)">Voirol 1875 Nord (EPSG:3055)</option>
                    <option value="Voirol 1875 / Sud Algérie (EPSG:3056)">Voirol 1875 Sud (EPSG:3056)</option>
                    <option value="WGS 84 / UTM Zone 31N (EPSG:32631)">UTM 31N (EPSG:32631)</option>
                    <option value="WGS 84 / UTM Zone 32N (EPSG:32632)">UTM 32N (EPSG:32632)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>{msg(language, 'الوصف', 'Description', 'Description')}</label>
                  <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={input} />
                </div>
                <div>
                  <label className={label}>{msg(language, 'الأهداف', 'Objectifs', 'Objectives')}</label>
                  <textarea rows={2} value={objectives} onChange={(e) => setObjectives(e.target.value)} className={input} />
                </div>
              </div>

              <div>
                <label className={label}>{msg(language, 'الوحدات المفعّلة', 'Modules activés', 'Enabled modules')}</label>
                <div className="flex flex-wrap gap-1.5" data-testid="new-project-modules">
                  {ALL_STUDY_MODULES.map((m) => (
                    <button
                      type="button"
                      key={m}
                      data-testid={`module-toggle-${m}`}
                      onClick={() => toggleModule(m)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                        modules.includes(m) ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {STUDY_MODULE_LABELS[m][language]}
                    </button>
                  ))}
                </div>
              </div>

              {(needsArea || needsProgramming) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  {needsArea && (
                    <div>
                      <label className={label}>{msg(language, 'المساحة (هكتار)', 'Superficie (ha)', 'Area (ha)')}</label>
                      <input type="number" min="0" step="0.01" value={grossAreaHa} onChange={(e) => setGrossAreaHa(e.target.value)} className={`${input} font-mono`} />
                    </div>
                  )}
                  {needsProgramming && (
                    <>
                      <div>
                        <label className={label}>{msg(language, 'السكان الحاليون', 'Population actuelle', 'Current population')}</label>
                        <input type="number" min="0" data-testid="new-project-population" value={targetPopulation} onChange={(e) => setTargetPopulation(e.target.value)} className={`${input} font-mono`} />
                      </div>
                      <div>
                        <label className={label}>{msg(language, 'حجم الأسرة (TOL)', 'Taille ménage (TOL)', 'Household size')}</label>
                        <input type="number" min="0" step="0.01" value={householdSize} onChange={(e) => setHouseholdSize(e.target.value)} className={`${input} font-mono`} />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isBusy} data-testid="create-empty-project-submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60">
                  {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'إنشاء', 'Créer', 'Create')}</span>
                </button>
              </div>
            </form>
          )}

          {tab === 'open' && (
            <div className="space-y-2.5" data-testid="recent-projects-list">
              {userStudies.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
                  <p className="text-xs font-semibold text-slate-600">{msg(language, 'لا توجد مشاريع بعد.', 'Aucun projet pour le moment.', 'No projects yet.')}</p>
                  <button type="button" onClick={() => setTab('new')} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">
                    {msg(language, '+ مشروع جديد', '+ Nouveau projet', '+ New project')}
                  </button>
                </div>
              ) : (
                userStudies.map((s) => {
                  const ws = wsByStudy.get(s.id);
                  const hasAoi = Boolean(ws?.aoiRing && ws.aoiRing.length >= 4) || Boolean(s.boundaryGeoJson);
                  const parent = s.projectId ? projectsById.get(s.projectId) : undefined;
                  const isActive = s.id === activeStudyId;
                  return (
                    <div
                      key={s.id}
                      data-testid={`project-row-${s.id}`}
                      className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${isActive ? 'bg-blue-50/70 border-blue-300' : 'bg-white border-slate-200'}`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px]">{s.reference}</span>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">{getStudyType(s.studyType).label[language]}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${hasAoi ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {hasAoi ? 'AOI ✓' : 'AOI —'}
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-slate-900 truncate">{s.title}</h3>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          {parent && parent.title !== s.title && <span>{parent.reference} — {parent.title}</span>}
                          {(s.commune || s.wilaya) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {[s.commune, s.wilaya].filter(Boolean).join(', ')}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                            <Clock className="w-3 h-3" />
                            {(s.lastOpenedAt || s.updatedAt || '').slice(0, 10)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await onOpenProject(s.id);
                            onClose();
                          }}
                          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                        >
                          {msg(language, 'فتح', 'Ouvrir', 'Open')}
                        </button>
                        <button type="button" onClick={() => setDeletingStudy(s)} className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50" title={msg(language, 'حذف الدراسة', 'Supprimer l’étude', 'Delete study')}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'example' && (
            <div className="space-y-4" data-testid="example-project-panel">
              <div className="p-5 rounded-2xl border border-amber-200 bg-amber-50/50 space-y-3">
                <h3 className="text-sm font-black text-slate-900">{msg(language, 'مثال: POS الشراقة غرب (45 هكتار)', 'Exemple : POS Chéraga Ouest (45 ha)', 'Example: Chéraga Ouest POS (45 ha)')}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {msg(
                    language,
                    'بيانات تعليمية في فضاء معرّفات منفصل (example-/ex-). لا تُحمَّل تلقائياً ويمكن إزالتها دون المساس ببياناتك.',
                    'Données pédagogiques dans un espace d’identifiants séparé (example-/ex-). Jamais chargées automatiquement, supprimables sans toucher vos données.',
                    'Learning data in a separate id namespace (example-/ex-). Never auto-loaded and removable without touching your data.'
                  )}
                </p>
                <div className="flex flex-wrap gap-2 justify-end">
                  {exampleStudy && (
                    <button type="button" onClick={async () => { await onOpenProject(exampleStudy.id); onClose(); }} className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800">
                      {msg(language, 'فتح المثال', 'Ouvrir l’exemple', 'Open example')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid="load-example-project-btn"
                    onClick={async () => {
                      setIsBusy(true);
                      try {
                        await onLoadExampleProject();
                        onClose();
                      } finally {
                        setIsBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-60"
                  >
                    {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4 text-amber-400" />}
                    <span>{exampleStudy ? msg(language, 'إعادة تحميل المثال', 'Recharger l’exemple', 'Reload example') : msg(language, 'تحميل المثال', 'Charger l’exemple', 'Load example')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(deletingStudy)}
        language={language}
        isLoading={isBusy}
        message={msg(
          language,
          `حذف الدراسة "${deletingStudy?.title}" وطبقاتها وتحليلها؟ لن يُحذف المشروع الأم ولا الفواتير أو الوثائق؛ تبقى الكميات والوثائق مرتبطة بالمشروع.`,
          `Supprimer l’étude « ${deletingStudy?.title} », ses couches et son analyse ? Le projet parent, les factures et les documents sont conservés ; métrés et documents restent rattachés au projet.`,
          `Delete study "${deletingStudy?.title}", its layers and analysis? The parent project, invoices and documents are kept; BOQ lines and documents stay attached to the project.`
        )}
        onConfirm={async () => {
          if (!deletingStudy) return;
          setIsBusy(true);
          try {
            await onDeleteStudy(deletingStudy.id);
            setDeletingStudy(null);
          } finally {
            setIsBusy(false);
          }
        }}
        onCancel={() => setDeletingStudy(null)}
      />
    </div>
  );
};
