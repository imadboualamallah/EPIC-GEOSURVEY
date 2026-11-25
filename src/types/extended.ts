/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Entities added during the 2026-11 platform repair:
 * Document Center, Construction Monitoring, VRD networks, Drone missions,
 * AI design scenarios. Every record is owned by a Project (projectId) and,
 * when relevant, a Study (studyId).
 */

// ==========================================
// ENGINE / RESULT STATUS (shared honest status vocabulary)
// ==========================================

export type EngineStatus =
  | 'success'
  | 'no_data'
  | 'invalid_data'
  | 'engine_not_configured'
  | 'source_failed'
  | 'processing_failed'
  | 'partial';

// ==========================================
// DOCUMENT CENTER
// ==========================================

export type DocumentCategory =
  | 'plans'
  | 'reports'
  | 'contracts'
  | 'invoices'
  | 'pv'
  | 'site_minutes'
  | 'boq'
  | 'cad'
  | 'gis'
  | 'photos'
  | 'technical'
  | 'administrative';

export type DocumentStatus = 'draft' | 'in_review' | 'approved' | 'archived';

export interface DocumentVersion {
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Key in the `documentBlobs` table. */
  blobId: string;
  uploadedAt: string;
  author?: string;
  note?: string;
}

export interface DocumentRecord {
  id: string;
  reference: string;
  name: string;
  category: DocumentCategory;
  projectId: string;
  studyId?: string;
  date: string;
  author: string;
  status: DocumentStatus;
  description?: string;
  /** Ordered ascending; the last entry is the current version. Empty = metadata only (no file attached). */
  versions: DocumentVersion[];
  /** Migrated from the legacy `reports` table. */
  legacyReportId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentBlobRecord {
  id: string;
  blob: Blob;
}

// ==========================================
// CONSTRUCTION MONITORING
// ==========================================

export type ConstructionTaskStatus = 'not_started' | 'in_progress' | 'completed' | 'on_hold';

/** Relationship types (IFC 4.3 IfcSequenceEnum naming; FS/SS/FF/SF). */
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export interface TaskDependency {
  predecessorId: string;
  type: DependencyType;
  /** Lag in days (negative = lead). Unit given by lagUnit. */
  lagDays: number;
  /** WORKTIME = working days of the predecessor calendar (default); ELAPSEDTIME = calendar days. */
  lagUnit?: 'WORKTIME' | 'ELAPSEDTIME';
}

/** Units of a schedule resource assigned to a task, per working day. */
export interface ResourceAssignment {
  resourceId: string;
  unitsPerDay: number;
}

export interface ConstructionTask {
  id: string;
  projectId: string;
  studyId?: string;
  code: string;
  name: string;
  description?: string;
  /** WBS parent (summary task). Undefined = top level. */
  parentId?: string;
  /** WBS group (phase / work package): always a summary, even before it has children. */
  wbsGroup?: boolean;
  /** Order among siblings (WBS numbering is derived from it). */
  sortIndex?: number;
  /** Planned duration in WORKING days of the task calendar. Milestones use 0. Ignored for summaries. */
  durationDays: number;
  isMilestone?: boolean;
  /** Working calendar (ConstructionSettings.calendars). Undefined = project default calendar. */
  calendarId?: string;
  /** @deprecated legacy finish-to-start links (lag 0); `dependencies` is the source of truth when present. */
  predecessorIds: string[];
  dependencies?: TaskDependency[];
  /** Responsible party: a Client of the office (contractor / subcontractor) and/or free text. */
  responsibleClientId?: string;
  responsibleName?: string;
  resourceAssignments?: ResourceAssignment[];
  /** Remaining working days entered by the user for an in-progress task (status-date forecast). */
  remainingDurationDays?: number;
  /** Start date proposed by resource levelling and accepted by the user (soft "start no earlier than"). */
  levelledStart?: string;
  baselineDurationDays?: number;
  /** Baseline captured by the user (frozen copy of planned dates). */
  baselineStart?: string;
  baselineFinish?: string;
  /** Manual planned start constraint (ISO date). If absent, computed by CPM from project start. */
  plannedStartConstraint?: string;
  actualStart?: string;
  actualFinish?: string;
  status: ConstructionTaskStatus;
  /** BOQ lines whose executed quantities measure this task's progress. */
  boqItemIds: string[];
  /** Weight for project progress aggregation (defaults to duration). */
  weight?: number;
  notes?: string;
}

export interface DailySiteReport {
  id: string;
  projectId: string;
  studyId?: string;
  date: string;
  weather?: string;
  manpowerCount?: number;
  equipmentNotes?: string;
  materialsNotes?: string;
  workDone: string;
  /** Executed quantities recorded on this day (validated field measurements). */
  measurements: Array<{ boqItemId: string; quantity: number; note?: string }>;
  /** Document Center ids for site photos. */
  photoDocumentIds: string[];
  author: string;
  validated: boolean;
  createdAt: string;
}

export type IssueSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IssueKind = 'issue' | 'quality_nc' | 'safety' | 'rfi';

export interface SiteIssue {
  id: string;
  projectId: string;
  studyId?: string;
  kind: IssueKind;
  title: string;
  description?: string;
  severity: IssueSeverity;
  status: 'open' | 'in_progress' | 'closed';
  taskId?: string;
  raisedOn: string;
  closedOn?: string;
  owner?: string;
}

export interface WorkCalendar {
  id: string;
  name: string;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workingWeekdays: number[];
  /** Non-working dates (holidays, closures). */
  holidays: Array<{ date: string; name?: string }>;
  /** Exceptional working dates (e.g. a worked Saturday). */
  workingExceptions?: string[];
}

export type ScheduleResourceType = 'manpower' | 'equipment' | 'material';

/** A schedule resource. Links to existing office records instead of duplicating them. */
export interface ScheduleResource {
  id: string;
  type: ScheduleResourceType;
  name: string;
  /** Unit of the daily quantity (persons, units, m³, t...). */
  unit: string;
  /** Available quantity per working day (capacity). Undefined = unlimited (no conflict check). */
  capacityPerDay?: number;
  staffId?: string;
  equipmentId?: string;
}

export interface ConstructionSettings {
  /** keyed by projectId */
  projectId: string;
  projectStartDate: string;
  baselineCapturedAt?: string;
  /** Data / status date for progress and forecasting. */
  statusDate?: string;
  calendars?: WorkCalendar[];
  defaultCalendarId?: string;
  resources?: ScheduleResource[];
}

// ==========================================
// VRD NETWORKS
// ==========================================

export type VrdNetworkType = 'road' | 'stormwater' | 'sewer' | 'water' | 'lighting' | 'other';

export interface VrdNode {
  id: string;
  label: string;
  /** Projected coordinates (metres, study CRS) – optional when only lengths are known. */
  x?: number;
  y?: number;
  /** Ground level (m). */
  groundZ?: number;
  /** Invert / finished level (m) – pipe invert for gravity networks, axis level for roads. */
  invertZ?: number;
}

export interface VrdSegment {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  /** Explicit length (m). If absent, computed from node coordinates. */
  lengthM?: number;
  /** Pipe internal diameter (mm) for pipe networks. */
  diameterMm?: number;
  /** Manning roughness coefficient n. */
  manningN?: number;
  /** Road carriageway width (m). */
  carriagewayWidthM?: number;
  /** Road pavement structure thickness (m). */
  pavementThicknessM?: number;
  /** Trench width (m) for pipe networks. */
  trenchWidthM?: number;
}

export interface VrdNetwork {
  id: string;
  projectId: string;
  studyId?: string;
  type: VrdNetworkType;
  name: string;
  crs?: string;
  nodes: VrdNode[];
  segments: VrdSegment[];
  /** Design flow (L/s) for capacity check, optional. */
  designFlowLs?: number;
  notes?: string;
  updatedAt: string;
}

// ==========================================
// DRONE MISSIONS (engine adapter: NodeODM)
// ==========================================

export type DroneProcessingState =
  | 'not_submitted'
  | 'engine_not_configured'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface DroneMission {
  id: string;
  projectId: string;
  studyId?: string;
  title: string;
  captureDate: string;
  droneModel?: string;
  flightAltitudeM?: number;
  crs?: string;
  imageCount: number;
  /** Summary of the image QC run before submission. */
  imageQc?: {
    checkedAt: string;
    total: number;
    jpeg: number;
    rejected: Array<{ name: string; reason: string }>;
    totalBytes: number;
  };
  engine: 'nodeodm';
  engineTaskId?: string;
  state: DroneProcessingState;
  progressPct?: number;
  lastMessage?: string;
  /** Products actually returned by the engine (never assumed). */
  products: Array<{ kind: 'orthophoto' | 'dsm' | 'dtm' | 'point_cloud' | 'textured_model' | 'report'; documentId?: string; fileName: string }>;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// AI-ASSISTED DESIGN
// ==========================================

export type DesignScenarioKind = 'compact' | 'balanced' | 'green';

/** Structured brief: produced by the user or proposed by AI, then edited by the user. */
export interface DesignBrief {
  intent: string;
  scenario: DesignScenarioKind;
  /** Target land-use shares in % of AOI (sum ≤ 100). */
  roadSharePct: number;
  greenSharePct: number;
  facilitySharePct: number;
  /** Block (îlot) target dimensions in metres. */
  blockWidthM: number;
  blockDepthM: number;
  /** Street right-of-way width (m). */
  streetWidthM: number;
  /** Building setback from parcel edge (m). */
  setbackM: number;
  /** Average building levels. */
  levels: number;
  /** Target building footprint coverage (CES 0..1) on residential parcels. */
  coverageRatio: number;
  /** Parcels per block (subdivision count along block width). */
  parcelsPerBlock: number;
  source: 'user' | 'ai';
  aiModel?: string;
}

export interface DesignValidationCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'not_evaluated';
  value?: string;
  target?: string;
}

export interface DesignScenarioRecord {
  id: string;
  projectId: string;
  studyId: string;
  name: string;
  brief: DesignBrief;
  /** GeoJSON FeatureCollection (WGS84) of generated geometry, editable (features may be removed / re-typed). */
  geojson: { type: 'FeatureCollection'; features: any[] };
  metrics: Record<string, number>;
  checks: DesignValidationCheck[];
  createdAt: string;
  updatedAt: string;
}
