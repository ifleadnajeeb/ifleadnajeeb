/**
 * AI Monitoring: every number is computed from real WhatsApp conversations, messages and leads.
 * Pure functions, unit-tested in monitoring.logic.test.ts.
 *
 * Definitions
 * - Enquiry: a WhatsApp conversation that started in the date range.
 * - Customer turn: a customer message that follows a company message (or starts the chat);
 *   a burst of customer messages is one turn. Response time = first company reply after the turn started.
 * - AI-handled / human-handled: conversations with at least one AI / team reply in the range.
 * - Pending handover: the AI handed the chat to the team and no team member has replied since.
 * - Unanswered: open chat whose latest message is from the customer.
 */

export const MONITOR_ROLES = ['ADMIN', 'BDM'];
const IST_MS = 5.5 * 3600 * 1000;
const WON = ['WON', 'COMPLETED'];

export interface Conv {
  id: string; phone: string; name: string | null; createdAt: Date; status: string; handler: string;
  assignedToId: string | null; serviceInterest: string | null; leadId: string | null; lastMessageAt: Date | null;
}
export interface Msg {
  id: string; conversationId: string; direction: string; kind: string; status: string; byAi: boolean;
  sentById: string | null; createdAt: Date; error: string | null; body: string;
}
export interface LeadRow { id: string; status: string; service: string | null }
export interface Range { from: Date; to: Date }

