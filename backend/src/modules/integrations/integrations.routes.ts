import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthRequest, authenticate } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { integrationsService } from './integrations.service.js';

/** Admin-only integration management, plus the Razorpay webhook (public, signature-checked). */
const router = Router();
const wrap = (fn: (req: AuthRequest) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try { res.json({ data: await fn(req as AuthRequest) }); } catch (e) { next(e); }
};

router.post('/razorpay/webhook', async (req: Request, res: Response) => {
  try {
    await integrationsService.razorpay((req as any).rawBody, req.get('x-razorpay-signature') ?? undefined, req.get('x-razorpay-event-id') ?? undefined, req.body);
    res.json({ ok: true });
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.statusCode === 503) return res.status(e.statusCode).json({ ok: false, message: e.message });
    console.error('[razorpay] webhook error', e);
    res.status(500).json({ ok: false }); // Razorpay retries on failure
  }
});

router.use(authenticate);
const Configure = z.object({
  allowedSites: z.array(z.string().max(120)).max(20).optional(),
  ownerId: z.string().max(40).nullable().optional(),
  regenerateKey: z.boolean().optional(),
});
router.get('/', wrap((req) => integrationsService.list(req.user!)));
router.get('/:key/logs', wrap((req) => integrationsService.logs(req.user!, req.params.key)));
router.post('/:key/test', wrap((req) => integrationsService.test(req.user!, req.params.key)));
router.post('/:key/connect', wrap((req) => integrationsService.connect(req.user!, req.params.key)));
router.post('/:key/disconnect', wrap((req) => integrationsService.disconnect(req.user!, req.params.key)));
router.patch('/:key', validate(Configure), wrap((req) => integrationsService.configure(req.user!, req.params.key, req.body)));

export default router;
