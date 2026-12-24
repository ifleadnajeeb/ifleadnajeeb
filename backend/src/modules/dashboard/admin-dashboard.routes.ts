import { Router, Response, NextFunction } from 'express';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { ForbiddenError } from '../../shared/errors.js';
import { adminDashboardService } from './admin-dashboard.service.js';

const router = Router();
router.use(authenticate);

// GET /api/dashboard/admin/pending-tasks — all open tasks, grouped by person in the app
router.get('/pending-tasks', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!['ADMIN', 'CEO'].includes(req.user?.role ?? '')) {
      throw new ForbiddenError('The admin dashboard is available to Admin and CEO only');
    }
    res.json({ data: await adminDashboardService.pendingTasks(req) });
  } catch (e) {
    next(e);
  }
});

// GET /api/dashboard/admin — organization-wide numbers for Admin and CEO
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!['ADMIN', 'CEO'].includes(req.user?.role ?? '')) {
      throw new ForbiddenError('The admin dashboard is available to Admin and CEO only');
    }
    res.json({ data: await adminDashboardService.overview(req) });
  } catch (e) {
    next(e);
  }
});

export default router;
