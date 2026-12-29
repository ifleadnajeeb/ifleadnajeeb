import { api } from '@/shared/api/client';

export type Provider = 'groq' | 'openai' | 'anthropic' | 'gemini' | 'custom';

export interface ServiceCategory { name: string; keywords: string[]; questions: string[]; active: boolean }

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
  handover: { keywords: string[]; maxAiReplies: number; onPricing: boolean; onComplaint: boolean; message: string };
}

export interface SettingsResponse {
  settings: ChatbotSettings;
  providers: Record<Provider, boolean>;
  keyNames: Record<Provider, string>;
  defaultModels: Record<Provider, string>;
  canEdit: boolean;
  savedAt: string | null;
  savedBy: string | null;
}

export interface TestTurn { role: 'user' | 'assistant'; content: string }
export interface TestResult {
  reply?: string; service?: string | null; answers?: Record<string, string>; handover?: boolean;
  handoverReason?: string | null; language?: string | null; model?: string; error?: string; raw?: string | null;
}

export const chatbotService = {
  get: () => api.get('/chatbot/settings').then((r) => r.data.data as SettingsResponse),
  save: (s: ChatbotSettings) => api.put('/chatbot/settings', s).then((r) => r.data.data as { settings: ChatbotSettings }),
  test: (settings: ChatbotSettings, messages: TestTurn[], requirements: Record<string, string>) =>
    api.post('/chatbot/test', { settings, messages, requirements }).then((r) => r.data.data as TestResult),
};

export const PROVIDER_LABEL: Record<Provider, string> = {
  groq: 'Groq (used by AI Assistant)',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  custom: 'Other OpenAI-compatible',
};

export const CHATBOT_ROLES = ['ADMIN', 'BDM', 'CEO'];
