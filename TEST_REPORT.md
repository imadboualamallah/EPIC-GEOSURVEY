# EPIC-GEOSURVEY — Test Report

> تاريخ: 2026-11-23 · Node v26.13.1 · Windows 11 · npm (`npm.cmd`)

## 1. Commands & results

| Command | Result |
|---|---|
| `npm.cmd run typecheck` (`tsc --noEmit`) | ✅ 0 errors (before repair: 5 errors in `App.tsx`) |
| `npm.cmd test` (`tsx --test "src/**/*.test.ts"`) | ✅ 88 tests · 87 pass · 0 fail · 1 skipped (incl. 12 construction-scheduling tests, 2026-11-24) |
| `npm.cmd run build` (`vite build`) | ✅ built — `dist/assets/index-*.js` 1,627 kB (gzip 450 kB), CSS 68 kB |
| `npm.cmd start` (`tsx server.ts --prod`) smoke test | ✅ `GET /` → 200; `/api/system/engines` → all 4 engines `configured:false`; `/api/ai/generate`, `/api/cad/convert-dwg`, `/api/drone/task/:id/info` → 501 `ENGINE_NOT_CONFIGURED` |
| Browser run (`npm run dev`, in-app browser) | ✅ see §3 |

Baseline before repair: 45 tests · 43 pass · 2 fail.

## 2. Test inventory

### New suite `src/repair.test.ts` (27 tests)
| Area | Covered |
|---|---|
| Project creation | park ≠ population/programming; residential keeps population, growth = 0 (not invented); study added to existing project creates no project; custom study + programming requires inputs; legacy `planningStage` mapping |
| Demo / data safety | example ids all in `example-/ex-` namespace; example BOQ owned by project + study; no fake drone volumes; no invented default population |
| Backup | invalid payloads rejected before any write; table counts |
| CRS | projected coords without metadata → `CrsConfirmationRequiredError` with candidate; user CRS reprojects correctly; metric values labelled 4326 / UNKNOWN → null |
| GIS import | non-geographic coords rejected (no invented origin); DXF (layer, entity type, Z, text, unsupported count, DWG rejected); layer semantics; KML; XYZ; study layer builder (CAD layer name, WGS84, area) |
| Security | Overpass whitelist (SSRF URL dropped) |
| Thematic maps | equal interval, quantile, Jenks, custom |
| EPIC / missing data | no schools/health/levels → null indicators; diagnosis reports data gaps, not deficits |
| Site suitability | criteria without data = not evaluated; no_data state |
| Programming | 5/10/20-year projection & housing need formulas; input missing state |
| Topography | survey file import (missing Z, duplicates); CSV missing Z stays NaN; GNSS occupation averaging vs moving epochs; cross-sections on a planar DEM (exact areas, 400 m³); Bowditch traverse closure; polar point |
| VRD | slope, Manning capacity, cover, adverse-slope error; BOQ generation with 0 prices |
| BOQ | Q × PU, totals/TVA, unpriced lines, CSV round trip |
| Construction | CPM duration / critical path / float; dependency cycle; progress only from validated measurements; in-progress task not guessed |
| Design | geometry inside AOI, checks, slope not evaluated, invalid brief refused |
| Notifications / drone QC | notifications only from records; JPEG/EXIF/GPS detection |

### Database suite `src/db/database.test.ts` (5 tests, IndexedDB emulated with `fake-indexeddb`)
| Test | Covered |
|---|---|
| v6 migration | a real v5 database is upgraded: study id stored in `projectId` moved to `studyId`, `studyType` inferred, legacy reports copied to documents (metadata only), nothing deleted |
| Study deletion | parent project kept; layers / VRD / workspace deleted; BOQ line kept and detached to the project |
| Project deletion | refused with dependency counts (invoices, studies); allowed once dependants are gone |
| Example removal | example records and user work inside the example (document + file, BOQ) removed; real project, study, BOQ and settings intact |
| Backup / restore | round trip including document file bytes; invalid backup rejected with no table cleared |

