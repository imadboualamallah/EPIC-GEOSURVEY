# EPIC-GEOSURVEY — Architecture Audit

> تاريخ الفحص: 2026-11-23 · نطاق الفحص: `package.json`, `vite.config.ts`, `server.ts`, `src/**`, `public/**`, `.aistudio/**`
> هذا التقرير وصفي فقط — لم يُعدَّل أي ملف في المشروع.
> التصنيف: **CRITICAL** (يُفسد البيانات أو يعطي نتائج خاطئة/مزيفة) · **HIGH** (خلل بنيوي يمنع الهدف المطلوب) · **MEDIUM** (عدم اتساق / دين تقني) · **LOW** (تجميلي / تنظيف)

---

## A. Current Architecture

### A.1 المكدس التقني
| الطبقة | التقنية |
|---|---|
| Frontend | React 19 + Vite 8 + Tailwind 4 (SPA واحد) |
| Backend | `server.ts` — Express + Vite middleware (dev) / static `dist` (prod) |
| التخزين | IndexedDB عبر Dexie (`EPIC_Lab_DB_DZ_v2`, 23 جدولاً, 5 نسخ schema) + `localStorage` (معرّف الدراسة النشطة فقط) |
| الإسقاطات | `proj4` |
| استيراد GIS | `shpjs` (Shapefile)، parser GPKG على الخادم، parsers يدوية لـ GeoJSON/CSV/KML |
| GNSS | تنفيذ ثنائي RTKLIB الحقيقي (`rnx2rtkp`) على الخادم عبر `execFile` |
| AI | `@google/genai` مثبّت **لكن غير مستخدم إطلاقاً** |

### A.2 حجم الشيفرة
~50 ألف سطر TS/TSX. أكبر الملفات: `EpicUrbanAnalysisView.tsx` (2679)، `TerrainAnalysisView.tsx` (2367)، `epicAnalysisEngine.ts` (2120)، `FacilitiesProgrammingView.tsx` (1904)، `types/index.ts` (1825)، `UrbanGisView.tsx` (1785)، `epicSourcesEngine.ts` (1609).

### A.3 البنية الفعلية
```
App.tsx  (God component: 1117 سطر)
 ├─ 23 useState لكل جداول Dexie (تُحمَّل كاملة في الذاكرة عند الإقلاع)
 ├─ ~40 handler CRUD متطابق (put → toArray → setState)
 ├─ activeUrbanSnapshot = computeUnifiedUrbanProjectSnapshot(...)   ← يعيد تشغيل محرك EPIC كاملاً داخل useMemo
 ├─ Routing = activeTab (string) + سلسلة {activeTab === 'x' && <View/>}
 └─ Views (components/modules/*) تتلقى البيانات كـ props وتكتب مباشرة عبر handlers

src/utils/urbanEngine/*   ← محركات حسابية (EPIC, برمجة, ديموغرافيا, عقار/سكن/طرق, AMC, سيناريوهات, تنظيم, تصدير)
src/core/topography/*     ← GNSS (RINEX/POS/RTKLIB/QC) + Terrain (TIN/IDW/DEM/contours/profiles/cut-fill/exporters)  ← الجزء الأنظف
src/data/*                ← معايير CNERU/Msila + مشروع تجريبي
src/db/database.ts        ← schema + seed تجريبي ثانٍ + backup/restore
```

### A.4 القائمة الجانبية مقابل الوحدات
| Tab | View | الحالة |
|---|---|---|
| dashboard | DashboardView | موجود |
| clients | ClientsView | موجود |
| urban_studies / dossiers | UrbanStudiesView **أو** ProjectsView (زر تبديل) | نظامان للمشاريع في صفحة واحدة |
| epic_analysis | EpicUrbanAnalysisView | المحرك الرئيسي |
| urban_gis | UrbanGisView | **GIS ثانٍ مكرر** |
| programming | FacilitiesProgrammingView | موجود |
| urban_dss | UrbanEngineeringDssView | يتداخل مع programming |
| referentiel | ReferentielManagerView | موجود |
| parcelles | ParcelsView (+CadastralMapModal) | موجود |
| gnss_rtk | GnssRtkView (+TerrainAnalysisView) | حقيقي |
| calculs | TopoCalculationsView | بدون i18n |
| terrain_drone | TerrainDroneView (+TerrainAnalysisView) | Drone = سجل بيانات وصفية فقط |
| quantities | QuantitiesCostView | "VRD" = جدول كميات |
| archive **و** documents | ArchiveView **نفس المكوّن مرتين** | مكرر |
| personnel | StaffEquipmentView | موجود |
| factures | BillingView / ExpensesView | موجود |
| missions, planning, materiel, depenses | موجودة كـ routes لكن **غير موجودة في القائمة** | يتيمة |
| — | `EpicGeoAiWorkbench.tsx` (1133 سطر) | **غير مستورد = dead code** |
| — | Construction Monitoring | **غير موجود** |
| — | AI Design / Gemini | **غير موجود** |
| — | VRD module مستقل | **غير موجود** |

---

## B. Main Problems (ملخص)

1. **لا يوجد مفهوم "Project" عام**: كل مشروع يُنشأ عبر الـ Launcher هو فعلياً `UrbanStudy` بحقول POS/PDAU إجبارية (population, zoning, COS/CES, householdSize, programmingConfig). نوع الدراسة محصور في `planningStage` بخمس قيم عمرانية فقط.
2. **نموذجا مشروع متوازيان**: `Project` (ملف مسح عقاري) و `UrbanStudy` (دراسة عمرانية)، والوحدات تخلط بين `projectId` و `studyId`.
3. **بيانات وهمية تظهر كنتائج حقيقية**: شبكة ارتفاعات ثابتة 5×5 في Drone، إشعارات ثابتة، تسلسل طرق مفترض حسب الترتيب، تقسيم zoning افتراضي، سكان افتراضيون 18500.
4. **تكرار المحركات**: GIS مرتين، import parser مرتين، cut/fill مرتين، معايير التجهيزات في 3 أماكن، Project creation في 3 أماكن، Snapshot يُحسب مرتين.
5. **وحدات مطلوبة غير موجودة**: CAD import، Construction Monitoring، VRD حقيقي، معالجة Drone، AI Design، Document Center حقيقي.
6. **أخطاء TypeScript فعلية (5)** تعني أن props مهمة تُمرَّر ولا تُستعمل (مثلاً كميات كل المشاريع تظهر معاً).
7. **i18n ناقص**: 1511 نصاً مضمّناً عبر `msg(ar, fr, en?)`، 130 منها بلا إنجليزية (تظهر بالفرنسية)، 118 ternary `ar ? : fr` بلا إنجليزية، صفحات كاملة بلغة واحدة.

