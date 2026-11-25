/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  db,
  defaultSettings,
  initializeOfficeSettingsOnly,
  loadExampleProjectIntoDb,
  deleteProjectWorkspace,
} from './db/database.ts';
import {
  createEmptyProjectWorkspace,
  CreateEmptyProjectInput,
} from './data/exampleProjectData.ts';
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
  TechnicalReport,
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
} from './types/index.ts';
import { Language } from './i18n/translations.ts';
import { msg } from './utils/validation.ts';
import {
  buildOfficialStandardsCatalog,
  mergeReferentiel,
  computeUnifiedUrbanProjectSnapshot,
} from './utils/urbanEngine/index.ts';
import { Sidebar, NavTab } from './components/layout/Sidebar.tsx';
import { TopBar } from './components/layout/TopBar.tsx';
import { ProjectWorkspaceBar } from './components/layout/ProjectWorkspaceBar.tsx';
import { ProjectLauncherModal, ProjectLauncherTab } from './components/modules/ProjectLauncherModal.tsx';
import { ToastContainer, ToastMessage } from './components/ui/Toast.tsx';
import { DashboardView } from './components/modules/DashboardView.tsx';
import { ParcelsView } from './components/modules/ParcelsView.tsx';
import { TopoCalculationsView } from './components/modules/TopoCalculationsView.tsx';
import { ClientsView } from './components/modules/ClientsView.tsx';
import { ProjectsView } from './components/modules/ProjectsView.tsx';
import { MissionsView } from './components/modules/MissionsView.tsx';
import { StaffEquipmentView } from './components/modules/StaffEquipmentView.tsx';
import { BillingView } from './components/modules/BillingView.tsx';
import { ExpensesView } from './components/modules/ExpensesView.tsx';
import { ArchiveView } from './components/modules/ArchiveView.tsx';
import { PlanningView } from './components/modules/PlanningView.tsx';
import { SettingsModal } from './components/modules/SettingsModal.tsx';
import { ParcelFormModal } from './components/gis/ParcelFormModal.tsx';
import { UrbanStudiesView } from './components/modules/UrbanStudiesView.tsx';
import { UrbanGisView } from './components/modules/UrbanGisView.tsx';
import { FacilitiesProgrammingView } from './components/modules/FacilitiesProgrammingView.tsx';
import { QuantitiesCostView } from './components/modules/QuantitiesCostView.tsx';
import { TerrainDroneView } from './components/modules/TerrainDroneView.tsx';
import { ReferentielManagerView } from './components/modules/ReferentielManagerView.tsx';
import { UrbanEngineeringDssView } from './components/modules/UrbanEngineeringDssView.tsx';
import { EpicUrbanAnalysisView } from './components/modules/EpicUrbanAnalysisView.tsx';
import { GnssRtkView } from './components/modules/GnssRtkView.tsx';

