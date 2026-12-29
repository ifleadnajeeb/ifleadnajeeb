import { api } from '@/shared/api/client';

export type ConvStatus = 'OPEN' | 'PENDING' | 'CLOSED';
export type Handler = 'AI' | 'HUMAN';
export interface Person { id: string; name: string; role: string }

export interface ConversationRow {
  id: string; phone: string; name: string | null; status: ConvStatus; handler: Handler; aiEnabled: boolean;
  serviceInterest: string | null; lastMessage: string | null; lastMessageAt: string | null; unreadCount: number;
  optedOut: boolean; leadId: string | null; leadStatus: string | null; windowOpen: boolean; assignedTo: Person | null;
}

export interface WaMsg {
  id: string; direction: 'IN' | 'OUT' | 'NOTE'; kind: string; body: string; status: string; error: string | null;
  byAi: boolean; createdAt: string; sentBy: Person | null;
}

export interface ConversationDetail extends Omit<ConversationRow, 'lastMessage' | 'lastMessageAt' | 'unreadCount' | 'leadStatus'> {
  requirements: Record<string, unknown> | null; optedOutAt: string | null; lastInboundAt: string | null;
  windowClosesAt: string | null; createdAt: string;
  lead: { id: string; name: string; phone: string | null; email: string | null; company: string | null; status: string; priority: string; service: string | null; source: string | null; notes: string | null } | null;
  customer: { id: string; name: string; phone: string | null; email: string | null; company: string | null; serviceType: string | null } | null;
  messages: WaMsg[];
  assignments: { id: string; reason: string | null; createdAt: string; from: Person | null; to: Person | null; by: Person | null }[];
  permissions: { canAssign: boolean };
}

export interface InboxStats {
  total: number; ai: number; human: number; pending: number; unassigned: number; unread: number;
  whatsapp: { connected: boolean; appSecretSet: boolean; verifyTokenSet: boolean };
  chatbotReady: boolean;
}

export interface ListFilters {
  q?: string; status?: string; handler?: string; service?: string; employeeId?: string; unread?: '1'; from?: string; to?: string;
}

const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

export const inboxService = {
  stats: () => api.get('/inbox/stats').then((r) => r.data.data as InboxStats),
  list: (f: ListFilters) => api.get('/inbox/conversations', { params: clean(f) }).then((r) => r.data.data as ConversationRow[]),
  get: (id: string) => api.get(`/inbox/conversations/${id}`).then((r) => r.data.data as ConversationDetail),
  assignees: () => api.get('/inbox/assignees').then((r) => r.data.data as Person[]),
  send: (id: string, text: string) => api.post(`/inbox/conversations/${id}/messages`, { text }),
  template: (id: string, body: { name: string; language: string; params: string[] }) => api.post(`/inbox/conversations/${id}/template`, body),
  note: (id: string, text: string) => api.post(`/inbox/conversations/${id}/notes`, { text }),
  assign: (id: string, userId: string | null, reason?: string) => api.post(`/inbox/conversations/${id}/assign`, { userId, reason }),
  takeOver: (id: string) => api.post(`/inbox/conversations/${id}/takeover`),
  update: (id: string, body: { status?: ConvStatus; aiEnabled?: boolean; serviceInterest?: string | null }) => api.patch(`/inbox/conversations/${id}`, body),
};

export const INBOX_ROLES = ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'];

export const SERVICES = [
  'Website Development', 'E-commerce Development', 'Custom Software Development', 'Digital Marketing',
  'Branding', 'Social Media Management', 'Other Enquiries',
];

export const errMsg = (e: any, fallback = 'Something went wrong') => e?.response?.data?.message || e?.message || fallback;

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400 && new Date().toDateString() === d.toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (s < 7 * 86400) return d.toLocaleDateString('en-IN', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const dayOf = (iso: string) => {
  const d = new Date(iso);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const showPhone = (p: string) => (p.startsWith('91') && p.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : '+' + p);
