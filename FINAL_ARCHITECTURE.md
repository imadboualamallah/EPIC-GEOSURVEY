# EPIC-GEOSURVEY — Final Architecture (as implemented)

> 2026-11-23 · يصف هذا الملف البنية **المنفذة فعلاً** بعد الإصلاح، مع حالة كل وحدة.

## 1. Stack
| Layer | Technology |
|---|---|
| UI | React 19 + Vite 8 + Tailwind 4 (SPA) |
| Server | `server.ts` (Express) + `server/engines.ts` (adapters) — dev: Vite middleware, prod: `dist/` |
| Storage | IndexedDB (Dexie, DB `EPIC_Lab_DB_DZ_v2`, **schema v6**) — files in `documentBlobs` |
| Geodesy | `proj4` (EPSG:4326, 3857, 3055, 3056, 30791, UTM 29–32N) |
| External engines (optional, env) | RTKLIB `rnx2rtkp` · Gemini (`GEMINI_API_KEY`) · NodeODM (`NODEODM_URL`) · DWG converter (`DWG_CONVERTER_PATH`) |

## 2. Module tree

```
OFFICE (always visible)
├── Dashboard ............................ IMPLEMENTED (urban KPIs only for urban study types)
├── Projects (parent projects + their studies, safe delete / archive) .. IMPLEMENTED
├── Clients · Field missions · Calendar · Staff & equipment · Billing & expenses .. IMPLEMENTED (unchanged)
├── Document Center (files, versions, categories, preview) ........... IMPLEMENTED
├── Standards (référentiel, audit trail) ............................. IMPLEMENTED (unchanged)
└── Settings (office, TVA, backup/restore, engines status, remove example) .. IMPLEMENTED

ACTIVE PROJECT → STUDY (modules shown according to the Study Type Registry)
├── Project studies (type, modules, client, objectives, urban inputs if relevant) .. IMPLEMENTED
├── EPIC Analysis (GIS)
│   ├── Map & analysis: AOI draw/edit/import, sources (study layers / files / OSM),
│   │   validation, grid, 30 indicators, thematic maps (4 classifications), stats, QC .. IMPLEMENTED
│   └── Layers: GIS/CAD import with explicit CRS, inspect, toggle, export, delete ...... IMPLEMENTED
├── Diagnosis (spatial findings + data gaps + map + AI interpretation) ....... IMPLEMENTED (AI: ENGINE NOT CONFIGURED)
├── Programming (CNERU/Msila grid + 5/10/20-year traceable table) ............ IMPLEMENTED · DATA REQUIRED (population, growth)
├── Decision support (land balance, densities, roads, parking, AMC, scenarios, report) .. PARTIALLY (legacy module, kept)
├── Site suitability (6 facility types, verdict + reasons) .................... PARTIALLY (slope not linked)
├── Topography
│   ├── Survey points & terrain: CSV/TXT/XYZ/POS, GNSS occupations, QC, TIN/IDW DEM,
│   │   contours, slope/aspect, profiles, cross-sections, cut/fill, exports ....... IMPLEMENTED
│   ├── GNSS: RINEX → RTKLIB → solution QC → points ............................ IMPLEMENTED · ENGINE NOT CONFIGURED (RTKLIB)
│   └── Calculations: distance, azimuth, ΔZ, grade, polar, area, traverse ....... IMPLEMENTED
├── VRD (networks, levels, hydraulics, road quantities → BOQ) ................. PARTIALLY (no map drawing of alignments)
├── BOQ & cost (Q × PU, CSV, printable BOQ) .................................. IMPLEMENTED
├── Construction (CPM, Gantt, baseline, daily reports, photos, issues, measured progress) .. IMPLEMENTED
├── Drone & 3D (image QC → NodeODM → products to Document Center) ............. ENGINE NOT CONFIGURED · 3D NOT IMPLEMENTED
├── Digital twin (data inventory + map + planned vs actual) .................. PARTIALLY
├── AI-assisted design (brief → parametric geometry → validation → GeoJSON/DXF) .. PARTIALLY (AI brief: ENGINE NOT CONFIGURED)
└── Parcels (cadastral) ...................................................... IMPLEMENTED (unchanged)
```

