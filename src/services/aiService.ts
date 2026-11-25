/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * AI assistance through the server (the API key never reaches the browser).
 * AI interprets deterministic results; it never produces the numbers.
 */

import type { Language } from '../i18n/translations.ts';

export type AiTask = 'interpret' | 'design_brief' | 'report_text' | 'chat';

export type AiResult =
  | { ok: true; text: string; model: string }
  | { ok: false; code: 'ENGINE_NOT_CONFIGURED' | 'PROCESSING_FAILED' | 'SOURCE_FAILED'; error: string };

export async function requestAi(task: AiTask, language: Language, context: unknown, question?: string): Promise<AiResult> {
  try {
    const res = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, language, context, question }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 501) return { ok: false, code: 'ENGINE_NOT_CONFIGURED', error: data.error || 'AI engine not configured' };
    if (!res.ok || !data.ok) return { ok: false, code: 'PROCESSING_FAILED', error: data.error || `HTTP ${res.status}` };
    return { ok: true, text: data.text, model: data.model };
  } catch (e: any) {
    return { ok: false, code: 'SOURCE_FAILED', error: e?.message || 'Server unreachable' };
  }
}

/** Extracts the first JSON object from a model answer. */
export function parseJsonFromAi<T = any>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    const m = /\{[\s\S]*\}/.exec(text);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as T;
    } catch {
      return null;
    }
  }
}