---

## C. Critical Bugs

| # | الخطورة | المشكلة | الموقع |
|---|---|---|---|
| C1 | **CRITICAL** | زر "Reset demo" في الإعدادات ينفّذ `db.delete()` ثم يزرع بيانات تجريبية → **يمسح كل بيانات المكتب الحقيقية** (عملاء، فواتير، مشاريع) ويستبدلها بالـ demo. | `SettingsModal.tsx:137-152`, `database.ts:182` |
| C2 | **CRITICAL** | Drone/MNT: حساب الحفر/الردم والارتفاعات min/max يعتمد على مصفوفة `elevationGrid` ثابتة 5×5 مكتوبة يدوياً — نفس النتيجة لكل نموذج ولكل مشروع. | `TerrainDroneView.tsx:97-108` |
| C3 | **CRITICAL** | حذف دراسة يحذف أيضاً `Project` المرتبط (`db.projects.delete(projectId)`) حتى لو كان عليه فواتير/مهام/قطع → سجلات يتيمة. ولا يحذف `terrainModels`, `gnssSessions`, `terrainAnalyses`, `parcels`. | `database.ts:158-180` |
| C4 | **CRITICAL** | `quantityItems.projectId` يُخزَّن فيه **studyId** (`QuantitiesCostView.tsx:144`, `exampleProjectData.ts:459`) بينما `terrainModels.projectId` يُخزن فيه مرة studyId (`TerrainDroneView.tsx:114`) ومرة projectId (`exampleProjectData.ts:484`). الحذف يعتمد على هذا الخلط. | عدة ملفات |
| C5 | **HIGH** | `QuantitiesCostView` لا يقبل `selectedStudyId` (خطأ TS) → يعرض ويجمع **كميات كل المشاريع** معاً، والإجمالي/TVA خاطئ لكل مشروع. | `App.tsx:954`, `QuantitiesCostView.tsx` |
| C6 | **HIGH** | `UrbanEngineeringDssView` لا يقبل `savedEpicWorkspace` (خطأ TS) → يعيد حساب snapshot بدون نتيجة EPIC المحفوظة؛ نتائج DSS قد تختلف عن Programming لنفس الدراسة. | `App.tsx:882`, `UrbanEngineeringDssView.tsx:122` |
| C7 | **HIGH** | `UrbanStudiesView` لا يقبل `selectedStudyId` → تحديد محلي منفصل عن الدراسة النشطة العامة. | `App.tsx:798` |
| C8 | **HIGH** | `onOpenProjectLauncher` يُمرَّر لـ Dashboard و Programming ولا يُعرَّف في props → أزرار "افتح مشروعاً" المتوقعة غير موصولة. | `App.tsx:751, 864` |
| C9 | **HIGH** | Overpass proxy يقبل قائمة `mirrors` من العميل ويجلب أي URL `http(s)` → **SSRF** والخادم يستمع على `0.0.0.0` بلا مصادقة. | `server.ts:176-180` |
| C10 | **HIGH** | `computeUnifiedUrbanProjectSnapshot` (يشغّل Random Forest + 30 مؤشراً) داخل `useMemo` في App، تابع لـ `language`, `facilities`, `parcels`… → إعادة تشغيل كاملة على الـ main thread عند كل تعديل أو تغيير لغة. ويُحسب مرة ثانية داخل DSS. | `App.tsx:644`, `projectSnapshot.ts:380,423` |
| C11 | **MEDIUM** | `restoreDatabaseBackup` يمسح كل الجداول ثم `bulkAdd` بدون تحقق من schema/version؛ أي ملف ناقص = فقدان بيانات. | `database.ts:912` |
| C12 | **MEDIUM** | `resolveRtklibExecutable` يقبل `rtkpost.exe` (تطبيق GUI وليس CLI) → فشل صامت أو تعليق. المسار يأتي من query العميل. | `rtkpost.ts:81` |
| C13 | **MEDIUM** | `npm start` = `node server.ts` — لا يعمل بدون دعم TS في Node؛ و `build` لا يبني الخادم؛ `clean` يحذف `server.js` غير موجود. | `package.json` |
| C14 | **MEDIUM** | Notification badge = `5` افتراضياً بينما القائمة 4 عناصر ثابتة. | `TopBar.tsx:39,152` |

---

## D. Data Model Problems

### D.1 مقارنة الكيانات المطلوبة بالموجودة
| الكيان | الحالة | ملاحظة |
|---|---|---|
| Project | ⚠ موجود لكن بمعنى "Dossier مسح عقاري" | `ProjectType` = bornage/levee_topo/… + pos_pau |
| Study | ⚠ `UrbanStudy` فقط | مخصّص POS/PDAU، لا يوجد Study عام |
| Client | ⚠ | `Project.clientId` موجود، `UrbanStudy` **بلا clientId**؛ Launcher يُنشئ Project بـ `clientId: ''` |
| Location | ❌ | نص حر (`location`, `commune`, `wilaya`)؛ لا geometry موحّدة للمشروع (`boundaryGeoJson` string في Study + `aoiRing` في EpicWorkspace + polygon في UrbanGis) |
| Study Type / Scope | ❌ | `planningStage` بخمس قيم عمرانية |
| Mission | ✅ `SurveyMission` | مرتبط بـ Project فقط |
| Layer | ⚠ مزدوج | `GisLayer` (coords محلية/أي شيء `coordinates: any`) و `EpicGeoCollection` (GeoJSON WGS84) |
| Dataset | ❌ | لا كيان؛ البيانات المستوردة تُخزَّن داخل `SavedEpicWorkspace.uploadedCollection` |
| Analysis | ⚠ | `epicResult` داخل workspace + `SavedTerrainAnalysis` منفصل |
| Indicator | ✅ `EpicIndicatorKey` (30) | |
| Diagnosis | ⚠ `UrbanDiagnosisSummary` | أعداد فقط بلا مواقع |
| Program | ⚠ `ProgrammingSynthesis` | يُحسب ولا يُحفظ كنسخة |
| Survey | ⚠ `GnssSession` + `TerrainSurveyPoint` | لا Survey عام (محطة شاملة/CSV) |
| Document / Report | ⚠ `TechnicalReport` | سجل وصفي، لا ملف |
| Invoice / Quote | ✅ | |
| BOQ | ⚠ `QuantityTakeoffItem` | بلا planned/actual |
| Task / Issue | ❌ | غير موجودين |
| Scenario | ⚠ `PlanningScenario` داخل `UrbanStudy.dssState` | |

