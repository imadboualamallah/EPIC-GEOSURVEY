/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Local persistence (IndexedDB via Dexie).
 *
 * Data-safety rules enforced here:
 *  - No function in this module can wipe office data as a "demo reset".
 *  - The optional example project lives in its own ID namespace
 *    (`example-*` / `ex-*`) and can be loaded/removed without touching real records.
 *  - Deleting a study never deletes its parent project.
 *  - Deleting a project is refused while dependent records exist.
 *  - Restoring a backup validates the whole file before anything is cleared.
 */

import Dexie, { type EntityTable } from 'dexie';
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
  DocumentRecord,
  DocumentBlobRecord,
  ConstructionTask,
  DailySiteReport,
  SiteIssue,
  ConstructionSettings,
  VrdNetwork,
  DroneMission,
  DesignScenarioRecord,
} from '../types/index.ts';
import { buildExampleProjectBundle, EXAMPLE_PROJECT_ID, EXAMPLE_STUDY_ID } from '../data/exampleProjectData.ts';
import { inferStudyTypeFromLegacy } from '../domain/studyTypes.ts';

export class GeoSurveyDatabase extends Dexie {
  parcels!: EntityTable<Parcel, 'id'>;
  clients!: EntityTable<Client, 'id'>;
  projects!: EntityTable<Project, 'id'>;
  missions!: EntityTable<SurveyMission, 'id'>;
  staff!: EntityTable<Staff, 'id'>;
  equipment!: EntityTable<Equipment, 'id'>;
  quotes!: EntityTable<Quote, 'id'>;
  invoices!: EntityTable<Invoice, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  /** Legacy metadata-only reports. Migrated to `documents` in v6 (kept read-only). */
  reports!: EntityTable<TechnicalReport, 'id'>;
  events!: EntityTable<CalendarEvent, 'id'>;
  settings!: EntityTable<OfficeSettings & { id: string }, 'id'>;

  urbanStudies!: EntityTable<UrbanStudy, 'id'>;
  gisLayers!: EntityTable<GisLayer, 'id'>;
  facilities!: EntityTable<UrbanFacilityItem, 'id'>;
  quantityItems!: EntityTable<QuantityTakeoffItem, 'id'>;
  terrainModels!: EntityTable<TerrainModelItem, 'id'>;
  customNorms!: EntityTable<StandardNormEntry, 'id'>;
  auditLogs!: EntityTable<AuditLogEntry, 'id'>;
  gnssSessions!: EntityTable<GnssSession, 'id'>;
  epicHandoffs!: EntityTable<EpicToProgrammingHandoff, 'studyId'>;
  terrainAnalyses!: EntityTable<SavedTerrainAnalysis, 'id'>;
  epicWorkspaces!: EntityTable<SavedEpicWorkspace, 'studyId'>;

  // v6 – platform repair
  documents!: EntityTable<DocumentRecord, 'id'>;
  documentBlobs!: EntityTable<DocumentBlobRecord, 'id'>;
  constructionTasks!: EntityTable<ConstructionTask, 'id'>;
  dailyReports!: EntityTable<DailySiteReport, 'id'>;
  siteIssues!: EntityTable<SiteIssue, 'id'>;
  constructionSettings!: EntityTable<ConstructionSettings, 'projectId'>;
  vrdNetworks!: EntityTable<VrdNetwork, 'id'>;
  droneMissions!: EntityTable<DroneMission, 'id'>;
  designScenarios!: EntityTable<DesignScenarioRecord, 'id'>;

