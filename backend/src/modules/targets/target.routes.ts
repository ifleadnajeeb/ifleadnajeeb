import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { audit } from '../../services/audit.service.js';
import { targetService } from './target.service.js';

const router = Router();
router.use(authenticate);

const SetTargetSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must look like 2026-12'),
  scope: z.enum(['BUSINESS', 'USER']),
  ref: z.string().min(1),
  amount: z.coerce.number().min(0).max(1_000_000_000).optional(),
  count: z.coerce.number().int().min(0).max(100_000).optional(),
  split: z.record(z.coerce.number().min(0).max(1_000_000_000)).optional(),
});

const wrap = (fn: (req: AuthRequest) => Promise<unknown>) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json({ data: await fn(req) }); } catch (err) { next(err); }
};

// Logged-in user's own target + progress (any role)
router.get('/me', wrap((req) => targetService.mine(req, req.query.month)));
// All business + person targets for a month (Admin / CEO / BDM)
router.get('/', wrap((req) => targetService.overview(req, req.query.month)));
// Set or clear one target (Admin / CEO / BDM)
router.put('/', validate(SetTargetSchema), audit('target.set', 'SalesTarget'), wrap((req) => targetService.set(req, req.body)));

export default router;
