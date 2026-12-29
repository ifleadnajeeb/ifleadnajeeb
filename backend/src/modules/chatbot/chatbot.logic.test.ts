import { describe, it, expect } from 'vitest';
import {
  normalizeSettings, keywordHandover, parseBotOutput, mergeRequirements, toChatHistory, buildSystemPrompt, DEFAULT_SETTINGS,
} from './chatbot.logic.js';

const names = DEFAULT_SETTINGS.services.map((s) => s.name);

describe('chatbot settings', () => {
  it('fills defaults for empty or broken input', () => {
    const s = normalizeSettings(null);
    expect(s.enabled).toBe(false);
    expect(s.services.length).toBe(7);
    expect(s.handover.maxAiReplies).toBe(12);
  });
  it('keeps valid values and clamps unsafe ones', () => {
    const s = normalizeSettings({ enabled: true, provider: 'evil', handover: { maxAiReplies: 999 }, services: [{ name: ' Websites ', questions: ['a', 1] }] });
    expect(s.enabled).toBe(true);
    expect(s.provider).toBe('groq');
    expect(s.handover.maxAiReplies).toBe(50);
    expect(s.services).toEqual([{ name: 'Websites', keywords: [], questions: ['a'], active: true }]);
  });
});

describe('handover keywords', () => {
  it('matches whole words only', () => {
    expect(keywordHandover('Can you CALL ME tomorrow?', ['call me'])).toBe('call me');
    expect(keywordHandover('I want to talk to a manager!', ['manager'])).toBe('manager');
    expect(keywordHandover('management software needed', ['manager'])).toBe(null);
  });
});

describe('model output parsing', () => {
  it('reads plain and fenced JSON', () => {
    const raw = '```json\n{"reply":"Great! What products do you sell?","service":"e-commerce development","answers":{"Domain":"yes"},"handover":false}\n```';
    const o = parseBotOutput(raw, names)!;
    expect(o.reply).toBe('Great! What products do you sell?');
    expect(o.service).toBe('E-commerce Development');
    expect(o.answers).toEqual({ Domain: 'yes' });
    expect(o.handover).toBe(false);
  });
  it('rejects unknown services and non-JSON text', () => {
    expect(parseBotOutput('{"reply":"hi","service":"Rocket Science"}', names)!.service).toBe(null);
    expect(parseBotOutput('Sorry, I cannot help', names)).toBe(null);
  });
});

describe('requirements', () => {
  it('lets the customer change an earlier answer', () => {
    expect(mergeRequirements({ Products: 'shoes', Domain: 'no' }, { Domain: 'yes' })).toEqual({ Products: 'shoes', Domain: 'yes' });
  });
});

describe('chat history', () => {
  it('drops notes, merges same-role turns and starts with the customer', () => {
    const h = toChatHistory([
      { direction: 'OUT', body: 'template' },
      { direction: 'IN', body: 'hi' },
      { direction: 'IN', body: 'need a website' },
      { direction: 'NOTE', body: 'internal' },
      { direction: 'OUT', body: 'Sure!' },
    ]);
    expect(h).toEqual([{ role: 'user', content: 'hi\nneed a website' }, { role: 'assistant', content: 'Sure!' }]);
  });
});

describe('system prompt', () => {
  it('includes knowledge, collected answers and forbids invented prices', () => {
    const p = buildSystemPrompt({ ...DEFAULT_SETTINGS, knowledge: 'Office in Kochi.' }, { requirements: { Products: 'shoes' }, isFirstReply: false });
    expect(p).toContain('Office in Kochi.');
    expect(p).toContain('- Products: shoes');
    expect(p).toContain('Never give any price');
  });
});
