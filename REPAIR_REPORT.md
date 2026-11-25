# EPIC-GEOSURVEY — Repair Report

> تاريخ: 2026-11-23 · المرجع: `ARCHITECTURE_AUDIT.md`
> نسخة احتياطية كاملة من الشيفرة قبل الإصلاح: `.backup/pre-repair-2026-11-23/` (المشروع ليس مستودع git).
> وسوم الحالة: **IMPLEMENTED** · **PARTIALLY IMPLEMENTED** · **ENGINE NOT CONFIGURED** · **DATA REQUIRED** · **NOT IMPLEMENTED**

---

## 1. Critical fixes (من التدقيق)

| # | المشكلة (Audit) | الإصلاح | الملفات |
|---|---|---|---|
| C1 | زر "Reset demo" يمسح كل بيانات المكتب | حُذف `initializeDatabaseWithSeedData` و`db.delete()`. الزر أصبح "إزالة المشروع التجريبي" ويحذف فقط سجلات فضاء المعرّفات `example-*/ex-*` وما أنشأه المستخدم داخل المشروع التجريبي. مُختبر في المتصفح: مشروع حقيقي + VRD + BOQ بقيت سليمة. | `db/database.ts`, `SettingsModal.tsx` |
| C2 | شبكة ارتفاعات 5×5 ثابتة في الدرون | حُذف `TerrainDroneView` بالكامل. وحدة الدرون الجديدة لا تعرض أي حجم أو ارتفاع إلا من منتجات محرك فعلي. | `DroneView.tsx` |
| C3 | حذف دراسة يحذف المشروع الأم | `deleteStudyWorkspace` لا يحذف المشروع أبداً؛ يحذف ما تملكه الدراسة (طبقات، تجهيزات، workspace، VRD، تصاميم) ويفصل الباقي (BOQ، وثائق، ورشة، درون) ليبقى مرتبطاً بالمشروع. `deleteProjectSafely` يرفض الحذف عند وجود تبعيات ويقترح الأرشفة. | `db/database.ts`, `App.tsx` |
| C4 | خلط `projectId`/`studyId` | إضافة `studyId` لـ `QuantityTakeoffItem` و`TerrainModelItem`؛ ترحيل Dexie v6 يصحح السجلات القديمة (إن كان `projectId` يساوي معرّف دراسة ← ينقل إلى `studyId` ويضع المشروع الأم). | `types/index.ts`, `db/database.ts` |
| C5–C8 | 5 أخطاء TypeScript (props مهملة) | `App.tsx` أعيدت كتابته؛ BOQ مُصفّى بالمشروع/الدراسة النشطة؛ DSS يستقبل الـ snapshot. `tsc` = 0 أخطاء. | `App.tsx`, `UrbanEngineeringDssView.tsx` |
| C9 | SSRF في وكيل Overpass | قائمة بيضاء ثابتة للخوادم؛ الخادم يستمع على `127.0.0.1` افتراضياً. | `server/engines.ts`, `server.ts` |
| C10 | إعادة تشغيل EPIC عند كل تعديل/تغيير لغة | الـ snapshot يُحسب فقط في الصفحات التي تحتاجه؛ DSS لم يعد يعيد الحساب في كل render. | `App.tsx` |
| C11 | استعادة بلا تحقق | `validateBackupPayload` يتحقق من كل الجداول **قبل** أي مسح؛ تأكيد مع ملخص؛ الملفات (blobs) مضمّنة في النسخة. | `db/database.ts` |
| C13 | `npm start` لا يعمل | `start` = `tsx server.ts --prod`؛ مُختبر (index 200 + APIs). | `package.json`, `server.ts` |
| C14 | إشعارات وهمية | الإشعارات مشتقة من السجلات فقط (فواتير متأخرة، معايرة منتهية، مهام اليوم/المتأخرة، مشاكل ورشة حرجة). | `services/notifications.ts`, `TopBar.tsx` |

## 2. بيانات مختلقة أزيلت (Never invent)

