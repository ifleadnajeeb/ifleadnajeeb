import { Router, Response, NextFunction } from 'express';
import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { NotFoundError } from '../../shared/errors.js';

/**
 * "My quick tasks" on the dashboard: the private tasks a person added with the Quick Task button.
 * Only ever the caller's own tasks, so no extra permission is needed.
 */
const router = Router();

const DAY = 24 * 60 * 60 * 1000;
const select = {
  id: true, title: true, description: true, status: true, priority: true,
  reminderAt: true, completedAt: true, createdAt: true,
};

const mine = (req: AuthRequest) => ({
  organizationId: req.user!.organizationId,
  createdById: req.user!.id,
  isPrivate: true,
});

// Open quick tasks, plus the ones finished in the last 24 hours (so a mistaken tick can be undone)
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const [open, done] = await Promise.all([
      prisma.task.findMany({
        where: { ...mine(req), status: { in: ['TODO', 'IN_PROGRESS'] } },
        select, orderBy: [{ reminderAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }], take: 50,
      }),
      prisma.task.findMany({
        where: { ...mine(req), status: 'DONE', completedAt: { gte: new Date(Date.now() - DAY) } },
        select, orderBy: { completedAt: 'desc' }, take: 20,
      }),
    ]);
    res.json({ data: [...open, ...done], meta: { open: open.length, doneToday: done.length } });
  } catch (e) { next(e); }
});

// Tick / un-tick
router.patch('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const status = req.body?.status === 'DONE' ? 'DONE' : 'TODO';
    const t = await prisma.task.findFirst({ where: { id: req.params.id, ...mine(req) }, select: { id: true } });
    if (!t) throw new NotFoundError('Task not found');
    const data = await prisma.task.update({
      where: { id: t.id },
      data: { status, completedAt: status === 'DONE' ? new Date() : null },
      select,
    });
    res.json({ data });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const t = await prisma.task.findFirst({ where: { id: req.params.id, ...mine(req) }, select: { id: true } });
    if (!t) throw new NotFoundError('Task not found');
    await prisma.task.delete({ where: { id: t.id } });
    res.status(204).end();
  } catch (e) { next(e); }
});

export default router;
