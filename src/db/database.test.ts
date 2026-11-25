/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Database-level tests (IndexedDB emulated by fake-indexeddb).
 */

import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import Dexie from 'dexie';
import {
  GeoSurveyDatabase,
  deleteStudyWorkspace,
  deleteProjectSafely,
  ProjectHasDependenciesError,
  loadExampleProjectIntoDb,
  removeExampleProjectFromDb,
  exportDatabaseBackup,
  restoreDatabaseBackup,
  initializeOfficeSettingsOnly,
} from './database.ts';
import { createEmptyProjectWorkspace, EXAMPLE_PROJECT_ID, EXAMPLE_STUDY_ID } from '../data/exampleProjectData.ts';
import type { DocumentRecord, Invoice, QuantityTakeoffItem } from '../types/index.ts';

let seq = 0;
const freshDb = () => new GeoSurveyDatabase(`test_db_${Date.now()}_${seq++}`);

async function seedProject(db: GeoSurveyDatabase) {
  const { project, study, epicWorkspace } = createEmptyProjectWorkspace({ title: 'Real', commune: '', wilaya: '', studyType: 'vrd_project' });
  await db.projects.put(project!);
  await db.urbanStudies.put(study);
  await db.epicWorkspaces.put(epicWorkspace);
  return { project: project!, study };
}

const boq = (id: string, projectId: string, studyId?: string): QuantityTakeoffItem => ({
  id, projectId, studyId, category: 'terrassement', itemCode: id, description: id, unit: 'm³', quantity: 1, unitPriceDZD: 1, totalDZD: 1,
});

test('v6 migration normalises legacy study ids stored in projectId, infers study type, copies reports to documents', async () => {
  const name = `legacy_${Date.now()}`;
  // Build a v5 database exactly as the previous version did.
  const legacy = new Dexie(name);
  legacy.version(1).stores({
    parcels: 'id', clients: 'id', projects: 'id', missions: 'id', staff: 'id', equipment: 'id', quotes: 'id',
    invoices: 'id', expenses: 'id', reports: 'id, projectId', events: 'id', settings: 'id',
    urbanStudies: 'id, projectId', gisLayers: 'id, studyId', facilities: 'id, studyId', quantityItems: 'id, projectId', terrainModels: 'id, projectId',
  });
  legacy.version(2).stores({ customNorms: 'id', auditLogs: 'id' });
  legacy.version(3).stores({ gnssSessions: 'id, projectId', epicHandoffs: 'studyId' });
  legacy.version(4).stores({ terrainAnalyses: 'id, projectId' });
  legacy.version(5).stores({ epicWorkspaces: 'studyId, projectId' });
  await legacy.open();
  await legacy.table('urbanStudies').put({ id: 'st1', projectId: 'pr1', title: 'Old POS', planningStage: 'pos_pau' });
  await legacy.table('quantityItems').bulkPut([
    { id: 'q_study', projectId: 'st1' }, // legacy bug: study id stored in projectId
    { id: 'q_proj', projectId: 'pr1' },
  ]);
  await legacy.table('terrainModels').put({ id: 't1', projectId: 'st1' });
  await legacy.table('reports').put({ id: 'rep1', reference: 'R-1', title: 'PV bornage', category: 'pv_bornage', projectId: 'pr1', author: 'A', date: '2026-01-01', fileSize: '', fileFormat: 'PDF' });
  legacy.close();

  const db = new GeoSurveyDatabase(name);
  await db.open();
  const st = await db.urbanStudies.get('st1');
  assert.equal(st?.studyType, 'urban_master_plan');
  const qs = await db.quantityItems.get('q_study');
  assert.equal(qs?.projectId, 'pr1');
  assert.equal(qs?.studyId, 'st1');
  const qp = await db.quantityItems.get('q_proj');
  assert.equal(qp?.projectId, 'pr1');
  assert.equal(qp?.studyId, undefined);
  assert.equal((await db.terrainModels.get('t1'))?.studyId, 'st1');
  const docs = await db.documents.toArray();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].category, 'pv');
  assert.equal(docs[0].versions.length, 0, 'metadata only, no invented file');
  assert.equal(await db.reports.count(), 1, 'legacy table kept');
  db.close();
});

