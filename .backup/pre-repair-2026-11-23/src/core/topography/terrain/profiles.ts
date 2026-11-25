/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Longitudinal Cross-Section Terrain Profile Slicer along user polyline A -> B.
 */

import type {
  DemRaster,
  ProfileStationSample,
  TerrainProfileResult,
} from '../../../types/index.ts';
import { sampleDemElevation } from './dem.ts';

export function computeTerrainProfile(
  dem: DemRaster,
  vertices: [number, number][],
  options?: {
    sampleStepM?: number;
    designDatumZ?: number | null;
  }
): TerrainProfileResult {
  if (vertices.length < 2) {
    return {
      vertices,
      totalLength2DM: 0,
      surfaceLength3DM: 0,
      sampleStepM: options?.sampleStepM || dem.cellSizeM,
      stations: [],
      minElevationM: null,
      maxElevationM: null,
      elevationGainM: 0,
      elevationLossM: 0,
      maxSlopePct: 0,
    };
  }

  let totalLength2DM = 0;
  const segLengths: number[] = [];
  for (let i = 1; i < vertices.length; i++) {
    const d = Math.hypot(vertices[i][0] - vertices[i - 1][0], vertices[i][1] - vertices[i - 1][1]);
    segLengths.push(d);
    totalLength2DM += d;
  }

  const defaultStep = Math.max(0.25, Math.min(dem.cellSizeM * 0.5, totalLength2DM / 60 || 0.5));
  const sampleStepM = options?.sampleStepM && options.sampleStepM > 0 ? options.sampleStepM : defaultStep;
  const designZ =
    options?.designDatumZ !== undefined && options?.designDatumZ !== null && Number.isFinite(options.designDatumZ)
      ? options.designDatumZ
      : null;

  const stations: ProfileStationSample[] = [];
  let cumDist = 0;

  for (let si = 0; si < segLengths.length; si++) {
    const [x1, y1] = vertices[si];
    const [x2, y2] = vertices[si + 1];
    const segLen = segLengths[si];
    if (segLen <= 1e-6) continue;
    const steps = Math.max(1, Math.ceil(segLen / sampleStepM));

    const startK = si === 0 ? 0 : 1;
    for (let k = startK; k <= steps; k++) {
      const t = k / steps;
      const ex = x1 + t * (x2 - x1);
      const ey = y1 + t * (y2 - y1);
      const dist = cumDist + t * segLen;
      const gz = sampleDemElevation(dem, ex, ey);
      const gRounded = gz !== null && Number.isFinite(gz) ? Number(gz.toFixed(3)) : null;

      let cutDepthM: number | null = null;
      let fillDepthM: number | null = null;
      if (gRounded !== null && designZ !== null) {
        const diff = gRounded - designZ;
        cutDepthM = diff > 0 ? Number(diff.toFixed(3)) : 0;
        fillDepthM = diff < 0 ? Number(Math.abs(diff).toFixed(3)) : 0;
      }

      stations.push({
        distanceM: Number(dist.toFixed(2)),
        easting: Number(ex.toFixed(3)),
        northing: Number(ey.toFixed(3)),
        groundElevationM: gRounded,
        designElevationM: designZ,
        cutDepthM,
        fillDepthM,
      });
    }
    cumDist += segLen;
  }

  let minElevationM: number | null = null;
  let maxElevationM: number | null = null;
  let elevationGainM = 0;
  let elevationLossM = 0;
  let surfaceLength3DM = 0;
  let maxSlopePct = 0;

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    if (s.groundElevationM !== null) {
      if (minElevationM === null || s.groundElevationM < minElevationM) minElevationM = s.groundElevationM;
      if (maxElevationM === null || s.groundElevationM > maxElevationM) maxElevationM = s.groundElevationM;
    }
    if (i > 0) {
      const prev = stations[i - 1];
      const dd = s.distanceM - prev.distanceM;
      if (prev.groundElevationM !== null && s.groundElevationM !== null && dd > 0) {
        const dz = s.groundElevationM - prev.groundElevationM;
        if (dz > 0) elevationGainM += dz;
        else elevationLossM += Math.abs(dz);
        surfaceLength3DM += Math.hypot(dd, dz);
        const slope = (Math.abs(dz) / dd) * 100;
        if (slope > maxSlopePct) maxSlopePct = slope;
      } else {
        surfaceLength3DM += dd;
      }
    }
  }

  return {
    vertices,
    totalLength2DM: Number(totalLength2DM.toFixed(2)),
    surfaceLength3DM: Number(surfaceLength3DM.toFixed(2)),
    sampleStepM: Number(sampleStepM.toFixed(2)),
    stations,
    minElevationM,
    maxElevationM,
    elevationGainM: Number(elevationGainM.toFixed(2)),
    elevationLossM: Number(elevationLossM.toFixed(2)),
    maxSlopePct: Number(maxSlopePct.toFixed(1)),
  };
}