  constructor(name = 'EPIC_Lab_DB_DZ_v2') {
    super(name);
    this.version(1).stores({
      parcels: 'id, reference, titleNumber, ownerName, projectId, clientId, status, createdAt',
      clients: 'id, code, name, type, phone, email, createdAt',
      projects: 'id, reference, title, clientId, type, status, startDate, deadline',
      missions: 'id, reference, projectId, status, datePlanned',
      staff: 'id, name, role, status',
      equipment: 'id, reference, category, condition',
      quotes: 'id, reference, clientId, projectId, status, date',
      invoices: 'id, reference, clientId, projectId, status, date, dueDate',
      expenses: 'id, reference, category, date, projectId',
      reports: 'id, reference, category, projectId, date',
      events: 'id, date, type, projectId',
      settings: 'id',
      urbanStudies: 'id, reference, projectId, commune, wilaya, planningStage',
      gisLayers: 'id, studyId, name, type, visible',
      facilities: 'id, studyId, category, status',
      quantityItems: 'id, projectId, category, itemCode',
      terrainModels: 'id, projectId, title, type',
    });
    this.version(2).stores({
      customNorms: 'id, code, category, origin, version, active',
      auditLogs: 'id, studyId, date, parameter',
    });
    this.version(3).stores({
      gnssSessions: 'id, projectId, missionId, createdAt, mode',
      epicHandoffs: 'studyId, transferredAt',
    });
    this.version(4).stores({
      terrainAnalyses: 'id, projectId, gnssSessionId, createdAt',
    });
    this.version(5).stores({
      epicWorkspaces: 'studyId, projectId, updatedAt',
    });
    this.version(6)
      .stores({
        urbanStudies: 'id, reference, projectId, commune, wilaya, planningStage, studyType',
        quantityItems: 'id, projectId, studyId, category, itemCode',
        terrainModels: 'id, projectId, studyId, title, type',
        documents: 'id, projectId, studyId, category, date, status, legacyReportId',
        documentBlobs: 'id',
        constructionTasks: 'id, projectId, studyId, status',
        dailyReports: 'id, projectId, studyId, date',
        siteIssues: 'id, projectId, studyId, status, severity',
        constructionSettings: 'projectId',
        vrdNetworks: 'id, projectId, studyId, type',
        droneMissions: 'id, projectId, studyId, state',
        designScenarios: 'id, projectId, studyId',
      })
      .upgrade(async (tx) => {
        await migrateToV6(tx);
      });
  }
}

/**
 * v6 ownership normalisation. Never deletes anything.
 *  - urbanStudies: infer `studyType` from legacy `planningStage`.
 *  - quantityItems / terrainModels: legacy rows stored a *study id* inside `projectId`.
 *    When `projectId` matches a study, move it to `studyId` and set `projectId` to the study's parent project.
 *  - reports: copy each legacy report into the Document Center as a metadata-only document.
 */
async function migrateToV6(tx: any) {
  const studies: UrbanStudy[] = await tx.table('urbanStudies').toArray();
  const studyById = new Map(studies.map((s) => [s.id, s]));

  await tx
    .table('urbanStudies')
    .toCollection()
    .modify((s: UrbanStudy) => {
      if (!s.studyType) s.studyType = inferStudyTypeFromLegacy(s.planningStage);
    });

  const normalizeOwner = (row: { projectId: string; studyId?: string }) => {
    if (row.studyId) return;
    const st = studyById.get(row.projectId);
    if (st) {
      row.studyId = st.id;
      row.projectId = st.projectId || st.id;
    }
  };
  await tx.table('quantityItems').toCollection().modify(normalizeOwner);
  await tx.table('terrainModels').toCollection().modify(normalizeOwner);

  const reports: TechnicalReport[] = await tx.table('reports').toArray();
  const now = new Date().toISOString();
  for (const r of reports) {
    const doc: DocumentRecord = {
      id: `doc_legacy_${r.id}`,
      reference: r.reference,
      name: r.title,
      category: legacyReportCategory(r.category),
      projectId: r.projectId,
      date: r.date,
      author: r.author,
      status: 'approved',
      description: [r.notes, r.fileFormat ? `Format: ${r.fileFormat}` : ''].filter(Boolean).join(' — ') || undefined,
      versions: [],
      legacyReportId: r.id,
      createdAt: now,
      updatedAt: now,
    };
    await tx.table('documents').put(doc);
  }
}

