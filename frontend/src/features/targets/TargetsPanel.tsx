import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Target, ChevronLeft, ChevronRight, Edit2, Check, X, Briefcase, Users, TrendingUp } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';
import { motion } from 'framer-motion';
import { TargetKpis, PeopleBulletChart, TargetTrendChart, ChartCard, Ring, CountUp } from './TargetCharts';

// ═════════════════════════════════════════════════════════════
//  Monthly sales targets
//  Target = Sales ₹ only. Achieved = payments received in the month
//  (every advance + balance, by payment date). It moves up / down live
//  as client payments are added, edited or deleted.
// ═════════════════════════════════════════════════════════════

type Goal = { amount: number; count: number };
type BusinessRow = { businessType: string; target: Goal; achieved: Goal };
type PersonRow = { id: string; name: string; role: string; target: Goal; targetByType?: Record<string, number>; achieved: Goal; byType: Record<string, Goal> };
type Overview = { month: string; business: BusinessRow[]; people: PersonRow[] };
type Mine = { month: string; target: Goal | null; targetByType?: Record<string, number>; achieved: Goal; byType: Record<string, Goal> };

const TYPE_LABEL: Record<string, string> = {
  BUSINESS_SOLUTION: 'Business Solution',
  DIGITAL_SOLUTION: 'Digital Solution',
  SOFTWARE_SOLUTION: 'Software Solution',
  FOUNDERSGRAM: 'Foundersgram',
};
const ROLE_LABEL: Record<string, string> = { SALES_HEAD: 'Sales Head', BDE: 'BDE' };

export const targetsApi = {
  overview: async (month: string) => (await api.get<{ data: Overview }>('/targets', { params: { month } })).data.data,
  mine: async (month?: string) => (await api.get<{ data: Mine }>('/targets/me', { params: month ? { month } : {} })).data.data,
  set: async (body: { month: string; scope: 'BUSINESS' | 'USER'; ref: string; amount: number; count: number; split?: Record<string, number> }) =>
    (await api.put('/targets', body)).data,
};

const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
export const thisMonth = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
const shiftMonth = (m: string, d: number) => {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + d, 1));
  return t.toISOString().slice(0, 7);
};
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const pct = (a: number, t: number) => (t > 0 ? Math.round((a / t) * 100) : 0);
const barColor = (p: number) => (p >= 100 ? 'bg-green-500' : p >= 60 ? 'bg-amber-500' : 'bg-brand');
const apiErr = (e: any) => e?.response?.data?.message || e?.response?.data?.error?.message || 'Could not save the target.';

function Progress({ achieved, target, compact }: { achieved: number; target: number; compact?: boolean }) {
  const p = pct(achieved, target);
  const diff = target - achieved;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        {target > 0 ? (
          <span className="text-ink"><b>{inr(achieved)}</b> / {inr(target)}</span>
        ) : (
          <span className="text-ink-muted">{inr(achieved)} collected · <i>no target</i></span>
        )}
        {target > 0 && <span className={cn('font-semibold', p >= 100 ? 'text-green-600' : 'text-ink-muted')}>{p}%</span>}
      </div>
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mt-1">
        <div className={cn('h-full rounded-full transition-all duration-500', barColor(p))} style={{ width: `${Math.min(100, p)}%` }} />
      </div>
      {!compact && target > 0 && (
        <p className={cn('text-[11.5px] mt-1', diff > 0 ? 'text-ink-muted' : 'text-green-600 font-medium')}>
          {diff > 0 ? `${inr(diff)} remaining` : diff === 0 ? 'Target reached' : `+${inr(-diff)} over target`}
        </p>
      )}
    </div>
  );
}

