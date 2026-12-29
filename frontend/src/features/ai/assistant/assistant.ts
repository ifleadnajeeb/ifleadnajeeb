import { api } from '@/shared/api/client';

export const ASSISTANT_ROLES = ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'];

export type Proposal =
  | { type: 'followup'; title: string; date: string; time: string; notes: string }
  | { type: 'task'; title: string; date: string; priority: string; description: string }
  | { type: 'lead_update'; status: string | null; priority: string | null; note: string };

export interface Insights {
  summary: string;
  requirements: { label: string; value: string }[];
  services: string[];
  suggestedQuestions: string[];
  suggestedReplies: string[];
  nextActions: string[];
  followup: { date: string; time: string; title: string; reason: string } | null;
}

export interface InsightsResponse {
  insights: Insights;
  profile: { name: string; phone: string | null; service: string | null; leadStatus: string | null; assignedTo: { name: string } | null; leadId: string | null; customerId: string | null };
  pending: {
    followups: { id: string; title: string; dueAt: string; assignedTo: string | null }[];
    tasks: { id: string; title: string; status: string; dueAt: string | null }[];
    appointments: { id: string; title: string; startAt: string; upcoming: boolean }[];
  };
  messageCount: number;
  generatedAt: string;
}

export type Target = { leadId?: string; customerId?: string };
export type Turn = { role: 'user' | 'assistant'; content: string };

export const assistantService = {
  insights: (t: Target) => api.post('/ai/assistant/insights', t).then((r) => r.data.data as InsightsResponse),
  ask: (t: Target, message: string, history: Turn[]) =>
    api.post('/ai/assistant/ask', { ...t, message, history }).then((r) => r.data.data as { answer: string; proposal: Proposal | null; customer: { name: string } }),
  apply: (t: Target, proposal: Proposal) => api.post('/ai/assistant/apply', { ...t, proposal }).then((r) => r.data.data as { done: string; message: string }),
  suggestReply: (conversationId: string, instruction = '') =>
    api.post('/ai/assistant/suggest-reply', { conversationId, instruction }).then((r) => r.data.data as { reply: string }),
};

export const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'Something went wrong';
export const tomorrowIST = () => new Date(Date.now() + 5.5 * 3600e3 + 86400e3).toISOString().slice(0, 10);
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const niceDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'no date');
export const waLink = (phone: string | null, text: string) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const to = digits.length === 10 ? '91' + digits : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
};
