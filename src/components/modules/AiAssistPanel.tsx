/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * AI interpretation of deterministic results. Shows a clear state when the engine
 * is not configured; never displays a placeholder answer.
 */

import React, { useState } from 'react';
import { Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { requestAi, AiTask } from '../../services/aiService.ts';

export const AiAssistPanel: React.FC<{ language: Language; context: unknown; task?: AiTask; title?: string }> = ({ language, context, task = 'interpret', title }) => {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'not_configured' | 'error'>('idle');
  const [err, setErr] = useState('');

  const ask = async () => {
    setState('busy');
    setAnswer(null);
    const r = await requestAi(question.trim() ? 'chat' : task, language, context, question.trim() || undefined);
    if (r.ok) {
      setAnswer(r.text);
      setState('idle');
    } else {
      setErr(r.error);
      setState(r.code === 'ENGINE_NOT_CONFIGURED' ? 'not_configured' : 'error');
    }
  };

  return (
    <div className="p-3 rounded-xl border border-violet-200 bg-violet-50/40 space-y-2" data-testid="ai-assist">
      <div className="text-xs font-bold text-violet-900 flex items-center gap-1.5">
        <Sparkles className="w-4 h-4" /> {title || msg(language, 'مساعد AI (تفسير فقط)', 'Assistant AI (interprétation)', 'AI assistant (interpretation only)')}
      </div>
      <div className="flex gap-2">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={msg(language, 'سؤال اختياري…', 'Question optionnelle…', 'Optional question…')} className="flex-1 px-2 py-1.5 border border-violet-200 rounded-lg text-xs bg-white" />
        <button type="button" onClick={ask} disabled={state === 'busy'} data-testid="ai-ask" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold disabled:opacity-50">
          {state === 'busy' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {msg(language, 'تفسير', 'Interpréter', 'Interpret')}
        </button>
      </div>
      {state === 'not_configured' && (
        <div className="text-[11px] text-amber-800 flex items-center gap-1" data-testid="ai-not-configured">
          <AlertTriangle className="w-3.5 h-3.5" /> {msg(language, 'محرك AI غير مهيأ (GEMINI_API_KEY على الخادم).', 'Moteur AI non configuré (GEMINI_API_KEY sur le serveur).', 'AI engine not configured (GEMINI_API_KEY on the server).')}
        </div>
      )}
      {state === 'error' && <div className="text-[11px] text-rose-700">{err}</div>}
      {answer && <div className="text-xs text-slate-800 whitespace-pre-wrap bg-white p-2 rounded-lg border border-violet-100">{answer}</div>}
      <p className="text-[10px] text-slate-500">{msg(language, 'الأرقام تأتي من المحركات الحسابية؛ الذكاء الاصطناعي يفسرها فقط.', 'Les chiffres viennent des moteurs de calcul ; l’AI les interprète seulement.', 'Numbers come from the calculation engines; AI only interprets them.')}</p>
    </div>
  );
};
