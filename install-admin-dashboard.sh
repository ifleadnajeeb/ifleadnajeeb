#!/usr/bin/env bash
# Installs the Admin "God-View" dashboard. Run from the ifleads folder:  bash install-admin-dashboard.sh
set -euo pipefail
if [ ! -d backend/src/modules/dashboard ] || [ ! -d frontend/src/features/dashboard/pages ]; then
  echo "Run this from the ifleads folder (the one that contains backend/ and frontend/)."; exit 1
fi
echo 'writing backend/src/modules/dashboard/admin-dashboard.service.ts'
cat > 'backend/src/modules/dashboard/admin-dashboard.service.ts' <<'__ADMIN_DASH_EOF__'
import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { CATEGORY_LABELS, normalizeCategory } from '../workflows/workflow.constants.js';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Refunds count negative, failed payments are ignored (same rule as the Payments module). */
function signed(p: { amount: any; type: string; status?: string | null }) {
  if (p.status && p.status !== 'SUCCESS') return 0;
  const a = Number(p.amount);
  return p.type === 'REFUND' ? -Math.abs(a) : a;
}

/** 'YYYY-MM' of a date in IST (payments are stored at IST midnight). */
const istMonth = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

export const adminDashboardService = {
  async overview(req: AuthRequest) {
    const actor = req.user!;
    // ADMIN sees every organization; CEO sees their own.
    const org: any = actor.role === 'ADMIN' ? {} : { organizationId: actor.organizationId };

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [pipelineRaw, wonByOwner, customerCount, newCustomers, pendingTasks, overdueTasks, customers, recent] = await Promise.all([
      prisma.lead.groupBy({ by: ['status'], where: org, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['assignedToId'], where: { ...org, status: 'WON' }, _count: { _all: true } }),
      prisma.customer.count({ where: org }),
      prisma.customer.count({ where: { ...org, createdAt: { gte: monthStart } } }),
      prisma.task.count({ where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] } } }),
      prisma.task.count({ where: { ...org, status: { in: ['TODO', 'IN_PROGRESS'] }, dueAt: { lt: startOfToday } } }),
      prisma.customer.findMany({
        where: org,
        select: {
          id: true, businessType: true, ownerId: true, projectAmount: true,
          payments: { select: { amount: true, type: true, status: true, paymentDate: true } },
        },
      }),
      prisma.activity.findMany({
        where: org,
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, type: true, title: true, createdAt: true, userId: true },
      }),
    ]);

    // ── Lead pipeline ──
    const pipeline = pipelineRaw
      .map((r: any) => ({ status: r.status as string, count: r._count._all as number }))
      .sort((a, b) => a.status.localeCompare(b.status));
    const countOf = (s: string) => pipeline.find((p) => p.status === s)?.count ?? 0;
    const wonLeads = countOf('WON');
    const lostLeads = countOf('LOST');
    const activeLeads = pipeline.filter((p) => p.status !== 'WON' && p.status !== 'LOST').reduce((t, p) => t + p.count, 0);

    // ── Revenue (collected payments) ──
    const months: { key: string; label: string; collected: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 15);
      months.push({ key: istMonth(d), label: d.toLocaleString('en-US', { month: 'short' }), collected: 0 });
    }
    const thisMonthKey = months[5].key;
    const lastMonthKey = months[4].key;

    let revenue = 0;
    let outstanding = 0;
    const byService = new Map<string, { key: string; label: string; collected: number; contracted: number; customers: number }>();
    const byOwner = new Map<string, { revenue: number; customers: number }>();

    for (const c of customers) {
      const collected = c.payments.reduce((t, p) => t + signed(p), 0);
      revenue += collected;
      const contracted = c.projectAmount === null ? 0 : Number(c.projectAmount);
      if (contracted > collected) outstanding += contracted - collected;

      for (const p of c.payments) {
        const m = months.find((x) => x.key === istMonth(new Date(p.paymentDate)));
        if (m) m.collected += signed(p);
      }

      const cat = normalizeCategory(c.businessType) ?? 'NONE';
      if (!byService.has(cat)) {
        byService.set(cat, { key: cat, label: (CATEGORY_LABELS as any)[cat] ?? 'Not set', collected: 0, contracted: 0, customers: 0 });
      }
      const s = byService.get(cat)!;
      s.collected += collected;
      s.contracted += contracted;
      s.customers += 1;

      if (c.ownerId) {
        const o = byOwner.get(c.ownerId) ?? { revenue: 0, customers: 0 };
        o.revenue += collected;
        o.customers += 1;
        byOwner.set(c.ownerId, o);
      }
    }

    // ── Leaderboard: revenue collected from own customers, then won deals ──
    const wonMap = new Map<string, number>();
    for (const w of wonByOwner as any[]) if (w.assignedToId) wonMap.set(w.assignedToId, w._count._all);
    const userIds = [...new Set([...byOwner.keys(), ...wonMap.keys(), ...recent.map((a) => a.userId).filter(Boolean) as string[]])];
    const users = userIds.length
      ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(users.map((u) => [u.id, u.name]));

    const leaderboard = [...new Set([...byOwner.keys(), ...wonMap.keys()])]
      .map((id) => ({
        id,
        name: nameOf.get(id) ?? 'Unknown',
        revenue: round2(byOwner.get(id)?.revenue ?? 0),
        customers: byOwner.get(id)?.customers ?? 0,
        wonDeals: wonMap.get(id) ?? 0,
      }))
      .filter((r) => r.revenue > 0 || r.wonDeals > 0)
      .sort((a, b) => b.revenue - a.revenue || b.wonDeals - a.wonDeals)
      .slice(0, 5);

    return {
      kpis: {
        revenue: round2(revenue),
        revenueThisMonth: round2(months.find((m) => m.key === thisMonthKey)!.collected),
        revenueLastMonth: round2(months.find((m) => m.key === lastMonthKey)!.collected),
        outstanding: round2(outstanding),
        activeLeads,
        wonLeads,
        lostLeads,
        winRate: wonLeads + lostLeads > 0 ? Math.round((wonLeads / (wonLeads + lostLeads)) * 100) : 0,
        customers: customerCount,
        newCustomers,
        pendingTasks,
        overdueTasks,
      },
      pipeline,
      monthly: months.map((m) => ({ ...m, collected: round2(m.collected) })),
      revenueByService: [...byService.values()]
        .map((s) => ({ ...s, collected: round2(s.collected), contracted: round2(s.contracted) }))
        .sort((a, b) => b.collected - a.collected),
      leaderboard,
      recentActivity: recent.map((a) => ({
        id: a.id, type: a.type, title: a.title, createdAt: a.createdAt,
        actorName: a.userId ? nameOf.get(a.userId) ?? null : null,
      })),
    };
  },
};
__ADMIN_DASH_EOF__
echo 'writing backend/src/modules/dashboard/admin-dashboard.routes.ts'
cat > 'backend/src/modules/dashboard/admin-dashboard.routes.ts' <<'__ADMIN_DASH_EOF__'
import { Router, Response, NextFunction } from 'express';
import { authenticate, AuthRequest } from '../../middleware/auth.middleware.js';
import { ForbiddenError } from '../../shared/errors.js';
import { adminDashboardService } from './admin-dashboard.service.js';

