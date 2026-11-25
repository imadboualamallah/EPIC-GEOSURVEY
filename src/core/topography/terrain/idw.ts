/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Inverse Distance Weighting (IDW) Surface Interpolation Engine.
 * Strictly operates in projected Easting/Northing meters and respects convex hull / AOI bounds.
 */

import type { DeduplicatedTerrainVertex } from './qualityControl.ts';

export function interpolateIdwElevation(
  vertices: DeduplicatedTerrainVertex[],
  x: number,
  y: number,
  options?: {
    power?: number;
    maxNeighbors?: number;
    searchRadiusM?: number;
  }
): number | null {
  if (vertices.length === 0) return null;
  const power = options?.power && options.power > 0 ? options.power : 2;
  const maxNeighbors = options?.maxNeighbors && options.maxNeighbors > 0 ? options.maxNeighbors : 16;
  const searchRadiusM = options?.searchRadiusM && options.searchRadiusM > 0 ? options.searchRadiusM : Infinity;

  const nearest: Array<{ dist2: number; z: number }> = [];

  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    const dx = x - v.x;
    const dy = y - v.y;
    const dist2 = dx * dx + dy * dy;
    if (dist2 < 1e-10) {
      return v.z; // exact match at survey point
    }
    if (searchRadiusM < Infinity && dist2 > searchRadiusM * searchRadiusM) continue;
    nearest.push({ dist2, z: v.z });
  }

  if (nearest.length === 0) return null;

  if (nearest.length > maxNeighbors) {
    nearest.sort((a, b) => a.dist2 - b.dist2);
    nearest.length = maxNeighbors;
  }

  let weightSum = 0;
  let weightedZ = 0;
  const halfPower = power / 2;

  for (let i = 0; i < nearest.length; i++) {
    const w = 1 / Math.pow(nearest[i].dist2, halfPower);
    weightSum += w;
    weightedZ += w * nearest[i].z;
  }

  return weightSum > 0 ? weightedZ / weightSum : null;
}
