import crypto from 'node:crypto';

/**
 * Integrations registry and pure rules (unit-tested in integrations.logic.test.ts).
 * Secrets live only in server environment variables; nothing here ever returns a secret value.
 */

export type IntegrationKey =
  | 'whatsapp' | 'website' | 'facebook_leads' | 'instagram' | 'gmail' | 'google_calendar' | 'google_drive' | 'razorpay' | 'google_analytics';

export interface IntegrationDef {
  key: IntegrationKey;
  name: string;
  description: string;
  features: string[];
  env: string[];               // required server variables (names only)
  optionalEnv?: string[];
  testable: boolean;
  /** Not built yet: needs a further step (and the owner's approval) before it can be connected. */
  pending?: string;
  docs: string;
}

export const INTEGRATIONS: IntegrationDef[] = [
  {
    key: 'whatsapp', name: 'WhatsApp Cloud API (Meta)', description: 'Official WhatsApp Business messaging for the AI & WhatsApp Inbox.',
    features: ['Receive and reply to WhatsApp messages', 'AI chatbot replies', 'Approved templates outside the 24-hour window', 'STOP / START opt-out', 'Sent, delivered, read and failed tracking', 'Signed webhooks (X-Hub-Signature-256)'],
    env: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'META_APP_SECRET', 'META_VERIFY_TOKEN'], optionalEnv: ['WHATSAPP_BUSINESS_ACCOUNT_ID'],
    testable: true, docs: 'https://developers.facebook.com/docs/whatsapp/cloud-api',
  },
  {
    key: 'website', name: 'Website enquiry forms', description: 'Enquiries from your website go straight into CRM leads.',
    features: ['Public enquiry endpoint with a form key', 'Duplicate check by phone and email', 'Spam protection (honeypot, rate limit, allowed websites)', 'Marketing consent recorded', 'Team notification'],
    env: [], testable: true, docs: '',
  },
  {
    key: 'facebook_leads', name: 'Facebook Lead Ads', description: 'Leads from Facebook and Instagram lead forms become CRM leads.',
    features: ['Leadgen webhook (signed)', 'Lead details fetched from the Graph API', 'Duplicate check', 'Activity on the lead'],
    env: ['META_APP_SECRET', 'META_VERIFY_TOKEN', 'META_PAGE_ACCESS_TOKEN'], optionalEnv: ['META_APP_ID'],
    testable: true, docs: 'https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving',
  },
  {
    key: 'instagram', name: 'Instagram business messaging', description: 'Instagram Direct messages in the team inbox.',
    features: ['Instagram DMs in the inbox', 'Same assignment and AI rules as WhatsApp'],
    env: ['META_PAGE_ACCESS_TOKEN'], testable: false,
    pending: 'Needs the inbox to support more than one channel (a small database change). Ask to build it.',
    docs: 'https://developers.facebook.com/docs/messenger-platform/instagram',
  },
  {
    key: 'gmail', name: 'Gmail', description: 'Send and log customer emails from the CRM.',
    features: ['Send email from the CRM', 'Log emails on the customer timeline'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], testable: false,
    pending: 'Needs Google sign-in (OAuth) with encrypted token storage (a database change), and Google verification for Gmail access.',
    docs: 'https://developers.google.com/gmail/api',
  },
  {
    key: 'google_calendar', name: 'Google Calendar', description: 'Appointments synced to Google Calendar.',
    features: ['Create calendar events for appointments', 'Updates and cancellations sync'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], testable: false,
    pending: 'Needs Google sign-in (OAuth) with encrypted token storage (a database change).',
    docs: 'https://developers.google.com/calendar/api',
  },
  {
    key: 'google_drive', name: 'Google Drive', description: 'Customer documents stored in Google Drive.',
    features: ['Upload customer documents to Drive', 'Open files from the CRM'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], testable: false,
    pending: 'Needs Google sign-in (OAuth) with encrypted token storage (a database change).',
    docs: 'https://developers.google.com/drive/api',
  },
  {
    key: 'razorpay', name: 'Razorpay', description: 'Payments received in Razorpay are recorded on the customer.',
    features: ['Signed payment webhooks (X-Razorpay-Signature)', 'Duplicate events ignored', 'Payment matched to the customer by phone or email', 'Accounts team notified'],
    env: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'], testable: true,
    docs: 'https://razorpay.com/docs/webhooks/',
  },
  {
    key: 'google_analytics', name: 'Google Analytics', description: 'Website visitors and enquiry sources in reports.',
    features: ['Website traffic summary', 'Enquiries by traffic source'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], testable: false,
    pending: 'Needs Google sign-in (OAuth) with encrypted token storage (a database change).',
    docs: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
  },
];

export const getDef = (key: string) => INTEGRATIONS.find((d) => d.key === key) ?? null;

export interface IntegrationState {
  enabled: boolean;              // Connect / Disconnect
  account: string | null;        // last tested account, e.g. "+91 98765 43210 · Creatif"
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastError: string | null;
  lastSyncAt: string | null;     // last event processed or data synced
}
export const EMPTY_STATE: IntegrationState = { enabled: true, account: null, lastTestAt: null, lastTestOk: null, lastError: null, lastSyncAt: null };

export type Status = 'connected' | 'needs_test' | 'error' | 'disconnected' | 'not_configured' | 'not_available';

/** One status word for the card. "connected" only after a successful real test. */
export function statusOf(def: IntegrationDef, missingEnv: string[], s: IntegrationState): Status {
  if (def.pending) return 'not_available';
  if (missingEnv.length) return 'not_configured';
  if (!s.enabled) return 'disconnected';
  if (s.lastTestOk === false) return 'error';
  if (s.lastTestOk === true) return 'connected';
  return 'needs_test';
}

/* ───────────── Razorpay ───────────── */

