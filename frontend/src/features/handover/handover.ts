import { api } from '@/shared/api/client';

export interface HandoverCounts { leadsAll: number; leadsOpen: number; customers: number; chats: number; followups: number; tasks: number; appointments: number; privateTasks: number }
export interface Receiver { id: string; name: string; role: string }
export interface TransferInput {
  fromUserId: string; toUserId: string; leads: 'all' | 'open' | 'none'; customers: boolean; chats: boolean;
  followups: boolean; tasks: boolean; appointments: boolean; deactivate: boolean; reason?: string;
}
export interface TransferResult {
  counts: { leads: number; customers: number; chats: number; followups: number; tasks: number; appointments: number };
  deactivated?: boolean; from?: { name: string }; to: { name: string };
}

export interface Memory {
  profile: { name: string; phone: string | null; email: string | null; company: string | null; service: string | null; leadStatus: string | null; assignedTo: { id: string; name: string; active: boolean } | null; leadId: string | null; customerId: string | null };
  leads: { id: string; name: string; status: string; service: string | null; assignedTo: string | null; createdAt: string }[];
  conversations: { id: string; phone: string; status: string; handler: string; requirements: Record<string, string> | null; assignedTo: string | null; messages: { id: string; direction: string; kind: string; body: string; status: string; byAi: boolean; createdAt: string; sentBy: string | null }[] }[];
  notes: { source: string; text: string; at: string; by: string | null }[];
  history: { at: string; text: string; reason: string | null; by: string | null; kind: string }[];
  pending: {
    followups: { id: string; title: string; dueAt: string; assignedTo: string | null }[];
    tasks: { id: string; title: string; status: string; dueAt: string | null; assignedTo: string | null }[];
    appointments: { id: string; title: string; status: string; startAt: string; assignedTo: string | null; upcoming: boolean }[];
  };
  canTransfer: boolean;
}

export const handoverService = {
  summary: (userId: string) => api.get(`/handover/summary/${userId}`).then((r) => r.data.data as { employee: { id: string; name: string; status: string; role: string }; counts: HandoverCounts }),
  receivers: () => api.get('/handover/receivers').then((r) => r.data.data as Receiver[]),
  transfer: (body: TransferInput) => api.post('/handover/transfer', body).then((r) => r.data.data as TransferResult),
  transferRecord: (body: { leadId?: string; customerId?: string; toUserId: string; moveRelated: boolean; reason?: string }) =>
    api.post('/handover/transfer-record', body).then((r) => r.data.data as TransferResult),
  memory: (q: { leadId?: string; customerId?: string }) => api.get('/handover/memory', { params: q }).then((r) => r.data.data as Memory),
};

export const MEMORY_ROLES = ['ADMIN', 'BDM', 'CEO'];
export const TRANSFER_ROLES = ['ADMIN', 'BDM'];
export const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'Something went wrong';
export const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const dateOnly = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
