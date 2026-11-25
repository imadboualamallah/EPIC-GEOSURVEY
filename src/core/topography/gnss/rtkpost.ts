/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Official RTKLIB CLI wrapper (rnx2rtkp / rtkpost).
 * Strictly executes external RTKLIB binary via child_process.execFile(..., { shell: false }).
 * Never hardcodes C:\RTKLIB, never copies RTKLIB source, never falls back to simulation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { GnssProcessingMode } from '../../../types/index.ts';

export const RTKLIB_MISSING_ERROR = 'RTKLIB غير مثبت أو مساره غير محدد.';

export interface RtklibResolutionResult {
  found: boolean;
  exePath: string | null;
  code?: 'RTKLIB_NOT_FOUND' | 'RTKLIB_INVALID_PATH';
  error?: string;
}

const ALLOWED_EXE_PATTERN = /^(rnx2rtkp|rtkpost|rtkpost_qt)(\.exe)?$/i;
const SHELL_META_PATTERN = /[;&|`$><\r\n]/;

export function validateExecutablePath(candidate: string): { valid: boolean; normalized: string; reason?: string } {
  const trimmed = candidate.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    return { valid: false, normalized: '', reason: RTKLIB_MISSING_ERROR };
  }
  if (SHELL_META_PATTERN.test(trimmed)) {
    return { valid: false, normalized: '', reason: 'المسار يحتوي على رموز غير مسموح بها أمنياً.' };
  }
  const base = path.basename(trimmed);
  if (!ALLOWED_EXE_PATTERN.test(base)) {
    return {
      valid: false,
      normalized: '',
      reason: 'يجب أن يشير المسار إلى ملف تنفيذي رسمي لـ RTKLIB (rnx2rtkp أو rtkpost).',
    };
  }
  const resolved = path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.resolve(trimmed);
  if (!fs.existsSync(resolved)) {
    return { valid: false, normalized: '', reason: RTKLIB_MISSING_ERROR };
  }
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      return { valid: false, normalized: '', reason: RTKLIB_MISSING_ERROR };
    }
  } catch {
    return { valid: false, normalized: '', reason: RTKLIB_MISSING_ERROR };
  }
  return { valid: true, normalized: resolved };
}

/**
 * Resolves RTKLIB executable strictly from user-configured path or system PATH.
 * Never guesses or hardcodes platform install folders like C:\RTKLIB.
 */
export function resolveRtklibExecutable(configuredPath?: string | null): RtklibResolutionResult {
  const cleanConfigured = (configuredPath || '').trim();
  if (cleanConfigured.length > 0) {
    const check = validateExecutablePath(cleanConfigured);
    if (!check.valid) {
      return {
        found: false,
        exePath: null,
        code: check.reason === RTKLIB_MISSING_ERROR ? 'RTKLIB_NOT_FOUND' : 'RTKLIB_INVALID_PATH',
        error: check.reason || RTKLIB_MISSING_ERROR,
      };
    }
    return { found: true, exePath: check.normalized };
  }

  // Scan system PATH only for official rnx2rtkp / rtkpost binaries
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const candidates = process.platform === 'win32'
    ? ['rnx2rtkp.exe', 'rtkpost.exe', 'rnx2rtkp', 'rtkpost']
    : ['rnx2rtkp', 'rtkpost'];

  for (const dir of dirs) {
    for (const bin of candidates) {
      const candidate = path.join(dir, bin);
      if (fs.existsSync(candidate)) {
        const check = validateExecutablePath(candidate);
        if (check.valid) {
          return { found: true, exePath: check.normalized };
        }
      }
    }
  }

  return {
    found: false,
    exePath: null,
    code: 'RTKLIB_NOT_FOUND',
    error: RTKLIB_MISSING_ERROR,
  };
}

function mapModeToRtklibPosMode(mode: GnssProcessingMode): number {
  switch (mode) {
    case 'single':
      return 0;
    case 'dgps':
      return 1;
    case 'kinematic':
      return 2;
    case 'static':
      return 3;
    case 'movingbase':
      return 4;
    case 'ppp_kinematic':
      return 6;
    case 'ppp_static':
      return 7;
    default:
      return 2;
  }
}

function mapFreqToRtklib(frequencies: 'l1' | 'l1+l2' | 'l1+l2+l5'): number {
  switch (frequencies) {
    case 'l1':
      return 1;
    case 'l1+l2+l5':
      return 3;
    case 'l1+l2':
    default:
      return 2;
  }
}

export interface RtklibConfigOptions {
  mode: GnssProcessingMode;
  elevationMaskDeg: number;
  frequencies: 'l1' | 'l1+l2' | 'l1+l2+l5';
  roverAntennaType?: string;
  roverAntennaH?: number;
  baseAntennaType?: string;
  baseAntennaH?: number;
  baseApproxLatLonH?: { lat: number; lon: number; height: number } | null;
}

export function buildRtklibConfigText(opts: RtklibConfigOptions): string {
  const posMode = mapModeToRtklibPosMode(opts.mode);
  const freq = mapFreqToRtklib(opts.frequencies);
  const elMask = Math.max(0, Math.min(60, Number(opts.elevationMaskDeg) || 15));

  const lines = [
    '# EPIC Lab - Official RTKLIB rnx2rtkp Configuration',
    `pos1-posmode       =${posMode} # (0:single,1:dgps,2:kinematic,3:static,4:movingbase,6:ppp-kine,7:ppp-static)`,
    `pos1-frequency     =${freq} # (1:l1,2:l1+l2,3:l1+l2+l5)`,
    `pos1-soltype       =combined # (0:forward,1:backward,2:combined)`,
    `pos1-elmask        =${elMask} # (deg)`,
    `pos1-snrmask_r     =off`,
    `pos1-snrmask_b     =off`,
    `pos1-dynamics      =off`,
    `pos1-tidecorr      =off`,
    `pos1-ionoopt       =brdc`,
    `pos1-tropopt       =saas`,
    `pos1-sateph        =brdc`,
    `pos1-navsys        =15 # GPS+GLO+GAL+QZS+BDS`,
    `pos2-armode        =continuous`,
    `pos2-gloarmode     =on`,
    `pos2-arthres       =3.0`,
    `pos2-arlockcnt     =0`,
    `pos2-arelmask      =${elMask}`,
    `pos2-arminfix      =10`,
    `pos2-elmaskhold    =0`,
    `pos2-aroutcnt      =5`,
    `pos2-maxage        =30`,
    `pos2-slipthres     =0.05`,
    `pos2-rejionno      =30`,
    `pos2-rejgdop       =30`,
    `pos2-niter         =1`,
    `out-solformat      =llh`,
    `out-outhead        =on`,
    `out-outopt         =on`,
    `out-timesys        =gpst`,
    `out-timeform       =hms`,
    `out-timendec       =3`,
    `out-degform        =deg`,
    `out-fieldsep       =`,
    `out-height         =ellipsoidal`,
    `out-geoid          =internal`,
    `stats-eratio1      =100`,
    `stats-eratio2      =100`,
    `stats-errphase     =0.003`,
    `stats-errphaseel   =0.003`,
    `stats-errphasebl   =0`,
    `stats-errdoppler   =1`,
    `ant1-postype       =llh`,
    `ant1-anttype       =${(opts.roverAntennaType || '').replace(/[\r\n]/g, '')}`,
    `ant1-antdele       =0`,
    `ant1-antdeln       =0`,
    `ant1-antdelu       =${Number(opts.roverAntennaH || 0).toFixed(4)}`,
    `ant2-postype       =${opts.baseApproxLatLonH ? 'llh' : 'rinexhead'}`,
    ...(opts.baseApproxLatLonH
      ? [
          `ant2-pos1          =${opts.baseApproxLatLonH.lat.toFixed(9)}`,
          `ant2-pos2          =${opts.baseApproxLatLonH.lon.toFixed(9)}`,
          `ant2-pos3          =${opts.baseApproxLatLonH.height.toFixed(4)}`,
        ]
      : []),
    `ant2-anttype       =${(opts.baseAntennaType || '').replace(/[\r\n]/g, '')}`,
    `ant2-antdele       =0`,
    `ant2-antdeln       =0`,
    `ant2-antdelu       =${Number(opts.baseAntennaH || 0).toFixed(4)}`,
    '',
  ];
  return lines.join('\n');
}

