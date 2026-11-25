/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Users,
  FolderKanban,
  Crosshair,
  MapPin,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  Layers,
} from 'lucide-react';
import {
  Client,
  Project,
  SurveyMission,
  Parcel,
  Invoice,
  Expense,
  OfficeSettings,
} from '../../types/index.ts';
import { formatArea, formatCurrency } from '../../utils/topoMath.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { UnifiedUrbanProjectSnapshot } from '../../utils/urbanEngine/index.ts';

interface DashboardViewProps {
  clients: Client[];
  projects: Project[];
  missions: SurveyMission[];
  parcels: Parcel[];
  invoices: Invoice[];
  expenses: Expense[];
  settings: OfficeSettings;
  urbanSnapshot?: UnifiedUrbanProjectSnapshot | null;
  language?: Language;
  onNavigate: (tab: any) => void;
  onQuickNew: (action: any) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  clients,
  projects,
  missions,
  parcels,
  invoices,
  settings,
  urbanSnapshot,
  language = 'ar',
  onNavigate,
  onQuickNew,
}) => {
  const totalParcelsArea = parcels.reduce((sum, p) => sum + p.areaM2, 0);
  const activeProjects = projects.filter((p) => p.status === 'en_cours');
  const activeMissions = missions.filter((m) => m.status === 'en_cours' || m.status === 'planifiee');
  const unpaidInvoices = invoices.filter((i) => i.status === 'impayee' || i.status === 'partielle' || i.status === 'en_retard');
  const totalUnpaidAmount = unpaidInvoices.reduce((sum, i) => sum + i.balanceDue, 0);
  const totalPaidRevenue = invoices.reduce((sum, i) => sum + i.amountPaid, 0);

  const kpis = [
    {
      title: msg(language, 'القطع الأرضية الممسوحة', 'Parcelles Enregistrées', 'Registered Parcels'),
      value: parcels.length.toString(),
      subtext: `${formatArea(totalParcelsArea)} ${msg(language, 'مساحة إجمالية', 'arpentés', 'surveyed')}`,
      icon: MapPin,
      color: 'text-blue-600',
      bg: 'bg-blue-50',
      tab: 'parcelles',
    },
    {
      title: msg(language, 'الملفات والمشاريع الجارية', 'Dossiers & Affaires', 'Projects & Dossiers'),
      value: projects.length.toString(),
      subtext: `${activeProjects.length} ${msg(language, 'قيد الإنجاز', 'en cours', 'active')}`,
      icon: FolderKanban,
      color: 'text-amber-600',
      bg: 'bg-amber-50',
      tab: 'dossiers',
    },
    {
      title: msg(language, 'الخرجات والمهام الميدانية', 'Missions Terrain', 'Field Missions'),
      value: missions.length.toString(),
      subtext: `${activeMissions.length} ${msg(language, 'مهام نشطة', 'brigades actives', 'active')}`,
      icon: Crosshair,
      color: 'text-purple-600',
      bg: 'bg-purple-50',
      tab: 'missions',
    },
    {
      title: msg(language, 'العملاء والشركاء', 'Clients & Commanditaires', 'Clients & Partners'),
      value: clients.length.toString(),
      subtext: msg(language, 'خواص، مرقون عقاريون وهيئات', 'Particuliers, Promoteurs & État', 'Private, Developers & Public'),
      icon: Users,
      color: 'text-emerald-600',
      bg: 'bg-emerald-50',
      tab: 'clients',
    },
    {
      title: msg(language, 'المداخيل المحصلة', 'Recettes Encaissées', 'Collected Revenue'),
      value: formatCurrency(totalPaidRevenue, settings.currency),
      subtext: msg(language, 'تسديدات الأتعاب والدراسات', 'Règlements honoraires', 'Fee settlements'),
      icon: TrendingUp,
      color: 'text-teal-600',
      bg: 'bg-teal-50',
      tab: 'factures',
    },
    {
      title: msg(language, 'مستحقات قيد التحصيل', 'Créances Clients', 'Receivables'),
      value: formatCurrency(totalUnpaidAmount, settings.currency),
      subtext: `${unpaidInvoices.length} ${msg(language, 'فاتورة معلقة', 'factures à recouvrer', 'unpaid invoices')}`,
      icon: AlertTriangle,
      color: 'text-rose-600',
      bg: 'bg-rose-50',
      tab: 'factures',
    },
  ];

  const projectStatusLabel = (st: Project['status']) => {
    if (st === 'en_cours') return msg(language, 'قيد الإنجاز', 'En cours', 'In Progress');
    if (st === 'termine') return msg(language, 'مكتمل', 'Terminé', 'Completed');
    if (st === 'archive') return msg(language, 'مؤرشف', 'Archivé', 'Archived');
    return msg(language, 'في الانتظار', 'En attente', 'Pending');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Live Synchronized Urban Planning & DSS KPIs */}
      {urbanSnapshot && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-3" data-testid="dashboard-urban-kpis">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {msg(language, 'مؤشرات الدراسة العمرانية النشطة (بيانات مترابطة آلياً)', 'Indicateurs Projet Urbain Actif (Synchronisés)', 'Active Urban Study KPIs')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {urbanSnapshot.study.title} ({urbanSnapshot.study.reference}) &middot; {urbanSnapshot.study.commune}, {urbanSnapshot.study.wilaya}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button type="button" onClick={() => onNavigate('programming')} className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold rounded-lg">
                {msg(language, 'البرمجة', 'Programmation', 'Programming')}
              </button>
              <button type="button" onClick={() => onNavigate('urban_dss')} className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg">
                {msg(language, 'منظومة DSS والتقرير', 'DSS & Rapport', 'DSS & Report')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[10px] text-slate-500 block">{msg(language, 'السكان', 'Population', 'Pop')}</span>
              <strong className="font-mono text-sm text-slate-900" data-testid="dash-kpi-pop">
                {urbanSnapshot.programming.populationReference.toLocaleString()}
              </strong>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[10px] text-slate-500 block">{msg(language, 'المساحة', 'Superficie', 'Area')}</span>
              <strong dir="ltr" className="font-mono text-sm text-slate-900 inline-block">{urbanSnapshot.study.grossAreaHa} ha</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[10px] text-slate-500 block">{msg(language, 'الكثافة الإجمالية', 'Densité brute', 'Density')}</span>
              <strong dir="ltr" className="font-mono text-sm text-slate-900 inline-block">
                {urbanSnapshot.densities[0]?.value ?? '—'} hab/ha
              </strong>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[10px] text-slate-500 block">{msg(language, 'المساكن', 'Logements', 'Dwellings')}</span>
              <strong dir="ltr" className="font-mono text-sm text-slate-900 inline-block">{urbanSnapshot.housing.besoinLogementsTol.toLocaleString()}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50/60 border border-rose-200">
              <span className="text-[10px] text-rose-700 block">{msg(language, 'عجز التجهيزات', 'Déficits Équip.', 'Deficits')}</span>
              <strong dir="ltr" className="font-mono text-sm text-rose-900 inline-block">{urbanSnapshot.programming.totals.deficitUnits} u.</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200">
              <span className="text-[10px] text-emerald-700 block">{msg(language, 'خضراء/ساكن', 'Espaces verts', 'Green')}</span>
              <strong dir="ltr" className="font-mono text-sm text-emerald-950 inline-block">{urbanSnapshot.greenSpaces.m2ParHabitantProjet} m²</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[10px] text-slate-500 block">{msg(language, 'الشبكة الطرقية', 'Voirie', 'Roads')}</span>
              <strong dir="ltr" className="font-mono text-sm text-slate-900 inline-block">{urbanSnapshot.roads.totalLengthKm} km</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-blue-50/60 border border-blue-200">
              <span className="text-[10px] text-blue-700 block">{msg(language, 'السيناريو المرجح', 'Scénario rec.', 'Scenario')}</span>
              <strong className="text-[11px] text-blue-950 truncate block">
                {urbanSnapshot.scenarios.rows.find((r) => r.isRecommended)?.nameFr.split(':')[0] || 'S2'}
              </strong>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <div
              key={idx}
              onClick={() => onNavigate(kpi.tab)}
              className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:shadow-sm hover:border-blue-300 transition-all cursor-pointer flex items-center justify-between group"
            >
              <div>
                <span className="text-xs font-semibold text-slate-500 block mb-1">{kpi.title}</span>
                <div className="text-2xl font-bold text-slate-900 tracking-tight font-sans">{kpi.value}</div>
                <span className="text-[11px] text-slate-500 mt-1 block">{kpi.subtext}</span>
              </div>
              <div className={`w-12 h-12 rounded-xl ${kpi.bg} ${kpi.color} flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}>
                <Icon className="w-6 h-6" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {msg(language, 'المشاريع والملفات الجارية', 'Affaires & Dossiers en Cours', 'Active Projects & Files')}
              </h3>
              <p className="text-xs text-slate-500">
                {msg(language, 'عمليات المسح العقاري، التحديد، ومخططات التهيئة POS', 'Opérations de bornage, levés et études POS', 'Surveying, boundary and POS urbanism')}
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('dossiers')} className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1">
              <span>{msg(language, 'عرض الكل', 'Voir tout', 'View All')}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-100 text-slate-500 uppercase text-[10px] tracking-wider font-semibold">
                  <th className="py-2.5 px-5">{msg(language, 'المرجع', 'Réf. Dossier', 'Ref')}</th>
                  <th className="py-2.5 px-5">{msg(language, 'عنوان المشروع', "Intitulé de l'Affaire", 'Project Title')}</th>
                  <th className="py-2.5 px-5">{msg(language, 'النوع', 'Type', 'Type')}</th>
                  <th className="py-2.5 px-5">{msg(language, 'الأجل', 'Échéance', 'Deadline')}</th>
                  <th className="py-2.5 px-5 text-end">{msg(language, 'الحالة', 'Statut', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.slice(0, 5).map((p) => (
                  <tr key={p.id} onClick={() => onNavigate('dossiers')} className="hover:bg-slate-50/70 cursor-pointer transition-colors">
                    <td className="py-3 px-5 font-mono font-bold text-blue-600">{p.reference}</td>
                    <td className="py-3 px-5 font-medium text-slate-800">
                      {p.title}
                      <div className="text-[11px] text-slate-400 font-normal">{p.location}</div>
                    </td>
                    <td className="py-3 px-5 text-slate-600"><span className="capitalize">{p.type.replace('_', ' ')}</span></td>
                    <td className="py-3 px-5 text-slate-500 font-mono">{p.deadline}</td>
                    <td className="py-3 px-5 text-end">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                        p.status === 'en_cours' ? 'bg-blue-50 text-blue-700' : p.status === 'termine' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      }`}>
                        {projectStatusLabel(p.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              {msg(language, 'اختصارات سريعة', 'Raccourcis Rapides', 'Quick Actions')}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => onQuickNew('new_parcel')} className="p-3 rounded-xl bg-blue-50/60 hover:bg-blue-100/70 text-blue-700 text-start transition-colors flex flex-col justify-between">
                <MapPin className="w-5 h-5 mb-2" />
                <span className="text-xs font-bold leading-tight">{msg(language, '+ قطعة أرضية', '+ Parcelle', '+ Parcel')}</span>
              </button>
              <button type="button" onClick={() => onQuickNew('new_mission')} className="p-3 rounded-xl bg-purple-50/60 hover:bg-purple-100/70 text-purple-700 text-start transition-colors flex flex-col justify-between">
                <Crosshair className="w-5 h-5 mb-2" />
                <span className="text-xs font-bold leading-tight">{msg(language, '+ مهمة ميدانية', '+ Mission', '+ Mission')}</span>
              </button>
              <button type="button" onClick={() => onNavigate('programming')} className="p-3 rounded-xl bg-emerald-50/60 hover:bg-emerald-100/70 text-emerald-700 text-start transition-colors flex flex-col justify-between">
                <Layers className="w-5 h-5 mb-2" />
                <span className="text-xs font-bold leading-tight">{msg(language, 'البرمجة العمرانية', 'Programmation CNERU', 'Urban Programming')}</span>
              </button>
              <button type="button" onClick={() => onQuickNew('new_quote')} className="p-3 rounded-xl bg-amber-50/60 hover:bg-amber-100/70 text-amber-700 text-start transition-colors flex flex-col justify-between">
                <TrendingUp className="w-5 h-5 mb-2" />
                <span className="text-xs font-bold leading-tight">{msg(language, '+ عرض أتعاب', '+ Devis', '+ Quote')}</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">{msg(language, 'الفرق الميدانية النشطة', 'Brigades Actives', 'Active Field Missions')}</h3>
              <button type="button" onClick={() => onNavigate('missions')} className="text-xs font-semibold text-blue-600 hover:underline">{msg(language, 'إدارة', 'Gérer', 'Manage')}</button>
            </div>
            <div className="space-y-3">
              {missions.slice(0, 3).map((m) => (
                <div key={m.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-colors">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs font-bold text-blue-600">{m.reference}</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      m.status === 'terminee' ? 'bg-emerald-100 text-emerald-800' : m.status === 'en_cours' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                    }`}>{m.status}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-800">{m.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                    <span>{m.location}</span>
                    <span className="font-mono">{m.datePlanned}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
