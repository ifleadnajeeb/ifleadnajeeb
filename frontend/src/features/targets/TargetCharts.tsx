import { useEffect, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { TrendingUp } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

// ═════════════════════════════════════════════════════════════
//  Target charts
//  One data colour (brand red = collected). The target is never a
//  second colour: it is a dark marker / dashed line, so the charts
//  read clearly for colour-blind users and in print.
// ═════════════════════════════════════════════════════════════

export const BRAND = '#e71d33';
const INK = '#1f2937';
const MUTED = '#6b7280';
const GRID = '#eef0f3';
const TRACK = '#f1f2f4';
const GOOD = '#16a34a';

type Goal = { amount: number; count: number };
type Overview = {
  month: string;
  business: { businessType: string; target: Goal; achieved: Goal }[];
  people: { id: string; name: string; role: string; target: Goal; achieved: Goal; byType: Record<string, Goal> }[];
};

const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
/** ₹1.2L / ₹45K style for axes */
export const inrShort = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${+(n / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `₹${+(n / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `₹${+(n / 1e3).toFixed(0)}K`;
  return `₹${Math.round(n)}`;
};
const pct = (a: number, t: number) => (t > 0 ? Math.round((a / t) * 100) : 0);
const shiftMonth = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1 + d, 1)).toISOString().slice(0, 7);
};
const shortMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
};

// ─── Count-up number ──────────────────────────────────────────
export function CountUp({ value, format = inr, duration = 900 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(); const a = from.current; let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * eased);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{format(shown)}</>;
}

// ─── Progress ring ────────────────────────────────────────────
export function Ring({ value, size = 76, stroke = 8, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const done = value >= 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label ?? `${value}% of target`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={TRACK} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={done ? GOOD : BRAND} strokeWidth={stroke} strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.min(1, value / 100) }} transition={{ duration: 1, ease: 'easeOut' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className={cn('font-bold', size >= 70 ? 'text-[15px]' : 'text-[12px]', done ? 'text-green-600' : 'text-ink')}><CountUp value={value} format={(n) => `${Math.round(n)}%`} /></span>
      </div>
    </div>
  );
}

// ─── Animated summary cards (Targets tab) ────────────────────
export function TargetKpis({ target, collected, label }: { target: number; collected: number; label: string }) {
  const remaining = target - collected;
  const p = pct(collected, target);
  const cards = [
    { title: 'Sales target', value: target, sub: label, tone: 'text-ink' },
    { title: 'Collected', value: collected, sub: 'payments received this month', tone: 'text-green-600' },
    { title: remaining >= 0 ? 'Remaining' : 'Over target', value: Math.abs(remaining), sub: target > 0 ? (remaining > 0 ? 'still to collect' : 'target crossed') : 'set targets to track', tone: remaining > 0 ? 'text-red-500' : 'text-green-600' },
  ];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map((c, i) => (
        <motion.div key={c.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07, duration: 0.35 }}
          className="bg-white border border-ink-border rounded-xl p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-[box-shadow,transform]">
          <p className="text-[13px] font-medium text-ink-muted">{c.title}</p>
          <p className={cn('text-2xl font-bold mt-1', c.tone)}><CountUp value={c.value} /></p>
          <p className="text-[12px] text-ink-muted mt-1">{c.sub}</p>
        </motion.div>
      ))}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.21, duration: 0.35 }}
        className="bg-white border border-ink-border rounded-xl p-4 shadow-sm flex items-center gap-4">
        <Ring value={p} />
        <div>
          <p className="text-[13px] font-medium text-ink-muted">Achievement</p>
          <p className="text-[12px] text-ink-muted mt-1">{target > 0 ? <><b className="text-ink">{inr(collected)}</b> of {inr(target)}</> : 'No target set yet'}</p>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Person bullet chart: collected bar + target marker ──────
export function PeopleBulletChart({ people }: { people: Overview['people'] }) {
  const rows = people
    .filter((p) => p.target.amount > 0 || p.achieved.amount > 0)
    .sort((a, b) => pct(b.achieved.amount, b.target.amount || 1) - pct(a.achieved.amount, a.target.amount || 1) || b.achieved.amount - a.achieved.amount);
  const [hover, setHover] = useState<string | null>(null);
  if (rows.length === 0) return <p className="text-[13px] text-ink-muted py-6 text-center">Set a sales target for someone to see their progress here.</p>;
  return (
    <div>
      <div className="flex items-center gap-4 text-[12px] text-ink-muted mb-3" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="w-3 h-2.5 rounded-sm" style={{ background: BRAND }} /> Collected</span>
        <span className="flex items-center gap-1.5"><span className="w-0.5 h-3.5 rounded" style={{ background: INK }} /> Target</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-2.5 rounded-sm" style={{ background: GOOD }} /> Target reached</span>
      </div>
      <div className="space-y-3">
        {rows.map((r, i) => {
          const t = r.target.amount; const a = r.achieved.amount; const p = pct(a, t); const done = t > 0 && a >= t;
          // each row is scaled to its own target, so the marker sits at the same place and the bar shows progress
          const max = Math.max(t * 1.15, a * 1.05, 1);
          return (
            <div key={r.id} className="grid grid-cols-[minmax(100px,160px)_1fr_auto] items-center gap-3 relative"
              onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink truncate">{r.name}</p>
                <p className="text-[11px] text-ink-muted">{r.role === 'SALES_HEAD' ? 'Sales Head' : r.role === 'BDE' ? 'BDE' : r.role}</p>
              </div>
              <div className="relative h-6 rounded-md" style={{ background: TRACK }}>
                <motion.div className="absolute left-0 top-1 bottom-1 rounded-r" style={{ background: done ? GOOD : BRAND, borderRadius: 4 }}
                  initial={{ width: 0 }} animate={{ width: `${(a / max) * 100}%` }} transition={{ duration: 0.9, delay: i * 0.06, ease: 'easeOut' }} />
                {t > 0 && <motion.div className="absolute -top-0.5 -bottom-0.5 w-[3px] rounded" style={{ background: INK, left: `calc(${(t / max) * 100}% - 1.5px)` }}
                  initial={{ opacity: 0, scaleY: 0 }} animate={{ opacity: 1, scaleY: 1 }} transition={{ delay: 0.5 + i * 0.06 }} />}
                {hover === r.id && (
                  <div className="absolute z-10 -top-[68px] left-1/2 -translate-x-1/2 bg-white border border-ink-border shadow-lg rounded-md px-3 py-2 text-[12px] whitespace-nowrap pointer-events-none">
                    <p className="font-semibold text-ink">{r.name}</p>
                    <p className="text-ink-muted">Collected <b className="text-ink">{inr(a)}</b>{t > 0 && <> of <b className="text-ink">{inr(t)}</b></>}</p>
                    <p className="text-ink-muted">{t > 0 ? (a >= t ? `+${inr(a - t)} over target` : `${inr(t - a)} remaining`) : 'No target set'}</p>
                  </div>
                )}
              </div>
              <div className="w-[104px] text-right tabular-nums leading-tight">
                <p className={cn('text-[13px] font-semibold', done ? 'text-green-600' : 'text-ink')}>{t > 0 ? `${p}%` : 'no target'}</p>
                <p className="text-[11px] text-ink-muted">{inrShort(a)}{t > 0 && ` / ${inrShort(t)}`}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Monthly trend: collected bars + dashed target line ──────
export function TargetTrendChart({ endMonth, months = 6, businessType = 'ALL', fetcher }: {
  endMonth: string; months?: number; businessType?: string; fetcher: (m: string) => Promise<Overview>;
}) {
  const list = Array.from({ length: months }, (_, i) => shiftMonth(endMonth, i - months + 1));
  const results = useQueries({ queries: list.map((m) => ({ queryKey: ['targets', m], queryFn: () => fetcher(m) })) });
  const loading = results.some((r) => r.isLoading);
  const data = list.map((m, i) => {
    const d = results[i].data;
    const rows = (d?.business || []).filter((b) => businessType === 'ALL' || b.businessType === businessType);
    const target = rows.reduce((a, b) => a + b.target.amount, 0);
    const collected = rows.reduce((a, b) => a + b.achieved.amount, 0);
    return { month: shortMonth(m), key: m, collected, target: target || null, pct: pct(collected, target) };
  });
  const hasTarget = data.some((d) => d.target);
  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <div className="flex items-center gap-4 text-[12px] text-ink-muted" aria-hidden>
          <span className="flex items-center gap-1.5"><span className="w-3 h-2.5 rounded-sm" style={{ background: BRAND }} /> Collected</span>
          <span className="flex items-center gap-1.5"><svg width="22" height="10"><line x1="0" y1="5" x2="22" y2="5" stroke={INK} strokeWidth="2" strokeDasharray="4 3" /><circle cx="11" cy="5" r="3.5" fill="#fff" stroke={INK} strokeWidth="2" /></svg> Target</span>
        </div>
        {!hasTarget && !loading && <span className="text-[11.5px] text-ink-muted italic">No targets set in these months yet</span>}
      </div>
      <div className="h-[260px]">
        {loading ? <div className="h-full rounded-lg cp-skeleton bg-gray-100 animate-pulse" /> : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
              <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: MUTED, fontSize: 11 }} tickFormatter={inrShort} />
              <Tooltip cursor={{ fill: 'rgba(231,29,51,0.06)' }} content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d: any = payload[0].payload;
                return (
                  <div className="bg-white border border-ink-border shadow-lg rounded-md px-3 py-2 text-[12px]">
                    <p className="font-semibold text-ink mb-0.5">{d.month}</p>
                    <p className="text-ink-muted">Collected <b className="text-ink">{inr(d.collected)}</b></p>
                    <p className="text-ink-muted">Target <b className="text-ink">{d.target ? inr(d.target) : '—'}</b>{d.target ? <span className={cn('ml-1 font-semibold', d.pct >= 100 ? 'text-green-600' : 'text-ink')}>· {d.pct}%</span> : null}</p>
                  </div>
                );
              }} />
              <Bar dataKey="collected" name="Collected" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={44} animationDuration={900} />
              <Line dataKey="target" name="Target" type="linear" stroke={INK} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4, fill: '#fff', stroke: INK, strokeWidth: 2, strokeDasharray: '0' }} activeDot={{ r: 5 }} connectNulls animationDuration={900} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export function ChartCard({ title, children, right, delay = 0 }: { title: React.ReactNode; children: React.ReactNode; right?: React.ReactNode; delay?: number }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.4 }}
      className="bg-white border border-ink-border rounded-xl p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
        <h3 className="text-[15px] font-semibold text-ink flex items-center gap-2"><TrendingUp className="w-4 h-4 text-brand" /> {title}</h3>
        {right}
      </div>
      {children}
    </motion.section>
  );
}