export interface ExecuteRtklibArgs {
  exePath: string;
  configPath: string;
  outputPosPath: string;
  roverObsPath: string;
  baseObsPath?: string | null;
  navPath: string;
  cwd: string;
}

export interface ExecuteRtklibOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
  posContent: string;
}

export function executeRnx2Rtkp(params: ExecuteRtklibArgs): Promise<ExecuteRtklibOutput> {
  return new Promise((resolve, reject) => {
    const args: string[] = [
      '-k', params.configPath,
      '-o', params.outputPosPath,
      params.roverObsPath,
    ];
    if (params.baseObsPath) {
      args.push(params.baseObsPath);
    }
    args.push(params.navPath);

    execFile(
      params.exePath,
      args,
      {
        cwd: params.cwd,
        shell: false,
        timeout: 120_000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error && !fs.existsSync(params.outputPosPath)) {
          reject(new Error(`فشل تنفيذ RTKLIB (${error.message}): ${stderr || stdout}`));
          return;
        }
        let posContent = '';
        if (fs.existsSync(params.outputPosPath)) {
          posContent = fs.readFileSync(params.outputPosPath, 'utf8');
        }
        resolve({
          exitCode: error ? 1 : 0,
          stdout: stdout || '',
          stderr: stderr || '',
          posContent,
        });
      }
    );
  });
}
