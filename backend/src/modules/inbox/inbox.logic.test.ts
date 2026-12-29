import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  normalizePhone, phoneKey, isWindowOpen, nextStatus, optCommand,
  verifyMetaSignature, parseWhatsAppValue, inboxScopeFor, canAssign,
} from './inbox.logic.js';

describe('phone numbers', () => {
  it('normalizes Indian numbers to 91XXXXXXXXXX', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizePhone('9876543210')).toBe('919876543210');
    expect(normalizePhone('09876543210')).toBe('919876543210');
    expect(normalizePhone('971501234567')).toBe('971501234567');
  });
  it('matches leads by the last 10 digits', () => {
    expect(phoneKey('+91 98765 43210')).toBe('9876543210');
    expect(phoneKey('919876543210')).toBe(phoneKey('09876543210'));
  });
});

describe('24-hour customer service window', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  it('is open within 24h of the last customer message', () => {
    expect(isWindowOpen(new Date('2026-12-28T12:30:00Z'), now)).toBe(true);
  });
  it('is closed after 24h or with no customer message', () => {
    expect(isWindowOpen(new Date('2026-12-28T11:59:00Z'), now)).toBe(false);
    expect(isWindowOpen(null, now)).toBe(false);
  });
});

describe('message status order', () => {
  it('never goes backwards', () => {
    expect(nextStatus('read', 'delivered')).toBe('read');
    expect(nextStatus('sent', 'delivered')).toBe('delivered');
    expect(nextStatus('queued', 'sent')).toBe('sent');
  });
  it('failed only replaces queued/sent', () => {
    expect(nextStatus('sent', 'failed')).toBe('failed');
    expect(nextStatus('delivered', 'failed')).toBe('delivered');
  });
});

describe('opt-out commands', () => {
  it('recognizes STOP and START as whole messages only', () => {
    expect(optCommand('stop')).toBe('STOP');
    expect(optCommand(' STOP. ')).toBe('STOP');
    expect(optCommand('Start')).toBe('START');
    expect(optCommand('please stop calling')).toBe(null);
  });
});

describe('Meta webhook signature', () => {
  const secret = 'test-app-secret';
  const body = JSON.stringify({ object: 'whatsapp_business_account' });
  const good = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  it('accepts a correct signature', () => {
    expect(verifyMetaSignature(Buffer.from(body), good, secret)).toBe(true);
  });
  it('rejects wrong, missing or short signatures without throwing', () => {
    expect(verifyMetaSignature(Buffer.from(body + ' '), good, secret)).toBe(false);
    expect(verifyMetaSignature(Buffer.from(body), undefined, secret)).toBe(false);
    expect(verifyMetaSignature(Buffer.from(body), 'sha256=abc', secret)).toBe(false);
  });
});

describe('WhatsApp webhook parsing', () => {
  it('reads text messages with the contact name', () => {
    const { messages } = parseWhatsAppValue({
      contacts: [{ wa_id: '919876543210', profile: { name: 'Rahul' } }],
      messages: [{ id: 'wamid.1', from: '919876543210', timestamp: '1767000000', type: 'text', text: { body: 'I need an e-commerce website' } }],
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ waMessageId: 'wamid.1', from: '919876543210', name: 'Rahul', body: 'I need an e-commerce website', kind: 'text' });
  });
  it('labels media and reads statuses with errors', () => {
    const { messages, statuses } = parseWhatsAppValue({
      messages: [{ id: 'wamid.2', from: '919876543210', type: 'image', image: { caption: 'logo' } }],
      statuses: [{ id: 'wamid.out', status: 'failed', timestamp: '1767000000', errors: [{ code: 131047, title: 'Re-engagement message' }] }],
    });
    expect(messages[0]).toMatchObject({ kind: 'media', body: '[image] logo' });
    expect(statuses[0]).toMatchObject({ waMessageId: 'wamid.out', status: 'failed', error: '131047 · Re-engagement message' });
  });
  it('ignores malformed entries', () => {
    expect(parseWhatsAppValue({ messages: [{ type: 'text' }], statuses: [{}] })).toEqual({ messages: [], statuses: [] });
    expect(parseWhatsAppValue(undefined)).toEqual({ messages: [], statuses: [] });
  });
});

describe('inbox access', () => {
  it('gives Admin/GM everything, Sales Head the team, BDE their own, others nothing', () => {
    expect(inboxScopeFor('ADMIN')).toBe('ALL');
    expect(inboxScopeFor('BDM')).toBe('ALL');
    expect(inboxScopeFor('SALES_HEAD')).toBe('TEAM');
    expect(inboxScopeFor('BDE')).toBe('OWN');
    expect(inboxScopeFor('WEB_DEVELOPER')).toBe('NONE');
    expect(canAssign('BDE')).toBe(false);
    expect(canAssign('BDM')).toBe(true);
  });
});
