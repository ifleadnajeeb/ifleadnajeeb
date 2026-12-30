/**
 * Pure chatbot helpers (no database / network), unit-tested in chatbot.logic.test.ts.
 */
import { DEFAULT_MENU, MenuSettings, normalizeMenu } from './chatbot.menu.js';

export const PROVIDERS = ['groq', 'openai', 'anthropic', 'gemini', 'custom'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const DEFAULT_MODELS: Record<Provider, string> = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
  gemini: 'gemini-2.5-flash',
  custom: '',
};

export interface ServiceCategory {
  name: string;
  keywords: string[];
  questions: string[];
  active: boolean;
}

export interface HandoverRules {
  keywords: string[];
  maxAiReplies: number;
  onPricing: boolean;
  onComplaint: boolean;
  message: string;
}

export interface ChatbotSettings {
  enabled: boolean;
  provider: Provider;
  model: string;
  languages: { english: boolean; malayalam: boolean; manglish: boolean };
  welcomeMessage: string;
  companyName: string;
  knowledge: string;
  approvedPricing: string;
  services: ServiceCategory[];
  handover: HandoverRules;
  /** WhatsApp button menu shown before the AI (see chatbot.menu.ts). */
  menu: MenuSettings;
}

export const DEFAULT_SERVICES: ServiceCategory[] = [
  {
    name: 'Website Development', active: true,
    keywords: ['website', 'web site', 'site', 'landing page', 'wordpress', 'portfolio'],
    questions: ['What is your business and what should the website do?', 'Do you already have a domain and hosting?', 'How many pages or sections do you need?', 'Do you have a reference website you like?', 'When would you like it to go live?'],
  },
  {
    name: 'E-commerce Development', active: true,
    keywords: ['e-commerce', 'ecommerce', 'online store', 'online shop', 'sell online', 'shopify', 'woocommerce'],
    questions: ['What products do you sell?', 'Do you have a domain?', 'Do you need online payment?', 'How many products do you have?', 'Do you have a reference website?'],
  },
  {
    name: 'Custom Software Development', active: true,
    keywords: ['software', 'app', 'application', 'billing', 'inventory', 'erp', 'crm', 'system'],
    questions: ['What type of business or shop is it?', 'Do you need billing?', 'Do you need inventory management?', 'How many employees will use the software?', 'Do you need customer management?'],
  },
  {
    name: 'Digital Marketing', active: true,
    keywords: ['marketing', 'promote', 'promotion', 'ads', 'advertising', 'seo', 'leads', 'google ads'],
    questions: ['What is your business category?', 'Who is your target audience?', 'Which platforms do you want to use?', 'Do you want to run paid ads? What monthly budget?', 'What is your main goal: calls, leads, sales or brand awareness?'],
  },
  {
    name: 'Branding', active: true,
    keywords: ['brand', 'branding', 'logo', 'identity', 'brochure', 'design'],
    questions: ['Is this a new brand or a rebrand?', 'What do you need: logo, brand guide, stationery, packaging?', 'Do you have colours or styles you like?', 'Who are your customers?'],
  },
  {
    name: 'Social Media Management', active: true,
    keywords: ['social media', 'instagram', 'facebook', 'reels', 'posts', 'content', 'page management'],
    questions: ['Which platforms do you use now?', 'How many posts or reels per month do you need?', 'Do you need us to shoot videos/photos?', 'What is the goal: followers, enquiries or sales?'],
  },
  {
    name: 'Other Enquiries', active: true,
    keywords: [],
    questions: ['Could you tell me a little more about what you need?'],
  },
];

export const DEFAULT_SETTINGS: ChatbotSettings = {
  enabled: false,
  provider: 'groq',
  model: '',
  languages: { english: true, malayalam: true, manglish: true },
  welcomeMessage: 'Hi! Welcome to Creatif Digital Solutions. How can we help you today?',
  companyName: 'Creatif Digital Solutions',
  knowledge: '',
  approvedPricing: '',
  services: DEFAULT_SERVICES,
  handover: {
    keywords: ['call me', 'human', 'agent', 'manager', 'speak to someone', 'talk to someone', 'complaint', 'refund'],
    maxAiReplies: 12,
    onPricing: true,
    onComplaint: true,
    message: 'Thank you! I have shared your details with our team. A team member will contact you shortly.',
  },
  menu: DEFAULT_MENU,
};

