/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cross-sections perpendicular to the drawn profile alignment + average-end-area volumes.
 */

import React, { useState } from 'react';
import type { DemRaster } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { computeCrossSections, crossSectionVolumes, CrossSection } from '../../core/topography/terrain/surveyImport.ts';

export const CrossSectionPanel: React.FC<{ dem: DemRaster; alignment: [number, number][]; language: Language }> = ({ dem, alignment, language }) => {
  const [interval, setInterval_] = useState('20');
  const [halfWidth, setHalfWidth] = useState('10');
  const [designZ, setDesignZ] = useState('');
  const [sections, setSections] = useState<CrossSection[] | null>(null);

  const run = () => {
    setSections(
      computeCrossSections(dem, alignment, {
        intervalM: Number(interval),
        halfWidthM: Number(halfWidth),
        designZ: designZ.trim() === '' ? null : Number(designZ),
      })
    );
  };
  const vol = sections ? crossSectionVolumes(sections) : null;

  if (alignment.length < 2) {
    return <p className="text-[11px] text-slate-500">{msg(language, 'ارسم محوراً على الخريطة لحساب المقاطع العرضية.', 'Tracez un axe sur la carte pour calculer les profils en travers.', 'Draw an alignment on the map to compute cross-sections.')}</p>;
  }

  return (
    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-3" data-testid="cross-section-panel">
      <div className="text-xs font-bold text-slate-900">{msg(language, 'المقاطع العرضية', 'Profils en travers', 'Cross-sections')}</div>
      <div className="flex flex-wrap items-end gap-2 text-[11px]">
        <label>
          {msg(language, 'التباعد (م)', 'Équidistance (m)', 'Interval (m)')}
          <input type="number" min="1" value={interval} onChange={(e) => setInterval_(e.target.value)} className="block w-20 px-2 py-1 border border-slate-200 rounded-lg font-mono" />
        </label>
        <label>
          {msg(language, 'نصف العرض (م)', 'Demi-largeur (m)', 'Half-width (m)')}
          <input type="number" min="1" value={halfWidth} onChange={(e) => setHalfWidth(e.target.value)} className="block w-20 px-2 py-1 border border-slate-200 rounded-lg font-mono" />
        </label>
        <label>
          {msg(language, 'منسوب التصميم (م، اختياري)', 'Cote projet (m, optionnel)', 'Design level (m, optional)')}
          <input type="number" step="0.01" value={designZ} onChange={(e) => setDesignZ(e.target.value)} className="block w-28 px-2 py-1 border border-slate-200 rounded-lg font-mono" />
        </label>
        <button type="button" onClick={run} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">
          {msg(language, 'حساب', 'Calculer', 'Compute')}
        </button>
      </div>
      {sections && (
        <>
          {vol && vol.cutM3 !== null && (
            <div className="text-xs font-mono text-slate-800">
              {msg(language, 'الحجوم (المقاطع المتوسطة):', 'Volumes (aire moyenne) :', 'Volumes (average end area):')} {msg(language, 'حفر', 'déblai', 'cut')} {vol.cutM3.toFixed(1)} m³ · {msg(language, 'ردم', 'remblai', 'fill')} {(vol.fillM3 as number).toFixed(1)} m³
            </div>
          )}
          {designZ.trim() !== '' && vol && vol.cutM3 === null && (
            <div className="text-[11px] text-amber-800">{msg(language, 'بعض المقاطع خارج نطاق النموذج الرقمي: الحجوم غير محسوبة.', 'Certaines sections sortent du MNT : volumes non calculés.', 'Some sections fall outside the DEM: volumes not computed.')}</div>
          )}
          <div className="max-h-56 overflow-y-auto">
            <table className="w-full text-[11px] font-mono">
              <thead>
                <tr className="text-slate-500">
                  <th className="text-start">PK</th>
                  <th className="text-end">Z axe</th>
                  <th className="text-end">Zmin</th>
                  <th className="text-end">Zmax</th>
                  <th className="text-end">{msg(language, 'حفر م²', 'Déblai m²', 'Cut m²')}</th>
                  <th className="text-end">{msg(language, 'ردم م²', 'Remblai m²', 'Fill m²')}</th>
                </tr>
              </thead>
              <tbody>
                {sections.map((s) => {
                  const zs = s.samples.map((x) => x.groundZ).filter((z): z is number => z !== null);
                  return (
                    <tr key={s.chainageM} className="border-t border-slate-200">
                      <td>{s.chainageM.toFixed(1)}</td>
                      <td className="text-end">{s.centerZ !== null ? s.centerZ.toFixed(2) : '—'}</td>
                      <td className="text-end">{zs.length ? Math.min(...zs).toFixed(2) : '—'}</td>
                      <td className="text-end">{zs.length ? Math.max(...zs).toFixed(2) : '—'}</td>
                      <td className="text-end">{s.cutAreaM2 !== null ? s.cutAreaM2.toFixed(2) : '—'}</td>
                      <td className="text-end">{s.fillAreaM2 !== null ? s.fillAreaM2.toFixed(2) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
