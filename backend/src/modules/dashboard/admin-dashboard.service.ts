import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';

const IST = 5.5 * 3600_000;
const DAY = 86_400_000;
const istDayStart = (d: Date) => new Date(Math.floor((d.getTime() + IST) / DAY) * DAY - IST);
const istKey = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const istMonthStart = (d: Date, offset = 0) => {
  const x = new Date(d.getTime() + IST);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + offset, 1) - IST);
};

export type Range = 'today' | '7d' | '30d' | 'month' | 'lastMonth';
const RANGES: Range[] = ['today', '7d', '30d', 'month', 'lastMonth'];

function resolveRange(r: string | undefined, now: Date) {
  const range = (RANGES as string[]).includes(r ?? '') ? (r as Range) : '30d';
  const today = istDayStart(now);
  let start: Date;
  let end = now;
  if (range === 'today') start = today;
  else if (range === '7d') start = new Date(today.getTime() - 6 * DAY);
  else if (range === '30d') start = new Date(today.getTime() - 29 * DAY);
  else if (range === 'month') start = istMonthStart(now);
  else { start = istMonthStart(now, -1); end = istMonthStart(now); }
  const len = end.getTime() - start.getTime();
  return { range, start, end, prevStart: new Date(start.getTime() - len), prevEnd: start };
}

const WON = ['WON', 'COMPLETED'];
const LOST = ['LOST'];
const CLOSED = [...WON, ...LOST];
const STAGES: { key: string; label: string; statuses: string[] }[] = [
  { key: 'new', label: 'New', statuses: ['NEW', 'PENDING'] },
  { key: 'contacted', label: 'Contacted / follow-up', statuses: ['CONTACTED', 'FIRST_FOLLOWUP', 'LATER_FOLLOWUP'] },
  { key: 'qualified', label: 'Qualified', statuses: ['QUALIFIED'] },
  { key: 'proposal', label: 'Proposal / negotiation', statuses: ['PROPOSAL', 'PROPOSAL_REQUESTED', 'PROPOSAL_GIVEN', 'NEGOTIATION'] },
  { key: 'won', label: 'Won', statuses: WON },
  { key: 'lost', label: 'Lost', statuses: LOST },
];

const SALES_ROLES = ['SALES_HEAD', 'BDE', 'BDM'];
const num = (d: unknown) => (d === null || d === undefined ? 0 : Number(d));
const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const inRange = (d: Date | null | undefined, s: Date, e: Date) => !!d && d >= s && d < e;

type Emp = {
  id: string; name: string; role: string; avatarUrl: string | null;
  online: boolean; checkIn: string | null; reportToday: boolean;
  leadsNew: number; leadsOpen: number; won: number; lost: number; revenue: number; convRate: number;
  followupsDone: number; followupsOverdue: number;
  tasksDone: number; tasksOnTime: number; tasksPending: number; tasksOverdue: number; onTimeRate: number;
  hours: number;
};

