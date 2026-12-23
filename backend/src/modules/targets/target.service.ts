import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { ForbiddenError, ValidationError } from '../../shared/errors.js';

/**
 * Monthly sales targets.
 *
 * Stored in ConfigItem (type "sales_target") so no database migration is needed.
 * One row per month + scope + ref:  name = "YYYY-MM|BUSINESS|BUSINESS_SOLUTION|amount|count"
 *                                    name = "YYYY-MM|USER|<userId>|amount|count"
 *                                    name = "YYYY-MM|USERBIZ|<userId>:<BUSINESS_TYPE>|amount|0"
 *   A person's target can be split by business (USERBIZ rows); their total is then the sum of the split.
 *
 * Achievement is worked out from the Accounts data:
 *   - amount  = payments received in that month (each "step|amount|YYYY-MM-DD" entry in completedSteps,
 *               including extra advances "step#2|…"), on accounts owned by that person / of that business type
 *   - count   = new accounts created in that month
 */
const TYPE = 'sales_target';
export const BUSINESS_TYPES = ['BUSINESS_SOLUTION', 'DIGITAL_SOLUTION', 'SOFTWARE_SOLUTION', 'FOUNDERSGRAM'] as const;
export const TARGET_ROLES = ['SALES_HEAD', 'BDE'];
export const MANAGE_ROLES = ['ADMIN', 'CEO', 'BDM'];

const LEDGER_NAME = '[System] Expense Ledger';
const DELETED_MARK = '__DELETED__';
const SKIP_PREFIXES = ['Total Project Value|', 'Work Start Date|', 'Work End Date|', 'EXP|', 'SVC::'];

type Goal = { amount: number; count: number };
const zero = (): Goal => ({ amount: 0, count: 0 });

export const isManager = (req: AuthRequest) => MANAGE_ROLES.includes(String(req.user?.role || '').toUpperCase());
/** may see the targets overview (Accounts → Reports) but not change it */
const canViewAll = (req: AuthRequest) => isManager(req) || String(req.user?.role || '').toUpperCase() === 'OP_MANAGER';

export function assertMonth(m: unknown): string {
  const s = String(m || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new ValidationError('Month must look like 2026-12');
  return s;
}

/** Current month in India time */
export const currentMonth = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);

const typeOf = (t?: string | null) =>
  (BUSINESS_TYPES as readonly string[]).includes(t || '') ? (t as string) : 'BUSINESS_SOLUTION';

/** Payments received in the given month from one account's completedSteps */
function paidInMonth(steps: string[], month: string): number {
  let sum = 0;
  for (const s of steps || []) {
    if (!s.includes('|') || SKIP_PREFIXES.some((p) => s.startsWith(p))) continue;
    const [, amt, date] = s.split('|');
    if (date && date.startsWith(month)) sum += Number(amt) || 0;
  }
  return sum;
}

async function loadGoals(orgId: string, month: string) {
  const rows = await prisma.configItem.findMany({
    where: { organizationId: orgId, type: TYPE, name: { startsWith: `${month}|` } },
  });
  const business: Record<string, Goal> = {};
  const users: Record<string, Goal> = {};
  const userBiz: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const [, scope, ref, amount, count] = r.name.split('|');
    const g = { amount: Number(amount) || 0, count: Number(count) || 0 };
    if (scope === 'BUSINESS') business[ref] = g;
    else if (scope === 'USER') users[ref] = g;
    else if (scope === 'USERBIZ') {
      const [uid, t] = ref.split(':');
      if (uid && t) (userBiz[uid] ||= {})[t] = g.amount;
    }
  }
  // a business split, when present, decides the person's total
  for (const [uid, split] of Object.entries(userBiz)) {
    users[uid] = { amount: Object.values(split).reduce((a, n) => a + n, 0), count: 0 };
  }
  return { business, users, userBiz };
}