const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);
const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : [];

/** Fill missing fields with defaults and clamp sizes, so old or partial saved settings always work. */
export function normalizeSettings(raw: any): ChatbotSettings {
  const d = DEFAULT_SETTINGS;
  const r = raw && typeof raw === 'object' ? raw : {};
  const provider: Provider = PROVIDERS.includes(r.provider) ? r.provider : d.provider;
  const services: ServiceCategory[] = Array.isArray(r.services)
    ? r.services
      .filter((s: any) => s && typeof s.name === 'string' && s.name.trim())
      .slice(0, 30)
      .map((s: any) => ({
        name: s.name.trim().slice(0, 80),
        keywords: strList(s.keywords, 40, 60),
        questions: strList(s.questions, 15, 300),
        active: s.active !== false,
      }))
    : d.services;
  const h = r.handover && typeof r.handover === 'object' ? r.handover : {};
  const max = Number(h.maxAiReplies);
  return {
    enabled: r.enabled === true,
    provider,
    model: str(r.model, 100).trim(),
    languages: {
      english: r.languages?.english !== false,
      malayalam: r.languages?.malayalam !== false,
      manglish: r.languages?.manglish !== false,
    },
    welcomeMessage: str(r.welcomeMessage, 1000, d.welcomeMessage),
    companyName: str(r.companyName, 120, d.companyName) || d.companyName,
    knowledge: str(r.knowledge, 20000),
    approvedPricing: str(r.approvedPricing, 5000),
    services,
    handover: {
      keywords: Array.isArray(h.keywords) ? strList(h.keywords, 50, 60) : d.handover.keywords,
      maxAiReplies: Number.isFinite(max) ? Math.min(50, Math.max(1, Math.round(max))) : d.handover.maxAiReplies,
      onPricing: h.onPricing !== false,
      onComplaint: h.onComplaint !== false,
      message: str(h.message, 1000, d.handover.message) || d.handover.message,
    },
    menu: normalizeMenu(r.menu),
  };
}

/** A handover keyword typed by the customer always sends the chat to a person. Word-boundary match. */
export function keywordHandover(text: string, keywords: string[]): string | null {
  const t = ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  for (const k of keywords) {
    const kk = k.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (kk && t.includes(' ' + kk + ' ')) return k;
  }
  return null;
}

