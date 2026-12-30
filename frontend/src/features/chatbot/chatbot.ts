import { api } from '@/shared/api/client';

export type Provider = 'groq' | 'openai' | 'anthropic' | 'gemini' | 'custom';

export interface ServiceCategory { name: string; keywords: string[]; questions: string[]; active: boolean }

export interface MenuText { en: string; ml: string }
export type MenuAction =
  | { type: 'goto'; node: string }
  | { type: 'service'; service: string }
  | { type: 'team'; task: boolean; taskTitle: string; message: MenuText };
export interface MenuOption { id: string; label: MenuText; action: MenuAction }
export interface MenuNode { id: string; name: string; text: MenuText; options: MenuOption[] }
export interface MenuSettings {
  enabled: boolean;
  askLanguage: boolean;
  languageText: MenuText;
  invalidText: MenuText;
  restartWords: string[];
  nodes: MenuNode[];
}
export interface OutMenu { text: string; options: { id: string; title: string }[]; button: string }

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
  menu: MenuSettings;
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

export interface TestTurn { role: 'user' | 'assistant'; content: string; menu?: OutMenu }
export interface TestResult {
  reply?: string; service?: string | null; answers?: Record<string, string>; handover?: boolean;
  handoverReason?: string | null; language?: string | null; model?: string; error?: string; raw?: string | null; menu?: OutMenu;
}

export const chatbotService = {
  get: () => api.get('/chatbot/settings').then((r) => r.data.data as SettingsResponse),
  save: (s: ChatbotSettings) => api.put('/chatbot/settings', s).then((r) => r.data.data as { settings: ChatbotSettings }),
  test: (settings: ChatbotSettings, messages: TestTurn[], requirements: Record<string, string>) =>
    api.post('/chatbot/test', { settings, messages: messages.map(({ role, content }) => ({ role, content })), requirements }).then((r) => r.data.data as TestResult),
};

export const PROVIDER_LABEL: Record<Provider, string> = {
  groq: 'Groq (used by AI Assistant)',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  custom: 'Other OpenAI-compatible',
};

export const CHATBOT_ROLES = ['ADMIN', 'BDM', 'CEO'];
