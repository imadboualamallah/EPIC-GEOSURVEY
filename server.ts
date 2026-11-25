/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * EPIC Lab / UrbanPlan DZ Full-Stack Server (Express + Vite Middleware + Real RTKLIB GNSS Backend).
 */

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';

// Engines are configured through environment variables (.env.local, then .env).
dotenv.config({ path: ['.env.local', '.env'], quiet: true } as any);
import {
  resolveRtklibExecutable,
  RTKLIB_MISSING_ERROR,
} from './src/core/topography/gnss/rtkpost.ts';
import { processGnssWithRtklib } from './src/core/topography/gnss/rtkEngine.ts';
import { parseRinexHeaderMetadata } from './src/core/topography/gnss/rinex.ts';
import { parseRtklibPosFile } from './src/core/topography/gnss/solutionParser.ts';
import { evaluateGnssSolutionQuality } from './src/core/topography/gnss/quality.ts';
import { parseGeoPackageBuffer } from './src/utils/urbanEngine/gpkgServerParser.ts';
import { buildContoursGeoPackageBuffer } from './src/core/topography/terrain/gpkgExporter.ts';
import type { GnssCrsId, GnssProcessingMode } from './src/types/index.ts';
import { filterOverpassMirrors, registerEngineRoutes } from './server/engines.ts';

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  // JSON bodies are only parsed for JSON requests; drone uploads stream through untouched.
  app.use(express.json({ limit: '64mb' }));
  registerEngineRoutes(app, (p) => resolveRtklibExecutable(p));

  // 1. Check RTKLIB installation / configured path
  app.get('/api/gnss/status', (req, res) => {
    const rtklibPath = typeof req.query.rtklibPath === 'string' ? req.query.rtklibPath : '';
    const resolved = resolveRtklibExecutable(rtklibPath);
    res.json({
      ok: true,
      available: resolved.found,
      exePath: resolved.exePath,
      code: resolved.code || null,
      message: resolved.found
        ? `RTKLIB جاهز للتشغيل (${resolved.exePath})`
        : resolved.error || RTKLIB_MISSING_ERROR,
    });
  });

  // 2. Inspect RINEX Observation / Navigation / POS file header & auto-detect role
  app.post('/api/gnss/inspect-rinex', (req, res) => {
    try {
      const { fileName, content, fileSizeBytes, hintRole } = req.body || {};
      if (typeof fileName !== 'string' || typeof content !== 'string') {
        res.status(400).json({ ok: false, error: 'اسم الملف والمحتوى مطلوبان.' });
        return;
      }
      const meta = parseRinexHeaderMetadata(
        fileName,
        content,
        Number(fileSizeBytes) || Buffer.byteLength(content, 'utf8'),
        hintRole === 'rover' || hintRole === 'base' ? hintRole : undefined
      );
      res.json({ ok: true, metadata: meta });
    } catch (err: any) {
      res.status(422).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر تحليل ترويسة ملف RINEX.',
      });
    }
  });

  // 3. Parse direct RTKLIB .pos Solution file + run Quality Control
  app.post('/api/gnss/parse-pos', (req, res) => {
    try {
      const { posText, crs } = req.body || {};
      if (typeof posText !== 'string' || !posText.trim()) {
        res.status(400).json({ ok: false, error: 'محتوى ملف الحل (.pos) مطلوب.' });
        return;
      }
      const targetCrs: GnssCrsId = crs || 'EPSG:3055_NORD';
      const parsed = parseRtklibPosFile(posText, targetCrs);
      const quality = evaluateGnssSolutionQuality(parsed.epochs);
      res.json({
        ok: parsed.epochs.length > 0,
        epochs: parsed.epochs,
        quality,
        headerMeta: parsed.headerMeta,
        coordFormat: parsed.coordFormat,
        warnings: [...parsed.warnings, ...quality.warnings],
        errors: quality.errors,
      });
    } catch (err: any) {
      res.status(422).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر قراءة ملف الحل (.pos).',
      });
    }
  });

  // 4. Execute real RTKLIB processing (rnx2rtkp / rtkpost)
  app.post('/api/gnss/process', async (req, res) => {
    try {
      const {
        rtklibPath,
        mode,
        crs,
        elevationMaskDeg,
        frequencies,
        roverFile,
        baseFile,
        navFile,
        roverAntennaType,
        roverAntennaH,
        baseAntennaType,
        baseAntennaH,
      } = req.body || {};

      const validMode: GnssProcessingMode = mode || 'kinematic';
      const validCrs: GnssCrsId = crs || 'EPSG:3055_NORD';
      const validFreq =
        frequencies === 'l1' || frequencies === 'l1+l2' || frequencies === 'l1+l2+l5'
          ? frequencies
          : 'l1+l2';

      const result = await processGnssWithRtklib({
        rtklibPath: typeof rtklibPath === 'string' ? rtklibPath : '',
        mode: validMode,
        crs: validCrs,
        elevationMaskDeg: Number(elevationMaskDeg ?? 15),
        frequencies: validFreq,
        roverFile,
        baseFile: baseFile || null,
        navFile,
        roverAntennaType,
        roverAntennaH: roverAntennaH !== undefined ? Number(roverAntennaH) : undefined,
        baseAntennaType,
        baseAntennaH: baseAntennaH !== undefined ? Number(baseAntennaH) : undefined,
      });

      if (!result.ok) {
        res.status(422).json(result);
        return;
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        code: 'EXECUTION_FAILED',
        error: err instanceof Error ? err.message : 'خطأ داخلي أثناء معالجة GNSS.',
        epochs: [],
        logs: [],
        warnings: [],
        errors: [err instanceof Error ? err.message : String(err)],
      });
    }
  });

  // 5. Overpass API Resilient Proxy (User-Agent + 60-120s explicit abort reason + mirror failover + retry)
  app.post('/api/urban/overpass', async (req, res) => {
    const { query, timeoutMs, mirrors } = req.body || {};
    if (typeof query !== 'string' || !query.trim() || query.length > 25000) {
      res.status(400).json({ ok: false, error: 'Invalid Overpass QL query.' });
      return;
    }

    const clampedTimeoutMs = Math.max(60_000, Math.min(120_000, Number(timeoutMs) || 75_000));
    // SSRF protection: only whitelisted Overpass mirrors are contacted.
    const mirrorList: string[] = filterOverpassMirrors(mirrors);

    const attempts: Array<{ mirror: string; attempt: number; status?: number; error?: string }> = [];

    for (let mIdx = 0; mIdx < mirrorList.length; mIdx++) {
      const mirror = mirrorList[mIdx];
      // 2 attempts on primary mirror, 1 attempt on fallback mirrors
      const maxRetries = mIdx === 0 ? 2 : 1;
      for (let retry = 0; retry < maxRetries; retry++) {
        if (retry > 0 || mIdx > 0) {
          await sleepMs(retry > 0 ? 1500 : 900);
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => {
          ctrl.abort(new Error(`Overpass mirror timeout after ${clampedTimeoutMs}ms (${mirror})`));
        }, clampedTimeoutMs);

        try {
          const response = await fetch(mirror, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'User-Agent': 'EPIC-Lab-UrbanPlanDZ/2.0 (Geospatial Analysis Engine)',
              Accept: 'application/json',
            },
            body: `data=${encodeURIComponent(query)}`,
            signal: ctrl.signal,
          });
          clearTimeout(timer);

          if (!response.ok) {
            const errTxt = (await response.text().catch(() => '')).slice(0, 220);
            attempts.push({
              mirror,
              attempt: retry + 1,
              status: response.status,
              error: `HTTP ${response.status}${errTxt ? `: ${errTxt}` : ''}`,
            });
            continue;
          }

          const rawText = await response.text();
          let parsed: any;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            attempts.push({
              mirror,
              attempt: retry + 1,
              status: response.status,
              error: `Non-JSON response from Overpass (${rawText.slice(0, 120)})`,
            });
            continue;
          }

          if (parsed?.remark && (!Array.isArray(parsed.elements) || parsed.elements.length === 0)) {
            const remarkStr = String(parsed.remark);
            if (/timed out|error|too busy|runtime/i.test(remarkStr)) {
              attempts.push({
                mirror,
                attempt: retry + 1,
                status: 504,
                error: remarkStr,
              });
              continue;
            }
          }

          if (!Array.isArray(parsed?.elements)) {
            attempts.push({
              mirror,
              attempt: retry + 1,
              status: response.status,
              error: 'Overpass payload missing elements array',
            });
            continue;
          }

          res.json({
            ok: true,
            data: parsed,
            mirrorUsed: mirror,
            attempts,
          });
          return;
        } catch (err: any) {
          clearTimeout(timer);
          const errMsg =
            err instanceof Error
              ? err.message
              : typeof err === 'string'
              ? err
              : 'Network or fetch failure';
          attempts.push({
            mirror,
            attempt: retry + 1,
            error: errMsg,
          });
        }
      }
    }

    const lastReason = attempts[attempts.length - 1]?.error || 'All Overpass mirrors unreachable';
    res.status(502).json({
      ok: false,
      error: `OSM request failed (${lastReason})`,
      attempts,
    });
  });

  // 6. Server-side GeoPackage (.gpkg) SQLite & WKB Reader -> GeoJSON
  app.post('/api/urban/parse-gis-file', (req, res) => {
    try {
      const { format, base64Content } = req.body || {};
      if (format !== 'gpkg' || typeof base64Content !== 'string' || !base64Content) {
        res.status(400).json({ ok: false, error: 'ملف GeoPackage (.gpkg) غير صالح أو فارغ.' });
        return;
      }
      const buffer = Buffer.from(base64Content, 'base64');
      const parsed = parseGeoPackageBuffer(buffer);
      res.json({
        ok: true,
        geojson: parsed.geojson,
        srid: parsed.srid,
        crsWkt: parsed.crsWkt,
        warnings: parsed.warnings,
      });
    } catch (err: any) {
      res.status(422).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر قراءة ملف GeoPackage (.gpkg).',
      });
    }
  });

  // 7. Server-side Topography Contours GeoPackage (.gpkg) Exporter
  app.post('/api/topography/export-gpkg', (req, res) => {
    try {
      const { contours, epsgCode, layerName } = req.body || {};
      if (!Array.isArray(contours) || contours.length === 0) {
        res.status(400).json({ ok: false, error: 'لا توجد منحنيات تسوية لتصديرها.' });
        return;
      }
      const safeLayer =
        typeof layerName === 'string' && layerName.trim()
          ? layerName.trim().replace(/[^a-zA-Z0-9_]/g, '_')
          : 'contours';
      const gpkgBuf = buildContoursGeoPackageBuffer(contours, Number(epsgCode) || 32631, safeLayer);
      res.setHeader('Content-Type', 'application/geopackage+sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${safeLayer}.gpkg"`);
      res.send(gpkgBuf);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر إنشاء ملف GeoPackage.',
      });
    }
  });

  // Mount Vite middleware in development or static dist in production
  const isProduction = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  // Bind to localhost by default (local desktop use). Set HOST=0.0.0.0 explicitly to expose on the network.
  const HOST = process.env.HOST || '127.0.0.1';
  app.listen(PORT, HOST, () => {
    console.log(`[EPIC Lab Server] Running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