function legacyReportCategory(c: TechnicalReport['category']): DocumentRecord['category'] {
  switch (c) {
    case 'pv_bornage':
      return 'pv';
    case 'plan_recollement':
      return 'plans';
    case 'dxf_dwg':
      return 'cad';
    case 'orthophoto':
      return 'gis';
    case 'note_calcul':
    case 'rapport_expertise':
      return 'technical';
    default:
      return 'reports';
  }
}

export const db = new GeoSurveyDatabase();

/**
 * Neutral office defaults. No fictitious person, licence number, tax id or address:
 * the user fills these in Settings before issuing documents.
 */
export const defaultSettings: OfficeSettings = {
  officeName: 'EPIC Lab',
  subTitle: '',
  cabinetLeader: '',
  orderNumber: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  taxId: '',
  currency: 'DZD',
  defaultCRS: 'EPSG:4326 (WGS 84)',
  defaultTaxRate: 19,
  rtklibPath: '',
};

export async function initializeOfficeSettingsOnly(database: GeoSurveyDatabase = db) {
  const existing = await database.settings.get('default');
  if (!existing) {
    await database.settings.put({ id: 'default', ...defaultSettings });
  }
}

// ==========================================
// EXAMPLE PROJECT (isolated ID namespace)
// ==========================================

export function isExampleRecordId(id: string | undefined | null): boolean {
  return !!id && (id.startsWith('example-') || id.startsWith('ex-'));
}

export async function loadExampleProjectIntoDb(database: GeoSurveyDatabase = db): Promise<string> {
  await initializeOfficeSettingsOnly(database);
  const bundle = buildExampleProjectBundle();
  await database.transaction(
    'rw',
    [
      database.clients,
      database.projects,
      database.urbanStudies,
      database.gisLayers,
      database.facilities,
      database.quantityItems,
      database.terrainModels,
      database.parcels,
      database.epicWorkspaces,
    ],
    async () => {
      await database.clients.bulkPut(bundle.clients);
      await database.projects.bulkPut(bundle.projects);
      await database.urbanStudies.bulkPut(bundle.urbanStudies);
      await database.gisLayers.bulkPut(bundle.gisLayers);
      await database.facilities.bulkPut(bundle.facilities);
      await database.quantityItems.bulkPut(bundle.quantityItems);
      await database.terrainModels.bulkPut(bundle.terrainModels);
      await database.parcels.bulkPut(bundle.parcels);
      await database.epicWorkspaces.put(bundle.epicWorkspace);
    }
  );
  return EXAMPLE_STUDY_ID;
}

/**
 * Removes ONLY records belonging to the example namespace.
 * Real office records (any id outside `example-*` / `ex-*`) are never touched.
 */
