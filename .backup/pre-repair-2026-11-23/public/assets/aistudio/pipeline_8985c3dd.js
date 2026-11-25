/* ينسق سير العمل المنهجي من منطقة الدراسة إلى المخرجات الجاهزة لدعم القرار. */
(function (root) {
  const GeoAI = (root.GeoAI = root.GeoAI || {});

  GeoAI.STEPS = [
    'منطقة الدراسة', 'جلب البيانات', 'التجميع الفسيفسائي', 'المعالجة الأولية', 'الدمج وإزالة التكرار',
    'تحليل الطرق والطيف', 'شبكة التحليل', '30 مؤشرا', 'الحقيقة الأرضية',
    'التدريب والتحقق', 'التنبؤ بـ GeoAI', 'كشف التغير', 'الخريطة التفاعلية', 'التصدير', 'دعم القرار'
  ];

  const isoDate = (d) => d.toISOString().slice(0, 10);
  const shiftDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDate(d); };

  async function buildPeriod(aoi, proj, grid, osm, extraSets, spectral, onStatus) {
    const sets = [{ name: 'OSM', features: osm.buildings }].concat(extraSets || []);
    const fused = await GeoAI.Quality.fuseAndDeduplicate(sets, aoi, proj, onStatus);
    const roads = GeoAI.Quality.prepareRoads(osm.roads, aoi, proj);
    const green = GeoAI.Quality.preparePolys(osm.green, proj);
    const water = GeoAI.Quality.preparePolys(osm.water, proj);
    // fresh copy of grid cells for this period
    const cells = grid.cells.map((c) => Object.assign({}, c, { ind: {}, flags: [] }));
    const g = Object.create(grid); g.cells = cells; g.byId = new Map(cells.map((c) => [c.id, c]));
    await GeoAI.Features.compute({ grid: g, proj, buildings: fused.buildings, roads: roads.roads, amenities: osm.amenities, green, water, spectral }, onStatus);
    return { cells, grid: g, buildings: fused.buildings, roads: roads.roads, amenities: osm.amenities, green, water, quality: { buildings: fused.report, roads: roads.report } };
  }

  /**
   * opts: { cellSize, baselineDate (YYYY-MM-DD|null), spectral (bool), extraSets: [{name, features}] }
   * hooks: { status(msg), step(index, state) }
   */
  async function run(aoi, opts, hooks) {
    const status = hooks.status || (() => {}), step = hooks.step || (() => {});
    const warnings = [];
    const aoiF = aoi.type === 'Feature' ? aoi : turf.feature(aoi);
    const areaKm2 = turf.area(aoiF) / 1e6;
    if (areaKm2 > GeoAI.CONFIG.maxAoiKm2) throw new Error(`مساحة المنطقة ${areaKm2.toFixed(1)} كم². التحليل داخل المتصفح يدعم حتى ${GeoAI.CONFIG.maxAoiKm2} كم²؛ استعمل خط معالجة Python للمناطق الأكبر.`);
    step(0, 'done');

    const c = turf.centroid(aoiF).geometry.coordinates;
    const proj = GeoAI.Geo.localProjection(c[0], c[1]);
    const today = isoDate(new Date());

    /* acquisition: live OpenStreetMap, or data the user loaded */
    step(1, 'active');
    let osm, osmBase = null;
    if (opts.data) {
      osm = opts.data;
      if (opts.baseData) osmBase = opts.baseData;
    } else {
      status('جارٍ تنزيل البنايات والطرق والخدمات والغطاء الأرضي من OpenStreetMap…');
      osm = await GeoAI.Sources.fetchOSM(aoiF, null, status);
      if (opts.baselineDate) osmBase = await GeoAI.Sources.fetchOSM(aoiF, opts.baselineDate, status);
    }
    if (!osm.buildings.length && !osm.roads.length) throw new Error('لم يُعثر على بنايات أو طرق داخل هذه المنطقة. تأكد أن المنطقة تغطي بياناتك.');
    step(1, 'done');

    /* spectral + mosaicking */
    let spectral = null, spectralBase = null;
    if (opts.spectral) {
      step(2, 'active');
      try {
        spectral = await GeoAI.Sources.loadSpectral(aoiF, shiftDays(today, -365), today, status);
      } catch (e) { warnings.push('تعذر تحميل صور Sentinel-2 (' + e.message.replace(/\.$/, '') + ')، فتم تخطي مؤشري NDVI وNDBI. المؤشرات الـ 28 الأخرى لا تتأثر.'); }
      if (opts.baselineDate && spectral) {
        if (opts.baselineDate < '2017-06-01') warnings.push('Sentinel-2 L2A غير متوفر قبل منتصف 2017، لذلك استُبعدت المؤشرات الطيفية من كشف التغير.');
        else {
          try { spectralBase = await GeoAI.Sources.loadSpectral(aoiF, shiftDays(opts.baselineDate, -180), shiftDays(opts.baselineDate, 180), status); }
          catch (e) { warnings.push('تعذر تحميل صور Sentinel-2 للفترة الأقدم (' + e.message.replace(/\.$/, '') + ')، لذلك استُبعدت المؤشرات الطيفية من كشف التغير.'); }
        }
      }
      step(2, spectral ? 'done' : 'skipped');
    } else step(2, 'skipped');

    /* grid */
    step(3, 'active'); step(6, 'active');
    status('جارٍ إنشاء شبكة التحليل بخلايا ' + opts.cellSize + ' م…');
    const grid = new GeoAI.Geo.Grid(aoiF, opts.cellSize);
    if (!grid.cells.length) throw new Error('شبكة التحليل فارغة — ارسم منطقة أكبر.');
    step(6, 'done');

    /* pre-processing, fusion, features */
    step(4, 'active'); step(5, 'active'); step(7, 'active');
    const cur = await buildPeriod(aoiF, proj, grid, osm, opts.extraSets, spectral, status);
    step(3, 'done'); step(4, 'done'); step(5, 'done'); step(7, 'done');

    /* ground truth + model */
    step(8, 'active');
    GeoAI.Model.seedLabels(cur.cells);
    step(8, 'done'); step(9, 'active');
    status('جارٍ تدريب نموذج Random Forest…');
    await GeoAI.Geo.tick();
    let keys = GeoAI.Model.featureKeys(cur.cells);
    if (opts.baselineDate && !spectralBase) keys = keys.filter((k) => !/^nd[vb]i/.test(k)); // keep periods comparable
    const result = GeoAI.Model.train(cur.cells, { keys });
    if (!result.ok) throw new Error(result.reason);
    step(9, 'done'); step(10, 'done');

    /* change detection */
    let changeRes = null, base = null, cmp = null;
    if (osmBase) {
      step(11, 'active');
      status('جارٍ المقارنة مع ' + (opts.baselineDate || 'البيانات الأقدم') + '…');
      base = await buildPeriod(aoiF, proj, grid, osmBase, [], spectralBase, status);
      GeoAI.Model.apply(result, base.cells);
      // compare like with like: if extra footprint sources were fused into the current period,
      // rebuild an OSM-only current period for the comparison
      let curCmp = cur;
      if (opts.extraSets && opts.extraSets.length) {
        curCmp = cmp = await buildPeriod(aoiF, proj, grid, osm, [], spectral, status);
        GeoAI.Model.apply(result, curCmp.cells);
        const map = new Map(curCmp.cells.map((x) => [x.id, x]));
        changeRes = GeoAI.Model.change(base.cells, curCmp.cells);
        cur.cells.forEach((x) => { const m = map.get(x.id); x.change = m && m.change; });
        warnings.push('يعتمد كشف التغير على OpenStreetMap في التاريخين، حتى لا تظهر البصمات المرفوعة كنمو زائف.');
      } else changeRes = GeoAI.Model.change(base.cells, cur.cells);
      step(11, 'done');
    } else step(11, 'skipped');

    return {
      aoi: aoiF, areaKm2, proj, grid, cur, base, cmp, model: result, change: changeRes,
      spectralScenes: spectral ? spectral.scenes : null,
      summary: GeoAI.Features.summarise(cur.cells),
      opts, warnings, runAt: new Date().toISOString()
    };
  }

  /* re-train after the user edits labels on the map */
  function retrain(state) {
    const result = GeoAI.Model.train(state.cur.cells, { keys: state.model.keys });
    if (!result.ok) throw new Error(result.reason);
    state.model = result;
    if (state.base) {
      GeoAI.Model.apply(result, state.base.cells);
      if (state.cmp) {
        GeoAI.Model.apply(result, state.cmp.cells);
        state.change = GeoAI.Model.change(state.base.cells, state.cmp.cells);
        const map = new Map(state.cmp.cells.map((x) => [x.id, x]));
        state.cur.cells.forEach((x) => { const m = map.get(x.id); x.change = m && m.change; });
      } else state.change = GeoAI.Model.change(state.base.cells, state.cur.cells);
    }
    return state;
  }

  GeoAI.Pipeline = { run, retrain };
})(typeof window !== 'undefined' ? window : globalThis);