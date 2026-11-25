/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Application shell.
 *  - ONE active context: activeStudy → activeProject (parent).
 *  - Modules receive the active project/study internally; they no longer have their own selectors.
 *  - Project modules are shown according to the study type registry (src/domain/studyTypes.ts).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  db,
  defaultSettings,
  initializeOfficeSettingsOnly,
  loadExampleProjectIntoDb,
  deleteStudyWorkspace,
  deleteProjectSafely,
  ProjectHasDependenciesError,
} from './db/database.ts';
import { createEmptyProjectWorkspace, CreateEmptyProjectInput } from './data/exampleProjectData.ts';
import {
  Parcel,
  Client,
  Project,
  SurveyMission,
  Staff,
  Equipment,
  Quote,
  Invoice,
  Expense,
  CalendarEvent,
  OfficeSettings,
  UrbanStudy,
  GisLayer,
  UrbanFacilityItem,
  QuantityTakeoffItem,
  TerrainModelItem,
  StandardNormEntry,
  AuditLogEntry,
  GnssSession,
  EpicToProgrammingHandoff,
  SavedTerrainAnalysis,
  SavedEpicWorkspace,
  DocumentRecord,
  ConstructionTask,
  DailySiteReport,
  SiteIssue,
  ConstructionSettings,
  VrdNetwork,
  DroneMission,
  DesignScenarioRecord,
} from './types/index.ts';
import { Language } from './i18n/translations.ts';
import { AppTab, normalizeLegacyTab, SHELL_TEXT, tr } from './i18n/nav.ts';
import { msg } from './utils/validation.ts';
import { buildOfficialStandardsCatalog, mergeReferentiel, computeUnifiedUrbanProjectSnapshot } from './utils/urbanEngine/index.ts';
import { resolveEnabledModules, studyRequiresInput, StudyModuleId } from './domain/studyTypes.ts';
import { buildNotifications } from './services/notifications.ts';
import { Sidebar, TAB_TO_MODULE } from './components/layout/Sidebar.tsx';
import { TopBar, QuickAction } from './components/layout/TopBar.tsx';
import { ModuleGate } from './components/layout/ModuleGate.tsx';
import { ProjectLauncherModal, ProjectLauncherTab } from './components/modules/ProjectLauncherModal.tsx';
import { ToastContainer, ToastMessage } from './components/ui/Toast.tsx';
import { DashboardView } from './components/modules/DashboardView.tsx';
import { ParcelsView } from './components/modules/ParcelsView.tsx';
import { ClientsView } from './components/modules/ClientsView.tsx';
import { ProjectsView } from './components/modules/ProjectsView.tsx';
import { MissionsView } from './components/modules/MissionsView.tsx';
import { StaffEquipmentView } from './components/modules/StaffEquipmentView.tsx';
import { BillingView } from './components/modules/BillingView.tsx';
import { ExpensesView } from './components/modules/ExpensesView.tsx';
import { PlanningView } from './components/modules/PlanningView.tsx';
import { SettingsModal } from './components/modules/SettingsModal.tsx';
import { ParcelFormModal } from './components/gis/ParcelFormModal.tsx';
import { StudiesView } from './components/modules/StudiesView.tsx';
import { EpicWorkspaceView } from './components/modules/EpicWorkspaceView.tsx';
import { FacilitiesProgrammingView } from './components/modules/FacilitiesProgrammingView.tsx';
import { QuantitiesCostView } from './components/modules/QuantitiesCostView.tsx';
import { ReferentielManagerView } from './components/modules/ReferentielManagerView.tsx';
import { UrbanEngineeringDssView } from './components/modules/UrbanEngineeringDssView.tsx';
import { DiagnosisView } from './components/modules/DiagnosisView.tsx';
import { SiteSuitabilityView } from './components/modules/SiteSuitabilityView.tsx';
import { TopographyView } from './components/modules/TopographyView.tsx';
import { VrdView } from './components/modules/VrdView.tsx';
import { ConstructionView } from './components/modules/ConstructionView.tsx';
import { DroneView } from './components/modules/DroneView.tsx';
import { DigitalTwinView } from './components/modules/DigitalTwinView.tsx';
import { AiDesignView } from './components/modules/AiDesignView.tsx';
import { DocumentCenterView } from './components/modules/DocumentCenterView.tsx';

const ACTIVE_STUDY_STORAGE_KEY = 'urbanplan_active_study_id';
const LANGUAGE_STORAGE_KEY = 'epic_ui_language';

function readStoredLanguage(): Language {
  try {
    const v = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (v === 'ar' || v === 'fr' || v === 'en') return v;
  } catch {
    /* storage unavailable */
  }
  return 'ar';
}

const byDateDesc = <T,>(key: keyof T) => (arr: T[]) => [...arr].sort((a, b) => String(b[key] ?? '').localeCompare(String(a[key] ?? '')));

/** Tabs whose views consume the unified urban snapshot (expensive: runs the EPIC pipeline when needed). */
const SNAPSHOT_TABS = new Set<AppTab>(['dashboard', 'programming', 'diagnosis', 'urban_dss', 'site_suitability', 'ai_design', 'digital_twin']);