export async function removeExampleProjectFromDb(database: GeoSurveyDatabase = db): Promise<void> {
  const bundle = buildExampleProjectBundle();
  await database.transaction(
    'rw',
    [
      database.clients,
      database.projects,
      database.urbanStudies,
      database.gisLayers,
      database.facilities,
      database.quantityItems,
      database.terrainModels,
      database.parcels,
      database.epicWorkspaces,
      database.epicHandoffs,
      database.documents,
      database.documentBlobs,
      database.vrdNetworks,
      database.designScenarios,
      database.constructionTasks,
      database.dailyReports,
      database.siteIssues,
      database.constructionSettings,
      database.droneMissions,
      database.gnssSessions,
      database.terrainAnalyses,
    ],
    async () => {
      // Records the user created inside the example project (any table owned by the example project id)
      const exDocs = await database.documents.where('projectId').equals(EXAMPLE_PROJECT_ID).toArray();
      await database.documentBlobs.bulkDelete(exDocs.flatMap((d) => d.versions.map((v) => v.blobId)));
      await database.documents.where('projectId').equals(EXAMPLE_PROJECT_ID).delete();
      for (const t of [database.vrdNetworks, database.designScenarios, database.constructionTasks, database.dailyReports, database.siteIssues, database.droneMissions, database.gnssSessions, database.terrainAnalyses] as any[]) {
        await t.where('projectId').equals(EXAMPLE_PROJECT_ID).delete();
      }
      await database.constructionSettings.delete(EXAMPLE_PROJECT_ID);
      await database.clients.bulkDelete(bundle.clients.map((c) => c.id));
      await database.projects.bulkDelete(bundle.projects.map((p) => p.id));
      await database.urbanStudies.bulkDelete(bundle.urbanStudies.map((s) => s.id));
      await database.gisLayers.bulkDelete(bundle.gisLayers.map((l) => l.id));
      await database.facilities.bulkDelete(bundle.facilities.map((f) => f.id));
      await database.quantityItems.bulkDelete(bundle.quantityItems.map((q) => q.id));
      await database.terrainModels.bulkDelete(bundle.terrainModels.map((t) => t.id));
      await database.parcels.bulkDelete(bundle.parcels.map((p) => p.id));
      await database.epicWorkspaces.delete(EXAMPLE_STUDY_ID);
      await database.epicHandoffs.delete(EXAMPLE_STUDY_ID);
      // Records the user may have created *inside* the example study
      await database.gisLayers.where('studyId').equals(EXAMPLE_STUDY_ID).delete();
      await database.facilities.where('studyId').equals(EXAMPLE_STUDY_ID).delete();
      await database.quantityItems.where('studyId').equals(EXAMPLE_STUDY_ID).delete();
      await database.quantityItems.where('projectId').equals(EXAMPLE_PROJECT_ID).delete();
      await database.terrainModels.where('projectId').equals(EXAMPLE_PROJECT_ID).delete();
      await database.parcels.where('projectId').equals(EXAMPLE_PROJECT_ID).delete();
    }
  );
}

// ==========================================
// SAFE DELETION
// ==========================================

/**
 * Deletes a study and the analysis artefacts it exclusively owns
 * (GIS layers, facilities inventory, EPIC workspace/handoff, VRD networks, design scenarios).
 *
 * Records that are project-level deliverables (BOQ lines, terrain models, documents,
 * construction records, drone missions) are NOT deleted: they are detached from the
 * study and stay attached to the parent project.
 *
 * The parent project is NEVER deleted here.
 */
export async function deleteStudyWorkspace(studyId: string, database: GeoSurveyDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.urbanStudies,
      database.gisLayers,
      database.facilities,
      database.epicWorkspaces,
      database.epicHandoffs,
      database.vrdNetworks,
      database.designScenarios,
      database.quantityItems,
      database.terrainModels,
      database.documents,
      database.constructionTasks,
      database.dailyReports,
      database.siteIssues,
      database.droneMissions,
    ],
    async () => {
      await database.urbanStudies.delete(studyId);
      await database.gisLayers.where('studyId').equals(studyId).delete();
      await database.facilities.where('studyId').equals(studyId).delete();
      await database.epicWorkspaces.delete(studyId);
      await database.epicHandoffs.delete(studyId);
      await database.vrdNetworks.where('studyId').equals(studyId).delete();
      await database.designScenarios.where('studyId').equals(studyId).delete();

      const detach = (row: { studyId?: string }) => {
        delete row.studyId;
      };
      await database.quantityItems.where('studyId').equals(studyId).modify(detach);
      await database.terrainModels.where('studyId').equals(studyId).modify(detach);
      await database.documents.where('studyId').equals(studyId).modify(detach);
      await database.constructionTasks.where('studyId').equals(studyId).modify(detach);
      await database.dailyReports.where('studyId').equals(studyId).modify(detach);
      await database.siteIssues.where('studyId').equals(studyId).modify(detach);
      await database.droneMissions.where('studyId').equals(studyId).modify(detach);
    }
  );
}