### Existing suites (44 tests)
`gnss.test.ts`, `terrain.test.ts`, `urbanEngine.test.ts`, `dataAcquisition.test.ts`, `urbanMath.test.ts`, `urbanProgrammingEngine.test.ts`, `topoMath.test.ts`.
Changes:
- `urbanEngine.test.ts` "Unified Snapshot…" — was failing (it relied on the app synthesising a city). Now passes an **explicit synthetic test fixture** (`generateSyntheticEpicCitySnapshot`) through `epicGeoOverride`.
- `urbanEngine.test.ts` "parseImportedGisFile…" — removed with the legacy importer (it converted lon/lat into fake local metres).
- `gnss.test.ts` RTKLIB execution — the stub is a `#!/bin/sh` script that Windows cannot execute; the subprocess part is **skipped on win32** (the "unconfigured → strict error" part still runs).

## 3. Manual browser checks (in-app browser, fresh IndexedDB)
| Scenario | Result |
|---|---|
| App start | ✅ dashboard renders; only console message = Vite HMR websocket (HMR disabled in middleware mode, pre-existing) |
| Create "Public park" project | ✅ no population/household fields; sidebar shows only EPIC, Topography, VRD, BOQ (+ office) |
| Visit all office & project modules | ✅ no runtime errors |
| VRD sewer network (3 nodes pasted) → save → generate BOQ | ✅ L = 100 m; BOQ lines Ø300 100 ml, 3 manholes, trench 168 m³ (hand-checked), prices "unpriced" |
| Settings → engine status | ✅ RTKLIB / Gemini / NodeODM / DWG = "Engine not configured" |
| Switch to English | ✅ `<html lang="en" dir="ltr">`, English navigation |
| Load example → run EPIC on study layers | ✅ 60 cells; "Building layer not loaded" (zoning polygons are no longer counted as buildings) |
| Diagnosis / Programming / DSS / Suitability / AI design on example | ✅ deficits with standard citations; 5/10/20 table with "growth rate = 0" warning; design generated (63 blocks, FAR 0.65, road check fail vs target); "AI engine not configured" |
| Document Center upload | ✅ file stored, v1, status editable |
| Remove example project | ✅ example records + example document removed; real project, its VRD network and BOQ lines intact |

## 4. Failures / warnings
- No failing tests.
- Vite warning fixed (`__dirname` → `import.meta.dirname`).
- Bundle > 500 kB (no code splitting) — performance warning, not an error.

## 5. Remaining limitations
- Dependency resolution: the old `esbuild@^0.25` pin conflicted with Vite 8 (peer `^0.27 || ^0.28`). It is now `^0.28.0`; `npm install` and `npm ci` succeed without flags (single deduplicated esbuild 0.28.2). npm prints an `install-scripts` notice (esbuild/protobufjs postinstall not auto-approved by npm policy); tests, build and start work regardless.
- RTKLIB real-binary test cannot run on Windows with the POSIX stub (needs a Windows stub or a real `rnx2rtkp.exe`).
- Gemini, NodeODM and DWG conversion were tested only in the "not configured" state (no keys / services available).
- No end-to-end UI test framework (Playwright etc.) in the project.

## 6. Construction scheduling (2026-11-24)
`src/utils/scheduling/scheduling.test.ts` — 12 tests: calendars (weekends, holidays, Sun–Thu), CPM FS/SS/FF/SF with hand-computed dates and floats, milestones / elapsed lag / lead / constraint, WBS roll-up + summary-link warning + cycle detection, legacy compatibility, status date and remaining duration, progress 720/1250 = 57.6 % from validated reports with baseline variance, resource conflicts + levelling, schedule health, CSV / MSPDI / P6 XML / IFC 4.3 round trips, import warnings, report HTML. Manual UI flow: see PROGRESS.md.
