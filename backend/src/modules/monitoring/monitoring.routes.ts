import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { monitoringService } from './monitoring.service.js';

/** AI Monitoring (Admin and GM; checked in the service). Read-only. */
const router = Router();
router.use(authenticate);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const Query = z.object({
  from: day.optional(), to: day.optional(),
  employeeId: z.string().max(64).optional(), service: z.string().max(120).optional(),
  status: z.enum(['OPEN', 'PENDING', 'CLOSED']).optional(), handler: z.enum(['AI', 'HUMAN']).optional(),
});

router.get('/report', validate(Query, 'query'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json({ data: await monitoringService.report(req.user!, req.query as any) }); } catch (e) { next(e); }
});

export default router;