## 3. Data model
```
Client
Project (projects) ── clientId
 └── Study (urbanStudies: projectId, studyType, enabledModules, clientId, objectives, urban inputs optional)
      ├── SavedEpicWorkspace (studyId) ── epicResult, AOI, sources, diagnosis
      ├── GisLayer (studyId, crs, source, cadLayerName, units)
      ├── UrbanFacilityItem (studyId)
      ├── VrdNetwork (projectId, studyId)
      ├── DesignScenarioRecord (projectId, studyId)
      └── EpicToProgrammingHandoff (studyId)
Project-level (projectId, optional studyId)
 ├── QuantityTakeoffItem (BOQ; sourceRef; executedQuantity)
 ├── TerrainModelItem · SavedTerrainAnalysis · GnssSession · Parcel
 ├── ConstructionTask · DailySiteReport · SiteIssue · ConstructionSettings
 ├── DroneMission (state, engineTaskId, products → documents)
 ├── DocumentRecord (+ DocumentBlobRecord per version)
 └── SurveyMission · Quote · Invoice · Expense · CalendarEvent
```
Ownership rules (`db/database.ts`):
- Deleting a **study** deletes only study-owned analysis data; project deliverables are detached (kept on the project). The parent project is never deleted.
- Deleting a **project** is refused while dependants exist (`ProjectHasDependenciesError` → archive instead).
- Example data = id namespace `example-*/ex-*`; removal never touches other ids.
- Backup format v6 (all tables + embedded files), validated before restore.

## 4. Code layout (new / changed)
```
src/domain/studyTypes.ts            Study Type Registry (types → default modules, input groups)
src/i18n/nav.ts                     shell translation keys (ar/fr/en)
src/db/database.ts                  schema v6, migration, safe deletion, example namespace, backup
src/services/                       engineStatus, notifications, documentStore, aiService
src/utils/urbanEngine/
  gisFileParser.ts                  single import pipeline (GeoJSON/GPKG/SHP/CSV/XYZ/KML/DXF/DWG)
  dxfParser.ts · layerSemantics.ts · layerImport.ts · crsEngine.ts (no silent CRS)
  classification.ts                 quantile / equal / Jenks / custom
  diagnosisEngine.ts                spatial findings + data gaps
  horizonProgramming.ts             5/10/20-year traceable programme
  siteSuitability.ts                facility suitability
  designEngine.ts                   parametric layout + validation + DXF
src/utils/vrdEngine.ts · boqEngine.ts · constructionEngine.ts · droneImageQc.ts · topoMath.ts (+traverse/polar)
src/core/topography/terrain/surveyImport.ts   survey files, GNSS occupations, cross-sections
server/engines.ts                   Overpass whitelist, Gemini, DWG, NodeODM proxy, engine status
src/components/layout/              Sidebar, TopBar (single project switcher), ModuleGate
src/components/modules/             StudiesView, EpicWorkspaceView, DiagnosisView, SiteSuitabilityView,
                                    HorizonProgrammingPanel, TopographyView, CrossSectionPanel, TopoCalculationsView,
                                    VrdView, QuantitiesCostView, ConstructionView, DroneView, DigitalTwinView,
                                    AiDesignView, AiAssistPanel, DocumentCenterView, EngineStatusPanel
src/components/gis/MiniGeoMap.tsx   lightweight WGS84 renderer (display only)
```

## 5. Data lifecycle
```
RAW (files, OSM, survey, GNSS, images)
 → VALIDATED (CRS explicit, geometry checks, duplicates, missing Z, image QC)
 → PROCESSED (EPIC prep/dedup, DEM/TIN, RTKLIB solution, NodeODM products)
 → ANALYSIS (30 indicators, terrain metrics, hydraulics, CPM)
 → DIAGNOSIS (findings + data gaps)  → PROGRAMMING (5/10/20)  → DESIGN (parametric)
 → EXPORT (GeoJSON, CSV, DXF, GeoTIFF, GPKG, printable BOQ, Document Center)
```
Raw imported collections are kept in the EPIC workspace; derived results are stored separately.

## 6. Status vocabulary (engines)
`success · no_data · invalid_data · engine_not_configured · source_failed · processing_failed · partial` (`types/extended.ts → EngineStatus`).
AI never produces numbers: it receives engine results as JSON and returns text / a brief the user edits.

## 7. Run
```
npm install
npm run dev          # http://127.0.0.1:3000 (Vite middleware)
npm run typecheck
npm test
npm run build && npm start   # serves dist/ on 127.0.0.1:3000
```
Optional engines: copy `.env.example` → `.env.local` and set `GEMINI_API_KEY`, `NODEODM_URL`, `DWG_CONVERTER_PATH`; RTKLIB path in Settings.
