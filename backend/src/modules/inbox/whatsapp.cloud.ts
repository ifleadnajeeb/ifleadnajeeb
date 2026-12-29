import { env } from '../../config/env.js';
import { getSettings, isEnabledCached } from '../integrations/integrations.store.js';

/**
 * Official Meta WhatsApp Cloud API client. The token is read only here on the server and never
 * sent to the browser. Without WHATSAPP_TOKEN and WHATSAPP_PHONE_ID, sending is refused with a
 * clear "not connected" error instead of pretending to send.
 */
export function whatsappConfigured(): boolean {
  return Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID);
}

export function whatsappStatus() {
  return {
    connected: whatsappConfigured() && isEnabledCached('whatsapp'),
    disconnected: !isEnabledCached('whatsapp'),
    phoneNumberIdSet: Boolean(env.WHATSAPP_PHONE_ID),
    tokenSet: Boolean(env.WHATSAPP_TOKEN),
    appSecretSet: Boolean(env.META_APP_SECRET),
    verifyTokenSet: Boolean(env.META_VERIFY_TOKEN),
    apiVersion: env.WHATSAPP_API_VERSION,
  };
}

export class WhatsAppSendError extends Error {
  constructor(message: string, public code?: number | string) { super(message); }
}

async function post(payload: Record<string, unknown>): Promise<string> {
  if (!whatsappConfigured()) {
    throw new WhatsAppSendError('WhatsApp is not connected. Add WHATSAPP_TOKEN and WHATSAPP_PHONE_ID on the server.', 'NOT_CONNECTED');
  }
  if (!(await getSettings('whatsapp')).enabled) {
    throw new WhatsAppSendError('WhatsApp is disconnected in Configuration → Integrations.', 'DISCONNECTED');
  }
  const url = `${env.WHATSAPP_API_BASE.replace(/\/$/, '')}/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_ID}/messages`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e: any) {
    throw new WhatsAppSendError('Could not reach WhatsApp: ' + (e?.message || 'network error'), 'NETWORK');
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error ?? {};
    const msg = [err.code, err.error_user_msg || err.message || `HTTP ${res.status}`].filter(Boolean).join(' · ');
    throw new WhatsAppSendError(msg, err.code ?? res.status);
  }
  const id = data?.messages?.[0]?.id;
  if (!id) throw new WhatsAppSendError('WhatsApp did not return a message id', 'NO_ID');
  return String(id);
}

export function sendText(to: string, body: string) {
  return post({ to, type: 'text', text: { preview_url: false, body } });
}

/** Sends a Meta-approved template. bodyParams fill {{1}}, {{2}}… in the template body. */
export function sendTemplate(to: string, name: string, language: string, bodyParams: string[] = []) {
  const template: any = { name, language: { code: language } };
  if (bodyParams.length) {
    template.components = [{ type: 'body', parameters: bodyParams.map((t) => ({ type: 'text', text: t })) }];
  }
  return post({ to, type: 'template', template });
}
