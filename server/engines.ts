/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side engine adapters. Every adapter reports "engine not configured"
 * explicitly when its environment variable is missing – nothing is simulated.
 *
 *   GEMINI_API_KEY (+ optional GEMINI_MODEL)  → AI assistance (interpretation, design brief, report text)
 *   NODEODM_URL                               → drone photogrammetry (NodeODM / WebODM node)
 *   DWG_CONVERTER_PATH                        → DWG → DXF conversion (ODA File Converter or LibreDWG dwg2dxf)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { Express, Request, Response } from 'express';

// ------------------------------------------------------------------
// Overpass whitelist (SSRF protection)
// ------------------------------------------------------------------
export const OVERPASS_ALLOWED_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** Only whitelisted mirrors are ever contacted; client-provided URLs outside the list are dropped. */
export function filterOverpassMirrors(requested: unknown): string[] {
  if (!Array.isArray(requested) || requested.length === 0) return OVERPASS_ALLOWED_MIRRORS;
  const allowed = requested.filter((u): u is string => typeof u === 'string' && OVERPASS_ALLOWED_MIRRORS.includes(u));
  return allowed.length ? allowed : OVERPASS_ALLOWED_MIRRORS;
}

// ------------------------------------------------------------------
// Engine status
// ------------------------------------------------------------------
export function geminiConfigured(): boolean {
  const k = process.env.GEMINI_API_KEY || '';
  return k.length > 10 && k !== 'MY_GEMINI_API_KEY';
}
export function nodeOdmUrl(): string | null {
  const u = (process.env.NODEODM_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(u) ? u : null;
}
export function dwgConverterPath(): string | null {
  const p = (process.env.DWG_CONVERTER_PATH || '').trim();
  return p && fs.existsSync(p) ? p : null;
}
export const GEMINI_MODEL = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';

// ------------------------------------------------------------------
// AI (Gemini) – server side only, the key never reaches the browser
// ------------------------------------------------------------------
type AiTask = 'interpret' | 'design_brief' | 'report_text' | 'chat';

const SYSTEM_RULES = `You assist a professional urban planning / surveying office.
Rules: you NEVER compute or invent numbers, areas, distances, populations, standards or results.
You only interpret the JSON facts provided by the deterministic engines. If a value is missing, say it is unavailable.
Answer in the requested language. Be concise and factual.`;

function buildPrompt(task: AiTask, language: string, context: unknown, question?: string): string {
  const lang = language === 'ar' ? 'Arabic' : language === 'fr' ? 'French' : 'English';
  const facts = JSON.stringify(context ?? {}).slice(0, 60000);
  if (task === 'design_brief') {
    return `${SYSTEM_RULES}
Task: propose a structured DESIGN BRIEF for a parametric layout engine. Respond ONLY with JSON matching:
{"intent": string, "scenario": "compact"|"balanced"|"green", "roadSharePct": number, "greenSharePct": number, "facilitySharePct": number,
 "blockWidthM": number, "blockDepthM": number, "streetWidthM": number, "setbackM": number, "levels": number, "coverageRatio": number,
 "parcelsPerBlock": number, "rationale": string}
Base the proposal on the user's intent and the facts (diagnosis, programme, site). Values are proposals the user will review.
Language for "intent" and "rationale": ${lang}.
User intent: ${question || ''}
Facts: ${facts}`;
  }
  if (task === 'report_text') {
    return `${SYSTEM_RULES}\nTask: write a short professional report section in ${lang} from these engine results. Do not add any number that is not in the facts.\nFacts: ${facts}`;
  }
  if (task === 'chat') {
    return `${SYSTEM_RULES}\nLanguage: ${lang}.\nFacts: ${facts}\nQuestion: ${question || ''}`;
  }
  return `${SYSTEM_RULES}\nTask: interpret these analysis results for a planner in ${lang}: main observations, limits of the data, recommended next steps.\nFacts: ${facts}`;
}

export async function runGemini(task: AiTask, language: string, context: unknown, question?: string): Promise<{ text: string; model: string }> {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
  const model = GEMINI_MODEL();
  const res: any = await ai.models.generateContent({
    model,
    contents: buildPrompt(task, language, context, question),
    config: task === 'design_brief' ? { responseMimeType: 'application/json' } : undefined,
  });
  const text = typeof res?.text === 'string' ? res.text : '';
  if (!text) throw new Error('Empty AI response');
  return { text, model };
}

// ------------------------------------------------------------------
// DWG → DXF
// ------------------------------------------------------------------
export function convertDwgToDxf(dwgBuffer: Buffer, fileName: string): Promise<string> {
  const exe = dwgConverterPath();
  if (!exe) return Promise.reject(Object.assign(new Error('ENGINE_NOT_CONFIGURED'), { code: 'ENGINE_NOT_CONFIGURED' }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epic-dwg-'));
  const inDir = path.join(dir, 'in');
  const outDir = path.join(dir, 'out');
  fs.mkdirSync(inDir);
  fs.mkdirSync(outDir);
  const safe = path.basename(fileName).replace(/[^\w.-]+/g, '_') || 'drawing.dwg';
  const inFile = path.join(inDir, safe.toLowerCase().endsWith('.dwg') ? safe : `${safe}.dwg`);
  fs.writeFileSync(inFile, dwgBuffer);
  const isOda = /odafileconverter/i.test(path.basename(exe));
  const args = isOda ? [inDir, outDir, 'ACAD2018', 'DXF', '0', '1', '*.DWG'] : [inFile, '-o', path.join(outDir, 'out.dxf')];
  return new Promise((resolve, reject) => {
    execFile(exe, args, { timeout: 120000, shell: false }, (err) => {
      try {
        const out = fs.readdirSync(outDir).find((f) => f.toLowerCase().endsWith('.dxf'));
        if (!out) return reject(err || new Error('Converter produced no DXF'));
        resolve(fs.readFileSync(path.join(outDir, out), 'utf8'));
      } catch (e) {
        reject(e);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

// ------------------------------------------------------------------
// Route registration
// ------------------------------------------------------------------
const UUID_RE = /^[0-9a-f-]{8,64}$/i;
const ODM_ASSETS = new Set(['all.zip', 'orthophoto.tif', 'dsm.tif', 'dtm.tif', 'georeferenced_model.laz', 'textured_model.zip', 'report.pdf']);

export function registerEngineRoutes(app: Express, resolveRtklib: (p: string) => { found: boolean }) {
  app.get('/api/system/engines', (req: Request, res: Response) => {
    const rtk = resolveRtklib(typeof req.query.rtklibPath === 'string' ? req.query.rtklibPath : '');
    res.json({
      rtklib: { configured: rtk.found },
      gemini: { configured: geminiConfigured(), model: geminiConfigured() ? GEMINI_MODEL() : undefined },
      nodeodm: { configured: !!nodeOdmUrl() },
      dwg: { configured: !!dwgConverterPath() },
    });
  });

  // ---- AI ----
  app.post('/api/ai/generate', async (req: Request, res: Response) => {
    if (!geminiConfigured()) {
      res.status(501).json({ ok: false, code: 'ENGINE_NOT_CONFIGURED', error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const { task, language, context, question } = req.body || {};
    if (!['interpret', 'design_brief', 'report_text', 'chat'].includes(task)) {
      res.status(400).json({ ok: false, error: 'Invalid task' });
      return;
    }
    if (typeof question === 'string' && question.length > 4000) {
      res.status(400).json({ ok: false, error: 'Question too long' });
      return;
    }
    try {
      const out = await runGemini(task, String(language || 'en'), context, question);
      res.json({ ok: true, ...out });
    } catch (e: any) {
      res.status(502).json({ ok: false, code: 'PROCESSING_FAILED', error: e?.message || 'AI request failed' });
    }
  });

  // ---- DWG ----
  app.post('/api/cad/convert-dwg', async (req: Request, res: Response) => {
    if (!dwgConverterPath()) {
      res.status(501).json({ ok: false, code: 'ENGINE_NOT_CONFIGURED', error: 'DWG_CONVERTER_PATH is not configured.' });
      return;
    }
    const { fileName, base64Content } = req.body || {};
    if (typeof base64Content !== 'string' || !base64Content) {
      res.status(400).json({ ok: false, error: 'Empty DWG' });
      return;
    }
    const buf = Buffer.from(base64Content, 'base64');
    if (buf.slice(0, 4).toString('latin1') !== 'AC10') {
      res.status(400).json({ ok: false, error: 'Not a DWG file' });
      return;
    }
    try {
      const dxfText = await convertDwgToDxf(buf, String(fileName || 'drawing.dwg'));
      res.json({ ok: true, dxfText });
    } catch (e: any) {
      res.status(422).json({ ok: false, code: 'PROCESSING_FAILED', error: e?.message || 'DWG conversion failed' });
    }
  });

  // ---- Drone (NodeODM proxy; images stream straight through) ----
  app.post('/api/drone/task/new', async (req: Request, res: Response) => {
    const base = nodeOdmUrl();
    if (!base) {
      res.status(501).json({ ok: false, code: 'ENGINE_NOT_CONFIGURED', error: 'NODEODM_URL is not configured.' });
      return;
    }
    const ct = String(req.headers['content-type'] || '');
    if (!ct.startsWith('multipart/form-data')) {
      res.status(400).json({ ok: false, error: 'multipart/form-data expected' });
      return;
    }
    try {
      const r = await fetch(`${base}/task/new`, { method: 'POST', headers: { 'content-type': ct }, body: req as any, duplex: 'half' } as any);
      const data: any = await r.json().catch(() => ({}));
      if (!r.ok || !data.uuid) {
        res.status(502).json({ ok: false, code: 'PROCESSING_FAILED', error: data.error || `NodeODM HTTP ${r.status}` });
        return;
      }
      res.json({ ok: true, uuid: data.uuid });
    } catch (e: any) {
      res.status(502).json({ ok: false, code: 'SOURCE_FAILED', error: e?.message || 'NodeODM unreachable' });
    }
  });

  app.get('/api/drone/task/:uuid/info', async (req: Request, res: Response) => {
    const base = nodeOdmUrl();
    if (!base) {
      res.status(501).json({ ok: false, code: 'ENGINE_NOT_CONFIGURED' });
      return;
    }
    if (!UUID_RE.test(req.params.uuid)) {
      res.status(400).json({ ok: false, error: 'Invalid task id' });
      return;
    }
    try {
      const r = await fetch(`${base}/task/${req.params.uuid}/info`);
      const data: any = await r.json();
      res.json({ ok: r.ok, info: data });
    } catch (e: any) {
      res.status(502).json({ ok: false, code: 'SOURCE_FAILED', error: e?.message });
    }
  });

  app.get('/api/drone/task/:uuid/download/:asset', async (req: Request, res: Response) => {
    const base = nodeOdmUrl();
    if (!base) {
      res.status(501).json({ ok: false, code: 'ENGINE_NOT_CONFIGURED' });
      return;
    }
    if (!UUID_RE.test(req.params.uuid) || !ODM_ASSETS.has(req.params.asset)) {
      res.status(400).json({ ok: false, error: 'Invalid request' });
      return;
    }
    try {
      const r = await fetch(`${base}/task/${req.params.uuid}/download/${req.params.asset}`);
      if (!r.ok || !r.body) {
        res.status(r.status === 404 ? 404 : 502).json({ ok: false, error: `Asset not available (${r.status})` });
        return;
      }
      res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
      const buf = Buffer.from(await r.arrayBuffer());
      res.send(buf);
    } catch (e: any) {
      res.status(502).json({ ok: false, code: 'SOURCE_FAILED', error: e?.message });
    }
  });
}