function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => onChange(shiftMonth(month, -1))} title="Previous month" className="w-9 h-9 rounded-md border border-ink-border flex items-center justify-center text-ink-muted hover:bg-gray-50"><ChevronLeft className="w-4 h-4" /></button>
      <input type="month" value={month} onChange={(e) => e.target.value && onChange(e.target.value)} className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand" />
      <button onClick={() => onChange(shiftMonth(month, 1))} title="Next month" className="w-9 h-9 rounded-md border border-ink-border flex items-center justify-center text-ink-muted hover:bg-gray-50"><ChevronRight className="w-4 h-4" /></button>
      <button onClick={() => onChange(thisMonth())} className={cn('h-9 px-3 rounded-md text-[13px] font-medium border', month === thisMonth() ? 'bg-brand text-white border-brand' : 'border-ink-border text-ink-muted hover:bg-gray-50')}>This Month</button>
    </div>
  );
}

/** Inline editor for one sales target (₹) */
function GoalEditor({ initial, onSave, onCancel }: { initial: Goal; onSave: (g: Goal) => Promise<void>; onCancel: () => void }) {
  const [amount, setAmount] = useState(initial.amount ? String(initial.amount) : '');
  const [saving, setSaving] = useState(false);
  const save = async () => { setSaving(true); try { await onSave({ amount: Number(amount) || 0, count: 0 }); } finally { setSaving(false); } };
  return (
    <div className="flex items-center gap-2" onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onCancel(); }}>
      <span className="text-[12px] text-ink-muted shrink-0">Sales target ₹</span>
      <input type="number" min={0} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 100000" className="h-8 min-w-0 flex-1 max-w-[160px] px-2 text-[12.5px] text-ink border border-ink-border rounded focus:outline-none focus:border-brand" />
      <button onClick={save} disabled={saving} title="Save" className="h-8 px-3 shrink-0 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save'}</button>
      <button onClick={onCancel} title="Cancel" className="h-8 w-8 shrink-0 border border-ink-border rounded hover:bg-gray-50 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
    </div>
  );
}

const TYPES = Object.keys(TYPE_LABEL);
const SHORT: Record<string, string> = { BUSINESS_SOLUTION: 'Business', DIGITAL_SOLUTION: 'Digital', SOFTWARE_SOLUTION: 'Software', FOUNDERSGRAM: 'Foundersgram' };

/** Person target editor: one ₹ target per business, total = sum */
function SplitEditor({ initial, legacyTotal, onSave, onCancel }: {
  initial: Record<string, number>; legacyTotal: number; onSave: (split: Record<string, number>) => Promise<void>; onCancel: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(TYPES.map((t) => [t, initial[t] ? String(initial[t]) : ''])));
  const [saving, setSaving] = useState(false);
  const total = TYPES.reduce((a, t) => a + (Number(vals[t]) || 0), 0);
  const save = async () => {
    setSaving(true);
    try { await onSave(Object.fromEntries(TYPES.map((t) => [t, Number(vals[t]) || 0]))); } finally { setSaving(false); }
  };
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-2.5" onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onCancel(); }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {TYPES.map((t, i) => (
          <label key={t} className="block">
            <span className="text-[11.5px] font-medium text-ink-muted">{TYPE_LABEL[t]} ₹</span>
            <input type="number" min={0} autoFocus={i === 0} value={vals[t]} onChange={(e) => setVals((v) => ({ ...v, [t]: e.target.value }))} placeholder="0" className="mt-0.5 h-9 w-full px-2.5 text-[13px] text-ink border border-ink-border rounded-md focus:outline-none focus:border-brand" />
          </label>
        ))}
      </div>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-[12.5px] text-ink-muted">
          Total target: <b className="text-ink">{inr(total)}</b>
          {legacyTotal > 0 && Object.keys(initial).length === 0 && <span className="ml-2 text-[11.5px]">(current {inr(legacyTotal)} is not split yet)</span>}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onCancel} className="h-8 px-3 border border-ink-border rounded text-[12px] hover:bg-gray-50 flex items-center gap-1"><X className="w-3.5 h-3.5" /> Cancel</button>
          <button onClick={save} disabled={saving} className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </motion.div>
  );
}

