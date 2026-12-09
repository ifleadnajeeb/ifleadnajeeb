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
          icon={Wallet} tone="green" label="Total revenue (won deals)" to="/leads"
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
          footer={k.outstanding > 0 ? `${inr(k.outstanding)} in open pipeline` : undefined}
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
        <Panel className="xl:col-span-2" icon={TrendingUp} title="Revenue won" subtitle="Last 6 months, by date the deal was won">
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
                <Tooltip {...tooltipStyle} formatter={(v: any) => [inr(Number(v)), 'Won']} cursor={{ stroke: '#d1d5db' }} />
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
        <Panel className="xl:col-span-2" icon={BarChart3} title="Revenue by service" subtitle="Won deal value by service (hover for open pipeline)">
          {data.revenueByService.length === 0 ? (
            <Empty>No won deals or open pipeline yet.</Empty>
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
                          <div className="text-ink">Won: <b>{inr(s.collected)}</b></div>
                          <div className="text-ink-muted">Open pipeline: {inr(s.contracted)}</div>
                          <div className="text-ink-muted">{s.customers} won deal{s.customers === 1 ? '' : 's'}</div>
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

        <Panel icon={Trophy} title="Team leaderboard" subtitle="Won deal value, then number of deals">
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
  if (!rows.length) return <Empty>No won deals yet.</Empty>;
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
              <div className="text-[10.5px] text-ink-muted">won</div>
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

// ─── Charts ───
function TrendChart({ data }: { data: Overview['trend'] }) {
  const total = data.reduce((t, d) => t + d.added + d.won, 0);
  if (!total) return <Empty>No leads added or won in this period.</Empty>;
  return (
    <div className="h-[260px] -ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gAdded" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={ADDED} stopOpacity={0.18} /><stop offset="100%" stopColor={ADDED} stopOpacity={0} /></linearGradient>
            <linearGradient id="gWon" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={WON} stopOpacity={0.22} /><stop offset="100%" stopColor={WON} stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} width={32} />
          <Tooltip
            cursor={{ stroke: '#d1d5db', strokeDasharray: '3 3' }}
            contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12, boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}
            labelStyle={{ color: '#111827', fontWeight: 600 }}
          />
          <Area type="monotone" dataKey="added" name="Added" stroke={ADDED} strokeWidth={2} fill="url(#gAdded)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} animationDuration={900} />
          <Area type="monotone" dataKey="won" name="Won" stroke={WON} strokeWidth={2} fill="url(#gWon)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} animationDuration={900} animationBegin={150} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Pipeline({ stages }: { stages: Overview['pipeline'] }) {
  const total = stages.reduce((t, s) => t + s.count, 0);
  if (!total) return <Empty>No leads yet.</Empty>;
  const max = Math.max(...stages.map((s) => s.count), 1);
  const color = (k: string) => (k === 'won' ? WON : k === 'lost' ? LOST : ADDED);
  return (
    <div className="space-y-3">
      {stages.map((s, i) => (
        <div key={s.key}>
          <div className="flex justify-between text-[12.5px] mb-1">
            <span className="text-ink">{s.label}</span>
            <span className="text-ink-muted tabular-nums"><b className="text-ink font-semibold">{s.count}</b> · {Math.round((s.count / total) * 100)}%</span>
          </div>
          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <motion.div
              className="h-full rounded-full" style={{ background: color(s.key), opacity: s.key === 'won' || s.key === 'lost' ? 1 : 0.55 + 0.15 * i }}
              initial={{ width: 0 }} animate={{ width: `${(s.count / max) * 100}%` }}
              transition={{ duration: 0.8, delay: 0.08 * i, ease: EASE }}
            />
          </div>
        </div>
      ))}
      <p className="text-[12px] text-ink-muted pt-1">{int(total)} leads in total</p>
    </div>
  );
}

function Sources({ rows }: { rows: Overview['sources'] }) {
  if (!rows.length) return <Empty>No new leads in this period.</Empty>;
  const max = Math.max(...rows.map((r) => r.leads), 1);
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={r.label}>
          <div className="flex justify-between text-[12.5px] mb-1">
            <span className="text-ink truncate pr-2">{r.label}</span>
            <span className="text-ink-muted tabular-nums shrink-0"><b className="text-ink font-semibold">{r.leads}</b> leads · {r.won} won</span>
          </div>
          <div className="relative h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: ADDED, opacity: 0.35 }}
              initial={{ width: 0 }} animate={{ width: `${(r.leads / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.06 * i, ease: EASE }} />
            <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: WON }}
              initial={{ width: 0 }} animate={{ width: `${(r.won / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.06 * i + 0.2, ease: EASE }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Team table ───
type View = 'sales' | 'ops' | 'all';
type Col = { key: string; label: string; value: (e: Employee) => number; render: (e: Employee, max: number) => ReactNode; bar?: string };

const COLS: Record<View, Col[]> = {
  sales: [
    { key: 'leadsNew', label: 'New leads', value: (e) => e.leadsNew, render: (e) => int(e.leadsNew) },
    { key: 'won', label: 'Won', value: (e) => e.won, render: (e) => <span className="font-semibold text-emerald-700">{e.won}</span> },
    { key: 'convRate', label: 'Win rate', value: (e) => e.convRate, render: (e) => (e.won + e.lost ? `${e.convRate}%` : '—') },
    { key: 'revenue', label: 'Revenue', value: (e) => e.revenue, render: (e) => inr(e.revenue), bar: WON },
    { key: 'followupsDone', label: 'Follow-ups done', value: (e) => e.followupsDone, render: (e) => int(e.followupsDone) },
    { key: 'followupsOverdue', label: 'Overdue', value: (e) => e.followupsOverdue, render: (e) => <Warn n={e.followupsOverdue} /> },
  ],
  ops: [
    { key: 'tasksDone', label: 'Tasks done', value: (e) => e.tasksDone, render: (e) => int(e.tasksDone), bar: ADDED },
    { key: 'onTimeRate', label: 'On time', value: (e) => e.onTimeRate, render: (e) => (e.tasksDone ? `${e.onTimeRate}%` : '—') },
    { key: 'tasksPending', label: 'Pending', value: (e) => e.tasksPending, render: (e) => int(e.tasksPending) },
    { key: 'tasksOverdue', label: 'Overdue', value: (e) => e.tasksOverdue, render: (e) => <Warn n={e.tasksOverdue} /> },
    { key: 'hours', label: 'Hours', value: (e) => e.hours, render: (e) => hrs(e.hours) },
    { key: 'reportToday', label: 'Report today', value: (e) => (e.reportToday ? 1 : 0), render: (e) => (e.reportToday ? <span className="text-emerald-700 font-medium">Sent</span> : <span className="text-ink-muted">—</span>) },
  ],
  all: [
    { key: 'won', label: 'Leads won', value: (e) => e.won, render: (e) => int(e.won) },
    { key: 'revenue', label: 'Revenue', value: (e) => e.revenue, render: (e) => inr(e.revenue), bar: WON },
    { key: 'tasksDone', label: 'Tasks done', value: (e) => e.tasksDone, render: (e) => int(e.tasksDone) },
    { key: 'overdue', label: 'Overdue items', value: (e) => e.tasksOverdue + e.followupsOverdue, render: (e) => <Warn n={e.tasksOverdue + e.followupsOverdue} /> },
    { key: 'hours', label: 'Hours', value: (e) => e.hours, render: (e) => hrs(e.hours) },
  ],
};

function Warn({ n }: { n: number }) {
  return n > 0 ? <span className="inline-flex min-w-[22px] justify-center rounded-full bg-red-50 text-red-700 font-semibold px-1.5">{n}</span> : <span className="text-ink-muted">0</span>;
}

function TeamTable({ employees }: { employees: Employee[] }) {
  const navigate = useNavigate();
  const hasSales = employees.some((e) => e.isSales);
  const hasOps = employees.some((e) => !e.isSales);
  const [view, setView] = useState<View>(hasSales ? 'sales' : 'ops');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const cols = COLS[view];

  const rows = useMemo(() => {
    let r = employees.filter((e) => (view === 'sales' ? e.isSales : view === 'ops' ? !e.isSales : true));
    if (q.trim()) r = r.filter((e) => e.name.toLowerCase().includes(q.trim().toLowerCase()) || pretty(e.role).toLowerCase().includes(q.trim().toLowerCase()));
    const col = cols.find((c) => c.key === sort?.key) ?? cols.find((c) => c.bar) ?? cols[0];
    const dir = sort?.dir ?? -1;
    return [...r].sort((a, b) => (col.value(a) - col.value(b)) * dir || a.name.localeCompare(b.name));
  }, [employees, view, q, sort, cols]);

  const maxOf = (c: Col) => Math.max(...rows.map(c.value), 1);
  const tabs: { id: View; label: string; count: number }[] = [
    ...(hasSales ? [{ id: 'sales' as View, label: 'Sales team', count: employees.filter((e) => e.isSales).length }] : []),
    ...(hasOps ? [{ id: 'ops' as View, label: 'Operations team', count: employees.filter((e) => !e.isSales).length }] : []),
    { id: 'all', label: 'Everyone', count: employees.length },
  ];

  if (!employees.length) return <Empty>No active employees yet.</Empty>;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div className="flex gap-1 border-b border-ink-border">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => { setView(t.id); setSort(null); }}
              className={cn('relative px-3 pb-2 pt-1 text-[13px] font-medium transition-colors', view === t.id ? 'text-ink' : 'text-ink-muted hover:text-ink')}>
              {t.label} <span className="text-[11.5px] text-ink-muted">({t.count})</span>
              {view === t.id && <motion.span layoutId="team-tab" className="absolute left-0 right-0 -bottom-px h-0.5 bg-brand rounded-full" />}
            </button>
          ))}
        </div>
        <label className="relative">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or role"
            className="pl-8 pr-3 py-1.5 text-[13px] border border-ink-border rounded-lg w-full sm:w-56 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand" />
        </label>
      </div>

      <div className="overflow-x-auto -mx-4">
        <table className="w-full text-[13px] min-w-[760px]">
          <thead>
            <tr className="text-left text-[11.5px] uppercase tracking-wide text-ink-muted border-b border-ink-border">
              <th className="font-medium px-4 py-2">Employee</th>
              {cols.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} className="font-medium px-3 py-2 text-right">
                    <button className="inline-flex items-center gap-0.5 hover:text-ink uppercase tracking-wide"
                      onClick={() => setSort(active ? { key: c.key, dir: sort!.dir === -1 ? 1 : -1 } : { key: c.key, dir: -1 })}>
                      {c.label}
                      {active ? (sort!.dir === -1 ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />) : <span className="w-3" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false} mode="popLayout">
              {rows.map((e, i) => (
                <motion.tr
                  key={e.id} layout
                  initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025 } }} exit={{ opacity: 0 }}
                  onClick={() => navigate(`/reports/user/${e.id}`)}
                  className="border-b border-ink-border/70 last:border-0 hover:bg-ink-bg cursor-pointer"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="relative shrink-0">
                        {e.avatarUrl
                          ? <img src={e.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover" />
                          : <div className="w-8 h-8 rounded-full bg-brand-light text-brand text-[11px] font-semibold flex items-center justify-center">{initials(e.name)}</div>}
                        <span className={cn('absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white', e.online ? 'bg-green-500' : e.checkIn ? 'bg-amber-400' : 'bg-gray-300')}
                          title={e.online ? 'Online now' : e.checkIn ? 'Checked in today, now away' : 'Not checked in today'} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{e.name}</div>
                        <div className="text-[11.5px] text-ink-muted truncate">
                          {pretty(e.role)}{e.checkIn ? ` · in at ${clock(e.checkIn)}` : ' · not checked in'}
                        </div>
                      </div>
                    </div>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className="px-3 py-2.5 text-right tabular-nums text-ink">
                      {c.bar ? (
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden hidden md:block">
                            <motion.div className="h-full rounded-full" style={{ background: c.bar }} initial={{ width: 0 }} animate={{ width: `${(c.value(e) / maxOf(c)) * 100}%` }} transition={{ duration: 0.7, ease: EASE }} />
                          </div>
                          <span className="min-w-[56px]">{c.render(e, maxOf(c))}</span>
                        </div>
                      ) : c.render(e, maxOf(c))}
                    </td>
                  ))}
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
        {!rows.length && <Empty>No one matches "{q}".</Empty>}
      </div>
      <div className="flex items-center gap-4 text-[11.5px] text-ink-muted mt-3">
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-500" />Online</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" />Checked in, away</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-gray-300" />Not in today</span>
      </div>
    </div>
  );
}

