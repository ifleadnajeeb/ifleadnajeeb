import { Router } from 'express';
import { leadController } from './lead.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/permission.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { audit } from '../../services/audit.service.js';
import { CreateLeadSchema, UpdateLeadSchema, ListLeadsSchema, ChangeStatusSchema, AssignLeadSchema } from './lead.schema.js';

const router = Router();

// All lead routes require authentication
router.use(authenticate);

// 👇 SPECIFIC ROUTES MUST GO FIRST 👇
router.get(
  '/check-duplicate',
  requirePermission('leads:create'),
  leadController.checkDuplicate
);

// 👇 BULK ROUTES MUST GO BEFORE /:id 👇
router.post(
  '/bulk/delete',
  requirePermission('leads:delete'),
  leadController.bulkDelete
);

router.post(
  '/bulk/status',
  requirePermission('leads:update'),
  leadController.bulkStatus
);

router.post(
  '/bulk/assign',
  requirePermission('leads:assign'),
  leadController.bulkAssign
);

// Standard CRUD routes
router.get('/', requirePermission('leads:read'), validate(ListLeadsSchema, 'query'), leadController.list);
router.post('/', requirePermission('leads:create'), validate(CreateLeadSchema), leadController.create);

// 👇 Dynamic ID routes come AFTER specific routes 👇
router.get('/:id', requirePermission('leads:read'), leadController.getById);

router.post(
  '/:id/followup',
  requirePermission('followups:create'),
  audit('lead.followup', 'Lead'),
  leadController.followup
);

router.get('/:id/facts', requirePermission('leads:read'), leadController.getFacts);

router.patch('/:id', requirePermission('leads:update'), validate(UpdateLeadSchema), leadController.update);
router.patch('/:id/status', requirePermission('leads:update'), validate(ChangeStatusSchema), leadController.changeStatus);
router.patch('/:id/assign', requirePermission('leads:assign'), validate(AssignLeadSchema), leadController.assign);
router.delete('/:id', requirePermission('leads:delete'), leadController.remove);

// 👇 THIS IS THE CRITICAL LINE THAT WAS MISSING 👇
export default router;