export const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const inRange = (d: Date, r: Range) => d >= r.from && d <= r.to;
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Every day in the range as YYYY-MM-DD (India time). */
export function daysBetween(r: Range): string[] {
  const out: string[] = [];
  let d = new Date(istDay(r.from) + 'T00:00:00Z');
  const end = istDay(r.to);
  for (let i = 0; i < 400; i++) {
    const k = d.toISOString().slice(0, 10);
    if (k > end) break;
    out.push(k);
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

export interface Turn { conversationId: string; start: Date; replyAt: Date | null; byAi: boolean | null; responderId: string | null; ms: number | null }

/** Split a conversation's messages into customer turns and their first reply. */
export function customerTurns(msgs: Msg[]): Turn[] {
  const turns: Turn[] = [];
  let open: Turn | null = null;
  let prevDir: string | null = null;
  for (const m of [...msgs].sort((a, b) => +a.createdAt - +b.createdAt)) {
    if (m.direction === 'NOTE') continue;
    if (m.direction === 'IN') {
      if (prevDir !== 'IN' && !open) {
        open = { conversationId: m.conversationId, start: m.createdAt, replyAt: null, byAi: null, responderId: null, ms: null };
        turns.push(open);
      }
    } else if (m.direction === 'OUT' && m.status !== 'failed' && open) {
      open.replyAt = m.createdAt; open.byAi = m.byAi; open.responderId = m.byAi ? null : m.sentById;
      open.ms = +m.createdAt - +open.start;
      open = null;
    }
    prevDir = m.direction;
  }
  return turns;
}

const HANDOVER_PREFIX = 'AI handed this chat to the team: ';
export const isHandoverNote = (m: Msg) => m.direction === 'NOTE' && m.kind === 'system' && m.body.startsWith(HANDOVER_PREFIX);
export const handoverReason = (m: Msg) => m.body.slice(HANDOVER_PREFIX.length);
/** Handovers caused by a technical failure rather than a customer request. */
export const isAutomationFailure = (reason: string) => /^AI could not reply|could not be sent/i.test(reason);

/** Group reasons like 'customer wrote "price"' and 'customer wrote "call me"' together. */
export function reasonGroup(reason: string): string {
  if (/^customer wrote/i.test(reason)) return 'Customer used a handover keyword';
  if (/^reached the limit/i.test(reason)) return 'Reached the AI reply limit';
  if (/^AI could not reply/i.test(reason)) return 'AI provider error';
  if (/could not be sent/i.test(reason)) return 'WhatsApp send failed';
  return 'AI asked for a team member';
}

export function buildReport(input: {
  convs: Conv[]; msgs: Msg[]; leads: LeadRow[]; users: { id: string; name: string }[]; range: Range; now?: Date;
}) {
  const { convs, msgs, leads, users, range } = input;
  const now = input.now ?? new Date();
  const name = (id: string | null) => (id ? users.find((u) => u.id === id)?.name ?? 'Former employee' : 'Unassigned');
  const byConv = new Map<string, Msg[]>();
  for (const m of msgs) { const l = byConv.get(m.conversationId); if (l) l.push(m); else byConv.set(m.conversationId, [m]); }
  const leadById = new Map(leads.map((l) => [l.id, l]));

  const enquiries = convs.filter((c) => inRange(c.createdAt, range));
  const rangeMsgs = msgs.filter((m) => inRange(m.createdAt, range));
  const aiConvs = new Set(rangeMsgs.filter((m) => m.direction === 'OUT' && m.byAi).map((m) => m.conversationId));
  const humanConvs = new Set(rangeMsgs.filter((m) => m.direction === 'OUT' && !m.byAi && m.status !== 'failed').map((m) => m.conversationId));
  const failedMsgs = rangeMsgs.filter((m) => m.direction === 'OUT' && m.status === 'failed');

  // turns, per conversation
  const turns = convs.flatMap((c) => customerTurns(byConv.get(c.id) ?? [])).filter((t) => inRange(t.start, range));
  const answered = turns.filter((t) => t.ms !== null);
  const aiTimes = answered.filter((t) => t.byAi).map((t) => t.ms!);
  const humanTimes = answered.filter((t) => !t.byAi).map((t) => t.ms!);

  // current state per conversation
  const state = convs.map((c) => {
    const list = (byConv.get(c.id) ?? []).slice().sort((a, b) => +a.createdAt - +b.createdAt);
    // a reply that failed to send does not answer the customer
    const real = list.filter((m) => m.direction !== 'NOTE' && !(m.direction === 'OUT' && m.status === 'failed'));
    const last = real[real.length - 1] ?? null;
    const lastHand = [...list].reverse().find(isHandoverNote) ?? null;
    const humanAfter = lastHand ? list.some((m) => m.direction === 'OUT' && !m.byAi && m.status !== 'failed' && m.createdAt > lastHand.createdAt) : false;
    const lastIn = [...real].reverse().find((m) => m.direction === 'IN') ?? null;
    // the customer is waiting since the start of their latest unanswered burst
    let waitingSince: Date | null = null;
    if (last && last.direction === 'IN') {
      waitingSince = last.createdAt;
      for (let i = real.length - 1; i >= 0 && real[i].direction === 'IN'; i--) waitingSince = real[i].createdAt;
    }
    return {
      c, unanswered: c.status !== 'CLOSED' && !!waitingSince, waitingMs: waitingSince ? +now - +waitingSince : null,
      pendingHandover: !!lastHand && !humanAfter && c.status !== 'CLOSED',
      handReason: lastHand ? handoverReason(lastHand) : null, lastIn,
    };
  });

  const cards = {
    enquiries: enquiries.length,
    aiHandled: aiConvs.size,
    humanHandled: humanConvs.size,
    pendingHandovers: state.filter((s) => s.pendingHandover).length,
    avgResponseMs: avg(answered.map((t) => t.ms!)),
    avgAiResponseMs: avg(aiTimes),
    avgHumanResponseMs: avg(humanTimes),
    unanswered: state.filter((s) => s.unanswered).length,
    failed: failedMsgs.length,
  };

  // daily
  const days = daysBetween(range);
  const dayRow = new Map(days.map((d) => [d, { date: d, enquiries: 0, customerMessages: 0, aiReplies: 0, teamReplies: 0, failed: 0 }]));
  for (const c of enquiries) { const r = dayRow.get(istDay(c.createdAt)); if (r) r.enquiries++; }
  for (const m of rangeMsgs) {
    const r = dayRow.get(istDay(m.createdAt)); if (!r) continue;
    if (m.direction === 'IN') r.customerMessages++;
    else if (m.direction === 'OUT') { if (m.status === 'failed') r.failed++; else if (m.byAi) r.aiReplies++; else r.teamReplies++; }
  }

  // services (enquiries in range)
  const svc = new Map<string, { service: string; enquiries: number; won: number; lost: number }>();
  for (const c of enquiries) {
    const raw = c.serviceInterest || (c.leadId ? leadById.get(c.leadId)?.service : null) || 'Not known yet';
    const l = c.leadId ? leadById.get(c.leadId) : null;
    // a lead can have several services ("A, B"): count the enquiry under each
    for (const k of [...new Set(raw.split(',').map((x) => x.trim()).filter(Boolean))]) {
      const row = svc.get(k) ?? { service: k, enquiries: 0, won: 0, lost: 0 };
      row.enquiries++;
      if (l && WON.includes(l.status)) row.won++;
      if (l && l.status === 'LOST') row.lost++;
      svc.set(k, row);
    }
  }
  const byService = [...svc.values()].sort((a, b) => b.enquiries - a.enquiries);

  // AI vs human (conversations active in range)
  const active = new Set(rangeMsgs.map((m) => m.conversationId));
  let aiOnly = 0, teamOnly = 0, both = 0, noReply = 0;
  for (const id of active) {
    const a = aiConvs.has(id), h = humanConvs.has(id);
    if (a && h) both++; else if (a) aiOnly++; else if (h) teamOnly++; else noReply++;
  }
  const handNotes = rangeMsgs.filter(isHandoverNote);
  const reasonCounts = new Map<string, number>();
  for (const m of handNotes) { const g = reasonGroup(handoverReason(m)); reasonCounts.set(g, (reasonCounts.get(g) ?? 0) + 1); }

  // employees
  const empIds = new Set<string>([...convs.map((c) => c.assignedToId).filter(Boolean) as string[], ...answered.map((t) => t.responderId).filter(Boolean) as string[]]);
  const employees = [...empIds].map((id) => {
    const mine = convs.filter((c) => c.assignedToId === id);
    const myTimes = answered.filter((t) => t.responderId === id).map((t) => t.ms!);
    const myLeads = [...new Set(mine.map((c) => c.leadId).filter(Boolean) as string[])].map((l) => leadById.get(l)).filter(Boolean) as LeadRow[];
    const won = myLeads.filter((l) => WON.includes(l.status)).length;
    return {
      userId: id, name: name(id),
      assigned: mine.length,
      replies: rangeMsgs.filter((m) => m.direction === 'OUT' && !m.byAi && m.sentById === id && m.status !== 'failed').length,
      answeredTurns: myTimes.length,
      avgResponseMs: avg(myTimes),
      medianResponseMs: median(myTimes),
      unanswered: state.filter((s) => s.unanswered && s.c.assignedToId === id).length,
      leads: myLeads.length, won,
      conversion: myLeads.length ? Math.round((won / myLeads.length) * 100) : null,
    };
  }).sort((a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name));

  // waiting time
  const BUCKETS: [string, number][] = [['Under 5 min', 5], ['5–30 min', 30], ['30 min – 2 h', 120], ['2–24 h', 1440], ['Over 24 h', Infinity]];
  const buckets = BUCKETS.map(([label]) => ({ label, count: 0 }));
  for (const t of answered) {
    const min = t.ms! / 60000;
    const i = BUCKETS.findIndex(([, lim]) => min < lim);
    buckets[i].count++;
  }
  const notAnsweredTurns = turns.length - answered.length;

  const brief = (s: (typeof state)[number]) => ({
    id: s.c.id, name: s.c.name, phone: s.c.phone, status: s.c.status, handler: s.c.handler,
    assignedTo: s.c.assignedToId ? name(s.c.assignedToId) : null, service: s.c.serviceInterest, waitingMs: s.waitingMs,
  });

  // lead conversion (leads behind enquiries in range)
  const enquiryLeads = [...new Set(enquiries.map((c) => c.leadId).filter(Boolean) as string[])].map((id) => leadById.get(id)).filter(Boolean) as LeadRow[];
  const won = enquiryLeads.filter((l) => WON.includes(l.status)).length;
  const lost = enquiryLeads.filter((l) => l.status === 'LOST').length;

  const convName = (id: string) => convs.find((c) => c.id === id);
  return {
    range: { from: range.from, to: range.to },
    cards,
    daily: days.map((d) => dayRow.get(d)!),
    byService,
    aiVsHuman: {
      aiOnly, teamOnly, both, noReply,
      handovers: handNotes.length,
      handoverReasons: [...reasonCounts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
      aiAnswered: aiTimes.length, teamAnswered: humanTimes.length,
      avgAiResponseMs: cards.avgAiResponseMs, avgTeamResponseMs: cards.avgHumanResponseMs,
    },
    employees,
    waiting: {
      buckets, notAnswered: notAnsweredTurns,
      medianMs: median(answered.map((t) => t.ms!)),
      waitingNow: state.filter((s) => s.unanswered).sort((a, b) => (b.waitingMs ?? 0) - (a.waitingMs ?? 0)).slice(0, 50).map(brief),
    },
    conversion: { leads: enquiryLeads.length, won, lost, open: enquiryLeads.length - won - lost, rate: enquiryLeads.length ? Math.round((won / enquiryLeads.length) * 100) : null },
    unassigned: state.filter((s) => !s.c.assignedToId && s.c.status !== 'CLOSED').sort((a, b) => (b.waitingMs ?? 0) - (a.waitingMs ?? 0)).slice(0, 50).map(brief),
    failed: failedMsgs.sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 100).map((m) => {
      const c = convName(m.conversationId);
      return { id: m.id, conversationId: m.conversationId, name: c?.name ?? null, phone: c?.phone ?? '', at: m.createdAt, error: m.error, byAi: m.byAi, sentBy: m.byAi ? 'AI' : name(m.sentById), body: m.body.slice(0, 160) };
    }),
    aiConversations: state.filter((s) => aiConvs.has(s.c.id)).map((s) => ({
      ...brief(s),
      aiReplies: rangeMsgs.filter((m) => m.conversationId === s.c.id && m.direction === 'OUT' && m.byAi).length,
      handedOver: !!s.handReason, reason: s.handReason, lastMessageAt: s.c.lastMessageAt,
    })).sort((a, b) => +new Date(b.lastMessageAt ?? 0) - +new Date(a.lastMessageAt ?? 0)).slice(0, 100),
    automationIssues: handNotes.filter((m) => isAutomationFailure(handoverReason(m))).sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 100).map((m) => {
      const c = convName(m.conversationId);
      return { id: m.id, conversationId: m.conversationId, name: c?.name ?? null, phone: c?.phone ?? '', at: m.createdAt, reason: handoverReason(m) };
    }),
  };
}

export type MonitoringReport = ReturnType<typeof buildReport>;
