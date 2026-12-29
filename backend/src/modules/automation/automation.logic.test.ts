import { describe, it, expect } from 'vitest';
import { RuleInputSchema, checkConditions, Facts, fill, pickAssignee, runStatus, stepsToRetry, describeConditions, describeAction } from './automation.logic.js';

const facts: Facts = { service: 'SEO', leadStatus: 'NEW', ownerActive: true, lastMessageDirection: 'IN', lastInteractionAt: new Date('2026-12-20T00:00:00Z'), paymentStatus: null, optedOut: false, formConsent: true };
const now = new Date('2026-12-29T00:00:00Z');

describe('rule validation', () => {
  it('accepts a full rule and fills defaults', () => {
    const r = RuleInputSchema.parse({ name: 'Hot SEO', trigger: 'new_lead', actions: [{ type: 'create_task', title: 'Call {name}' }, { type: 'notify_admin', title: 'New SEO lead' }] });
    expect(r.enabled).toBe(true);
    expect(r.actions[0]).toMatchObject({ priority: 'MEDIUM', dueInDays: 1, assignTo: 'owner' });
  });
  it('rejects bad rules', () => {
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'new_lead', actions: [] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'payment_received', actions: [{ type: 'assign_lead', userIds: ['u1'] }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'customer_inactive', actions: [{ type: 'notify_admin', title: 't' }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'employee_reassignment', actions: [{ type: 'assign_lead', userIds: ['u1'] }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'new_lead', actions: [{ type: 'update_lead' }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'new_lead', actions: [{ type: 'send_template', name: 'Hello World' }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'nope', actions: [{ type: 'notify_admin', title: 't' }] }).success).toBe(false);
    expect(RuleInputSchema.safeParse({ name: 'x', trigger: 'new_lead', conditions: { hacker: 1 }, actions: [{ type: 'notify_admin', title: 't' }] }).success).toBe(false);
  });
});

describe('conditions', () => {
  it('passes when every condition holds', () => {
    expect(checkConditions({ services: ['seo'], statuses: ['NEW'], employee: 'active', response: 'customer_waiting', inactiveDays: 7, consent: 'gave_consent', payment: 'none' }, facts, now)).toEqual({ ok: true });
  });
  it('explains the first failing condition', () => {
    expect(checkConditions({ services: ['Branding'] }, facts, now)).toEqual({ ok: false, reason: 'service is SEO' });
    expect(checkConditions({ employee: 'active' }, { ...facts, ownerActive: null }, now)).toMatchObject({ reason: 'nobody is assigned' });
    expect(checkConditions({ response: 'no_reply' }, facts, now)).toMatchObject({ ok: false });
    expect(checkConditions({ response: 'never_messaged' }, { ...facts, lastMessageDirection: null }, now)).toEqual({ ok: true });
    expect(checkConditions({ inactiveDays: 10 }, facts, now)).toMatchObject({ reason: 'last contact was 9 day(s) ago' });
    expect(checkConditions({ payment: 'paid' }, facts, now)).toMatchObject({ ok: false });
    expect(checkConditions({ consent: 'not_opted_out' }, { ...facts, optedOut: true }, now)).toMatchObject({ reason: 'the customer sent STOP' });
    expect(checkConditions({ consent: 'gave_consent' }, { ...facts, optedOut: true }, now)).toMatchObject({ ok: false });
  });
});

describe('helpers', () => {
  it('fills placeholders', () => {
    expect(fill('Call {name} about {service} ({x})', { name: 'Asha', service: 'SEO' })).toBe('Call Asha about SEO ({x})');
    expect(fill('Hi {owner}', {})).toBe('Hi owner');
  });
  it('picks the active person with the fewest open leads', () => {
    expect(pickAssignee([{ id: 'a', active: true, openLeads: 5 }, { id: 'b', active: true, openLeads: 2 }, { id: 'c', active: false, openLeads: 0 }])).toBe('b');
    expect(pickAssignee([{ id: 'c', active: false, openLeads: 0 }])).toBe(null);
  });
  it('run status and safe retry', () => {
    const steps = [{ i: 0, type: 'create_task', status: 'done', message: '', at: '' }, { i: 1, type: 'send_template', status: 'failed', message: '', at: '' }] as any;
    expect(runStatus(steps)).toBe('failed');
    expect(stepsToRetry(steps)).toEqual([1]);
    expect(runStatus([{ ...steps[0], status: 'skipped' }])).toBe('skipped');
    expect(runStatus([steps[0]])).toBe('success');
  });
  it('describes rules', () => {
    expect(describeConditions({}, {})).toBe('Always');
    expect(describeConditions({ services: ['SEO'], consent: 'not_opted_out' }, { days: 14 })).toBe('no contact for 14 days · service: SEO · not opted out (no STOP)');
    expect(describeAction({ type: 'update_lead', status: 'CONTACTED', priority: 'HOT' } as any)).toBe('Update lead → contacted · hot priority');
  });
});

describe('leads with several services', () => {
  it('matches a rule when any of the lead services is chosen', () => {
    const now = new Date('2026-12-29T00:00:00Z');
    expect(checkConditions({ services: ['Logo Brandkit'] }, { ...facts, service: 'Website Development, Logo Brandkit' }, now).ok).toBe(true);
    expect(checkConditions({ services: ['ERP'] }, { ...facts, service: 'Website Development, Logo Brandkit' }, now).ok).toBe(false);
  });
});
