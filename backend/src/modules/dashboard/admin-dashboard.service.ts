import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';

// Revenue = value of WON leads (Lead.value). Open pipeline = value of leads not yet WON/LOST.
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (d: unknown) => (d === null || d === undefined ? 0 : Number(d));
/** 'YYYY-MM' of a date in India time. */
const istMonth = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
const serviceKey = (s: string | null) => (s ?? '').trim().toLowerCase() || '__none__';
const serviceLabel = (s: string | null) => (s ?? '').trim() || 'Not set';

export const adminDashboardService = {
  async overview(req: AuthRequest) {
    const actor = req.user!;
    // ADMIN sees every organization; CEO sees their own.
    const org: any = actor.role === 'ADMIN' ? {} : { organizationId: actor.organizationId };
    const open = { notIn: ['WON', 'LOST'] as any };

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [pipelineRaw, wonLeads, openLeads, customerCount, newCustomers, pendingTasks, overdueTasks, customersByOwner, recent] =
      await Promise.all([
        prisma.lead.groupBy({ by: ['status'], where: org, _count: { _all: true } }),
        prisma.lead.findMany({
          where: { ...org, status: 'WON' },
          select: { value: true, service: true, assignedToId: true, updatedAt: true },
        }),
        prisma.lead.findMany({ where: { ...org, status: open }, select: { value: true, service: true } }),
        prisma.customer.count({ where: org }),
        prisma.customer.count({ where: { ...org, createdAt: { gte: monthStart } } }),
        prisma.task.count({ where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] as any } } }),
        prisma.task.count({ where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] as any }, dueAt: { lt: startOfToday } } }),
        prisma.customer.groupBy({ by: ['ownerId'], where: org, _count: { _all: true } }),
        prisma.activity.findMany({
          where: org,
          orderBy: { createdAt: 'desc' },
          take: 8,
          select: { id: true, type: true, title: true, createdAt: true, userId: true },
        }),
      ]);

    // ── Lead pipeline (stable alphabetical order so each status keeps its colour) ──
    const pipeline = (pipelineRaw as any[])
      .map((r) => ({ status: String(r.status), count: Number(r._count._all) }))
      .sort((a, b) => a.status.localeCompare(b.status));
    const countOf = (s: string) => pipeline.find((p) => p.status === s)?.count ?? 0;
    const wonCount = countOf('WON');
    const lostCount = countOf('LOST');
    const activeLeads = pipeline.filter((p) => p.status !== 'WON' && p.status !== 'LOST').reduce((t, p) => t + p.count, 0);

    // ── Revenue won per month (last 6). Lead has no "won at" date, so the last update is used. ──
    const months: { key: string; label: string; collected: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 15);
      months.push({ key: istMonth(d), label: d.toLocaleString('en-US', { month: 'short' }), collected: 0 });
    }

    let revenue = 0;
    const byService = new Map<string, { key: string; label: string; collected: number; contracted: number; customers: number }>();
    const svc = (s: string | null) => {
      const k = serviceKey(s);
      if (!byService.has(k)) byService.set(k, { key: k, label: serviceLabel(s), collected: 0, contracted: 0, customers: 0 });
      return byService.get(k)!;
    };
    const byOwner = new Map<string, { revenue: number; wonDeals: number }>();

    for (const l of wonLeads) {
      const v = num(l.value);
      revenue += v;
      const m = months.find((x) => x.key === istMonth(l.updatedAt));
      if (m) m.collected += v;
      const s = svc(l.service);
      s.collected += v;   // won value
      s.customers += 1;   // number of won deals
      if (l.assignedToId) {
        const o = byOwner.get(l.assignedToId) ?? { revenue: 0, wonDeals: 0 };
        o.revenue += v;
        o.wonDeals += 1;
        byOwner.set(l.assignedToId, o);
      }
    }

    let pipelineValue = 0;
    for (const l of openLeads) {
      const v = num(l.value);
      pipelineValue += v;
      svc(l.service).contracted += v; // open pipeline value
    }

    // ── Leaderboard: won deal value, then number of won deals ──
    const customersOf = new Map<string, number>();
    for (const c of customersByOwner as any[]) if (c.ownerId) customersOf.set(c.ownerId, Number(c._count._all));

    const userIds = [...new Set([...byOwner.keys(), ...(recent.map((a: any) => a.userId).filter(Boolean) as string[])])];
    const users = userIds.length
      ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(users.map((u: any) => [u.id, u.name] as [string, string]));

    const leaderboard = [...byOwner.entries()]
      .map(([id, o]) => ({
        id,
        name: nameOf.get(id) ?? 'Unknown',
        revenue: round2(o.revenue),
        wonDeals: o.wonDeals,
        customers: customersOf.get(id) ?? 0,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.wonDeals - a.wonDeals)
      .slice(0, 5);

    return {
      kpis: {
        revenue: round2(revenue),
        revenueThisMonth: round2(months[5].collected),
        revenueLastMonth: round2(months[4].collected),
        outstanding: round2(pipelineValue),
        activeLeads,
        wonLeads: wonCount,
        lostLeads: lostCount,
        winRate: wonCount + lostCount > 0 ? Math.round((wonCount / (wonCount + lostCount)) * 100) : 0,
        customers: customerCount,
        newCustomers,
        pendingTasks,
        overdueTasks,
      },
      pipeline,
      monthly: months.map((m) => ({ ...m, collected: round2(m.collected) })),
      revenueByService: [...byService.values()]
        .filter((s) => s.collected > 0 || s.contracted > 0)
        .map((s) => ({ ...s, collected: round2(s.collected), contracted: round2(s.contracted) }))
        .sort((a, b) => b.collected - a.collected || b.contracted - a.contracted)
        .slice(0, 8),
      leaderboard,
      recentActivity: recent.map((a: any) => ({
        id: a.id, type: a.type, title: a.title, createdAt: a.createdAt,
        actorName: a.userId ? nameOf.get(a.userId) ?? null : null,
      })),
    };
  },
};
