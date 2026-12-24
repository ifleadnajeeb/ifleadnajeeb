import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { prisma } from '../../config/database.js';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors.js';

/**
 * Renewal Check: client domain / hosting renewals entered by the developers.
 * Stored in ConfigItem (type "renewal", name = JSON of the entry), so no database migration is needed.
 * Web and software developers add and edit them; Admin, CEO and GM (role BDM) see and manage all of them.
 */
const TYPE = 'renewal';
const DEV_ROLES = ['WEB_DEVELOPER', 'SOFTWARE_DEVELOPER'];
const MANAGER_ROLES = ['ADMIN', 'CEO', 'BDM', 'GM'];
const role = (req: AuthRequest) => String(req.user?.role || '').toUpperCase();
const canUse = (req: AuthRequest) => DEV_ROLES.includes(role(req)) || MANAGER_ROLES.includes(role(req));

type Renewal = {
  id: string; clientName: string; phone: string; domain: string;
  purchaseDate?: string; renewalDate: string; years: number; notes?: string;
  createdById?: string; createdByName?: string; updatedAt?: string;
};

const Body = z.object({
  clientName: z.string().trim().min(1, 'Enter the client name').max(120),
  phone: z.string().trim().max(30).optional().default(''),
  domain: z.string().trim().min(1, 'Enter the domain name').max(200),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the purchase date').optional(),
  renewalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the renewal date'),
  years: z.coerce.number().int().min(1).max(10).default(1),
  notes: z.string().trim().max(300).optional().default(''),
});

const wrap = (fn: (req: AuthRequest) => Promise<unknown>) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!canUse(req)) throw new ForbiddenError('Renewal Check is for developers, Admin and GM');
    res.json({ data: await fn(req) });
  } catch (err) { next(err); }
};

const parse = (name: string): Renewal | null => { try { return JSON.parse(name); } catch { return null; } };

async function all(orgId: string) {
  const rows = await prisma.configItem.findMany({ where: { organizationId: orgId, type: TYPE } });
  return rows.map((r) => ({ rowId: r.id, item: parse(r.name) })).filter((x): x is { rowId: string; item: Renewal } => !!x.item);
}

async function findRow(orgId: string, id: string) {
  const hit = (await all(orgId)).find((x) => x.item.id === id);
  if (!hit) throw new NotFoundError('Renewal not found');
  return hit;
}

const router = Router();
router.use(authenticate);

router.get('/', wrap(async (req) =>
  (await all(req.user!.organizationId)).map((x) => x.item).sort((a, b) => a.renewalDate.localeCompare(b.renewalDate))));

router.post('/', validate(Body), wrap(async (req) => {
  const item: Renewal = {
    id: randomUUID(), ...req.body,
    createdById: req.user!.id, createdByName: req.user!.name, updatedAt: new Date().toISOString(),
  };
  await prisma.configItem.create({ data: { organizationId: req.user!.organizationId, type: TYPE, name: JSON.stringify(item), createdById: req.user!.id } });
  return item;
}));

router.put('/:id', validate(Body), wrap(async (req) => {
  const { rowId, item } = await findRow(req.user!.organizationId, req.params.id);
  const next: Renewal = { ...item, ...req.body, id: item.id, updatedAt: new Date().toISOString() };
  await prisma.configItem.update({ where: { id: rowId }, data: { name: JSON.stringify(next) } });
  return next;
}));

router.delete('/:id', wrap(async (req) => {
  const { rowId } = await findRow(req.user!.organizationId, req.params.id);
  await prisma.configItem.delete({ where: { id: rowId } });
  return { ok: true };
}));

export default router;
