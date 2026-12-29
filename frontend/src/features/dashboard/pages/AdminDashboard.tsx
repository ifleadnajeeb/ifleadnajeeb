import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion, animate, type Variants } from 'framer-motion';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import {
  Wallet, Target, UserPlus, CheckCircle2, AlertTriangle, AlertCircle, Info, ArrowUpRight, ArrowDownRight,
  RefreshCw, Search, ChevronUp, ChevronDown, PhoneCall, CalendarClock, Activity as ActivityIcon, Users,
  Clock, ListTodo, BellRing, Layers, Megaphone, PartyPopper,
} from 'lucide-react';
import { api } from '@/shared/api/client';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { CelebrationsCard } from '@/features/people/ImportantDates';
import { RenewalsCard } from '@/features/renewals/RenewalAlerts';
import { QuickTasksCard } from '@/features/tasks/components/QuickTasksCard';
import { SalesAssistantCard } from '@/features/ai/assistant/SalesAssistantCard';
import { PendingTasksModal } from '../components/PendingTasksModal';

type Range = 'today' | '7d' | '30d' | 'month' | 'lastMonth';
interface Employee {
  id: string; name: string; role: string; avatarUrl: string | null; isSales: boolean;
  online: boolean; checkIn: string | null; reportToday: boolean;
  leadsNew: number; won: number; lost: number; revenue: number; convRate: number;
  followupsDone: number; followupsOverdue: number;
  tasksDone: number; tasksPending: number; tasksOverdue: number; onTimeRate: number; hours: number;
}
interface Overview {
  range: Range; generatedAt: string;
  kpis: {
    revenue: { value: number; prev: number };
    converted: { value: number; prev: number; rate: number; prevRate: number };
    newLeads: { value: number; prev: number };
    tasksDone: { value: number; onTimeRate: number };
    openPipeline: number; followupsToday: number; followupsOverdue: number;
    tasksOverdue: number; tasksOpen: number; hoursLogged: number; presentToday: number; teamSize: number;
  };
  alerts: { key: string; label: string; count: number; href: string; tone: 'critical' | 'warning' | 'info' }[];
  trend: { key: string; label: string; added: number; won: number }[];
  pipeline: { key: string; label: string; count: number }[];
  sources: { label: string; leads: number; won: number }[];
  employees: Employee[];
  agenda: { id: string; kind: 'followup' | 'appointment'; time: string; title: string; who: string | null; status: string; overdue: boolean }[];
  recentActivity: { id: string; type: string; title: string; createdAt: string; actorName: string | null }[];
}

const RANGES: { id: Range; label: string; prevLabel: string }[] = [
  { id: 'today', label: 'Today', prevLabel: 'yesterday' },
  { id: '7d', label: '7 days', prevLabel: 'previous 7 days' },
  { id: '30d', label: '30 days', prevLabel: 'previous 30 days' },
  { id: 'month', label: 'This month', prevLabel: 'same days before' },
  { id: 'lastMonth', label: 'Last month', prevLabel: 'month before' },
];

const fetchOverview = async (range: Range): Promise<Overview> =>
  (await api.get('/dashboard/admin', { params: { range } })).data.data;

const ADDED = '#257de0';
const WON = '#00b894';
const LOST = '#9ca3af';
const GRID = '#eef0f3';
const AXIS = '#6b7280';
const TONES = {
  critical: { bg: 'bg-red-50', border: 'border-red-200', text: 'text-red-700', icon: AlertTriangle },
  warning: { bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-800', icon: AlertCircle },
  info: { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-700', icon: Info },
};

const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const inrShort = (n: number) => '₹' + new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const int = (n: number) => Math.round(n).toLocaleString('en-IN');
const hrs = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-IN') + 'h';
const ACRONYMS = new Set(['BDE', 'BDM', 'CEO', 'OP']);
const pretty = (s: string) => s.split('_').map((w) => (ACRONYMS.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
const initials = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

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
const delta = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? null : 0);

const EASE = [0.22, 1, 0.36, 1] as const;
const stagger: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const rise: Variants = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } } };

