/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  FolderPlus,
  FolderOpen,
  BookOpen,
  X,
  Trash2,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { SavedEpicWorkspace, UrbanStudy } from '../../types/index.ts';
import { CreateEmptyProjectInput } from '../../data/exampleProjectData.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

export type ProjectLauncherTab = 'new' | 'open' | 'example';

interface ProjectLauncherModalProps {
  isOpen: boolean;
  initialTab?: ProjectLauncherTab;
  studies: UrbanStudy[];
  epicWorkspaces: SavedEpicWorkspace[];
  activeStudyId: string;
  language: Language;
  onClose: () => void;
  onCreateNewProject: (input: CreateEmptyProjectInput) => Promise<void> | void;
  onOpenProject: (studyId: string) => Promise<void> | void;
  onDeleteProject: (studyId: string, projectId?: string) => Promise<void> | void;
  onLoadExampleProject: () => Promise<void> | void;
}

export const ProjectLauncherModal: React.FC<ProjectLauncherModalProps> = ({
  isOpen,
  initialTab = 'open',
  studies,
  epicWorkspaces,
  activeStudyId,
  language,
  onClose,
  onCreateNewProject,
  onOpenProject,
  onDeleteProject,
  onLoadExampleProject,
}) => {
  const [tab, setTab] = useState<ProjectLauncherTab>(initialTab);
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const [commune, setCommune] = useState('');
  const [wilaya, setWilaya] = useState('');
  const [planningStage, setPlanningStage] = useState<UrbanStudy['planningStage']>('pos_pau');
  const [crs, setCrs] = useState('EPSG:4326 (WGS 84)');
  const [grossAreaHa, setGrossAreaHa] = useState('');
  const [targetPopulation, setTargetPopulation] = useState('');
  const [formError, setFormError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [deletingStudy, setDeletingStudy] = useState<UrbanStudy | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setFormError('');
      setReference(`PRJ-${new Date().getFullYear()}-${String(studies.filter((s) => !s.isExample).length + 1).padStart(2, '0')}`);
    }
  }, [isOpen, initialTab]);

  const recentUserStudies = useMemo(() => {
    return [...studies]
      .filter((s) => !s.isExample)
      .sort((a, b) => (b.lastOpenedAt || b.updatedAt || '').localeCompare(a.lastOpenedAt || a.updatedAt || ''));
  }, [studies]);

  const loadedExampleStudy = useMemo(() => studies.find((s) => s.isExample) || null, [studies]);

  const workspaceByStudyId = useMemo(() => {
    const map = new Map<string, SavedEpicWorkspace>();
    epicWorkspaces.forEach((ws) => map.set(ws.studyId, ws));
    return map;
  }, [epicWorkspaces]);

  if (!isOpen) return null;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!title.trim()) {
      setFormError(msg(language, 'يرجى إدخال عنوان المشروع.', 'Veuillez saisir le titre du projet.', 'Project title is required.'));
      return;
    }
    if (!commune.trim() || !wilaya.trim()) {
      setFormError(msg(language, 'يرجى تحديد البلدية والولاية.', 'Veuillez indiquer la commune et la wilaya.', 'Commune and Wilaya are required.'));
      return;
    }

    setIsBusy(true);
    try {
      await onCreateNewProject({
        title: title.trim(),
        reference: reference.trim() || undefined,
        commune: commune.trim(),
        wilaya: wilaya.trim(),
        planningStage,
        crs,
        grossAreaHa: grossAreaHa ? parseFloat(grossAreaHa) : undefined,
        targetPopulation: targetPopulation ? parseInt(targetPopulation, 10) : undefined,
      });
      setTitle('');
      setCommune('');
      setWilaya('');
      setGrossAreaHa('');
      setTargetPopulation('');
      onClose();
    } catch {
      setFormError(msg(language, 'تعذر إنشاء مساحة عمل المشروع.', 'Erreur lors de la création du projet.', 'Failed to create project.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadExample = async () => {
    setIsBusy(true);
    try {
      await onLoadExampleProject();
      onClose();
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingStudy) return;
    setIsBusy(true);
    try {
      await onDeleteProject(deletingStudy.id, deletingStudy.projectId);
      setDeletingStudy(null);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      data-testid="project-launcher-modal"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-900">
              {msg(language, 'إدارة فضاءات المشاريع (Project Workspace)', 'Gestion des Projets (Workspace)', 'Project Workspace Manager')}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {msg(
                language,
                'كل مشروع مستقل تماماً بمعطياته، حدوده (AOI)، طبقاته ونتائج تحليله وبرمجته.',
                'Chaque projet est 100% isolé : AOI, couches SIG, analyse EPIC, diagnostic et programmation.',
                'Each project workspace is strictly isolated with its own AOI, layers, analysis, and programming.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-100 flex flex-wrap gap-2 bg-white">
          <button
            type="button"
            data-testid="launcher-tab-new"
            onClick={() => setTab('new')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'new' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FolderPlus className="w-4 h-4" />
            <span>{msg(language, 'مشروع جديد (فارغ 100%)', 'Nouveau Projet', 'New Project')}</span>
          </button>

          <button
            type="button"
            data-testid="launcher-tab-open"
            onClick={() => setTab('open')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'open' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span>
              {msg(language, 'فتح / المشاريع الأخيرة', 'Ouvrir / Projets Récents', 'Open / Recent Projects')} ({recentUserStudies.length})
            </span>
          </button>

          <button
            type="button"
            data-testid="launcher-tab-example"
            onClick={() => setTab('example')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'example' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>{msg(language, 'مشروع تجريبي اختياري', 'Projet Exemple (Optionnel)', 'Example Project')}</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'new' && (
            <form onSubmit={handleCreateSubmit} className="space-y-4" data-testid="new-project-form">
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>
                  {msg(
                    language,
                    'يبدأ المشروع الجديد بمساحة عمل فارغة تماماً (بدون أي حدود AOI أو مبانٍ أو نتائج افتراضية). يمكنك بعد الإنشاء رسم AOI أو استيراد طبقات GIS مباشرة.',
                    'Le nouveau projet démarre avec un espace 100% vide (aucune AOI, aucun bâtiment ni résultat par défaut).',
                    'A new project starts 100% empty with zero demo AOI, buildings, or indicators.'
                  )}
                </span>
              </div>

              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'عنوان المشروع *', 'Titre du Projet *', 'Project Title *')}
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="new-project-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={msg(language, 'مثال: مخطط شغل الأراضي سيدي عبد الله قطاع 3', 'Ex: POS Sidi Abdellah Secteur 3', 'e.g. POS Sector 3')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'الرمز المرجعي', 'Référence', 'Reference')}
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'البلدية *', 'Commune *', 'Commune *')}
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="new-project-commune"
                    value={commune}
                    onChange={(e) => setCommune(e.target.value)}
                    placeholder={msg(language, 'مثال: زرالدة / سطيف / وهران', 'Ex: Zéralda / Sétif / Oran', 'Commune')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'الولاية *', 'Wilaya *', 'Wilaya *')}
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="new-project-wilaya"
                    value={wilaya}
                    onChange={(e) => setWilaya(e.target.value)}
                    placeholder={msg(language, 'مثال: الجزائر / سطيف / وهران', 'Ex: Alger / Sétif / Oran', 'Wilaya')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'نوع الدراسة / التخطيط', 'Type d’étude', 'Planning Stage')}
                  </label>
                  <select
                    value={planningStage}
                    onChange={(e) => setPlanningStage(e.target.value as UrbanStudy['planningStage'])}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none focus:border-blue-500"
                  >
                    <option value="pos_pau">{msg(language, 'مخطط شغل الأراضي / PDAU', 'POS / PDAU', 'POS / Master Plan')}</option>
                    <option value="lotissement_zac">{msg(language, 'تجزئة ومحيط عمراني (ZAC)', 'Lotissement / ZAC', 'Subdivision / ZAC')}</option>
                    <option value="diagnostic">{msg(language, 'تشخيص عمراني', 'Diagnostic urbain', 'Urban Diagnostic')}</option>
                    <option value="renovation_urbaine">{msg(language, 'إعادة هيكلة عمرانية', 'Rénovation urbaine', 'Urban Renewal')}</option>
                    <option value="etude_impact">{msg(language, 'دراسة التأثير', 'Étude d’impact', 'Impact Study')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'نظام الإحداثيات (CRS)', 'Système CRS', 'Coordinate Reference System')}
                  </label>
                  <select
                    value={crs}
                    onChange={(e) => setCrs(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-mono outline-none focus:border-blue-500"
                  >
                    <option value="EPSG:4326 (WGS 84)">WGS 84 Geographic (EPSG:4326)</option>
                    <option value="Voirol 1875 / Nord Algérie (EPSG:3055)">Voirol 1875 / Nord Algérie (EPSG:3055)</option>
                    <option value="Voirol 1875 / Sud Algérie (EPSG:3056)">Voirol 1875 / Sud Algérie (EPSG:3056)</option>
                    <option value="WGS 84 / UTM Zone 31N (EPSG:32631)">WGS 84 / UTM 31N (EPSG:32631)</option>
                    <option value="WGS 84 / UTM Zone 32N (EPSG:32632)">WGS 84 / UTM 32N (EPSG:32632)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'المساحة التقديرية (هكتار - اختياري)', 'Superficie estimée (ha - optionnel)', 'Gross Area (ha - optional)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={grossAreaHa}
                    onChange={(e) => setGrossAreaHa(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {msg(language, 'التعداد السكاني المستهدف (اختياري)', 'Population cible (optionnel)', 'Target Population (optional)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={targetPopulation}
                    onChange={(e) => setTargetPopulation(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  data-testid="create-empty-project-submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs disabled:opacity-60"
                >
                  {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'إنشاء وفتح مساحة العمل', 'Créer et Ouvrir', 'Create Workspace')}</span>
                </button>
              </div>
            </form>
          )}

          {tab === 'open' && (
            <div className="space-y-3" data-testid="recent-projects-list">
              {recentUserStudies.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-3">
                  <p className="text-xs font-semibold text-slate-600">
                    {msg(
                      language,
                      'لا توجد مشاريع مخصصة محفوظة بعد. أنشئ مشروعاً جديداً فارغاً أو افتح المشروع التجريبي الاختياري.',
                      'Aucun projet enregistré pour le moment. Créez un nouveau projet vide ou ouvrez le projet exemple.',
                      'No projects found. Create a new empty project or open the optional example project.'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('new')}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                    >
                      {msg(language, '+ إنشاء مشروع جديد', '+ Nouveau Projet', '+ New Project')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('example')}
                      className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold"
                    >
                      {msg(language, 'المشروع التجريبي الاختياري', 'Projet Exemple', 'Example Project')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recentUserStudies.map((s) => {
                    const ws = workspaceByStudyId.get(s.id);
                    const hasAoi = Boolean(ws?.aoiRing && ws.aoiRing.length >= 4) || Boolean(s.boundaryGeoJson);
                    const isActive = s.id === activeStudyId;
                    return (
                      <div
                        key={s.id}
                        data-testid={`project-row-${s.id}`}
                        className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isActive
                            ? 'bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/15'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px]">
                              {s.reference}
                            </span>
                            {isActive && (
                              <span className="px-2 py-0.5 rounded bg-blue-600 text-white font-bold text-[10px]">
                                {msg(language, 'نشط حالياً', 'Actif', 'Active')}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                hasAoi ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {hasAoi ? msg(language, 'AOI محددة', 'AOI définie', 'AOI Ready') : msg(language, 'بدون AOI', 'Sans AOI', 'No AOI')}
                            </span>
                          </div>
                          <h3 className="text-xs font-bold text-slate-900 truncate">{s.title}</h3>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {s.commune}, {s.wilaya}
                            </span>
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
                            {msg(language, 'فتح المشروع', 'Ouvrir', 'Open')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingStudy(s)}
                            className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                            title={msg(language, 'حذف المشروع', 'Supprimer', 'Delete')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {loadedExampleStudy && (
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    {msg(language, 'المشروع التجريبي المحمل (معزول)', 'Projet Exemple Chargé (Isolé)', 'Loaded Example Project (Isolated)')}
                  </div>
                  <div className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">EXAMPLE</span>
                        <span className="font-mono text-[10px] font-bold text-slate-600">{loadedExampleStudy.reference}</span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 mt-1">{loadedExampleStudy.title}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await onOpenProject(loadedExampleStudy.id);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                      >
                        {msg(language, 'فتح المثال', 'Ouvrir Exemple', 'Open Example')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingStudy(loadedExampleStudy)}
                        className="p-1.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                        title={msg(language, 'إزالة المثال', 'Retirer', 'Remove')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'example' && (
            <div className="space-y-4" data-testid="example-project-panel">
              <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
                      {msg(language, 'مشروع تجريبي اختياري للتعلم والاختبار', 'Projet Exemple Optionnel', 'Optional Learning Example')}
                    </span>
                    <h3 className="text-sm font-black text-slate-900 mt-1">
                      {msg(language, 'مثال: مخطط شغل الأراضي (POS n° 04) — الشراقة غرب 45 هكتار', 'Exemple : POS n° 04 — Chéraga Ouest (45 ha)', 'Example: Chéraga Ouest POS 45 ha')}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {msg(
                        language,
                        'يحتوي هذا المشروع التجريبي على طبقات GIS وطرقات وتجهيزات نموذجية للتعرف على سير العمل. لا يتم تحميله تلقائياً ولا يؤثر على مشاريعك الخاصة.',
                        'Cet exemple isolé inclut des couches SIG, voiries et équipements de démonstration. Il n’est jamais utilisé par défaut pour vos projets.',
                        'Includes sample GIS layers, roads, and facilities strictly isolated inside the example workspace.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid="load-example-project-btn"
                    onClick={handleLoadExample}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs disabled:opacity-60"
                  >
                    {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4 text-amber-400" />}
                    <span>{msg(language, 'تحميل وفتح المشروع التجريبي', 'Charger et Ouvrir l’Exemple', 'Load & Open Example Project')}</span>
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
          `هل تريد حذف مساحة عمل المشروع "${deletingStudy?.title}" وجميع طبقاته ونتائجه؟`,
          `Supprimer l'espace projet "${deletingStudy?.title}" et toutes ses données ?`,
          `Delete project workspace "${deletingStudy?.title}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingStudy(null)}
      />
    </div>
  );
};
