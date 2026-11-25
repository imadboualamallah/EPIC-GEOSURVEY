# EPIC-GEOSURVEY — Progress

## 2026-11-23 — Architecture audit
`ARCHITECTURE_AUDIT.md`: full audit (sections A–T, severity per issue).

## 2026-11-23 — Platform repair (see `REPAIR_REPORT.md`, `FINAL_ARCHITECTURE.md`, `TEST_REPORT.md`)
- Data safety (no destructive demo reset, safe study/project deletion, validated backup/restore), Dexie v6 migration.
- Study Type Registry, single project creation flow, single active project context.
- EPIC Analysis as the single GIS (layer manager, DXF/KML/XYZ import, explicit CRS), honest indicators.
- Diagnosis, 5/10/20-year programming, site suitability, topography (survey files, cross-sections, traverse),
  VRD, BOQ, construction monitoring, drone (NodeODM adapter), AI (Gemini, server-side), Document Center.

## 2026-11-24 — Database tests and dependency pin
- `fake-indexeddb` (dev) + 5 database tests (migration, deletion rules, example isolation, backup).
- `esbuild` pinned to `^0.28.0`; `npm install` works without flags.

## 2026-11-24 — Open Planner Studio workflow integrated into Construction
See `OPEN_PLANNER_INTEGRATION.md`.
- **Engine** (`src/utils/scheduling/`): working-day calendars, WBS, FS/SS/FF/SF with lags (work/elapsed),
  soft start constraints, status date + actuals + remaining duration, CPM (ES/EF/LS/LF, total/free float,
  critical path, driving predecessor), baseline & variance, progress from validated BOQ quantities,
  resource loading / conflicts / levelling, schedule health, CSV · MS Project XML · P6 XML · IFC 4.3, HTML reports.
- **UI**: Construction is a planning workspace — editable WBS grid + Gantt (move, resize, link by drag,
  expand/collapse, critical path, baseline bars, status-date line), task editor, resources (linked to
  Staff/Equipment), calendars, progress & variance, daily reports, issues, reports, AI explanation (read-only).
- **Integration**: same Project/Study; tasks ↔ BOQ lines ↔ validated site reports ↔ photos (Document Center);
  contractors = office Clients; no new project model, no new table.
- **Validation**: typecheck 0 errors · 88 tests (87 pass, 1 Windows-only skip) · build OK ·
  manual flow verified in the browser (create construction project → calendar + holiday → WBS → tasks →
  dependencies → Gantt drag edits → CPM → baseline → BOQ link → validated reports → 57.6 % progress →
  variance → resources → conflicts → levelling → report → 4 exports), in English and Arabic (RTL).

### Next recommended step
Time-phased actual progress (S-curve per status date) and import validation against real files exported
by MS Project / Primavera P6. Not started per instructions: Cityseer, Open Infra Studio, OpenDroneMap.