### D.2 مشاكل محددة
- **[CRITICAL]** خلط `projectId`/`studyId` (انظر C4). مفتاح الربط غير متّسق بين `quantityItems`, `terrainModels`, `terrainAnalyses`, `gnssSessions`, `parcels`.
- **[HIGH]** `UrbanStudy.dssState` = كيس من 20+ حقل اختياري (roads, parking, MCA, sites, scenarios, regulatory, epicConfig…) — schema بلا حدود.
- **[HIGH]** `SavedEpicWorkspace` يخزّن `rawCollection` + `uploadedCollection` + `baselineCollection` + `epicResult` (الذي يحتوي buildings/roads مرة أخرى) → تضخم IndexedDB وتكرار مصدر الحقيقة.
- **[MEDIUM]** `GisFeature.coordinates: any` و `properties: Record<string, any>` — لا نوع geometry ولا CRS لكل feature.
- **[MEDIUM]** `householdSize` مكرر: `UrbanStudy.householdSize` و `programmingConfig.tol`، وقيم افتراضية مختلفة: `7.35` (CNERU) في `urbanStandardsDZ.ts:22`، و `5.0` في `projectSnapshot.ts:352,493`, `urbanMath.ts:549`, المثال.
- **[MEDIUM]** `UrbanStudy.ratios/totalDwellings` مخزّنة (derived) بدل حسابها → تتعارض مع ما يحسبه المحرك.
- **[MEDIUM]** Labels ثنائية اللغة داخل البيانات (`labelAr/labelFr`, `noteAr/noteFr`, `priorityAlertsAr/Fr` — 82 موضعاً) بلا إنجليزية، وتُخزَّن في DB.
- **[LOW]** أسماء مختلطة فرنسية/إنجليزية في enums (`en_cours`, `impayee` vs `available`, `Good`).

---

## E. Project / Study Problems

- **[CRITICAL]** النظام يفترض أن كل مشروع = دراسة عمرانية POS/PDAU. `createEmptyProjectWorkspace` يُنشئ دائماً `UrbanStudy` بـ zoning, ratios, programmingConfig (`tauxAccroissementPct: 2.1`, `horizonAnnees: 10`, `preferredSource: 'cneru_1995'`) و `Project.type` لا يخرج عن `pos_pau|lotissement_zac|renovation_urbaine`. (`exampleProjectData.ts:47-181`)
- **[HIGH]** لا يمكن إنشاء "تهيئة حديقة"، "دراسة طريق"، "VRD"، "تجهيز عمومي"، "مشروع بنية تحتية" — لا Study Type عام ولا Scope ولا Modules مفعّلة حسب النوع.
- **[HIGH]** ثلاثة مسارات لإنشاء المشروع بنتائج مختلفة:
  1. `ProjectLauncherModal` → Project + UrbanStudy + EpicWorkspace.
  2. `UrbanStudiesView` form → UrbanStudy فقط، بلا Project ولا Workspace، مع `DEFAULT_ZONING` مُختلق (30/12/15/20/13/6/4 %).
  3. `ProjectsView` (TopBar "+ مشروع") → Project فقط بلا Study.
- **[HIGH]** `UrbanStudiesView` يستقبل `clients` ولا يستعملها — لا ربط عميل بالدراسة.
- **[MEDIUM]** "Active project" يظهر في: `ProjectWorkspaceBar` (فوق **كل** الصفحات بما فيها العملاء والفواتير والموظفين)، ومحدّد دراسة داخلي في EpicUrbanAnalysis, FacilitiesProgramming, UrbanEngineeringDss, UrbanStudies، وحقل `projectId` في Quantities/TerrainDrone يُعبَّأ تلقائياً بـ `studies[0]`.
- **[MEDIUM]** القيم الافتراضية الصامتة: `projectId || studies[0]?.id || 'study-001'` (`QuantitiesCostView.tsx:144`, `TerrainDroneView.tsx:114`).

---

## F. GIS Problems

- **[HIGH] GIS مكرر**: `UrbanGisView` (1785 سطراً) نظام خريطة SVG ثانٍ بإحداثيات محلية مبنية على أصل ثابت `STUDY_ORIGIN_METERS = {x: 504250, y: 364750}` و `STUDY_ORIGIN_LATLON = {36.758, 2.952}` (الشراقة) — أي مشروع خارج الجزائر العاصمة يُعرض خطأً. (`urbanMath.ts:391-412`)
- **[HIGH] Import parsers مكررة وغير متكافئة**:
  - `parseMultiFormatGisFile` (EPIC): GeoJSON, Overpass JSON, Shapefile, GPKG, CSV — **بلا KML**.
  - `parseImportedGisFile` (UrbanGis, `spatialCoverageEngine.ts:202`): GeoJSON, CSV, KML — **بلا SHP/GPKG**.