| ما كان يُختلق | الحالة الآن |
|---|---|
| تحويل إحداثيات مترية عبر أصل ثابت (الشراقة) `localMetersToLatLon` في الاستيراد وطبقات الدراسة وAOI | **أُزيل**: CRS من بيانات الملف أو من اختيار المستخدم؛ وإلا `CRS required` مع اقتراح، والعناصر غير القابلة للإسقاط تُرفض وتُعدّ. |
| تخمين CRS من مجالات الإحداثيات وتطبيقه بصمت | يظهر كمرشح فقط ويتطلب تأكيداً (`CrsConfirmationRequiredError`). |
| كل مضلع غير مصنف = مبنى | مصنّف دلالي (`layerSemantics`)؛ القطع/الجزر/الحدود لا تُعدّ مباني. |
| مباني مولّدة من الـ zoning | حُذف المولّد. |
| `dist_school/dist_health = 5000` عند غياب البيانات (→ عجز وهمي) | `null` = "بيانات غير كافية" + Data gap في التشخيص. |
| `mean_levels = 1` افتراضياً | `null` عند غياب الطوابق؛ FAR يُحسب فقط إذا ≥50٪ من المباني لها طوابق. |
| سكان 18500، نمو 2.2٪، سلسلة تاريخية 1998/2008/2025 | 0 / فارغ — يجب إدخالها. |
| `DEFAULT_ZONING` (30/12/15/…٪) | حُذف مع `UrbanStudiesView`؛ التوزيع يُدخل يدوياً للدراسات العمرانية فقط. |
| تسلسل الطرق حسب الترتيب + طول 240م | **أُزيل**: الطول المقاس فقط، والتسلسل من سمات العنصر. عروض الطرق (14/10/7 م) ما زالت افتراضات تصميم قابلة للتعديل في DSS. |
| Z مفقود = 0 في استيراد CSV | `NaN` + تحذير. |
| بيانات المكتب الوهمية (اسم مهندس، OGEF، NIF، عنوان) | قيم فارغة. |
| حجم ملف "3.5 Mo" وتنزيل ملف نصي وهمي | Document Center بملفات حقيقية. |
| حجوم MNT في المثال (65000/38000 م³) | حُذفت من المثال. |
| "Validation Random Forest" على تسميات آلية | يُعرض كـ "اتساق مع القاعدة الآلية" مع تنبيه ما لم توجد تسميات يدوية. |
| عملة FCFA افتراضية | DZD. |

## 3. Refactored / Merged / Removed

**Refactored**
- `App.tsx`: سياق نشط واحد (study → project)، CRUD عام، تحميل اللغة/حفظها، `<html lang/dir>`، تبويبات حسب الوحدات المفعّلة.
- `Sidebar` (قسمان: المكتب / المشروع النشط، بدون IndexedDB Engine)، `TopBar` (محوّل المشروع الوحيد، تنبيهات حقيقية، بلا نصوص طويلة أو نقاط macOS).
- `ProjectLauncherModal`: نقطة الإنشاء الوحيدة (الاسم، النوع، العميل، المشروع الأم، الموقع، الوصف، الأهداف، الوحدات؛ السكان/حجم الأسرة فقط للأنواع التي تحتاجها).
- `gisFileParser.ts`: خط استيراد واحد (GeoJSON, GPKG, SHP zip, CSV/WKT, XYZ, KML, **DXF**, DWG عبر الخادم).
- `crsEngine.ts`, `epicSourcesEngine.ts`, `epicAnalysisEngine.ts` (مؤشرات null، تصنيف الخرائط).
- `QuantitiesCostView` (BOQ) و`TopoCalculationsView` أعيدت كتابتهما.

**Merged**
- Urban GIS ← EPIC Analysis (تبويب "الطبقات").
- Archive + Documents ← Document Center (ترحيل `reports` القديمة كوثائق بيانات وصفية).
- GNSS + Terrain + Calculations ← Topography.
- "Projects" و"Dossiers" ← قائمة مشاريع واحدة تعرض دراساتها.

**Removed** (موجودة في `.backup/`)
`UrbanGisView.tsx`, `UrbanStudiesView.tsx`, `ArchiveView.tsx`, `TerrainDroneView.tsx`, `EpicGeoAiWorkbench.tsx`, `ProjectWorkspaceBar.tsx`, `parseImportedGisFile`, `initializeDatabaseWithSeedData`, `public/assets/aistudio/` (بروتوتايب منشور علناً).

## 4. Data migration decisions (Dexie v6)
- جداول جديدة: `documents`, `documentBlobs`, `constructionTasks`, `dailyReports`, `siteIssues`, `constructionSettings`, `vrdNetworks`, `droneMissions`, `designScenarios`.
- `urbanStudies.studyType` يُستنتج من `planningStage` القديم (`pos_pau → urban_master_plan` …).
- تصحيح ملكية `quantityItems`/`terrainModels` (لا حذف).
- نسخ `reports` القديمة إلى `documents` (بدون ملف — موسومة "metadata only")؛ جدول `reports` محفوظ للقراءة.
- لا يحذف الترحيل أي سجل.

