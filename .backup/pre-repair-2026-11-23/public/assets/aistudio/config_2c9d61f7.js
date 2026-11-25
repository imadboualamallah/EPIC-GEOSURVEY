/* منصة GeoAI للتحليل العمراني — الإعدادات المشتركة
 * قائمة المؤشرات هي المرجع الوحيد للمؤشرات الثلاثين.
 * خط معالجة Python (python/geoai_pipeline.py) يكتب نفس المفاتيح،
 * فمخرجات الويب وPython تتبع نفس البنية.
 */
(function (root) {
  const GeoAI = (root.GeoAI = root.GeoAI || {});

  GeoAI.CONFIG = {
    cellSize: 250,                // متر
    maxAoiKm2: 60,                // الحد الأقصى للمعالجة داخل المتصفح
    warnAoiKm2: 20,
    smallBuilding: 50,            // م²
    largeBuilding: 500,           // م²
    distanceCap: 5000,            // م — المسافات الأكبر تُقتطع عند هذا الحد
    rf: { trees: 100, maxDepth: 12, minLeaf: 2, testShare: 0.3, seed: 42 },
    classes: ['Low', 'Medium', 'High'],
    classColors: { Low: '#F3DE8A', Medium: '#EE8B3A', High: '#B8233A' },
    overpass: [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.private.coffee/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
    ],
    stac: 'https://earth-search.aws.element84.com/v1/search'
  };

  // group: building | distribution | road | service | environment
  GeoAI.INDICATORS = [
    { key: 'bld_count', label: 'عدد البنايات', group: 'building', unit: '' },
    { key: 'bld_density', label: 'كثافة البنايات', group: 'building', unit: '/كم²' },
    { key: 'builtup_area', label: 'المساحة المبنية', group: 'building', unit: 'م²' },
    { key: 'coverage_ratio', label: 'نسبة التغطية بالبنايات', group: 'building', unit: '%', pct: true },
    { key: 'mean_footprint', label: 'متوسط مساحة البناية', group: 'building', unit: 'م²' },
    { key: 'median_footprint', label: 'وسيط مساحة البناية', group: 'building', unit: 'م²' },
    { key: 'std_footprint', label: 'الانحراف المعياري للمساحة', group: 'building', unit: 'م²' },
    { key: 'max_footprint', label: 'أكبر مساحة بناية', group: 'building', unit: 'م²' },
    { key: 'small_bld_share', label: 'البنايات الصغيرة (أقل من 50 م²)', group: 'building', unit: '%', pct: true },
    { key: 'large_bld_share', label: 'البنايات الكبيرة (أكثر من 500 م²)', group: 'building', unit: '%', pct: true },
    { key: 'mean_perimeter', label: 'متوسط المحيط', group: 'building', unit: 'م' },
    { key: 'mean_compactness', label: 'متوسط الانضغاطية', group: 'building', unit: '0–1' },
    { key: 'mean_levels', label: 'متوسط عدد الطوابق', group: 'building', unit: 'طوابق' },
    { key: 'floor_area_ratio', label: 'معامل مساحة الطوابق', group: 'building', unit: '' },
    { key: 'mean_nn_dist', label: 'متوسط المسافة لأقرب بناية', group: 'distribution', unit: 'م' },
    { key: 'neighbour_coverage', label: 'تغطية الجوار', group: 'distribution', unit: '%', pct: true },
    { key: 'road_length', label: 'طول الطرق', group: 'road', unit: 'م' },
    { key: 'road_density', label: 'كثافة الطرق', group: 'road', unit: 'كم/كم²' },
    { key: 'intersection_count', label: 'عدد التقاطعات', group: 'road', unit: '' },
    { key: 'intersection_density', label: 'كثافة التقاطعات', group: 'road', unit: '/كم²' },
    { key: 'major_road_share', label: 'حصة الطرق الرئيسية', group: 'road', unit: '%', pct: true },
    { key: 'dist_major_road', label: 'المسافة لأقرب طريق رئيسي', group: 'road', unit: 'م' },
    { key: 'amenity_count', label: 'الخدمات والمرافق', group: 'service', unit: '' },
    { key: 'service_diversity', label: 'تنوع الخدمات', group: 'service', unit: 'أنواع' },
    { key: 'dist_school', label: 'المسافة لأقرب مدرسة', group: 'service', unit: 'م' },
    { key: 'dist_health', label: 'المسافة لأقرب مرفق صحي', group: 'service', unit: 'م' },
    { key: 'green_share', label: 'حصة المساحات الخضراء', group: 'environment', unit: '%', pct: true },
    { key: 'water_share', label: 'حصة المسطحات المائية', group: 'environment', unit: '%', pct: true },
    { key: 'ndvi_mean', label: 'متوسط NDVI (الغطاء النباتي)', group: 'environment', unit: '', spectral: true },
    { key: 'ndbi_mean', label: 'متوسط NDBI (المناطق المبنية)', group: 'environment', unit: '', spectral: true }
  ];

  GeoAI.GROUPS = {
    building: 'مورفولوجيا البنايات',
    distribution: 'التوزيع المكاني',
    road: 'شبكة الطرق',
    service: 'الخدمات الحضرية',
    environment: 'البيئة والمؤشرات الطيفية'
  };

  // المؤشرات المستعملة لبناء التصنيفات الأولية التلقائية (الخطوة 10)
  GeoAI.SEED_KEYS = ['coverage_ratio', 'bld_density', 'floor_area_ratio', 'road_density'];
})(typeof window !== 'undefined' ? window : globalThis);
