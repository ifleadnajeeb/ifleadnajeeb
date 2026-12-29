import { describe, it, expect } from 'vitest';
import { buildReport, customerTurns, median, daysBetween, reasonGroup, Msg, Conv } from './monitoring.logic.js';

const T = (min: number) => new Date(Date.UTC(2026, 11, 20, 4, 0) + min * 60000); // 20 Dec 09:30 IST
let n = 0;
const m = (conversationId: string, direction: string, min: number, extra: Partial<Msg> = {}): Msg => ({
  id: 'm' + n++, conversationId, direction, kind: direction === 'NOTE' ? 'note' : 'text', status: direction === 'IN' ? 'received' : 'sent',
  byAi: false, sentById: null, createdAt: T(min), error: null, body: 'x', ...extra,
});
const conv = (id: string, extra: Partial<Conv> = {}): Conv => ({ id, phone: '91' + id, name: id, createdAt: T(0), status: 'OPEN', handler: 'HUMAN', assignedToId: null, serviceInterest: null, leadId: null, lastMessageAt: T(0), ...extra });

describe('customer turns', () => {
  it('treats a burst as one turn and measures the first reply', () => {
    const t = customerTurns([m('a', 'IN', 0), m('a', 'IN', 1), m('a', 'NOTE', 2), m('a', 'OUT', 10, { sentById: 'u1' }), m('a', 'OUT', 11), m('a', 'IN', 30)]);
    expect(t.length).toBe(2);
    expect(t[0].ms).toBe(10 * 60000);
    expect(t[0].responderId).toBe('u1');
    expect(t[1].replyAt).toBe(null);
  });
  it('ignores failed sends as replies', () => {
    const t = customerTurns([m('a', 'IN', 0), m('a', 'OUT', 1, { status: 'failed' }), m('a', 'OUT', 5, { byAi: true })]);
    expect(t[0].ms).toBe(5 * 60000);
    expect(t[0].byAi).toBe(true);
  });
});

describe('helpers', () => {
  it('median and days', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(median([])).toBe(null);
    expect(daysBetween({ from: T(0), to: T(60 * 24 * 2) })).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  });
  it('groups handover reasons', () => {
    expect(reasonGroup('customer wrote "price"')).toMatch(/keyword/);
    expect(reasonGroup('AI could not reply (timeout)')).toBe('AI provider error');
  });
});

describe('report', () => {
  const range = { from: T(-60), to: T(60 * 24) };
  const convs = [
    conv('a', { assignedToId: 'u1', serviceInterest: 'Website', leadId: 'L1' }),
    conv('b', { serviceInterest: 'Website', leadId: 'L2', status: 'PENDING' }),
    conv('c', { createdAt: T(-60 * 24 * 10) }), // older enquiry, active now
  ];
  const msgs = [
    m('a', 'IN', 0), m('a', 'OUT', 1, { byAi: true }), m('a', 'IN', 5), m('a', 'OUT', 20, { sentById: 'u1' }),
    m('b', 'IN', 0), m('b', 'OUT', 1, { byAi: true }), m('b', 'IN', 3),
    m('b', 'NOTE', 4, { kind: 'system', body: 'AI handed this chat to the team: customer wrote "price"' }),
    m('c', 'IN', 0), m('c', 'OUT', 2, { sentById: 'u1', status: 'failed', error: '131026' }),
  ];
  const r = buildReport({ convs, msgs, leads: [{ id: 'L1', status: 'WON', service: null }, { id: 'L2', status: 'NEW', service: null }], users: [{ id: 'u1', name: 'Asha' }], range, now: T(60) });

  it('top cards', () => {
    expect(r.cards).toMatchObject({ enquiries: 2, aiHandled: 2, humanHandled: 1, pendingHandovers: 1, unanswered: 2, failed: 1 });
    expect(r.cards.avgAiResponseMs).toBe(60000);
    expect(r.cards.avgHumanResponseMs).toBe(15 * 60000);
  });
  it('counts a lead with several services under each one', () => {
    const multi = buildReport({ convs: convs.map((c: any) => ({ ...c, serviceInterest: null })), msgs, leads: [{ id: 'L1', status: 'WON', service: 'Website, Logo' }, { id: 'L2', status: 'NEW', service: 'Website' }], users: [{ id: 'u1', name: 'Asha' }], range, now: T(60) });
    const by = Object.fromEntries(multi.byService.map((x) => [x.service, x]));
    expect(by.Website).toMatchObject({ enquiries: 2, won: 1 });
    expect(by.Logo).toMatchObject({ enquiries: 1, won: 1 });
  });
  it('services, conversion and employees', () => {
    expect(r.byService).toEqual([{ service: 'Website', enquiries: 2, won: 1, lost: 0 }]);
    expect(r.conversion).toMatchObject({ leads: 2, won: 1, rate: 50 });
    const asha = r.employees.find((e) => e.userId === 'u1')!;
    expect(asha).toMatchObject({ assigned: 1, replies: 1, answeredTurns: 1, avgResponseMs: 15 * 60000, won: 1, conversion: 100 });
  });
  it('waiting, unassigned, failed, AI chats', () => {
    expect(r.waiting.waitingNow.map((w) => w.id).sort()).toEqual(['b', 'c']);
    expect(r.waiting.waitingNow.find((w) => w.id === 'b')!.waitingMs).toBe(57 * 60000);
    expect(r.unassigned.map((u) => u.id).sort()).toEqual(['b', 'c']);
    expect(r.failed[0]).toMatchObject({ conversationId: 'c', error: '131026', sentBy: 'Asha' });
    expect(r.aiConversations.find((x) => x.id === 'b')).toMatchObject({ handedOver: true, aiReplies: 1 });
    expect(r.aiVsHuman).toMatchObject({ aiOnly: 1, both: 1, noReply: 1, handovers: 1 });
    expect(r.automationIssues).toEqual([]);
  });
});
