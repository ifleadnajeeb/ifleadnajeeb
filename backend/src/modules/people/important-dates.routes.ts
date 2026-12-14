import { Router, Response, NextFunction } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { ForbiddenError, ValidationError } from '../../shared/errors.js';

// Birthdays and join dates for every employee.
// Stored in their own table (created on first use), so no Prisma migration is needed.
const VIEW_ROLES = ['ADMIN', 'CEO', 'BDM'];   // BDM is shown as "GM" in the app
const EDIT_ROLES = ['ADMIN', 'CEO'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let tableReady: Promise<unknown> | null = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "UserImportantDate" (
        "userId"         TEXT PRIMARY KEY,
        "organizationId" TEXT NOT NULL,
        "birthDate"      TEXT,
        "joinDate"       TEXT,
        "updatedAt"      TIMESTAMP NOT NULL DEFAULT NOW()
      )`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

type Row = { userId: string; birthDate: string | null; joinDate: string | null };

async function loadPeople(organizationId: string) {
  await ensureTable();
  const [users, rows] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, status: 'ACTIVE' },
      select: { id: true, name: true, email: true, role: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }),
    prisma.$queryRaw<Row[]>`SELECT "userId", "birthDate", "joinDate" FROM "UserImportantDate" WHERE "organizationId" = ${organizationId}`,
  ]);
  const byId = new Map(rows.map((r) => [r.userId, r]));
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role?.name ?? '',
    birthDate: byId.get(u.id)?.birthDate ?? null,
    joinDate: byId.get(u.id)?.joinDate ?? null,
  }));
}

// Today's date in India, as y/m/d numbers
function todayIST() {
  const s = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

function nextOccurrence(dateStr: string, today: { y: number; m: number; d: number }) {
  const [, m, d] = dateStr.split('-').map(Number);
  const t0 = Date.UTC(today.y, today.m - 1, today.d);
  const at = (y: number) => {
    // 29 Feb falls on 28 Feb in non-leap years
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const day = m === 2 && d === 29 && !leap ? 28 : d;
    return Date.UTC(y, m - 1, day);
  };
  let y = today.y;
  if (at(y) < t0) y += 1;
  const when = at(y);
  return { year: y, date: new Date(when).toISOString().slice(0, 10), daysLeft: Math.round((when - t0) / 86400000) };
}

const router = Router();
router.use(authenticate);

// GET /api/important-dates : everyone with their dates
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!VIEW_ROLES.includes(req.user!.role)) throw new ForbiddenError('Not allowed');
    res.json({ data: await loadPeople(req.user!.organizationId) });
  } catch (e) { next(e); }
});

// GET /api/important-dates/upcoming?days=30 : birthdays and work anniversaries coming up
router.get('/upcoming', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!VIEW_ROLES.includes(req.user!.role)) throw new ForbiddenError('Not allowed');
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 366);
    const today = todayIST();
    const people = await loadPeople(req.user!.organizationId);
    const events: any[] = [];
    for (const p of people) {
      if (p.birthDate && DATE_RE.test(p.birthDate)) {
        const n = nextOccurrence(p.birthDate, today);
        if (n.daysLeft <= days) {
          events.push({ userId: p.id, name: p.name, role: p.role, type: 'BIRTHDAY', original: p.birthDate, date: n.date, daysLeft: n.daysLeft, years: n.year - Number(p.birthDate.slice(0, 4)) });
        }
      }
      if (p.joinDate && DATE_RE.test(p.joinDate)) {
        const n = nextOccurrence(p.joinDate, today);
        const years = n.year - Number(p.joinDate.slice(0, 4));
        if (n.daysLeft <= days && years >= 1) {
          events.push({ userId: p.id, name: p.name, role: p.role, type: 'ANNIVERSARY', original: p.joinDate, date: n.date, daysLeft: n.daysLeft, years });
        }
      }
    }
    events.sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
    res.json({ data: events });
  } catch (e) { next(e); }
});

// PUT /api/important-dates/:userId  { birthDate, joinDate }  ("YYYY-MM-DD" or empty)
router.put('/:userId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!EDIT_ROLES.includes(req.user!.role)) throw new ForbiddenError('Only Admin can change dates');
    const orgId = req.user!.organizationId;
    const clean = (v: any) => {
      if (v === undefined || v === null || v === '') return null;
      if (typeof v !== 'string' || !DATE_RE.test(v)) throw new ValidationError('Dates must be YYYY-MM-DD');
      return v;
    };
    const birthDate = clean(req.body?.birthDate);
    const joinDate = clean(req.body?.joinDate);
    const target = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { organizationId: true } });
    if (!target || target.organizationId !== orgId) throw new ForbiddenError('User not in your organization');
    await ensureTable();
    await prisma.$executeRaw`
      INSERT INTO "UserImportantDate" ("userId", "organizationId", "birthDate", "joinDate", "updatedAt")
      VALUES (${req.params.userId}, ${orgId}, ${birthDate}, ${joinDate}, NOW())
      ON CONFLICT ("userId") DO UPDATE SET "birthDate" = EXCLUDED."birthDate", "joinDate" = EXCLUDED."joinDate", "updatedAt" = NOW()`;
    res.json({ data: { userId: req.params.userId, birthDate, joinDate } });
  } catch (e) { next(e); }
});

export default router;