export function buildSystemPrompt(s: ChatbotSettings, ctx: { customerName?: string | null; knownService?: string | null; requirements?: Record<string, unknown> | null; isFirstReply: boolean; menuLanguage?: 'en' | 'ml' | null }): string {
  const langs = [s.languages.english && 'English', s.languages.malayalam && 'Malayalam (Malayalam script)', s.languages.manglish && 'Manglish (Malayalam written in English letters)'].filter(Boolean).join(', ') || 'English';
  const services = s.services.filter((x) => x.active).map((x) =>
    `- ${x.name}${x.keywords.length ? ` (signals: ${x.keywords.join(', ')})` : ''}\n  Questions to cover: ${x.questions.map((q, i) => `${i + 1}) ${q}`).join(' ')}`).join('\n');
  const known = ctx.requirements && Object.keys(ctx.requirements).length
    ? Object.entries(ctx.requirements).filter(([k]) => !k.startsWith('_')).map(([k, v]) => `- ${k}: ${String(v)}`).join('\n')
    : '(nothing yet)';
  return `You are the WhatsApp enquiry assistant of ${s.companyName}. You chat with potential customers, understand what they need and collect their requirements for the sales team.

COMPANY KNOWLEDGE (the ONLY facts you may state about the company):
${s.knowledge.trim() || '(No extra company information was provided. Do not state facts about the company beyond its name and services.)'}

SERVICES WE OFFER:
${services}

APPROVED PRICING:
${s.approvedPricing.trim() || '(None. Never give any price, estimate or range.)'}

CUSTOMER: ${ctx.customerName || 'unknown name'}
SERVICE ALREADY IDENTIFIED: ${ctx.knownService || 'not yet'}
ANSWERS ALREADY COLLECTED:
${known}

RULES:
1. Identify which service the customer needs from their message, even if they use other words. If unclear, ask one short clarifying question.
2. Ask the questions for that service ONE OR TWO AT A TIME, in a friendly, short WhatsApp style. Never ask something already answered above or earlier in the chat. If the service has no questions listed, ask two or three short, sensible questions about the requirement (their business, what exactly they need, when).
3. If the customer changes their requirement or service, accept it and update the answers.
4. Reply in the customer's language. Allowed: ${langs}. If they write Manglish, reply in Manglish; if Malayalam script, reply in Malayalam script.${ctx.menuLanguage === 'ml' ? ' The customer chose Malayalam in the menu: reply in Malayalam unless they write in another language.' : ctx.menuLanguage === 'en' ? ' The customer chose English in the menu.' : ''}
5. Never invent company facts, portfolio, offers, discounts, prices or delivery dates. Never promise a timeline. If asked, say the team will confirm.
6. ${s.handover.onPricing ? 'If the customer asks for a price or quotation not covered by APPROVED PRICING, set handover to true.' : 'If asked about prices not in APPROVED PRICING, say the team will share a quotation.'}
7. ${s.handover.onComplaint ? 'If the customer is upset, complains, or asks for a person, set handover to true.' : 'If the customer asks for a person, set handover to true.'}
8. When all key questions for the service are answered, thank them, say the team will contact them, and set handover to true with reason "requirements collected".
9. Keep replies under 80 words. No markdown headings. Plain WhatsApp text, emojis only occasionally.
${ctx.isFirstReply && s.welcomeMessage.trim() ? `10. This is your first reply: begin by greeting the customer with this welcome message (translated to their language if needed): "${s.welcomeMessage.trim()}"` : ''}

OUTPUT: respond with ONLY a JSON object, no other text:
{"reply": "<message to send>", "service": "<exact service name from the list, or null>", "answers": {"<short question label>": "<customer's answer>"}, "handover": false, "handoverReason": null, "language": "english|malayalam|manglish"}
"answers" must contain only NEW or CHANGED answers from the customer's latest messages.`;
}

export interface BotOutput {
  reply: string;
  service: string | null;
  answers: Record<string, string>;
  handover: boolean;
  handoverReason: string | null;
  language: string | null;
}

/** Reads the model's JSON even when it is wrapped in ``` fences or has text around it. */
export function parseBotOutput(text: string, serviceNames: string[]): BotOutput | null {
  if (!text) return null;
  let body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  body = body.slice(start, end + 1);
  let j: any;
  try { j = JSON.parse(body); } catch { return null; }
  const reply = typeof j.reply === 'string' ? j.reply.trim().slice(0, 1500) : '';
  if (!reply && !j.handover) return null;
  const svc = typeof j.service === 'string'
    ? serviceNames.find((n) => n.toLowerCase() === j.service.trim().toLowerCase()) ?? null
    : null;
  const answers: Record<string, string> = {};
  if (j.answers && typeof j.answers === 'object' && !Array.isArray(j.answers)) {
    for (const [k, v] of Object.entries(j.answers).slice(0, 20)) {
      const key = String(k).trim().slice(0, 80);
      const val = typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
      if (key && val) answers[key] = val.slice(0, 500);
    }
  }
  return {
    reply,
    service: svc,
    answers,
    handover: j.handover === true,
    handoverReason: typeof j.handoverReason === 'string' ? j.handoverReason.slice(0, 200) : null,
    language: typeof j.language === 'string' ? j.language.slice(0, 20) : null,
  };
}

export function mergeRequirements(current: unknown, answers: Record<string, string>): Record<string, string> {
  const base: Record<string, string> = current && typeof current === 'object' && !Array.isArray(current)
    ? Object.fromEntries(Object.entries(current as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
    : {};
  for (const [k, v] of Object.entries(answers)) base[k] = v;
  return base;
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

/** Customer messages become "user", our replies "assistant"; notes are left out; same-role turns are merged. */
export function toChatHistory(messages: { direction: string; kind?: string; body: string }[], limit = 30): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of messages.slice(-limit)) {
    if (m.direction !== 'IN' && m.direction !== 'OUT') continue;
    const role = m.direction === 'IN' ? 'user' : 'assistant';
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.content += '\n' + m.body;
    else turns.push({ role, content: m.body });
  }
  while (turns.length && turns[0].role !== 'user') turns.shift();
  return turns;
}
