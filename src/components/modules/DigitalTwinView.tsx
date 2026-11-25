/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Digital twin (data view, not a 3D toy): what the project actually contains –
 * GIS layers, EPIC analysis, terrain, survey, drone products, VRD networks,
 * design scenarios and construction – plus PLANNED vs ACTUAL over time.
 */

import React, { useMemo } from 'react';
import type {
  ConstructionSettings,
  ConstructionTask,
  DesignScenarioRecord,
  DroneMission,
  GisLayer,
  GnssSession,
  Project,
  QuantityTakeoffItem,
  SavedEpicWorkspace,
  SavedTerrainAnalysis,
  UrbanStudy,
  VrdNetwork,
} from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { computeSchedule, computeTaskProgress, addDays } from '../../utils/constructionEngine.ts';
import { MiniGeoMap } from '../gis/MiniGeoMap.tsx';

export const DigitalTwinView: React.FC<{
  study: UrbanStudy;
  project: Project | null;
  workspace: SavedEpicWorkspace | null;
  gisLayers: GisLayer[];
  terrainAnalyses: SavedTerrainAnalysis[];
  gnssSessions: GnssSession[];
  droneMissions: DroneMission[];
  tasks: ConstructionTask[];
  settingsRecord: ConstructionSettings | null;
  boqItems: QuantityTakeoffItem[];
  designScenarios: DesignScenarioRecord[];
  vrdNetworks: VrdNetwork[];
  language: Language;
}> = (p) => {
  const L = p.language;
  const epic = p.workspace?.epicResult;

  const rows: Array<{ layer: string; status: 'available' | 'missing'; detail: string }> = [
    { layer: 'AOI', status: p.workspace?.aoiRing ? 'available' : 'missing', detail: p.workspace?.aoiRing ? `${p.workspace.aoiRing.length} vertices` : '—' },
    { layer: msg(L, 'طبقات GIS / CAD', 'Couches SIG / CAO', 'GIS / CAD layers'), status: p.gisLayers.length ? 'available' : 'missing', detail: p.gisLayers.map((l) => `${l.name} (${l.features.length})`).join(', ') || '—' },
    { layer: msg(L, 'المباني', 'Bâtiments', 'Buildings'), status: epic?.buildings.length ? 'available' : 'missing', detail: epic ? `${epic.buildings.length}` : '—' },
    { layer: msg(L, 'الطرق', 'Voirie', 'Roads'), status: epic?.roads.length ? 'available' : 'missing', detail: epic ? `${epic.roads.length}` : '—' },
    { layer: msg(L, 'تحليل EPIC', 'Analyse EPIC', 'EPIC analysis'), status: epic ? 'available' : 'missing', detail: epic ? `${epic.cells.length} cells · ${epic.cellSize} m` : '—' },
    { layer: msg(L, 'التضاريس (DEM)', 'Terrain (MNT)', 'Terrain (DEM)'), status: p.terrainAnalyses.length ? 'available' : 'missing', detail: p.terrainAnalyses.map((t) => t.title).join(', ') || '—' },
    { layer: 'GNSS', status: p.gnssSessions.length ? 'available' : 'missing', detail: p.gnssSessions.map((g) => `${g.title} (${g.epochs?.length || 0})`).join(', ') || '—' },
    { layer: msg(L, 'منتجات الدرون', 'Produits drone', 'Drone products'), status: p.droneMissions.some((m) => m.products.length) ? 'available' : 'missing', detail: p.droneMissions.map((m) => `${m.title}: ${m.products.map((x) => x.kind).join('/') || m.state}`).join(', ') || '—' },
    { layer: 'VRD', status: p.vrdNetworks.length ? 'available' : 'missing', detail: p.vrdNetworks.map((n) => `${n.name} (${n.segments.length})`).join(', ') || '—' },
    { layer: msg(L, 'سيناريوهات التصميم', 'Scénarios de conception', 'Design scenarios'), status: p.designScenarios.length ? 'available' : 'missing', detail: p.designScenarios.map((d) => d.name).join(', ') || '—' },
    { layer: msg(L, 'الورشة', 'Chantier', 'Construction'), status: p.tasks.length ? 'available' : 'missing', detail: p.tasks.length ? `${p.tasks.length} tasks` : '—' },
  ];

  const timeline = useMemo(() => {
    const start = p.settingsRecord?.projectStartDate;
    if (!start || !p.tasks.length) return null;
    const sch = computeSchedule(p.tasks, start);
    if (!sch.ok || !sch.projectFinish) return null;
    const executed = new Map(p.boqItems.map((b) => [b.id, b.executedQuantity || 0]));
    const points: Array<{ date: string; planned: number; actual: number | null }> = [];
    const steps = 8;
    const today = new Date().toISOString().slice(0, 10);
    for (let k = 0; k <= steps; k++) {
      const date = addDays(start, Math.round((sch.projectDurationDays * k) / steps));
      const pr = computeTaskProgress({ tasks: p.tasks, schedule: sch, boqItems: p.boqItems, executed, asOf: date });
      points.push({ date, planned: pr.plannedPct, actual: null });
    }
    // Actual progress is only known for today (current validated measurements).
    const now = computeTaskProgress({ tasks: p.tasks, schedule: sch, boqItems: p.boqItems, executed, asOf: today });
    points.push({ date: today, planned: now.plannedPct, actual: now.actualPct });
    return points.sort((a, b) => a.date.localeCompare(b.date));
  }, [p.tasks, p.settingsRecord, p.boqItems]);

  const shapes = [
    ...(epic?.buildings || []).slice(0, 4000).map((b, i) => ({ id: `b${i}`, ring: b.geometry.coordinates[0] as [number, number][], fill: '#64748b', opacity: 0.8 })),
    ...(epic?.roads || []).slice(0, 4000).map((r, i) => ({ id: `r${i}`, line: r.geometry.coordinates as [number, number][], stroke: '#dc2626' })),
    ...(p.designScenarios[0]?.geojson.features || [])
      .filter((f: any) => f.properties.kind === 'block')
      .map((f: any) => ({ id: f.properties.id, ring: f.geometry.coordinates[0], fill: '#a78bfa', opacity: 0.35 })),
  ];

  return (
    <div className="space-y-4" data-testid="digital-twin">
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-[11px] text-slate-600">
        {msg(L, 'حالة التنفيذ: جزئي — عرض موحد للبيانات الفعلية والمخطط/الفعلي؛ العرض ثلاثي الأبعاد غير منجز.', 'État : partiel — vue unifiée des données réelles et prévu/réel ; la vue 3D n’est pas implémentée.', 'Status: partial — unified view of real data and planned vs actual; 3D view not implemented.')}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <table className="w-full text-xs">
            <tbody>
              {rows.map((r) => (
                <tr key={r.layer} className="border-b border-slate-50">
                  <td className="py-1.5 font-semibold">{r.layer}</td>
                  <td className={`py-1.5 ${r.status === 'available' ? 'text-emerald-700' : 'text-slate-400'}`}>{r.status === 'available' ? msg(L, 'متوفر', 'disponible', 'available') : msg(L, 'غير متوفر', 'absent', 'missing')}</td>
                  <td className="py-1.5 text-[10.5px] text-slate-500 max-w-[260px] truncate" title={r.detail}>{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <MiniGeoMap shapes={shapes} aoi={p.workspace?.aoiRing || null} height={320} />
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="text-xs font-bold mb-2">{msg(L, 'المخطط مقابل الفعلي (4D)', 'Prévu vs réel (4D)', 'Planned vs actual (4D)')}</div>
        {!timeline ? (
          <p className="text-[11px] text-slate-500">{msg(L, 'لا يوجد تخطيط ورشة (تاريخ انطلاق + أنشطة).', 'Aucun planning de chantier (date de démarrage + activités).', 'No construction schedule (start date + activities).')}</p>
        ) : (
          <table className="w-full text-[11px] font-mono">
            <thead><tr className="text-slate-500"><th className="text-start">Date</th><th className="text-end">{msg(L, 'مخطط', 'Prévu', 'Planned')}</th><th className="text-end">{msg(L, 'فعلي', 'Réel', 'Actual')}</th></tr></thead>
            <tbody>
              {timeline.map((t) => (
                <tr key={t.date} className="border-t border-slate-100">
                  <td>{t.date}</td>
                  <td className="text-end">{t.planned.toFixed(0)}%</td>
                  <td className="text-end">{t.actual === null ? '—' : `${t.actual.toFixed(0)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[10.5px] text-slate-500 mt-1">{msg(L, 'القيمة الفعلية معروفة لتاريخ اليوم فقط (القياسات المصادق عليها).', 'Le réel n’est connu qu’à la date du jour (mesures validées).', 'Actual progress is only known for today (validated measurements).')}</p>
      </div>
    </div>
  );
};
