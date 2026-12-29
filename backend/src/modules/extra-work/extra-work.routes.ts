import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { prisma } from '../../config/database.js';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validation.middleware.js';
import { NotFoundError } from '../../shared/errors.js';

/**
 * Extra Work: one line of text an employee adds for work done outside their assigned works.
 * Stored in ConfigItem (type "extra_work", name = JSON { id, text }) like Renewal Check, so no database
 * migration is needed. The employee is createdById and the submission time is createdAt.
 * Employees see their own entries; whoever can read Daily Reports (reports:read, or Admin) sees everyone's.
 */
const TYPE = 'extra_work';
const MAX_DAYS = 400;

const canSeeAll = (req: AuthRequest) =>
  req.user!.role === 'ADMIN' || req.user!.permissions.has('reports:read') || req.user!.permissions.has('reports:*');

const Body = z.object({
  text: z.string().trim().min(3, 'Write what extra work you did').max(1000, 'Keep it under 1000 characters'),
});

const textOf = (name: string) => {
  try { return String(JSON.parse(name).text ?? ''); } catch { return name; }
};

const router = Router();
router.use(authenticate);

/** GET /api/extra-work?from=ISO&to=ISO&employeeId=&mine=1 */
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const u = req.user!;
    const where: any = { organizationId: u.organizationId, type: TYPE };
    const all = canSeeAll(req) && req.query.mine !== '1';
    if (!all) where.createdById = u.id;
    else if (typeof req.query.employeeId === 'string' && req.query.employeeId) where.createdById = req.query.employeeId;

    const from = typeof req.query.from === 'string' ? new Date(req.query.from) : null;
    const to = typeof req.query.to === 'string' ? new Date(req.query.to) : null;
    if (from && !isNaN(+from)) where.createdAt = { ...(where.createdAt || {}), gte: from };
    if (to && !isNaN(+to)) where.createdAt = { ...(where.createdAt || {}), lte: to };
    if (!where.createdAt) where.createdAt = { gte: new Date(Date.now() - MAX_DAYS * 86400000) };

    const rows = await prisma.configItem.findMany({ where, orderBy: { createdAt: 'desc' }, take: 1000 });
    const ids = [...new Set(rows.map((r) => r.createdById).filter(Boolean))] as string[];
    const users = ids.length
      ? await prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true, role: { select: { name: true } }, department: { select: { name: true } } },
        })
      : [];
    const byId = new Map(users.map((x) => [x.id, x]));

    res.json({
      data: rows.map((r) => {
        const emp = r.createdById ? byId.get(r.createdById) : undefined;
        return {
          id: r.id,
          text: textOf(r.name),
          createdAt: r.createdAt,
          employeeId: r.createdById,
          employee: emp ? { id: emp.id, name: emp.name, role: emp.role?.name ?? null, department: emp.department?.name ?? null } : null,
        };
      }),
    });
  } catch (e) { next(e); }
});

/** POST /api/extra-work { text } – employee and time are recorded by the server */
router.post('/', validate(Body), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const u = req.user!;
    const { text } = req.body as z.infer<typeof Body>;
    const row = await prisma.configItem.create({
      data: { organizationId: u.organizationId, type: TYPE, name: JSON.stringify({ id: randomUUID(), text }), createdById: u.id },
    });
    res.status(201).json({ data: { id: row.id, text, createdAt: row.createdAt, employeeId: u.id, employee: { id: u.id, name: u.name } } });
  } catch (e) { next(e); }
});

/** DELETE /api/extra-work/:id – the employee can remove their own entry on the same day; Admin any time */
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const u = req.user!;
    const row = await prisma.configItem.findFirst({ where: { id: req.params.id, organizationId: u.organizationId, type: TYPE } });
    const sameDay = row && Date.now() - +row.createdAt < 24 * 3600000;
    if (!row || (u.role !== 'ADMIN' && !(row.createdById === u.id && sameDay))) throw new NotFoundError('Entry not found');
    await prisma.configItem.delete({ where: { id: row.id } });
    res.status(204).end();
  } catch (e) { next(e); }
});

export default router;
