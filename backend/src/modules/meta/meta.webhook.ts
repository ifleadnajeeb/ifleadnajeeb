import { Request, Response } from 'express';
import { metaService } from './meta.service.js';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { verifyMetaSignature } from '../inbox/inbox.logic.js';
import { inboxService } from '../inbox/inbox.service.js';
import { integrationsService } from '../integrations/integrations.service.js';

export async function verifyWebhook(req: Request, res: Response) {
  try {
    const mode = req.query['hub.mode'] as string;
    const token = req.query['hub.verify_token'] as string;
    const challenge = req.query['hub.challenge'] as string;
    res.status(200).send(metaService.verifyWebhook(mode, token, challenge));
  } catch (err: any) {
    res.status(403).send(err.message || 'Forbidden');
  }
}

let warnedNoSecret = false;

export async function receiveWebhook(req: Request, res: Response) {
  // Meta signs every webhook with the App Secret. When META_APP_SECRET is set, unsigned or
  // wrongly signed requests are rejected so nobody can inject fake leads or messages.
  if (env.META_APP_SECRET) {
    const ok = verifyMetaSignature((req as any).rawBody, req.get('x-hub-signature-256') ?? undefined, env.META_APP_SECRET);
    if (!ok) {
      console.warn('[meta] Rejected webhook with a missing or invalid signature');
      return res.status(401).send('Invalid signature');
    }
  } else if (!warnedNoSecret) {
    warnedNoSecret = true;
    console.warn('[meta] META_APP_SECRET is not set: webhooks are NOT verified. Set it on the server.');
  }

  res.status(200).send('EVENT_RECEIVED');
  try {
    const payload = req.body;
    const org = await prisma.organization.findFirst();
    if (!org) return;

    if (payload?.object === 'whatsapp_business_account') {
      for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
          if (change?.field !== 'messages' || !change.value) continue;
          try {
            await inboxService.handleWebhookValue(org.id, change.value);
          } catch (err) {
            console.error('[whatsapp] Failed to process webhook:', err);
          }
        }
      }
      return;
    }

    if (payload?.object !== 'page' && payload?.object !== 'instagram') return;
    const source = payload.object === 'instagram' ? 'instagram' : 'facebook';
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value) continue;
        try {
          // Real Lead Ads events carry only a leadgen_id: the answers are fetched from the Graph API.
          if (await integrationsService.leadgen(org.id, value, source)) continue;
          const result = await metaService.receiveLead(org.id, value, source);
          console.log('[meta] Lead processed:', result);
        } catch (err) {
          console.error('[meta] Failed:', err);
        }
      }
    }
  } catch (err) {
    console.error('[meta] Webhook error:', err);
  }
}