const router = Router();
router.use(authenticate);

// GET /api/dashboard/admin — organization-wide numbers for Admin and CEO
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!['ADMIN', 'CEO'].includes(req.user?.role ?? '')) {
      throw new ForbiddenError('The admin dashboard is available to Admin and CEO only');
    }
    res.json({ data: await adminDashboardService.overview(req) });
  } catch (e) {
    next(e);
  }
});

export default router;
__ADMIN_DASH_EOF__
echo 'writing frontend/src/features/dashboard/pages/AdminDashboard.tsx'
cat > 'frontend/src/features/dashboard/pages/AdminDashboard.tsx' <<'__ADMIN_DASH_EOF__'
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { motion, animate, type Variants } from 'framer-motion';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  PieChart, Pie, Cell, BarChart, Bar, LabelList,
} from 'recharts';
import {
  Wallet, Users, UserSquare, CheckSquare, Activity, Trophy, TrendingUp, TrendingDown, PieChart as PieIcon, BarChart3,
} from 'lucide-react';
import { api } from '@/shared/api/client';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';

// ─── Types (mirror backend/src/modules/dashboard/admin-dashboard.service.ts) ───
interface AdminOverview {
  kpis: {
    revenue: number; revenueThisMonth: number; revenueLastMonth: number; outstanding: number;
    activeLeads: number; wonLeads: number; lostLeads: number; winRate: number;
    customers: number; newCustomers: number; pendingTasks: number; overdueTasks: number;
  };
  pipeline: { status: string; count: number }[];
  monthly: { key: string; label: string; collected: number }[];
  revenueByService: { key: string; label: string; collected: number; contracted: number; customers: number }[];
  leaderboard: { id: string; name: string; revenue: number; wonDeals: number; customers: number }[];
  recentActivity: { id: string; type: string; title: string; createdAt: string; actorName: string | null }[];
}

