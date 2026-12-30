import { Router, Response, NextFunction } from 'express';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { prisma } from '../../config/database.js';
import { requirePermission } from '../../middleware/permission.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { ListQuerySchema, CreateSchema, UpdateSchema } from './config.schema.js';
import { configController } from './config.controller.js';

const router = Router();
router.use(authenticate);

/** GM and Sales Head may add and rename Services (used when adding leads). Other lists and deleting stay with Admin. */
const SERVICE_EDITORS = ['BDM', 'SALES_HEAD'];
const settingsOrService = (perm: 'settings:create' | 'settings:update') => {
  const check = requirePermission(perm);
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (req.user && SERVICE_EDITORS.includes(req.user.role)) {
        const type = perm === 'settings:create'
          ? req.body?.type
          : (await prisma.configItem.findFirst({ where: { id: req.params.id, organizationId: req.user.organizationId }, select: { type: true } }))?.type;
        if (type === 'service') return next();
      }
      check(req, res, next);
    } catch (e) { next(e); }
  };
};

router.get('/', validate(ListQuerySchema, 'query'), configController.list);
router.post('/', validate(CreateSchema), settingsOrService('settings:create'), configController.create);
router.patch('/:id', settingsOrService('settings:update'), validate(UpdateSchema), configController.update);
router.delete('/:id', requirePermission('settings:delete'), configController.remove);

export default router;
