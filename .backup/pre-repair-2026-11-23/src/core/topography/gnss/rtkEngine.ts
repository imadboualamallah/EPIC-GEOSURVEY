/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official GNSS processing orchestrator backed strictly by RTKLIB CLI.
 * Creates an isolated temporary workspace, verifies required RINEX inputs,
 * calls rnx2rtkp, parses .pos output, evaluates quality, and cleans up temp files.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  GnssCrsId,
  GnssProcessingMode,
  GnssQualitySummary,
  GnssSolutionEpoch,
} from '../../../types/index.ts';
import {
  buildRtklibConfigText,
  executeRnx2Rtkp,
  resolveRtklibExecutable,
  RTKLIB_MISSING_ERROR,
} from './rtkpost.ts';
import { parseRinexHeaderMetadata } from './rinex.ts';
import { parseRtklibPosFile } from './solutionParser.ts';
import { evaluateGnssSolutionQuality } from './quality.ts';

export interface ProcessGnssInput {
  rtklibPath?: string;
  mode: GnssProcessingMode;
  crs: GnssCrsId;
  elevationMaskDeg: number;
  frequencies: 'l1' | 'l1+l2' | 'l1+l2+l5';
  roverFile: { fileName: string; content: string };
  baseFile?: { fileName: string; content: string } | null;
  navFile: { fileName: string; content: string };
  roverAntennaType?: string;
  roverAntennaH?: number;
  baseAntennaType?: string;
  baseAntennaH?: number;
}

export interface ProcessGnssResult {
  ok: boolean;
  code?: 'RTKLIB_NOT_FOUND' | 'RTKLIB_INVALID_PATH' | 'INVALID_INPUT' | 'EXECUTION_FAILED';
  error?: string;
  exePath?: string;
  posText?: string;
  epochs: GnssSolutionEpoch[];
  quality?: GnssQualitySummary;
  logs: string[];
  warnings: string[];
  errors: string[];
}

function sanitizeBasename(name: string, fallback: string): string {
  const base = path.basename(name || fallback).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || fallback;
}

const DIFFERENTIAL_MODES = new Set<GnssProcessingMode>([
  'static',
  'kinematic',
  'dgps',
  'movingbase',
]);