function CountUp({ value, format = int }: { value: number; format?: (n: number) => string }) {
  const [display, setDisplay] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const c = animate(from.current, value, { duration: 0.9, ease: 'easeOut', onUpdate: setDisplay });
    from.current = value;
    return () => c.stop();
  }, [value]);
  return <>{format(display)}</>;
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const [range, setRange] = useState<Range>('30d');
  const { data, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['dashboard-admin', range],
    queryFn: () => fetchOverview(range),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const rangeInfo = RANGES.find((r) => r.id === range)!;

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return (
      <div className="bg-white border border-ink-border rounded-xl p-10 text-center text-sm text-ink-muted">
        Could not load the dashboard.{' '}
        <button onClick={() => refetch()} className="text-brand font-medium hover:underline">Try again</button>
      </div>
    );
  }

  // Safe defaults for KPIs
  const k = data?.kpis || {
    revenue: { value: 0, prev: 0 },
    converted: { value: 0, prev: 0, rate: 0, prevRate: 0 },
    newLeads: { value: 0, prev: 0 },
    tasksDone: { value: 0, onTimeRate: 0 },
    openPipeline: 0, followupsToday: 0, followupsOverdue: 0,
    tasksOverdue: 0, tasksOpen: 0, hoursLogged: 0, presentToday: 0, teamSize: 0,
  };

  return (
    <MotionConfig reducedMotion="user">
      <motion.div className="space-y-5 pb-10" variants={stagger} initial="hidden" animate="show">
        <motion.div variants={rise} className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink">{greeting()}, {user?.name?.split(' ')[0]}</h1>
            <p className="text-[13.5px] text-ink-muted mt-0.5">
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              {' · '}Here's how the company is doing
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <RangeTabs value={range} onChange={setRange} />
            <button onClick={() => refetch()} className="inline-flex items-center gap-1.5 text-[12px] text-ink-muted hover:text-ink transition-colors" title="Refresh now">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
              </span>
              Updated {timeAgo(new Date(dataUpdatedAt).toISOString())}
              <RefreshCw className={cn('w-3.5 h-3.5', isFetching && 'animate-spin')} />
            </button>
          </div>
        </motion.div>

        <motion.div variants={rise}>
          <Alerts alerts={data?.alerts || []} />
        </motion.div>

        <motion.div variants={rise} className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
          <QuickTasksCard />
          <SalesAssistantCard />
          <CelebrationsCard />
          <RenewalsCard />
        </motion.div>

        <motion.div variants={stagger} className={cn('grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 transition-opacity', isFetching && 'opacity-70')}>
          <KpiCard icon={Wallet} tint="bg-emerald-50 text-emerald-700" label="Revenue won" to="/leads" value={<CountUp value={k.revenue.value} format={inr} />} change={delta(k.revenue.value, k.revenue.prev)} vs={rangeInfo.prevLabel} />
          <KpiCard icon={Target} tint="bg-brand-light text-brand" label="Leads converted" to="/leads" value={<CountUp value={k.converted.value} />} change={delta(k.converted.value, k.converted.prev)} vs={rangeInfo.prevLabel} extra={<RateBar label="Win rate" value={k.converted.rate} color={WON} />} />
          <KpiCard icon={UserPlus} tint="bg-blue-50 text-blue-700" label="New leads" to="/leads" value={<CountUp value={k.newLeads.value} />} change={delta(k.newLeads.value, k.newLeads.prev)} vs={rangeInfo.prevLabel} />
          <KpiCard icon={CheckCircle2} tint="bg-violet-50 text-violet-700" label="Tasks completed" to="/tasks" value={<CountUp value={k.tasksDone.value} />} extra={<RateBar label="On time" value={k.tasksDone.onTimeRate} color={ADDED} />} />
        </motion.div>

        <motion.div variants={rise} className="bg-white border border-ink-border rounded-xl grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-x divide-y xl:divide-y-0 divide-ink-border overflow-hidden">
          <MiniStat icon={Layers} label="Open pipeline" value={<CountUp value={k.openPipeline} format={inrShort} />} to="/leads" />
          <MiniStat icon={PhoneCall} label="Follow-ups today" value={<CountUp value={k.followupsToday} />} to="/followups" />
          <MiniStat icon={BellRing} label="Overdue follow-ups" value={<CountUp value={k.followupsOverdue} />} to="/followups" danger={k.followupsOverdue > 0} />
          <MiniStat icon={ListTodo} label="Open tasks" value={<><CountUp value={k.tasksOpen} />{k.tasksOverdue > 0 && <span className="text-[12px] font-medium text-red-600 ml-1.5">{k.tasksOverdue} overdue</span>}</>} to="/tasks" />
          <MiniStat icon={Users} label="Present today" value={<><CountUp value={k.presentToday} /><span className="text-ink-muted text-[14px] font-normal"> / {k.teamSize}</span></>} to="/attendance" />
          <MiniStat icon={Clock} label="Hours logged" value={<CountUp value={k.hoursLogged} format={hrs} />} to="/daily-reports" />
        </motion.div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Panel className="xl:col-span-2" icon={ActivityIcon} title="Leads added vs. won" subtitle="Per day" right={<Legend items={[['Added', ADDED], ['Won', WON]]} />}>
            <TrendChart data={data?.trend || []} />
          </Panel>
          <Panel icon={Layers} title="Lead pipeline" subtitle="Where all current leads stand">
            <Pipeline stages={data?.pipeline || []} />
          </Panel>
        </div>

        <Panel icon={Users} title="Team performance" subtitle={`${rangeInfo.label} · click a person for their full report`}>
          <TeamTable employees={data?.employees || []} />
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          <Panel icon={CalendarClock} title="Today's agenda" subtitle="Follow-ups and appointments">
            <Agenda items={data?.agenda || []} />
          </Panel>
          <Panel icon={Megaphone} title="Lead sources" subtitle={`${rangeInfo.label} · leads and wins`} right={<Legend items={[['Leads', ADDED], ['Won', WON]]} />}>
            <Sources rows={data?.sources || []} />
          </Panel>
          <Panel className="lg:col-span-2 xl:col-span-1" icon={ActivityIcon} title="Recent activity" subtitle="Latest actions across the system">
            <ActivityFeed items={data?.recentActivity || []} />
          </Panel>
        </div>
      </motion.div>
    </MotionConfig>
  );
}