const ACTIVE_STUDY_STORAGE_KEY = 'urbanplan_active_study_id';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('urban_studies');
  const [language, setLanguage] = useState<Language>('ar');
  const [isLoading, setIsLoading] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isQuickParcelModalOpen, setIsQuickParcelModalOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  // Quick-create nonces per module so TopBar "+ جديد" & Dashboard shortcuts open forms reliably
  const [createNonces, setCreateNonces] = useState<Record<string, number>>({});

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => {
      const filtered = prev.filter((t) => t.text !== text);
      return [...filtered.slice(-1), { id, text, type }];
    });
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Database Data States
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
  const [reports, setReports] = useState<TechnicalReport[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);

  // Urban Planning & GIS States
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
  const [isProjectLauncherOpen, setIsProjectLauncherOpen] = useState(false);
  const [projectLauncherTab, setProjectLauncherTab] = useState<ProjectLauncherTab>('open');

  // Sub-view toggles
  const [studiesViewMode, setStudiesViewMode] = useState<'urban' | 'cadastral'>('urban');
  const [billingViewMode, setBillingViewMode] = useState<'billing' | 'expenses'>('billing');

  // Sync sub-tab when switching sidebar links directly
  useEffect(() => {
    if (activeTab === 'dossiers') setStudiesViewMode('cadastral');
    if (activeTab === 'urban_studies') setStudiesViewMode('urban');
    if (activeTab === 'depenses') setBillingViewMode('expenses');
    if (activeTab === 'factures') setBillingViewMode('billing');
  }, [activeTab]);

  // Load all data from IndexedDB (Project-Independent: never auto-loads demo project)
  const loadDatabaseData = useCallback(async () => {
    try {
      await initializeOfficeSettingsOnly();

      const storedSettings = await db.settings.get('default');
      if (storedSettings) {
        if (storedSettings.officeName && storedSettings.officeName.includes('مخبر')) {
          const upgradedSettings: OfficeSettings = {
            ...storedSettings,
            officeName: defaultSettings.officeName,
            subTitle: defaultSettings.subTitle,
          };
          await db.settings.put({ id: 'default', ...upgradedSettings } as any);
          setSettings(upgradedSettings);
        } else {
          setSettings(storedSettings);
        }
      }

      const [
        allParcels,
        allClients,
        allProjects,
        allMissions,
        allStaff,
        allEquipment,
        allQuotes,
        allInvoices,
        allExpenses,
        allReports,
        allEvents,
        allStudies,
        allLayers,
        allFacilities,
        allQuantities,
        allTerrain,
        allCustomNorms,
        allAuditLogs,
        allGnssSessions,
        allEpicHandoffs,
        allTerrainAnalyses,
        allEpicWorkspaces,
      ] = await Promise.all([
        db.parcels.toArray(),
        db.clients.toArray(),
        db.projects.toArray(),
        db.missions.toArray(),
        db.staff.toArray(),
        db.equipment.toArray(),
        db.quotes.toArray(),
        db.invoices.toArray(),
        db.expenses.toArray(),
        db.reports.toArray(),
        db.events.toArray(),
        db.urbanStudies.toArray(),
        db.gisLayers.toArray(),
        db.facilities.toArray(),
        db.quantityItems.toArray(),
        db.terrainModels.toArray(),
        db.customNorms.toArray(),
        db.auditLogs.toArray(),
        db.gnssSessions.toArray(),
        db.epicHandoffs.toArray(),
        db.terrainAnalyses.toArray(),
        db.epicWorkspaces.toArray(),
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
      setReports(allReports);
      setEvents(allEvents);
      setUrbanStudies(allStudies);

      let storedStudyId = '';
      try {
        storedStudyId = localStorage.getItem(ACTIVE_STUDY_STORAGE_KEY) || '';
      } catch {
        storedStudyId = '';
      }

      setSelectedStudyId((prev) => {
        if (storedStudyId && allStudies.some((s) => s.id === storedStudyId)) {
          return storedStudyId;
        }
        if (prev && allStudies.some((s) => s.id === prev)) {
          return prev;
        }
        return allStudies[0]?.id || '';
      });

      setGisLayers(allLayers);
      setFacilities(allFacilities);
      setQuantityItems(allQuantities);
      setTerrainModels(allTerrain);
      setCustomNorms(allCustomNorms);
      setAuditLogs(allAuditLogs.sort((a, b) => b.date.localeCompare(a.date)));
      setGnssSessions(allGnssSessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setEpicHandoffs(allEpicHandoffs);
      setTerrainAnalyses(allTerrainAnalyses.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setEpicWorkspaces(allEpicWorkspaces);
    } catch (err) {
      console.error('Failed to load from Dexie IndexedDB:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDatabaseData();
  }, [loadDatabaseData]);

  // Safe DB wrapper helper with toast feedback
  const withToast = async <T,>(
    fn: () => Promise<T>,
    savedMsg: string,
    errorMsg: string
  ): Promise<T> => {
    try {
      const res = await fn();
      pushToast(savedMsg, 'success');
      return res;
    } catch (err) {
      pushToast(errorMsg, 'error');
      throw err;
    }
  };

  const savedLabel = msg(language, 'تم الحفظ بنجاح في قاعدة البيانات.', 'Enregistré avec succès.', 'Saved successfully.');
  const deletedLabel = msg(language, 'تم الحذف بنجاح.', 'Supprimé avec succès.', 'Deleted successfully.');
  const errLabel = msg(language, 'حدث خطأ أثناء العملية.', "Erreur lors de l'opération.", 'Operation failed.');

  // CRUD Handlers
  const handleSaveParcel = (parcel: Parcel) =>
    withToast(async () => {
      await db.parcels.put(parcel);
      setParcels(await db.parcels.toArray());
    }, savedLabel, errLabel);

  const handleDeleteParcel = (id: string) =>
    withToast(async () => {
      await db.parcels.delete(id);
      setParcels(await db.parcels.toArray());
    }, deletedLabel, errLabel);

  const handleSaveClient = (client: Client) =>
    withToast(async () => {
      await db.clients.put(client);
      setClients(await db.clients.toArray());
    }, savedLabel, errLabel);

  const handleDeleteClient = (id: string) =>
    withToast(async () => {
      await db.clients.delete(id);
      setClients(await db.clients.toArray());
    }, deletedLabel, errLabel);

  const handleSaveProject = (project: Project) =>
    withToast(async () => {
      await db.projects.put(project);
      setProjects(await db.projects.toArray());
    }, savedLabel, errLabel);

  const handleDeleteProject = (id: string) =>
    withToast(async () => {
      await db.projects.delete(id);
      setProjects(await db.projects.toArray());
    }, deletedLabel, errLabel);

  const handleSaveMission = (mission: SurveyMission) =>
    withToast(async () => {
      await db.missions.put(mission);
      setMissions(await db.missions.toArray());
    }, savedLabel, errLabel);

  const handleDeleteMission = (id: string) =>
    withToast(async () => {
      await db.missions.delete(id);
      setMissions(await db.missions.toArray());
    }, deletedLabel, errLabel);

  const handleSaveStaff = (st: Staff) =>
    withToast(async () => {
      await db.staff.put(st);
      setStaff(await db.staff.toArray());
    }, savedLabel, errLabel);

  const handleDeleteStaff = (id: string) =>
    withToast(async () => {
      await db.staff.delete(id);
      setStaff(await db.staff.toArray());
    }, deletedLabel, errLabel);

  const handleSaveEquipment = (eq: Equipment) =>
    withToast(async () => {
      await db.equipment.put(eq);
      setEquipment(await db.equipment.toArray());
    }, savedLabel, errLabel);

  const handleDeleteEquipment = (id: string) =>
    withToast(async () => {
      await db.equipment.delete(id);
      setEquipment(await db.equipment.toArray());
    }, deletedLabel, errLabel);

  const handleSaveQuote = (quote: Quote) =>
    withToast(async () => {
      await db.quotes.put(quote);
      setQuotes(await db.quotes.toArray());
    }, savedLabel, errLabel);

  const handleDeleteQuote = (id: string) =>
    withToast(async () => {
      await db.quotes.delete(id);
      setQuotes(await db.quotes.toArray());
    }, deletedLabel, errLabel);

  const handleSaveInvoice = (invoice: Invoice) =>
    withToast(async () => {
      await db.invoices.put(invoice);
      setInvoices(await db.invoices.toArray());
    }, savedLabel, errLabel);

  const handleDeleteInvoice = (id: string) =>
    withToast(async () => {
      await db.invoices.delete(id);
      setInvoices(await db.invoices.toArray());
    }, deletedLabel, errLabel);

  const handleSaveExpense = (expense: Expense) =>
    withToast(async () => {
      await db.expenses.put(expense);
      setExpenses(await db.expenses.toArray());
    }, savedLabel, errLabel);

  const handleDeleteExpense = (id: string) =>
    withToast(async () => {
      await db.expenses.delete(id);
      setExpenses(await db.expenses.toArray());
    }, deletedLabel, errLabel);

  const handleSaveReport = (report: TechnicalReport) =>
    withToast(async () => {
      await db.reports.put(report);
      setReports(await db.reports.toArray());
    }, savedLabel, errLabel);

  const handleDeleteReport = (id: string) =>
    withToast(async () => {
      await db.reports.delete(id);
      setReports(await db.reports.toArray());
    }, deletedLabel, errLabel);

  const handleSaveEvent = (event: CalendarEvent) =>
    withToast(async () => {
      await db.events.put(event);
      setEvents(await db.events.toArray());
    }, savedLabel, errLabel);

  const handleDeleteEvent = (id: string) =>
    withToast(async () => {
      await db.events.delete(id);
      setEvents(await db.events.toArray());
    }, deletedLabel, errLabel);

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
      // Ignore storage errors
    }
  }, []);

  const handleSaveUrbanStudy = (study: UrbanStudy) =>
    withToast(async () => {
      const stamped = { ...study, lastOpenedAt: study.lastOpenedAt || new Date().toISOString() };
      await db.urbanStudies.put(stamped);
      setUrbanStudies(await db.urbanStudies.toArray());
      handleSelectStudyId(stamped.id);
    }, savedLabel, errLabel);

  const handleDeleteUrbanStudy = (id: string) =>
    withToast(async () => {
      const target = urbanStudies.find((s) => s.id === id);
      await deleteProjectWorkspace(id, target?.projectId);
      const [studiesArr, projectsArr, layersArr, facArr, qtyArr, wsArr, handoffArr] = await Promise.all([
        db.urbanStudies.toArray(),
        db.projects.toArray(),
        db.gisLayers.toArray(),
        db.facilities.toArray(),
        db.quantityItems.toArray(),
        db.epicWorkspaces.toArray(),
        db.epicHandoffs.toArray(),
      ]);
      setUrbanStudies(studiesArr);
      setProjects(projectsArr);
      setGisLayers(layersArr);
      setFacilities(facArr);
      setQuantityItems(qtyArr);
      setEpicWorkspaces(wsArr);
      setEpicHandoffs(handoffArr);
      if (selectedStudyId === id) {
        handleSelectStudyId(studiesArr[0]?.id || '');
      }
    }, deletedLabel, errLabel);

  const handleSaveEpicWorkspace = useCallback(async (ws: SavedEpicWorkspace) => {
    await db.epicWorkspaces.put(ws);
    setEpicWorkspaces(await db.epicWorkspaces.toArray());
  }, []);

  const handleCreateNewProject = (input: CreateEmptyProjectInput) =>
    withToast(async () => {
      const { project, study, epicWorkspace } = createEmptyProjectWorkspace(input);
      await db.transaction('rw', [db.projects, db.urbanStudies, db.epicWorkspaces], async () => {
        await db.projects.put(project);
        await db.urbanStudies.put(study);
        await db.epicWorkspaces.put(epicWorkspace);
      });
      const [projectsArr, studiesArr, wsArr] = await Promise.all([
        db.projects.toArray(),
        db.urbanStudies.toArray(),
        db.epicWorkspaces.toArray(),
      ]);
      setProjects(projectsArr);
      setUrbanStudies(studiesArr);
      setEpicWorkspaces(wsArr);
      await handleSelectStudyId(study.id);
    }, msg(language, 'تم إنشاء مشروع جديد فارغ بنجاح.', 'Nouveau projet vide créé.', 'New empty project created.'), errLabel);

  const handleLoadExampleProject = () =>
    withToast(async () => {
      const exStudyId = await loadExampleProjectIntoDb();
      try {
        localStorage.setItem(ACTIVE_STUDY_STORAGE_KEY, exStudyId);
      } catch {
        // ignore
      }
      await loadDatabaseData();
      setSelectedStudyId(exStudyId);
    }, msg(language, 'تم تحميل المشروع التجريبي الاختياري.', 'Projet exemple chargé.', 'Example project loaded.'), errLabel);

  const handleOpenProjectLauncher = useCallback((tab: ProjectLauncherTab) => {
    setProjectLauncherTab(tab);
    setIsProjectLauncherOpen(true);
  }, []);

  const handleSaveGisLayer = (layer: GisLayer) =>
    withToast(async () => {
      await db.gisLayers.put(layer);
      setGisLayers(await db.gisLayers.toArray());
    }, savedLabel, errLabel);

  const handleDeleteGisLayer = (id: string) =>
    withToast(async () => {
      await db.gisLayers.delete(id);
      setGisLayers(await db.gisLayers.toArray());
    }, deletedLabel, errLabel);

  const handleSaveFacility = (facility: UrbanFacilityItem) =>
    withToast(async () => {
      await db.facilities.put(facility);
      setFacilities(await db.facilities.toArray());
    }, savedLabel, errLabel);

  const handleDeleteFacility = (id: string) =>
    withToast(async () => {
      await db.facilities.delete(id);
      setFacilities(await db.facilities.toArray());
    }, deletedLabel, errLabel);

  const handleSaveQuantityItem = (item: QuantityTakeoffItem) =>
    withToast(async () => {
      await db.quantityItems.put(item);
      setQuantityItems(await db.quantityItems.toArray());
    }, savedLabel, errLabel);

  const handleDeleteQuantityItem = (id: string) =>
    withToast(async () => {
      await db.quantityItems.delete(id);
      setQuantityItems(await db.quantityItems.toArray());
    }, deletedLabel, errLabel);

  const handleSaveTerrainModel = (model: TerrainModelItem) =>
    withToast(async () => {
      await db.terrainModels.put(model);
      setTerrainModels(await db.terrainModels.toArray());
    }, savedLabel, errLabel);

  const handleDeleteTerrainModel = (id: string) =>
    withToast(async () => {
      await db.terrainModels.delete(id);
      setTerrainModels(await db.terrainModels.toArray());
    }, deletedLabel, errLabel);

  const handleSaveSettings = (newSettings: OfficeSettings) =>
    withToast(async () => {
      await db.settings.put({ id: 'default', ...newSettings } as any);
      setSettings(newSettings);
      setIsSettingsOpen(false);
    }, savedLabel, errLabel);

  const handleSaveCustomNorm = (entry: StandardNormEntry, audit: AuditLogEntry) =>
    withToast(async () => {
      await db.customNorms.put(entry);
      await db.auditLogs.put(audit);
      const [normsArr, logsArr] = await Promise.all([
        db.customNorms.toArray(),
        db.auditLogs.toArray(),
      ]);
      setCustomNorms(normsArr);
      setAuditLogs(logsArr.sort((a, b) => b.date.localeCompare(a.date)));
    }, savedLabel, errLabel);

  const handleDeleteCustomNorm = (id: string, audit: AuditLogEntry) =>
    withToast(async () => {
      await db.customNorms.delete(id);
      await db.auditLogs.put(audit);
      const [normsArr, logsArr] = await Promise.all([
        db.customNorms.toArray(),
        db.auditLogs.toArray(),
      ]);
      setCustomNorms(normsArr);
      setAuditLogs(logsArr.sort((a, b) => b.date.localeCompare(a.date)));
    }, deletedLabel, errLabel);

  const handleSaveGnssSession = (session: GnssSession) =>
    withToast(async () => {
      await db.gnssSessions.put(session);
      const arr = await db.gnssSessions.toArray();
      setGnssSessions(arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }, savedLabel, errLabel);

  const handleDeleteGnssSession = (id: string) =>
    withToast(async () => {
      await db.gnssSessions.delete(id);
      const arr = await db.gnssSessions.toArray();
      setGnssSessions(arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }, deletedLabel, errLabel);

  const handleSaveEpicHandoff = (handoff: EpicToProgrammingHandoff) =>
    withToast(async () => {
      await db.epicHandoffs.put(handoff);
      setEpicHandoffs(await db.epicHandoffs.toArray());
    }, msg(language, 'تم إرسال التشخيص العمراني إلى البرمجة العمرانية.', 'Diagnostic envoyé vers Programmation Urbaine.', 'Diagnosis sent to Urban Programming.'), errLabel);

  const handleSaveTerrainAnalysis = (analysis: SavedTerrainAnalysis) =>
    withToast(async () => {
      await db.terrainAnalyses.put(analysis);
      const arr = await db.terrainAnalyses.toArray();
      setTerrainAnalyses(arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }, savedLabel, errLabel);

  const activeStudy = useMemo(
    () => urbanStudies.find((s) => s.id === selectedStudyId) || null,
    [urbanStudies, selectedStudyId]
  );

  const activeEpicWorkspace = useMemo(() => {
    if (!activeStudy) return null;
    return epicWorkspaces.find((w) => w.studyId === activeStudy.id) || null;
  }, [epicWorkspaces, activeStudy]);

  const activeEpicHandoff = useMemo(() => {
    if (!activeStudy) return null;
    return epicHandoffs.find((h) => h.studyId === activeStudy.id) || null;
  }, [epicHandoffs, activeStudy]);

  const mergedNorms = useMemo(() => {
    const official = buildOfficialStandardsCatalog(activeStudy?.programmingConfig?.preferredSource || 'cneru_1995');
    return mergeReferentiel(official, customNorms);
  }, [activeStudy?.programmingConfig?.preferredSource, customNorms]);

  const customNormIds = useMemo(() => new Set(customNorms.map((n) => n.id)), [customNorms]);

  const activeUrbanSnapshot = useMemo(() => {
    if (!activeStudy) return null;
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
  }, [activeStudy, facilities, gisLayers, parcels, mergedNorms, settings, language, activeEpicWorkspace]);

  const bumpNonce = (key: string) =>
    setCreateNonces((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));

  const handleQuickAction = (action: string) => {
    if (action === 'new_parcel' || action === 'parcel') {
      setIsQuickParcelModalOpen(true);
    } else if (action === 'new_project' || action === 'project') {
      setActiveTab('dossiers');
      setStudiesViewMode('cadastral');
      setTimeout(() => bumpNonce('project'), 40);
    } else if (action === 'new_client' || action === 'client') {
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

  const handleNavSelect = (tab: NavTab) => {
    if (tab === 'settings') {
      setIsSettingsOpen(true);
    } else {
      setActiveTab(tab);
    }
  };

  if (isLoading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-slate-50 gap-4">
        <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <div className="text-sm font-bold text-slate-800">
          جاري تشغيل منصة EPIC Lab — مكتب الدراسات التقنية والطوبوغرافية...
        </div>
      </div>
    );
  }

  const isRtl = language === 'ar';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`min-h-screen bg-slate-50/70 text-slate-900 flex ${isRtl ? 'font-arabic' : 'font-sans'}`}
    >
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleNavSelect}
        onOpenSettings={() => setIsSettingsOpen(true)}
        settings={settings}
        parcelsCount={parcels.length}
        language={language}
      />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <TopBar
          activeTab={activeTab}
          onSearchGlobal={setGlobalSearch}
          onQuickAction={handleQuickAction}
          settings={settings}
          language={language}
          onSelectLanguage={setLanguage}
        />

        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="max-w-7xl mx-auto">
            <ProjectWorkspaceBar
              studies={urbanStudies}
              activeStudy={activeStudy}
              gisLayers={gisLayers}
              activeEpicWorkspace={activeEpicWorkspace}
              language={language}
              onSelectStudyId={handleSelectStudyId}
              onOpenLauncher={handleOpenProjectLauncher}
            />

            {activeTab === 'dashboard' && (
              <DashboardView
                clients={clients}
                projects={projects}
                missions={missions}
                parcels={parcels}
                invoices={invoices}
                expenses={expenses}
                settings={settings}
                urbanSnapshot={activeUrbanSnapshot}
                language={language}
                onNavigate={setActiveTab}
                onQuickNew={handleQuickAction}
                onOpenProjectLauncher={handleOpenProjectLauncher}
              />
            )}

            {activeTab === 'clients' && (
              <ClientsView
                clients={clients}
                projects={projects}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.client || 0}
                onSaveClient={handleSaveClient}
                onDeleteClient={handleDeleteClient}
              />
            )}

            {(activeTab === 'urban_studies' || activeTab === 'dossiers') && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs w-fit">
                  <button
                    type="button"
                    onClick={() => setStudiesViewMode('urban')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      studiesViewMode === 'urban'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {msg(language, 'الدراسات ومخططات التهيئة (POS & PDAU)', 'Études Urbaines (POS & PDAU)', 'Urban Studies')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudiesViewMode('cadastral')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      studiesViewMode === 'cadastral'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {msg(language, 'ملفات وقضايا المسح العقاري (Dossiers Cadastre)', 'Dossiers & Projets Topographiques', 'Cadastral Projects')}
                  </button>
                </div>

                {studiesViewMode === 'urban' ? (
                  <UrbanStudiesView
                    studies={urbanStudies}
                    clients={clients}
                    selectedStudyId={selectedStudyId}
                    onSelectStudyId={handleSelectStudyId}
                    language={language}
                    globalSearch={globalSearch}
                    quickCreateNonce={createNonces.urbanStudy || 0}
                    onSaveStudy={handleSaveUrbanStudy}
                    onDeleteStudy={handleDeleteUrbanStudy}
                  />
                ) : (
                  <ProjectsView
                    projects={projects}
                    clients={clients}
                    parcels={parcels}
                    missions={missions}
                    currency={settings.currency}
                    language={language}
                    globalSearch={globalSearch}
                    quickCreateNonce={createNonces.project || 0}
                    onSaveProject={handleSaveProject}
                    onDeleteProject={handleDeleteProject}
                  />
                )}
              </div>
            )}

            {activeTab === 'epic_analysis' && (
              <EpicUrbanAnalysisView
                studies={urbanStudies}
                selectedStudyId={selectedStudyId}
                onSelectStudyId={handleSelectStudyId}
                gisLayers={gisLayers}
                language={language}
                lastHandoff={activeEpicHandoff}
                savedWorkspace={activeEpicWorkspace}
                onSaveWorkspace={handleSaveEpicWorkspace}
                onOpenProjectLauncher={handleOpenProjectLauncher}
                onSendToProgramming={handleSaveEpicHandoff}
                onNavigateToProgramming={() => setActiveTab('programming')}
                onSaveStudy={handleSaveUrbanStudy}
              />
            )}

            {activeTab === 'urban_gis' && (
              <UrbanGisView
                layers={gisLayers}
                studies={urbanStudies}
                selectedStudyId={selectedStudyId}
                language={language}
                onSaveLayer={handleSaveGisLayer}
                onDeleteLayer={handleDeleteGisLayer}
                onSaveStudy={handleSaveUrbanStudy}
                onOpenEpicAnalysis={() => setActiveTab('epic_analysis')}
              />
            )}

            {activeTab === 'programming' && (
              <FacilitiesProgrammingView
                facilities={facilities}
                studies={urbanStudies}
                selectedStudyId={selectedStudyId}
                onSelectStudyId={handleSelectStudyId}
                urbanDiagnosis={activeUrbanSnapshot?.urbanDiagnosis}
                dataLayer={activeUrbanSnapshot?.dataLayer}
                epicAnalysis={activeUrbanSnapshot?.epicAnalysis}
                epicHandoff={activeEpicHandoff}
                onOpenEpicAnalysis={() => setActiveTab('epic_analysis')}
                onOpenProjectLauncher={handleOpenProjectLauncher}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.facility || 0}
                onSaveFacility={handleSaveFacility}
                onDeleteFacility={handleDeleteFacility}
                onSaveStudy={handleSaveUrbanStudy}
              />
            )}

            {activeTab === 'urban_dss' && (
              <UrbanEngineeringDssView
                studies={urbanStudies}
                selectedStudyId={selectedStudyId}
                onSelectStudyId={handleSelectStudyId}
                facilities={facilities}
                gisLayers={gisLayers}
                parcels={parcels}
                savedEpicWorkspace={activeEpicWorkspace}
                mergedNorms={mergedNorms}
                settings={settings}
                language={language}
                onSaveStudy={handleSaveUrbanStudy}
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

            {activeTab === 'parcelles' && (
              <ParcelsView
                parcels={parcels}
                projects={projects}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.parcel || 0}
                onSaveParcel={handleSaveParcel}
                onDeleteParcel={handleDeleteParcel}
              />
            )}

            {activeTab === 'gnss_rtk' && (
              <GnssRtkView
                projects={projects}
                missions={missions}
                sessions={gnssSessions}
                parcels={parcels}
                savedTerrainAnalyses={terrainAnalyses}
                settings={settings}
                language={language}
                onSaveSession={handleSaveGnssSession}
                onDeleteSession={handleDeleteGnssSession}
                onSaveParcel={handleSaveParcel}
                onSaveTerrainAnalysis={handleSaveTerrainAnalysis}
                onSaveTerrainModel={handleSaveTerrainModel}
                onOpenSettings={() => setIsSettingsOpen(true)}
              />
            )}

            {activeTab === 'calculs' && <TopoCalculationsView />}

            {activeTab === 'terrain_drone' && (
              <TerrainDroneView
                models={terrainModels}
                studies={urbanStudies}
                projects={projects}
                parcels={parcels}
                gnssSessions={gnssSessions}
                savedTerrainAnalyses={terrainAnalyses}
                language={language}
                quickCreateNonce={createNonces.terrain || 0}
                onSaveModel={handleSaveTerrainModel}
                onDeleteModel={handleDeleteTerrainModel}
                onSaveTerrainAnalysis={handleSaveTerrainAnalysis}
              />
            )}

            {activeTab === 'quantities' && (
              <QuantitiesCostView
                items={quantityItems}
                studies={urbanStudies}
                selectedStudyId={selectedStudyId}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.quantity || 0}
                onSaveItem={handleSaveQuantityItem}
                onDeleteItem={handleDeleteQuantityItem}
              />
            )}

            {(activeTab === 'archive' || activeTab === 'documents') && (
              <ArchiveView
                reports={reports}
                projects={projects}
                settings={settings}
                language={language}
                globalSearch={globalSearch}
                quickCreateNonce={createNonces.report || 0}
                onSaveReport={handleSaveReport}
                onDeleteReport={handleDeleteReport}
              />
            )}

            {(activeTab === 'personnel' || activeTab === 'materiel') && (
              <StaffEquipmentView
                staff={staff}
                equipment={equipment}
                language={language}
                globalSearch={globalSearch}
                onSaveStaff={handleSaveStaff}
                onDeleteStaff={handleDeleteStaff}
                onSaveEquipment={handleSaveEquipment}
                onDeleteEquipment={handleDeleteEquipment}
              />
            )}

            {(activeTab === 'factures' || activeTab === 'depenses') && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs w-fit">
                  <button
                    type="button"
                    onClick={() => setBillingViewMode('billing')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      billingViewMode === 'billing'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {msg(language, 'عروض الأتعاب والفواتير', 'Devis & Facturation', 'Quotes & Invoices')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingViewMode('expenses')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      billingViewMode === 'expenses'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {msg(language, 'المصاريف وتكاليف التشغيل', 'Dépenses & Charges', 'Operating Expenses')}
                  </button>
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
                    onSaveQuote={handleSaveQuote}
                    onDeleteQuote={handleDeleteQuote}
                    onSaveInvoice={handleSaveInvoice}
                    onDeleteInvoice={handleDeleteInvoice}
                  />
                ) : (
                  <ExpensesView
                    expenses={expenses}
                    projects={projects}
                    settings={settings}
                    language={language}
                    globalSearch={globalSearch}
                    quickCreateNonce={createNonces.expense || 0}
                    onSaveExpense={handleSaveExpense}
                    onDeleteExpense={handleDeleteExpense}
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
                onSaveMission={handleSaveMission}
                onDeleteMission={handleDeleteMission}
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
                onSaveEvent={handleSaveEvent}
                onDeleteEvent={handleDeleteEvent}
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
        epicWorkspaces={epicWorkspaces}
        activeStudyId={selectedStudyId}
        language={language}
        onClose={() => setIsProjectLauncherOpen(false)}
        onCreateNewProject={handleCreateNewProject}
        onOpenProject={handleSelectStudyId}
        onDeleteProject={async (studyId) => {
          await handleDeleteUrbanStudy(studyId);
        }}
        onLoadExampleProject={handleLoadExampleProject}
      />

      {isQuickParcelModalOpen && (
        <ParcelFormModal
          projects={projects}
          language={language}
          onSave={async (p) => {
            await handleSaveParcel(p);
            setIsQuickParcelModalOpen(false);
          }}
          onClose={() => setIsQuickParcelModalOpen(false)}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} isRtl={isRtl} />
    </div>
  );
}
