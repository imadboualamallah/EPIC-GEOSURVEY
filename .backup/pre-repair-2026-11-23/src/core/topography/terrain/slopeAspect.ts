/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Horn's 3x3 Terrain Slope (deg & %) and Aspect (azimuth clockwise from North) Calculator
 * with NODATA-safe edge fallback.
 */

import type { DemRaster, SlopeAspectGrid } from '../../../types/index.ts';

export function computeSlopeAndAspect(dem: DemRaster): SlopeAspectGrid {
  const { cols, rows, cellSizeM, values } = dem;
  const total = cols * rows;
  const slopeDeg = new Array<number>(total).fill(NaN);
  const slopePct = new Array<number>(total).fill(NaN);
  const aspectDeg = new Array<number>(total).fill(NaN);

  const at = (r: number, c: number): number => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return NaN;
    return values[r * cols + c];
  };

  let minSlopeDeg = Infinity;
  let maxSlopeDeg = -Infinity;
  let sumSlopeDeg = 0;
  let minSlopePct = Infinity;
  let maxSlopePct = -Infinity;
  let sumSlopePct = 0;
  let count = 0;

  let cFlat = 0;
  let cGentle = 0;
  let cModerate = 0;
  let cSteep = 0;
  let cVerySteep = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const zE = values[idx];
      if (!Number.isFinite(zE)) continue;

      // Horn's 3x3 window: substitute missing border/NODATA neighbors with center zE
      // Wait: if BOTH left & right are NODATA, use finite one-sided difference on valid neighbors!
      const zTL = at(r + 1, c - 1);
      const zT = at(r + 1, c);
      const zTR = at(r + 1, c + 1);
      const zL = at(r, c - 1);
      const zR = at(r, c + 1);
      const zBL = at(r - 1, c - 1);
      const zB = at(r - 1, c);
      const zBR = at(r - 1, c + 1);

      let dzDx = 0;
      let dzDy = 0;

      // Prefer Horn's 3x3 when all 8 neighbors exist
      if (
        Number.isFinite(zTL) &&
        Number.isFinite(zT) &&
        Number.isFinite(zTR) &&
        Number.isFinite(zL) &&
        Number.isFinite(zR) &&
        Number.isFinite(zBL) &&
        Number.isFinite(zB) &&
        Number.isFinite(zBR)
      ) {
        // Note: r increases northward (y increases upward)
        dzDx = (zTR + 2 * zR + zBR - (zTL + 2 * zL + zBL)) / (8 * cellSizeM);
        dzDy = (zTL + 2 * zT + zTR - (zBL + 2 * zB + zBR)) / (8 * cellSizeM);
      } else {
        // Edge-safe finite difference using valid cardinal neighbors
        if (Number.isFinite(zR) && Number.isFinite(zL)) {
          dzDx = (zR - zL) / (2 * cellSizeM);
        } else if (Number.isFinite(zR)) {
          dzDx = (zR - zE) / cellSizeM;
        } else if (Number.isFinite(zL)) {
          dzDx = (zE - zL) / cellSizeM;
        }

        if (Number.isFinite(zT) && Number.isFinite(zB)) {
          dzDy = (zT - zB) / (2 * cellSizeM);
        } else if (Number.isFinite(zT)) {
          dzDy = (zT - zE) / cellSizeM;
        } else if (Number.isFinite(zB)) {
          dzDy = (zE - zB) / cellSizeM;
        }
      }

      const grad = Math.hypot(dzDx, dzDy);
      const sPct = grad * 100;
      const sDeg = (Math.atan(grad) * 180) / Math.PI;

      // Downslope aspect vector (-dzDx, -dzDy), clockwise from North (0° = North, 90° = East, 180° = South, 270° = West)
      let asp = -1;
      if (grad > 1e-6) {
        const rad = Math.atan2(-dzDx, -dzDy);
        asp = ((rad * 180) / Math.PI + 360) % 360;
      }

      slopeDeg[idx] = Number(sDeg.toFixed(2));
      slopePct[idx] = Number(sPct.toFixed(2));
      aspectDeg[idx] = asp === -1 ? -1 : Number(asp.toFixed(1));

      count += 1;
      sumSlopeDeg += sDeg;
      sumSlopePct += sPct;
      if (sDeg < minSlopeDeg) minSlopeDeg = sDeg;
      if (sDeg > maxSlopeDeg) maxSlopeDeg = sDeg;
      if (sPct < minSlopePct) minSlopePct = sPct;
      if (sPct > maxSlopePct) maxSlopePct = sPct;

      if (sPct < 3) cFlat += 1;
      else if (sPct < 8) cGentle += 1;
      else if (sPct < 15) cModerate += 1;
      else if (sPct < 30) cSteep += 1;
      else cVerySteep += 1;
    }
  }

  const pctOf = (v: number) => (count > 0 ? Number(((v / count) * 100).toFixed(1)) : 0);

  return {
    cols,
    rows,
    slopeDeg,
    slopePct,
    aspectDeg,
    minSlopeDeg: count > 0 ? Number(minSlopeDeg.toFixed(2)) : 0,
    maxSlopeDeg: count > 0 ? Number(maxSlopeDeg.toFixed(2)) : 0,
    meanSlopeDeg: count > 0 ? Number((sumSlopeDeg / count).toFixed(2)) : 0,
    minSlopePct: count > 0 ? Number(minSlopePct.toFixed(2)) : 0,
    maxSlopePct: count > 0 ? Number(maxSlopePct.toFixed(2)) : 0,
    meanSlopePct: count > 0 ? Number((sumSlopePct / count).toFixed(2)) : 0,
    slopeClassesPct: {
      flat_0_3: pctOf(cFlat),
      gentle_3_8: pctOf(cGentle),
      moderate_8_15: pctOf(cModerate),
      steep_15_30: pctOf(cSteep),
      verySteep_gt30: pctOf(cVerySteep),
    },
  };
}
