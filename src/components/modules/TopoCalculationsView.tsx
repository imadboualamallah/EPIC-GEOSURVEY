/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Deterministic topographic calculations. Every result shows INPUT → FORMULA → RESULT (unit, precision).
 */

import React, { useMemo, useState } from 'react';
import type { GeoPoint } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  calculateDistance2D,
  calculateDistance3D,
  calculateDeltaZ,
  calculateSlopePercent,
  calculateBearing,
  calculatePolygonAreaAndPerimeter,
  computePolarPoint,
  computeTraverse,
  interpolateElevation,
  parseCoordinateCSV,
} from '../../utils/topoMath.ts';

type Tab = 'two_points' | 'polar' | 'area' | 'traverse';

const inp = 'w-full px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-mono';
const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));
const f = (v: number | null | undefined, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d));

const ResultRow: React.FC<{ label: string; formula: string; value: string; unit: string }> = ({ label, formula, value, unit }) => (
  <tr className="border-t border-slate-100">
    <td className="py-1.5 font-semibold text-slate-800">{label}</td>
    <td className="py-1.5 font-mono text-[10.5px] text-slate-500">{formula}</td>
    <td className="py-1.5 font-mono text-end text-slate-900">{value}</td>
    <td className="py-1.5 ps-2 text-slate-500">{unit}</td>
  </tr>
);

