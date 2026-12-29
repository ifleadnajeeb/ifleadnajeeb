import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  INTEGRATIONS, statusOf, EMPTY_STATE, verifyRazorpaySignature, parseRazorpayEvent, razorpayMode,
  parseEnquiry, originAllowed, formSnippet, leadgenIds, RateLimiter, getDef,
} from './integrations.logic.js';

describe('registry and status', () => {
  it('lists all nine integrations', () => {
    expect(INTEGRATIONS.map((i) => i.key)).toEqual(['whatsapp', 'website', 'facebook_leads', 'instagram', 'gmail', 'google_calendar', 'google_drive', 'razorpay', 'google_analytics']);
  });
  it('is "connected" only after a successful test', () => {
    const wa = getDef('whatsapp')!;
    expect(statusOf(wa, ['WHATSAPP_TOKEN'], EMPTY_STATE)).toBe('not_configured');
    expect(statusOf(wa, [], EMPTY_STATE)).toBe('needs_test');
    expect(statusOf(wa, [], { ...EMPTY_STATE, lastTestOk: true })).toBe('connected');
    expect(statusOf(wa, [], { ...EMPTY_STATE, lastTestOk: false })).toBe('error');
    expect(statusOf(wa, [], { ...EMPTY_STATE, lastTestOk: true, enabled: false })).toBe('disconnected');
    expect(statusOf(getDef('gmail')!, [], { ...EMPTY_STATE, lastTestOk: true })).toBe('not_available');
  });
});

describe('razorpay', () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', amount: 150000, currency: 'INR', status: 'captured', email: 'A@B.com', contact: '+919876543210', notes: { lead: 'x' } } } } });
  const sig = crypto.createHmac('sha256', 'whsec').update(body).digest('hex');
  it('verifies the signature on the raw body', () => {
    expect(verifyRazorpaySignature(Buffer.from(body), sig, 'whsec')).toBe(true);
    expect(verifyRazorpaySignature(Buffer.from(body + ' '), sig, 'whsec')).toBe(false);
    expect(verifyRazorpaySignature(Buffer.from(body), 'abc', 'whsec')).toBe(false);
    expect(verifyRazorpaySignature(Buffer.from(body), undefined, 'whsec')).toBe(false);
  });
  it('parses the payment in rupees', () => {
    const r = parseRazorpayEvent(JSON.parse(body));
    expect(r.event).toBe('payment.captured');
    expect(r.payment).toMatchObject({ id: 'pay_1', amount: 1500, email: 'a@b.com', contact: '+919876543210' });
    expect(parseRazorpayEvent({ event: 'refund.created' }).payment).toBe(null);
  });
  it('mode from key id', () => {
    expect(razorpayMode('rzp_live_x')).toBe('Live mode');
    expect(razorpayMode('rzp_test_x')).toBe('Test mode');
  });
});

describe('website enquiry', () => {
  it('accepts a good enquiry and normalises it', () => {
    const r = parseEnquiry({ name: ' Asha ', phone: '+91 98765-43210', email: 'ASHA@X.IN', service: 'SEO', consent: 'on' });
    expect(r).toMatchObject({ ok: true, enquiry: { name: 'Asha', phone: '+919876543210', email: 'asha@x.in', consent: true } });
  });
  it('rejects bad input and flags the honeypot', () => {
    expect(parseEnquiry({ name: 'A', phone: '9876543210' })).toMatchObject({ ok: false });
    expect(parseEnquiry({ name: 'Asha' })).toMatchObject({ ok: false, error: /phone number or email/ });
    expect(parseEnquiry({ name: 'Asha', phone: '123' })).toMatchObject({ ok: false });
    expect(parseEnquiry({ name: 'Asha', email: 'nope' })).toMatchObject({ ok: false });
    expect(parseEnquiry({ name: 'Asha', phone: '9876543210', website: 'http://spam' })).toMatchObject({ ok: false, spam: true });
  });
  it('checks allowed websites', () => {
    expect(originAllowed('https://www.creatif.in', ['creatif.in'])).toBe(true);
    expect(originAllowed('https://shop.creatif.in', ['https://creatif.in/'])).toBe(true);
    expect(originAllowed('https://evil-creatif.in', ['creatif.in'])).toBe(false);
    expect(originAllowed(undefined, ['creatif.in'])).toBe(false);
    expect(originAllowed(undefined, [])).toBe(true);
  });
  it('snippet has the public key only', () => {
    const s = formSnippet('https://api.x.com/', 'abc123', ['SEO <b>']);
    expect(s).toContain('https://api.x.com/api/public/enquiry/abc123');
    expect(s).toContain('<option>SEO b</option>');
  });
});

describe('lead ads and rate limit', () => {
  it('reads leadgen ids', () => {
    expect(leadgenIds({ leadgen_id: 123, form_id: 9, page_id: 5 })).toEqual({ leadgenId: '123', formId: '9', pageId: '5', adId: null });
    expect(leadgenIds({ field_data: [] })).toBe(null);
  });
  it('limits per key', () => {
    const r = new RateLimiter(2, 1000);
    expect([r.allow('a', 0), r.allow('a', 1), r.allow('a', 2), r.allow('b', 2), r.allow('a', 1500)]).toEqual([true, true, false, true, true]);
  });
});