/** Razorpay webhook signature: hex HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyRazorpaySignature(rawBody: Buffer | string | undefined, signature: string | undefined, secret: string): boolean {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(signature.trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface RazorpayPayment { id: string; amount: number; currency: string; status: string; email: string | null; contact: string | null; method: string | null; description: string | null; notes: Record<string, string> }

/** Pull the payment out of a payment.* or payment_link.* / order.paid event. */
export function parseRazorpayEvent(body: any): { event: string; payment: RazorpayPayment | null } {
  const event = String(body?.event ?? '');
  const p = body?.payload?.payment?.entity;
  if (!p || typeof p !== 'object') return { event, payment: null };
  return {
    event,
    payment: {
      id: String(p.id ?? ''), amount: Number(p.amount ?? 0) / 100, currency: String(p.currency ?? 'INR'), status: String(p.status ?? ''),
      email: p.email ? String(p.email).toLowerCase() : null, contact: p.contact ? String(p.contact) : null,
      method: p.method ? String(p.method) : null, description: p.description ? String(p.description).slice(0, 200) : null,
      notes: p.notes && typeof p.notes === 'object' && !Array.isArray(p.notes) ? p.notes : {},
    },
  };
}

export const razorpayMode = (keyId: string | undefined) => (keyId?.startsWith('rzp_live_') ? 'Live mode' : keyId?.startsWith('rzp_test_') ? 'Test mode' : 'Unknown mode');

/* ───────────── Website enquiry form ───────────── */

export interface Enquiry { name: string; phone: string | null; email: string | null; company: string | null; service: string | null; message: string | null; consent: boolean; page: string | null }

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** Validate a public enquiry. Returns the enquiry, or an error message for the visitor. Honeypot hits return 'spam'. */
export function parseEnquiry(body: any): { ok: true; enquiry: Enquiry } | { ok: false; error: string; spam?: boolean } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid form' };
  if (clean(body.website, 200) || clean(body._gotcha, 200)) return { ok: false, error: 'spam', spam: true };
  const name = clean(body.name, 100);
  const phoneRaw = clean(body.phone, 30);
  const digits = phoneRaw.replace(/\D/g, '');
  const email = clean(body.email, 150).toLowerCase();
  if (name.length < 2) return { ok: false, error: 'Please enter your name' };
  if (!digits && !email) return { ok: false, error: 'Please enter your phone number or email' };
  if (digits && (digits.length < 8 || digits.length > 15)) return { ok: false, error: 'Please enter a valid phone number' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: 'Please enter a valid email' };
  const consent = body.consent === true || body.consent === 'true' || body.consent === 'on' || body.consent === '1';
  return {
    ok: true,
    enquiry: {
      name, phone: digits ? (phoneRaw.trim().startsWith('+') ? '+' : '') + digits : null, email: email || null,
      company: clean(body.company, 100) || null, service: clean(body.service, 80) || null,
      message: clean(body.message, 2000) || null, consent, page: clean(body.page, 300) || null,
    },
  };
}

/** Is this Origin/Referer one of the allowed websites? An empty list allows any site. */
export function originAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (!allowed.length) return true;
  if (!origin) return false;
  let host = '';
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return false; }
  return allowed.some((a) => {
    const d = a.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    return host === d || host === 'www.' + d || host.endsWith('.' + d);
  });
}

export function newFormKey(): string {
  return crypto.randomBytes(16).toString('hex');
}

/** Ready-to-paste HTML for a website. Contains only the public form key, never a secret. */
export function formSnippet(apiUrl: string, formKey: string, services: string[]): string {
  const url = `${apiUrl.replace(/\/$/, '')}/api/public/enquiry/${formKey}`;
  const opts = services.map((s) => `      <option>${s.replace(/[<>&"]/g, '')}</option>`).join('\n');
  return `<form id="creatif-enquiry">
  <input name="name" placeholder="Your name" required>
  <input name="phone" placeholder="WhatsApp number" required>
  <input name="email" type="email" placeholder="Email">
  <select name="service">
      <option value="">What do you need?</option>
${opts}
  </select>
  <textarea name="message" placeholder="Tell us about your project"></textarea>
  <label><input type="checkbox" name="consent" value="true"> I agree to receive updates on WhatsApp</label>
  <input name="website" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Send enquiry</button>
  <p id="creatif-enquiry-msg"></p>
</form>
<script>
document.getElementById('creatif-enquiry').addEventListener('submit', async function (e) {
  e.preventDefault();
  var f = e.target, msg = document.getElementById('creatif-enquiry-msg');
  var data = Object.fromEntries(new FormData(f)); data.page = location.href;
  msg.textContent = 'Sending...';
  try {
    var r = await fetch('${url}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    var j = await r.json();
    msg.textContent = r.ok ? 'Thank you! We will contact you soon.' : (j.message || 'Please try again.');
    if (r.ok) f.reset();
  } catch (err) { msg.textContent = 'Please try again.'; }
});
</script>`;
}

/* ───────────── Facebook Lead Ads ───────────── */

/** Meta's leadgen webhook carries only ids; the answers are fetched from the Graph API. */
export function leadgenIds(value: any): { leadgenId: string; formId: string | null; pageId: string | null; adId: string | null } | null {
  if (!value || typeof value !== 'object' || !value.leadgen_id) return null;
  return { leadgenId: String(value.leadgen_id), formId: value.form_id ? String(value.form_id) : null, pageId: value.page_id ? String(value.page_id) : null, adId: value.ad_id ? String(value.ad_id) : null };
}

/** Simple fixed-window rate limit, per key. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  allow(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) { this.hits.set(key, list); return false; }
    list.push(now); this.hits.set(key, list);
    if (this.hits.size > 5000) this.hits.clear();
    return true;
  }
}