- **[HIGH] لا يوجد استيراد CAD إطلاقاً** (انظر G.2).
- **[MEDIUM]** Shapefile: `.shp` وحده لا يكفي لـ shpjs (يحتاج zip مع dbf/prj)؛ و layers متعددة تُدمج في collection واحدة → **يضيع اسم الطبقة**. (`gisFileParser.ts:174-186`)
- **[MEDIUM]** CSV: كشف الأعمدة بالاسم فقط (`x|lon|...`)؛ لا اختيار CRS للـ CSV المسقط؛ WKT يدعم POINT/LINESTRING/POLYGON فقط (لا MULTI*).
- **[MEDIUM]** في UrbanGis: إنشاء طبقة يدوية بدون geometry يولّد **مستطيلاً افتراضياً 240×180م** حول مركز الشاشة. (`UrbanGisView.tsx:450-470`)
- **[MEDIUM]** CRS: خيار CRS في UrbanGis للعرض فقط؛ `GisLayer.crs` نص حر غير مستعمل في التحويل.
- **[LOW]** لا مكتبة خرائط (Leaflet/MapLibre/OpenLayers) — خريطتان مبنيتان يدوياً بـ SVG + tiles، مع أداء محدود للطبقات الكبيرة.

---

## G. Urban Analysis Problems (EPIC Engine)

### G.1 ما هو موجود فعلاً ✅
AOI (رسم/استيراد GeoJSON)، Overpass مع mirrors/retry، GeoJSON/SHP/GPKG/CSV، دمج وإزالة تكرار المباني، شبكة خلايا، **30 مؤشراً فعلياً** (`EpicIndicatorKey`)، Random Forest، thematic modes، إحصاءات، QC (`epicQualityEngine.ts`)، change detection، تصدير GeoJSON/CSV. NDVI/NDBI تبقى `null` بدون raster (لا تُختلق — جيد).

### G.2 المشاكل
- **[HIGH] Random Forest دائري (circular validation)**: الـ seed labels تُشتق من `score` المركّب من نفس المؤشرات (`assignSeedLabels`, `epicAnalysisEngine.ts:966-990`) ثم يُدرَّب RF عليها ويُقاس بـ accuracy/kappa → دقة مرتفعة شكلياً لا تعني صحة التصنيف. يجب عرضها كـ "consistency" لا "validation" ما لم تكن هناك labels يدوية/مرجعية.
- **[HIGH] غياب البيانات = عجز**: `dist_school`/`dist_health` تأخذ `cap = 5000م` عند عدم وجود أي مدرسة/مستشفى في البيانات (`:675-677`) → التشخيص يعلن "عجز تربوي/صحي" بينما الحقيقة "طبقة التجهيزات غير مستوردة". وتجاهل التجهيزات خارج AOI مباشرة (edge effect).
- **[HIGH] التشخيص بلا مواقع**: `UrbanDiagnosisSummary` يحتوي أعداد خلايا ونصوص فقط — لا `cellIds` ولا geometry → لا يجيب على "**أين** يوجد النقص/الكثافة/الفرص".
- **[MEDIUM]** `mean_levels` = 1 افتراضياً عند غياب `building:levels` (`:546`) → FAR وكثافة السكن مقدّرة دون إشارة "افتراض".
- **[MEDIUM]** `buildEpicCollectionFromStudyGis` يحتوي مولّد مباني من الـ zoning (`POS_Zoning_Derivation`, `:1006-1060`) ومولّد مساحة خضراء — معطّل حالياً (`includeZoningDerivation: false`) لكنه موجود ويمكن تفعيله.
- **[MEDIUM]** `generateSyntheticEpicCitySnapshot` (مدينة اصطناعية حول الشراقة) في ملف الإنتاج `epicSourcesEngine.ts:717` بدل ملف test fixtures. `sourceMode: 'sample_city'` ما زال في النوع ويُصفّى يدوياً بـ `as any`.
- **[MEDIUM]** Sentinel-2: STAC discovery فقط، النص يقول "28 مؤشراً vectorial" مقابل 30 في الواجهة؛ `buildRegionalPythonPipelineSpec` يعرض أمر CLI لـ `geoai_pipeline.py` غير موجود في التطبيق (موجود فقط كـ asset عام).
- **[LOW]** `cellSize` يختلف: 100 في Launcher، 250/100 حسب المساحة في snapshot.

---

## H. Programming Problems

- **[HIGH]** سيناريو واحد في كل مرة (`scenario: 'court_terme'|'moyen_terme'|'long_terme'`) بدل حساب الآفاق الثلاثة معاً في جدول واحد.
- **[HIGH]** قيمة افتراضية وهمية: `DEFAULT_DEMOGRAPHIC_SCENARIO.populationActuelle = 18500`, `tauxAccroissementPct = 2.2` تُستعمل عندما لا تحتوي الدراسة سكاناً (`urbanProgrammingEngine.ts:30`, `FacilitiesProgrammingView.tsx:133`) → برنامج تجهيزات لمدينة غير موجودة.
- **[HIGH] المعايير في 3 أماكن متعارضة**:
  1. `data/urbanStandardsDZ.ts` (CNERU 1995/Msila 2020 — المرجع الصحيح).
  2. `referenceEngine.ts` (catalog + custom norms).
  3. `urbanMath.ts:608-612` عتبات مكتوبة يدوياً (مدرسة/2500، CEM/6000، صحة/12000، مسجد/3000، ملعب/3500) يستعملها UrbanGis.
- **[MEDIUM]** المخرجات المطلوبة غير مكتملة: يوجد housing/green/roads/parking في DSS، والتجهيزات في Programming، لكن **صفحتان منفصلتان** (Programming ↔ DSS) بمدخلات مكررة، ولا مخرج موحّد "deficits + land requirements + recommendations".
- **[MEDIUM]** التتبع `Input → Formula → Standard → Result`: يوجد `TraceabilityRecord` و `buildDecisionTraceabilityChain` لكن ليس لكل سطر برمجة؛ لا يُحفظ البرنامج كنسخة (version) مع المعايير المستعملة.
- **[MEDIUM]** طرق DSS الافتراضية مختلقة: أول خط = `voie_principale` 14م، الثاني = ثانوي، الباقي = ثالثي، والطول الافتراضي 240م عند غيابه (`projectSnapshot.ts:110-120`).
- **[LOW]** `householdSize` 7.35 vs 5.0 (انظر D.2).

---

## I. Topography Problems