export async function processGnssWithRtklib(input: ProcessGnssInput): Promise<ProcessGnssResult> {
  const logs: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Resolve real RTKLIB binary first (never simulate if absent)
  const resolved = resolveRtklibExecutable(input.rtklibPath);
  if (!resolved.found || !resolved.exePath) {
    const errMsg = resolved.error || RTKLIB_MISSING_ERROR;
    logs.push(`[ERROR] ${errMsg}`);
    return {
      ok: false,
      code: resolved.code || 'RTKLIB_NOT_FOUND',
      error: errMsg,
      epochs: [],
      logs,
      warnings,
      errors: [errMsg],
    };
  }

  logs.push(`[RTKLIB] Binary resolved: ${resolved.exePath}`);

  // 2. Validate required RINEX inputs
  if (!input.roverFile?.content?.trim()) {
    const err = 'ملف الرصد للمتحرك (Rover RINEX Observation) مطلوب.';
    return { ok: false, code: 'INVALID_INPUT', error: err, epochs: [], logs, warnings, errors: [err] };
  }
  if (!input.navFile?.content?.trim()) {
    const err = 'ملف الملاحة (RINEX Navigation) مطلوب.';
    return { ok: false, code: 'INVALID_INPUT', error: err, epochs: [], logs, warnings, errors: [err] };
  }
  if (DIFFERENTIAL_MODES.has(input.mode) && !input.baseFile?.content?.trim()) {
    const err = `وضع المعالجة (${input.mode}) يتطلب ملف المحطة المرجعية (Base RINEX Observation).`;
    return { ok: false, code: 'INVALID_INPUT', error: err, epochs: [], logs, warnings, errors: [err] };
  }

  const roverMeta = parseRinexHeaderMetadata(
    input.roverFile.fileName,
    input.roverFile.content,
    Buffer.byteLength(input.roverFile.content, 'utf8'),
    'rover'
  );
  const baseMeta = input.baseFile?.content
    ? parseRinexHeaderMetadata(
        input.baseFile.fileName,
        input.baseFile.content,
        Buffer.byteLength(input.baseFile.content, 'utf8'),
        'base'
      )
    : null;

  warnings.push(...roverMeta.warnings);
  if (baseMeta) warnings.push(...baseMeta.warnings);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'epiclab-gnss-'));
  try {
    const roverPath = path.join(tmpDir, sanitizeBasename(input.roverFile.fileName, 'rover.obs'));
    const navPath = path.join(tmpDir, sanitizeBasename(input.navFile.fileName, 'brdc.nav'));
    const basePath = input.baseFile?.content
      ? path.join(tmpDir, sanitizeBasename(input.baseFile.fileName, 'base.obs'))
      : null;
    const confPath = path.join(tmpDir, 'rtkpost.conf');
    const outPosPath = path.join(tmpDir, 'solution.pos');

    fs.writeFileSync(roverPath, input.roverFile.content, 'utf8');
    fs.writeFileSync(navPath, input.navFile.content, 'utf8');
    if (basePath && input.baseFile?.content) {
      fs.writeFileSync(basePath, input.baseFile.content, 'utf8');
    }

    const confText = buildRtklibConfigText({
      mode: input.mode,
      elevationMaskDeg: input.elevationMaskDeg,
      frequencies: input.frequencies,
      roverAntennaType: input.roverAntennaType ?? roverMeta.antennaType ?? undefined,
      roverAntennaH: input.roverAntennaH ?? roverMeta.antennaDeltaH ?? 0,
      baseAntennaType: input.baseAntennaType ?? baseMeta?.antennaType ?? undefined,
      baseAntennaH: input.baseAntennaH ?? baseMeta?.antennaDeltaH ?? 0,
      baseApproxLatLonH: baseMeta?.approxLatLonH ?? null,
    });
    fs.writeFileSync(confPath, confText, 'utf8');

    logs.push(`[RTKLIB] Mode=${input.mode}, Freq=${input.frequencies}, ElMask=${input.elevationMaskDeg}°`);
    const execOut = await executeRnx2Rtkp({
      exePath: resolved.exePath,
      configPath: confPath,
      outputPosPath: outPosPath,
      roverObsPath: roverPath,
      baseObsPath: basePath,
      navPath,
      cwd: tmpDir,
    });

    if (execOut.stdout.trim()) logs.push(`[STDOUT] ${execOut.stdout.trim()}`);
    if (execOut.stderr.trim()) logs.push(`[STDERR] ${execOut.stderr.trim()}`);

    const parsed = parseRtklibPosFile(execOut.posContent, input.crs);
    warnings.push(...parsed.warnings);
    const quality = evaluateGnssSolutionQuality(parsed.epochs);
    warnings.push(...quality.warnings);
    errors.push(...quality.errors);

    if (parsed.epochs.length === 0) {
      return {
        ok: false,
        code: 'EXECUTION_FAILED',
        error: 'أنهى RTKLIB التنفيذ دون إنتاج نقاط حل صالحة.',
        exePath: resolved.exePath,
        posText: execOut.posContent,
        epochs: [],
        quality,
        logs,
        warnings,
        errors,
      };
    }

    logs.push(`[QC] Epochs=${quality.totalEpochs}, Fix=${quality.fixRatioPct}%, Verdict=${quality.verdict}`);

    return {
      ok: true,
      exePath: resolved.exePath,
      posText: execOut.posContent,
      epochs: parsed.epochs,
      quality,
      logs,
      warnings,
      errors,
    };
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err);
    logs.push(`[FATAL] ${message}`);
    errors.push(message);
    return {
      ok: false,
      code: 'EXECUTION_FAILED',
      error: message,
      exePath: resolved.exePath,
      epochs: [],
      logs,
      warnings,
      errors,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}
