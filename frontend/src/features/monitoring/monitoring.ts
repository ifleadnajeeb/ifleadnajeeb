import { api } from '@/shared/api/client';

export interface Brief { id: string; name: string | null; phone: string; status: string; handler: string; assignedTo: string | null; service: string | null; waitingMs: number | null }
export interface Report {
  range: { from: string; to: string };
  cards: { enquiries: number; aiHandled: number; humanHandled: number; pendingHandovers: number; avgResponseMs: number | null; avgAiResponseMs: number | null; avgHumanResponseMs: number | null; unanswered: number; failed: number };
  daily: { date: string; enquiries: number; customerMessages: number; aiReplies: number; teamReplies: number; failed: number }[];
  byService: { service: string; enquiries: number; won: number; lost: number }[];
  aiVsHuman: { aiOnly: number; teamOnly: number; both: number; noReply: number; handovers: number; handoverReasons: { reason: string; count: number }[]; aiAnswered: number; teamAnswered: number; avgAiResponseMs: number | null; avgTeamResponseMs: number | null };
  employees: { userId: string; name: string; assigned: number; replies: number; answeredTurns: number; avgResponseMs: number | null; medianResponseMs: number | null; unanswered: number; leads: number; won: number; conversion: number | null }[];
  waiting: { buckets: { label: string; count: number }[]; notAnswered: number; medianMs: number | null; waitingNow: Brief[] };
  conversion: { leads: number; won: number; lost: number; open: number; rate: number | null };
  unassigned: Brief[];
  failed: { id: string; conversationId: string; name: string | null; phone: string; at: string; error: string | null; byAi: boolean; sentBy: string; body: string }[];
  aiConversations: (Brief & { aiReplies: number; handedOver: boolean; reason: string | null; lastMessageAt: string | null })[];
  automationIssues: { id: string; conversationId: string; name: string | null; phone: string; at: string; reason: string }[];
  filters: Filters;
  options: { employees: { id: string; name: string }[]; services: string[] };
  chatbotEnabled: boolean;
  generatedAt: string;
  truncated: boolean;
}
export interface Filters { from: string; to: string; employeeId: string; service: string; status: string; handler: string }

export const monitoringService = {
  report: (f: Partial<Filters>) => {
    const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
    return api.get('/monitoring/report', { params }).then((r) => r.data.data as Report);
  },
};

export const MONITOR_ROLES = ['ADMIN', 'BDM'];
/** Colour-blind-safe pair (validated categorical slots 1 and 2). */
export const AI_COLOR = '#257de0';
export const TEAM_COLOR = '#f47230';

export function dur(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const d = Math.floor(h / 24);
  return `${d} d${h % 24 ? ` ${h % 24} h` : ''}`;
}
export const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() + 5.5 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
export const shortDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');

/** One CSV with a block per report, for Excel / Google Sheets. */
export function reportCsv(r: Report): string {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out: string[] = [];
  const block = (title: string, head: string[], rows: unknown[][]) => { out.push(esc(title)); out.push(head.map(esc).join(',')); rows.forEach((x) => out.push(x.map(esc).join(','))); out.push(''); };
  const f = r.filters;
  block('AI Monitoring', ['From', 'To', 'Employee', 'Service', 'Status', 'Handling'], [[f.from, f.to, r.options.employees.find((e) => e.id === f.employeeId)?.name || (f.employeeId === 'none' ? 'Unassigned' : 'All'), f.service || 'All', f.status || 'All', f.handler || 'All']]);
  const c = r.cards;
  block('Summary', ['Total enquiries', 'AI-handled', 'Human-handled', 'Pending handovers', 'Avg response', 'Avg AI response', 'Avg team response', 'Unanswered', 'Failed messages'],
    [[c.enquiries, c.aiHandled, c.humanHandled, c.pendingHandovers, dur(c.avgResponseMs), dur(c.avgAiResponseMs), dur(c.avgHumanResponseMs), c.unanswered, c.failed]]);
  block('Daily conversations', ['Date', 'New enquiries', 'Customer messages', 'AI replies', 'Team replies', 'Failed'], r.daily.map((d) => [d.date, d.enquiries, d.customerMessages, d.aiReplies, d.teamReplies, d.failed]));
  block('Enquiries by service', ['Service', 'Enquiries', 'Won', 'Lost'], r.byService.map((s) => [s.service, s.enquiries, s.won, s.lost]));
  const a = r.aiVsHuman;
  block('AI versus human', ['AI only', 'Team only', 'AI and team', 'No reply', 'AI handovers'], [[a.aiOnly, a.teamOnly, a.both, a.noReply, a.handovers]]);
  block('Handover reasons', ['Reason', 'Count'], a.handoverReasons.map((x) => [x.reason, x.count]));
  block('Employee response performance', ['Employee', 'Assigned chats', 'Replies sent', 'Customer turns answered', 'Avg first response', 'Median first response', 'Waiting now', 'Leads', 'Won', 'Conversion %'],
    r.employees.map((e) => [e.name, e.assigned, e.replies, e.answeredTurns, dur(e.avgResponseMs), dur(e.medianResponseMs), e.unanswered, e.leads, e.won, e.conversion ?? '']));
  block('Customer waiting time', ['First reply within', 'Customer turns'], [...r.waiting.buckets.map((b) => [b.label, b.count]), ['Not answered yet', r.waiting.notAnswered]]);
  block('Customers waiting now', ['Name', 'Phone', 'Assigned', 'Waiting'], r.waiting.waitingNow.map((w) => [w.name, '+' + w.phone, w.assignedTo || 'Unassigned', dur(w.waitingMs)]));
  block('Lead conversion', ['Leads', 'Won', 'Lost', 'Open', 'Conversion %'], [[r.conversion.leads, r.conversion.won, r.conversion.lost, r.conversion.open, r.conversion.rate ?? '']]);
  block('Unassigned conversations', ['Name', 'Phone', 'Status', 'Service', 'Waiting'], r.unassigned.map((u) => [u.name, '+' + u.phone, u.status, u.service, dur(u.waitingMs)]));
  block('Failed messages', ['Time', 'Name', 'Phone', 'Sent by', 'Error', 'Message'], r.failed.map((x) => [x.at, x.name, '+' + x.phone, x.sentBy, x.error, x.body]));
  block('Failed AI automations', ['Time', 'Name', 'Phone', 'Reason'], r.automationIssues.map((x) => [x.at, x.name, '+' + x.phone, x.reason]));
  return '\ufeff' + out.join('\n');
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
