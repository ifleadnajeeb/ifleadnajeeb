import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { inboxService } from './inbox.service.js';

/**
 * AI & WhatsApp Inbox API. Every route is authenticated and every query is limited by role in
 * inboxService (Admin/GM: all chats; Sales Head: team + unassigned; BDE: own + unassigned; others: none).
 */
const router = Router();
router.use(authenticate);

const wrap = (fn: (req: AuthRequest) => Promise<any>, code = 200) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.status(code).json({ data: await fn(req) }); } catch (e) { next(e); }
  };

const ListQuery = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(['OPEN', 'PENDING', 'CLOSED']).optional(),
  handler: z.enum(['AI', 'HUMAN']).optional(),
  service: z.string().max(100).optional(),
  employeeId: z.string().max(60).optional(),
  unread: z.enum(['1']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
const Text = z.object({ text: z.string().trim().min(1, 'Write a message').max(4096) });
const Note = z.object({ text: z.string().trim().min(1, 'Write a note').max(2000) });
const Template = z.object({
  name: z.string().trim().min(1, 'Template name is required').max(512).regex(/^[a-z0-9_]+$/, 'Use the exact Meta template name (lowercase, numbers, _)'),
  language: z.string().trim().min(2).max(10).default('en'),
  params: z.array(z.string().max(1000)).max(10).default([]),
});
const Assign = z.object({ userId: z.string().min(1).nullable(), reason: z.string().max(300).optional() });
const Update = z.object({
  status: z.enum(['OPEN', 'PENDING', 'CLOSED']).optional(),
  aiEnabled: z.boolean().optional(),
  serviceInterest: z.string().max(100).nullable().optional(),
});

router.get('/status', wrap(async () => inboxService.status()));
router.get('/stats', wrap((req) => inboxService.stats(req.user!)));
router.get('/assignees', wrap((req) => inboxService.assignees(req.user!)));
router.get('/conversations', validate(ListQuery, 'query'), wrap((req) => inboxService.list(req.user!, req.query)));
router.post('/conversations/from-lead/:leadId', wrap((req) => inboxService.startForLead(req.user!, req.params.leadId), 201));
router.get('/conversations/:id', wrap((req) => inboxService.get(req.user!, req.params.id)));
router.patch('/conversations/:id', validate(Update), wrap((req) => inboxService.update(req.user!, req.params.id, req.body)));
router.post('/conversations/:id/messages', validate(Text), wrap((req) => inboxService.sendText(req.user!, req.params.id, req.body.text), 201));
router.post('/conversations/:id/template', validate(Template), wrap((req) => inboxService.sendTemplate(req.user!, req.params.id, req.body), 201));
router.post('/conversations/:id/notes', validate(Note), wrap((req) => inboxService.addNote(req.user!, req.params.id, req.body.text), 201));
router.post('/conversations/:id/assign', validate(Assign), wrap((req) => inboxService.assign(req.user!, req.params.id, req.body.userId, req.body.reason)));
router.post('/conversations/:id/takeover', wrap((req) => inboxService.takeOver(req.user!, req.params.id)));

export default router;
