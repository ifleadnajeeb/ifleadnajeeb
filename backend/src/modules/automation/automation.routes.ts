import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthRequest, authenticate } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { automationService } from './automation.service.js';

const router = Router();
router.use(authenticate);
const wrap = (fn: (req: AuthRequest) => Promise<unknown>, code = 200) => async (req: Request, res: Response, next: NextFunction) => {
  try { res.status(code).json({ data: await fn(req as AuthRequest) }); } catch (e) { next(e); }
};
const History = z.object({ ruleId: z.string().max(40).optional(), status: z.enum(['success', 'failed', 'skipped', 'running']).optional() });

router.get('/', wrap((req) => automationService.list(req.user!)));
router.get('/options', wrap((req) => automationService.options(req.user!)));
router.get('/runs', validate(History, 'query'), wrap((req) => automationService.history(req.user!, req.query as any)));
router.post('/runs/:id/retry', wrap((req) => automationService.retry(req.user!, req.params.id)));
router.post('/', wrap((req) => automationService.create(req.user!, req.body), 201));
router.put('/:id', wrap((req) => automationService.update(req.user!, req.params.id, req.body)));
router.post('/:id/enabled', validate(z.object({ enabled: z.boolean() })), wrap((req) => automationService.setEnabled(req.user!, req.params.id, req.body.enabled)));

export default router;