export default function App() {
  const [activeTab, setActiveTabRaw] = useState<AppTab>('dashboard');
  const setActiveTab = useCallback((t: string) => setActiveTabRaw(normalizeLegacyTab(t)), []);
  const [language, setLanguageRaw] = useState<Language>(readStoredLanguage);
  const [isLoading, setIsLoading] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isQuickParcelModalOpen, setIsQuickParcelModalOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [createNonces, setCreateNonces] = useState<Record<string, number>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const setLanguage = useCallback((l: Language) => {
    setLanguageRaw(l);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, l);
    } catch {
      /* ignore */
    }
  }, []);

  // Keep <html lang/dir> in sync so modals/portals and the browser get correct direction.
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.filter((t) => t.text !== text).slice(-3), { id, text, type }]);
    // Errors stay longer than confirmations.
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), type === 'error' ? 8000 : 2600);
  }, []);
  const dismissToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  // ---------------- Data state ----------------
  const [settings, setSettings] = useState<OfficeSettings>(defaultSettings);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [missions, setMissions] = useState<SurveyMission[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [urbanStudies, setUrbanStudies] = useState<UrbanStudy[]>([]);
  const [selectedStudyId, setSelectedStudyId] = useState<string>('');
  const [gisLayers, setGisLayers] = useState<GisLayer[]>([]);
  const [facilities, setFacilities] = useState<UrbanFacilityItem[]>([]);
  const [quantityItems, setQuantityItems] = useState<QuantityTakeoffItem[]>([]);
  const [terrainModels, setTerrainModels] = useState<TerrainModelItem[]>([]);
  const [customNorms, setCustomNorms] = useState<StandardNormEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [gnssSessions, setGnssSessions] = useState<GnssSession[]>([]);
  const [epicHandoffs, setEpicHandoffs] = useState<EpicToProgrammingHandoff[]>([]);
  const [terrainAnalyses, setTerrainAnalyses] = useState<SavedTerrainAnalysis[]>([]);
  const [epicWorkspaces, setEpicWorkspaces] = useState<SavedEpicWorkspace[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [constructionTasks, setConstructionTasks] = useState<ConstructionTask[]>([]);
  const [dailyReports, setDailyReports] = useState<DailySiteReport[]>([]);
  const [siteIssues, setSiteIssues] = useState<SiteIssue[]>([]);
  const [constructionSettings, setConstructionSettings] = useState<ConstructionSettings[]>([]);
  const [vrdNetworks, setVrdNetworks] = useState<VrdNetwork[]>([]);
  const [droneMissions, setDroneMissions] = useState<DroneMission[]>([]);
  const [designScenarios, setDesignScenarios] = useState<DesignScenarioRecord[]>([]);
  const [isProjectLauncherOpen, setIsProjectLauncherOpen] = useState(false);
  const [projectLauncherTab, setProjectLauncherTab] = useState<ProjectLauncherTab>('open');
  const [billingViewMode, setBillingViewMode] = useState<'billing' | 'expenses'>('billing');

  const loadDatabaseData = useCallback(async () => {
    try {
      await initializeOfficeSettingsOnly();
      const storedSettings = await db.settings.get('default');
      if (storedSettings) setSettings(storedSettings);

      const [
        allParcels, allClients, allProjects, allMissions, allStaff, allEquipment, allQuotes, allInvoices,
        allExpenses, allEvents, allStudies, allLayers, allFacilities, allQuantities, allTerrain,
        allCustomNorms, allAuditLogs, allGnss, allHandoffs, allTerrainAnalyses, allWorkspaces,
        allDocs, allTasks, allDaily, allIssues, allCSettings, allVrd, allDrone, allDesign,
      ] = await Promise.all([
        db.parcels.toArray(), db.clients.toArray(), db.projects.toArray(), db.missions.toArray(),
        db.staff.toArray(), db.equipment.toArray(), db.quotes.toArray(), db.invoices.toArray(),
        db.expenses.toArray(), db.events.toArray(), db.urbanStudies.toArray(), db.gisLayers.toArray(),
        db.facilities.toArray(), db.quantityItems.toArray(), db.terrainModels.toArray(),
        db.customNorms.toArray(), db.auditLogs.toArray(), db.gnssSessions.toArray(), db.epicHandoffs.toArray(),
        db.terrainAnalyses.toArray(), db.epicWorkspaces.toArray(), db.documents.toArray(),
        db.constructionTasks.toArray(), db.dailyReports.toArray(), db.siteIssues.toArray(),
        db.constructionSettings.toArray(), db.vrdNetworks.toArray(), db.droneMissions.toArray(), db.designScenarios.toArray(),
      ]);

      setParcels(allParcels);
      setClients(allClients);
      setProjects(allProjects);
      setMissions(allMissions);
      setStaff(allStaff);
      setEquipment(allEquipment);
      setQuotes(allQuotes);
      setInvoices(allInvoices);
      setExpenses(allExpenses);
      setEvents(allEvents);
      setUrbanStudies(allStudies);
      setGisLayers(allLayers);
      setFacilities(allFacilities);
      setQuantityItems(allQuantities);
      setTerrainModels(allTerrain);
      setCustomNorms(allCustomNorms);
      setAuditLogs(byDateDesc<AuditLogEntry>('date')(allAuditLogs));
      setGnssSessions(byDateDesc<GnssSession>('createdAt')(allGnss));
      setEpicHandoffs(allHandoffs);
      setTerrainAnalyses(byDateDesc<SavedTerrainAnalysis>('createdAt')(allTerrainAnalyses));
      setEpicWorkspaces(allWorkspaces);
      setDocuments(byDateDesc<DocumentRecord>('date')(allDocs));
      setConstructionTasks(allTasks);
      setDailyReports(byDateDesc<DailySiteReport>('date')(allDaily));
      setSiteIssues(allIssues);
      setConstructionSettings(allCSettings);
      setVrdNetworks(allVrd);
      setDroneMissions(byDateDesc<DroneMission>('createdAt')(allDrone));
      setDesignScenarios(allDesign);

      let storedStudyId = '';
      try {
        storedStudyId = localStorage.getItem(ACTIVE_STUDY_STORAGE_KEY) || '';
      } catch {
        storedStudyId = '';
      }
      setSelectedStudyId((prev) => {
        if (storedStudyId && allStudies.some((s) => s.id === storedStudyId)) return storedStudyId;
        if (prev && allStudies.some((s) => s.id === prev)) return prev;
        return allStudies.find((s) => !s.isExample)?.id || '';
      });
    } catch (err) {
      console.error('Failed to load local database:', err);
      pushToast(msg(language, 'تعذر تحميل البيانات المحلية.', 'Impossible de charger les données locales.', 'Could not load local data.'), 'error');
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadDatabaseData();
  }, [loadDatabaseData]);

  const savedLabel = msg(language, 'تم الحفظ.', 'Enregistré.', 'Saved.');
  const deletedLabel = msg(language, 'تم الحذف.', 'Supprimé.', 'Deleted.');
  const errLabel = msg(language, 'فشلت العملية.', "L'opération a échoué.", 'Operation failed.');

  const withToast = async <T,>(fn: () => Promise<T>, okMsg: string, errorMsg = errLabel): Promise<T> => {
    try {
      const res = await fn();
      pushToast(okMsg, 'success');
      return res;
    } catch (err) {
      pushToast(errorMsg, 'error');
      throw err;
    }
  };

  /** Generic CRUD bound to one Dexie table + its React state. */
  /** Minimal table contract shared by all Dexie EntityTables. */
  type CrudTable<T> = { put(row: T): Promise<unknown>; bulkPut(rows: T[]): Promise<unknown>; delete(id: any): Promise<unknown>; toArray(): Promise<T[]> };
  function crud<T>(table: CrudTable<T>, setter: (rows: T[]) => void, sort?: (rows: T[]) => T[]) {
    const refresh = async () => {
      const rows = await table.toArray();
      setter(sort ? sort(rows) : rows);
    };
    return {
      save: (row: T) => withToast(async () => { await table.put(row); await refresh(); }, savedLabel),
      saveSilent: async (row: T) => { await table.put(row); await refresh(); },
      saveMany: (rows: T[]) => withToast(async () => { await table.bulkPut(rows); await refresh(); }, savedLabel),
      remove: (id: string) => withToast(async () => { await table.delete(id); await refresh(); }, deletedLabel),
      refresh,
    };
  }

  const parcelsCrud = crud(db.parcels, setParcels);
  const clientsCrud = crud(db.clients, setClients);
  const projectsCrud = crud(db.projects, setProjects);
  const missionsCrud = crud(db.missions, setMissions);
  const staffCrud = crud(db.staff, setStaff);
  const equipmentCrud = crud(db.equipment, setEquipment);
  const quotesCrud = crud(db.quotes, setQuotes);
  const invoicesCrud = crud(db.invoices, setInvoices);
  const expensesCrud = crud(db.expenses, setExpenses);
  const eventsCrud = crud(db.events, setEvents);
  const layersCrud = crud(db.gisLayers, setGisLayers);
  const facilitiesCrud = crud(db.facilities, setFacilities);
  const quantitiesCrud = crud(db.quantityItems, setQuantityItems);
  const terrainModelsCrud = crud(db.terrainModels, setTerrainModels);
  const gnssCrud = crud(db.gnssSessions, setGnssSessions, byDateDesc<GnssSession>('createdAt'));
  const terrainAnalysesCrud = crud(db.terrainAnalyses, setTerrainAnalyses, byDateDesc<SavedTerrainAnalysis>('createdAt'));
  const documentsCrud = crud(db.documents, setDocuments, byDateDesc<DocumentRecord>('date'));
  const tasksCrud = crud(db.constructionTasks, setConstructionTasks);
  const dailyCrud = crud(db.dailyReports, setDailyReports, byDateDesc<DailySiteReport>('date'));
  const issuesCrud = crud(db.siteIssues, setSiteIssues);
  const cSettingsCrud = crud(db.constructionSettings, setConstructionSettings);
  const vrdCrud = crud(db.vrdNetworks, setVrdNetworks);
  const droneCrud = crud(db.droneMissions, setDroneMissions, byDateDesc<DroneMission>('createdAt'));
  const designCrud = crud(db.designScenarios, setDesignScenarios);

  // ---------------- Active context ----------------
  const handleSelectStudyId = useCallback(async (id: string) => {
    setSelectedStudyId(id);
    try {
      if (id) {
        localStorage.setItem(ACTIVE_STUDY_STORAGE_KEY, id);
        const target = await db.urbanStudies.get(id);
        if (target) {
          const stamped: UrbanStudy = { ...target, lastOpenedAt: new Date().toISOString() };
          await db.urbanStudies.put(stamped);
          setUrbanStudies((prev) => prev.map((s) => (s.id === id ? stamped : s)));
        }
      } else {
        localStorage.removeItem(ACTIVE_STUDY_STORAGE_KEY);
      }
    } catch {
      /* storage errors are non-fatal */
    }
  }, []);

  const activeStudy = useMemo(() => urbanStudies.find((s) => s.id === selectedStudyId) || null, [urbanStudies, selectedStudyId]);
  const activeProject = useMemo(
    () => (activeStudy?.projectId ? projects.find((p) => p.id === activeStudy.projectId) || null : null),
    [projects, activeStudy]
  );
  const activeProjectId = activeProject?.id || activeStudy?.projectId || '';
  const activeEpicWorkspace = useMemo(
    () => (activeStudy ? epicWorkspaces.find((w) => w.studyId === activeStudy.id) || null : null),
    [epicWorkspaces, activeStudy]
  );
  const activeEpicHandoff = useMemo(
    () => (activeStudy ? epicHandoffs.find((h) => h.studyId === activeStudy.id) || null : null),
    [epicHandoffs, activeStudy]
  );

  const mergedNorms = useMemo(() => {
    const official = buildOfficialStandardsCatalog(activeStudy?.programmingConfig?.preferredSource || 'cneru_1995');
    return mergeReferentiel(official, customNorms);
  }, [activeStudy?.programmingConfig?.preferredSource, customNorms]);
  const customNormIds = useMemo(() => new Set(customNorms.map((n) => n.id)), [customNorms]);

  // Only computed when a view that needs it is visible (the EPIC pipeline is expensive).
  const needsSnapshot = SNAPSHOT_TABS.has(activeTab);
  const activeUrbanSnapshot = useMemo(() => {
    if (!activeStudy || !needsSnapshot) return null;
    try {
      return computeUnifiedUrbanProjectSnapshot({
        study: activeStudy,
        facilities,
        gisLayers,
        parcels,
        mergedNorms,
        settings,
        language,
        savedEpicWorkspace: activeEpicWorkspace,
      });
    } catch (err) {
      console.error('Snapshot computation failed', err);
      return null;
    }
  }, [needsSnapshot, activeStudy, facilities, gisLayers, parcels, mergedNorms, settings, language, activeEpicWorkspace]);

  const enabledModules = useMemo(() => new Set(resolveEnabledModules(activeStudy)), [activeStudy]);

  const notifications = useMemo(
    () =>
      buildNotifications({
        today: new Date().toISOString().slice(0, 10),
        invoices,
        equipment,
        missions,
        events,
        issues: siteIssues,
        tasks: constructionTasks,
        language,
      }),
    [invoices, equipment, missions, events, siteIssues, constructionTasks, language]
  );

  // ---------------- Study / project lifecycle ----------------
  const handleSaveUrbanStudy = (study: UrbanStudy) =>
    withToast(async () => {
      const stamped = { ...study, lastOpenedAt: study.lastOpenedAt || new Date().toISOString(), updatedAt: new Date().toISOString().slice(0, 10) };
      await db.urbanStudies.put(stamped);
      setUrbanStudies(await db.urbanStudies.toArray());
    }, savedLabel);

  const handleDeleteStudy = (id: string) =>
    withToast(async () => {
      await deleteStudyWorkspace(id);
      await loadDatabaseData();
      if (selectedStudyId === id) {
        const next = (await db.urbanStudies.toArray()).find((s) => !s.isExample);
        handleSelectStudyId(next?.id || '');
      }
    }, deletedLabel);

  const handleDeleteProject = async (id: string) => {
    try {
      await deleteProjectSafely(id);
      await projectsCrud.refresh();
      pushToast(deletedLabel, 'success');
    } catch (err) {
      if (err instanceof ProjectHasDependenciesError) {
        const parts = Object.entries(err.report.counts)
          .filter(([, n]) => n > 0)
          .map(([k, n]) => `${k}: ${n}`)
          .join(', ');
        pushToast(
          msg(
            language,
            `لا يمكن حذف المشروع لوجود سجلات مرتبطة (${parts}). أرشفه بدلاً من ذلك.`,
            `Suppression impossible : enregistrements liés (${parts}). Archivez-le plutôt.`,
            `Cannot delete: dependent records exist (${parts}). Archive it instead.`
          ),
          'error'
        );
      } else {
        pushToast(errLabel, 'error');
      }
      throw err;
    }
  };

  const handleCreateNewProject = (input: CreateEmptyProjectInput) =>
    withToast(async () => {
      const { project, study, epicWorkspace } = createEmptyProjectWorkspace(input);
      await db.transaction('rw', [db.projects, db.urbanStudies, db.epicWorkspaces], async () => {
        if (project) await db.projects.put(project);
        await db.urbanStudies.put(study);
        await db.epicWorkspaces.put(epicWorkspace);
      });
      setProjects(await db.projects.toArray());
      setUrbanStudies(await db.urbanStudies.toArray());
      setEpicWorkspaces(await db.epicWorkspaces.toArray());
      await handleSelectStudyId(study.id);
      setActiveTab('studies');
    }, msg(language, 'تم إنشاء المشروع.', 'Projet créé.', 'Project created.'));

  const handleLoadExampleProject = () =>
    withToast(async () => {
      const exStudyId = await loadExampleProjectIntoDb();
      await loadDatabaseData();
      await handleSelectStudyId(exStudyId);
    }, msg(language, 'تم تحميل المثال التعليمي.', 'Exemple chargé.', 'Example loaded.'));

  const handleOpenProjectLauncher = useCallback((tab: ProjectLauncherTab) => {
    setProjectLauncherTab(tab);
    setIsProjectLauncherOpen(true);
  }, []);

  const handleEnableModule = (m: StudyModuleId) => {
    if (!activeStudy) return;
    const current = resolveEnabledModules(activeStudy);
    if (current.includes(m)) return;
    handleSaveUrbanStudy({ ...activeStudy, enabledModules: [...current, m] });
  };

  const handleSaveEpicWorkspace = useCallback(async (ws: SavedEpicWorkspace) => {
    await db.epicWorkspaces.put(ws);
    setEpicWorkspaces(await db.epicWorkspaces.toArray());
  }, []);

  const handleSaveEpicHandoff = (handoff: EpicToProgrammingHandoff) =>
    withToast(async () => {
      await db.epicHandoffs.put(handoff);
      setEpicHandoffs(await db.epicHandoffs.toArray());
    }, msg(language, 'أُرسل التشخيص إلى البرمجة.', 'Diagnostic envoyé à la programmation.', 'Diagnosis sent to programming.'));

  const handleSaveCustomNorm = (entry: StandardNormEntry, audit: AuditLogEntry) =>
    withToast(async () => {
      await db.customNorms.put(entry);
      await db.auditLogs.put(audit);
      setCustomNorms(await db.customNorms.toArray());
      setAuditLogs(byDateDesc<AuditLogEntry>('date')(await db.auditLogs.toArray()));
    }, savedLabel);

  const handleDeleteCustomNorm = (id: string, audit: AuditLogEntry) =>
    withToast(async () => {
      await db.customNorms.delete(id);
      await db.auditLogs.put(audit);
      setCustomNorms(await db.customNorms.toArray());
      setAuditLogs(byDateDesc<AuditLogEntry>('date')(await db.auditLogs.toArray()));
    }, deletedLabel);

  const handleSaveSettings = (newSettings: OfficeSettings) =>
    withToast(async () => {
      await db.settings.put({ id: 'default', ...newSettings });
      setSettings(newSettings);
      setIsSettingsOpen(false);
    }, savedLabel);

  const bumpNonce = (key: string) => setCreateNonces((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));

  const handleQuickAction = (action: QuickAction | string) => {
    if (action === 'new_parcel' || action === 'parcel') setIsQuickParcelModalOpen(true);
    else if (action === 'new_project' || action === 'project') handleOpenProjectLauncher('new');
    else if (action === 'new_client' || action === 'client') {
      setActiveTab('clients');
      setTimeout(() => bumpNonce('client'), 40);
    } else if (action === 'new_mission' || action === 'mission') {
      setActiveTab('missions');
      setTimeout(() => bumpNonce('mission'), 40);
    } else if (action === 'new_quote' || action === 'quote') {
      setActiveTab('factures');
      setBillingViewMode('billing');
      setTimeout(() => bumpNonce('quote'), 40);
    }
  };

  const handleNavSelect = (tab: AppTab) => {
    if (tab === 'settings') setIsSettingsOpen(true);
    else setActiveTab(tab);
  };

  if (isLoading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-slate-50 gap-4">
        <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <div className="text-sm font-bold text-slate-800">{tr(language, SHELL_TEXT.loading)}</div>
      </div>
    );
  }

  const isRtl = language === 'ar';
  const requiredModule = TAB_TO_MODULE[activeTab];
  const projectScoped = activeTab === 'studies' || requiredModule !== undefined;

  const studyFilter = <T extends { studyId?: string; projectId?: string }>(rows: T[]) =>
    rows.filter((r) => (activeStudy && r.studyId === activeStudy.id) || (!r.studyId && activeProjectId && r.projectId === activeProjectId));

  const renderProjectModule = () => {
    if (!activeStudy) return null;
    switch (activeTab) {
      case 'studies':
        return (
          <StudiesView
            project={activeProject}
            studies={urbanStudies.filter((s) => s.projectId && s.projectId === activeStudy.projectId)}
            activeStudy={activeStudy}
            clients={clients}
            language={language}
            onSaveStudy={handleSaveUrbanStudy}
            onSaveProject={projectsCrud.save}
            onSelectStudyId={handleSelectStudyId}
            onAddStudy={() => handleOpenProjectLauncher('new')}
            onDeleteStudy={handleDeleteStudy}
          />
        );
      case 'epic_analysis':
        return (
          <EpicWorkspaceView
            activeStudy={activeStudy}
            studies={urbanStudies}
            gisLayers={gisLayers}
            language={language}
            lastHandoff={activeEpicHandoff}
            savedWorkspace={activeEpicWorkspace}
            onSaveWorkspace={handleSaveEpicWorkspace}
            onOpenProjectLauncher={handleOpenProjectLauncher}
            onSendToProgramming={handleSaveEpicHandoff}
            onNavigate={setActiveTab}
            onSaveStudy={handleSaveUrbanStudy}
            onSelectStudyId={handleSelectStudyId}
            onSaveLayer={layersCrud.save}
            onDeleteLayer={layersCrud.remove}
          />
        );
      case 'diagnosis':
        return (
          <DiagnosisView
            study={activeStudy}
            snapshot={activeUrbanSnapshot}
            workspace={activeEpicWorkspace}
            language={language}
            onNavigate={setActiveTab}
          />
        );
      case 'programming':
        return (
          <FacilitiesProgrammingView
            facilities={facilities}
            studies={urbanStudies}
            selectedStudyId={activeStudy.id}
            onSelectStudyId={handleSelectStudyId}
            urbanDiagnosis={activeUrbanSnapshot?.urbanDiagnosis}
            dataLayer={activeUrbanSnapshot?.dataLayer}
            epicAnalysis={activeUrbanSnapshot?.epicAnalysis}
            epicHandoff={activeEpicHandoff}
            mergedNorms={mergedNorms}
            onOpenEpicAnalysis={() => setActiveTab('epic_analysis')}
            language={language}
            globalSearch={globalSearch}
            quickCreateNonce={createNonces.facility || 0}
            onSaveFacility={facilitiesCrud.save}
            onDeleteFacility={facilitiesCrud.remove}
            onSaveStudy={handleSaveUrbanStudy}
          />
        );
      case 'urban_dss':
        return (
          <UrbanEngineeringDssView
            studies={urbanStudies}
            selectedStudyId={activeStudy.id}
            onSelectStudyId={handleSelectStudyId}
            facilities={facilities}
            gisLayers={gisLayers}
            parcels={parcels}
            mergedNorms={mergedNorms}
            settings={settings}
            language={language}
            snapshot={activeUrbanSnapshot}
            onSaveStudy={handleSaveUrbanStudy}
          />
        );
      case 'site_suitability':
        return <SiteSuitabilityView study={activeStudy} workspace={activeEpicWorkspace} snapshot={activeUrbanSnapshot} gisLayers={gisLayers} language={language} />;
      case 'topography':
        return (
          <TopographyView
            project={activeProject}
            study={activeStudy}
            projects={projects}
            missions={missions}
            sessions={gnssSessions}
            parcels={parcels}
            savedTerrainAnalyses={terrainAnalyses}
            settings={settings}
            language={language}
            onSaveSession={gnssCrud.save}
            onDeleteSession={gnssCrud.remove}
            onSaveParcel={parcelsCrud.save}
            onSaveTerrainAnalysis={terrainAnalysesCrud.save}
            onSaveTerrainModel={(m) => terrainModelsCrud.save({ ...m, projectId: m.projectId || activeProjectId, studyId: m.studyId || activeStudy.id })}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
        );
      case 'vrd':
        return (
          <VrdView
            projectId={activeProjectId}
            study={activeStudy}
            networks={studyFilter(vrdNetworks)}
            boqItems={studyFilter(quantityItems)}
            language={language}
            onSaveNetwork={vrdCrud.save}
            onDeleteNetwork={vrdCrud.remove}
            onSaveBoqItems={quantitiesCrud.saveMany}
            onNavigate={setActiveTab}
          />
        );
      case 'quantities':
        return (
          <QuantitiesCostView
            items={studyFilter(quantityItems)}
            projectId={activeProjectId}
            studyId={activeStudy.id}
            projectTitle={activeProject?.title || activeStudy.title}
            settings={settings}
            language={language}
            globalSearch={globalSearch}
            quickCreateNonce={createNonces.quantity || 0}
            onSaveItem={quantitiesCrud.save}
            onSaveItems={quantitiesCrud.saveMany}
            onDeleteItem={quantitiesCrud.remove}
          />
        );
      case 'construction':
        return (
          <ConstructionView
            projectId={activeProjectId}
            projectTitle={activeProject?.title || activeStudy.title}
            study={activeStudy}
            tasks={constructionTasks.filter((t) => t.projectId === activeProjectId)}
            reports={dailyReports.filter((r) => r.projectId === activeProjectId)}
            issues={siteIssues.filter((i) => i.projectId === activeProjectId)}
            settingsRecord={constructionSettings.find((c) => c.projectId === activeProjectId) || null}
            boqItems={quantityItems.filter((q) => q.projectId === activeProjectId)}
            documents={documents.filter((d) => d.projectId === activeProjectId)}
            clients={clients}
            staff={staff}
            equipment={equipment}
            officeSettings={settings}
            language={language}
            onSaveTask={tasksCrud.save}
            onSaveTasks={tasksCrud.saveMany}
            onDeleteTask={tasksCrud.remove}
            onSaveReport={dailyCrud.save}
            onDeleteReport={dailyCrud.remove}
            onSaveIssue={issuesCrud.save}
            onDeleteIssue={issuesCrud.remove}
            onSaveSettings={cSettingsCrud.save}
            onSaveBoqItems={quantitiesCrud.saveMany}
          />
        );
      case 'drone':
        return (
          <DroneView
            projectId={activeProjectId}
            study={activeStudy}
            missions={droneMissions.filter((m) => m.projectId === activeProjectId)}
            terrainModels={terrainModels.filter((m) => m.projectId === activeProjectId)}
            language={language}
            onSaveMission={droneCrud.save}
            onSaveMissionSilent={droneCrud.saveSilent}
            onDeleteMission={droneCrud.remove}
            onDocumentsChanged={documentsCrud.refresh}
            onDeleteTerrainModel={terrainModelsCrud.remove}
          />
        );
      case 'digital_twin':
        return (
          <DigitalTwinView
            study={activeStudy}
            project={activeProject}
            workspace={activeEpicWorkspace}
            gisLayers={gisLayers.filter((l) => l.studyId === activeStudy.id)}
            terrainAnalyses={terrainAnalyses.filter((t) => t.projectId === activeProjectId)}
            gnssSessions={gnssSessions.filter((g) => g.projectId === activeProjectId)}
            droneMissions={droneMissions.filter((m) => m.projectId === activeProjectId)}
            tasks={constructionTasks.filter((t) => t.projectId === activeProjectId)}
            settingsRecord={constructionSettings.find((c) => c.projectId === activeProjectId) || null}
            boqItems={quantityItems.filter((q) => q.projectId === activeProjectId)}
            designScenarios={designScenarios.filter((d) => d.studyId === activeStudy.id)}
            vrdNetworks={studyFilter(vrdNetworks)}
            language={language}
          />
        );
      case 'ai_design':
        return (
          <AiDesignView
            study={activeStudy}
            projectId={activeProjectId}
            workspace={activeEpicWorkspace}
            snapshot={activeUrbanSnapshot}
            scenarios={designScenarios.filter((d) => d.studyId === activeStudy.id)}
            language={language}
            onSaveScenario={designCrud.save}
            onDeleteScenario={designCrud.remove}
          />
        );
      case 'parcelles':
        return (
          <ParcelsView
            parcels={parcels.filter((p) => !activeProjectId || p.projectId === activeProjectId)}
            projects={projects}
            language={language}
            globalSearch={globalSearch}
            quickCreateNonce={createNonces.parcel || 0}
            onSaveParcel={parcelsCrud.save}
            onDeleteParcel={parcelsCrud.remove}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className={`min-h-screen bg-slate-50/70 text-slate-900 flex ${isRtl ? 'font-arabic' : 'font-sans'}`}>
      <Sidebar activeTab={activeTab} onSelectTab={handleNavSelect} settings={settings} activeStudy={activeStudy} language={language} />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <TopBar
          activeTab={activeTab}
          onSearchGlobal={setGlobalSearch}
          onQuickAction={handleQuickAction}
          language={language}
          onSelectLanguage={setLanguage}
          activeStudy={activeStudy}
          activeProject={activeProject}
          studies={urbanStudies}
          onSelectStudyId={handleSelectStudyId}
          onOpenLauncher={handleOpenProjectLauncher}
          notifications={notifications}
          onNavigate={setActiveTab}
        />

        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="max-w-7xl mx-auto">
            {projectScoped ? (
              <ModuleGate
                language={language}
                hasStudy={Boolean(activeStudy)}
                module={requiredModule}
                enabled={requiredModule ? enabledModules.has(requiredModule) : true}
                onOpenLauncher={handleOpenProjectLauncher}
                onEnableModule={handleEnableModule}
              >
                {renderProjectModule()}
              </ModuleGate>
            ) : null}

            {activeTab === 'dashboard' && (
              <DashboardView
                clients={clients}
                projects={projects}
                missions={missions}
                parcels={parcels}
                invoices={invoices}
                expenses={expenses}
                settings={settings}
                urbanSnapshot={activeStudy && studyRequiresInput(activeStudy, 'urban_programming') ? activeUrbanSnapshot : null}
                language={language}
                onNavigate={setActiveTab}
                onQuickNew={handleQuickAction}
              />
            )}

            {activeTab === 'projects' && (
              <ProjectsView
                projects={projects}
                clients={clients}
                parcels={parcels}
                missions={missions}
                studies={urbanStudies}
                currency={settings.currency}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.project || 0}
                onSaveProject={projectsCrud.save}
                onDeleteProject={handleDeleteProject}
                onOpenStudy={(id) => {
                  handleSelectStudyId(id);
                  setActiveTab('studies');
                }}
                onNewProject={() => handleOpenProjectLauncher('new')}
              />
            )}

            {activeTab === 'clients' && (
              <ClientsView
                clients={clients}
                projects={projects}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.client || 0}
                onSaveClient={clientsCrud.save}
                onDeleteClient={clientsCrud.remove}
              />
            )}

            {activeTab === 'referentiel' && (
              <ReferentielManagerView
                norms={mergedNorms}
                customNormIds={customNormIds}
                auditLogs={auditLogs}
                activeStudyId={selectedStudyId}
                language={language}
                onSaveCustomNorm={handleSaveCustomNorm}
                onDeleteCustomNorm={handleDeleteCustomNorm}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentCenterView
                documents={documents}
                projects={projects}
                activeProjectId={activeProjectId}
                activeStudyId={activeStudy?.id}
                language={language}
                globalSearch={globalSearch}
                onSaveDocument={documentsCrud.save}
                onDeleteDocument={documentsCrud.remove}
                onRefresh={documentsCrud.refresh}
              />
            )}

            {activeTab === 'personnel' && (
              <StaffEquipmentView
                staff={staff}
                equipment={equipment}
                language={language}
                globalSearch={globalSearch}
                onSaveStaff={staffCrud.save}
                onDeleteStaff={staffCrud.remove}
                onSaveEquipment={equipmentCrud.save}
                onDeleteEquipment={equipmentCrud.remove}
              />
            )}

            {activeTab === 'factures' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 w-fit">
                  {(['billing', 'expenses'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBillingViewMode(m)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold ${billingViewMode === m ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                    >
                      {m === 'billing'
                        ? msg(language, 'العروض والفواتير', 'Devis & factures', 'Quotes & invoices')
                        : msg(language, 'المصاريف', 'Dépenses', 'Expenses')}
                    </button>
                  ))}
                </div>
                {billingViewMode === 'billing' ? (
                  <BillingView
                    quotes={quotes}
                    invoices={invoices}
                    clients={clients}
                    projects={projects}
                    settings={settings}
                    language={language}
                    globalSearch={globalSearch}
                    quickCreateNonce={createNonces.quote || 0}
                    onSaveQuote={quotesCrud.save}
                    onDeleteQuote={quotesCrud.remove}
                    onSaveInvoice={invoicesCrud.save}
                    onDeleteInvoice={invoicesCrud.remove}
                  />
                ) : (
                  <ExpensesView
                    expenses={expenses}
                    projects={projects}
                    settings={settings}
                    language={language}
                    globalSearch={globalSearch}
                    quickCreateNonce={createNonces.expense || 0}
                    onSaveExpense={expensesCrud.save}
                    onDeleteExpense={expensesCrud.remove}
                  />
                )}
              </div>
            )}

            {activeTab === 'missions' && (
              <MissionsView
                missions={missions}
                projects={projects}
                staff={staff}
                equipment={equipment}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.mission || 0}
                onSaveMission={missionsCrud.save}
                onDeleteMission={missionsCrud.remove}
              />
            )}

            {activeTab === 'planning' && (
              <PlanningView
                events={events}
                projects={projects}
                staff={staff}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.event || 0}
                onSaveEvent={eventsCrud.save}
                onDeleteEvent={eventsCrud.remove}
              />
            )}
          </div>
        </main>
      </div>

      {isSettingsOpen && (
        <SettingsModal
          settings={settings}
          language={language}
          onSaveSettings={handleSaveSettings}
          onClose={() => setIsSettingsOpen(false)}
          onReloadData={loadDatabaseData}
        />
      )}

      <ProjectLauncherModal
        isOpen={isProjectLauncherOpen}
        initialTab={projectLauncherTab}
        studies={urbanStudies}
        projects={projects}
        clients={clients}
        epicWorkspaces={epicWorkspaces}
        activeStudyId={selectedStudyId}
        language={language}
        onClose={() => setIsProjectLauncherOpen(false)}
        onCreateNewProject={handleCreateNewProject}
        onOpenProject={handleSelectStudyId}
        onDeleteStudy={handleDeleteStudy}
        onLoadExampleProject={handleLoadExampleProject}
      />

      {isQuickParcelModalOpen && (
        <ParcelFormModal
          projects={projects}
          language={language}
          onSave={async (p) => {
            await parcelsCrud.save(p);
            setIsQuickParcelModalOpen(false);
          }}
          onClose={() => setIsQuickParcelModalOpen(false)}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} isRtl={isRtl} />
    </div>
  );
}