/** @deprecated kept for callers of the old API – never deletes the parent project anymore. */
export async function deleteProjectWorkspace(studyId: string, _projectId?: string): Promise<void> {
  await deleteStudyWorkspace(studyId);
}

export interface ProjectDependencyReport {
  projectId: string;
  counts: Record<string, number>;
  total: number;
}

export async function getProjectDependencies(projectId: string, database: GeoSurveyDatabase = db): Promise<ProjectDependencyReport> {
  const counts: Record<string, number> = {
    studies: await database.urbanStudies.where('projectId').equals(projectId).count(),
    missions: await database.missions.where('projectId').equals(projectId).count(),
    parcels: await database.parcels.where('projectId').equals(projectId).count(),
    quotes: await database.quotes.where('projectId').equals(projectId).count(),
    invoices: await database.invoices.where('projectId').equals(projectId).count(),
    expenses: await database.expenses.where('projectId').equals(projectId).count(),
    events: await database.events.where('projectId').equals(projectId).count(),
    documents: await database.documents.where('projectId').equals(projectId).count(),
    quantities: await database.quantityItems.where('projectId').equals(projectId).count(),
    terrainModels: await database.terrainModels.where('projectId').equals(projectId).count(),
    gnssSessions: await database.gnssSessions.where('projectId').equals(projectId).count(),
    terrainAnalyses: await database.terrainAnalyses.where('projectId').equals(projectId).count(),
    constructionTasks: await database.constructionTasks.where('projectId').equals(projectId).count(),
    dailyReports: await database.dailyReports.where('projectId').equals(projectId).count(),
    siteIssues: await database.siteIssues.where('projectId').equals(projectId).count(),
    vrdNetworks: await database.vrdNetworks.where('projectId').equals(projectId).count(),
    droneMissions: await database.droneMissions.where('projectId').equals(projectId).count(),
  };
  const total = Object.values(counts).reduce((s, v) => s + v, 0);
  return { projectId, counts, total };
}

export class ProjectHasDependenciesError extends Error {
  report: ProjectDependencyReport;
  constructor(report: ProjectDependencyReport) {
    super('PROJECT_HAS_DEPENDENCIES');
    this.report = report;
  }
}

/**
 * Deletes a project only when nothing depends on it.
 * Otherwise throws ProjectHasDependenciesError: the UI should propose archiving
 * (status = 'archive') or removing the dependent records explicitly.
 */
export async function deleteProjectSafely(projectId: string, database: GeoSurveyDatabase = db): Promise<void> {
  const report = await getProjectDependencies(projectId, database);
  if (report.total > 0) throw new ProjectHasDependenciesError(report);
  await database.transaction('rw', [database.projects, database.constructionSettings], async () => {
    await database.projects.delete(projectId);
    await database.constructionSettings.delete(projectId);
  });
}

// ==========================================
// BACKUP / RESTORE
// ==========================================

const BACKUP_TABLES = [
  'settings',
  'urbanStudies',
  'gisLayers',
  'facilities',
  'quantityItems',
  'terrainModels',
  'parcels',
  'clients',
  'projects',
  'missions',
  'staff',
  'equipment',
  'quotes',
  'invoices',
  'expenses',
  'reports',
  'events',
  'customNorms',
  'auditLogs',
  'gnssSessions',
  'epicHandoffs',
  'terrainAnalyses',
  'epicWorkspaces',
  'documents',
  'constructionTasks',
  'dailyReports',
  'siteIssues',
  'constructionSettings',
  'vrdNetworks',
  'droneMissions',
  'designScenarios',
] as const;

export const BACKUP_FORMAT_VERSION = 6;

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([^;]*);base64,(.*)$/s.exec(dataUrl);
  if (!m) throw new Error('Invalid embedded file');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}

