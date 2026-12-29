import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { handoverService } from './handover.service.js';

/** Employee handover + customer memory. Admin and GM only (checked in handoverService). */
const router = Router();
router.use(authenticate);

const wrap = (fn: (req: AuthRequest) => Promise<any>) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json({ data: await fn(req) }); } catch (e) { next(e); }
  };

const TransferAll = z.object({
  fromUserId: z.string().min(1),
  toUserId: z.string().min(1, 'Choose the replacement employee'),
  leads: z.enum(['all', 'open', 'none']).default('all'),
  customers: z.boolean().default(true),
  chats: z.boolean().default(true),
  followups: z.boolean().default(true),
  tasks: z.boolean().default(true),
  appointments: z.boolean().default(true),
  deactivate: z.boolean().default(false),
  reason: z.string().max(300).optional(),
});
const TransferRecord = z.object({
  leadId: z.string().optional(),
  customerId: z.string().optional(),
  toUserId: z.string().min(1, 'Choose an employee'),
  moveRelated: z.boolean().default(true),
  reason: z.string().max(300).optional(),
}).refine((v) => v.leadId || v.customerId, 'leadId or customerId is required');
const MemoryQuery = z.object({ leadId: z.string().optional(), customerId: z.string().optional() })
  .refine((v) => v.leadId || v.customerId, 'leadId or customerId is required');

router.get('/receivers', wrap((req) => handoverService.receivers(req.user!)));
router.get('/recent', wrap((req) => handoverService.recent(req.user!)));
router.get('/summary/:userId', wrap((req) => handoverService.summary(req.user!, req.params.userId)));
router.post('/transfer', validate(TransferAll), wrap((req) => handoverService.transferAll(req.user!, req.body)));
router.post('/transfer-record', validate(TransferRecord), wrap((req) => handoverService.transferRecord(req.user!, req.body)));
router.get('/memory', validate(MemoryQuery, 'query'), wrap((req) => handoverService.memory(req.user!, req.query as any)));

export default router;
