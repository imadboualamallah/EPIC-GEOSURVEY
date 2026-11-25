/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Search,
  Plus,
  Bell,
  MapPin,
  FolderPlus,
  UserPlus,
  Crosshair,
  FileText,
  Languages,
} from 'lucide-react';
import { NavTab } from './Sidebar.tsx';
import { OfficeSettings } from '../../types/index.ts';
import { Language, translations } from '../../i18n/translations.ts';

interface TopBarProps {
  activeTab: NavTab;
  onSearchGlobal: (query: string) => void;
  onQuickAction: (action: 'new_parcel' | 'new_project' | 'new_client' | 'new_mission' | 'new_quote') => void;
  settings: OfficeSettings;
  language: Language;
  onSelectLanguage: (lang: Language) => void;
  unreadNotificationsCount?: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSearchGlobal,
  onQuickAction,
  settings,
  language,
  onSelectLanguage,
  unreadNotificationsCount = 5,
}) => {
  const [showQuickMenu, setShowQuickMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [searchValue, setSearchValue] = useState('');

  const t = translations[language];

  // Dynamic titles according to language
  const titlesMap: Record<NavTab, { title: string; subtitle: string }> = {
    dashboard: {
      title: t.dashboard.title,
      subtitle: t.dashboard.subtitle,
    },
    parcelles: {
      title: t.parcels.title,
      subtitle: language === 'ar' ? 'سجل الأقسام والمجموعات العقارية وشهادات التحديد ومسح الأراضي' : 'Registre Cadastral & Coordonnées GPS Algérie',
    },
    clients: {
      title: t.sidebar.clients,
      subtitle: language === 'ar' ? 'أفراد، شركات ترقية عقارية وهيئات عمومية' : 'Particuliers, Promoteurs Immobiliers & Collectivités',
    },
    urban_studies: {
      title: t.sidebar.urban_studies,
      subtitle: language === 'ar' ? 'مخططات شغل الأراضي (POS)، التهيئة والتعمير والموازين العقارية' : "Plans d'Occupation des Sols (POS) & Programmation Urbaine",
    },
    dossiers: {
      title: t.sidebar.dossiers,
      subtitle: language === 'ar' ? 'متابعة قضايا المسح العقاري، عقود التجزئة وتحديد الملكيات' : 'Suivi des affaires, contrats et états d’avancement',
    },
    urban_gis: {
      title: t.sidebar.urban_gis,
      subtitle: language === 'ar' ? 'إدارة الطبقات المكانية، استيراد GeoJSON/Shapefile وتحليل الارتفاقات' : 'Couches SIG, requêtes spatiales et zones de desserte',
    },
    epic_analysis: {
      title: 'EPIC Urban Analysis',
      subtitle:
        language === 'ar'
          ? 'محرك التحليل الجغرافي الحضري المستقل: رسم منطقة الدراسة AOI، الشبكة، 30 مؤشراً، الخرائط الموضوعاتية والتشخيص الحضري'
          : 'Moteur d’Analyse Géospatiale Urbaine : AOI, Grille 50/100/250m, 30 Indicateurs, Cartes Thématiques & Diagnostic',
    },
    programming: {
      title: t.sidebar.programming,
      subtitle: language === 'ar' ? 'جدول المعايير التعميرية وشبكة التجهيزات التربوية والصحية والخدمية' : 'Grille des normes d’équipements publics et programmation',
    },
    urban_dss: {
      title: t.sidebar.urban_dss,
      subtitle: language === 'ar' ? 'الميزان العقاري، الكثافات، السكن، الطرقات، المواقف، اختيار الموقع (AMC)، السيناريوهات والتقرير الآلي' : 'Bilan foncier, densités, capacité, VRD, AMC, scénarios et rapport automatique 16 sections',
    },
    referentiel: {
      title: t.sidebar.referentiel,
      subtitle: language === 'ar' ? 'إدارة المعايير المرجعية (CNERU 1995 / المسيلة)، القيم غير المعرفة وسجل التدقيق (Audit Trail)' : 'Gestion des normes officielles/utilisateur, valeurs "Non défini" et historique d’audit',
    },
    terrain_drone: {
      title: t.sidebar.terrain_drone,
      subtitle: language === 'ar' ? 'مسح الدرون، نماذج الارتفاعات الرقمية وحساب الحفر والردم' : 'Photogrammétrie par drone, MNT/MNS et cubatures déblais/remblais',
    },
    quantities: {
      title: t.sidebar.quantities,
      subtitle: language === 'ar' ? 'جدول الكميات والأسعار الأحادية والتفصيل التقديري لشبكات VRD' : 'Bordereau des prix unitaires et estimation des coûts VRD',
    },
    missions: {
      title: t.sidebar.missions,
      subtitle: language === 'ar' ? 'الفرق والمهام الميدانية، الرصد بمحطة القياس والربط الجيوديسي' : 'Brigades, récepteurs GNSS, stations totales et livrables',
    },
    gnss_rtk: {
      title: t.sidebar.gnss_rtk,
      subtitle:
        language === 'ar'
          ? 'معالجة بيانات RINEX بالمحرك الحقيقي RTKLIB (Static / Kinematic / PPK / DGPS) وفحص الجودة والإحداثيات'
          : 'Traitement GNSS RTK/PPK via moteur officiel RTKLIB : RINEX, contrôle qualité, carte et export',
    },
    calculs: {
      title: t.calculs.title,
      subtitle: t.calculs.subtitle,
    },
    personnel: {
      title: t.sidebar.personnel,
      subtitle: language === 'ar' ? 'مهندسون خبراء عقاريون، طوبوغرافيون وأجهزة القياس الميدانية' : 'Géomètres-experts fonciers, ingénieurs et matériel',
    },
    materiel: {
      title: t.sidebar.materiel,
      subtitle: language === 'ar' ? 'المحطات الشاملة، أجهزة GPS RTK، درون المسح الجوي وشهادات المعايرة' : 'Stations totales, GNSS RTK, drones, niveaux et étalonnage',
    },
    depenses: {
      title: t.sidebar.depenses,
      subtitle: language === 'ar' ? 'الوقود، شواهد التحديد الإسمنتية، الصيانة ومصاريف الخرجات' : 'Carburant, bornes agréées, maintenance et amortissements',
    },
    factures: {
      title: t.sidebar.factures,
      subtitle: language === 'ar' ? 'عروض الأتعاب، الفواتير، التسبيقات والأقساط المسددة' : 'Propositions d’honoraires, acomptes et règlements',
    },
    archive: {
      title: t.sidebar.archive,
      subtitle: language === 'ar' ? 'محاضر التحديد والترسيم (PV)، مخططات الوضعية ومطابقة المسح العقاري' : 'PV de bornage contradictoire, plans de récolement et répertoires',
    },
    documents: {
      title: t.sidebar.documents,
      subtitle: language === 'ar' ? 'الأرشيف العقاري والتقارير الفنية المطبوعة والمصادق عليها' : 'Archives techniques et documents réglementaires',
    },
    settings: {
      title: t.sidebar.settings,
      subtitle: language === 'ar' ? 'إعدادات مكتب الهندسة والمسح العقاري والنسخ الاحتياطي' : 'Paramètres du cabinet et sauvegarde des données',
    },
    planning: {
      title: t.sidebar.planning,
      subtitle: language === 'ar' ? 'مواعيد الخرجات الميدانية، التحديد الحضوري ومحافظات الحفظ العقاري' : 'Rendez-vous bornage, dépôts cadastre et calendrier des brigades',
    },
  };

  const currentHeader = titlesMap[activeTab] || titlesMap.dashboard;

  const notifications = [
    { id: 1, title: language === 'ar' ? 'معايرة الأجهزة مطلوبة' : 'Étalonnage requis', desc: language === 'ar' ? 'المعايرة السنوية للمحطة الشاملة Leica TS16 قبل نهاية الشهر.' : 'Contrôle annuel Station Leica TS16.', time: '2h', type: 'warning' },
    { id: 2, title: language === 'ar' ? 'إتمام مهمة ميدانية' : 'Mission achevée', desc: language === 'ar' ? 'تثبيت شواهد التحديد لمشروع حيدرة تم بنجاح ودقة سنتيمترية.' : 'Rattachement GNSS validé par la brigade.', time: 'Hier', type: 'success' },
    { id: 3, title: language === 'ar' ? 'دفعة معلقة' : 'Facture en attente', desc: language === 'ar' ? 'رصيد أتعاب ملف الشراقة DOS-2026-DZ02 (216 500 دج).' : 'Solde facture DOS-2026-DZ02.', time: '2j', type: 'info' },
    { id: 4, title: language === 'ar' ? 'جلسة تحديد حضوري' : 'Rendez-vous terrain', desc: language === 'ar' ? 'جلسة التحديد مع الجيران ببلدية الشراقة يوم السبت 09h00.' : 'Bornage contradictoire Chéraga samedi 09h00.', time: '2j', type: 'info' },
  ];

  return (
    <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30 select-none">
      {/* Desktop Bar with Window Dots */}
      <div className="px-6 pt-2 pb-1 flex items-center justify-between border-b border-slate-100 text-[10.5px] font-mono text-slate-400">
        <div className="flex items-center gap-2">
          {/* Mac style dots */}
          <div className="flex items-center gap-1.5 mr-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-400 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
          </div>
          <span className="tracking-widest uppercase">
            {t.appDesktopEngine}
          </span>
        </div>
        <div className="flex items-center gap-3 text-slate-500 font-sans">
          <span>{settings.officeName}</span>
        </div>
      </div>

      {/* Main Top Header */}
      <div className="px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Page Title & Subtitle */}
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {currentHeader.title}
          </h1>
          <p className="text-xs text-slate-500">
            {currentHeader.subtitle}
          </p>
        </div>

        {/* Global Search, Language Switcher, + Nouveau, and Notifications */}
        <div className="flex items-center gap-3">
          {/* Omnibar Global Search */}
          <div className="relative min-w-[260px] lg:min-w-[320px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={t.searchPlaceholder}
              value={searchValue}
              onChange={(e) => {
                setSearchValue(e.target.value);
                onSearchGlobal(e.target.value);
              }}
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-slate-50/60 placeholder-slate-400 transition-colors"
            />
          </div>

          {/* Language Selector Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowLangMenu(!showLangMenu)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors shadow-2xs"
              title="Changer de langue / تغيير اللغة"
            >
              <Languages className="w-3.5 h-3.5 text-blue-600" />
              <span>
                {language === 'ar' ? '🇩🇿 العربية' : language === 'fr' ? '🇫🇷 Français' : '🇬🇧 English'}
              </span>
            </button>

            {showLangMenu && (
              <div
                className="absolute right-0 mt-1.5 w-36 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50 animate-in fade-in duration-100"
                onMouseLeave={() => setShowLangMenu(false)}
              >
                <button
                  onClick={() => {
                    onSelectLanguage('ar');
                    setShowLangMenu(false);
                  }}
                  className={`w-full px-3 py-1.5 text-xs text-left font-medium flex items-center justify-between hover:bg-blue-50 ${
                    language === 'ar' ? 'text-blue-600 font-bold bg-blue-50/50' : 'text-slate-700'
                  }`}
                >
                  <span>🇩🇿 العربية (RTL)</span>
                  {language === 'ar' && <span>&bull;</span>}
                </button>
                <button
                  onClick={() => {
                    onSelectLanguage('fr');
                    setShowLangMenu(false);
                  }}
                  className={`w-full px-3 py-1.5 text-xs text-left font-medium flex items-center justify-between hover:bg-blue-50 ${
                    language === 'fr' ? 'text-blue-600 font-bold bg-blue-50/50' : 'text-slate-700'
                  }`}
                >
                  <span>🇫🇷 Français</span>
                  {language === 'fr' && <span>&bull;</span>}
                </button>
                <button
                  onClick={() => {
                    onSelectLanguage('en');
                    setShowLangMenu(false);
                  }}
                  className={`w-full px-3 py-1.5 text-xs text-left font-medium flex items-center justify-between hover:bg-blue-50 ${
                    language === 'en' ? 'text-blue-600 font-bold bg-blue-50/50' : 'text-slate-700'
                  }`}
                >
                  <span>🇬🇧 English</span>
                  {language === 'en' && <span>&bull;</span>}
                </button>
              </div>
            )}
          </div>

          {/* "+ Nouveau" / "+ جديد" Royal Blue Button */}
          <div className="relative">
            <button
              onClick={() => setShowQuickMenu(!showQuickMenu)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.quickNew}</span>
            </button>

            {/* Quick Create Dropdown Menu */}
            {showQuickMenu && (
              <div
                className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-40 animate-in fade-in duration-100"
                onMouseLeave={() => setShowQuickMenu(false)}
              >
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  {language === 'ar' ? 'إجراء سريع' : 'Création Rapide'}
                </div>
                <button
                  onClick={() => {
                    onQuickAction('new_parcel');
                    setShowQuickMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors text-left"
                >
                  <MapPin className="w-4 h-4 text-blue-600" />
                  <span>{t.quickNewOptions.parcel}</span>
                </button>
                <button
                  onClick={() => {
                    onQuickAction('new_project');
                    setShowQuickMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors text-left"
                >
                  <FolderPlus className="w-4 h-4 text-amber-600" />
                  <span>{t.quickNewOptions.project}</span>
                </button>
                <button
                  onClick={() => {
                    onQuickAction('new_client');
                    setShowQuickMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors text-left"
                >
                  <UserPlus className="w-4 h-4 text-emerald-600" />
                  <span>{t.quickNewOptions.client}</span>
                </button>
                <button
                  onClick={() => {
                    onQuickAction('new_mission');
                    setShowQuickMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors text-left"
                >
                  <Crosshair className="w-4 h-4 text-purple-600" />
                  <span>{t.quickNewOptions.mission}</span>
                </button>
                <button
                  onClick={() => {
                    onQuickAction('new_quote');
                    setShowQuickMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 transition-colors text-left"
                >
                  <FileText className="w-4 h-4 text-indigo-600" />
                  <span>{t.quickNewOptions.quote}</span>
                </button>
              </div>
            )}
          </div>

          {/* Notification Bell */}
          <div className="relative">
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors relative"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[9.5px] font-bold flex items-center justify-center leading-none">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {showNotifications && (
              <div
                className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40 animate-in fade-in duration-100"
                onMouseLeave={() => setShowNotifications(false)}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-2">
                  <span className="text-xs font-bold text-slate-900">
                    {language === 'ar' ? 'الإشعارات المهنية' : 'Notifications Cabinet'}
                  </span>
                  <span className="text-[10.5px] text-blue-600 hover:underline cursor-pointer">
                    {language === 'ar' ? 'تحديد الكل كمقروء' : 'Tout marquer comme lu'}
                  </span>
                </div>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className="p-2 rounded-xl bg-slate-50 hover:bg-blue-50/50 transition-colors text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-slate-800 text-[11px]">{n.title}</strong>
                        <span className="text-[10px] text-slate-400">{n.time}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{n.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
