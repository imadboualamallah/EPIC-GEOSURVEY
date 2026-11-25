/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Document Center storage: metadata in `documents`, file bytes in `documentBlobs`.
 */

import { db } from '../db/database.ts';
import type { DocumentCategory, DocumentRecord, DocumentVersion } from '../types/index.ts';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

export const ALLOWED_MIME_PREFIXES = ['image/', 'application/pdf', 'text/', 'application/json', 'application/geo+json', 'application/zip', 'application/vnd', 'application/msword', 'application/octet-stream', 'application/dxf', 'image/vnd.dwg', 'application/xml'];

export function validateDocumentFile(file: File): string | null {
  if (file.size > MAX_DOCUMENT_BYTES) return `File too large (> ${MAX_DOCUMENT_BYTES / 1048576} MB)`;
  if (file.size === 0) return 'Empty file';
  const type = file.type || 'application/octet-stream';
  if (!ALLOWED_MIME_PREFIXES.some((p) => type.startsWith(p))) return `File type not allowed: ${type}`;
  return null;
}

export async function addDocumentVersion(doc: DocumentRecord, file: File, author?: string, note?: string): Promise<DocumentRecord> {
  const err = validateDocumentFile(file);
  if (err) throw new Error(err);
  const blobId = `blob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const version: DocumentVersion = {
    version: (doc.versions[doc.versions.length - 1]?.version || 0) + 1,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    blobId,
    uploadedAt: new Date().toISOString(),
    author,
    note,
  };
  const next: DocumentRecord = { ...doc, versions: [...doc.versions, version], updatedAt: new Date().toISOString() };
  await db.transaction('rw', [db.documents, db.documentBlobs], async () => {
    await db.documentBlobs.put({ id: blobId, blob: file });
    await db.documents.put(next);
  });
  return next;
}

export async function createDocumentWithFile(params: {
  name: string;
  category: DocumentCategory;
  projectId: string;
  studyId?: string;
  author: string;
  description?: string;
  file?: File | null;
}): Promise<DocumentRecord> {
  const now = new Date().toISOString();
  const doc: DocumentRecord = {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    reference: `DOC-${now.slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    name: params.name,
    category: params.category,
    projectId: params.projectId,
    studyId: params.studyId,
    date: now.slice(0, 10),
    author: params.author,
    status: 'draft',
    description: params.description,
    versions: [],
    createdAt: now,
    updatedAt: now,
  };
  if (params.file) return addDocumentVersion(doc, params.file, params.author);
  await db.documents.put(doc);
  return doc;
}

export async function getDocumentBlob(blobId: string): Promise<Blob | null> {
  return (await db.documentBlobs.get(blobId))?.blob || null;
}

/** Deletes a document and all its stored file versions. */
export async function deleteDocumentAndFiles(doc: DocumentRecord): Promise<void> {
  await db.transaction('rw', [db.documents, db.documentBlobs], async () => {
    await db.documentBlobs.bulkDelete(doc.versions.map((v) => v.blobId));
    await db.documents.delete(doc.id);
  });
}