export const TopoCalculationsView: React.FC<{ language: Language }> = ({ language }) => {
  const [tab, setTab] = useState<Tab>('two_points');
  const [a, setA] = useState({ e: '', n: '', z: '' });
  const [b, setB] = useState({ e: '', n: '', z: '' });
  const [interpD, setInterpD] = useState('');
  const [polar, setPolar] = useState({ az: '', d: '', dz: '' });
  const [areaText, setAreaText] = useState('');
  const [trav, setTrav] = useState({ az0: '', closeE: '', closeN: '', closeAz: '', closeAngle: '', legs: '' });

  const pA: GeoPoint = { id: 'A', name: 'A', easting: num(a.e), northing: num(a.n), elevation: num(a.z) };
  const pB: GeoPoint = { id: 'B', name: 'B', easting: num(b.e), northing: num(b.n), elevation: num(b.z) };
  const xyOk = [pA.easting, pA.northing, pB.easting, pB.northing].every(Number.isFinite);
  const zOk = Number.isFinite(pA.elevation) && Number.isFinite(pB.elevation);

  const areaPts = useMemo(() => parseCoordinateCSV(areaText), [areaText]);
  const areaRes = areaPts.points.length >= 3 ? calculatePolygonAreaAndPerimeter(areaPts.points) : null;

  const travRes = useMemo(() => {
    const legs = trav.legs
      .split(/\r?\n/)
      .map((l) => l.trim().split(/[;,\s]+/).map(Number))
      .filter((p) => p.length >= 2 && p.every(Number.isFinite))
      .map((p) => ({ angleGrads: p[0], distanceM: p[1] }));
    if (!xyOk || legs.length === 0 || !Number.isFinite(num(trav.az0))) return null;
    const closeE = num(trav.closeE);
    const closeN = num(trav.closeN);
    return computeTraverse({
      start: { easting: pA.easting, northing: pA.northing },
      startAzimuthGrads: num(trav.az0),
      legs,
      closeTo: Number.isFinite(closeE) && Number.isFinite(closeN) ? { easting: closeE, northing: closeN } : null,
      closingAzimuthGrads: Number.isFinite(num(trav.closeAz)) ? num(trav.closeAz) : null,
      closingAngleGrads: Number.isFinite(num(trav.closeAngle)) ? num(trav.closeAngle) : null,
    });
  }, [trav, pA.easting, pA.northing, xyOk]);

  const pointInputs = (label: string, v: typeof a, set: (x: typeof a) => void) => (
    <div className="space-y-1">
      <div className="text-[11px] font-bold text-slate-600">{label}</div>
      <div className="grid grid-cols-3 gap-1.5">
        <input className={inp} placeholder="X / E" value={v.e} onChange={(e) => set({ ...v, e: e.target.value })} />
        <input className={inp} placeholder="Y / N" value={v.n} onChange={(e) => set({ ...v, n: e.target.value })} />
        <input className={inp} placeholder="Z" value={v.z} onChange={(e) => set({ ...v, z: e.target.value })} />
      </div>
    </div>
  );

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'two_points', label: msg(language, 'نقطتان', 'Deux points', 'Two points') },
    { id: 'polar', label: msg(language, 'إسقاط قطبي', 'Rayonnement', 'Polar point') },
    { id: 'area', label: msg(language, 'المساحة والمحيط', 'Surface & périmètre', 'Area & perimeter') },
    { id: 'traverse', label: msg(language, 'المضلع (Bowditch)', 'Cheminement (Bowditch)', 'Traverse (Bowditch)') },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4" data-testid="topo-calculations">
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${tab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {(tab === 'two_points' || tab === 'polar' || tab === 'traverse') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pointInputs(tab === 'two_points' ? 'A' : msg(language, 'المحطة', 'Station', 'Station'), a, setA)}
          {tab === 'two_points' && pointInputs('B', b, setB)}
        </div>
      )}

      {tab === 'two_points' && (
        <>
          <table className="w-full text-xs">
            <tbody>
              <ResultRow label={msg(language, 'المسافة الأفقية', 'Distance horizontale', 'Horizontal distance')} formula="√(ΔE² + ΔN²)" value={xyOk ? f(calculateDistance2D(pA, pB)) : '—'} unit="m" />
              <ResultRow label={msg(language, 'المسافة المائلة', 'Distance inclinée', 'Slope distance')} formula="√(ΔE² + ΔN² + ΔZ²)" value={xyOk && zOk ? f(calculateDistance3D(pA, pB)) : '—'} unit="m" />
              <ResultRow label="ΔZ" formula="Z_B − Z_A" value={zOk ? f(calculateDeltaZ(pA, pB)) : '—'} unit="m" />
              <ResultRow label={msg(language, 'الميل', 'Pente', 'Grade')} formula="ΔZ / D_h × 100" value={xyOk && zOk ? f(calculateSlopePercent(pA, pB), 2) : '—'} unit="%" />
              <ResultRow label={msg(language, 'الاتجاه (Gisement)', 'Gisement', 'Azimuth')} formula="atan2(ΔE, ΔN)" value={xyOk ? `${f(calculateBearing(pA, pB).grads, 4)} gon / ${f(calculateBearing(pA, pB).degrees, 4)}°` : '—'} unit="" />
            </tbody>
          </table>
          <div className="flex items-center gap-2 text-xs">
            <span>{msg(language, 'استكمال Z على مسافة من A:', 'Interpolation de Z à une distance de A :', 'Interpolate Z at distance from A:')}</span>
            <input className={`${inp} w-28`} value={interpD} onChange={(e) => setInterpD(e.target.value)} placeholder="m" />
            <strong className="font-mono">{xyOk && zOk && Number.isFinite(num(interpD)) ? `${f(interpolateElevation(pA, pB, num(interpD)))} m` : '—'}</strong>
          </div>
          {!zOk && xyOk && <p className="text-[11px] text-amber-800">{msg(language, 'Z غير مُدخل: لا تُحسب القيم الرأسية.', 'Z non saisi : valeurs verticales non calculées.', 'Z not entered: vertical values not computed.')}</p>}
        </>
      )}

      {tab === 'polar' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <input className={inp} placeholder={msg(language, 'الاتجاه (gon)', 'Gisement (gon)', 'Azimuth (gon)')} value={polar.az} onChange={(e) => setPolar({ ...polar, az: e.target.value })} />
            <input className={inp} placeholder={msg(language, 'مسافة أفقية (م)', 'Distance horiz. (m)', 'Horiz. distance (m)')} value={polar.d} onChange={(e) => setPolar({ ...polar, d: e.target.value })} />
            <input className={inp} placeholder="ΔZ (m)" value={polar.dz} onChange={(e) => setPolar({ ...polar, dz: e.target.value })} />
          </div>
          {(() => {
            const ok = Number.isFinite(pA.easting) && Number.isFinite(pA.northing) && Number.isFinite(num(polar.az)) && Number.isFinite(num(polar.d));
            const r = ok ? computePolarPoint(pA, num(polar.az), num(polar.d), num(polar.dz)) : null;
            return (
              <table className="w-full text-xs">
                <tbody>
                  <ResultRow label="E" formula="E_S + D·sin(G)" value={r ? f(r.easting) : '—'} unit="m" />
                  <ResultRow label="N" formula="N_S + D·cos(G)" value={r ? f(r.northing) : '—'} unit="m" />
                  <ResultRow label="Z" formula="Z_S + ΔZ" value={r ? f(r.elevation) : '—'} unit="m" />
                </tbody>
              </table>
            );
          })()}
        </>
      )}

      {tab === 'area' && (
        <>
          <textarea rows={6} className={inp} placeholder={'P1;503800.00;365000.00;164.5\nP2;504700.00;365000.00;166.1\n...'} value={areaText} onChange={(e) => setAreaText(e.target.value)} />
          {areaPts.errors.slice(0, 3).map((er, i) => (
            <div key={i} className="text-[11px] text-rose-700">{er}</div>
          ))}
          <table className="w-full text-xs">
            <tbody>
              <ResultRow label={msg(language, 'عدد الرؤوس', 'Sommets', 'Vertices')} formula="" value={String(areaPts.points.length)} unit="" />
              <ResultRow label={msg(language, 'المساحة', 'Surface', 'Area')} formula="½ |Σ (E_i·N_{i+1} − E_{i+1}·N_i)|" value={areaRes ? f(areaRes.areaM2, 2) : '—'} unit="m²" />
              <ResultRow label={msg(language, 'المحيط', 'Périmètre', 'Perimeter')} formula="Σ D_i" value={areaRes ? f(areaRes.perimeterM, 2) : '—'} unit="m" />
            </tbody>
          </table>
        </>
      )}

      {tab === 'traverse' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <input className={inp} placeholder={msg(language, 'اتجاه الضلع الأول (gon)', 'Gisement départ (gon)', 'Start azimuth (gon)')} value={trav.az0} onChange={(e) => setTrav({ ...trav, az0: e.target.value })} />
            <input className={inp} placeholder={msg(language, 'E الإغلاق', 'E fermeture', 'Closing E')} value={trav.closeE} onChange={(e) => setTrav({ ...trav, closeE: e.target.value })} />
            <input className={inp} placeholder={msg(language, 'N الإغلاق', 'N fermeture', 'Closing N')} value={trav.closeN} onChange={(e) => setTrav({ ...trav, closeN: e.target.value })} />
            <input className={inp} placeholder={msg(language, 'اتجاه الإغلاق (gon)', 'Gisement final (gon)', 'Closing azimuth (gon)')} value={trav.closeAz} onChange={(e) => setTrav({ ...trav, closeAz: e.target.value })} />
            <input className={inp} placeholder={msg(language, 'زاوية الإغلاق (gon)', 'Angle final (gon)', 'Closing angle (gon)')} value={trav.closeAngle} onChange={(e) => setTrav({ ...trav, closeAngle: e.target.value })} />
          </div>
          <textarea rows={5} className={inp} placeholder={msg(language, 'سطر لكل ضلع: الزاوية (gon) المسافة (م)', 'Une ligne par côté : angle (gon) distance (m)', 'One line per leg: angle (gon) distance (m)')} value={trav.legs} onChange={(e) => setTrav({ ...trav, legs: e.target.value })} />
          {travRes ? (
            <div className="space-y-2 text-xs">
              <div className="font-mono text-slate-700">
                L = {f(travRes.totalLengthM, 2)} m · fE = {f(travRes.misclosureE, 3)} · fN = {f(travRes.misclosureN, 3)} · f = {f(travRes.linearMisclosureM, 3)} m
                {travRes.relativePrecision ? ` · 1/${Math.round(travRes.relativePrecision)}` : ''}
                {travRes.angularMisclosureGrads !== null ? ` · fα = ${f(travRes.angularMisclosureGrads * 10000, 0)} dmgon` : ''}
              </div>
              <table className="w-full font-mono text-[11px]">
                <thead>
                  <tr className="text-slate-500">
                    <th className="text-start">#</th>
                    <th className="text-end">E brut</th>
                    <th className="text-end">N brut</th>
                    <th className="text-end">E comp.</th>
                    <th className="text-end">N comp.</th>
                  </tr>
                </thead>
                <tbody>
                  {travRes.points.map((p, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td>S{i + 1}</td>
                      <td className="text-end">{f(p.rawEasting)}</td>
                      <td className="text-end">{f(p.rawNorthing)}</td>
                      <td className="text-end">{f(p.easting)}</td>
                      <td className="text-end">{f(p.northing)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!trav.closeE && <p className="text-[11px] text-amber-800">{msg(language, 'مضلع مفتوح: بدون تعويض.', 'Cheminement ouvert : pas de compensation.', 'Open traverse: no adjustment.')}</p>}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">{msg(language, 'أدخل المحطة الأولى واتجاه الانطلاق والأضلاع.', 'Saisissez la station de départ, le gisement et les côtés.', 'Enter the start station, start azimuth and legs.')}</p>
          )}
        </>
      )}
    </div>
  );
};