### I.1 ما هو جيد ✅
`core/topography/*` حقيقي ومختبَر: RINEX header، RTKLIB real، POS parser، QC، Voirol/UTM، TIN Delaunay، IDW، DEM، contours، slope/aspect، profiles، cut/fill على DEM، تصدير GeoTIFF/GeoJSON/DXF/CSV/GPKG.

### I.2 المشاكل
- **[HIGH]** `TerrainAnalysisView` يقبل فقط `.pos/.txt` (حلول GNSS) — **لا استيراد CSV/TXT/XYZ/محطة شاملة** (P,X,Y,Z,Code) كمصدر للـ DTM. (`TerrainAnalysisView.tsx:873`)
- **[HIGH]** `TopoCalculationsView` معزول تماماً: بلا props، بلا مشروع، بلا لغة (نصوص عربية مضمّنة، 0 استدعاء `msg`)، ونقاطه لا تُحفظ ولا تُرسل إلى Terrain. (`App.tsx:932`)
- **[MEDIUM]** لا **cross-sections** متعددة على محور (فقط profile طولي واحد)، لا مستوى تصميم (design surface) لـ cut/fill غير مستوى ثابت، لا codes/طبقات للنقاط.
- **[MEDIUM]** "Field missions" (`MissionsView`) غير مرتبطة بجلسات GNSS/نقاط المسح فعلياً، وغير موجودة في القائمة الجانبية.
- **[MEDIUM]** cut/fill مكرر: `urbanMath.calculateCutAndFillVolume` (على grid ثابت) و `core/topography/terrain/cutFill.ts` (الصحيح).
- **[LOW]** `topoMath.formatCurrency` افتراضي `'FCFA'` (عملة غرب إفريقيا) — بقايا قالب.
- **[LOW]** رسائل الخادم GNSS بالعربية فقط.

---

## J. VRD Problems

- **[HIGH]** لا يوجد VRD module. "VRD" يظهر فقط في:
  - `QuantitiesCostView` = جدول كميات وأسعار (BPU/DQE) مع رمز تلقائي `VRD-01`.
  - تبويب `habitat_vrd` في DSS = سكن/طرق/مواقف/خضراء.
  - `ProjectType 'voirie_reseaux'` كقيمة نصية.
- **[HIGH]** لا شبكات (AEP, assainissement, pluvial, éclairage, gaz, télécom) كـ geometry، لا profils en long/travers للطرق، لا حسابات هيدروليكية أو ميول، لا pré-dimensionnement.
- **[MEDIUM]** البيانات التجريبية للـ VRD مرتبطة بالمثال (`exampleProjectData.ts:459,470`) وتُخزَّن في نفس الجدول.
- **[MEDIUM]** TVA ثابتة 19% في state غير قابل للتعديل (`QuantitiesCostView.tsx:51`) بدل `settings.defaultTaxRate`.

---

## K. Construction Monitoring Problems

- **[HIGH]** **غير موجود إطلاقاً.** لا Schedule، لا Tasks، لا BOQ planned vs actual، لا field measurements، لا photos، لا Issues، لا Quality، لا Progress، لا site reports.
- العناصر القابلة لإعادة الاستعمال: `QuantityTakeoffItem` (BOQ أساسي)، `SurveyMission`, `CalendarEvent`, `Staff`, `Equipment`, `TechnicalReport`.

---

## L. Drone / 3D Problems

- **[CRITICAL]** نتائج حجم/ارتفاع وهمية (C2).
- **[HIGH]** `TerrainModelItem` = بطاقة وصفية (droneModel, GSD, altitude, surfaceAreaHa, cut/fill يدوي). لا رفع صور، لا معالجة (ODM/WebODM/Metashape)، لا orthophoto/DSM/point cloud ملفات، لا عرض 3D، لا قياسات، لا change detection.
- **[MEDIUM]** قيم افتراضية في النموذج: `DJI Matrice 300 RTK`, `2.5 cm/pixel`, `80 m`, `18.5 ha`, `143.5 m`. (`TerrainDroneView.tsx:79-86`)
- **[MEDIUM]** تبويب `gnss_terrain` داخل Drone يعيد عرض `TerrainAnalysisView` الموجود أيضاً داخل GNSS → نفس المكون في مكانين.

---

## M. AI Problems

- **[HIGH]** `@google/genai` مثبت، و `metadata.json` يعلن `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`، و `.env.example` يطلب `GEMINI_API_KEY` — **لا يوجد أي استدعاء لـ Gemini في الشيفرة**.
- **[HIGH]** لا يوجد Design pipeline: لا Design Brief، لا constraints model، لا Geometry/Parametric engine (parcels, buildings, roads, setbacks…)، لا validation/evaluation، لا مخطط قابل للتعديل.
- **[MEDIUM]** "GeoAI" في الواجهة = Random Forest محلي (ليس LLM)؛ التسمية مضلّلة (`EpicGeoAiWorkbench` غير المستعمل، و assets `geoai_pipeline.py`).

---

## N. UI/UX Problems

- **[HIGH]** `ProjectWorkspaceBar` يظهر فوق كل الصفحات (حتى Clients/Billing/Staff/Planning) + محددات دراسة مكررة داخل 4 صفحات.
- **[HIGH]** إشعارات وهمية ثابتة (Leica TS16، حيدرة، DOS-2026-DZ02 بمبلغ 216 500 دج، الشراقة السبت 09h00). (`TopBar.tsx:152-157`)
- **[MEDIUM]** تفاصيل تنفيذية للمستخدم: "IndexedDB Engine" في الشريط الجانبي (`Sidebar.tsx:168-190`)، `EPIC LAB v3.5 | … ENGINE` + نقاط macOS في TopBar، أمر Python CLI و "Random Forest 70/30" و "STAC" في EPIC، مسار RTKLIB.
- **[MEDIUM]** `archive` و `documents` في القائمة = نفس `ArchiveView`؛ `missions`, `planning`, `materiel`, `depenses` غير موجودة في القائمة (لا يصلها المستخدم إلا عبر "+ جديد").
- **[MEDIUM]** زر تبديل "POS & PDAU / Dossiers Cadastre" داخل صفحة الدراسات يدمج نظامين مختلفين.
- **[MEDIUM]** Quick-create nonces لـ `urbanStudy, facility, terrain, quantity, report, event, expense` لا تُرفع أبداً (فقط project/client/mission/quote/parcel) → كود ميت.
- **[MEDIUM]** Toast تختفي بعد 2.4 ثانية وتُبقي آخر 2 فقط — رسائل الخطأ تضيع؛ لا مركز إشعارات حقيقي.
- **[LOW]** شاشة التحميل عربية فقط (`App.tsx:694`)؛ عنوان `index.html` عربي و `lang="en"`.
- **[LOW]** صفحات بنصوص وصفية طويلة (عناوين فرعية TopBar بطول سطرين، شروحات منهجية داخل البطاقات).

