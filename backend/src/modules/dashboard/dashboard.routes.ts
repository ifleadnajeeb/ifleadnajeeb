import { Router } from 'express';
import { dashboardController } from './dashboard.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';

const router = Router();

// All dashboard routes require authentication
router.use(authenticate);

// 👇 Add the Admin route 👇
router.get('/admin', dashboardController.getAdminStats);

export default router;
