/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Calendar,
  MapPin,
  Trash2,
  Edit,
  TrendingUp,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import { Project, Client, Parcel, SurveyMission, ProjectType, UrbanStudy } from '../../types/index.ts';
import { getStudyType } from '../../domain/studyTypes.ts';
import { formatCurrency } from '../../utils/topoMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg, isValidDateRange } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface ProjectsViewProps {
  projects: Project[];
  clients: Client[];
  parcels: Parcel[];
  missions: SurveyMission[];
  currency: string;
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveProject: (project: Project) => void | Promise<void>;
  onDeleteProject: (id: string) => void | Promise<void>;
  onOpenParcelsForProject?: (projectId: string) => void;
  studies?: UrbanStudy[];
  onOpenStudy?: (studyId: string) => void;
  onNewProject?: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  clients,
  parcels,
  missions,
  currency,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveProject,
  onDeleteProject,
  studies = [],
  onOpenStudy,
  onNewProject,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'en_cours' | 'termine' | 'en_attente'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [viewingProject, setViewingProject] = useState<Project | null>(null);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [reference, setReference] = useState('');
  const [title, setTitle] = useState('');
  const [clientId, setClientId] = useState(clients[0]?.id || '');
  const [type, setType] = useState<ProjectType>('bornage');
  const [status, setStatus] = useState<'en_cours' | 'termine' | 'en_attente'>('en_cours');
  const [location, setLocation] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [deadline, setDeadline] = useState('');
  const [budget, setBudget] = useState('');
  const [description, setDescription] = useState('');
  const [assignedLeader, setAssignedLeader] = useState('');

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filtered = projects.filter((p) => {
    const matches =
      !effectiveSearch ||
      p.reference.toLowerCase().includes(effectiveSearch) ||
      p.title.toLowerCase().includes(effectiveSearch) ||
      p.location.toLowerCase().includes(effectiveSearch);
    const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
    return matches && matchesStatus;
  });

  const getClientName = (cid: string) => {
    const c = clients.find((cli) => cli.id === cid);
    return c ? c.name : msg(language, 'عميل غير محدد', 'Client non renseigné', 'Unassigned');
  };

  const getParcelsCount = (pid: string) => parcels.filter((par) => par.projectId === pid).length;
  const getMissionsCount = (pid: string) => missions.filter((m) => m.projectId === pid).length;

  const openCreateModal = () => {
    setEditingProject(null);
    setFormError('');
    setReference(`DOS-${new Date().getFullYear()}-DZ${String(projects.length + 1).padStart(2, '0')}`);
    setTitle('');
    setClientId(clients[0]?.id || '');
    setType('bornage');
    setStatus('en_cours');
    setLocation('');
    setStartDate(new Date().toISOString().split('T')[0]);
    setDeadline('');
    setBudget('1000000');
    setDescription('');
    setAssignedLeader('م. كريم بن علي');
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (p: Project) => {
    setEditingProject(p);
    setFormError('');
    setReference(p.reference);
    setTitle(p.title);
    setClientId(p.clientId);
    setType(p.type);
    setStatus((p.status === 'archive' ? 'termine' : p.status) as 'en_cours' | 'termine' | 'en_attente');
    setLocation(p.location);
    setStartDate(p.startDate);
    setDeadline(p.deadline);
    setBudget(String(p.budget));
    setDescription(p.description || '');
    setAssignedLeader(p.assignedLeader || 'م. كريم بن علي');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const budgetVal = parseFloat(budget);

    if (!reference.trim()) {
      setFormError(msg(language, 'مرجع المشروع إلزامي.', 'La référence du dossier est requise.', 'Project reference is required.'));
      return;
    }
    if (!title.trim()) {
      setFormError(msg(language, 'عنوان المشروع إلزامي.', "L'intitulé de l'affaire est requis.", 'Project title is required.'));
      return;
    }
    if (isNaN(budgetVal) || budgetVal < 0) {
      setFormError(msg(language, 'الميزانية يجب أن تكون 0 أو أكثر.', 'Le budget doit être ≥ 0.', 'Budget must be >= 0.'));
      return;
    }
    if (deadline && !isValidDateRange(startDate, deadline)) {
      setFormError(msg(language, 'تاريخ التسليم يجب أن يكون بعد أو يساوي تاريخ البدء.', 'La date d’échéance doit être ≥ date de début.', 'Deadline must be on or after start date.'));
      return;
    }

    const saved: Project = {
      id: editingProject?.id || `dos_${Date.now()}`,
      reference: reference.trim(),
      title: title.trim(),
      clientId,
      type,
      status,
      location: location.trim() || msg(language, 'الجزائر', 'Alger', 'Algiers'),
      startDate,
      deadline: deadline || startDate,
      budget: budgetVal,
      description: description.trim() || undefined,
      assignedLeader: assignedLeader.trim(),
      parcelsCount: editingProject ? getParcelsCount(editingProject.id) : 0,
      createdAt: editingProject?.createdAt || new Date().toISOString().split('T')[0],
    };

    try {
      setIsSaving(true);
      await onSaveProject(saved);
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'حدث خطأ أثناء حفظ المشروع.', 'Erreur lors de la sauvegarde.', 'Failed to save project.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingProject) return;
    try {
      setIsDeleting(true);
      await onDeleteProject(deletingProject.id);
      setDeletingProject(null);
    } catch {
      // Refused (dependencies) – message shown by the shell; keep the dialog closed.
      setDeletingProject(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const statusLabel = (st: Project['status']) => {
    if (st === 'en_cours') return msg(language, 'قيد التنفيذ', 'En cours', 'In Progress');
    if (st === 'termine' || st === 'archive') return msg(language, 'مكتمل', 'Terminé', 'Completed');
    return msg(language, 'في الانتظار', 'En attente', 'Pending');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'المشاريع', 'Projets', 'Projects')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {projects.length} {msg(language, 'ملف مشروع · متابعة الأشغال والتحديد', 'affaires au total · Suivi des opérations', 'total projects')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث بالمرجع، العنوان، الموقع...', 'Rechercher référence, titre...', 'Search ref, title...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button type="button" onClick={() => setStatusFilter('all')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'الكل', 'Tous', 'All')}
            </button>
            <button type="button" onClick={() => setStatusFilter('en_cours')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${statusFilter === 'en_cours' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'قيد التنفيذ', 'En cours', 'Active')}
            </button>
            <button type="button" onClick={() => setStatusFilter('termine')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${statusFilter === 'termine' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'مكتمل', 'Terminés', 'Done')}
            </button>
          </div>

          <button
            type="button"
            onClick={onNewProject || openCreateModal}
            data-testid="add-project-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, 'إضافة مشروع', 'Nouveau Dossier', 'New Project')}</span>
          </button>
        </div>
      </div>

      {/* Projects List Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((project) => {
          const clientName = getClientName(project.clientId);
          const pCount = getParcelsCount(project.id);
          const mCount = getMissionsCount(project.id);

          return (
            <div key={project.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-mono text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
                    {project.reference}
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        project.status === 'en_cours'
                          ? 'bg-blue-100 text-blue-800'
                          : project.status === 'termine'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {statusLabel(project.status)}
                    </span>
                    <button type="button" onClick={() => setViewingProject(project)} className="p-1 text-slate-400 hover:text-blue-600 rounded" title={msg(language, 'عرض', 'Voir', 'View')}>
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => openEditModal(project)} className="p-1 text-slate-400 hover:text-amber-600 rounded" title={msg(language, 'تعديل', 'Modifier', 'Edit')}>
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setDeletingProject(project)} className="p-1 text-slate-400 hover:text-red-600 rounded" title={msg(language, 'حذف', 'Supprimer', 'Delete')}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug mb-1">{project.title}</h3>
                <p className="text-xs text-slate-500 font-medium mb-3">
                  {msg(language, 'العميل:', 'Client :', 'Client:')} <span className="text-slate-700">{clientName}</span>
                </p>

                <div className="space-y-1 text-xs text-slate-600 mb-4">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{project.location}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono text-slate-500">{project.startDate} → {project.deadline}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono font-semibold text-slate-700">
                      {formatCurrency(project.budget, currency)}
                    </span>
                  </div>
                </div>
              </div>

              {studies.filter((st) => st.projectId === project.id).length > 0 && (
                <div className="mb-3 space-y-1" data-testid={`project-studies-${project.id}`}>
                  {studies
                    .filter((st) => st.projectId === project.id)
                    .map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onOpenStudy?.(st.id)}
                        className="w-full text-start px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-blue-50 text-[11px] flex justify-between gap-2"
                      >
                        <span className="font-semibold text-slate-800 truncate">{st.title}</span>
                        <span className="text-slate-500 shrink-0">{getStudyType(st.studyType).label[language]}</span>
                      </button>
                    ))}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-slate-700">{pCount} {msg(language, 'قطعة', 'parcelle(s)', 'parcel(s)')}</span>
                  <span className="text-slate-400">&bull;</span>
                  <span className="font-semibold text-slate-700">{mCount} {msg(language, 'مهمة', 'mission(s)', 'mission(s)')}</span>
                </div>
                <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                  {project.assignedLeader || ''}
                </span>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-400">
            {msg(language, 'لا توجد مشاريع مطابقة.', 'Aucun dossier trouvé.', 'No projects found.')}
          </div>
        )}
      </div>

      {/* Add / Edit Project Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="project-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingProject ? msg(language, 'تعديل ملف المشروع', 'Modifier le Dossier', 'Edit Project') : msg(language, 'إضافة مشروع / ملف جديد', 'Nouveau Dossier / Affaire', 'New Project')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'مرجع الملف *', 'Référence Dossier *', 'Project Ref *')}
                  </label>
                  <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="DOS-2026-DZ04" className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'العميل صاحب المشروع *', 'Client Commanditaire *', 'Client *')}
                  </label>
                  <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {msg(language, 'اسم المشروع / موضوع المهمة *', "Intitulé de l'Affaire *", 'Project Title *')}
                </label>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={msg(language, 'مثال: رفع طوبوغرافي وتحديد حدود تجزئة سكنية', 'Ex: Levé topographique & bornage', 'e.g. Topographic survey & boundary')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-blue-500" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'نوع العملية', "Type d'Opération", 'Operation Type')}</label>
                  <select value={type} onChange={(e: any) => setType(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="bornage">{msg(language, 'تحديد ومسح عقاري (Bornage)', 'Bornage & Délimitation', 'Boundary Survey')}</option>
                    <option value="levee_topo">{msg(language, 'رفع طوبوغرافي منتظم', 'Levé Topographique Régulier', 'Topographic Survey')}</option>
                    <option value="implantation">{msg(language, 'توقيع المنشآت', "Implantation d'Ouvrages", 'Stakeout')}</option>
                    <option value="voirie_reseaux">{msg(language, 'الطرق والشبكات المختلفة (VRD)', 'Voirie & Réseaux Divers (VRD)', 'VRD Networks')}</option>
                    <option value="cubature">{msg(language, 'حساب المكعبات والحفر/الردم', 'Cubatures & Terrassement', 'Earthwork Volumes')}</option>
                    <option value="drone_ortho">{msg(language, 'مسح بالدرون ونمذجة تضاريس', 'Photogrammétrie Drone & MNT', 'Drone & DTM')}</option>
                    <option value="copropriete">{msg(language, 'قسمة وملكية مشتركة', 'Division en Copropriété', 'Co-ownership')}</option>
                    <option value="pos_pau">{msg(language, 'دراسة عمرانية POS / PDAU', 'Étude POS / PDAU', 'Urban Planning Study')}</option>
                    <option value="lotissement_zac">{msg(language, 'تجزئة ومحيط عمراني', 'Lotissement / ZAC', 'Subdivision / ZAC')}</option>
                    <option value="sig_etude">{msg(language, 'نظم المعلومات الجغرافية SIG', 'Étude SIG & Aménagement', 'GIS Study')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'حالة المشروع', 'Statut du Dossier', 'Status')}</label>
                  <select value={status} onChange={(e: any) => setStatus(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="en_cours">{statusLabel('en_cours')}</option>
                    <option value="en_attente">{statusLabel('en_attente')}</option>
                    <option value="termine">{statusLabel('termine')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الموقع (البلدية / الولاية)', 'Localisation', 'Location')}</label>
                  <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={msg(language, 'مثال: الشراقة، الجزائر العاصمة', 'Ex: Chéraga, Alger', 'e.g. Chéraga, Algiers')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, `الميزانية (${currency})`, `Budget (${currency})`, `Budget (${currency})`)}</label>
                  <input type="number" min="0" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'تاريخ البدء', 'Date Début', 'Start Date')}</label>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الأجل التعاقدي', 'Échéance', 'Deadline')}</label>
                  <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المهندس المسؤول', 'Ingénieur Responsable', 'Lead Engineer')}</label>
                <input type="text" value={assignedLeader} onChange={(e) => setAssignedLeader(e.target.value)} placeholder={msg(language, 'م. كريم بن علي', 'Ing. Karim Benali', 'Ing. Karim Benali')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'وصف وملاحظات المشروع', 'Description & Observations', 'Description')}</label>
                <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} data-testid="save-project-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ المشروع', "Enregistrer l'Affaire", 'Save Project')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Project Details Modal */}
      {viewingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-600">{viewingProject.reference}</span>
                <h3 className="text-base font-bold text-slate-900">{viewingProject.title}</h3>
              </div>
              <button type="button" onClick={() => setViewingProject(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs bg-slate-50/50">
              <div className="grid grid-cols-2 gap-3">
                <div><span className="text-slate-400 block">{msg(language, 'العميل', 'Client', 'Client')}</span><strong>{getClientName(viewingProject.clientId)}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الحالة', 'Statut', 'Status')}</span><strong>{statusLabel(viewingProject.status)}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الموقع', 'Localisation', 'Location')}</span><strong>{viewingProject.location}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الميزانية', 'Budget', 'Budget')}</span><strong className="font-mono text-blue-700">{formatCurrency(viewingProject.budget, currency)}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الفترة', 'Période', 'Timeline')}</span><strong className="font-mono">{viewingProject.startDate} → {viewingProject.deadline}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'المسؤول', 'Responsable', 'Lead')}</span><strong>{viewingProject.assignedLeader || '-'}</strong></div>
              </div>
              {viewingProject.description && (
                <div className="p-3 bg-white border border-slate-200 rounded-xl text-slate-700">{viewingProject.description}</div>
              )}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const p = viewingProject; setViewingProject(null); openEditModal(p); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingProject(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingProject)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل أنت متأكد من حذف المشروع "${deletingProject?.reference} - ${deletingProject?.title}"؟`,
          `Supprimer définitivement le dossier "${deletingProject?.reference}" ?`,
          `Delete project "${deletingProject?.reference}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingProject(null)}
      />
    </div>
  );
};
