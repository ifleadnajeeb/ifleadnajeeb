import type { Response, NextFunction } from 'express';
import { leadService } from './lead.service.js';
import { completeFollowup } from './lead.followup.js';
import { getLeadFacts } from './lead.facts.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';

export const leadController = {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.status(201).json({ ok: true, data: await leadService.create(req, req.body, req.user!) }); } catch (err) { next(err); }
  },
  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try { const r = await leadService.list(req, req.query as any); res.json({ ok: true, data: r.data, meta: r.meta }); } catch (err) { next(err); }
  },
  async getById(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json({ ok: true, data: await leadService.getById(req, req.params.id) }); } catch (err) { next(err); }
  },
  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json({ ok: true, data: await leadService.update(req, req.params.id, req.body) }); } catch (err) { next(err); }
  },
  async changeStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json({ ok: true, data: await leadService.changeStatus(req, req.params.id, req.body.status, req.body.note) }); } catch (err) { next(err); }
  },
  async assign(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json({ ok: true, data: await leadService.assign(req, req.params.id, req.body.assignedToId) }); } catch (err) { next(err); }
  },
  async remove(req: AuthRequest, res: Response, next: NextFunction) {
    try { await leadService.remove(req, req.params.id); res.status(204).send(); } catch (err) { next(err); }
  },
  async checkDuplicate(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json({ ok: true, data: await leadService.checkDuplicate(req, req.query as any) }); } catch (err) { next(err); }
  },

  // Bulk actions
  async bulkDelete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.bulkDelete(req, req.body.leadIds);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },
  async bulkStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.bulkStatus(req, req.body.leadIds, req.body.status);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },
  async bulkAssign(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.bulkAssign(req, req.body.leadIds, req.body.assignedToId);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },

  async bulkCreate(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const out = await leadService.bulkCreate(req, req.body);
      res.status(201).json(out);
    } catch (err) { next(err); }
  },

  // Follow-up and facts (helpers live in lead.followup.ts and lead.facts.ts)
  async followup(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json(await completeFollowup(req, req.params.id, req.body)); } catch (err) { next(err); }
  },
  async getFacts(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json(await getLeadFacts(req, req.params.id)); } catch (err) { next(err); }
  },
};
