/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Earthwork Cut & Fill Volume Calculator operating on real DEM Raster.
 * Supports flat design datum Z or sloped design grading plane.
 */

import type { DemRaster, TerrainCutFillResult } from '../../../types/index.ts';

export function computeDemCutAndFill(
  dem: DemRaster,
  options: {
    mode?: 'flat_datum' | 'sloped_plane';
    datumElevationM: number;
    slopeXPercent?: number;
    slopeYPercent?: number;
  }
): TerrainCutFillResult {
  const mode = options.mode || 'flat_datum';
  const datumZ = Number.isFinite(options.datumElevationM) ? options.datumElevationM : dem.meanElevationM;
  const slopeXPct = mode === 'sloped_plane' && Number.isFinite(options.slopeXPercent) ? Number(options.slopeXPercent) : 0;
  const slopeYPct = mode === 'sloped_plane' && Number.isFinite(options.slopeYPercent) ? Number(options.slopeYPercent) : 0;

  const cxRef = (dem.minX + dem.maxX) / 2;
  const cyRef = (dem.minY + dem.maxY) / 2;
  const cellArea = dem.cellSizeM * dem.cellSizeM;

  const deltaValues = new Array<number>(dem.values.length).fill(NaN);
  let cutVolumeM3 = 0;
  let fillVolumeM3 = 0;
  let cutAreaM2 = 0;
  let fillAreaM2 = 0;
  let neutralAreaM2 = 0;
  let maxCutDepthM = 0;
  let maxFillDepthM = 0;

  for (let r = 0; r < dem.rows; r++) {
    const cy = dem.minY + (r + 0.5) * dem.cellSizeM;
    for (let c = 0; c < dem.cols; c++) {
      const idx = r * dem.cols + c;
      const groundZ = dem.values[idx];
      if (!Number.isFinite(groundZ)) continue;

      const cx = dem.minX + (c + 0.5) * dem.cellSizeM;
      const designZ =
        mode === 'sloped_plane'
          ? datumZ + (slopeXPct / 100) * (cx - cxRef) + (slopeYPct / 100) * (cy - cyRef)
          : datumZ;

      const delta = groundZ - designZ;
      deltaValues[idx] = Number(delta.toFixed(4));

      if (delta > 0.001) {
        cutVolumeM3 += delta * cellArea;
        cutAreaM2 += cellArea;
        if (delta > maxCutDepthM) maxCutDepthM = delta;
      } else if (delta < -0.001) {
        const fillDepth = Math.abs(delta);
        fillVolumeM3 += fillDepth * cellArea;
        fillAreaM2 += cellArea;
        if (fillDepth > maxFillDepthM) maxFillDepthM = fillDepth;
      } else {
        neutralAreaM2 += cellArea;
      }
    }
  }

  return {
    mode,
    datumElevationM: Number(datumZ.toFixed(3)),
    slopeXPercent: slopeXPct,
    slopeYPercent: slopeYPct,
    cutVolumeM3: Number(cutVolumeM3.toFixed(2)),
    fillVolumeM3: Number(fillVolumeM3.toFixed(2)),
    netVolumeM3: Number((cutVolumeM3 - fillVolumeM3).toFixed(2)),
    cutAreaM2: Number(cutAreaM2.toFixed(2)),
    fillAreaM2: Number(fillAreaM2.toFixed(2)),
    neutralAreaM2: Number(neutralAreaM2.toFixed(2)),
    maxCutDepthM: Number(maxCutDepthM.toFixed(3)),
    maxFillDepthM: Number(maxFillDepthM.toFixed(3)),
    deltaValues,
  };
}
