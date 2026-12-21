import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Target, ChevronLeft, ChevronRight, Edit2, Check, X, Briefcase, Users, TrendingUp } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';

// ═════════════════════════════════════════════════════════════
//  Monthly sales targets
//  Sales ₹  = payments received in the month (all advances + balance)
//  Accounts = new accounts created in the month
// ═════════════════════════════════════════════════════════════

type Goal = { amount: number; count: number };
type BusinessRow = { businessType: string; target: Goal; achieved: Goal };
type PersonRow = { id: string; name: string; role: string; target: Goal; achieved: Goal; byType: Record<string, Goal> };
type Overview = { month: string; business: BusinessRow[]; people: PersonRow[] };
type Mine = { month: string; target: Goal | null; achieved: Goal; byType: Record<string, Goal> };

const TYPE_LABEL: Record<string, string> = {
  BUSINESS_SOLUTION: 'Business Solution',
  DIGITAL_SOLUTION: 'Digital Solution',
  SOFTWARE_SOLUTION: 'Software Solution',
};
const ROLE_LABEL: Record<string, string> = { SALES_HEAD: 'Sales Head', BDE: 'BDE' };

export const targetsApi = {
  overview: async (month: string) => (await api.get<{ data: Overview }>('/targets', { params: { month } })).data.data,
  mine: async (month?: string) => (await api.get<{ data: Mine }>('/targets/me', { params: month ? { month } : {} })).data.data,
  set: async (body: { month: string; scope: 'BUSINESS' | 'USER'; ref: string; amount: number; count: number }) =>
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

function Progress({ label, achieved, target, money }: { label: string; achieved: number; target: number; money?: boolean }) {
  const p = pct(achieved, target);
  const fmt = (n: number) => (money ? inr(n) : String(n));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-ink-muted">{label}</span>
        {target > 0 ? (
          <span className="text-ink"><b>{fmt(achieved)}</b> / {fmt(target)} <span className={cn('ml-1 font-semibold', p >= 100 ? 'text-green-600' : 'text-ink-muted')}>{p}%</span></span>
        ) : (
          <span className="text-ink-muted">{fmt(achieved)} · <i>no target</i></span>
        )}
      </div>
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mt-1">
        <div className={cn('h-full rounded-full transition-all duration-500', barColor(p))} style={{ width: `${Math.min(100, p)}%` }} />
      </div>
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

/** Inline editor for one target (₹ amount + number of accounts) */
function GoalEditor({ initial, onSave, onCancel }: { initial: Goal; onSave: (g: Goal) => Promise<void>; onCancel: () => void }) {
  const [amount, setAmount] = useState(initial.amount ? String(initial.amount) : '');
  const [count, setCount] = useState(initial.count ? String(initial.count) : '');
  const [saving, setSaving] = useState(false);
  const save = async () => { setSaving(true); try { await onSave({ amount: Number(amount) || 0, count: Number(count) || 0 }); } finally { setSaving(false); } };
  return (
    <div className="flex flex-wrap items-center gap-2" onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onCancel(); }}>
      <label className="flex items-center gap-1 text-[12px] text-ink-muted">Sales ₹
        <input type="number" min={0} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 100000" className="h-8 w-28 px-2 text-[12.5px] text-ink border border-ink-border rounded focus:outline-none focus:border-brand" />
      </label>
      <label className="flex items-center gap-1 text-[12px] text-ink-muted">Accounts
        <input type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} placeholder="e.g. 10" className="h-8 w-16 px-2 text-[12.5px] text-ink border border-ink-border rounded focus:outline-none focus:border-brand" />
      </label>
      <button onClick={save} disabled={saving} title="Save" className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save'}</button>
      <button onClick={onCancel} title="Cancel" className="h-8 w-8 border border-ink-border rounded hover:bg-gray-50 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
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

  const save = async (scope: 'BUSINESS' | 'USER', ref: string, label: string, g: Goal) => {
    try {
      await targetsApi.set({ month, scope, ref, amount: g.amount, count: g.count });
      await qc.invalidateQueries({ queryKey: ['targets'] });
      setEditing(null);
      setMsg({ ok: true, text: g.amount || g.count ? `Target saved for ${label}` : `Target cleared for ${label}` });
    } catch (e) { setMsg({ ok: false, text: apiErr(e) }); }
    setTimeout(() => setMsg(null), 3000);
  };

  const people = data?.people || [];
  const team = people.reduce((a, p) => ({ tA: a.tA + p.target.amount, tC: a.tC + p.target.count, aA: a.aA + p.achieved.amount, aC: a.aC + p.achieved.count }), { tA: 0, tC: 0, aA: 0, aC: 0 });

  return (
    <div className="space-y-5 cp-fade-up">
      <div className="bg-white border border-ink-border rounded-xl p-3 shadow-sm flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2"><Target className="w-5 h-5 text-brand" /><span className="text-[14px] font-semibold text-ink">Monthly targets:</span><span className="text-[14px] font-bold text-brand">{monthLabel(month)}</span></div>
        <MonthPicker month={month} onChange={(m) => { setMonth(m); setEditing(null); }} />
      </div>
      <p className="text-[12px] text-ink-muted -mt-2 px-1">
        <b>Sales ₹</b> counts payments received in the month (every advance and balance, by payment date). <b>Accounts</b> counts new accounts created in the month. A person's progress comes from the accounts they own.
      </p>

      {msg && <div className={cn('px-3 py-2 rounded-md text-[13px] border', msg.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700')}>{msg.text}</div>}
      {isError && <div className="px-3 py-2 rounded-md text-[13px] border bg-red-50 border-red-200 text-red-700">Could not load targets.</div>}
      {isLoading && <div className="text-[13px] text-ink-muted px-1">Loading targets…</div>}

      {data && (
        <>
          <section>
            <h3 className="text-[15px] font-semibold text-ink mb-3 flex items-center gap-2"><Briefcase className="w-4 h-4 text-brand" /> Business targets</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {data.business.map((b) => {
                const key = `BUSINESS:${b.businessType}`;
                return (
                  <div key={b.businessType} className="bg-white border border-ink-border rounded-xl p-4 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[13.5px] font-semibold text-ink">{TYPE_LABEL[b.businessType] || b.businessType}</span>
                      {editing !== key && <button onClick={() => setEditing(key)} className="text-[12px] text-brand hover:underline font-medium flex items-center gap-1"><Edit2 className="w-3 h-3" /> {b.target.amount || b.target.count ? 'Edit' : 'Set target'}</button>}
                    </div>
                    {editing === key ? (
                      <GoalEditor initial={b.target} onCancel={() => setEditing(null)} onSave={(g) => save('BUSINESS', b.businessType, TYPE_LABEL[b.businessType], g)} />
                    ) : (
                      <>
                        <Progress label="Sales" achieved={b.achieved.amount} target={b.target.amount} money />
                        <Progress label="New accounts" achieved={b.achieved.count} target={b.target.count} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-ink-border flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-[15px] font-semibold text-ink flex items-center gap-2"><Users className="w-4 h-4 text-brand" /> Person targets <span className="text-[12px] font-normal text-ink-muted">(Sales Heads and BDEs)</span></h3>
              {(team.tA > 0 || team.tC > 0) && <span className="text-[12.5px] text-ink-muted">Team: <b className="text-ink">{inr(team.aA)}</b> / {inr(team.tA)} · <b className="text-ink">{team.aC}</b> / {team.tC} accounts</span>}
            </div>
            {people.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-ink-muted">No active Sales Head or BDE users found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[860px]">
                  <thead className="bg-ink-bg">
                    <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3 w-[30%]">Sales target</th>
                      <th className="px-4 py-3 w-[22%]">New accounts target</th>
                      <th className="px-4 py-3">By business</th>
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
                            <td className="px-4 py-3" colSpan={4}><GoalEditor initial={p.target} onCancel={() => setEditing(null)} onSave={(g) => save('USER', p.id, p.name, g)} /></td>
                          ) : (
                            <>
                              <td className="px-4 py-3"><Progress label="Collected" achieved={p.achieved.amount} target={p.target.amount} money /></td>
                              <td className="px-4 py-3"><Progress label="Accounts" achieved={p.achieved.count} target={p.target.count} /></td>
                              <td className="px-4 py-3 text-[11.5px] text-ink-muted">
                                {Object.keys(p.byType).length === 0 ? '—' : Object.entries(p.byType).map(([t, g]) => (
                                  <div key={t}>{(TYPE_LABEL[t] || t).split(' ')[0]}: <b className="text-ink">{inr(g.amount)}</b> · {g.count} new</div>
                                ))}
                              </td>
                              <td className="px-4 py-3 text-right"><button onClick={() => setEditing(key)} className="text-[12px] text-brand hover:underline font-medium inline-flex items-center gap-1"><Edit2 className="w-3 h-3" /> {p.target.amount || p.target.count ? 'Edit' : 'Set'}</button></td>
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
  const withTarget = data.people.filter((p) => p.target.amount > 0 || p.target.count > 0);
  const anyBiz = data.business.some((b) => b.target.amount > 0 || b.target.count > 0);
  return (
    <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm cp-fade-up">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h3 className="text-[16px] font-semibold text-ink flex items-center gap-2"><Target className="w-5 h-5 text-brand" /> Targets vs achieved — {monthLabel(month)}</h3>
        {onManage && <button onClick={onManage} className="text-[12.5px] text-brand hover:underline font-medium">Set / edit targets</button>}
      </div>
      {!anyBiz && withTarget.length === 0 ? (
        <p className="text-[13px] text-ink-muted">No targets set for {monthLabel(month)}. {onManage ? 'Use “Set / edit targets” to add them.' : ''}</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <p className="text-[12px] uppercase tracking-wider text-ink-muted font-semibold">By business</p>
            {data.business.map((b) => (
              <div key={b.businessType} className="space-y-1.5">
                <p className="text-[13px] font-medium text-ink">{TYPE_LABEL[b.businessType]}</p>
                <Progress label="Sales" achieved={b.achieved.amount} target={b.target.amount} money />
                <Progress label="New accounts" achieved={b.achieved.count} target={b.target.count} />
              </div>
            ))}
          </div>
          <div className="space-y-3">
            <p className="text-[12px] uppercase tracking-wider text-ink-muted font-semibold">By person</p>
            {withTarget.length === 0 && <p className="text-[13px] text-ink-muted">No person targets set.</p>}
            {withTarget.map((p) => (
              <div key={p.id} className="space-y-1.5">
                <p className="text-[13px] font-medium text-ink">{p.name} <span className="text-[11.5px] font-normal text-ink-muted">· {ROLE_LABEL[p.role] || p.role}</span></p>
                <Progress label="Sales" achieved={p.achieved.amount} target={p.target.amount} money />
                {p.target.count > 0 && <Progress label="New accounts" achieved={p.achieved.count} target={p.target.count} />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  Dashboard card: the logged-in person's own target
// ─────────────────────────────────────────────────────────────
export function MyTargetCard() {
  const { data } = useQuery({ queryKey: ['targets', 'me'], queryFn: () => targetsApi.mine() });
  if (!data || !data.target) return null; // nothing to show until a target is set for this month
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
        <div className="mb-3">
          <div className="flex items-end justify-between gap-2">
            <div><span className="text-2xl font-bold text-ink">{inr(data.achieved.amount)}</span><span className="text-[13px] text-ink-muted"> / {inr(t.amount)}</span></div>
            <span className={cn('text-[18px] font-bold', p >= 100 ? 'text-green-600' : 'text-brand')}>{p}%</span>
          </div>
          <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden mt-2"><div className={cn('h-full rounded-full transition-all duration-700', barColor(p))} style={{ width: `${Math.min(100, p)}%` }} /></div>
          <p className="text-[12px] text-ink-muted mt-1.5 flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5" />{remaining > 0 ? <>{inr(remaining)} more to reach your target</> : <span className="text-green-600 font-medium">Target achieved — great work!</span>}</p>
        </div>
      )}
      {t.count > 0 && <Progress label="New accounts" achieved={data.achieved.count} target={t.count} />}
      {Object.keys(data.byType).length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {Object.entries(data.byType).map(([k, g]) => (
            <span key={k} className="text-[11.5px] px-2 py-1 rounded-full bg-ink-bg border border-ink-border text-ink-muted">{TYPE_LABEL[k]}: <b className="text-ink">{inr(g.amount)}</b></span>
          ))}
        </div>
      )}
    </div>
  );
}
