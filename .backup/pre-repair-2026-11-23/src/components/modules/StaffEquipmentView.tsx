/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  HardHat,
  Truck,
  Plus,
  Search,
  Phone,
  Mail,
  Wrench,
  Trash2,
  Edit,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import { Staff, Equipment } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg, isValidEmail, isValidPhone } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface StaffEquipmentViewProps {
  staff: Staff[];
  equipment: Equipment[];
  language?: Language;
  globalSearch?: string;
  onSaveStaff: (member: Staff) => void | Promise<void>;
  onDeleteStaff: (id: string) => void | Promise<void>;
  onSaveEquipment: (item: Equipment) => void | Promise<void>;
  onDeleteEquipment: (id: string) => void | Promise<void>;
}

export const StaffEquipmentView: React.FC<StaffEquipmentViewProps> = ({
  staff,
  equipment,
  language = 'ar',
  globalSearch = '',
  onSaveStaff,
  onDeleteStaff,
  onSaveEquipment,
  onDeleteEquipment,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'staff' | 'equipment'>('staff');
  const [searchTerm, setSearchTerm] = useState('');

  // Staff Modals
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [viewingStaff, setViewingStaff] = useState<Staff | null>(null);
  const [deletingStaff, setDeletingStaff] = useState<Staff | null>(null);
  const [staffError, setStaffError] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<Staff['role']>('technicien_topo');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffStatus, setStaffStatus] = useState<Staff['status']>('disponible');

  // Equipment Modals
  const [isEqModalOpen, setIsEqModalOpen] = useState(false);
  const [editingEq, setEditingEq] = useState<Equipment | null>(null);
  const [viewingEq, setViewingEq] = useState<Equipment | null>(null);
  const [deletingEq, setDeletingEq] = useState<Equipment | null>(null);
  const [eqError, setEqError] = useState('');
  const [eqRef, setEqRef] = useState('');
  const [eqCategory, setEqCategory] = useState<Equipment['category']>('recepteur_gnss');
  const [eqName, setEqName] = useState('');
  const [eqModel, setEqModel] = useState('');
  const [eqSerial, setEqSerial] = useState('');
  const [eqCondition, setEqCondition] = useState<Equipment['condition']>('excellent');
  const [eqCalibDate, setEqCalibDate] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filteredStaff = staff.filter((s) => {
    if (!effectiveSearch) return true;
    return (
      s.name.toLowerCase().includes(effectiveSearch) ||
      s.role.toLowerCase().includes(effectiveSearch) ||
      s.phone.toLowerCase().includes(effectiveSearch) ||
      s.email.toLowerCase().includes(effectiveSearch)
    );
  });

  const filteredEquipment = equipment.filter((eq) => {
    if (!effectiveSearch) return true;
    return (
      eq.name.toLowerCase().includes(effectiveSearch) ||
      eq.reference.toLowerCase().includes(effectiveSearch) ||
      eq.model.toLowerCase().includes(effectiveSearch) ||
      eq.serialNumber.toLowerCase().includes(effectiveSearch)
    );
  });

  const openAddStaff = () => {
    setEditingStaff(null);
    setStaffError('');
    setStaffName('');
    setStaffRole('technicien_topo');
    setStaffPhone('');
    setStaffEmail('');
    setStaffStatus('disponible');
    setIsStaffModalOpen(true);
  };

  const openEditStaff = (s: Staff) => {
    setEditingStaff(s);
    setStaffError('');
    setStaffName(s.name);
    setStaffRole(s.role);
    setStaffPhone(s.phone);
    setStaffEmail(s.email);
    setStaffStatus(s.status);
    setIsStaffModalOpen(true);
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    if (!staffName.trim()) {
      setStaffError(msg(language, 'يرجى إدخال الاسم الكامل للعضو.', 'Veuillez saisir le nom complet.', 'Full name is required.'));
      return;
    }
    if (!isValidPhone(staffPhone)) {
      setStaffError(msg(language, 'رقم الهاتف غير صالح.', 'Numéro de téléphone invalide.', 'Invalid phone number.'));
      return;
    }
    if (!isValidEmail(staffEmail)) {
      setStaffError(msg(language, 'البريد الإلكتروني غير صالح.', 'Email invalide.', 'Invalid email.'));
      return;
    }

    try {
      setIsSaving(true);
      await onSaveStaff({
        id: editingStaff?.id || `stf_${Date.now()}`,
        name: staffName.trim(),
        role: staffRole,
        phone: staffPhone.trim(),
        email: staffEmail.trim(),
        status: staffStatus,
        missionsCount: editingStaff?.missionsCount || 0,
      });
      setIsStaffModalOpen(false);
    } catch {
      setStaffError(msg(language, 'حدث خطأ أثناء الحفظ.', 'Erreur lors de la sauvegarde.', 'Save error.'));
    } finally {
      setIsSaving(false);
    }
  };

  const openAddEq = () => {
    setEditingEq(null);
    setEqError('');
    setEqRef(`EQ-${String(equipment.length + 1).padStart(2, '0')}`);
    setEqCategory('recepteur_gnss');
    setEqName('');
    setEqModel('');
    setEqSerial('');
    setEqCondition('excellent');
    setEqCalibDate(new Date().toISOString().split('T')[0]);
    setIsEqModalOpen(true);
  };

  const openEditEq = (eq: Equipment) => {
    setEditingEq(eq);
    setEqError('');
    setEqRef(eq.reference);
    setEqCategory(eq.category);
    setEqName(eq.name);
    setEqModel(eq.model);
    setEqSerial(eq.serialNumber);
    setEqCondition(eq.condition);
    setEqCalibDate(eq.lastCalibrationDate || '');
    setIsEqModalOpen(true);
  };

  const handleEqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEqError('');
    if (!eqRef.trim() || !eqName.trim()) {
      setEqError(msg(language, 'يرجى إدخال رمز واسم العتاد.', 'Référence et désignation requises.', 'Reference and name are required.'));
      return;
    }

    try {
      setIsSaving(true);
      await onSaveEquipment({
        id: editingEq?.id || `eq_${Date.now()}`,
        reference: eqRef.trim(),
        category: eqCategory,
        name: eqName.trim(),
        model: eqModel.trim(),
        serialNumber: eqSerial.trim(),
        condition: eqCondition,
        lastCalibrationDate: eqCalibDate || undefined,
      });
      setIsEqModalOpen(false);
    } catch {
      setEqError(msg(language, 'حدث خطأ أثناء حفظ العتاد.', 'Erreur lors de la sauvegarde.', 'Save error.'));
    } finally {
      setIsSaving(false);
    }
  };

  const roleLabel = (r: Staff['role']) => {
    const map: Record<Staff['role'], string> = {
      geometre_expert: msg(language, 'خبير عقاري ومهندس مساح', 'Géomètre-Expert', 'Chartered Surveyor'),
      ingenieur_topo: msg(language, 'مهندس دولة في الطوبوغرافيا', 'Ingénieur Topographe', 'Topographic Engineer'),
      urbaniste: msg(language, 'مهندس معماري / مخطط حضري', 'Urbaniste', 'Urban Planner'),
      technicien_topo: msg(language, 'تقني سامي طوبوغراف', 'Technicien Topographe', 'Survey Technician'),
      operateur_gnss: msg(language, 'مشغل أجهزة GNSS RTK', 'Opérateur GNSS RTK', 'GNSS Operator'),
      pilote_drone: msg(language, 'طيار درون مساحي', 'Télépilote Drone', 'Drone Pilot'),
      dessinateur_dao: msg(language, 'مصمم خرائط DAO / SIG', 'Dessinateur DAO / SIG', 'CAD / GIS Drafter'),
    };
    return map[r] || r;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Controls */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveSubTab('staff')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${activeSubTab === 'staff' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}
          >
            <HardHat className="w-4 h-4 text-blue-600" />
            <span>{msg(language, `الطاقم والوظائف (${staff.length})`, `Personnel & Équipe (${staff.length})`, `Staff & Roles (${staff.length})`)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('equipment')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${activeSubTab === 'equipment' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}
          >
            <Truck className="w-4 h-4 text-purple-600" />
            <span>{msg(language, `حظيرة الأجهزة والعتاد (${equipment.length})`, `Matériel & Véhicules (${equipment.length})`, `Equipment (${equipment.length})`)}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={activeSubTab === 'staff' ? msg(language, 'بحث في الطاقم...', 'Rechercher personnel...', 'Search staff...') : msg(language, 'بحث في الأجهزة...', 'Rechercher matériel...', 'Search equipment...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 outline-none"
            />
          </div>

          {activeSubTab === 'staff' ? (
            <button type="button" onClick={openAddStaff} data-testid="add-staff-btn" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs">
              <Plus className="w-4 h-4" />
              <span>{msg(language, 'إضافة موظف / وظيفة', 'Ajouter Personnel', 'Add Staff')}</span>
            </button>
          ) : (
            <button type="button" onClick={openAddEq} data-testid="add-equipment-btn" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs">
              <Plus className="w-4 h-4" />
              <span>{msg(language, 'إضافة جهاز / عتاد', 'Ajouter Matériel', 'Add Equipment')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Subtab 1: Staff */}
      {activeSubTab === 'staff' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredStaff.map((s) => (
            <div key={s.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center font-bold text-sm">
                    {s.name.split(' ').map((n) => n[0]).join('').slice(0, 2)}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${s.status === 'disponible' ? 'bg-emerald-100 text-emerald-800' : s.status === 'en_mission' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'}`}>
                      {s.status === 'disponible' ? msg(language, 'متاح', 'Disponible', 'Available') : s.status === 'en_mission' ? msg(language, 'في مهمة', 'En mission', 'On Mission') : msg(language, 'عطلة', 'Congé', 'Leave')}
                    </span>
                    <button type="button" onClick={() => setViewingStaff(s)} className="p-1 text-slate-400 hover:text-blue-600 rounded"><Eye className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => openEditStaff(s)} className="p-1 text-slate-400 hover:text-amber-600 rounded"><Edit className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setDeletingStaff(s)} className="p-1 text-slate-400 hover:text-red-600 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <h3 className="text-sm font-bold text-slate-900">{s.name}</h3>
                <p className="text-[11px] text-blue-600 font-semibold mb-3">{roleLabel(s.role)}</p>
                <div className="space-y-1.5 text-xs text-slate-500">
                  <div className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-slate-400" /><span className="font-mono">{s.phone || '-'}</span></div>
                  <div className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-slate-400" /><span className="truncate">{s.email || '-'}</span></div>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>{msg(language, 'المهام المنجزة:', 'Missions :', 'Missions:')}</span>
                <span className="font-bold text-slate-800 font-mono">{s.missionsCount || 0}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Subtab 2: Equipment */}
      {activeSubTab === 'equipment' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredEquipment.map((eq) => (
            <div key={eq.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-mono text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-md">{eq.reference}</span>
                  <div className="flex items-center gap-1">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${eq.condition === 'excellent' || eq.condition === 'bon' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                      {eq.condition.replace('_', ' ')}
                    </span>
                    <button type="button" onClick={() => setViewingEq(eq)} className="p-1 text-slate-400 hover:text-blue-600 rounded"><Eye className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => openEditEq(eq)} className="p-1 text-slate-400 hover:text-amber-600 rounded"><Edit className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setDeletingEq(eq)} className="p-1 text-slate-400 hover:text-red-600 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">{eq.name}</h3>
                <p className="text-xs text-slate-500 font-mono mb-3">{eq.model} &middot; S/N: {eq.serialNumber}</p>
                <div className="space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-3.5 h-3.5 text-slate-400" />
                    <span>{msg(language, 'آخر معايرة:', 'Étalonnage :', 'Calibration:')}</span>
                    <strong className="font-mono text-slate-700">{eq.lastCalibrationDate || '-'}</strong>
                  </div>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 capitalize">
                {eq.category.replace('_', ' ')}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Staff Modal */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="staff-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingStaff ? msg(language, 'تعديل بيانات الموظف', 'Modifier Opérateur', 'Edit Staff Member') : msg(language, 'إضافة موظف / وظيفة جديدة', 'Ajouter Membre d’Équipe', 'Add Staff Member')}
              </h3>
              <button type="button" onClick={() => setIsStaffModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleStaffSubmit} className="space-y-4">
              {staffError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700" data-testid="form-error">{staffError}</div>}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الاسم الكامل *', 'Nom complet *', 'Full Name *')}</label>
                <input type="text" value={staffName} onChange={(e) => setStaffName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الوظيفة / التخصص', 'Rôle technique', 'Technical Role')}</label>
                <select value={staffRole} onChange={(e: any) => setStaffRole(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                  <option value="geometre_expert">{roleLabel('geometre_expert')}</option>
                  <option value="ingenieur_topo">{roleLabel('ingenieur_topo')}</option>
                  <option value="urbaniste">{roleLabel('urbaniste')}</option>
                  <option value="technicien_topo">{roleLabel('technicien_topo')}</option>
                  <option value="operateur_gnss">{roleLabel('operateur_gnss')}</option>
                  <option value="pilote_drone">{roleLabel('pilote_drone')}</option>
                  <option value="dessinateur_dao">{roleLabel('dessinateur_dao')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الهاتف', 'Téléphone', 'Phone')}</label>
                  <input type="text" value={staffPhone} onChange={(e) => setStaffPhone(e.target.value)} placeholder="+213 550..." className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الحالة', 'Statut', 'Status')}</label>
                  <select value={staffStatus} onChange={(e: any) => setStaffStatus(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="disponible">{msg(language, 'متاح', 'Disponible', 'Available')}</option>
                    <option value="en_mission">{msg(language, 'في مهمة', 'En mission', 'On Mission')}</option>
                    <option value="conge">{msg(language, 'في عطلة', 'En congé', 'On Leave')}</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'البريد الإلكتروني', 'Email', 'Email')}</label>
                <input type="text" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsStaffModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} data-testid="save-staff-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Equipment Modal */}
      {isEqModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="equipment-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingEq ? msg(language, 'تعديل الجهاز / العتاد', 'Modifier Matériel', 'Edit Equipment') : msg(language, 'إضافة جهاز / مركبة', 'Ajouter Instrument / Véhicule', 'Add Equipment')}
              </h3>
              <button type="button" onClick={() => setIsEqModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleEqSubmit} className="space-y-4">
              {eqError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">{eqError}</div>}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الرمز *', 'Réf. *', 'Ref *')}</label>
                  <input type="text" value={eqRef} onChange={(e) => setEqRef(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الصنف', 'Catégorie', 'Category')}</label>
                  <select value={eqCategory} onChange={(e: any) => setEqCategory(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="recepteur_gnss">GNSS RTK</option>
                    <option value="station_totale">Station Totale</option>
                    <option value="niveau">Niveau Optique</option>
                    <option value="drone">Drone Photogrammétrie</option>
                    <option value="vehicule">Véhicule 4x4</option>
                    <option value="tablette">Tablette Terrain</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الاسم / التسمية *', 'Désignation *', 'Name *')}</label>
                <input type="text" value={eqName} onChange={(e) => setEqName(e.target.value)} placeholder="Trimble R12i Rover & Base" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الطراز', 'Modèle', 'Model')}</label>
                  <input type="text" value={eqModel} onChange={(e) => setEqModel(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الرقم التسلسلي', 'N° Série', 'Serial No.')}</label>
                  <input type="text" value={eqSerial} onChange={(e) => setEqSerial(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الحالة التقنية', 'État', 'Condition')}</label>
                  <select value={eqCondition} onChange={(e: any) => setEqCondition(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="excellent">{msg(language, 'ممتاز', 'Excellent', 'Excellent')}</option>
                    <option value="bon">{msg(language, 'جيد', 'Bon', 'Good')}</option>
                    <option value="en_maintenance">{msg(language, 'قيد الصيانة', 'En maintenance', 'Maintenance')}</option>
                    <option value="hors_service">{msg(language, 'خارج الخدمة', 'Hors service', 'Out of Service')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'تاريخ المعايرة', 'Étalonnage', 'Calibration Date')}</label>
                  <input type="date" value={eqCalibDate} onChange={(e) => setEqCalibDate(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsEqModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">{msg(language, 'إلغاء', 'Annuler', 'Cancel')}</button>
                <button type="submit" disabled={isSaving} className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Staff Details */}
      {viewingStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">{viewingStaff.name}</h3>
              <button type="button" onClick={() => setViewingStaff(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'الوظيفة', 'Rôle', 'Role')}</span><strong>{roleLabel(viewingStaff.role)}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الحالة', 'Statut', 'Status')}</span><strong>{viewingStaff.status}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الهاتف', 'Téléphone', 'Phone')}</span><strong className="font-mono">{viewingStaff.phone || '-'}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'البريد', 'Email', 'Email')}</span><strong>{viewingStaff.email || '-'}</strong></div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const s = viewingStaff; setViewingStaff(null); openEditStaff(s); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">{msg(language, 'تعديل', 'Modifier', 'Edit')}</button>
              <button type="button" onClick={() => setViewingStaff(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* View Equipment Details */}
      {viewingEq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-purple-600">{viewingEq.reference}</span>
                <h3 className="text-base font-bold text-slate-900">{viewingEq.name}</h3>
              </div>
              <button type="button" onClick={() => setViewingEq(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 grid grid-cols-2 gap-3 text-xs bg-slate-50/50">
              <div><span className="text-slate-400 block">{msg(language, 'الطراز', 'Modèle', 'Model')}</span><strong>{viewingEq.model || '-'}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الرقم التسلسلي', 'Série', 'Serial')}</span><strong className="font-mono">{viewingEq.serialNumber || '-'}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'الحالة', 'État', 'Condition')}</span><strong>{viewingEq.condition}</strong></div>
              <div><span className="text-slate-400 block">{msg(language, 'آخر معايرة', 'Étalonnage', 'Calibration')}</span><strong className="font-mono">{viewingEq.lastCalibrationDate || '-'}</strong></div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const e = viewingEq; setViewingEq(null); openEditEq(e); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">{msg(language, 'تعديل', 'Modifier', 'Edit')}</button>
              <button type="button" onClick={() => setViewingEq(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">{msg(language, 'إغلاق', 'Fermer', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Staff */}
      <ConfirmDialog
        isOpen={Boolean(deletingStaff)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف العضو "${deletingStaff?.name}"؟`, `Supprimer "${deletingStaff?.name}" ?`, `Delete "${deletingStaff?.name}"?`)}
        onConfirm={async () => {
          if (!deletingStaff) return;
          try { setIsDeleting(true); await onDeleteStaff(deletingStaff.id); setDeletingStaff(null); } finally { setIsDeleting(false); }
        }}
        onCancel={() => setDeletingStaff(null)}
      />

      {/* Confirm Delete Equipment */}
      <ConfirmDialog
        isOpen={Boolean(deletingEq)}
        language={language}
        isLoading={isDeleting}
        message={msg(language, `هل تريد حذف الجهاز "${deletingEq?.name}"؟`, `Supprimer l'équipement "${deletingEq?.name}" ?`, `Delete equipment "${deletingEq?.name}"?`)}
        onConfirm={async () => {
          if (!deletingEq) return;
          try { setIsDeleting(true); await onDeleteEquipment(deletingEq.id); setDeletingEq(null); } finally { setIsDeleting(false); }
        }}
        onCancel={() => setDeletingEq(null)}
      />
    </div>
  );
};