---

## O. Multilingual Problems

- **[HIGH]** لا نظام i18n مركزي: `translations.ts` يغطي Sidebar/TopBar/Parcels/Settings فقط (3 ملفات تستعمله)، والباقي **1511** نصاً مضمّناً `msg(language, ar, fr, en?)`.
- **[HIGH]** الإنجليزية غير مكتملة: `msg` يرجع الفرنسية عند غياب `en` — **130** استدعاء بلا إنجليزية، و **118** `language === 'ar' ? … : …` (فرنسية للإنجليزي أيضاً)، ونصوص المحركات `labelAr/labelFr` فقط (82).
- **[HIGH]** صفحات أحادية اللغة: `TopoCalculationsView` (عربي)، `CadastralMapModal` (فرنسي: Périmètre, Propriétaire, Gisement…)، رسائل `server.ts` (عربي)، شاشة التحميل.
- **[MEDIUM]** اللغة غير محفوظة (تعود للعربية عند كل تحميل) ولا تُضبط `<html lang/dir>`؛ RTL يُطبَّق على `div` الجذر فقط (modals/portals خارجه).
- **[MEDIUM]** تنسيق الأرقام `toLocaleString('fr-FR')` ثابت في عدة أماكن.

---

## P. Dependency Problems

| الحزمة | المشكلة | الخطورة |
|---|---|---|
| `@google/genai` | غير مستعملة | MEDIUM |
| `motion` | غير مستعملة | LOW |
| `dotenv` | غير مستعملة (server لا يستدعيها) | LOW |
| `autoprefixer` | غير لازمة مع Tailwind 4 | LOW |
| `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`, `@types/*` | في `dependencies` بدل `devDependencies` | LOW |
| `typescript ^7.0.2` | الإصدار الأصلي (Go) — تأكد من التوافق مع tooling | LOW |
| `bun.lock` + `package-lock.json` | lockfiles متعارضان | MEDIUM |
| `name: "react-example"` | بقايا قالب AI Studio | LOW |
| — | لا script `test` رغم وجود 8 ملفات `*.test.ts` (node:test) | MEDIUM |
| — | لا مكتبة DXF (مثل `dxf-parser`)، لا مكتبة خرائط، لا Web Worker | HIGH (لوظائف مطلوبة) |

---

## Q. Dead / Duplicate Code

| النوع | العناصر | الخطورة |
|---|---|---|
| Dead | `EpicGeoAiWorkbench.tsx` (1133 سطراً، غير مستورد) | MEDIUM |
| Dead | `initializeDatabaseWithSeedData` (~700 سطر seed ثانٍ في `database.ts:182-877`) — يُستعمل فقط في زر Reset الخطير | HIGH |
| Dead | `generateSyntheticEpicCitySnapshot`, zoning derivation, `'sample_city'` | MEDIUM |
| Dead | nonces غير المرفوعة؛ `unreadNotificationsCount` | LOW |
| Dead/Leak | `public/assets/aistudio/*` — نسخة البروتوتايب الأصلي (app.js, model.js, geoai_pipeline.py, programmation.html, PDFs) **تُنشر علناً** مع التطبيق | MEDIUM |
| Dead | `.aistudio/artifacts/...` (PDF/JPG مؤقتة)، 7 صور PNG في الجذر | LOW |
| Duplicate | GIS: `UrbanGisView` ↔ `EpicUrbanAnalysisView` | HIGH |
| Duplicate | Import: `parseImportedGisFile` ↔ `parseMultiFormatGisFile` | HIGH |
| Duplicate | Seed: `exampleProjectData.buildExampleProjectBundle` ↔ `database.initializeDatabaseWithSeedData` | HIGH |
| Duplicate | Project creation ×3 (Launcher / UrbanStudiesView / ProjectsView) | HIGH |
| Duplicate | Snapshot ×2 (App + DSS) | HIGH |
| Duplicate | Programming ↔ DSS (housing/roads/green) | MEDIUM |
| Duplicate | Cut/fill ×2، Facility norms ×3، polygon area (topoMath, urbanMath, surveyPoints, epicGeoUtils) | MEDIUM |
| Duplicate | `TerrainAnalysisView` داخل GNSS وداخل Drone | LOW |
| Duplicate | `ArchiveView` لتبويبين | LOW |
| Duplicate | ~40 CRUD handler متطابق في App | MEDIUM |

---

## R. Demo / Hardcoded Data