/** Per-business collected vs target for one person */
function BusinessSplit({ p }: { p: PersonRow }) {
  const tbt = p.targetByType || {};
  const rows = TYPES.filter((t) => (tbt[t] || 0) > 0 || (p.byType[t]?.amount || 0) > 0);
  if (rows.length === 0) return <span className="text-ink-muted">—</span>;
  return (
    <div className="space-y-1.5 min-w-[190px]">
      {rows.map((t) => {
        const tg = tbt[t] || 0; const a = p.byType[t]?.amount || 0; const pc = pct(a, tg);
        return (
          <div key={t}>
            <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
              <span className="text-ink-muted">{SHORT[t]}</span>
              <span className="text-ink"><b>{inr(a)}</b>{tg > 0 ? <span className="text-ink-muted"> / {inr(tg)}</span> : <span className="text-ink-muted italic"> · no target</span>}</span>
            </div>
            {tg > 0 && (
              <div className="h-1 bg-gray-100 rounded-full overflow-hidden mt-0.5">
                <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, pc)}%` }} transition={{ duration: 0.7, ease: 'easeOut' }} className={cn('h-full rounded-full', pc >= 100 ? 'bg-green-500' : 'bg-brand')} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  Accounts → Targets tab (Admin / BDM)
// ─────────────────────────────────────────────────────────────
export function TargetsView() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const [editing, setEditing] = useState<string | null>(null); // "BUSINESS:<type>" | "USER:<id>"
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data, isLoading, isError } = useQuery({ queryKey: ['targets', month], queryFn: () => targetsApi.overview(month) });

  const save = async (scope: 'BUSINESS' | 'USER', ref: string, label: string, g: Goal, split?: Record<string, number>) => {
    try {
      await targetsApi.set({ month, scope, ref, amount: g.amount, count: g.count, ...(split ? { split } : {}) });
      await qc.invalidateQueries({ queryKey: ['targets'] });
      setEditing(null);
      setMsg({ ok: true, text: g.amount ? `Sales target saved for ${label}` : `Target cleared for ${label}` });
    } catch (e) { setMsg({ ok: false, text: apiErr(e) }); }
    setTimeout(() => setMsg(null), 3000);
  };

  const people = data?.people || [];
  const team = people.reduce((a, p) => ({ t: a.t + p.target.amount, a: a.a + p.achieved.amount }), { t: 0, a: 0 });

  return (
    <div className="space-y-5 cp-fade-up">
      <div className="bg-white border border-ink-border rounded-xl p-3 shadow-sm flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2"><Target className="w-5 h-5 text-brand" /><span className="text-[14px] font-semibold text-ink">Monthly targets:</span><span className="text-[14px] font-bold text-brand">{monthLabel(month)}</span></div>
        <MonthPicker month={month} onChange={(m) => { setMonth(m); setEditing(null); }} />
      </div>
      <p className="text-[12px] text-ink-muted -mt-2 px-1">
        Targets are in <b>Sales ₹</b>. Collected = payments received in the month on the accounts each person owns (every advance and balance, by payment date). It goes up or down automatically whenever a client payment is added, edited or deleted.
      </p>

      {msg && <div className={cn('px-3 py-2 rounded-md text-[13px] border', msg.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700')}>{msg.text}</div>}
      {isError && <div className="px-3 py-2 rounded-md text-[13px] border bg-red-50 border-red-200 text-red-700">Could not load targets.</div>}
      {isLoading && <div className="text-[13px] text-ink-muted px-1">Loading targets…</div>}

      {data && (
        <>
          {(() => {
            const bizT = data.business.reduce((a, b) => a + b.target.amount, 0);
            const bizA = data.business.reduce((a, b) => a + b.achieved.amount, 0);
            return bizT > 0
              ? <TargetKpis target={bizT} collected={bizA} label={`all businesses · ${monthLabel(month)}`} />
              : <TargetKpis target={team.t} collected={team.a} label={`team total · ${monthLabel(month)}`} />;
          })()}

          <section>
            <h3 className="text-[15px] font-semibold text-ink mb-3 flex items-center gap-2"><Briefcase className="w-4 h-4 text-brand" /> Business targets</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {data.business.map((b, bi) => {
                const key = `BUSINESS:${b.businessType}`;
                return (
                  <motion.div key={b.businessType} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + bi * 0.07 }} className="bg-white border border-ink-border rounded-xl p-4 shadow-sm space-y-3 hover:shadow-md transition-shadow">
                    <div className="flex items-center justify-between">
                      <span className="text-[13.5px] font-semibold text-ink">{TYPE_LABEL[b.businessType] || b.businessType}</span>
                      {editing !== key && <button onClick={() => setEditing(key)} className="text-[12px] text-brand hover:underline font-medium flex items-center gap-1"><Edit2 className="w-3 h-3" /> {b.target.amount ? 'Edit' : 'Set target'}</button>}
                    </div>
                    {editing === key ? (
                      <GoalEditor initial={b.target} onCancel={() => setEditing(null)} onSave={(g) => save('BUSINESS', b.businessType, TYPE_LABEL[b.businessType], g)} />
                    ) : (
                      <div className="flex items-center gap-4">
                        <Ring value={pct(b.achieved.amount, b.target.amount)} size={64} stroke={7} />
                        <div className="flex-1 min-w-0">
                          <p className="text-[18px] font-bold text-ink leading-tight"><CountUp value={b.achieved.amount} /></p>
                          <p className="text-[12px] text-ink-muted">{b.target.amount > 0 ? <>of {inr(b.target.amount)} target</> : <i>no target set</i>}</p>
                          {b.target.amount > 0 && <p className={cn('text-[11.5px] mt-0.5 font-medium', b.achieved.amount >= b.target.amount ? 'text-green-600' : 'text-red-500')}>{b.achieved.amount >= b.target.amount ? `+${inr(b.achieved.amount - b.target.amount)} over target` : `${inr(b.target.amount - b.achieved.amount)} remaining`}</p>}
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <ChartCard title={<>Person progress <span className="text-[12px] font-normal text-ink-muted">· {monthLabel(month)}</span></>} delay={0.15}>
              <PeopleBulletChart people={people} />
            </ChartCard>
            <ChartCard title={<>Monthly trend <span className="text-[12px] font-normal text-ink-muted">· all businesses, last 6 months</span></>} delay={0.22}>
              <TargetTrendChart endMonth={month} fetcher={targetsApi.overview} />
            </ChartCard>
          </div>

          <section className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-ink-border flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-[15px] font-semibold text-ink flex items-center gap-2"><Users className="w-4 h-4 text-brand" /> Person targets <span className="text-[12px] font-normal text-ink-muted">(Sales Heads and BDEs)</span></h3>
              {team.t > 0 && <span className="text-[12.5px] text-ink-muted">Team: <b className="text-ink">{inr(team.a)}</b> / {inr(team.t)} · {pct(team.a, team.t)}%</span>}
            </div>
            {people.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-ink-muted">No active Sales Head or BDE users found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[720px]">
                  <thead className="bg-ink-bg">
                    <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3 w-[34%]">Total sales target</th>
                      <th className="px-4 py-3">By business (collected / target)</th>
                      <th className="px-4 py-3 w-24"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((p) => {
                      const key = `USER:${p.id}`;
                      return (
                        <tr key={p.id} className="border-t border-ink-border align-top">
                          <td className="px-4 py-3">
                            <div className="font-medium text-ink">{p.name}</div>
                            <div className="text-[11.5px] text-ink-muted">{ROLE_LABEL[p.role] || p.role}</div>
                          </td>
                          {editing === key ? (
                            <td className="px-4 py-3" colSpan={3}><SplitEditor initial={p.targetByType || {}} legacyTotal={p.target.amount} onCancel={() => setEditing(null)} onSave={(split) => save('USER', p.id, p.name, { amount: Object.values(split).reduce((a, n) => a + n, 0), count: 0 }, split)} /></td>
                          ) : (
                            <>
                              <td className="px-4 py-3"><Progress achieved={p.achieved.amount} target={p.target.amount} /></td>
                              <td className="px-4 py-3"><BusinessSplit p={p} /></td>
                              <td className="px-4 py-3 text-right"><button onClick={() => setEditing(key)} className="text-[12px] text-brand hover:underline font-medium inline-flex items-center gap-1"><Edit2 className="w-3 h-3" /> {p.target.amount ? 'Edit' : 'Set'}</button></td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  Accounts → Reports: target vs achieved for the chosen month
// ─────────────────────────────────────────────────────────────
export function TargetsSummary({ month, onManage }: { month: string; onManage?: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['targets', month], queryFn: () => targetsApi.overview(month) });
  if (isLoading || !data) return null;
  const people = data.people.filter((p) => p.target.amount > 0 || p.achieved.amount > 0);
  const anyTarget = data.business.some((b) => b.target.amount > 0) || data.people.some((p) => p.target.amount > 0);
  const Row = ({ name, sub, target, achieved }: { name: string; sub?: string; target: number; achieved: number }) => {
    const diff = target - achieved; const p = pct(achieved, target);
    return (
      <tr className="border-t border-ink-border">
        <td className="px-4 py-2.5"><span className="font-medium text-ink">{name}</span>{sub && <span className="text-[11.5px] text-ink-muted"> · {sub}</span>}</td>
        <td className="px-4 py-2.5 text-right">{target > 0 ? inr(target) : <span className="text-ink-muted italic">—</span>}</td>
        <td className="px-4 py-2.5 text-right font-semibold text-green-600">{inr(achieved)}</td>
        <td className={cn('px-4 py-2.5 text-right', target <= 0 ? 'text-ink-muted' : diff > 0 ? 'text-red-500' : 'text-green-600 font-medium')}>{target <= 0 ? '—' : diff > 0 ? inr(diff) : diff === 0 ? 'Reached' : `+${inr(-diff)} over`}</td>
        <td className="px-4 py-2.5 w-40">{target > 0 ? (<div className="flex items-center gap-2"><div className="h-1.5 flex-1 bg-gray-100 rounded-full overflow-hidden"><div className={cn('h-full rounded-full', barColor(p))} style={{ width: `${Math.min(100, p)}%` }} /></div><span className={cn('text-[12px] font-semibold w-10 text-right', p >= 100 ? 'text-green-600' : 'text-ink-muted')}>{p}%</span></div>) : <span className="text-[12px] text-ink-muted">no target</span>}</td>
      </tr>
    );
  };
  const head = (title: string) => (
    <thead className="bg-ink-bg"><tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
      <th className="px-4 py-2.5">{title}</th><th className="px-4 py-2.5 text-right">Target</th><th className="px-4 py-2.5 text-right">Collected</th><th className="px-4 py-2.5 text-right">Remaining</th><th className="px-4 py-2.5">Progress</th>
    </tr></thead>
  );
  return (
    <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm cp-fade-up">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h3 className="text-[16px] font-semibold text-ink flex items-center gap-2"><Target className="w-5 h-5 text-brand" /> Sales targets — {monthLabel(month)}</h3>
        {onManage && <button onClick={onManage} className="text-[12.5px] text-brand hover:underline font-medium">Set / edit targets</button>}
      </div>
      {!anyTarget && <p className="text-[13px] text-ink-muted mb-3">No sales targets set for {monthLabel(month)}.{onManage ? ' Use “Set / edit targets” to add them.' : ''} Collected amounts are shown below.</p>}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="overflow-x-auto border border-ink-border rounded-lg">
          <table className="w-full text-[13px] min-w-[520px]">{head('Business')}<tbody>
            {data.business.map((b) => <Row key={b.businessType} name={TYPE_LABEL[b.businessType]} target={b.target.amount} achieved={b.achieved.amount} />)}
          </tbody></table>
        </div>
        <div className="overflow-x-auto border border-ink-border rounded-lg">
          <table className="w-full text-[13px] min-w-[520px]">{head('Person')}<tbody>
            {people.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-ink-muted">No person targets or collections this month.</td></tr>}
            {people.map((p) => <Row key={p.id} name={p.name} sub={ROLE_LABEL[p.role] || p.role} target={p.target.amount} achieved={p.achieved.amount} />)}
          </tbody></table>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  Dashboard card: the logged-in person's own target
// ─────────────────────────────────────────────────────────────
export function MyTargetCard() {
  const { data } = useQuery({ queryKey: ['targets', 'me'], queryFn: () => targetsApi.mine() });
  if (!data || !data.target || !data.target.amount) return null; // nothing to show until a sales target is set
  const t = data.target;
  const p = pct(data.achieved.amount, t.amount);
  const [y, m] = data.month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = Number(thisMonth() === data.month ? new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(8, 10) : daysInMonth);
  const daysLeft = Math.max(0, daysInMonth - today);
  const remaining = Math.max(0, t.amount - data.achieved.amount);
  return (
    <div className="bg-white border border-ink-border rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <h3 className="text-[15px] font-semibold text-ink flex items-center gap-2"><Target className="w-5 h-5 text-brand" /> My target — {monthLabel(data.month)}</h3>
        <span className="text-[12px] text-ink-muted">{daysLeft} day{daysLeft === 1 ? '' : 's'} left</span>
      </div>
      {t.amount > 0 && (
        <div>
          <div className="flex items-end justify-between gap-2">
            <div><span className="text-2xl font-bold text-ink">{inr(data.achieved.amount)}</span><span className="text-[13px] text-ink-muted"> / {inr(t.amount)}</span></div>
            <span className={cn('text-[18px] font-bold', p >= 100 ? 'text-green-600' : 'text-brand')}>{p}%</span>
          </div>
          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden mt-2"><div className={cn('h-full rounded-full transition-all duration-700', barColor(p))} style={{ width: `${Math.min(100, p)}%` }} /></div>
          <p className="text-[12px] text-ink-muted mt-1.5 flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5" />{remaining > 0 ? <>{inr(remaining)} more to reach your target</> : <span className="text-green-600 font-medium">Target achieved{data.achieved.amount > t.amount ? ` — ${inr(data.achieved.amount - t.amount)} over target` : ''}. Great work!</span>}</p>
        </div>
      )}
      {(() => {
        const tbt = data.targetByType || {};
        const keys = TYPES.filter((k) => (tbt[k] || 0) > 0 || (data.byType[k]?.amount || 0) > 0);
        if (keys.length === 0) return null;
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
            {keys.map((k) => {
              const tg = tbt[k] || 0; const a = data.byType[k]?.amount || 0; const pc = pct(a, tg);
              return (
                <div key={k} className="px-3 py-2 rounded-lg bg-ink-bg border border-ink-border">
                  <div className="text-[11.5px] text-ink-muted">{TYPE_LABEL[k]}</div>
                  <div className="text-[13px] text-ink"><b>{inr(a)}</b>{tg > 0 && <span className="text-ink-muted"> / {inr(tg)}</span>}{tg > 0 && <span className={cn('ml-1.5 text-[11.5px] font-semibold', pc >= 100 ? 'text-green-600' : 'text-brand')}>{pc}%</span>}</div>
                  {tg > 0 && <div className="h-1 bg-white rounded-full overflow-hidden mt-1"><div className={cn('h-full rounded-full', pc >= 100 ? 'bg-green-500' : 'bg-brand')} style={{ width: `${Math.min(100, pc)}%` }} /></div>}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}
