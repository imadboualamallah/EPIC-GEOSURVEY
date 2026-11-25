# Open Planner Studio — Integration into EPIC-GEOSURVEY

> 2026-11-24 · EPIC-GEOSURVEY remains the main application. Construction became a planning workspace
> whose workflow is adapted from Open Planner Studio (OPS).

## 1. Source

| | |
|---|---|
| Repository | https://github.com/OpenAEC-Foundation/open-planner-studio |
| Version inspected | `package.json` 2026.48.0 |
| Commit | `6e5e9e09737539e6b7ee809a76ded0520223bd19` (2026-11-23) |
| License | **LGPL-3.0-or-later** (`LICENSE` = LGPL-3.0 text, `LICENSE.GPL` = GPL-3.0 text). No per-file copyright headers in the inspected sources. |
| Inspected | `src/engine/scheduler/` (CPMSolver.ts 2 674 lines, relationMath.ts, CalendarEngine.ts, ResourceLeveler.ts, ResourceLoad.ts), `src/types/` (task, sequence, resource, calendar, baseline), `src/services/` (csv, msproject/mspdi, p6/p6xml, ifc writer/reader), `src/engine/reports/` (dcmaAssessment, progressCurve), `docs/adr/*` (scheduling conventions), MCP (`src/services/mcp`, `src-tauri/src/mcp_bridge.rs`). |

## 2. What was reused — and what was not

**No OPS source code was copied into EPIC-GEOSURVEY.** Nothing in this repository is a derivative
work of OPS code, so the LGPL-3.0 copyleft obligations for modified library code do not apply.
OPS is credited here because its **workflow, concepts and file-format field mappings** guided the design.

Why the code was not copied:
- the OPS solver runs on a **minute-level time axis** with work-time bands and P6 / MS Project
  "convention profiles" (dozens of edge-case rules documented in ADRs 0010–0031); EPIC needs a
  day-granular engine on its existing entities;
- the solver is tightly coupled to OPS's own `Task` / `Sequence` / `Project` / store types — copying
  it would have introduced a second, competing project model (explicitly not wanted);
- OPS source comments are in Dutch and follow a "no comments" ADR; adapting it file-by-file would
  have produced a hybrid that is harder to maintain than a focused implementation.

| OPS concept (inspected) | EPIC-GEOSURVEY implementation (original code) |
|---|---|
| `Sequence` FS/SS/FF/SF, lag in days, `lagUnit` WORKTIME / ELAPSEDTIME (IFC `IfcTaskDurationEnum`), lag on predecessor calendar by default | `TaskDependency` in `types/extended.ts`; forward/backward formulas in `utils/scheduling/cpm.ts` |
| P6 "soft" date constraints (lower bound in forward pass) | `plannedStartConstraint` = start-no-earlier-than; Gantt "move" writes it |
| Status (data) date pushes remaining work; actual dates pin progressed tasks ("progress as MS Project", ADR 0025) | `statusDate`, `actualStart/Finish`, `remainingDurationDays` in the CPM forward pass |
| WBS summaries rolled up from children; links on summaries expanded | roll-up implemented; links on summaries **ignored with a warning** (no expansion) |
| Work calendars + holidays + exceptions | `WorkCalendar` + `WorkCalendarEngine` (day granularity) |
| Resource types LABOR / EQUIPMENT / MATERIAL …, histogram, levelling by delaying work | `ScheduleResource` (manpower / equipment / material), loading, conflicts, serial levelling (`resources.ts`) |
| Baseline per task | `baselineStart/Finish/DurationDays` + `captureBaseline` |
| DCMA-style schedule health report | subset of 11 deterministic checks (`progress.ts → computeScheduleHealth`) |
| MSPDI writer: `PredecessorLink/Type` 0=FF 1=FS 2=SF 3=SS, `LinkLag` in tenths of minutes, `LagFormat` 7/8 | same public-schema mapping in `interop.ts` |
| P6 XML writer: `Finish to Start` … relationship labels, `APIBusinessObjects` V23.12 namespace | same public-schema mapping in `interop.ts` |
| IFC 4.3 as native format (`IfcWorkSchedule`, `IfcTask`, `IfcTaskTime`, `IfcRelSequence`, `IfcLagTime`, `IfcRelNests`, `IfcRelAssignsToControl`) | IFC 4.3 (IFC4X3_ADD2) export + import subset in `interop.ts` |
| MCP server (AI reads/edits the schedule with safety switches) | **not integrated** – AI gets a **read-only** JSON snapshot through the existing `AiAssistPanel` (Gemini, server-side) |

All new files carry an SPDX header and a comment stating "EPIC-GEOSURVEY original code" and the
OPS workflow attribution, so adapted concepts and original code are distinguishable.

## 3. New / changed EPIC-GEOSURVEY components

