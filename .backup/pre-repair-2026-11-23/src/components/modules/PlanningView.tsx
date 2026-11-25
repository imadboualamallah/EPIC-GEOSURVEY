/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Clock,
  MapPin,
  Users,
  Trash2,
  Edit,
  Eye,
  X,
  Loader2,
  Search,
} from 'lucide-react';
import { CalendarEvent, Project, Staff } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface PlanningViewProps {
  events: CalendarEvent[];
  projects: Project[];
  staff: Staff[];
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveEvent: (event: CalendarEvent) => void | Promise<void>;
  onDeleteEvent: (id: string) => void | Promise<void>;
}

export const PlanningView: React.FC<PlanningViewProps> = ({
  events,
  projects,
  staff,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveEvent,
  onDeleteEvent,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [viewingEvent, setViewingEvent] = useState<CalendarEvent | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<CalendarEvent | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState('08:30');
  const [endTime, setEndTime] = useState('12:00');
  const [type, setType] = useState<CalendarEvent['type']>('terrain');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [location, setLocation] = useState('');
  const [selectedStaff, setSelectedStaff] = useState<string[]>([]);

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const openCreateModal = () => {
    setEditingEvent(null);
    setFormError('');
    setTitle('');
    setDate(new Date().toISOString().split('T')[0]);
    setStartTime('08:30');
    setEndTime('12:00');
    setType('terrain');
    setProjectId(projects[0]?.id || '');
    setLocation('');
    setSelectedStaff(staff.length > 0 ? [staff[0].name] : []);
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setFormError('');
    setTitle(ev.title);
    setDate(ev.date);
    setStartTime(ev.startTime);
    setEndTime(ev.endTime);
    setType(ev.type);
    setProjectId(ev.projectId || '');
    setLocation(ev.location);
    setSelectedStaff(ev.assignedStaff || []);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!title.trim()) {
      setFormError(msg(language, 'يرجى إدخال عنوان الموعد.', "Veuillez saisir l'intitulé.", 'Title is required.'));
      return;
    }
    if (startTime && endTime && endTime <= startTime) {
      setFormError(msg(language, 'وقت الانتهاء يجب أن يكون بعد وقت البدء.', "L'heure de fin doit être > heure de début.", 'End time must be after start time.'));
      return;
    }

    try {
      setIsSaving(true);
      await onSaveEvent({
        id: editingEvent?.id || `ev_${Date.now()}`,
        title: title.trim(),
        date,
        startTime,
        endTime,
        type,
        projectId: projectId || undefined,
        assignedStaff: selectedStaff,
        location: location.trim() || msg(language, 'الجزائر العاصمة', 'Alger', 'Algiers'),
      });
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'تعذر حفظ الموعد.', 'Erreur lors de la sauvegarde.', 'Failed to save event.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEvent) return;
    try {
      setIsDeleting(true);
      await onDeleteEvent(deletingEvent.id);
      setDeletingEvent(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleStaff = (name: string) => {
    if (selectedStaff.includes(name)) {
      setSelectedStaff(selectedStaff.filter((s) => s !== name));
    } else {
      setSelectedStaff([...selectedStaff, name]);
    }
  };

  const typeLabel = (t: CalendarEvent['type']) => {
    const map: Record<CalendarEvent['type'], string> = {
      terrain: msg(language, 'خرجة ميدانية للفرقة', 'Sortie Terrain', 'Field Survey'),
      depot_cadastre: msg(language, 'إيداع بمسح الأراضي / الحفظ العقاري', 'Dépôt Cadastre', 'Cadastre Filing'),
      rdv_client: msg(language, 'موعد مع العميل', 'Rendez-vous Client', 'Client Meeting'),
      expertise: msg(language, 'خبرة قضائية', 'Expertise Judiciaire', 'Judicial Expertise'),
      comite_urbanisme: msg(language, 'لجنة التعمير الولائية', "Comité d'Urbanisme", 'Urbanism Committee'),
    };
    return map[t] || t;
  };

  const sortedEvents = [...events]
    .filter((ev) => !effectiveSearch || ev.title.toLowerCase().includes(effectiveSearch) || ev.location.toLowerCase().includes(effectiveSearch))
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'مفكرة الخرجات الميدانية ولجان التعمير', 'Planning des Sorties Terrain & Agenda', 'Field & Urbanism Schedule')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {msg(language, 'تنسيق فرق المسح الطوبوغرافي، جلسات التحديد، ولجان المصادقة', 'Coordination des brigades, séances de bornage et dépôts cadastre', 'Brigades, boundary hearings & committee dates')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input type="text" placeholder={msg(language, 'بحث في المفكرة...', 'Rechercher...', 'Search schedule...')} value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
          </div>

          <button type="button" onClick={openCreateModal} data-testid="add-event-btn" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors">
            <Plus className="w-4 h-4" />
            <span>{msg(language, '+ برمجة موعد جديد', '+ Planifier un Événement', '+ Schedule Event')}</span>
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {sortedEvents.map((ev) => (
          <div key={ev.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 flex flex-col items-center justify-center shrink-0">
                <span className="text-[10px] uppercase font-bold text-blue-600">
                  {new Date(ev.date).toLocaleDateString(language === 'ar' ? 'ar-DZ' : 'fr-FR', { month: 'short' })}
                </span>
                <span className="text-lg font-black text-blue-900 font-mono leading-none">{new Date(ev.date).getDate()}</span>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    ev.type === 'terrain' ? 'bg-purple-100 text-purple-800' : ev.type === 'depot_cadastre' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    {typeLabel(ev.type)}
                  </span>
                  <span className="text-xs text-slate-400 font-mono flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {ev.startTime} - {ev.endTime}
                  </span>
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug">{ev.title}</h3>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-2">
                  <div className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-slate-400" /><span>{ev.location}</span></div>
                  {ev.assignedStaff?.length > 0 && (
                    <div className="flex items-center gap-1"><Users className="w-3.5 h-3.5 text-slate-400" /><span>{ev.assignedStaff.join(', ')}</span></div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 self-end md:self-center">
              <button type="button" onClick={() => setViewingEvent(ev)} className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100" title={msg(language, 'عرض', 'Voir', 'View')}><Eye className="w-4 h-4" /></button>
              <button type="button" onClick={() => openEditModal(ev)} className="p-1.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-slate-100" title={msg(language, 'تعديل', 'Modifier', 'Edit')}><Edit className="w-4 h-4" /></button>
              <button type="button" onClick={() => setDeletingEvent(ev)} className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-slate-100" title={msg(language, 'حذف', 'Supprimer', 'Delete')}><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
        {sortedEvents.length === 0 && (
          <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 text-xs">
            {msg(language, 'لا توجد مواعيد مجدولة.', 'Aucun événement planifié.', 'No scheduled events.')}
          </div>
        )}
      </div>

      {/* Add / Edit Event Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="event-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingEvent ? msg(language, 'تعديل الموعد', 'Modifier Événement', 'Edit Event') : msg(language, 'برمجة خرجة أو موعد جديد', 'Planifier une Sortie ou RDV', 'Schedule Event')}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">{formError}</div>}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'موضوع التدخل / الموعد *', "Intitulé de l'intervention *", 'Title *')}</label>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={msg(language, 'مثال: تحديد حضوري لقطعة الشراقة', 'Ex: Bornage contradictoire Chéraga', 'e.g. Boundary Survey')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'النوع', 'Type', 'Type')}</label>
                  <select value={type} onChange={(e) => setType(e.target.value as CalendarEvent['type'])} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
                    <option value="terrain">{typeLabel('terrain')}</option>
                    <option value="comite_urbanisme">{typeLabel('comite_urbanisme')}</option>
                    <option value="depot_cadastre">{typeLabel('depot_cadastre')}</option>
                    <option value="rdv_client">{typeLabel('rdv_client')}</option>
                    <option value="expertise">{typeLabel('expertise')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'التاريخ', 'Date', 'Date')}</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'وقت البدء', 'Heure Début', 'Start Time')}</label>
                  <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'وقت الانتهاء', 'Heure Fin', 'End Time')}</label>
                  <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'المكان', 'Lieu', 'Location')}</label>
                <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={msg(language, 'بلدية الشراقة، الجزائر العاصمة', 'Chéraga, Alger', 'Location')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الطاقم المكلف', 'Personnel affecté', 'Assigned Staff')}</label>
                <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  {staff.map((s) => (
                    <button key={s.id} type="button" onClick={() => toggleStaff(s.name)} className={`px-2 py-1 text-xs rounded-lg font-medium transition-colors ${selectedStaff.includes(s.name) ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} data-testid="save-event-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ الموعد', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Event Details Modal */}
      {viewingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{viewingEvent.title}</h3>
              <button type="button" onClick={() => setViewingEvent(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'النوع', 'Type', 'Type')}</span><strong>{typeLabel(viewingEvent.type)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'التاريخ والوقت', 'Date & Heure', 'Date & Time')}</span><strong className="font-mono">{viewingEvent.date} ({viewingEvent.startTime}-{viewingEvent.endTime})</strong></div>
              <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'المكان', 'Lieu', 'Location')}</span><strong>{viewingEvent.location}</strong></div>
              <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'الطاقم', 'Équipe', 'Staff')}</span><strong>{viewingEvent.assignedStaff.join(', ') || '-'}</strong></div>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const e = viewingEvent; setViewingEvent(null); openEditModal(e); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">{msg(language, 'تعديل', 'Modifier', 'Edit')}</button>
              <button type="button" onClick={() => setViewingEvent(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingEvent)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف الموعد "${deletingEvent?.title}"؟`, `Supprimer l'événement "${deletingEvent?.title}" ?`, `Delete event "${deletingEvent?.title}"?`)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingEvent(null)}
      />
    </div>
  );
};
