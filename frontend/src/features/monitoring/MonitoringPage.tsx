import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell,
} from 'recharts';
import {
  ChartNoAxesCombined, MessageCircle, Bot, UserRound, Hand, Timer, Clock, AlertTriangle, Download, RefreshCw,
  Lock, Table2, BarChart3, ExternalLink, UserX, TrendingUp, Users as UsersIcon, Zap,
} from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import {
  monitoringService, Filters, Report, Brief, MONITOR_ROLES, AI_COLOR, TEAM_COLOR,
  dur, istToday, daysAgo, shortDay, when, reportCsv, download,
} from './monitoring';

const GRID = '#ececec';
const AXIS = { fontSize: 11, fill: '#6b7280' };
const PRESETS = [
  { label: 'Today', days: 0 }, { label: '7 days', days: 6 }, { label: '30 days', days: 29 }, { label: '90 days', days: 89 },
];

export default function MonitoringPage() {
  const { user } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const allowed = MONITOR_ROLES.includes(role);
  const [f, setF] = useState<Filters>({ from: daysAgo(29), to: istToday(), employeeId: '', service: '', status: '', handler: '' });
  const q = useQuery({ queryKey: ['monitoring', f], queryFn: () => monitoringService.report(f), enabled: allowed, refetchInterval: 60_000 });
  const set = (k: keyof Filters, v: string) => setF({ ...f, [k]: v });

  if (!allowed) return <div className="p-10 text-center text-ink-muted"><Lock className="w-8 h-8 mx-auto mb-2" />AI Monitoring is for Admin and GM.</div>;
  const r = q.data;
  const preset = PRESETS.find((p) => f.to === istToday() && f.from === daysAgo(p.days));

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <h1 className="text-2xl font-semibold text-ink flex items-center gap-2"><ChartNoAxesCombined className="w-6 h-6 text-brand" />AI Monitoring</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">WhatsApp enquiries, AI performance and team response, from live CRM data</p>
        </div>
        <button onClick={() => q.refetch()} className="h-9 px-3 rounded-md border border-ink-border bg-white text-[13px] flex items-center gap-1.5 hover:bg-gray-50">
          <RefreshCw className={cn('w-4 h-4', q.isFetching && 'animate-spin')} />Refresh
        </button>
        <button disabled={!r} onClick={() => r && download(`ai-monitoring_${r.filters.from}_to_${r.filters.to}.csv`, reportCsv(r))}
          className="h-9 px-3 rounded-md bg-brand text-white text-[13px] font-medium flex items-center gap-1.5 hover:bg-brand-hover disabled:opacity-50">
          <Download className="w-4 h-4" />Export CSV
        </button>
      </div>

      {/* Filters: one row */}
      <div className="bg-white border border-ink-border rounded-xl p-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-ink-border overflow-hidden">
          {PRESETS.map((p) => (
            <button key={p.label} onClick={() => setF({ ...f, from: daysAgo(p.days), to: istToday() })}
              className={cn('h-8 px-3 text-[12.5px] font-medium border-r last:border-r-0 border-ink-border', preset?.label === p.label ? 'bg-brand text-white' : 'bg-white text-ink-muted hover:bg-gray-50')}>{p.label}</button>
          ))}
        </div>
        <input type="date" value={f.from} max={f.to} onChange={(e) => e.target.value && set('from', e.target.value)} className="h-8 px-2 border border-ink-border rounded-md text-[12.5px]" aria-label="From" />
        <span className="text-ink-muted text-[12px]">to</span>
        <input type="date" value={f.to} min={f.from} max={istToday()} onChange={(e) => e.target.value && set('to', e.target.value)} className="h-8 px-2 border border-ink-border rounded-md text-[12.5px]" aria-label="To" />
        <Select value={f.employeeId} onChange={(v) => set('employeeId', v)} label="All employees"
          options={[{ v: 'none', l: 'Unassigned' }, ...(r?.options.employees || []).map((e) => ({ v: e.id, l: e.name }))]} />
        <Select value={f.service} onChange={(v) => set('service', v)} label="All services"
          options={[{ v: 'none', l: 'Service not known' }, ...(r?.options.services || []).map((s) => ({ v: s, l: s }))]} />
        <Select value={f.status} onChange={(v) => set('status', v)} label="Any status" options={[{ v: 'OPEN', l: 'Open' }, { v: 'PENDING', l: 'Pending' }, { v: 'CLOSED', l: 'Closed' }]} />
        <Select value={f.handler} onChange={(v) => set('handler', v)} label="AI or team" options={[{ v: 'AI', l: 'Now with AI' }, { v: 'HUMAN', l: 'Now with team' }]} />
        {(f.employeeId || f.service || f.status || f.handler) && (
          <button onClick={() => setF({ ...f, employeeId: '', service: '', status: '', handler: '' })} className="text-[12.5px] text-brand font-medium px-1">Clear filters</button>
        )}
      </div>

      {q.isError && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-[13px]">{(q.error as any)?.response?.data?.message || 'Could not load the report'}</div>}
      {!r && q.isLoading && <div className="text-ink-muted text-[13px]">Loading report…</div>}

      {r && (
        <>
          {r.truncated && <div className="text-[12.5px] bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">Very large range: the newest 5,000 conversations are included. Choose a shorter range for exact totals.</div>}
          {!r.chatbotEnabled && <div className="text-[12.5px] bg-ink-bg border border-ink-border text-ink-muted rounded-lg px-3 py-2">The AI chatbot is switched off in AI Chatbot Settings, so new chats are handled by the team.</div>}

          {/* Top cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-7 gap-3">
            <Card icon={MessageCircle} label="Total enquiries" value={r.cards.enquiries} sub="New chats in range" />
            <Card icon={Bot} label="AI-handled" value={r.cards.aiHandled} sub="Chats with AI replies" />
            <Card icon={UserRound} label="Human-handled" value={r.cards.humanHandled} sub="Chats with team replies" />
            <Card icon={Hand} label="Pending handovers" value={r.cards.pendingHandovers} sub="AI handed over, no reply yet" tone={r.cards.pendingHandovers ? 'warn' : undefined} href="#ai-review" />
            <Card icon={Timer} label="Avg response time" value={dur(r.cards.avgResponseMs)} sub={`AI ${dur(r.cards.avgAiResponseMs)} · Team ${dur(r.cards.avgHumanResponseMs)}`} />
            <Card icon={Clock} label="Unanswered" value={r.cards.unanswered} sub="Customer waiting now" tone={r.cards.unanswered ? 'warn' : undefined} href="#waiting" />
            <Card icon={AlertTriangle} label="Failed messages" value={r.cards.failed} sub="Not delivered" tone={r.cards.failed ? 'bad' : undefined} href="#failed" />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <DailyChart r={r} />
            <AiVsTeamChart r={r} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <ServiceChart r={r} />
            <Conversion r={r} />
          </div>

          <Employees r={r} />

          <div className="grid lg:grid-cols-2 gap-4">
            <Waiting r={r} />
            <Panel id="unassigned" icon={UserX} title={`Unassigned conversations (${r.unassigned.length})`} sub="Open chats nobody owns yet">
              <ChatList rows={r.unassigned} empty="Every open chat has an owner." />
            </Panel>
          </div>

          <AiReview r={r} />

          <div className="grid lg:grid-cols-2 gap-4">
            <Panel id="failed" icon={AlertTriangle} title={`Failed messages (${r.failed.length})`} sub="Replies WhatsApp did not deliver">
              {r.failed.length === 0 ? <Empty text="No failed messages in this range." /> : (
                <div className="divide-y divide-ink-border">
                  {r.failed.map((x) => (
                    <Link key={x.id} to={`/inbox?c=${x.conversationId}`} className="block py-2 hover:bg-ink-bg/50 rounded px-1">
                      <div className="flex gap-2 text-[13px]"><span className="font-medium text-ink truncate">{x.name || '+' + x.phone}</span><span className="text-ink-muted ml-auto shrink-0 text-[12px]">{when(x.at)}</span></div>
                      <div className="text-[12px] text-red-700 flex items-center gap-1"><AlertTriangle className="w-3 h-3 shrink-0" />{x.error || 'Failed'} · by {x.sentBy}</div>
                      <div className="text-[12px] text-ink-muted truncate">{x.body}</div>
                    </Link>
                  ))}
                </div>
              )}
            </Panel>
            <Panel id="automations" icon={Zap} title={`Failed AI automations (${r.automationIssues.length})`} sub="AI could not reply or its reply could not be sent">
              {r.automationIssues.length === 0 ? <Empty text="No AI failures in this range." /> : (
                <div className="divide-y divide-ink-border">
                  {r.automationIssues.map((x) => (
                    <Link key={x.id} to={`/inbox?c=${x.conversationId}`} className="block py-2 hover:bg-ink-bg/50 rounded px-1">
                      <div className="flex gap-2 text-[13px]"><span className="font-medium text-ink truncate">{x.name || '+' + x.phone}</span><span className="text-ink-muted ml-auto shrink-0 text-[12px]">{when(x.at)}</span></div>
                      <div className="text-[12px] text-amber-800">{x.reason}</div>
                    </Link>
                  ))}
                </div>
              )}
            </Panel>
          </div>
          <p className="text-[11.5px] text-ink-muted">Response time is measured from a customer's message to the first reply. Updated {when(r.generatedAt)}; refreshes every minute.</p>
        </>
      )}
    </div>
  );
}

/* ───────── pieces ───────── */

function Select({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: { v: string; l: string }[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={cn('h-8 px-2 border rounded-md text-[12.5px] bg-white max-w-[180px]', value ? 'border-brand text-brand' : 'border-ink-border text-ink')}>
      <option value="">{label}</option>
      {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}

function Card({ icon: Icon, label, value, sub, tone, href }: { icon: typeof Bot; label: string; value: string | number; sub: string; tone?: 'warn' | 'bad'; href?: string }) {
  const body = (
    <>
      <div className="flex items-start gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted"><Icon className={cn('w-3.5 h-3.5 shrink-0', tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-brand')} /><span className="leading-tight">{label}</span></div>
      <div className={cn('text-[24px] font-semibold mt-1 leading-tight', tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-700' : 'text-ink')}>{value}</div>
      <div className="text-[11.5px] text-ink-muted truncate" title={sub}>{sub}</div>
    </>
  );
  const cls = 'bg-white border border-ink-border rounded-xl p-3.5 min-w-0 block';
  return href ? <a href={href} className={cn(cls, 'hover:border-brand transition-colors')}>{body}</a> : <div className={cls}>{body}</div>;
}

function Panel({ id, icon: Icon, title, sub, right, children }: { id?: string; icon: typeof Bot; title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="bg-white border border-ink-border rounded-xl p-4 min-w-0 scroll-mt-20">
      <div className="flex items-start gap-2 mb-3">
        <Icon className="w-4 h-4 text-brand mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0"><h2 className="text-[14px] font-semibold text-ink">{title}</h2>{sub && <p className="text-[12px] text-ink-muted">{sub}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="text-[13px] text-ink-muted py-2">{text}</p>;

function ViewToggle({ table, onChange }: { table: boolean; onChange: (t: boolean) => void }) {
  return (
    <button onClick={() => onChange(!table)} className="text-[12px] text-ink-muted hover:text-brand flex items-center gap-1 shrink-0" aria-label={table ? 'Show chart' : 'Show table'}>
      {table ? <><BarChart3 className="w-3.5 h-3.5" />Chart</> : <><Table2 className="w-3.5 h-3.5" />Table</>}
    </button>
  );
}

function Tbl({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto max-h-[260px]">
      <table className="w-full text-[12.5px]">
        <thead className="sticky top-0 bg-white"><tr>{head.map((h, i) => <th key={h} className={cn('py-1.5 px-2 text-ink-muted font-medium border-b border-ink-border', i ? 'text-right' : 'text-left')}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-ink-border/60">{r.map((c, j) => <td key={j} className={cn('py-1.5 px-2', j ? 'text-right tabular-nums' : 'text-left')}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const tooltipStyle = { contentStyle: { borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 12 }, cursor: { fill: 'rgba(0,0,0,0.04)' } };

function DailyChart({ r }: { r: Report }) {
  const [table, setTable] = useState(false);
  const total = r.daily.reduce((n, d) => n + d.enquiries, 0);
  return (
    <Panel icon={MessageCircle} title="Daily conversations" sub={`${total} new enquiries`} right={<ViewToggle table={table} onChange={setTable} />}>
      {table ? <Tbl head={['Date', 'New', 'Customer msgs', 'AI replies', 'Team replies', 'Failed']} rows={r.daily.map((d) => [shortDay(d.date), d.enquiries, d.customerMessages, d.aiReplies, d.teamReplies, d.failed])} /> : (
        <div className="h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={r.daily} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDay} tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} labelFormatter={(d) => shortDay(String(d))} />
              <Bar dataKey="enquiries" name="New enquiries" fill={AI_COLOR} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function AiVsTeamChart({ r }: { r: Report }) {
  const [table, setTable] = useState(false);
  const a = r.aiVsHuman;
  const active = a.aiOnly + a.teamOnly + a.both + a.noReply;
  const seg = [
    { k: 'AI only', n: a.aiOnly, c: AI_COLOR }, { k: 'AI + team', n: a.both, c: '#00b894' },
    { k: 'Team only', n: a.teamOnly, c: TEAM_COLOR }, { k: 'No reply', n: a.noReply, c: '#d1d5db' },
  ];
  return (
    <Panel icon={Bot} title="AI versus human" sub={`${active} active chats · ${a.handovers} AI handovers`} right={<ViewToggle table={table} onChange={setTable} />}>
      {table ? <Tbl head={['Date', 'AI replies', 'Team replies']} rows={r.daily.map((d) => [shortDay(d.date), d.aiReplies, d.teamReplies])} /> : (
        <>
          {active > 0 && (
            <div className="mb-3">
              <div className="flex h-3 rounded-full overflow-hidden gap-[2px] bg-white">
                {seg.filter((s) => s.n).map((s) => <div key={s.k} style={{ width: `${(s.n / active) * 100}%`, background: s.c }} title={`${s.k}: ${s.n}`} />)}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-[12px] text-ink">
                {seg.map((s) => <span key={s.k} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.c }} />{s.k} <b className="font-semibold">{s.n}</b></span>)}
              </div>
            </div>
          )}
          <div className="h-[170px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={r.daily} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
                <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                <Tooltip {...tooltipStyle} labelFormatter={(d) => shortDay(String(d))} />
                <Legend iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="aiReplies" name="AI replies" stackId="r" fill={AI_COLOR} stroke="#fff" strokeWidth={1} maxBarSize={28} />
                <Bar dataKey="teamReplies" name="Team replies" stackId="r" fill={TEAM_COLOR} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-2 text-[12.5px]">
            <div className="bg-ink-bg/60 rounded-lg px-3 py-2"><span className="text-ink-muted">AI first reply</span><div className="font-semibold text-ink">{dur(a.avgAiResponseMs)} <span className="font-normal text-ink-muted">avg · {a.aiAnswered} replies</span></div></div>
            <div className="bg-ink-bg/60 rounded-lg px-3 py-2"><span className="text-ink-muted">Team first reply</span><div className="font-semibold text-ink">{dur(a.avgTeamResponseMs)} <span className="font-normal text-ink-muted">avg · {a.teamAnswered} replies</span></div></div>
          </div>
        </>
      )}
    </Panel>
  );
}

function ServiceChart({ r }: { r: Report }) {
  const [table, setTable] = useState(false);
  const data = r.byService.slice(0, 10);
  return (
    <Panel icon={BarChart3} title="Enquiries by service" sub="New enquiries in range" right={<ViewToggle table={table} onChange={setTable} />}>
      {data.length === 0 ? <Empty text="No enquiries in this range." /> : table ? <Tbl head={['Service', 'Enquiries', 'Won', 'Lost']} rows={r.byService.map((s) => [s.service, s.enquiries, s.won, s.lost])} /> : (
        <div style={{ height: Math.max(120, data.length * 34) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="service" width={150} tick={{ ...AXIS, fill: '#374151' }} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="enquiries" name="Enquiries" fill={AI_COLOR} radius={[0, 4, 4, 0]} maxBarSize={18} label={{ position: 'right', fontSize: 11, fill: '#374151' }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function Conversion({ r }: { r: Report }) {
  const c = r.conversion;
  const rows = r.byService.filter((s) => s.enquiries);
  return (
    <Panel icon={TrendingUp} title="Lead conversion" sub="Leads behind the enquiries in range (current status)">
      <div className="flex items-end gap-6 mb-3">
        <div><div className="text-[32px] font-semibold text-ink leading-none">{c.rate === null ? '—' : c.rate + '%'}</div><div className="text-[12px] text-ink-muted mt-1">won</div></div>
        <div className="grid grid-cols-3 gap-4 text-[13px]">
          <div><div className="font-semibold text-ink">{c.won}</div><div className="text-ink-muted text-[12px]">Won</div></div>
          <div><div className="font-semibold text-ink">{c.lost}</div><div className="text-ink-muted text-[12px]">Lost</div></div>
          <div><div className="font-semibold text-ink">{c.open}</div><div className="text-ink-muted text-[12px]">Still open</div></div>
        </div>
      </div>
      {rows.length > 0 && <Tbl head={['Service', 'Enquiries', 'Won', 'Conversion']} rows={rows.map((s) => [s.service, s.enquiries, s.won, Math.round((s.won / s.enquiries) * 100) + '%'])} />}
    </Panel>
  );
}

function Employees({ r }: { r: Report }) {
  const best = Math.min(...r.employees.filter((e) => e.avgResponseMs !== null).map((e) => e.avgResponseMs!));
  return (
    <Panel icon={UsersIcon} title="Employee response performance" sub="Compare first-response time, workload and conversion">
      {r.employees.length === 0 ? <Empty text="No employee activity in this range." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[760px]">
            <thead><tr className="text-ink-muted text-[12px]">
              {['Employee', 'Assigned chats', 'Replies sent', 'Turns answered', 'Avg first reply', 'Median', 'Waiting now', 'Leads', 'Won', 'Conversion'].map((h, i) => <th key={h} className={cn('font-medium py-2 px-2 border-b border-ink-border', i ? 'text-right' : 'text-left')}>{h}</th>)}
            </tr></thead>
            <tbody>
              {r.employees.map((e) => (
                <tr key={e.userId} className="border-b border-ink-border/60">
                  <td className="py-2 px-2 font-medium text-ink">{e.name}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.assigned}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.replies}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.answeredTurns}</td>
                  <td className={cn('py-2 px-2 text-right tabular-nums', e.avgResponseMs !== null && e.avgResponseMs === best && 'text-green-700 font-semibold')}>{dur(e.avgResponseMs)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{dur(e.medianResponseMs)}</td>
                  <td className={cn('py-2 px-2 text-right tabular-nums', e.unanswered > 0 && 'text-amber-700 font-semibold')}>{e.unanswered}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.leads}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.won}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{e.conversion === null ? '—' : e.conversion + '%'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Waiting({ r }: { r: Report }) {
  const [table, setTable] = useState(false);
  const w = r.waiting;
  const data = [...w.buckets, { label: 'Not answered', count: w.notAnswered }];
  return (
    <Panel id="waiting" icon={Clock} title="Customer waiting time" sub={`Median first reply ${dur(w.medianMs)}`} right={<ViewToggle table={table} onChange={setTable} />}>
      {table ? <Tbl head={['First reply within', 'Customer turns']} rows={data.map((b) => [b.label, b.count])} /> : (
        <div className="h-[160px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 14, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={{ ...AXIS, fontSize: 10.5 }} tickLine={false} axisLine={false} interval={0} />
              <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="count" name="Customer turns" fill={AI_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} label={{ position: 'top', fontSize: 11, fill: '#374151' }}>
                {data.map((d) => <Cell key={d.label} fill={d.label === 'Not answered' ? '#9ca3af' : AI_COLOR} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mt-3 mb-1">Waiting now ({w.waitingNow.length})</h3>
      <ChatList rows={w.waitingNow} empty="No customer is waiting." />
    </Panel>
  );
}

function ChatList({ rows, empty }: { rows: Brief[]; empty: string }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="divide-y divide-ink-border max-h-[280px] overflow-y-auto">
      {rows.map((c) => (
        <Link key={c.id} to={`/inbox?c=${c.id}`} className="flex items-center gap-2 py-2 px-1 hover:bg-ink-bg/50 rounded text-[13px]">
          <div className="flex-1 min-w-0">
            <div className="font-medium text-ink truncate">{c.name || '+' + c.phone}</div>
            <div className="text-[11.5px] text-ink-muted truncate">{[c.assignedTo || 'Unassigned', c.service, c.status.toLowerCase(), c.handler === 'AI' ? 'AI' : 'team'].filter(Boolean).join(' · ')}</div>
          </div>
          {c.waitingMs !== null && <span className={cn('text-[12px] tabular-nums shrink-0', c.waitingMs > 3600e3 ? 'text-red-600 font-semibold' : 'text-amber-700')}>{dur(c.waitingMs)}</span>}
          <ExternalLink className="w-3.5 h-3.5 text-ink-muted shrink-0" />
        </Link>
      ))}
    </div>
  );
}

function AiReview({ r }: { r: Report }) {
  const [only, setOnly] = useState<'all' | 'handed'>('all');
  const rows = r.aiConversations.filter((c) => only === 'all' || c.handedOver);
  const reasons = r.aiVsHuman.handoverReasons;
  return (
    <Panel id="ai-review" icon={Bot} title={`Review AI conversations (${r.aiConversations.length})`} sub="Chats the AI replied to in this range"
      right={
        <div className="flex rounded-md border border-ink-border overflow-hidden shrink-0">
          {(['all', 'handed'] as const).map((k) => <button key={k} onClick={() => setOnly(k)} className={cn('h-7 px-2.5 text-[12px]', only === k ? 'bg-brand text-white' : 'bg-white text-ink-muted')}>{k === 'all' ? 'All' : 'Handed over'}</button>)}
        </div>
      }>
      {reasons.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {reasons.map((x) => <span key={x.reason} className="text-[12px] bg-ink-bg rounded-full px-2.5 py-1 text-ink">{x.reason} <b>{x.count}</b></span>)}
        </div>
      )}
      {rows.length === 0 ? <Empty text="No AI conversations to review." /> : (
        <div className="overflow-x-auto max-h-[360px]">
          <table className="w-full text-[13px] min-w-[640px]">
            <thead className="sticky top-0 bg-white"><tr className="text-ink-muted text-[12px]">
              {['Customer', 'AI replies', 'Now', 'Handover', 'Last message', ''].map((h, i) => <th key={i} className="font-medium text-left py-1.5 px-2 border-b border-ink-border">{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-ink-border/60">
                  <td className="py-1.5 px-2"><div className="font-medium text-ink">{c.name || '+' + c.phone}</div><div className="text-[11.5px] text-ink-muted">{c.service || 'Service not known'}</div></td>
                  <td className="py-1.5 px-2 tabular-nums">{c.aiReplies}</td>
                  <td className="py-1.5 px-2"><span className={cn('text-[11.5px] px-1.5 py-0.5 rounded font-medium', c.handler === 'AI' ? 'bg-blue-50 text-blue-700' : 'bg-orange-50 text-orange-700')}>{c.handler === 'AI' ? 'AI' : c.assignedTo || 'Team'}</span></td>
                  <td className="py-1.5 px-2 text-[12px] text-ink-muted max-w-[260px]">{c.handedOver ? <span className="text-amber-800">{c.reason}</span> : '—'}</td>
                  <td className="py-1.5 px-2 text-[12px] text-ink-muted whitespace-nowrap">{when(c.lastMessageAt)}</td>
                  <td className="py-1.5 px-2"><Link to={`/inbox?c=${c.id}`} className="text-brand text-[12px] font-medium flex items-center gap-1 whitespace-nowrap"><ExternalLink className="w-3 h-3" />Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