// ─── Lists ───
function Agenda({ items }: { items: Overview['agenda'] }) {
  if (!items.length) return <Empty>Nothing scheduled for today.</Empty>;
  return (
    <ul className="space-y-1 max-h-[300px] overflow-y-auto pr-1 -mr-1">
      {items.map((a, i) => (
        <motion.li key={a.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i }}
          className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-ink-bg">
          <div className={cn('text-[12px] font-semibold tabular-nums w-[62px] shrink-0 pt-0.5', a.overdue ? 'text-red-600' : 'text-ink')}>{clock(a.time)}</div>
          <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', a.kind === 'followup' ? 'bg-blue-50 text-blue-700' : 'bg-violet-50 text-violet-700')}>
            {a.kind === 'followup' ? <PhoneCall className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-ink truncate">{a.title}</div>
            <div className="text-[11.5px] text-ink-muted truncate">
              {a.kind === 'followup' ? 'Follow-up' : pretty(a.status)}{a.who ? ` · ${a.who}` : ''}{a.overdue ? ' · missed time' : ''}
            </div>
          </div>
        </motion.li>
      ))}
    </ul>
  );
}

function ActivityFeed({ items }: { items: Overview['recentActivity'] }) {
  if (!items.length) return <Empty>No activity yet.</Empty>;
  return (
    <ul className="relative space-y-3 max-h-[300px] overflow-y-auto pr-1 -mr-1 before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-ink-border">
      {items.map((a, i) => (
        <motion.li key={a.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i }} className="relative pl-5">
          <span className="absolute left-0 top-1.5 w-[11px] h-[11px] rounded-full bg-white border-2 border-brand" />
          <div className="text-[13px] text-ink leading-snug">{a.title}</div>
          <div className="text-[11.5px] text-ink-muted">{a.actorName ?? 'System'} · {timeAgo(a.createdAt)}</div>
        </motion.li>
      ))}
    </ul>
  );
}

// ─── Loading ───
function DashboardSkeleton() {
  const B = ({ className }: { className: string }) => <div className={cn('bg-gray-100 rounded-xl animate-pulse', className)} />;
  return (
    <div className="space-y-5">
      <div className="flex justify-between"><B className="h-12 w-72" /><B className="h-9 w-96" /></div>
      <B className="h-8 w-full" />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <B key={i} className="h-36" />)}</div>
      <B className="h-16 w-full" />
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4"><B className="h-80 xl:col-span-2" /><B className="h-80" /></div>
      <B className="h-96 w-full" />
    </div>
  );
}