test('Deleting a study keeps the parent project and detaches project deliverables', async () => {
  const db = freshDb();
  const { project, study } = await seedProject(db);
  await db.gisLayers.put({ id: 'l1', studyId: study.id, name: 'L', type: 'vector_point', color: '#000', visible: true, opacity: 1, featuresCount: 0, crs: 'EPSG:4326', features: [] });
  await db.quantityItems.put(boq('b1', project.id, study.id));
  await db.vrdNetworks.put({ id: 'v1', projectId: project.id, studyId: study.id, type: 'road', name: 'R', nodes: [], segments: [], updatedAt: '' });
  await deleteStudyWorkspace(study.id, db);
  assert.ok(await db.projects.get(project.id), 'parent project kept');
  assert.equal(await db.urbanStudies.get(study.id), undefined);
  assert.equal(await db.gisLayers.count(), 0, 'study layers deleted');
  assert.equal(await db.vrdNetworks.count(), 0, 'study VRD deleted');
  const b = await db.quantityItems.get('b1');
  assert.ok(b, 'BOQ line kept');
  assert.equal(b!.studyId, undefined);
  assert.equal(b!.projectId, project.id);
  assert.equal(await db.epicWorkspaces.get(study.id), undefined);
  db.close();
});

test('Deleting a project is refused while dependent records exist', async () => {
  const db = freshDb();
  const { project, study } = await seedProject(db);
  await db.invoices.put({ id: 'inv1', projectId: project.id } as unknown as Invoice);
  await assert.rejects(() => deleteProjectSafely(project.id, db), (e: unknown) => e instanceof ProjectHasDependenciesError && e.report.counts.invoices === 1 && e.report.counts.studies === 1);
  assert.ok(await db.projects.get(project.id));
  await db.invoices.delete('inv1');
  await deleteStudyWorkspace(study.id, db);
  await deleteProjectSafely(project.id, db);
  assert.equal(await db.projects.get(project.id), undefined);
  db.close();
});

test('Removing the example project never touches real records', async () => {
  const db = freshDb();
  const { project, study } = await seedProject(db);
  await db.quantityItems.put(boq('real_b', project.id, study.id));
  await initializeOfficeSettingsOnly(db);
  const exStudy = await loadExampleProjectIntoDb(db);
  assert.equal(exStudy, EXAMPLE_STUDY_ID);
  // user work done inside the example
  const doc: DocumentRecord = { id: 'doc_ex', reference: 'D', name: 'x', category: 'reports', projectId: EXAMPLE_PROJECT_ID, date: '', author: '', status: 'draft', versions: [{ version: 1, fileName: 'a.txt', mimeType: 'text/plain', sizeBytes: 1, blobId: 'blob_ex', uploadedAt: '' }], createdAt: '', updatedAt: '' };
  await db.documents.put(doc);
  await db.documentBlobs.put({ id: 'blob_ex', blob: new Blob(['a']) });
  await db.quantityItems.put(boq('ex_user_b', EXAMPLE_PROJECT_ID, EXAMPLE_STUDY_ID));

  await removeExampleProjectFromDb(db);
  assert.equal(await db.urbanStudies.get(EXAMPLE_STUDY_ID), undefined);
  assert.equal(await db.projects.get(EXAMPLE_PROJECT_ID), undefined);
  assert.equal(await db.documents.get('doc_ex'), undefined);
  assert.equal(await db.documentBlobs.get('blob_ex'), undefined);
  assert.equal(await db.quantityItems.get('ex_user_b'), undefined);
  // real data intact
  assert.ok(await db.projects.get(project.id));
  assert.ok(await db.urbanStudies.get(study.id));
  assert.ok(await db.quantityItems.get('real_b'));
  assert.ok(await db.settings.get('default'));
  db.close();
});

test('Backup → restore round trip includes document files; invalid backup leaves data untouched', async () => {
  const src = freshDb();
  await initializeOfficeSettingsOnly(src);
  const { project } = await seedProject(src);
  await src.documentBlobs.put({ id: 'blob1', blob: new Blob(['hello'], { type: 'text/plain' }) });
  await src.documents.put({ id: 'd1', reference: 'D1', name: 'n', category: 'pv', projectId: project.id, date: '', author: '', status: 'draft', versions: [{ version: 1, fileName: 'f.txt', mimeType: 'text/plain', sizeBytes: 5, blobId: 'blob1', uploadedAt: '' }], createdAt: '', updatedAt: '' });
  const json = await exportDatabaseBackup(src);

  const dst = freshDb();
  await initializeOfficeSettingsOnly(dst);
  await dst.projects.put({ ...project, id: 'keep_me' });
  const bad = await restoreDatabaseBackup('{"appName":"EPIC Lab","settings":[{"id":"default"}],"projects":[{"title":"x"}]}', dst);
  assert.equal(bad.ok, false);
  assert.ok(await dst.projects.get('keep_me'), 'nothing cleared on invalid backup');

  const ok = await restoreDatabaseBackup(json, dst);
  assert.equal(ok.ok, true);
  assert.ok(await dst.projects.get(project.id));
  assert.equal(await dst.projects.get('keep_me'), undefined, 'restore replaces tables present in the backup');
  const blob = (await dst.documentBlobs.get('blob1'))?.blob;
  assert.ok(blob);
  assert.equal(await blob!.text(), 'hello');
  src.close();
  dst.close();
});
