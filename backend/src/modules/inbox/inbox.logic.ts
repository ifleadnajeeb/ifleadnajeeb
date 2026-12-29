import crypto from 'node:crypto';

/**
 * Pure helpers for the WhatsApp Inbox. No database or env access here, so they are unit-tested
 * in inbox.logic.test.ts.
 */

export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Digits only, with India (91) added to a bare 10-digit number. "+91 98765-43210" → "919876543210". */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) return '91' + digits;
  return digits;
}

/** Last 10 digits, used to match CRM leads saved as "98765 43210", "+919876543210", "09876543210"… */
export function phoneKey(raw: string | null | undefined): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.slice(-10);
}

/** Meta lets a business send free text only within 24 hours of the customer's last message. */
export function isWindowOpen(lastInboundAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!lastInboundAt) return false;
  const t = new Date(lastInboundAt).getTime();
  return now.getTime() - t < SERVICE_WINDOW_MS;
}

export function windowClosesAt(lastInboundAt: Date | string | null | undefined): Date | null {
  if (!lastInboundAt) return null;
  return new Date(new Date(lastInboundAt).getTime() + SERVICE_WINDOW_MS);
}

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/**
 * Meta can deliver status webhooks out of order (read before delivered). Never move a message
 * backwards; "failed" always wins over queued/sent but not over delivered/read.
 */
export function nextStatus(current: string, incoming: string): string {
  if (incoming === 'failed') return current === 'delivered' || current === 'read' ? current : 'failed';
  if (current === 'failed') return incoming in STATUS_RANK && STATUS_RANK[incoming] >= 2 ? incoming : current;
  const a = STATUS_RANK[current] ?? -1;
  const b = STATUS_RANK[incoming] ?? -1;
  return b > a ? incoming : current;
}

export type OptCommand = 'STOP' | 'START' | null;

/** STOP / UNSUBSCRIBE opt out of marketing; START / SUBSCRIBE opt back in. Whole message only. */
export function optCommand(text: string | null | undefined): OptCommand {
  const t = String(text ?? '').trim().toUpperCase().replace(/[.!]+$/, '');
  if (['STOP', 'UNSUBSCRIBE', 'STOP ALL', 'OPT OUT', 'OPTOUT'].includes(t)) return 'STOP';
  if (['START', 'SUBSCRIBE', 'UNSTOP', 'OPT IN', 'OPTIN'].includes(t)) return 'START';
  return null;
}

/** Checks Meta's X-Hub-Signature-256 header ("sha256=<hex>") against the raw request body. */
export function verifyMetaSignature(rawBody: Buffer | string | undefined, header: string | undefined, appSecret: string): boolean {
  if (!rawBody || !header || !header.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface InboundMessage {
  waMessageId: string;
  from: string;
  name: string | null;
  timestamp: Date;
  kind: 'text' | 'media';
  body: string;
}

export interface StatusUpdate {
  waMessageId: string;
  status: string;
  timestamp: Date;
  error: string | null;
}

/** Turns one WhatsApp webhook "value" object into inbound messages and status updates. */
export function parseWhatsAppValue(value: any): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const names = new Map<string, string>();
  for (const c of value?.contacts ?? []) {
    if (c?.wa_id) names.set(String(c.wa_id), c?.profile?.name ?? null);
  }
  const messages: InboundMessage[] = [];
  for (const m of value?.messages ?? []) {
    if (!m?.id || !m?.from) continue;
    const from = normalizePhone(m.from);
    const ts = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
    let body = '';
    let kind: 'text' | 'media' = 'text';
    switch (m.type) {
      case 'text': body = m.text?.body ?? ''; break;
      case 'button': body = m.button?.text ?? m.button?.payload ?? ''; break;
      case 'interactive':
        body = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '[interactive reply]';
        break;
      case 'image': case 'video': case 'audio': case 'document': case 'sticker': {
        kind = 'media';
        const media = m[m.type] ?? {};
        body = `[${m.type}]` + (media.caption ? ' ' + media.caption : media.filename ? ' ' + media.filename : '');
        break;
      }
      case 'location': {
        kind = 'media';
        const l = m.location ?? {};
        body = `[location] ${l.name ?? ''} ${l.latitude ?? ''},${l.longitude ?? ''}`.replace(/\s+/g, ' ').trim();
        break;
      }
      case 'reaction': body = `[reaction] ${m.reaction?.emoji ?? ''}`.trim(); break;
      default: body = `[${m.type ?? 'unsupported'} message]`;
    }
    messages.push({ waMessageId: String(m.id), from, name: names.get(String(m.from)) ?? null, timestamp: ts, kind, body });
  }
  const statuses: StatusUpdate[] = [];
  for (const s of value?.statuses ?? []) {
    if (!s?.id || !s?.status) continue;
    const err = Array.isArray(s.errors) && s.errors[0]
      ? [s.errors[0].code, s.errors[0].title, s.errors[0].error_data?.details].filter(Boolean).join(' · ')
      : null;
    statuses.push({
      waMessageId: String(s.id),
      status: String(s.status),
      timestamp: s.timestamp ? new Date(Number(s.timestamp) * 1000) : new Date(),
      error: err,
    });
  }
  return { messages, statuses };
}

/** Who sees which conversations. GM is the BDM role. */
export type InboxScope = 'ALL' | 'TEAM' | 'OWN' | 'NONE';
export function inboxScopeFor(role: string): InboxScope {
  if (['ADMIN', 'BDM', 'CEO'].includes(role)) return 'ALL';
  if (role === 'SALES_HEAD') return 'TEAM';
  if (role === 'BDE') return 'OWN';
  return 'NONE';
}

/** Admin, GM and Sales Head can assign/transfer; BDE can only pick up an unassigned chat for themselves. */
export function canAssign(role: string): boolean {
  return ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD'].includes(role);
}
