import type { Response, NextFunction } from 'express';
import { adminDashboardService } from './admin-dashboard.service.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';

export const dashboardController = {
  async getAdminStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const data = await adminDashboardService.overview(req);
      res.json({ ok: true, data });
    } catch (err) {
      next(err);
    }
  },
};