## 5. Security fixes
| البند | الحالة |
|---|---|
| Overpass SSRF | IMPLEMENTED — قائمة بيضاء |
| ربط الخادم | IMPLEMENTED — `127.0.0.1` افتراضياً (`HOST` للتغيير) |
| مفتاح Gemini | IMPLEMENTED — على الخادم فقط (`/api/ai/generate`) |
| رفع الملفات | IMPLEMENTED — حدود الحجم (60MB GIS، 50MB وثائق)، فحص النوع، DWG يُفحص بتوقيع `AC10`، أسماء آمنة، `execFile` بلا shell |
| NodeODM proxy | IMPLEMENTED — تحقق من معرّف المهمة وقائمة بيضاء لأسماء المنتجات |
| معاينة الوثائق | `iframe sandbox=""` |
| `x-powered-by` | معطّل |
| RTKLIB path من العميل | كما كان (تحقق من الاسم + `execFile`) — مقبول للاستعمال المحلي |

## 6. GIS fixes — **IMPLEMENTED**
- EPIC = مساحة GIS الوحيدة: الخريطة/التحليل + مدير الطبقات (CRS، نوع الهندسة، العدد، المصدر، الصنف، إظهار/إخفاء، تصدير، حذف، تقرير جودة الاستيراد).
- استيراد CAD: DXF (LINE, LWPOLYLINE مع bulge، POLYLINE/VERTEX، POINT، CIRCLE، ARC، TEXT/MTEXT، INSERT+ATTRIB، 3DFACE/SOLID) مع اسم الطبقة، نوع الكيان، Z، النص، الكتل، الوحدات ($INSUNITS)؛ الكيانات غير المدعومة تُعدّ وتُبلّغ.
- DWG: **ENGINE NOT CONFIGURED** إلا إذا ضُبط `DWG_CONVERTER_PATH` (ODA File Converter أو LibreDWG).
- تصنيف الخرائط: Quantile / Equal interval / Natural breaks (Jenks) / Custom.
- التمييز بين: فشل المصدر / صفر عناصر / غير محمّل (كان موجوداً جزئياً وصُحح في المؤشرات والتشخيص).
- **PARTIALLY**: WMS/WFS/XYZ خارجية — NOT IMPLEMENTED؛ تحرير الـ AOI موجود (رسم، تعديل الرؤوس، حذف، استيراد).

## 7. Topography fixes
- استيراد نقاط من CSV/TXT/XYZ (P,X,Y,Z,code أو رأس أعمدة) مع كشف المكرر وZ المفقود — **IMPLEMENTED**.
- فصل النقاط عن مسار GNSS: الوضع الافتراضي "نقاط المحطات (متوسط الإقامات)"؛ "كل الحقب" اختيار صريح — **IMPLEMENTED**.
- مقاطع عرضية على الـ DEM + حجوم بطريقة المقاطع المتوسطة — **IMPLEMENTED**.
- حسابات: مسافة، اتجاه (gon/°)، ΔZ، ميل، إسقاط قطبي، مساحة/محيط، مضلع Bowditch مع أخطاء الإغلاق، استكمال Z — **IMPLEMENTED** (متعدد اللغات).
- لا تحويل تلقائي للارتفاع الإهليلجي (سلوك قائم ومحفوظ).
- Hillshade: **NOT IMPLEMENTED** (slope/aspect موجودان).

## 8. Programming / Diagnosis / Suitability
- جدول الآفاق 5/10/20 سنة: سكان، مساكن، عجز سكني، تجهيزات، عقار التجهيزات/السكن/الخضراء/الطرق مع الصيغة والمعيار لكل سطر؛ "Standard not configured" عند غياب النسبة — **IMPLEMENTED**.
- التشخيص المكاني: ملاحظات بالخلايا المعنية (وصول تعليمي/صحي بنصف قطر من المعايير، كثافة، نقص خضرة، خلايا بلا طرق، فرص تطوير، عجز/فائض البرمجة) + فجوات البيانات + تصدير CSV + خريطة — **IMPLEMENTED**.
- ملاءمة المواقع لـ 6 أنواع تجهيزات: SUITABLE / CONDITIONAL / NOT SUITABLE مع الأسباب؛ معيار الانحدار "غير مُقيّم" لعدم ربط نموذج تضاريس — **PARTIALLY IMPLEMENTED**.

