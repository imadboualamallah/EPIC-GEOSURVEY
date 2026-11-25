/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Lightweight SVG renderer for WGS84 geometry (EPIC cells, AOI, generated design geometry).
 * Uses a local equirectangular projection centred on the data – display only;
 * every measurement is computed by the engines in projected metres.
 */

import React, { useMemo } from 'react';

export interface MiniMapShape {
  id: string;
  ring?: [number, number][]; // polygon outer ring (lon, lat)
  line?: [number, number][];
  point?: [number, number];
  fill?: string;
  stroke?: string;
  opacity?: number;
  title?: string;
}

export const MiniGeoMap: React.FC<{
  shapes: MiniMapShape[];
  aoi?: [number, number][] | null;
  height?: number;
  onShapeClick?: (id: string) => void;
}> = ({ shapes, aoi, height = 360, onShapeClick }) => {
  const W = 800;
  const H = height * 2;
  const view = useMemo(() => {
    const pts: [number, number][] = [];
    for (const s of shapes) {
      if (s.ring) pts.push(...s.ring);
      if (s.line) pts.push(...s.line);
      if (s.point) pts.push(s.point);
    }
    if (aoi) pts.push(...aoi);
    if (!pts.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const k = Math.cos(((minY + maxY) / 2) * (Math.PI / 180));
    const spanX = Math.max(1e-9, (maxX - minX) * k);
    const spanY = Math.max(1e-9, maxY - minY);
    const s = Math.min((W - 20) / spanX, (H - 20) / spanY);
    const ox = (W - spanX * s) / 2;
    const oy = (H - spanY * s) / 2;
    return (p: [number, number]) => [ox + (p[0] - minX) * k * s, H - oy - (p[1] - minY) * s] as [number, number];
  }, [shapes, aoi, H]);

  if (!view) return <div className="h-40 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">—</div>;
  const path = (r: [number, number][], close: boolean) => r.map((p, i) => `${i ? 'L' : 'M'}${view(p).map((v) => v.toFixed(1)).join(',')}`).join(' ') + (close ? 'Z' : '');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl border border-slate-200 bg-slate-50" style={{ height }} data-testid="mini-geo-map">
      {shapes.map((s) => {
        const common = {
          key: s.id,
          onClick: onShapeClick ? () => onShapeClick(s.id) : undefined,
          style: { cursor: onShapeClick ? 'pointer' : undefined },
        };
        if (s.ring)
          return (
            <path {...common} d={path(s.ring, true)} fill={s.fill || '#cbd5e1'} fillOpacity={s.opacity ?? 0.7} stroke={s.stroke || '#ffffff'} strokeWidth={0.8}>
              {s.title && <title>{s.title}</title>}
            </path>
          );
        if (s.line)
          return (
            <path {...common} d={path(s.line, false)} fill="none" stroke={s.stroke || '#dc2626'} strokeWidth={2} strokeOpacity={s.opacity ?? 0.9}>
              {s.title && <title>{s.title}</title>}
            </path>
          );
        if (s.point) {
          const [x, y] = view(s.point);
          return (
            <circle {...common} cx={x} cy={y} r={4} fill={s.fill || '#2563eb'}>
              {s.title && <title>{s.title}</title>}
            </circle>
          );
        }
        return null;
      })}
      {aoi && aoi.length >= 3 && <path d={path(aoi, true)} fill="none" stroke="#f59e0b" strokeWidth={2} strokeDasharray="6 4" />}
    </svg>
  );
};
