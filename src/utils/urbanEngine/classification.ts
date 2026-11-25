/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Choropleth classification methods for thematic maps.
 * Returns the k-1 interior break values (upper bounds of classes 1..k-1).
 */

export type ClassificationMethod = 'quantile' | 'equal_interval' | 'natural_breaks' | 'custom';

export function equalIntervalBreaks(sorted: number[], k: number): number[] {
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (!(max > min)) return [];
  const step = (max - min) / k;
  return Array.from({ length: k - 1 }, (_, i) => min + step * (i + 1));
}

export function quantileBreaks(sorted: number[], k: number): number[] {
  if (sorted.length === 0 || sorted[0] === sorted[sorted.length - 1]) return [];
  const out: number[] = [];
  for (let i = 1; i < k; i++) {
    const idx = Math.min(sorted.length - 1, Math.floor((i / k) * sorted.length));
    out.push(sorted[idx]);
  }
  return out;
}

/** Fisher–Jenks natural breaks (exact DP on up to 1000 representative values). */
export function naturalBreaks(sortedAll: number[], k: number): number[] {
  if (sortedAll.length === 0 || sortedAll[0] === sortedAll[sortedAll.length - 1]) return [];
  let data = sortedAll;
  if (data.length > 1000) {
    const step = (data.length - 1) / 999;
    data = Array.from({ length: 1000 }, (_, i) => sortedAll[Math.round(i * step)]);
  }
  const n = data.length;
  const kk = Math.min(k, n);
  const lower: number[][] = Array.from({ length: n + 1 }, () => new Array(kk + 1).fill(0));
  const variance: number[][] = Array.from({ length: n + 1 }, () => new Array(kk + 1).fill(Infinity));
  for (let j = 1; j <= kk; j++) {
    lower[1][j] = 1;
    variance[1][j] = 0;
  }
  for (let l = 2; l <= n; l++) {
    let s1 = 0;
    let s2 = 0;
    let w = 0;
    let v = 0;
    for (let m = 1; m <= l; m++) {
      const i3 = l - m + 1;
      const val = data[i3 - 1];
      s2 += val * val;
      s1 += val;
      w++;
      v = s2 - (s1 * s1) / w;
      const i4 = i3 - 1;
      if (i4 !== 0) {
        for (let j = 2; j <= kk; j++) {
          if (variance[l][j] >= v + variance[i4][j - 1]) {
            lower[l][j] = i3;
            variance[l][j] = v + variance[i4][j - 1];
          }
        }
      }
    }
    lower[l][1] = 1;
    variance[l][1] = v;
  }
  const breaks: number[] = [];
  let kIdx = n;
  for (let j = kk; j >= 2; j--) {
    const id = lower[kIdx][j] - 2;
    breaks.unshift(data[Math.max(0, id)]);
    kIdx = lower[kIdx][j] - 1;
  }
  return breaks;
}

export function computeBreaks(sortedValues: number[], method: ClassificationMethod, k = 5, customBreaks?: number[]): number[] {
  if (method === 'custom') {
    return (customBreaks || []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b).slice(0, k - 1);
  }
  if (method === 'equal_interval') return equalIntervalBreaks(sortedValues, k);
  if (method === 'natural_breaks') return naturalBreaks(sortedValues, k);
  return quantileBreaks(sortedValues, k);
}