async function achievements(orgId: string, month: string, ownerId?: string) {
  const [y, m] = month.split('-').map(Number);
  const from = new Date(`${month}-01T00:00:00+05:30`);
  const to = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00+05:30`);
  const customers = await prisma.customer.findMany({
    where: {
      organizationId: orgId,
      ...(ownerId ? { ownerId } : {}),
      NOT: [{ completedSteps: { has: DELETED_MARK } }, { name: LEDGER_NAME }],
    },
    select: { ownerId: true, businessType: true, completedSteps: true, createdAt: true },
  });
  const byBusiness: Record<string, Goal & { byType?: never }> = {};
  const byUser: Record<string, Goal & { byType: Record<string, Goal> }> = {};
  BUSINESS_TYPES.forEach((t) => (byBusiness[t] = zero()));
  for (const c of customers) {
    const t = typeOf(c.businessType);
    const amount = paidInMonth(c.completedSteps, month);
    const isNew = c.createdAt >= from && c.createdAt < to ? 1 : 0;
    byBusiness[t].amount += amount;
    byBusiness[t].count += isNew;
    if (c.ownerId) {
      const u = (byUser[c.ownerId] ||= { ...zero(), byType: {} });
      u.amount += amount;
      u.count += isNew;
      const bt = (u.byType[t] ||= zero());
      bt.amount += amount;
      bt.count += isNew;
    }
  }
  return { byBusiness, byUser };
}

async function targetUsers(orgId: string, onlyId?: string) {
  const users = await prisma.user.findMany({
    where: {
      organizationId: orgId,
      ...(onlyId ? { id: onlyId } : { status: 'ACTIVE', role: { name: { in: TARGET_ROLES as any } } }),
    },
    select: { id: true, name: true, role: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  return users.map((u) => ({ id: u.id, name: u.name, role: String(u.role?.name || '') }));
}

export const targetService = {
  /** Full monthly overview (managers) */
  async overview(req: AuthRequest, monthIn: unknown) {
    if (!canViewAll(req)) throw new ForbiddenError('Only Admin, CEO, BDM or Op Manager can view all targets');
    const month = monthIn ? assertMonth(monthIn) : currentMonth();
    const orgId = req.user!.organizationId;
    const [goals, ach, users] = await Promise.all([loadGoals(orgId, month), achievements(orgId, month), targetUsers(orgId)]);
    // also include anyone who has a target saved but is no longer Sales Head / BDE
    const extraIds = Object.keys(goals.users).filter((id) => !users.some((u) => u.id === id));
    const extra = extraIds.length
      ? (await prisma.user.findMany({ where: { id: { in: extraIds } }, select: { id: true, name: true, role: { select: { name: true } } } }))
          .map((u) => ({ id: u.id, name: u.name, role: String(u.role?.name || '') }))
      : [];
    return {
      month,
      business: BUSINESS_TYPES.map((t) => ({ businessType: t, target: goals.business[t] || zero(), achieved: ach.byBusiness[t] })),
      people: [...users, ...extra].map((u) => ({
        ...u,
        target: goals.users[u.id] || zero(),
        targetByType: goals.userBiz[u.id] || {},
        achieved: ach.byUser[u.id] ? { amount: ach.byUser[u.id].amount, count: ach.byUser[u.id].count } : zero(),
        byType: ach.byUser[u.id]?.byType || {},
      })),
    };
  },

  /** The logged-in user's own target (dashboard) */
  async mine(req: AuthRequest, monthIn: unknown) {
    const month = monthIn ? assertMonth(monthIn) : currentMonth();
    const orgId = req.user!.organizationId;
    const me = req.user!.id;
    const [goals, ach] = await Promise.all([loadGoals(orgId, month), achievements(orgId, month, me)]);
    const a = ach.byUser[me];
    return {
      month,
      target: goals.users[me] || null,
      targetByType: goals.userBiz[me] || {},
      achieved: a ? { amount: a.amount, count: a.count } : zero(),
      byType: a?.byType || {},
    };
  },

  /** Set (or clear, with 0 / 0) one target */
  async set(req: AuthRequest, body: { month: string; scope: 'BUSINESS' | 'USER'; ref: string; amount?: number; count?: number; split?: Record<string, number> }) {
    if (!isManager(req)) throw new ForbiddenError('Only Admin, CEO or BDM can set targets');
    const orgId = req.user!.organizationId;
    const month = assertMonth(body.month);
    if (body.scope === 'BUSINESS') {
      if (!(BUSINESS_TYPES as readonly string[]).includes(body.ref)) throw new ValidationError('Unknown business type');
    } else {
      const u = await prisma.user.findFirst({ where: { id: body.ref, organizationId: orgId }, select: { id: true } });
      if (!u) throw new ValidationError('User not found');
    }
    if (body.scope === 'USER' && body.split) {
      // person target split by business: one USERBIZ row per business, total = sum
      const split: Record<string, number> = {};
      for (const t of BUSINESS_TYPES) {
        const v = Math.max(0, Math.round(Number(body.split[t]) || 0));
        if (v > 0) split[t] = v;
      }
      await prisma.$transaction(async (tx) => {
        await tx.configItem.deleteMany({
          where: {
            organizationId: orgId,
            type: TYPE,
            OR: [{ name: { startsWith: `${month}|USER|${body.ref}|` } }, { name: { startsWith: `${month}|USERBIZ|${body.ref}:` } }],
          },
        });
        for (const [t, v] of Object.entries(split)) {
          await tx.configItem.create({
            data: { organizationId: orgId, type: TYPE, name: `${month}|USERBIZ|${body.ref}:${t}|${v}|0`, createdById: req.user!.id },
          });
        }
      });
      const total = Object.values(split).reduce((a, n) => a + n, 0);
      return { month, scope: body.scope, ref: body.ref, amount: total, count: 0, split };
    }
    const amount = Math.max(0, Math.round(Number(body.amount) || 0));
    const count = Math.max(0, Math.round(Number(body.count) || 0));
    const prefix = `${month}|${body.scope}|${body.ref}|`;
    await prisma.$transaction(async (tx) => {
      await tx.configItem.deleteMany({
        where: {
          organizationId: orgId,
          type: TYPE,
          OR: [{ name: { startsWith: prefix } }, ...(body.scope === 'USER' ? [{ name: { startsWith: `${month}|USERBIZ|${body.ref}:` } }] : [])],
        },
      });
      if (amount > 0 || count > 0) {
        await tx.configItem.create({
          data: { organizationId: orgId, type: TYPE, name: `${prefix}${amount}|${count}`, createdById: req.user!.id },
        });
      }
    });
    return { month, scope: body.scope, ref: body.ref, amount, count };
  },
};