| البيانات | الموقع | الأثر |
|---|---|---|
| مشروع مثال كامل (POS n°04 الشراقة 45 ha، 12500 نسمة، عميل EURL El Djazaïr، طبقات، تجهيزات، كميات، MNT، قطع) | `data/exampleProjectData.ts` | يُحمَّل في **نفس الجداول** مع علم `isExample` فقط |
| Seed ثانٍ (عملاء، مشاريع، دراسات، طبقات، 15 جدولاً) | `db/database.ts:182-877` | Reset يستبدل البيانات الحقيقية |
| بيانات المكتب الافتراضية: "المهندس كريم بلقاسم"، OGEF n°16-324، NIF/NIS، عنوان ديدوش مراد، هاتف، email | `database.ts:101-115` | تظهر على الفواتير المطبوعة ما لم تُعدَّل |
| ترقية `officeName` تلقائية إذا احتوى "مخبر" | `App.tsx:158` | منطق بيانات مضمّن |
| إشعارات ثابتة | `TopBar.tsx:152` | وهمية |
| شبكة ارتفاعات 5×5 | `TerrainDroneView.tsx:97` | **نتائج وهمية** |
| أصل خريطة ثابت (الشراقة) | `urbanMath.ts:391-392` | موقع خاطئ لأي مشروع آخر |
| سكان 18500، نمو 2.2%، 2026-2036 | `urbanProgrammingEngine.ts:30` | برنامج وهمي |
| نمو 2.1%، أفق 10 سنوات، CNERU | `exampleProjectData.ts:123-134` | افتراضات صامتة |
| zoning افتراضي (30/12/15/20/13/6/4 %) | `UrbanStudiesView.tsx:131` | تخصيصات مختلقة |
| عتبات تجهيزات يدوية | `urbanMath.ts:608-612` | معايير غير موثّقة |
| تسلسل الطرق حسب الترتيب + 240م | `projectSnapshot.ts:110-120` | طرق مختلقة |
| `dist_* = 5000` عند غياب البيانات | `epicAnalysisEngine.ts:382,675` | عجز وهمي |
| `mean_levels = 1` افتراضياً | `epicAnalysisEngine.ts:546` | FAR مفترض |
| مدينة اصطناعية | `epicSourcesEngine.ts:717` | في كود الإنتاج |
| مستطيل 240×180م لطبقة بلا geometry | `UrbanGisView.tsx:450` | geometry مختلقة |
| قيم Drone الافتراضية (M300, 2.5cm, 80m, 18.5ha, 143.5m) | `TerrainDroneView.tsx:79` | |
| حجم ملف `'3.5 Mo'` وتنزيل نص وهمي بدل الملف | `ArchiveView.tsx:61,255` | **وثيقة وهمية** |
| CRS افتراضي Voirol Nord في كل النماذج | عدة | |
| placeholders بأسماء شركات/مشاريع حقيقية الطابع | Clients/Parcel/Launcher forms | LOW |

---

## S. Recommended Architecture

### S.1 نموذج البيانات المستهدف
```
Client
Project ──────────────┬── clientId, location (geometry + CRS), status, dates, budget
  └─ Study (1..n)     ├── studyType (registry), scope, enabledModules[]
       ├─ Dataset      (import record: source, format, CRS, units, layers[])
       │    └─ Layer   (GeoJSON geometry typed, layerName, entityType, attributes, CRS)
       ├─ Analysis     (engine, config, inputs datasetIds, result ref, version)
       │    ├─ Indicator[]
       │    └─ Diagnosis (findings[] → cellIds/geometry + evidence + dataGaps)
       ├─ Program      (inputs, standardsVersion, horizons{short,medium,long}, lines[] with trace)
       ├─ Scenario[]
       ├─ Survey       (points, GNSS sessions, DTM, profiles, sections, volumes)
       ├─ VrdNetwork[] (type, geometry, profiles, calc)
       ├─ Construction (Schedule → Task[] → BOQ lines planned/actual → Measurement, Photo, Issue, QualityCheck)
       ├─ DroneMission (images, processing job, products: ortho/DSM/DTM/cloud)
       ├─ DesignBrief → DesignOption[] (geometry generated by parametric engine)
       └─ Document[]   (type: invoice|quote|boq|pv|site_report|tech_report|map|plan|letter; file blob/ref; version)
Mission, Task, Issue, Invoice, Quote → كلها projectId (+ studyId اختياري)
```
- **Study Type Registry**: كل نوع يعلن الحقول والوحدات المطلوبة (مثلاً `housing_district` يفعّل Population/Programming/Regulation؛ `public_garden` يفعّل Site/Topo/VRD/BOQ فقط؛ `road_study` يفعّل Topo/VRD/BOQ). حقول POS/PDAU تصبح `UrbanPlanningExtension` اختيارية.
- **Demo** في قاعدة Dexie منفصلة (`EPIC_Demo_DB`) أو namespace مستقل؛ لا Reset يمسح البيانات الحقيقية.

### S.2 طبقات الشيفرة
```
src/domain/        types + Zod schemas + study-type registry
src/data/          repositories (Dexie) + migrations + backup (validated)
src/state/         ActiveProjectContext + stores (zustand) — بدل 23 useState في App
src/engines/       pure, tested: gis/, urban-analysis (EPIC)/, programming/, topography/, vrd/, construction/, design/
src/workers/       EPIC pipeline + DEM/TIN في Web Worker
src/features/      UI per module (route-based)
src/i18n/          ar.json / fr.json / en.json + i18next (RTL على <html>)
server/            routes: gnss, overpass (whitelist), gpkg, cad (dxf→geojson), ai (Gemini proxy), drone (job queue)
```
- **GIS واحد**: `EPIC Urban Analysis` + مكوّن خريطة واحد (MapLibre/OpenLayers) يستعمله الكل.
- **Import pipeline واحد**: `importFile(file) → Dataset{layers[]}` يدعم GeoJSON, CSV/TXT/XYZ, KML/KMZ, SHP(zip), GPKG, **DXF** (عبر `dxf-parser` أو GDAL/ogr2ogr على الخادم؛ DWG عبر ODA/LibreDWG أو تحويل مسبق) مع حفظ layer name/entity type/attributes/CRS/units.
- **AI**: Gemini يُنتج `DesignBrief` + constraints + options (JSON schema) فقط؛ `ParametricEngine` ينتج geometry؛ `Validator` يفحص القواعد؛ النتيجة طبقات قابلة للتعديل → GIS/DXF/PDF/3D.

---

## T. Recommended Fix Order

