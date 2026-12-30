import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { chatbotService } from './chatbot.service.js';

/** AI Chatbot Settings. Admin and GM edit; CEO can view. Role checks are inside chatbotService. */
const router = Router();
router.use(authenticate);

const wrap = (fn: (req: AuthRequest) => Promise<any>) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json({ data: await fn(req) }); } catch (e) { next(e); }
  };

const Test = z.object({
  settings: z.any(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).min(1).max(40),
  requirements: z.record(z.string().max(2000)).optional(),
});

router.get('/settings', wrap((req) => chatbotService.getSettings(req.user!)));
router.put('/settings', wrap((req) => chatbotService.saveSettings(req.user!, req.body)));
router.post('/test', validate(Test), wrap((req) => chatbotService.test(req.user!, req.body)));

export default router;
