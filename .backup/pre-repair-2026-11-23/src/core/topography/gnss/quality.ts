/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official GNSS solution quality validation engine.
 * Evaluates Fix/Float/Single ratios, satellite geometry count, horizontal/vertical RMS SD,
 * epoch continuity gaps, height jumps/anomalies, and invalid coordinates.
 */

import type {
  GnssQualitySummary,
  GnssSolutionEpoch,
} from '../../../types/index.ts';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function evaluateGnssSolutionQuality(epochs: GnssSolutionEpoch[]): GnssQualitySummary {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (epochs.length === 0) {
    errors.push('لا توجد أي نقاط حل صالحة (0 epochs) في مخرجات المعالجة.');
    return {
      totalEpochs: 0,
      validEpochs: 0,
      invalidEpochs: 0,
      fixedCount: 0,
      floatCount: 0,
      singleCount: 0,
      otherCount: 0,
      fixRatioPct: 0,
      floatRatioPct: 0,
      singleRatioPct: 0,
      minSats: 0,
      meanSats: 0,
      maxSats: 0,
      meanSdHorizM: 0,
      meanSdVertM: 0,
      maxSdHorizM: 0,
      meanRatio: 0,
      missingGapsCount: 0,
      maxGapSec: 0,
      heightAnomaliesCount: 0,
      verdict: 'FAIL',
      warnings,
      errors,
    };
  }

  let validEpochs = 0;
  let invalidEpochs = 0;
  let fixedCount = 0;
  let floatCount = 0;
  let singleCount = 0;
  let otherCount = 0;

  const satsList: number[] = [];
  const sdHList: number[] = [];
  const sdVList: number[] = [];
  const ratioList: number[] = [];
  const validHeights: number[] = [];

  for (const ep of epochs) {
    if (ep.isValid) {
      validEpochs++;
      validHeights.push(ep.height);
    } else {
      invalidEpochs++;
    }

    if (ep.q === 1) fixedCount++;
    else if (ep.q === 2) floatCount++;
    else if (ep.q === 5) singleCount++;
    else otherCount++;

    if (isFinite(ep.ns) && ep.ns > 0) satsList.push(ep.ns);
    if (isFinite(ep.sdTot)) sdHList.push(ep.sdTot);
    if (isFinite(ep.sdu)) sdVList.push(ep.sdu);
    if (isFinite(ep.ratio) && ep.ratio > 0) ratioList.push(ep.ratio);
  }

  const totalEpochs = epochs.length;
  const fixRatioPct = Number(((fixedCount / totalEpochs) * 100).toFixed(1));
  const floatRatioPct = Number(((floatCount / totalEpochs) * 100).toFixed(1));
  const singleRatioPct = Number(((singleCount / totalEpochs) * 100).toFixed(1));

  const minSats = satsList.length > 0 ? Math.min(...satsList) : 0;
  const maxSats = satsList.length > 0 ? Math.max(...satsList) : 0;
  const meanSats = satsList.length > 0 ? Number((satsList.reduce((a, b) => a + b, 0) / satsList.length).toFixed(1)) : 0;

  const meanSdHorizM = sdHList.length > 0 ? Number((sdHList.reduce((a, b) => a + b, 0) / sdHList.length).toFixed(4)) : 0;
  const maxSdHorizM = sdHList.length > 0 ? Number(Math.max(...sdHList).toFixed(4)) : 0;
  const meanSdVertM = sdVList.length > 0 ? Number((sdVList.reduce((a, b) => a + b, 0) / sdVList.length).toFixed(4)) : 0;
  const meanRatio = ratioList.length > 0 ? Number((ratioList.reduce((a, b) => a + b, 0) / ratioList.length).toFixed(2)) : 0;

  // Detect epoch time gaps using median interval
  const deltasMs: number[] = [];
  for (let i = 1; i < epochs.length; i++) {
    const dt = epochs[i].epochMs - epochs[i - 1].epochMs;
    if (dt > 0) deltasMs.push(dt);
  }
  const medianDtMs = deltasMs.length > 0 ? median(deltasMs) : 1000;
  const gapThresholdMs = Math.max(30_000, medianDtMs * 5);

  let missingGapsCount = 0;
  let maxGapSec = 0;
  for (let i = 1; i < epochs.length; i++) {
    const dt = epochs[i].epochMs - epochs[i - 1].epochMs;
    if (dt > gapThresholdMs) {
      missingGapsCount++;
      const sec = Number((dt / 1000).toFixed(1));
      if (sec > maxGapSec) maxGapSec = sec;
      if (!epochs[i].anomalyFlags.includes('epoch_gap')) {
        epochs[i].anomalyFlags.push('epoch_gap');
      }
    }
  }

  // Detect height anomalies (> 50m from median height OR step jump > 20m between consecutive valid epochs)
  const medH = median(validHeights);
  let heightAnomaliesCount = 0;
  let prevValidH: number | null = null;
  for (const ep of epochs) {
    if (!ep.isValid) continue;
    const devFromMedian = Math.abs(ep.height - medH);
    const stepJump = prevValidH !== null ? Math.abs(ep.height - prevValidH) : 0;
    if (devFromMedian > 50 || stepJump > 20) {
      heightAnomaliesCount++;
      if (!ep.anomalyFlags.includes('height_anomaly')) {
        ep.anomalyFlags.push('height_anomaly');
      }
    }
    prevValidH = ep.height;
  }

  if (invalidEpochs > 0) {
    errors.push(`تم رصد ${invalidEpochs} نقطة ذات إحداثيات غير صالحة أو مفقودة.`);
  }
  if (fixRatioPct < 50 && fixedCount === 0 && floatCount === 0) {
    warnings.push('نسبة الحل الثابت (Fix) تساوي 0%؛ جميع النقاط في وضع Single أو غير مثبت.');
  } else if (fixRatioPct < 70) {
    warnings.push(`نسبة الحل الثابت (Fix) منخفضة (${fixRatioPct}%)؛ يُنصح بمراجعة إشارة القاعدة أو قناع الارتفاع.`);
  }
  if (minSats > 0 && minSats < 5) {
    warnings.push(`انخفاض عدد الأقمار المرصودة إلى ${minSats} أقمار في بعض اللحظات.`);
  }
  if (meanSdHorizM > 0.15) {
    warnings.push(`متوسط الانحراف الأفقي مرتفع نسبياً (${meanSdHorizM.toFixed(3)} m).`);
  }
  if (missingGapsCount > 0) {
    warnings.push(`وجود ${missingGapsCount} فجوة زمنية في الرصد (أكبر فجوة ${maxGapSec} ثانية).`);
  }
  if (heightAnomaliesCount > 0) {
    warnings.push(`تم رصد ${heightAnomaliesCount} قفزة أو شذوذ في الارتفاع (> 20m خطوة أو > 50m عن الوسيط).`);
  }

  let verdict: 'PASS' | 'WARN' | 'FAIL' = 'PASS';
  if (validEpochs === 0 || (invalidEpochs > totalEpochs * 0.25)) {
    verdict = 'FAIL';
  } else if (warnings.length > 0 || errors.length > 0 || fixRatioPct < 70) {
    verdict = 'WARN';
  }

  return {
    totalEpochs,
    validEpochs,
    invalidEpochs,
    fixedCount,
    floatCount,
    singleCount,
    otherCount,
    fixRatioPct,
    floatRatioPct,
    singleRatioPct,
    minSats,
    meanSats,
    maxSats,
    meanSdHorizM,
    meanSdVertM,
    maxSdHorizM,
    meanRatio,
    missingGapsCount,
    maxGapSec,
    heightAnomaliesCount,
    verdict,
    warnings,
    errors,
  };
}
