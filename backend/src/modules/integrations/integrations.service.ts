import { emit as automationEmit } from '../automation/automation.engine.js';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { findCrmRecord } from '../inbox/inbox.service.js';
import { phoneKey } from '../inbox/inbox.logic.js';
import { metaService } from '../meta/meta.service.js';
import { getChatbotSettings } from '../chatbot/chatbot.service.js';
import {
  INTEGRATIONS, IntegrationKey, getDef, statusOf, newFormKey, formSnippet, parseEnquiry, originAllowed,
  verifyRazorpaySignature, parseRazorpayEvent, razorpayMode, leadgenIds, RateLimiter,
} from './integrations.logic.js';
import { getSettings, saveSettings, recordTest, logEvent, seenEvent, getState, getLogs, missingEnv, IntegrationSettings } from './integrations.store.js';

const api = () => env.API_URL.replace(/\/$/, '');
const graph = (path: string) => `${env.WHATSAPP_API_BASE.replace(/\/$/, '')}/${env.WHATSAPP_API_VERSION}/${path}`;
const SALES_ROLES = ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'];

function adminOnly(actor: AuthUser) {
  if (actor.role !== 'ADMIN') throw new ForbiddenError('Integrations are for Admin only');
}
function defOrThrow(key: string) {
  const d = getDef(key);
  if (!d) throw new NotFoundError('Integration not found');
  return d;
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (e: any) {
    return { ok: false, status: 0, data: { error: { message: 'Could not reach the service: ' + (e?.cause?.code || e?.message || 'network error') } } };
  }
}
const apiError = (r: { status: number; data: any }) =>
  r.data?.error?.error_user_msg || r.data?.error?.message || r.data?.error?.description || r.data?.message || `HTTP ${r.status}`;

async function admins(organizationId: string) {
  return prisma.user.findMany({ where: { organizationId, status: 'ACTIVE', role: { name: 'ADMIN' as any } }, select: { id: true }, orderBy: { createdAt: 'asc' } });
}
async function notify(organizationId: string, userIds: (string | null | undefined)[], type: string, title: string, body: string, data: Record<string, unknown>) {
  const ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return;
  await prisma.notification.createMany({ data: ids.map((userId) => ({ organizationId, userId, type, title, body, data: data as any })) }).catch(() => undefined);
}

/** The person new leads from a form go to: the configured owner if still active, else the first Admin. */
async function leadOwner(organizationId: string, ownerId: string | null | undefined) {
  if (ownerId) {
    const u = await prisma.user.findFirst({ where: { id: ownerId, organizationId, status: 'ACTIVE' }, select: { id: true } });
    if (u) return u.id;
  }
  return (await admins(organizationId))[0]?.id ?? null;
}

/* ───────────── Tests (real calls to each official API) ───────────── */

type TestResult = { ok: boolean; account: string | null; error: string | null; detail?: Record<string, unknown> };