export const adminDashboardService = {
  /** Every open task (To do / In progress) with who it belongs to, for the "Pending tasks" list */
  async pendingTasks(req: AuthRequest) {
    const actor = req.user!;
    const org: any = actor.role === 'ADMIN' ? {} : { organizationId: actor.organizationId };
    const tasks = await prisma.task.findMany({
      where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] as any } },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true, title: true, status: true, priority: true, dueAt: true, createdAt: true, acceptance: true, reviewStatus: true,
        assignedTo: { select: { id: true, name: true, role: { select: { name: true } } } },
        createdBy: { select: { name: true } },
      },
    });
    return tasks.map((t: any) => ({
      id: t.id, title: t.title, status: t.status, priority: t.priority, dueAt: t.dueAt, createdAt: t.createdAt,
      acceptance: t.acceptance, reviewStatus: t.reviewStatus,
      userId: t.assignedTo?.id ?? null, userName: t.assignedTo?.name ?? null, userRole: t.assignedTo?.role?.name ?? null,
      createdBy: t.createdBy?.name ?? null,
    }));
  },

  async overview(req: AuthRequest) {
    const actor = req.user!;
    const org: any = actor.role === 'ADMIN' ? {} : { organizationId: actor.organizationId };
    const now = new Date();
    const { range, start, end, prevStart, prevEnd } = resolveRange(String(req.query.range ?? ''), now);
    const today = istDayStart(now);
    const tomorrow = new Date(today.getTime() + DAY);
    const staleCutoff = new Date(now.getTime() - 3 * DAY);
    const trendStart = new Date(Math.min(start.getTime(), today.getTime() - 13 * DAY));

    const [
      users, leadsInWindow, closedInWindow, pipelineRaw, openValue,
      followupsDoneRaw, followupsOverdueRaw, followupsToday,
      tasksDoneRaw, tasksOpenRaw, tasksReview,
      reports, attendance, apptsToday, apptsPending,
      hotStale, unassigned, recent,
    ] = await Promise.all([
      prisma.user.findMany({ where: { ...org, status: 'ACTIVE' as any }, select: { id: true, name: true, avatarUrl: true, role: { select: { name: true } } } }),
      prisma.lead.findMany({ where: { ...org, createdAt: { gte: new Date(Math.min(trendStart.getTime(), prevStart.getTime())) } }, select: { createdAt: true, source: true, assignedToId: true, status: true } }),
      prisma.lead.findMany({ where: { ...org, status: { in: CLOSED as any }, updatedAt: { gte: new Date(Math.min(trendStart.getTime(), prevStart.getTime())) } }, select: { status: true, value: true, assignedToId: true, updatedAt: true, source: true } }),
      prisma.lead.groupBy({ by: ['status'], where: org, _count: { _all: true } }),
      prisma.lead.aggregate({ where: { ...org, status: { notIn: CLOSED as any } }, _sum: { value: true } }),
      prisma.followup.groupBy({ by: ['assignedToId'], where: { ...org, status: 'COMPLETED' as any, completedAt: { gte: start, lt: end } }, _count: { _all: true } }),
      prisma.followup.groupBy({ by: ['assignedToId'], where: { ...org, status: 'PENDING' as any, dueAt: { lt: now } }, _count: { _all: true } }),
      prisma.followup.findMany({ where: { ...org, status: 'PENDING' as any, dueAt: { gte: today, lt: tomorrow } }, orderBy: { dueAt: 'asc' }, take: 20, select: { id: true, title: true, dueAt: true, lead: { select: { id: true, name: true } }, assignedTo: { select: { name: true } } } }),
      prisma.task.findMany({ where: { ...org, status: 'DONE' as any, completedAt: { gte: start, lt: end } }, select: { assignedToId: true, completedAt: true, dueAt: true } }),
      prisma.task.findMany({ where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] as any } }, select: { assignedToId: true, dueAt: true } }),
      prisma.task.count({ where: { ...org, reviewStatus: 'PENDING_REVIEW' as any } }),
      prisma.dailyReport.findMany({ where: { ...org, date: { gte: new Date(Math.min(start.getTime(), today.getTime())), lt: end > tomorrow ? end : tomorrow } }, select: { employeeId: true, date: true, timeSpent: true } }),
      prisma.attendance.findMany({ where: { ...org, checkIn: { gte: today } }, orderBy: { checkIn: 'asc' }, select: { userId: true, checkIn: true, checkOut: true, status: true } }),
      prisma.appointment.findMany({ where: { ...org, startAt: { gte: today, lt: tomorrow }, status: { notIn: ['CANCELLED', 'DECLINED'] as any } }, orderBy: { startAt: 'asc' }, take: 20, select: { id: true, title: true, startAt: true, status: true, lead: { select: { name: true } }, assignedTo: { select: { name: true } } } }),
      prisma.appointment.count({ where: { ...org, status: 'PENDING' as any } }),
      prisma.lead.count({ where: { ...org, priority: 'HOT' as any, status: { notIn: CLOSED as any }, updatedAt: { lt: staleCutoff } } }),
      prisma.lead.count({ where: { ...org, assignedToId: null, status: { notIn: CLOSED as any } } }),
      prisma.activity.findMany({ where: org, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, type: true, title: true, createdAt: true, userId: true } }),
    ]);

    const created = (s: Date, e: Date) => leadsInWindow.filter((l) => inRange(l.createdAt, s, e));
    const closed = (s: Date, e: Date) => closedInWindow.filter((l) => inRange(l.updatedAt, s, e));
    const wonIn = (s: Date, e: Date) => closed(s, e).filter((l) => WON.includes(l.status));
    const sumValue = (ls: { value: unknown }[]) => ls.reduce((t, l) => t + num(l.value), 0);

    const curWon = wonIn(start, end);
    const prevWon = wonIn(prevStart, prevEnd);
    const curLost = closed(start, end).length - curWon.length;
    const prevLost = closed(prevStart, prevEnd).length - prevWon.length;
    const tasksOnTime = tasksDoneRaw.filter((t) => !t.dueAt || (t.completedAt && t.completedAt <= t.dueAt)).length;
    const reportsInRange = reports.filter((r) => inRange(r.date, start, end));
    const hoursLogged = reportsInRange.reduce((t, r) => t + (r.timeSpent ?? 0), 0);

    const kpis = {
      revenue: { value: r2(sumValue(curWon)), prev: r2(sumValue(prevWon)) },
      converted: { value: curWon.length, prev: prevWon.length, rate: pct(curWon.length, curWon.length + curLost), prevRate: pct(prevWon.length, prevWon.length + prevLost) },
      newLeads: { value: created(start, end).length, prev: created(prevStart, prevEnd).length },
      tasksDone: { value: tasksDoneRaw.length, onTimeRate: pct(tasksOnTime, tasksDoneRaw.length) },
      openPipeline: r2(num(openValue._sum.value)),
      followupsToday: followupsToday.length,
      followupsOverdue: followupsOverdueRaw.reduce((t, f) => t + f._count._all, 0),
      tasksOverdue: tasksOpenRaw.filter((t) => t.dueAt && t.dueAt < now).length,
      tasksOpen: tasksOpenRaw.length,
      hoursLogged: r2(hoursLogged),
      presentToday: new Set(attendance.map((a) => a.userId)).size,
      teamSize: users.length,
    };

    const trend: { key: string; label: string; added: number; won: number }[] = [];
    for (let d = istDayStart(trendStart); d < end; d = new Date(d.getTime() + DAY)) {
      trend.push({ key: istKey(d), label: new Date(d.getTime() + IST).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), added: 0, won: 0 });
    }
    const tIdx = new Map(trend.map((t, i) => [t.key, i]));
    for (const l of leadsInWindow) { const i = tIdx.get(istKey(l.createdAt)); if (i !== undefined) trend[i].added++; }
    for (const l of closedInWindow) if (WON.includes(l.status)) { const i = tIdx.get(istKey(l.updatedAt)); if (i !== undefined) trend[i].won++; }

    const statusCount = new Map((pipelineRaw as any[]).map((r) => [String(r.status), Number(r._count._all)]));
    const pipeline = STAGES.map((s) => ({ key: s.key, label: s.label, count: s.statuses.reduce((t, st) => t + (statusCount.get(st) ?? 0), 0) }));

    const srcMap = new Map<string, { label: string; leads: number; won: number }>();
    const src = (s: string | null) => {
      const label = (s ?? '').trim() || 'Not set';
      const k = label.toLowerCase();
      if (!srcMap.has(k)) srcMap.set(k, { label, leads: 0, won: 0 });
      return srcMap.get(k)!;
    };
    for (const l of created(start, end)) src(l.source).leads++;
    for (const l of curWon) src(l.source).won++;
    const sources = [...srcMap.values()].sort((a, b) => b.leads - a.leads || b.won - a.won).slice(0, 6);

    const emp = new Map<string, Emp>();
    for (const u of users as any[]) {
      emp.set(u.id, {
        id: u.id, name: u.name, role: u.role?.name ?? '', avatarUrl: u.avatarUrl ?? null,
        online: false, checkIn: null, reportToday: false,
        leadsNew: 0, leadsOpen: 0, won: 0, lost: 0, revenue: 0, convRate: 0,
        followupsDone: 0, followupsOverdue: 0,
        tasksDone: 0, tasksOnTime: 0, tasksPending: 0, tasksOverdue: 0, onTimeRate: 0, hours: 0,
      });
    }
    const E = (id: string | null | undefined) => (id ? emp.get(id) : undefined);
    for (const l of created(start, end)) { const e = E(l.assignedToId); if (e) e.leadsNew++; }
    for (const l of closed(start, end)) {
      const e = E(l.assignedToId); if (!e) continue;
      if (WON.includes(l.status)) { e.won++; e.revenue += num(l.value); } else e.lost++;
    }
    for (const f of followupsDoneRaw) { const e = E(f.assignedToId); if (e) e.followupsDone = f._count._all; }
    for (const f of followupsOverdueRaw) { const e = E(f.assignedToId); if (e) e.followupsOverdue = f._count._all; }
    for (const t of tasksDoneRaw) {
      const e = E(t.assignedToId); if (!e) continue;
      e.tasksDone++;
      if (!t.dueAt || (t.completedAt && t.completedAt <= t.dueAt)) e.tasksOnTime++;
    }
    for (const t of tasksOpenRaw) {
      const e = E(t.assignedToId); if (!e) continue;
      e.tasksPending++;
      if (t.dueAt && t.dueAt < now) e.tasksOverdue++;
    }
    for (const r of reportsInRange) { const e = E(r.employeeId); if (e) e.hours += r.timeSpent ?? 0; }
    const reportedToday = new Set(reports.filter((r) => r.date >= today && r.date < tomorrow).map((r) => r.employeeId));
    for (const a of attendance) {
      const e = E(a.userId); if (!e) continue;
      if (!e.checkIn) e.checkIn = a.checkIn.toISOString();
      if (!a.checkOut && a.status === 'ACTIVE') e.online = true;
    }
    const employees = [...emp.values()]
      .filter((e) => !['ADMIN', 'CEO'].includes(e.role))
      .map((e) => ({
        ...e,
        reportToday: reportedToday.has(e.id),
        revenue: r2(e.revenue),
        hours: r2(e.hours),
        convRate: pct(e.won, e.won + e.lost),
        onTimeRate: pct(e.tasksOnTime, e.tasksDone),
        isSales: SALES_ROLES.includes(e.role),
      }))
      .sort((a, b) => b.revenue - a.revenue || b.won - a.won || b.tasksDone - a.tasksDone || a.name.localeCompare(b.name));

    const missingReports = employees.filter((e) => !e.isSales && e.checkIn && !e.reportToday).length;

    const alerts = [
      { key: 'hotStale', label: 'Hot leads untouched for 3+ days', count: hotStale, href: '/leads', tone: 'critical' },
      { key: 'followupsOverdue', label: 'Overdue follow-ups', count: kpis.followupsOverdue, href: '/followups', tone: 'critical' },
      { key: 'tasksOverdue', label: 'Overdue tasks', count: kpis.tasksOverdue, href: '/tasks', tone: 'warning' },
      { key: 'review', label: 'Tasks waiting for review', count: tasksReview, href: '/tasks', tone: 'info' },
      { key: 'appts', label: 'Appointments to approve', count: apptsPending, href: '/appointments', tone: 'info' },
      { key: 'pendingTasks', label: 'Pending tasks', count: tasksOpenRaw.length, href: '/tasks', tone: 'warning' },
      { key: 'reports', label: "Today's daily reports missing", count: missingReports, href: '/daily-reports', tone: 'warning' },
    ].filter((a) => a.count > 0);

    const agenda = [
      ...followupsToday.map((f: any) => ({
        id: 'f' + f.id, kind: 'followup', time: f.dueAt, title: f.lead?.name ? `${f.title} · ${f.lead.name}` : f.title,
        who: f.assignedTo?.name ?? null, status: 'PENDING', overdue: f.dueAt < now,
      })),
      ...apptsToday.map((a: any) => ({
        id: 'a' + a.id, kind: 'appointment', time: a.startAt, title: a.lead?.name ? `${a.title} · ${a.lead.name}` : a.title,
        who: a.assignedTo?.name ?? null, status: String(a.status), overdue: false,
      })),
    ].sort((a, b) => +new Date(a.time) - +new Date(b.time));

    const actorIds = [...new Set(recent.map((a: any) => a.userId).filter(Boolean))] as string[];
    const nameOf = new Map(((users as any[]).map((u) => [u.id, u.name]) as [string, string][]));
    const missingIds = actorIds.filter((id) => !nameOf.has(id));
    if (missingIds.length) {
      for (const u of await prisma.user.findMany({ where: { id: { in: missingIds } }, select: { id: true, name: true } })) nameOf.set(u.id, u.name);
    }

    return {
      range, start, end, generatedAt: now,
      kpis, alerts, trend, pipeline, sources, employees, agenda,
      recentActivity: recent.map((a: any) => ({ id: a.id, type: a.type, title: a.title, createdAt: a.createdAt, actorName: a.userId ? nameOf.get(a.userId) ?? null : null })),
    };
  },
};