export async function exportDatabaseBackup(database: GeoSurveyDatabase = db): Promise<string> {
  const data: Record<string, unknown> = {
    exportDate: new Date().toISOString(),
    formatVersion: BACKUP_FORMAT_VERSION,
    appName: 'EPIC Lab',
  };
  for (const t of BACKUP_TABLES) {
    data[t] = await (database as any)[t].toArray();
  }
  const blobs = await database.documentBlobs.toArray();
  data.documentBlobs = await Promise.all(blobs.map(async (b) => ({ id: b.id, dataUrl: await blobToDataUrl(b.blob) })));
  return JSON.stringify(data);
}

export interface BackupValidationResult {
  ok: boolean;
  errors: string[];
  tables: Record<string, number>;
}

/** Validates a backup WITHOUT touching the database. */
export function validateBackupPayload(data: any): BackupValidationResult {
  const errors: string[] = [];
  const tables: Record<string, number> = {};
  if (!data || typeof data !== 'object') {
    return { ok: false, errors: ['Not a JSON object'], tables };
  }
  if (data.appName !== 'EPIC Lab') errors.push('appName is not "EPIC Lab"');
  if (!Array.isArray(data.settings) || data.settings.length === 0) errors.push('settings table missing');
  for (const t of BACKUP_TABLES) {
    const rows = data[t];
    if (rows === undefined) continue; // older backups may not contain newer tables
    if (!Array.isArray(rows)) {
      errors.push(`${t} is not an array`);
      continue;
    }
    const keyField = t === 'epicHandoffs' || t === 'epicWorkspaces' ? 'studyId' : t === 'constructionSettings' ? 'projectId' : 'id';
    const bad = rows.findIndex((r: any) => !r || typeof r !== 'object' || typeof r[keyField] !== 'string' || !r[keyField]);
    if (bad >= 0) errors.push(`${t}[${bad}] has no valid "${keyField}"`);
    tables[t] = rows.length;
  }
  if (data.documentBlobs !== undefined) {
    if (!Array.isArray(data.documentBlobs)) errors.push('documentBlobs is not an array');
    else if (data.documentBlobs.some((b: any) => typeof b?.id !== 'string' || typeof b?.dataUrl !== 'string')) {
      errors.push('documentBlobs contains invalid entries');
    }
  }
  return { ok: errors.length === 0, errors, tables };
}

/**
 * Restores a backup. The payload is fully validated (and embedded files decoded)
 * BEFORE any table is cleared; on any error nothing is modified.
 */
export async function restoreDatabaseBackup(
  jsonString: string,
  database: GeoSurveyDatabase = db
): Promise<BackupValidationResult> {
  let data: any;
  try {
    data = JSON.parse(jsonString);
  } catch {
    return { ok: false, errors: ['Invalid JSON'], tables: {} };
  }
  const validation = validateBackupPayload(data);
  if (!validation.ok) return validation;

  let decodedBlobs: DocumentBlobRecord[] = [];
  try {
    decodedBlobs = (data.documentBlobs || []).map((b: any) => ({ id: b.id, blob: dataUrlToBlob(b.dataUrl) }));
  } catch (e) {
    return { ok: false, errors: ['Embedded document files are corrupted'], tables: validation.tables };
  }

  const tableObjs = [...BACKUP_TABLES.map((t) => (database as any)[t]), database.documentBlobs];
  await database.transaction('rw', tableObjs, async () => {
    for (const t of BACKUP_TABLES) {
      if (data[t] === undefined) continue; // keep tables absent from older backups
      await (database as any)[t].clear();
      if (data[t].length) await (database as any)[t].bulkPut(data[t]);
    }
    if (data.documentBlobs !== undefined) {
      await database.documentBlobs.clear();
      if (decodedBlobs.length) await database.documentBlobs.bulkPut(decodedBlobs);
    }
  });
  return validation;
}