1. **حماية البيانات** — إلغاء/عزل Reset المدمّر (C1)، إصلاح `deleteProjectWorkspace` (C3)، تحقق backup/restore (C11)، إغلاق SSRF (C9).
2. **إزالة النتائج الوهمية** — grid الـ Drone (C2)، الإشعارات، 18500، zoning الافتراضي، الطرق المختلقة، `dist cap` كـ "no data"، أصل الخريطة الثابت.
3. **إصلاح أخطاء TS الخمسة** (C5–C8) وإضافة `npm test` + `tsc` في CI.
4. **توحيد نموذج Project/Study** — `projectId` vs `studyId` (C4)، Study Type Registry، ربط Client، مسار إنشاء واحد، migration Dexie v6.
5. **عزل Demo** في DB منفصلة وحذف seed المكرر.
6. **ActiveProjectContext** + إزالة المحددات المكررة + نقل حساب snapshot إلى Worker ومرة واحدة.
7. **توحيد GIS والاستيراد** — دمج UrbanGis في EPIC، parser واحد، **إضافة DXF import**.
8. **i18n مركزي** (ar/fr/en كاملة، RTL على `<html>`، حفظ اللغة).
9. **Programming موحّد** (Programming + DSS، ثلاثة آفاق، تتبع كامل، مصدر معايير واحد).
10. **Diagnosis مكاني** (findings مع geometry + data gaps).
11. **Topography** — استيراد CSV/XYZ/محطة شاملة، cross-sections، design surface، ربط Missions.
12. **Document Center** حقيقي (تخزين الملفات، أنواع، نسخ).
13. **VRD module** ثم **Construction Monitoring**.
14. **Drone processing** (job queue + WebODM/ODM) و **AI Design pipeline**.
15. تنظيف: dead code، `public/assets/aistudio`، dependencies، UI system info → Settings/Debug.

---

## ملحق: الملفات الأكثر تأثراً

| الملف | المشاكل |
|---|---|
| `src/App.tsx` | God component، 5 أخطاء TS، snapshot ثقيل، routing يدوي، تبويبات يتيمة |
| `src/db/database.ts` | Reset مدمّر، حذف خاطئ، seed مكرر، بيانات مكتب وهمية، restore بلا تحقق |
| `src/data/exampleProjectData.ts` | Project=UrbanStudy، خلط IDs، افتراضات |
| `src/types/index.ts` | نماذج متعارضة، `dssState` بلا حدود، `any` geometry |
| `src/components/modules/TerrainDroneView.tsx` | grid وهمي، قيم افتراضية، خلط IDs |
| `src/components/modules/UrbanGisView.tsx` + `src/utils/urbanMath.ts` | GIS مكرر، أصل ثابت، معايير يدوية |
| `src/components/modules/QuantitiesCostView.tsx` | كل المشاريع مختلطة، studyId كـ projectId، TVA ثابتة |
| `src/components/modules/UrbanStudiesView.tsx` | zoning مختلق، مسار إنشاء ثانٍ، clients غير مستعملة |
| `src/components/modules/UrbanEngineeringDssView.tsx` | snapshot مكرر، يتجاهل workspace |
| `src/components/modules/FacilitiesProgrammingView.tsx` | سكان افتراضيون، سيناريو واحد |
| `src/utils/urbanEngine/epicAnalysisEngine.ts` | RF دائري، cap=5000، levels=1، تشخيص بلا مواقع |
| `src/utils/urbanEngine/epicSourcesEngine.ts` | مولدات اصطناعية في الإنتاج |
| `src/utils/urbanEngine/projectSnapshot.ts` | طرق مختلقة، 5.0 vs 7.35، إعادة تشغيل EPIC |
| `src/utils/urbanEngine/spatialCoverageEngine.ts` + `gisFileParser.ts` | parsers مكررة، لا DXF، SHP يفقد الطبقات |
| `src/components/layout/TopBar.tsx` / `Sidebar.tsx` | إشعارات وهمية، IndexedDB Engine، v3.5 |
| `src/components/modules/ArchiveView.tsx` | وثائق وهمية |
| `src/components/modules/TopoCalculationsView.tsx` | بلا i18n، معزول |
| `src/components/gis/CadastralMapModal.tsx` | فرنسي فقط |
| `src/components/modules/EpicGeoAiWorkbench.tsx` | dead |
| `server.ts` | SSRF، رسائل عربية فقط، لا build |
| `package.json` | deps غير مستعملة، start/build/test |
| `public/assets/aistudio/` | بروتوتايب منشور علناً |

---

## U. Status after repair (2026-11-23)

> تفاصيل كاملة في `REPAIR_REPORT.md` و`FINAL_ARCHITECTURE.md` و`TEST_REPORT.md`.

| Audit item | Status |
|---|---|
| C1 Reset demo destroys office data | FIXED |
| C2 Fake 5×5 drone grid | FIXED (module rewritten; NodeODM adapter) |
| C3 Study deletion deletes parent project | FIXED |
| C4 projectId / studyId confusion | FIXED (+ v6 migration) |
| C5–C8 TypeScript prop errors | FIXED (0 errors) |
| C9 Overpass SSRF | FIXED (whitelist, localhost bind) |
| C10 EPIC recomputed on every change | IMPROVED (computed only where needed; not in a Worker) |
| C11 Restore without validation | FIXED |
| C12 rtkpost GUI accepted | NOT CHANGED |
| C13 npm start broken | FIXED (`tsx server.ts --prod`) |
| C14 Fake notifications | FIXED |
| E Project = POS/PDAU only | FIXED (Study Type Registry, single creation flow) |
| F Duplicate GIS / parsers, fake origin, no CAD | FIXED (EPIC + layer manager, single parser, DXF, DWG via server) |
| G Circular RF validation, cap=5000, levels=1, diagnosis without locations | FIXED / relabelled |
| H Programming single horizon, 18500 default, 3 standards sources | PARTIALLY (5/10/20 table added, defaults removed; `urbanMath` thresholds remain only in tests/legacy helpers) |
| I No survey file import, isolated calculations, no cross-sections | FIXED |
| J No VRD | PARTIALLY IMPLEMENTED |
| K No construction monitoring | IMPLEMENTED |
| L Drone fake | ENGINE NOT CONFIGURED (real adapter) |
| M Gemini unused, no design pipeline | IMPLEMENTED (engine not configured) / PARTIALLY |
| N UI exposure / duplicates | FIXED |
| O i18n | PARTIALLY (shell keys + 143 strings; engine labels Ar/Fr only) |
| P Dependencies | PARTIALLY (`motion`, `autoprefixer` still listed) |
| Q Dead / duplicate code | FIXED (6 views + legacy importer + seed removed; backup kept) |
| R Demo / hardcoded data | FIXED except DSS default road widths (design assumptions, editable) |