const fetchOverview = async (): Promise<AdminOverview> => (await api.get('/dashboard/admin')).data.data;

// ─── Colors ───
// Categorical order (validated for colour-blind separation). Assigned by a stable
// status order, never by rank, so a status keeps its colour as counts change.
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const OTHER = '#9ca3af';
const BRAND = '#e71d33';
const GRID = '#eef0f3';
const AXIS = '#6b7280';

// ─── Formatting ───
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const inrShort = (n: number) =>
  '₹' + new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pretty = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

// ─── Motion ───
const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.08 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } },
};

function CountUp({ value, format = (n: number) => Math.round(n).toLocaleString('en-IN') }: { value: number; format?: (n: number) => string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    const controls = animate(0, value, { duration: 1.1, ease: 'easeOut', onUpdate: setDisplay });
    return () => controls.stop();
  }, [value]);
  return <>{format(display)}</>;
}

const tooltipStyle = {
  contentStyle: { borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12, boxShadow: '0 4px 16px rgba(0,0,0,0.06)' },
  labelStyle: { color: '#111827', fontWeight: 600 },
  itemStyle: { color: '#374151' },
};

export default function AdminDashboard() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-admin'],
    queryFn: fetchOverview,
    refetchInterval: 60_000, // keeps the activity feed live
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return (
      <div className="bg-white border border-ink-border rounded-xl p-10 text-center text-sm text-ink-muted">
        Could not load the dashboard.{' '}
        <button onClick={() => refetch()} className="text-brand font-medium hover:underline">Try again</button>
      </div>
    );
  }

  const k = data.kpis;
  const monthDelta = k.revenueLastMonth > 0 ? Math.round(((k.revenueThisMonth - k.revenueLastMonth) / k.revenueLastMonth) * 100) : null;

  return (
    <motion.div className="space-y-6 pb-10" variants={container} initial="hidden" animate="show">
      {/* Header */}
      <motion.div variants={item} className="flex flex-col md:flex-row md:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{greeting()}, {user?.name?.split(' ')[0]}</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">
            Company overview · {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <span className="inline-flex items-center gap-2 text-[12px] text-ink-muted">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
          </span>
          Live · refreshes every minute
        </span>
      </motion.div>

      {/* KPI cards */}
      <motion.div variants={container} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          icon={Wallet} tone="green" label="Total revenue collected" to="/payments"
          value={<CountUp value={k.revenue} format={inr} />}
          sub={
            <span className="inline-flex items-center gap-1">
              {inr(k.revenueThisMonth)} this month
              {monthDelta !== null && (
                <span className={cn('inline-flex items-center gap-0.5 font-semibold', monthDelta >= 0 ? 'text-green-700' : 'text-danger')}>
                  {monthDelta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {Math.abs(monthDelta)}%
                </span>
              )}
            </span>
          }
          footer={k.outstanding > 0 ? `${inr(k.outstanding)} still to collect` : undefined}
        />
        <KpiCard
          icon={Users} tone="blue" label="Active leads" to="/leads"
          value={<CountUp value={k.activeLeads} />}
          sub={`${k.wonLeads} won · ${k.lostLeads} lost`}
          footer={`${k.winRate}% win rate on closed leads`}
        />
        <KpiCard
          icon={UserSquare} tone="purple" label="Total customers" to="/customers"
          value={<CountUp value={k.customers} />}
          sub={`+${k.newCustomers} this month`}
        />
        <KpiCard
          icon={CheckSquare} tone="amber" label="Pending tasks" to="/tasks"
          value={<CountUp value={k.pendingTasks} />}
          sub={k.overdueTasks > 0 ? <span className="text-danger font-medium">{k.overdueTasks} overdue</span> : 'Nothing overdue'}
        />
      </motion.div>

      {/* Revenue trend + pipeline */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel className="xl:col-span-2" icon={TrendingUp} title="Revenue collected" subtitle="Last 6 months">
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthly} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={BRAND} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={inrShort} width={56} />
                <Tooltip {...tooltipStyle} formatter={(v: any) => [inr(Number(v)), 'Collected']} cursor={{ stroke: '#d1d5db' }} />
                <Area
                  type="monotone" dataKey="collected" stroke={BRAND} strokeWidth={2} fill="url(#revFill)"
                  dot={{ r: 4, fill: BRAND, stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2 }}
                  animationDuration={1200}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel icon={PieIcon} title="Lead pipeline" subtitle="All leads by status">
          <PipelineDonut pipeline={data.pipeline} />
        </Panel>
      </div>

      {/* Revenue by service + leaderboard */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel className="xl:col-span-2" icon={BarChart3} title="Revenue by service" subtitle="Collected so far, by business category">
          {data.revenueByService.length === 0 ? (
            <Empty>No customers with payments yet.</Empty>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.revenueByService} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={inrShort} width={56} />
                  <Tooltip
                    {...tooltipStyle}
                    cursor={{ fill: 'rgba(231,29,51,0.06)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const s = payload[0].payload as AdminOverview['revenueByService'][number];
                      return (
                        <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-[12px]">
                          <div className="font-semibold text-ink mb-1">{s.label}</div>
                          <div className="text-ink">Collected: <b>{inr(s.collected)}</b></div>
                          <div className="text-ink-muted">Project value: {inr(s.contracted)}</div>
                          <div className="text-ink-muted">{s.customers} customer{s.customers === 1 ? '' : 's'}</div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="collected" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={56} animationDuration={1000}>
                    <LabelList dataKey="collected" position="top" formatter={(v: any) => inrShort(Number(v))} style={{ fill: '#374151', fontSize: 12, fontWeight: 600 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel icon={Trophy} title="Team leaderboard" subtitle="Revenue from own customers, then won deals">
          <Leaderboard rows={data.leaderboard} />
        </Panel>
      </div>

      {/* Activity feed */}
      <Panel icon={Activity} title="Recent activity" subtitle="Latest actions across the system">
        {data.recentActivity.length === 0 ? (
          <Empty>No activity yet.</Empty>
        ) : (
          <motion.ul variants={container} initial="hidden" animate="show" className="divide-y divide-ink-border">
            {data.recentActivity.map((a) => (
              <motion.li key={a.id} variants={item} className="flex items-start gap-3 py-2.5">
                <div className="w-8 h-8 rounded-full bg-brand-light text-brand flex items-center justify-center text-[12px] font-bold shrink-0">
                  {(a.actorName ?? 'S').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-ink truncate">{a.title}</div>
                  <div className="text-[11.5px] text-ink-muted">{a.actorName ?? 'System'} · {pretty(a.type.split('.')[0])}</div>
                </div>
                <span className="text-[11.5px] text-ink-muted whitespace-nowrap">{timeAgo(a.createdAt)}</span>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </Panel>
    </motion.div>
  );
}

// ─── Pieces ───

const TONES = {
  green: 'bg-green-50 text-green-600',
  blue: 'bg-blue-50 text-blue-600',
  purple: 'bg-purple-50 text-purple-600',
  amber: 'bg-amber-50 text-amber-600',
};

function KpiCard({
  icon: Icon, tone, label, value, sub, footer, to,
}: { icon: typeof Wallet; tone: keyof typeof TONES; label: string; value: ReactNode; sub?: ReactNode; footer?: string; to?: string }) {
  const body = (
    <motion.div
      variants={item}
      whileHover={{ y: -3, boxShadow: '0 10px 30px rgba(0,0,0,0.07)' }}
      className="h-full bg-white border border-ink-border rounded-xl p-5 shadow-sm"
    >
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-ink-muted uppercase tracking-wider">{label}</p>
          <h2 className="text-[26px] font-bold text-ink mt-1 tabular-nums truncate">{value}</h2>
        </div>
        <div className={cn('p-2 rounded-lg shrink-0', TONES[tone])}><Icon className="w-5 h-5" /></div>
      </div>
      {sub && <div className="text-[12.5px] text-ink-muted mt-1">{sub}</div>}
      {footer && <div className="text-[11.5px] text-ink-muted mt-2 pt-2 border-t border-ink-border">{footer}</div>}
    </motion.div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}

function Panel({
  icon: Icon, title, subtitle, className, children,
}: { icon: typeof Wallet; title: string; subtitle?: string; className?: string; children: ReactNode }) {
  return (
    <motion.section variants={item} initial="hidden" animate="show" className={cn('bg-white border border-ink-border rounded-xl shadow-sm p-5', className)}>
      <div className="flex items-center gap-2 mb-4">
        <Icon className="w-4 h-4 text-brand" />
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {subtitle && <span className="text-[12px] text-ink-muted ml-1">· {subtitle}</span>}
      </div>
      {children}
    </motion.section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="h-[200px] flex items-center justify-center text-sm text-ink-muted">{children}</div>;
}

function PipelineDonut({ pipeline }: { pipeline: AdminOverview['pipeline'] }) {
  const total = pipeline.reduce((t, p) => t + p.count, 0);
  if (!total) return <Empty>No leads yet.</Empty>;

  // pipeline arrives in a stable (alphabetical) order → colour follows the status.
  // More than six statuses fold into "Other" rather than inventing new hues.
  const top = pipeline.slice(0, SERIES.length).map((p, i) => ({ name: pretty(p.status), value: p.count, color: SERIES[i] }));
  const rest = pipeline.slice(SERIES.length).reduce((t, p) => t + p.count, 0);
  const slices = rest ? [...top, { name: 'Other', value: rest, color: OTHER }] : top;

  return (
    <div>
      <div className="relative h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices} dataKey="value" nameKey="name" innerRadius={58} outerRadius={82}
              paddingAngle={slices.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} animationDuration={1000}
            >
              {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v: any, n: any) => [`${v} (${Math.round((Number(v) / total) * 100)}%)`, String(n)]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-[22px] font-bold text-ink tabular-nums">{total}</div>
          <div className="text-[11px] text-ink-muted">leads</div>
        </div>
      </div>
      {/* Legend with values — identity is never colour alone */}
      <ul className="mt-3 space-y-1.5">
        {slices.map((s) => (
          <li key={s.name} className="flex items-center gap-2 text-[12.5px]">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
            <span className="text-ink flex-1 truncate">{s.name}</span>
            <span className="text-ink font-semibold tabular-nums">{s.value}</span>
            <span className="text-ink-muted w-10 text-right tabular-nums">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const MEDALS = ['🥇', '🥈', '🥉'];

function Leaderboard({ rows }: { rows: AdminOverview['leaderboard'] }) {
  if (!rows.length) return <Empty>No won deals or payments yet.</Empty>;
  const top = rows.slice(0, 3);
  const best = Math.max(...top.map((r) => r.revenue), 1);
  return (
    <motion.ol variants={container} initial="hidden" animate="show" className="space-y-3">
      {top.map((r, i) => (
        <motion.li
          key={r.id} variants={item}
          className={cn('rounded-lg border p-3', i === 0 ? 'border-amber-200 bg-amber-50/60' : 'border-ink-border bg-white')}
        >
          <div className="flex items-center gap-3">
            <span className="text-[22px] leading-none w-7 text-center" aria-label={`Rank ${i + 1}`}>{MEDALS[i]}</span>
            <div className="w-9 h-9 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[13px] shrink-0">
              {r.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[13.5px] text-ink truncate">{r.name}</div>
              <div className="text-[11.5px] text-ink-muted">{r.wonDeals} won deal{r.wonDeals === 1 ? '' : 's'} · {r.customers} customer{r.customers === 1 ? '' : 's'}</div>
            </div>
            <div className="text-right">
              <div className="font-bold text-[14px] text-ink tabular-nums">{inrShort(r.revenue)}</div>
              <div className="text-[10.5px] text-ink-muted">collected</div>
            </div>
          </div>
          <div className="mt-2 h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <motion.div
              className="h-full rounded-full" style={{ background: BRAND }}
              initial={{ width: 0 }} animate={{ width: `${(r.revenue / best) * 100}%` }}
              transition={{ duration: 1, delay: 0.3 + i * 0.1, ease: 'easeOut' }}
            />
          </div>
        </motion.li>
      ))}
    </motion.ol>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-8 w-64 bg-gray-200 rounded" />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-[120px] bg-white border border-ink-border rounded-xl" />)}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 h-[320px] bg-white border border-ink-border rounded-xl" />
        <div className="h-[320px] bg-white border border-ink-border rounded-xl" />
      </div>
    </div>
  );
}
__ADMIN_DASH_EOF__

# backend/src/app.ts — mount GET /api/dashboard/admin
APP=backend/src/app.ts
if ! grep -q "admin-dashboard.routes" "$APP"; then
  sed -i "/import dashboardRoutes from/a import adminDashboardRoutes from './modules/dashboard/admin-dashboard.routes.js';" "$APP"
  sed -i "/app.use('\/api\/dashboard', dashboardRoutes);/i app.use('/api/dashboard/admin', adminDashboardRoutes);" "$APP"
  echo "updated $APP"
fi
grep -q "adminDashboardRoutes)" "$APP" || { echo "!! Could not patch $APP automatically. Add these two lines by hand:"; echo "   import adminDashboardRoutes from './modules/dashboard/admin-dashboard.routes.js';"; echo "   app.use('/api/dashboard/admin', adminDashboardRoutes);   (before app.use('/api/dashboard', ...))"; }

# frontend DashboardHome.tsx — Admin & CEO get the new dashboard
HOME_TSX=frontend/src/features/dashboard/pages/DashboardHome.tsx
if ! grep -q "AdminDashboard" "$HOME_TSX"; then
  sed -i "/import EmployeeDashboard from/a import AdminDashboard from './AdminDashboard';" "$HOME_TSX"
  sed -i "/\/\/ Route to OP Manager Dashboard/i \  // Route to Admin / CEO God-View dashboard\n  if (['ADMIN', 'CEO'].includes(user.role)) {\n    return <AdminDashboard />;\n  }\n" "$HOME_TSX"
  echo "updated $HOME_TSX"
fi
grep -q "<AdminDashboard />" "$HOME_TSX" || echo "!! Could not patch $HOME_TSX automatically — add: if (['ADMIN','CEO'].includes(user.role)) return <AdminDashboard />;"

echo "installing chart + animation libraries…"
(cd frontend && npm install framer-motion recharts)
echo "Done. Restart the backend, then open the dashboard as Admin or CEO."