```
src/utils/scheduling/
  calendar.ts     working-day arithmetic, presets (Sun–Thu, Mon–Fri, Sat–Thu, 7 days)
  cpm.ts          WBS build, FS/SS/FF/SF + lags, constraints, status date, actuals,
                  forward/backward pass, total & free float, critical path, driving predecessor
  resources.ts    loading per day, conflicts, serial levelling proposals
  progress.ts     planned %, actual % (validated quantities only), variance, baseline, health checks
  interop.ts      CSV, MS Project XML, Primavera P6 XML, IFC 4.3 — export + import subset
  reports.ts      printable HTML reports with generated SVG Gantt (no screenshots)
  scheduling.test.ts  12 tests with hand-computed dates
src/components/construction/
  ScheduleGantt.tsx   editable WBS grid + Gantt (move, resize, link-by-drag, expand/collapse, critical path)
  TaskEditor.tsx      task details, dependencies, calendar, constraint, contractor, resources, BOQ, actuals
  ResourcesPanel.tsx  resources linked to Staff / Equipment records, histogram, levelling
  CalendarsPanel.tsx  work week, holidays, worked exceptions, default calendar
  SiteRecordsPanel.tsx  daily reports + issues (moved unchanged from the previous view)
src/components/modules/ConstructionView.tsx   planning workspace (tabs below)
src/utils/constructionEngine.ts               compatibility layer → delegates to utils/scheduling
src/types/extended.ts                         ConstructionTask / ConstructionSettings extended (no new table)
```

## 4. Integration architecture (no duplicated project data)

```
Project (projects) ──── ConstructionSettings (projectId): start, status date, calendars, resources, baseline date
 └─ Study (construction_project or any study with the Construction module)
     └─ ConstructionTask (projectId, studyId)
          ├─ parentId / wbsGroup / sortIndex ........ WBS
          ├─ dependencies [FS|SS|FF|SF, lag, unit] .. logic
          ├─ calendarId → WorkCalendar
          ├─ responsibleClientId → Client (contractor)  (+ free text)
          ├─ resourceAssignments → ScheduleResource → Staff / Equipment (or material)
          ├─ boqItemIds → QuantityTakeoffItem (BOQ) ─┐
          └─ baseline*, actual*, remainingDuration   │
DailySiteReport (validated) ── measurements → executed quantity per BOQ line ─┘ → actual %
                            └─ photos → DocumentRecord (Document Center)
SiteIssue (issue / quality NC / safety / RFI) → optional task link
```
- One schedule per project; stored in the existing `constructionTasks` / `constructionSettings`
  tables (Dexie schema unchanged; new fields are optional → old data stays valid).
- Legacy tasks (`predecessorIds`, no calendar) are read as FS+0 on a 7-day calendar = previous behaviour.

### Workspace tabs
Schedule · Progress & variance · Resources · Calendars · Daily reports · Issues & quality · Reports

### Progress rule (example from the brief, covered by a test)
Task "Road excavation" ↔ BOQ "Excavation 1 250 m³"; validated reports 400 + 320 m³ (an unvalidated
500 m³ report is ignored) → **720 / 1 250 = 57.6 %**. An in-progress task without validated
measurements shows **"not measured"** — it is never estimated.

## 5. Import / export support (partial — stated honestly)

| Format | Export | Import | Covered fields | Not covered |
|---|---|---|---|---|
| CSV (`;`, UTF-8 BOM) | ✅ | ✅ | WBS, code, name, duration, milestone, start/finish, predecessors `A10SS+2`, `…e` elapsed, responsible, actuals, actual %, baseline, float, critical | calendars, resources |
| MS Project XML (MSPDI) | ✅ | ✅ | tasks, WBS/outline, duration (8 h/day), milestone/summary, % complete (only when measured), actuals, SNET constraint, notes, predecessor links + lag (work/elapsed), baseline 0, 1 base calendar (work week + holidays), resources (work/material, max units), assignments (units) | other constraint types (reported), multiple calendars, cost, timephased data, custom fields, hour-level durations (rounded + warning) |
| Primavera P6 XML | ✅ | ✅ | WBS nodes, activities (Task Dependent / Start Milestone), planned duration/dates, status, actuals, physical % (when measured), SNET constraint, relationships + lag | calendars, resources & assignments, codes/UDFs, LOE/WBS-summary activity types (imported as normal tasks + warning), XER |
| IFC 4.3 (IFC4X3_ADD2) | ✅ | ✅ | `IfcWorkSchedule`, `IfcTask` (+ status, milestone), `IfcTaskTime` (schedule/early/late dates, floats, critical, status time, actuals, remaining, completion), `IfcRelSequence` + `IfcLagTime`, `IfcRelNests` (WBS), `IfcRelAssignsToControl`, `IfcRelDeclares` | `IfcWorkCalendar`, resources, owner history, units context, property sets, percentage lag (reported) |
| `.mpp` / `.xer` | ❌ | ❌ | — | binary MS Project and P6 XER not supported |

Imports show a preview (counts + warnings) and the user chooses **Append** or **Replace**.
Tasks without predecessors keep their file start date as a soft constraint; all other dates are recomputed by the CPM.

## 6. Limitations
- Day granularity only (no hours, shifts, or part-day lags).
- Relationships on summary tasks are ignored (warning) instead of being expanded.
- Constraints: only "start no earlier than" (+ levelled start); no MSO/MFO/FNLT, no ALAP, no hammocks, no task splitting.
- One baseline per task (no baseline history).
- Resources: units per working day, no cost rates, no resource calendars, no curves; levelling is a serial heuristic (earliest start → least float), not an optimiser.
- Health checks are a DCMA-inspired subset (11 checks), not a certified DCMA 14-point assessment.
- Actual progress history is not time-phased (no S-curve of actuals per date).
- No MCP server: AI is read-only explanation via the existing Gemini panel ("engine not configured" without `GEMINI_API_KEY`).
- Gantt editing: move (soft constraint), resize, link FS by drag; other link types and lags are edited in the task editor.
- Interoperability is partial (see §5) and tested by round-trip in `scheduling.test.ts`, not against files produced by MS Project / P6 themselves.
