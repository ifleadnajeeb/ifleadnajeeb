import type { Response, NextFunction } from 'express';
import { leadService } from './lead.service.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';

export const leadController = {
  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.create(req, req.body, req.user!);
      res.status(201).json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.list(req, req.query as any);
      res.json({ ok: true, data: result.data, meta: result.meta });
    } catch (err) { next(err); }
  },

  async getById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.getById(req, req.params.id);
      res.json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.update(req, req.params.id, req.body);
      res.json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  async changeStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.changeStatus(req, req.params.id, req.body.status, req.body.note);
      res.json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  async assign(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.assign(req, req.params.id, req.body.assignedToId);
      res.json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  async remove(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      await leadService.remove(req, req.params.id);
      res.status(204).send();
    } catch (err) { next(err); }
  },

  async checkDuplicate(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await leadService.checkDuplicate(req, req.query as any);
      res.json({ ok: true, data: result });
    } catch (err) { next(err); }
  },

  // 👇 THESE WERE MISSING 👇
  async bulkDelete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { leadIds } = req.body;
      const result = await leadService.bulkDelete(req, leadIds);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },

  async bulkStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { leadIds, status } = req.body;
      const result = await leadService.bulkStatus(req, leadIds, status);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },

  async bulkAssign(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { leadIds, assignedToId } = req.body;
      const result = await leadService.bulkAssign(req, leadIds, assignedToId);
      res.json({ ok: true, count: result.count });
    } catch (err) { next(err); }
  },

  // If you have followup and getFacts methods, keep them here:
  async followup(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // your logic
      res.json({ ok: true });
    } catch (err) { next(err); }
  },
  
  async getFacts(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // your logic
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
};