function RangeTabs({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto bg-white border border-ink-border rounded-lg p-0.5" role="tablist" aria-label="Date range">
      {RANGES.map((r) => (
        <button key={r.id} role="tab" aria-selected={value === r.id} onClick={() => onChange(r.id)} className={cn('relative px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap transition-colors', value === r.id ? 'text-white' : 'text-ink-muted hover:text-ink')}>
          {value === r.id && <motion.span layoutId="range-pill" className="absolute inset-0 bg-brand rounded-md" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="relative">{r.label}</span>
        </button>
      ))}
    </div>
  );
}

function Alerts({ alerts = [] }: { alerts?: Overview['alerts'] }) {
  const [showPending, setShowPending] = useState(false);
  if (!alerts.length) return <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-[13px] font-medium"><PartyPopper className="w-4 h-4" /> All clear: nothing needs your attention right now.</div>;
  return (
    <div className="flex flex-wrap gap-2">
      <span className="inline-flex items-center text-[12px] font-semibold uppercase tracking-wide text-ink-muted mr-1">Needs attention</span>
      <AnimatePresence initial={false}>
        {alerts.map((a, i) => {
          const t = TONES[a.tone];
          return (
            <motion.div key={a.key} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1, transition: { delay: 0.05 * i } }} exit={{ opacity: 0, scale: 0.9 }}>
              {a.key === 'pendingTasks' ? (
                <button type="button" onClick={() => setShowPending(true)} className={cn('group inline-flex items-center gap-2 border rounded-full pl-2.5 pr-3 py-1 text-[12.5px] transition-shadow hover:shadow-md', t.bg, t.border, t.text)}>
                  <t.icon className="w-3.5 h-3.5" />
                  <b className="tabular-nums">{a.count}</b> {a.label}
                  <ArrowUpRight className="w-3 h-3 opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-all" />
                </button>
              ) : (
                <Link to={a.href} className={cn('group inline-flex items-center gap-2 border rounded-full pl-2.5 pr-3 py-1 text-[12.5px] transition-shadow hover:shadow-md', t.bg, t.border, t.text)}>
                  <t.icon className="w-3.5 h-3.5" />
                  <b className="tabular-nums">{a.count}</b> {a.label}
                  <ArrowUpRight className="w-3 h-3 opacity-0 -ml-1 group-hover:opacity-100 group-hover:ml-0 transition-all" />
                </Link>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
      {showPending && <PendingTasksModal onClose={() => setShowPending(false)} />}
    </div>
  );
}

function KpiCard({ icon: Icon, tint, label, value, change, vs, extra, to }: { icon: typeof Wallet; tint: string; label: string; value: ReactNode; change?: number | null; vs?: string; extra?: ReactNode; to: string; }) {
  return (
    <motion.div variants={rise} whileHover={{ y: -3 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }}>
      <Link to={to} className="block h-full bg-white border border-ink-border rounded-xl p-4 hover:shadow-md transition-shadow">
        <div className="flex items-center justify-between">
          <span className="text-[13px] text-ink-muted font-medium">{label}</span>
          <span className={cn('w-8 h-8 rounded-lg flex items-center justify-center', tint)}><Icon className="w-4 h-4" /></span>
        </div>
        <div className="text-[26px] font-semibold text-ink mt-2 tabular-nums leading-tight">{value}</div>
        {change !== undefined && (
          <div className="mt-1.5 text-[12px] text-ink-muted flex items-center gap-1.5">
            {change === null ? <span className="font-medium text-emerald-700">New</span> : <span className={cn('inline-flex items-center font-semibold', change > 0 ? 'text-emerald-700' : change < 0 ? 'text-red-600' : 'text-ink-muted')}>{change > 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : change < 0 ? <ArrowDownRight className="w-3.5 h-3.5" /> : null}{Math.abs(change)}%</span>}
            <span>vs {vs}</span>
          </div>
        )}
        {extra && <div className="mt-2.5">{extra}</div>}
      </Link>
    </motion.div>
  );
}

function RateBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className="flex justify-between text-[11.5px] text-ink-muted mb-1"><span>{label}</span><span className="font-semibold text-ink tabular-nums">{value}%</span></div>
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden"><motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${value}%` }} transition={{ duration: 0.9, ease: EASE }} /></div>
    </div>
  );
}

function MiniStat({ icon: Icon, label, value, to, danger }: { icon: typeof Wallet; label: string; value: ReactNode; to: string; danger?: boolean }) {
  return (
    <Link to={to} className="group px-4 py-3 hover:bg-ink-bg transition-colors">
      <div className="flex items-center gap-1.5 text-[12px] text-ink-muted"><Icon className={cn('w-3.5 h-3.5', danger && 'text-red-600')} /> {label}</div>
      <div className={cn('text-[19px] font-semibold mt-0.5 tabular-nums', danger ? 'text-red-600' : 'text-ink')}>{value}</div>
    </Link>
  );
}

function Panel({ icon: Icon, title, subtitle, right, className, children }: { icon: typeof Wallet; title: string; subtitle?: string; right?: ReactNode; className?: string; children: ReactNode; }) {
  return (
    <motion.section variants={rise} className={cn('bg-white border border-ink-border rounded-xl p-4 flex flex-col', className)}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-ink-bg border border-ink-border flex items-center justify-center mt-0.5"><Icon className="w-3.5 h-3.5 text-ink-muted" /></span>
          <div><h2 className="text-[14.5px] font-semibold text-ink leading-tight">{title}</h2>{subtitle && <p className="text-[12px] text-ink-muted mt-0.5">{subtitle}</p>}</div>
        </div>
        {right}
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </motion.section>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex items-center gap-3 text-[12px] text-ink-muted shrink-0">
      {items.map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="h-full min-h-[120px] flex items-center justify-center text-[13px] text-ink-muted">{children}</div>;
}

// --- SAFE SUB-COMPONENTS ---

function TrendChart({ data = [] }: { data?: Overview['trend'] }) {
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
          <Tooltip cursor={{ stroke: '#d1d5db', strokeDasharray: '3 3' }} contentStyle={{ borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12, boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }} labelStyle={{ color: '#111827', fontWeight: 600 }} />
          <Area type="monotone" dataKey="added" name="Added" stroke={ADDED} strokeWidth={2} fill="url(#gAdded)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} animationDuration={900} />
          <Area type="monotone" dataKey="won" name="Won" stroke={WON} strokeWidth={2} fill="url(#gWon)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} animationDuration={900} animationBegin={150} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Pipeline({ stages = [] }: { stages?: Overview['pipeline'] }) {
  const total = stages.reduce((t, s) => t + s.count, 0);
  if (!total) return <Empty>No leads yet.</Empty>;
  const max = Math.max(...stages.map((s) => s.count), 1);
  const color = (k: string) => (k === 'won' ? WON : k === 'lost' ? LOST : ADDED);
  return (
    <div className="space-y-3">
      {stages.map((s, i) => (
        <div key={s.key}>
          <div className="flex justify-between text-[12.5px] mb-1"><span className="text-ink">{s.label}</span><span className="text-ink-muted tabular-nums"><b className="text-ink font-semibold">{s.count}</b> · {Math.round((s.count / total) * 100)}%</span></div>
          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <motion.div className="h-full rounded-full" style={{ background: color(s.key), opacity: s.key === 'won' || s.key === 'lost' ? 1 : 0.55 + 0.15 * i }} initial={{ width: 0 }} animate={{ width: `${(s.count / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.08 * i, ease: EASE }} />
          </div>
        </div>
      ))}
      <p className="text-[12px] text-ink-muted pt-1">{int(total)} leads in total</p>
    </div>
  );
}

function Sources({ rows = [] }: { rows?: Overview['sources'] }) {
  if (!rows.length) return <Empty>No new leads in this period.</Empty>;
  const max = Math.max(...rows.map((r) => r.leads), 1);
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={r.label}>
          <div className="flex justify-between text-[12.5px] mb-1"><span className="text-ink truncate pr-2">{r.label}</span><span className="text-ink-muted tabular-nums shrink-0"><b className="text-ink font-semibold">{r.leads}</b> leads · {r.won} won</span></div>
          <div className="relative h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: ADDED, opacity: 0.35 }} initial={{ width: 0 }} animate={{ width: `${(r.leads / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.06 * i, ease: EASE }} />
            <motion.div className="absolute inset-y-0 left-0 rounded-full" style={{ background: WON }} initial={{ width: 0 }} animate={{ width: `${(r.won / max) * 100}%` }} transition={{ duration: 0.8, delay: 0.06 * i + 0.2, ease: EASE }} />
          </div>
        </div>
      ))}
    </div>
  );
}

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

function TeamTable({ employees = [] }: { employees?: Employee[] }) {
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
            <button key={t.id} onClick={() => { setView(t.id); setSort(null); }} className={cn('relative px-3 pb-2 pt-1 text-[13px] font-medium transition-colors', view === t.id ? 'text-ink' : 'text-ink-muted hover:text-ink')}>
              {t.label} <span className="text-[11.5px] text-ink-muted">({t.count})</span>
              {view === t.id && <motion.span layoutId="team-tab" className="absolute left-0 right-0 -bottom-px h-0.5 bg-brand rounded-full" />}
            </button>
          ))}
        </div>
        <label className="relative">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or role" className="pl-8 pr-3 py-1.5 text-[13px] border border-ink-border rounded-lg w-full sm:w-56 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand" />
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
                    <button className="inline-flex items-center gap-0.5 hover:text-ink uppercase tracking-wide" onClick={() => setSort(active ? { key: c.key, dir: sort!.dir === -1 ? 1 : -1 } : { key: c.key, dir: -1 })}>
                      {c.label} {active ? (sort!.dir === -1 ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />) : <span className="w-3" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false} mode="popLayout">
              {rows.map((e, i) => (
                <motion.tr key={e.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025 } }} exit={{ opacity: 0 }} onClick={() => navigate(`/reports/user/${e.id}`)} className="border-b border-ink-border/70 last:border-0 hover:bg-ink-bg cursor-pointer">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="relative shrink-0">
                        {e.avatarUrl ? <img src={e.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover" /> : <div className="w-8 h-8 rounded-full bg-brand-light text-brand text-[11px] font-semibold flex items-center justify-center">{initials(e.name)}</div>}
                        <span className={cn('absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white', e.online ? 'bg-green-500' : e.checkIn ? 'bg-amber-400' : 'bg-gray-300')} title={e.online ? 'Online now' : e.checkIn ? 'Checked in today, now away' : 'Not checked in today'} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{e.name}</div>
                        <div className="text-[11.5px] text-ink-muted truncate">{pretty(e.role)}{e.checkIn ? ` · in at ${clock(e.checkIn)}` : ' · not checked in'}</div>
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

function Agenda({ items = [] }: { items?: Overview['agenda'] }) {
  if (!items.length) return <Empty>Nothing scheduled for today.</Empty>;
  return (
    <ul className="space-y-1 max-h-[300px] overflow-y-auto pr-1 -mr-1">
      {items.map((a, i) => (
        <motion.li key={a.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i }} className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-ink-bg">
          <div className={cn('text-[12px] font-semibold tabular-nums w-[62px] shrink-0 pt-0.5', a.overdue ? 'text-red-600' : 'text-ink')}>{clock(a.time)}</div>
          <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', a.kind === 'followup' ? 'bg-blue-50 text-blue-700' : 'bg-violet-50 text-violet-700')}>
            {a.kind === 'followup' ? <PhoneCall className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-ink truncate">{a.title}</div>
            <div className="text-[11.5px] text-ink-muted truncate">{a.kind === 'followup' ? 'Follow-up' : pretty(a.status)}{a.who ? ` · ${a.who}` : ''}{a.overdue ? ' · missed time' : ''}</div>
          </div>
        </motion.li>
      ))}
    </ul>
  );
}

function ActivityFeed({ items = [] }: { items?: Overview['recentActivity'] }) {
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