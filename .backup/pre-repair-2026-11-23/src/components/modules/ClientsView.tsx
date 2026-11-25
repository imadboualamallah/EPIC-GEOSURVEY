/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Phone,
  Mail,
  MapPin,
  Building,
  User,
  Trash2,
  Edit,
  Eye,
  X,
  Loader2,
  FolderKanban,
} from 'lucide-react';
import { Client, Project } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg, isValidEmail, isValidPhone } from '../../utils/validation.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface ClientsViewProps {
  clients: Client[];
  projects: Project[];
  language?: Language;
  globalSearch?: string;
  quickCreateNonce?: number;
  onSaveClient: (client: Client) => void | Promise<void>;
  onDeleteClient: (id: string) => void | Promise<void>;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  clients,
  projects,
  language = 'ar',
  globalSearch = '',
  quickCreateNonce = 0,
  onSaveClient,
  onDeleteClient,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'particulier' | 'entreprise' | 'collectivite'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [viewingClient, setViewingClient] = useState<Client | null>(null);
  const [deletingClient, setDeletingClient] = useState<Client | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form states
  const [name, setName] = useState('');
  const [type, setType] = useState<'particulier' | 'entreprise' | 'collectivite'>('particulier');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const effectiveSearch = (searchTerm || globalSearch).trim().toLowerCase();

  const filteredClients = clients.filter((c) => {
    const matchesSearch =
      !effectiveSearch ||
      c.name.toLowerCase().includes(effectiveSearch) ||
      c.code.toLowerCase().includes(effectiveSearch) ||
      c.phone.toLowerCase().includes(effectiveSearch) ||
      c.email.toLowerCase().includes(effectiveSearch) ||
      c.address.toLowerCase().includes(effectiveSearch);
    const matchesType = typeFilter === 'all' || c.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const openCreateModal = () => {
    setEditingClient(null);
    setFormError('');
    setName('');
    setType('particulier');
    setContactPerson('');
    setPhone('');
    setEmail('');
    setAddress('');
    setNotes('');
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (quickCreateNonce > 0) openCreateModal();
  }, [quickCreateNonce]);

  const openEditModal = (c: Client) => {
    setEditingClient(c);
    setFormError('');
    setName(c.name);
    setType(c.type);
    setContactPerson(c.contactPerson || '');
    setPhone(c.phone);
    setEmail(c.email);
    setAddress(c.address);
    setNotes(c.notes || '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!name.trim()) {
      setFormError(msg(language, 'يرجى إدخال الاسم الكامل أو التسمية الاجتماعية.', 'Veuillez saisir le nom ou la raison sociale.', 'Please enter client name.'));
      return;
    }
    if (!isValidPhone(phone)) {
      setFormError(msg(language, 'رقم الهاتف غير صالح (8 أرقام على الأقل).', 'Numéro de téléphone invalide (min. 8 chiffres).', 'Invalid phone number (min 8 digits).'));
      return;
    }
    if (!isValidEmail(email)) {
      setFormError(msg(language, 'صيغة البريد الإلكتروني غير صحيحة.', 'Adresse email invalide.', 'Invalid email address.'));
      return;
    }

    const saved: Client = {
      id: editingClient?.id || `cli_${Date.now()}`,
      code: editingClient?.code || `CLI-DZ-${String(clients.length + 1).padStart(3, '0')}`,
      name: name.trim(),
      type,
      contactPerson: contactPerson.trim() || undefined,
      phone: phone.trim(),
      email: email.trim(),
      address: address.trim(),
      notes: notes.trim() || undefined,
      createdAt: editingClient?.createdAt || new Date().toISOString().split('T')[0],
    };

    try {
      setIsSaving(true);
      await onSaveClient(saved);
      setIsModalOpen(false);
    } catch {
      setFormError(msg(language, 'حدث خطأ أثناء حفظ بيانات العميل.', 'Erreur lors de la sauvegarde.', 'Failed to save client.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingClient) return;
    try {
      setIsDeleting(true);
      await onDeleteClient(deletingClient.id);
      setDeletingClient(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const getClientProjects = (clientId: string) => projects.filter((p) => p.clientId === clientId);

  const typeLabel = (t: Client['type']) => {
    if (t === 'entreprise') return msg(language, 'مؤسسة / مرقي عقاري', 'Entreprise / Promoteur', 'Company');
    if (t === 'collectivite') return msg(language, 'هيئة عمومية / بلدية', 'Collectivité / État', 'Public Authority');
    return msg(language, 'خواص / أفراد', 'Particulier', 'Individual');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {msg(language, 'سجل العملاء والشركاء', 'Répertoire des Clients & Partenaires', 'Clients & Partners Directory')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {clients.length} {msg(language, 'عميل مسجل · متابعة الملفات والاتصالات', 'clients enregistrés · Suivi des dossiers', 'registered clients')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={msg(language, 'بحث بالاسم، الهاتف، العنوان...', 'Rechercher nom, téléphone...', 'Search name, phone...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-9 pe-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button type="button" onClick={() => setTypeFilter('all')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${typeFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'الكل', 'Tous', 'All')}
            </button>
            <button type="button" onClick={() => setTypeFilter('particulier')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${typeFilter === 'particulier' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'خواص', 'Particuliers', 'Individuals')}
            </button>
            <button type="button" onClick={() => setTypeFilter('entreprise')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${typeFilter === 'entreprise' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'شركات', 'Entreprises', 'Companies')}
            </button>
            <button type="button" onClick={() => setTypeFilter('collectivite')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${typeFilter === 'collectivite' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}>
              {msg(language, 'هيئات', 'Collectivités', 'Public')}
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            data-testid="add-client-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{msg(language, 'إضافة عميل', 'Nouveau Client', 'New Client')}</span>
          </button>
        </div>
      </div>

      {/* Clients Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredClients.map((client) => {
          const clientProjects = getClientProjects(client.id);
          return (
            <div key={client.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        client.type === 'entreprise'
                          ? 'bg-blue-100 text-blue-700'
                          : client.type === 'collectivite'
                          ? 'bg-purple-100 text-purple-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {client.type === 'entreprise' ? <Building className="w-4 h-4" /> : <User className="w-4 h-4" />}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 leading-tight">{client.name}</h3>
                      <span className="text-[10px] text-slate-400 font-mono font-semibold">
                        {client.code} &middot; {typeLabel(client.type)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 text-slate-400 shrink-0">
                    <button type="button" onClick={() => setViewingClient(client)} className="p-1 hover:text-blue-600 rounded" title={msg(language, 'عرض التفاصيل', 'Voir détails', 'View')}>
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => openEditModal(client)} className="p-1 hover:text-amber-600 rounded" title={msg(language, 'تعديل', 'Modifier', 'Edit')}>
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setDeletingClient(client)} className="p-1 hover:text-red-600 rounded" title={msg(language, 'حذف', 'Supprimer', 'Delete')}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {client.contactPerson && (
                  <p className="text-xs text-slate-600 font-medium mb-3">
                    {msg(language, 'المكلف بالاتصال:', 'Contact :', 'Contact:')} {client.contactPerson}
                  </p>
                )}

                <div className="space-y-1.5 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono text-slate-700">{client.phone || '-'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{client.email || '-'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{client.address || '-'}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-400 font-medium">{msg(language, 'الملفات المرتبطة:', 'Dossiers associés :', 'Linked Projects:')}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 font-bold text-slate-700 font-mono">
                  {clientProjects.length}
                </span>
              </div>
            </div>
          );
        })}

        {filteredClients.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-400">
            {msg(language, 'لا يوجد عملاء مطابقون لبحثك.', 'Aucun client trouvé.', 'No matching clients.')}
          </div>
        )}
      </div>

      {/* Add / Edit Client Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="client-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingClient ? msg(language, 'تعديل بيانات العميل', 'Modifier le Client', 'Edit Client') : msg(language, 'إضافة عميل / شريك جديد', 'Nouveau Client & Partenaire', 'New Client / Partner')}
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {msg(language, 'الاسم الكامل / التسمية الاجتماعية *', 'Nom complet / Raison Sociale *', 'Full Name / Company *')}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={msg(language, 'مثال: ش.ذ.م.م الترقية العقارية الأفق', 'Ex: EURL Promotion Horizon', 'e.g. Horizon Real Estate')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'صفة العميل', 'Type de Client', 'Client Type')}
                  </label>
                  <select value={type} onChange={(e: any) => setType(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white outline-none">
                    <option value="particulier">{typeLabel('particulier')}</option>
                    <option value="entreprise">{typeLabel('entreprise')}</option>
                    <option value="collectivite">{typeLabel('collectivite')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {msg(language, 'الممثل / جهة الاتصال', 'Personne de contact', 'Contact Person')}
                  </label>
                  <input type="text" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder={msg(language, 'مثال: السيد كريم بن علي', 'Ex: M. Karim Benali', 'e.g. Karim Benali')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'الهاتف', 'Téléphone', 'Phone')}</label>
                  <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+213 550 12 34 56" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'البريد الإلكتروني', 'Email', 'Email')}</label>
                  <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contact@exemple.dz" className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'العنوان / المقر الاجتماعي', 'Adresse / Siège', 'Address')}</label>
                <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder={msg(language, 'مثال: حي 5 جويلية، الشراقة، الجزائر', 'Ex: Chéraga, Alger', 'e.g. Chéraga, Algiers')} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{msg(language, 'ملاحظات', 'Notes & Observations', 'Notes')}</label>
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" disabled={isSaving} onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">
                  {msg(language, 'إلغاء', 'Annuler', 'Cancel')}
                </button>
                <button type="submit" disabled={isSaving} data-testid="save-client-btn" className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60">
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{msg(language, 'حفظ العميل', 'Enregistrer', 'Save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Client Details Modal */}
      {viewingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true" data-testid="client-detail-modal">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-600">{viewingClient.code}</span>
                <h3 className="text-base font-bold text-slate-900">{viewingClient.name}</h3>
              </div>
              <button type="button" onClick={() => setViewingClient(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-100">
                <div><span className="text-slate-400 block">{msg(language, 'الصفة', 'Type', 'Type')}</span><strong>{typeLabel(viewingClient.type)}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الممثل', 'Contact', 'Contact')}</span><strong>{viewingClient.contactPerson || '-'}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'الهاتف', 'Téléphone', 'Phone')}</span><strong className="font-mono">{viewingClient.phone || '-'}</strong></div>
                <div><span className="text-slate-400 block">{msg(language, 'البريد', 'Email', 'Email')}</span><strong>{viewingClient.email || '-'}</strong></div>
                <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'العنوان', 'Adresse', 'Address')}</span><strong>{viewingClient.address || '-'}</strong></div>
                {viewingClient.notes && <div className="col-span-2"><span className="text-slate-400 block">{msg(language, 'ملاحظات', 'Notes', 'Notes')}</span><p className="text-slate-700">{viewingClient.notes}</p></div>}
              </div>

              <div>
                <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                  <FolderKanban className="w-4 h-4 text-blue-600" />
                  <span>{msg(language, 'المشاريع المرتبطة', 'Projets associés', 'Linked Projects')} ({getClientProjects(viewingClient.id).length})</span>
                </h4>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {getClientProjects(viewingClient.id).map((p) => (
                    <div key={p.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                      <span className="font-semibold text-slate-800 truncate">{p.title}</span>
                      <span className="font-mono text-[10px] text-blue-600">{p.reference}</span>
                    </div>
                  ))}
                  {getClientProjects(viewingClient.id).length === 0 && (
                    <div className="text-slate-400 italic">{msg(language, 'لا توجد مشاريع مرتبطة حالياً.', 'Aucun projet associé.', 'No linked projects.')}</div>
                  )}
                </div>
              </div>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => { const c = viewingClient; setViewingClient(null); openEditModal(c); }} className="px-4 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                {msg(language, 'تعديل', 'Modifier', 'Edit')}
              </button>
              <button type="button" onClick={() => setViewingClient(null)} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                {msg(language, 'إغلاق', 'Fermer', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmDialog
        isOpen={Boolean(deletingClient)}
        language={language}
        isLoading={isDeleting}
        message={msg(
          language,
          `هل أنت متأكد من حذف العميل "${deletingClient?.name}"؟`,
          `Supprimer définitivement le client "${deletingClient?.name}" ?`,
          `Delete client "${deletingClient?.name}"?`
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingClient(null)}
      />
    </div>
  );
};