async function testWhatsApp(): Promise<TestResult> {
  const r = await fetchJson(graph(`${env.WHATSAPP_PHONE_ID}?fields=display_phone_number,verified_name,quality_rating`), { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
  if (!r.ok) return { ok: false, account: null, error: apiError(r) };
  const account = [r.data.verified_name, r.data.display_phone_number].filter(Boolean).join(' · ') || null;
  const detail: Record<string, unknown> = { quality: r.data.quality_rating ?? null };
  if (env.WHATSAPP_BUSINESS_ACCOUNT_ID) {
    const t = await fetchJson(graph(`${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates?fields=name,status,language&limit=200`), { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
    if (t.ok && Array.isArray(t.data.data)) detail.approvedTemplates = t.data.data.filter((x: any) => x.status === 'APPROVED').length;
    else detail.templatesError = apiError(t);
  }
  return { ok: true, account, error: null, detail };
}

async function testWebsite(s: IntegrationSettings): Promise<TestResult> {
  if (!s.formKey) return { ok: false, account: null, error: 'No form key yet. Press Connect.' };
  const r = await fetchJson(`${api()}/api/public/enquiry/${s.formKey}/ping`);
  if (!r.ok || r.data?.ok !== true) return { ok: false, account: null, error: `The enquiry address ${api()} is not reachable (${apiError(r)}). Check API_URL on the server.` };
  return { ok: true, account: s.allowedSites?.length ? s.allowedSites.join(', ') : 'Any website', error: null };
}

async function testFacebook(): Promise<TestResult> {
  const token = encodeURIComponent(env.META_PAGE_ACCESS_TOKEN!);
  const me = await fetchJson(graph(`me?fields=id,name&access_token=${token}`));
  if (!me.ok) return { ok: false, account: null, error: apiError(me) };
  const subs = await fetchJson(graph(`${me.data.id}/subscribed_apps?access_token=${token}`));
  const fields: string[] = subs.ok && Array.isArray(subs.data.data) ? subs.data.data.flatMap((a: any) => a.subscribed_fields ?? []) : [];
  if (!fields.includes('leadgen')) {
    return { ok: false, account: me.data.name ?? null, error: subs.ok ? 'The Facebook Page is not subscribed to lead events (leadgen). Subscribe your app to the Page in Meta for Developers.' : apiError(subs) };
  }
  return { ok: true, account: me.data.name ?? null, error: null };
}

async function testRazorpay(): Promise<TestResult> {
  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const r = await fetchJson(`${env.RAZORPAY_API_BASE.replace(/\/$/, '')}/v1/payments?count=1`, { headers: { Authorization: `Basic ${auth}` } });
  if (!r.ok) return { ok: false, account: null, error: apiError(r) };
  const id = env.RAZORPAY_KEY_ID!;
  return { ok: true, account: `${razorpayMode(id)} · ${id.slice(0, 13)}…`, error: null };
}

/* ───────────── Card details ───────────── */

async function extra(organizationId: string, key: IntegrationKey, s: IntegrationSettings) {
  const since = new Date(Date.now() - 30 * 86400e3);
  if (key === 'whatsapp') {
    const [byStatus, optedOut, conversations, last] = await Promise.all([
      prisma.waMessage.groupBy({ by: ['status'], where: { organizationId, direction: 'OUT', createdAt: { gte: since } }, _count: { _all: true } }),
      prisma.waConversation.count({ where: { organizationId, optedOut: true } }),
      prisma.waConversation.count({ where: { organizationId } }),
      prisma.waMessage.findFirst({ where: { organizationId, direction: { in: ['IN', 'OUT'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    const c = (st: string) => byStatus.find((b) => b.status === st)?._count._all ?? 0;
    return {
      webhookUrl: `${api()}/api/meta/webhook`,
      lastSyncAt: last?.createdAt.toISOString() ?? null,
      stats: [
        { label: 'Conversations', value: conversations },
        { label: 'Sent (30 days)', value: c('sent') + c('delivered') + c('read') },
        { label: 'Delivered', value: c('delivered') + c('read') },
        { label: 'Read', value: c('read') },
        { label: 'Failed', value: c('failed') },
        { label: 'Opted out (STOP)', value: optedOut },
      ],
    };
  }
  if (key === 'website') {
    const services = (await getChatbotSettings(organizationId)).services?.map((x: any) => x.name).filter(Boolean) ?? [];
    const leads = await prisma.lead.count({ where: { organizationId, source: 'website', createdAt: { gte: since } } });
    return {
      endpoint: s.formKey ? `${api()}/api/public/enquiry/${s.formKey}` : null,
      snippet: s.formKey ? formSnippet(api(), s.formKey, services) : null,
      allowedSites: s.allowedSites ?? [], ownerId: s.ownerId ?? null,
      stats: [{ label: 'Website leads (30 days)', value: leads }],
    };
  }
  if (key === 'facebook_leads') {
    const leads = await prisma.lead.count({ where: { organizationId, source: { in: ['facebook', 'instagram'] }, createdAt: { gte: since } } });
    return { webhookUrl: `${api()}/api/meta/webhook`, ownerId: s.ownerId ?? null, stats: [{ label: 'Lead Ads leads (30 days)', value: leads }] };
  }
  if (key === 'razorpay') {
    const [count, sum] = await Promise.all([
      prisma.payment.count({ where: { organizationId, method: { startsWith: 'razorpay' }, createdAt: { gte: since } } }),
      prisma.payment.aggregate({ where: { organizationId, method: { startsWith: 'razorpay' }, status: 'PAID', createdAt: { gte: since } }, _sum: { amount: true } }),
    ]);
    return {
      webhookUrl: `${api()}/api/integrations/razorpay/webhook`,
      events: ['payment.captured', 'payment.failed'],
      stats: [{ label: 'Payments recorded (30 days)', value: count }, { label: 'Amount (30 days)', value: '₹' + Number(sum._sum.amount ?? 0).toLocaleString('en-IN') }],
    };
  }
  return {};
}

async function card(organizationId: string, key: IntegrationKey) {
  const def = getDef(key)!;
  const [s, state] = await Promise.all([getSettings(key), getState(key)]);
  const missing = def.pending ? [] : missingEnv(key);
  return {
    key, name: def.name, description: def.description, features: def.features, docs: def.docs, pending: def.pending ?? null,
    testable: def.testable, requiredEnv: def.env, optionalEnv: def.optionalEnv ?? [], missingEnv: missing,
    status: statusOf(def, missing, state), ...state,
    ...(await extra(organizationId, key, s)),
  };
}

/* ───────────── Public handlers ───────────── */

const ipLimiter = new RateLimiter(8, 10 * 60 * 1000);
const formLimiter = new RateLimiter(300, 60 * 60 * 1000);

export const integrationsService = {
  async list(actor: AuthUser) {
    adminOnly(actor);
    const cards = [];
    for (const d of INTEGRATIONS) cards.push(await card(actor.organizationId, d.key));
    const owners = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, status: 'ACTIVE', role: { name: { in: SALES_ROLES as any } } },
      select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' },
    });
    return { integrations: cards, owners: owners.map((o) => ({ id: o.id, name: o.name, role: o.role?.name ?? '' })) };
  },

  async logs(actor: AuthUser, key: string) {
    adminOnly(actor);
    defOrThrow(key);
    return getLogs(key as IntegrationKey, 100);
  },

  async test(actor: AuthUser, key: string) {
    adminOnly(actor);
    const def = defOrThrow(key);
    if (def.pending) throw new AppError(409, 'NOT_AVAILABLE', def.pending);
    const missing = missingEnv(def.key);
    if (missing.length) throw new AppError(409, 'NOT_CONFIGURED', `Add ${missing.join(', ')} in the Render Environment first.`);
    const s = await getSettings(def.key);
    const r = def.key === 'whatsapp' ? await testWhatsApp()
      : def.key === 'website' ? await testWebsite(s)
      : def.key === 'facebook_leads' ? await testFacebook()
      : await testRazorpay();
    await recordTest(def.key, actor.id, r.ok, r.account, r.error, r.detail);
    return { result: r, integration: await card(actor.organizationId, def.key) };
  },

  async connect(actor: AuthUser, key: string) {
    adminOnly(actor);
    const def = defOrThrow(key);
    if (def.pending) throw new AppError(409, 'NOT_AVAILABLE', def.pending);
    const missing = missingEnv(def.key);
    if (missing.length) throw new AppError(409, 'NOT_CONFIGURED', `Add ${missing.join(', ')} in the Render Environment first.`);
    const s = await getSettings(def.key);
    await saveSettings(def.key, { ...s, enabled: true, formKey: def.key === 'website' ? s.formKey || newFormKey() : s.formKey }, actor.id, `Connected by ${actor.name ?? 'Admin'}`);
    return this.test(actor, key);
  },

  async disconnect(actor: AuthUser, key: string) {
    adminOnly(actor);
    const def = defOrThrow(key);
    const s = await getSettings(def.key);
    await saveSettings(def.key, { ...s, enabled: false }, actor.id, `Disconnected by ${actor.name ?? 'Admin'}`);
    return card(actor.organizationId, def.key);
  },

  async configure(actor: AuthUser, key: string, body: { allowedSites?: string[]; ownerId?: string | null; regenerateKey?: boolean }) {
    adminOnly(actor);
    const def = defOrThrow(key);
    if (!['website', 'facebook_leads'].includes(def.key)) throw new ValidationError('This integration has nothing to configure here');
    const s = await getSettings(def.key);
    const next: IntegrationSettings = { ...s };
    const changes: string[] = [];
    if (body.ownerId !== undefined) {
      if (body.ownerId) {
        const u = await prisma.user.findFirst({ where: { id: body.ownerId, organizationId: actor.organizationId, status: 'ACTIVE', role: { name: { in: SALES_ROLES as any } } }, select: { name: true } });
        if (!u) throw new ValidationError('Choose an active sales user');
        changes.push(`new leads go to ${u.name}`);
      } else changes.push('new leads go to an Admin');
      next.ownerId = body.ownerId || null;
    }
    if (def.key === 'website' && body.allowedSites) {
      const sites = [...new Set(body.allowedSites.map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean))];
      if (sites.some((x) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(x))) throw new ValidationError('Enter websites like creatifgroup.com');
      next.allowedSites = sites;
      changes.push(sites.length ? `allowed websites: ${sites.join(', ')}` : 'any website allowed');
    }
    if (def.key === 'website' && body.regenerateKey) { next.formKey = newFormKey(); changes.push('form key changed (old form code stops working)'); }
    await saveSettings(def.key, next, actor.id, `Configured by ${actor.name ?? 'Admin'}: ${changes.join('; ') || 'no change'}`);
    return card(actor.organizationId, def.key);
  },

  /* ── Website enquiry (public, no login) ── */
  async ping(formKey: string) {
    const s = await getSettings('website');
    if (!s.formKey || s.formKey !== formKey) throw new NotFoundError('Form not found');
    return { ok: true, enabled: s.enabled };
  },

  async enquiry(formKey: string, body: any, meta: { ip: string; origin?: string; userAgent?: string }) {
    const s = await getSettings('website');
    if (!s.formKey || s.formKey !== formKey) throw new NotFoundError('Form not found');
    if (!s.enabled) throw new AppError(403, 'FORM_OFF', 'This form is not accepting enquiries right now. Please contact us on WhatsApp.');
    if (!originAllowed(meta.origin, s.allowedSites ?? [])) {
      await logEvent('website', 'Enquiry rejected', false, { error: `website not allowed (${meta.origin ?? 'no origin'})` });
      throw new ForbiddenError('This website is not allowed to send enquiries');
    }
    if (!ipLimiter.allow(meta.ip) || !formLimiter.allow(formKey)) throw new AppError(429, 'TOO_MANY', 'Too many enquiries. Please try again later.');
    const p = parseEnquiry(body);
    if ('error' in p) {
      if (p.spam) { await logEvent('website', 'Spam blocked', true, { summary: 'hidden field filled' }); return { ok: true }; }
      throw new ValidationError(p.error);
    }
    const e = (p as { enquiry: import('./integrations.logic.js').Enquiry }).enquiry;
    const org = await prisma.organization.findFirst({ select: { id: true } });
    if (!org) throw new AppError(503, 'NO_ORG', 'Not ready');
    const adminId = (await admins(org.id))[0]?.id;
    if (!adminId) throw new AppError(503, 'NO_ADMIN', 'Not ready');

    // Existing lead (same phone, or same email) gets the enquiry added; no duplicate record.
    let existing = e.phone ? (await findCrmRecord(org.id, e.phone)).lead : null;
    if (!existing && e.email) {
      existing = await prisma.lead.findFirst({ where: { organizationId: org.id, email: { equals: e.email, mode: 'insensitive' } }, orderBy: { updatedAt: 'desc' }, select: { id: true, phone: true, assignedToId: true, customerId: true, service: true, name: true } });
    }
    const consentText = e.consent ? 'Yes' : 'No';
    const detail = [e.service && `Service: ${e.service}`, e.company && `Company: ${e.company}`, e.message && `Message: ${e.message}`, `Marketing consent: ${consentText}`, e.page && `Page: ${e.page}`].filter(Boolean).join('\n');
    const metadata = { channel: 'website', consent: e.consent, consentAt: new Date().toISOString(), page: e.page, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 200) ?? null };

    let leadId: string; let ownerId: string | null; let duplicate = false;
    if (existing) {
      duplicate = true; leadId = existing.id; ownerId = existing.assignedToId;
      if (!existing.service && e.service) await prisma.lead.update({ where: { id: existing.id }, data: { service: e.service } });
    } else {
      ownerId = await leadOwner(org.id, s.ownerId);
      const lead = await prisma.lead.create({
        data: {
          organizationId: org.id, name: e.name, phone: e.phone, email: e.email, company: e.company, service: e.service,
          notes: e.message, source: 'website', status: 'NEW', priority: 'MEDIUM', assignedToId: ownerId, createdById: adminId,
        },
      });
      leadId = lead.id;
      automationEmit({ organizationId: org.id, trigger: 'new_lead', key: lead.id, leadId: lead.id, label: lead.name });
    }
    await prisma.activity.create({
      data: { organizationId: org.id, type: 'website.enquiry', title: duplicate ? 'New website enquiry (existing lead)' : 'Lead captured from website form', body: detail, metadata: metadata as any, userId: ownerId ?? adminId, leadId },
    });
    await notify(org.id, ownerId ? [ownerId] : (await admins(org.id)).map((a) => a.id), 'website_enquiry',
      duplicate ? `Website enquiry again: ${e.name}` : `New website enquiry: ${e.name}`, [e.service, e.phone ?? e.email].filter(Boolean).join(' · '), { leadId });
    await logEvent('website', 'Enquiry received', true, { summary: `${e.name}${e.service ? ' · ' + e.service : ''}${duplicate ? ' · added to existing lead' : ' · new lead'}`, leadId });
    return { ok: true };
  },

  /* ── Facebook Lead Ads: the webhook carries only ids; fetch the answers from the Graph API ── */
  async leadgen(organizationId: string, value: any, source: 'facebook' | 'instagram') {
    const ids = leadgenIds(value);
    if (!ids) return false; // not a leadgen change: caller keeps the old behaviour
    const s = await getSettings('facebook_leads');
    if (!s.enabled) { await logEvent('facebook_leads', 'Lead ignored', true, { summary: 'integration is disconnected' }, ids.leadgenId); return true; }
    if (await seenEvent('facebook_leads', ids.leadgenId)) return true; // Meta retries webhooks
    if (!env.META_PAGE_ACCESS_TOKEN) { await logEvent('facebook_leads', 'Lead not imported', false, { error: 'META_PAGE_ACCESS_TOKEN is not set' }); return true; }
    const r = await fetchJson(graph(`${ids.leadgenId}?fields=field_data,created_time,form_id,ad_id,platform&access_token=${encodeURIComponent(env.META_PAGE_ACCESS_TOKEN)}`));
    if (!r.ok) { await logEvent('facebook_leads', 'Lead not imported', false, { error: apiError(r), leadgenId: ids.leadgenId }); return true; }
    const src = r.data.platform === 'ig' ? 'instagram' : source;
    try {
      const out = await metaService.receiveLead(organizationId, r.data, src, await leadOwner(organizationId, s.ownerId));
      const name = (r.data.field_data ?? []).find((f: any) => /name/i.test(f.name))?.values?.[0] ?? 'Lead';
      await logEvent('facebook_leads', 'Lead received', true, { summary: `${name} · ${src}${out.created ? ' · new lead' : ' · already in CRM'}`, leadId: out.leadId, formId: ids.formId }, ids.leadgenId);
    } catch (e: any) {
      await logEvent('facebook_leads', 'Lead not imported', false, { error: e?.message ?? 'failed', leadgenId: ids.leadgenId });
    }
    return true;
  },

  /* ── Razorpay webhook ── */
  async razorpay(rawBody: Buffer | undefined, signature: string | undefined, eventId: string | undefined, body: any) {
    if (!env.RAZORPAY_WEBHOOK_SECRET) throw new AppError(503, 'NOT_CONFIGURED', 'Razorpay is not configured');
    if (!verifyRazorpaySignature(rawBody, signature, env.RAZORPAY_WEBHOOK_SECRET)) {
      await logEvent('razorpay', 'Webhook rejected', false, { error: 'invalid signature' });
      throw new AppError(401, 'BAD_SIGNATURE', 'Invalid signature');
    }
    const { event, payment } = parseRazorpayEvent(body);
    const ref = eventId || (payment ? `${event}:${payment.id}` : undefined);
    if (ref && (await seenEvent('razorpay', ref))) return { duplicate: true };
    const s = await getSettings('razorpay');
    if (!s.enabled) { await logEvent('razorpay', event || 'event', true, { summary: 'ignored: integration is disconnected' }, ref); return { ignored: true }; }
    const org = await prisma.organization.findFirst({ select: { id: true } });
    if (!org || !payment) { await logEvent('razorpay', event || 'event', true, { summary: 'no payment in event' }, ref); return { ok: true }; }
    const amount = `₹${payment.amount.toLocaleString('en-IN')}`;

    if (event === 'payment.failed') {
      await logEvent('razorpay', 'Payment failed', true, { summary: `${amount} · ${payment.contact ?? payment.email ?? payment.id}` }, ref);
      return { ok: true };
    }
    if (event !== 'payment.captured') { await logEvent('razorpay', event, true, { summary: payment.id }, ref); return { ok: true }; }

    const already = await prisma.payment.findFirst({ where: { organizationId: org.id, transactionId: payment.id }, select: { id: true } });
    if (already) { await logEvent('razorpay', 'Payment received', true, { summary: `${amount} · already recorded` }, ref); return { duplicate: true }; }

    // Match the customer: notes.customer_id, then phone, then email.
    let customer: { id: string; name: string; ownerId: string | null } | null = null;
    const noteId = payment.notes.customer_id || payment.notes.customerId;
    if (noteId) customer = await prisma.customer.findFirst({ where: { id: String(noteId), organizationId: org.id }, select: { id: true, name: true, ownerId: true } });
    if (!customer && payment.contact) {
      const c = (await findCrmRecord(org.id, payment.contact)).customer;
      if (c && phoneKey(c.phone).length === 10) customer = { id: c.id, name: c.name, ownerId: c.ownerId };
    }
    if (!customer && payment.email) customer = await prisma.customer.findFirst({ where: { organizationId: org.id, email: { equals: payment.email, mode: 'insensitive' } }, select: { id: true, name: true, ownerId: true } });

    const adminIds = (await admins(org.id)).map((a) => a.id);
    if (!customer) {
      await notify(org.id, adminIds, 'razorpay_payment', `Razorpay payment not matched: ${amount}`, `${payment.contact ?? ''} ${payment.email ?? ''} · ${payment.id}`.trim(), { paymentId: payment.id });
      await logEvent('razorpay', 'Payment received', true, { summary: `${amount} · not matched to a customer (${payment.contact ?? payment.email ?? 'no contact'})`, unmatched: true, paymentId: payment.id }, ref);
      return { ok: true, matched: false };
    }
    await prisma.payment.create({
      data: {
        organizationId: org.id, customerId: customer.id, amount: payment.amount, status: 'PAID',
        method: `razorpay${payment.method ? '/' + payment.method : ''}`, transactionId: payment.id, notes: payment.description, paidAt: new Date(),
      },
    });
    await prisma.activity.create({
      data: {
        organizationId: org.id, type: 'payment.razorpay', title: `Payment received on Razorpay: ${amount}`,
        body: [payment.method && `Method: ${payment.method}`, `Payment ID: ${payment.id}`, payment.description].filter(Boolean).join('\n'),
        metadata: { paymentId: payment.id, amount: payment.amount, currency: payment.currency } as any,
        userId: customer.ownerId ?? adminIds[0], customerId: customer.id,
      },
    });
    automationEmit({ organizationId: org.id, trigger: 'payment_received', key: `razorpay:${payment.id}`, customerId: customer.id, paymentStatus: 'paid', label: `${customer.name} · ${amount}` });
    await notify(org.id, [customer.ownerId, ...adminIds], 'razorpay_payment', `Payment received: ${amount}`, `${customer.name} · Razorpay ${payment.id}`, { customerId: customer.id });
    await logEvent('razorpay', 'Payment received', true, { summary: `${amount} · ${customer.name}`, customerId: customer.id, paymentId: payment.id }, ref);
    return { ok: true, matched: true };
  },
};
