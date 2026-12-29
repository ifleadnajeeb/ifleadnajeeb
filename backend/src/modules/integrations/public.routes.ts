import { Router, Request, Response } from 'express';
import { integrationsService } from './integrations.service.js';

/** Public website enquiry endpoint. Open CORS (any website), small bodies, rate-limited in the service. */
const router = Router();
const ip = (req: Request) => String(req.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
const fail = (res: Response, e: any) => {
  const status = typeof e?.statusCode === 'number' ? e.statusCode : 500;
  if (status === 500) console.error('[website-form]', e);
  res.status(status).json({ ok: false, message: status === 500 ? 'Please try again later.' : e.message });
};

router.get('/enquiry/:key/ping', async (req, res) => {
  try { res.json(await integrationsService.ping(req.params.key)); } catch (e) { fail(res, e); }
});
router.post('/enquiry/:key', async (req, res) => {
  try {
    res.json(await integrationsService.enquiry(req.params.key, req.body, { ip: ip(req), origin: req.get('origin') ?? req.get('referer') ?? undefined, userAgent: req.get('user-agent') ?? undefined }));
  } catch (e) { fail(res, e); }
});

export default router;
