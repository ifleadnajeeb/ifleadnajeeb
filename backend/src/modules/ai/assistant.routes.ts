import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { assistantService } from './assistant.service.js';

/** Personal AI Sales Assistant: /api/ai/assistant/* (roles and customer scope checked in the service). */
const router = Router();
router.use(authenticate);

const wrap = (fn: (req: AuthRequest) => Promise<any>) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json({ data: await fn(req) }); } catch (e) { next(e); }
  };

const target = { leadId: z.string().min(1).optional(), customerId: z.string().min(1).optional() };
const needOne = (v: { leadId?: string; customerId?: string }) => !!(v.leadId || v.customerId);

const Insights = z.object(target).refine(needOne, 'leadId or customerId is required');
const Ask = z.object({
  ...target,
  message: z.string().trim().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).max(20).default([]),
}).refine(needOne, 'leadId or customerId is required');
const Apply = z.object({ ...target, proposal: z.record(z.any()) }).refine(needOne, 'leadId or customerId is required');
const Reply = z.object({ conversationId: z.string().min(1), instruction: z.string().max(300).default('') });

router.post('/insights', validate(Insights), wrap((req) => assistantService.insights(req, req.body)));
router.post('/ask', validate(Ask), wrap((req) => assistantService.ask(req, req.body)));
router.post('/apply', validate(Apply), wrap((req) => assistantService.apply(req, req.body)));
router.post('/suggest-reply', validate(Reply), wrap((req) => assistantService.suggestReply(req, req.body.conversationId, req.body.instruction)));

export default router;
