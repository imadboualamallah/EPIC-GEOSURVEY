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
  Users,
  Truck,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import { SurveyMission, Project, Staff, Equipment, MissionStatus } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg, isValidDateRange } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface MissionsViewProps {
  missions: SurveyMission[];
  projects: Project[];
  staff: Staff[];
  equipment: Equipment[];
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveMission: (mission: SurveyMission) => void | Promise<void>;
  onDeleteMission: (id: string) => void | Promise<void>;
}

export const MissionsView: React.FC<MissionsViewProps> = ({
  missions,
  projects,
  staff,
  equipment,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveMission,
  onDeleteMission,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MissionStatus>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMission, setEditingMission] = useState<SurveyMission | null>(null);
  const [viewingMission, setViewingMission] = useState<SurveyMission | null>(null);
  const [deletingMission, setDeletingMission] = useState<SurveyMission | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [reference, setReference] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [title, setTitle] = useState('');
  const [surveyType, setSurveyType] = useState('Levé GNSS RTK & Bornage');
  const [location, setLocation] = useState('');
  const [datePlanned, setDatePlanned] = useState(new Date().toISOString().split('T')[0]);
  const [dateDone, setDateDone] = useState('');
  const [status, setStatus] = useState<MissionStatus>('en_cours');
  const [selectedStaff, setSelectedStaff] = useState<string[]>([]);
  const [selectedEquipment, setSelectedEquipment] = useState<string[]>([]);
  const [fieldNotes, setFieldNotes] = useState('');
  const [deliverableCount, setDeliverableCount] = useState(1);

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filtered = missions.filter((m) => {
    const matchesSearch =
      !effectiveSearch ||
      m.reference.toLowerCase().includes(effectiveSearch) ||
      m.title.toLowerCase().includes(effectiveSearch) ||
      m.location.toLowerCase().includes(effectiveSearch);
    const matchesStatus = statusFilter === 'all' || m.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getProjectRef = (pid: string) => {
    const p = projects.find((proj) => proj.id === pid);
    return p ? `${p.reference} - ${p.title}` : pid;
  };

  const openCreateModal = () => {
    setEditingMission(null);
    setFormError('');
    setReference(`MIS-${new Date().getFullYear()}-DZ${String(missions.length + 1).padStart(2, '0')}`);
    setProjectId(projects[0]?.id || '');
    setTitle('');
    setSurveyType('Levé GNSS RTK & Bornage');
    setLocation('');
    setDatePlanned(new Date().toISOString().split('T')[0]);
    setDateDone('');
    setStatus('en_cours');
    setSelectedStaff(staff.length > 0 ? [staff[0].name] : []);
    setSelectedEquipment(equipment.length > 0 ? [equipment[0].name] : []);
    setFieldNotes('');
    setDeliverableCount(1);
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (m: SurveyMission) => {
    setEditingMission(m);
    setFormError('');
    setReference(m.reference);
    setProjectId(m.projectId);
    setTitle(m.title);
    setSurveyType(m.surveyType);
    setLocation(m.location);
    setDatePlanned(m.datePlanned);
    setDateDone(m.dateDone || '');
    setStatus(m.status);
    setSelectedStaff(m.assignedStaff || []);
    setSelectedEquipment(m.assignedEquipment || []);
    setFieldNotes(m.fieldNotes || '');
    setDeliverableCount(m.deliverableCount || 0);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!reference.trim() || !title.trim()) {
      setFormError(msg(language, 'يرجى إدخال مرجع المهمة وعنوانها.', 'Veuillez saisir la référence et le titre de la mission.', 'Reference and title are required.'));
      return;
    }
    if (dateDone && !isValidDateRange(datePlanned, dateDone)) {
      setFormError(msg(language, 'تاريخ الإنجاز يجب أن يكون بعد أو يساوي التاريخ المبرمج.', 'La date d’achèvement doit être ≥ à la date planifiée.', 'Completion date must be on or after planned date.'));
      return;
    }

    const saved: SurveyMission = {
      id: editingMission?.id || `mis_${Date.now()}`,
      reference: reference.trim(),
      projectId,
      title: title.trim(),
      surveyType,
      location: location.trim() || msg(language, 'الميدان', 'Terrain', 'Field'),
      datePlanned,
      dateDone: dateDone || undefined,
      status,
      assignedStaff: selectedStaff,
      assignedEquipment: selectedEquipment,
      fieldNotes: fieldNotes.trim() || undefined,
      deliverableCount: Number(deliverableCount) || 0,
    };

    try {
      setIsSaving(true);
      await onSaveMission(saved);
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'حدث خطأ أثناء حفظ المهمة.', 'Erreur lors de la sauvegarde.', 'Failed to save mission.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingMission) return;
    try {
      setIsDeleting(true);
      await onDeleteMission(deletingMission.id);
      setDeletingMission(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleStaff = (name: string) => {
    setSelectedStaff(selectedStaff.includes(name) ? selectedStaff.filter((s) => s !== name) : [...selectedStaff, name]);
  };

  const toggleEquipment = (name: string) => {
    setSelectedEquipment(selectedEquipment.includes(name) ? selectedEquipment.filter((e) => e !== name) : [...selectedEquipment, name]);
  };

  const statusLabel = (st: MissionStatus) => {
    if (st === 'terminee') return msg(language, 'مكتملة', 'Terminée', 'Completed');
    if (st === 'en_cours') return msg(language, 'جارية', 'En cours', 'Ongoing');
    if (st === 'annulee') return msg(language, 'ملغاة', 'Annulée', 'Cancelled');
    return msg(language, 'مخططة', 'Planifiée', 'Planned');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'المهام الميدانية وخرجات الفرق الطوبوغرافية', 'Missions Topographiques de Terrain', 'Topographic Field Missions')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {missions.length} {msg(language, 'مهمة مسجلة · توزيع الفرق والأجهزة', 'interventions enregistrées · Brigades et matériel', 'missions logged')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث في المهام...', 'Rechercher référence, titre...', 'Search missions...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button type="button" onClick={() => setStatusFilter('all')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>{msg(language, 'الكل', 'Toutes', 'All')}</button>
            <button type="button" onClick={() => setStatusFilter('en_cours')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${statusFilter === 'en_cours' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>{statusLabel('en_cours')}</button>
            <button type="button" onClick={() => setStatusFilter('planifiee')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${statusFilter === 'planifiee' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>{statusLabel('planifiee')}</button>
            <button type="button" onClick={() => setStatusFilter('terminee')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${statusFilter === 'terminee' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>{statusLabel('terminee')}</button>
          </div>

          <button type="button" onClick={openCreateModal} data-testid="add-mission-btn" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors">
            <Plus className="w-4 h-4" />
            <span>{msg(language, 'إضافة مهمة', 'Nouvelle Mission', 'New Mission')}</span>
          </button>
        </div>
      </div>

      {/* Missions Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((mission) => (
          <div key={mission.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-md">{mission.reference}</span>
                <div className="flex items-center gap-1">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    mission.status === 'terminee' ? 'bg-emerald-100 text-emerald-800' : mission.status === 'en_cours' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                  }`}>
                    {statusLabel(mission.status)}
                  </span>
                  <button type="button" onClick={() => setViewingMission(mission)} className="p-1 text-slate-400 hover:text-blue-600 rounded"><Eye className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => openEditModal(mission)} className="p-1 text-slate-400 hover:text-amber-600 rounded"><Edit className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => setDeletingMission(mission)} className="p-1 text-slate-400 hover:text-red-600 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>

              <h3 className="text-sm font-bold text-slate-900 leading-snug mb-1">{mission.title}</h3>
              <p className="text-[11px] text-blue-600 font-semibold mb-2">{mission.surveyType}</p>

              <div className="space-y-1.5 text-xs text-slate-500 mb-4">
                <div className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" /><span className="truncate">{mission.location}</span></div>
                <div className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" /><span className="font-mono">{mission.datePlanned}{mission.dateDone && ` → ${mission.dateDone}`}</span></div>
              </div>

              <div className="space-y-2 mb-3">
                <div className="flex items-start gap-1.5 text-[11px]"><Users className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" /><div className="text-slate-700">{mission.assignedStaff?.join(', ') || msg(language, 'لم يعين طاقم', 'Aucun opérateur', 'Unassigned')}</div></div>
                <div className="flex items-start gap-1.5 text-[11px]"><Truck className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" /><div className="text-slate-500 truncate">{mission.assignedEquipment?.join(', ') || msg(language, 'لم يعين عتاد', 'Aucun matériel', 'No equipment')}</div></div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span className="truncate font-mono text-[11px]">{getProjectRef(mission.projectId)}</span>
              <span className="shrink-0 font-semibold text-slate-700">{mission.deliverableCount} {msg(language, 'مخرج', 'livrable(s)', 'deliverable(s)')}</span>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-400">
            {msg(language, 'لا توجد مهام مسجلة.', 'Aucune mission trouvée.', 'No missions found.')}
          </div>
        )}
      </div>

      {/* Add / Edit Mission Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="mission-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingMission ? msg(language, 'تعديل المهمة الميدانية', 'Modifier la Mission Terrain', 'Edit Field Mission') : msg(language, 'برمجة مهمة ميدانية جديدة', 'Nouvelle Mission de Brigade', 'New Field Mission')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'مرجع المهمة *', 'Réf. Mission *', 'Mission Ref *')}</label>
                  <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المشروع المرتبط', 'Dossier Projet', 'Project')}</label>
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.reference} - {p.title}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'عنوان المهمة الميدانية *', 'Intitulé de la Mission *', 'Mission Title *')}</label>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={msg(language, 'مثال: رفع مساحي GNSS RTK ووضع الأنصاب', 'Ex: Levé GNSS RTK & pose bornes', 'e.g. GNSS RTK Survey & Monumentation')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المنهجية الطوبوغرافية', 'Méthode Topographique', 'Method')}</label>
                  <select value={surveyType} onChange={(e) => setSurveyType(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="Levé GNSS RTK & Bornage">{msg(language, 'رفع GNSS RTK وتحديد حدود', 'Levé GNSS RTK & Bornage', 'GNSS RTK & Boundary')}</option>
                    <option value="Station Totale & Polygonale">{msg(language, 'محطة شاملة ومضلعات', 'Station Totale & Polygonale', 'Total Station & Traverse')}</option>
                    <option value="Nivellement direct optique">{msg(language, 'تسوية هندسية مباشرة', 'Nivellement direct optique', 'Optical Leveling')}</option>
                    <option value="Vol drone photogrammétrie">{msg(language, 'مسح جوي بالدرون', 'Vol drone photogrammétrie', 'Drone Photogrammetry')}</option>
                    <option value="Implantation d'ouvrages">{msg(language, 'توقيع المنشآت', "Implantation d'ouvrages", 'Stakeout')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الحالة', 'Statut', 'Status')}</label>
                  <select value={status} onChange={(e: any) => setStatus(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="planifiee">{statusLabel('planifiee')}</option>
                    <option value="en_cours">{statusLabel('en_cours')}</option>
                    <option value="terminee">{statusLabel('terminee')}</option>
                    <option value="annulee">{statusLabel('annulee')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الموقع', 'Lieu', 'Location')}</label>
                  <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={msg(language, 'الشراقة، الجزائر', 'Chéraga, Alger', 'Chéraga')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'تاريخ البرمجة', 'Date Prévue', 'Planned Date')}</label>
                  <input type="date" value={datePlanned} onChange={(e) => setDatePlanned(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'تاريخ الإنجاز', 'Date Fin', 'Done Date')}</label>
                  <input type="date" value={dateDone} onChange={(e) => setDateDone(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الفرقة المعينة', 'Opérateurs assignés', 'Assigned Staff')}</label>
                <div className="flex flex-wrap gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  {staff.map((s) => (
                    <button key={s.id} type="button" onClick={() => toggleStaff(s.name)} className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-colors ${selectedStaff.includes(s.name) ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الأجهزة والعتاد', 'Matériel assigné', 'Equipment')}</label>
                <div className="flex flex-wrap gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl max-h-28 overflow-y-auto">
                  {equipment.map((eq) => (
                    <button key={eq.id} type="button" onClick={() => toggleEquipment(eq.name)} className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-colors ${selectedEquipment.includes(eq.name) ? 'bg-purple-600 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}>
                      {eq.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'ملاحظات الميدان', 'Notes de Terrain', 'Field Notes')}</label>
                <textarea rows={2} value={fieldNotes} onChange={(e) => setFieldNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} data-testid="save-mission-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ المهمة', 'Enregistrer la Mission', 'Save Mission')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Mission Details Modal */}
      {viewingMission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-purple-600">{viewingMission.reference}</span>
                <h3 className="text-base font-bold text-slate-900">{viewingMission.title}</h3>
              </div>
              <button type="button" onClick={() => setViewingMission(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs bg-slate-50/50">
              <div className="grid grid-cols-2 gap-3">
                <div><span className="text-slate-400 block">{msg(language, 'الطريقة', 'Méthode', 'Method')}</span><strong>{viewingMission.surveyType}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الحالة', 'Statut', 'Status')}</span><strong>{statusLabel(viewingMission.status)}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الموقع', 'Lieu', 'Location')}</span><strong>{viewingMission.location}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'التاريخ', 'Date', 'Date')}</span><strong className="font-mono">{viewingMission.datePlanned}</strong></div>
                <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'الفرقة', 'Brigade', 'Staff')}</span><strong>{viewingMission.assignedStaff.join(', ') || '-'}</strong></div>
                <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'المعدات', 'Matériel', 'Equipment')}</span><strong>{viewingMission.assignedEquipment.join(', ') || '-'}</strong></div>
              </div>
              {viewingMission.fieldNotes && <div className="p-3 bg-white border border-slate-200 rounded-xl">{viewingMission.fieldNotes}</div>}
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const m = viewingMission; setViewingMission(null); openEditModal(m); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">{msg(language, 'تعديل', 'Modifier', 'Edit')}</button>
              <button type="button" onClick={() => setViewingMission(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingMission)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف المهمة "${deletingMission?.reference}"؟`, `Supprimer la mission "${deletingMission?.reference}" ?`, `Delete mission "${deletingMission?.reference}"?`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingMission(null)}
      />
    </div>
  );
};