## 9. VRD / BOQ / Construction
- VRD: شبكات (طرق، أمطار، صحي، مياه، إنارة، أخرى)، عقد بمناسيب، مقاطع؛ ميل، سعة Manning وسرعة، غطاء، حفر الخنادق، مساحة/حجم جسم الطريق، أخطاء (ميل معاكس، أنبوب فوق الأرض، تجاوز التدفق)؛ توليد بنود BOQ بأسعار 0 (يحفظ أسعار المستخدم عند إعادة التوليد) — **PARTIALLY IMPLEMENTED** (لا رسم محاور على الخريطة، لا مقاطع طولية للشبكة داخل VRD — تُستعمل مقاطع Topography).
- BOQ: Total = Q × PU دائماً، استيراد/تصدير CSV، وثيقة PDF حقيقية (جدول A4 مطبوع، ليست لقطة شاشة) — **IMPLEMENTED**.
- الورشة: أنشطة، مدد، تبعيات FS، CPM والمسار الحرج، Baseline، Gantt، تقارير يومية (طقس، يد عاملة، عتاد، مواد، قياسات، صور ← مركز الوثائق)، مشاكل/جودة/سلامة/RFI، تقدم مخطط وفعلي من القياسات المصادق عليها فقط — **IMPLEMENTED** (بدون موارد مُسندة/تسوية موارد).

## 10. Drone / Digital twin / AI
- Drone: فحص الصور (JPEG، EXIF، GPS، مكررات) ← NodeODM ← متابعة الحالة ← استيراد Orthophoto/DSM/DTM/LAZ/تقرير إلى مركز الوثائق — **ENGINE NOT CONFIGURED** حتى ضبط `NODEODM_URL`. لا عرض 3D ولا قياسات على المنتجات داخل المنصة — **NOT IMPLEMENTED**.
- Digital twin: جرد البيانات الفعلية + خريطة + مخطط/فعلي — **PARTIALLY IMPLEMENTED** (لا 3D، الفعلي معروف لتاريخ اليوم فقط).
- AI (Gemini): تفسير، اقتراح Brief بصيغة JSON، سؤال حر؛ عبر الخادم فقط؛ حالة واضحة عند عدم الضبط — **ENGINE NOT CONFIGURED** (الشيفرة IMPLEMENTED، تتطلب `GEMINI_API_KEY`).
- AI Design: Brief (يدوي أو AI) ← محرك هندسي محدد (شبكة شوارع موجهة، جزر داخل الـ AOI، استعمالات، قطع، مبانٍ بالارتداد والـ CES) ← تحقق (نسب، ارتدادات، احتواء، وصول، تعارض مع المباني القائمة، الانحدار "غير مُقيّم") ← 3 سيناريوهات ← تعديل استعمال الجزر ← GeoJSON/DXF (UTM) — **PARTIALLY IMPLEMENTED** (لا تحرير رؤوس الهندسة، لا مواقف/شبكات/أبعاد، لا 3D).

## 11. UI / i18n
- إزالة: IndexedDB Engine، شارة الإصدار، نقاط macOS، إشعارات ثابتة، تكرار المشروع النشط، محددات الدراسة داخل 3 صفحات، العناوين الفرعية الطويلة.
- اللغة تُحفظ؛ `<html dir/lang>` يتبع اللغة.
- مفاتيح ترجمة مركزية للهيكل (`i18n/nav.ts`)؛ أضيفت الإنجليزية لـ 143 نصاً كانت تظهر بالفرنسية.
- **PARTIALLY**: بقية الواجهات تستعمل `msg(ar, fr, en)` المضمّن (ثلاثي اللغة لكنه غير مركزي)؛ النصوص المولدة من المحركات (`labelAr/labelFr`, ملاحظات التشخيص القديم، تقرير DSS) بلا إنجليزية — تظهر بالفرنسية.

## 12. Remaining incomplete
1. اختبارات قاعدة البيانات أصبحت مؤتمتة (`src/db/database.test.ts`، 5 اختبارات عبر `fake-indexeddb`).
2. عروض الطرق الافتراضية في DSS (14/10/7 م حسب التسلسل) افتراضات تصميم وليست معايير موثقة.
3. تعارض `esbuild` القديم (^0.25 مقابل Vite 8) صُحّح إلى `^0.28.0`؛ `npm install` يعمل بدون خيارات. التبعيات غير المستعملة (`motion`, `autoprefixer`) لم تُزل (يتطلب `npm uninstall`).
4. الحزمة 1.6MB (لا code-splitting).
5. EPIC ما زال يعمل على الـ main thread (لا Web Worker).
6. WMS/WFS/XYZ، KMZ، Hillshade، عرض 3D، قياسات على منتجات الدرون: NOT IMPLEMENTED.
7. صفحات Dashboard/Billing/Missions… لم يُعاد تصميمها (احتُرم طلب عدم إعادة التصميم).
