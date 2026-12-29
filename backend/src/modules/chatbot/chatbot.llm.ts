import { env } from '../../config/env.js';
import { DEFAULT_MODELS, Provider, ChatTurn } from './chatbot.logic.js';

/**
 * One call shape for every supported LLM provider. API keys come only from server environment
 * variables; they are never stored in the database or sent to the browser.
 */
export function providerStatus() {
  return {
    groq: Boolean(env.GROQ_API_KEY),
    openai: Boolean(env.OPENAI_API_KEY),
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
    gemini: Boolean(env.GEMINI_API_KEY),
    custom: Boolean(env.AI_CUSTOM_BASE_URL && env.AI_CUSTOM_API_KEY),
  } as Record<Provider, boolean>;
}

export const KEY_NAMES: Record<Provider, string> = {
  groq: 'GROQ_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  custom: 'AI_CUSTOM_BASE_URL + AI_CUSTOM_API_KEY',
};

export class LlmError extends Error {}

async function call(url: string, init: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(45000) });
  } catch (e: any) {
    throw new LlmError('Could not reach the AI provider: ' + (e?.message || 'network error'));
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.error?.type || data?.message || `HTTP ${res.status}`;
    throw new LlmError(`AI provider error (${res.status}): ${String(msg).slice(0, 200)}`);
  }
  return data;
}

async function openAiCompatible(base: string, key: string, model: string, system: string, history: ChatTurn[], json: boolean, maxTokens = 700) {
  const data = await call(base.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: system }, ...history],
      temperature: 0.3,
      max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  return String(data?.choices?.[0]?.message?.content ?? '');
}

export async function complete(provider: Provider, modelIn: string, system: string, history: ChatTurn[], opts: { maxTokens?: number } = {}): Promise<{ text: string; model: string }> {
  const mt = opts.maxTokens ?? 700;
  if (!providerStatus()[provider]) throw new LlmError(`No API key for ${provider}. Add ${KEY_NAMES[provider]} on the server.`);
  const model = modelIn || DEFAULT_MODELS[provider];
  if (!model) throw new LlmError('Choose a model name for this provider.');
  if (!history.length) throw new LlmError('Nothing to reply to.');
  let text = '';
  switch (provider) {
    case 'groq':
      text = await openAiCompatible('https://api.groq.com/openai/v1', env.GROQ_API_KEY!, model, system, history, true, mt);
      break;
    case 'openai':
      text = await openAiCompatible('https://api.openai.com/v1', env.OPENAI_API_KEY!, model, system, history, true, mt);
      break;
    case 'custom':
      text = await openAiCompatible(env.AI_CUSTOM_BASE_URL!, env.AI_CUSTOM_API_KEY!, model, system, history, false, mt);
      break;
    case 'anthropic': {
      const data = await call('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, system, max_tokens: mt, temperature: 0.3, messages: history }),
      });
      text = (data?.content ?? []).filter((b: any) => b?.type === 'text').map((b: any) => b.text).join('');
      break;
    }
    case 'gemini': {
      const data = await call(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: history.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
          generationConfig: { temperature: 0.3, maxOutputTokens: mt, responseMimeType: 'application/json' },
        }),
      });
      text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
      break;
    }
  }
  if (!text.trim()) throw new LlmError('The AI returned an empty answer.');
  return { text, model };
}
