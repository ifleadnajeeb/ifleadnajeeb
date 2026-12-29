import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Workflow, Zap, CheckCircle2, XCircle, Plus, Pencil, History, X, RotateCcw, MinusCircle, Loader2, Trash2, ChevronUp, ChevronDown, Info,
} from 'lucide-react';
import { api } from '@/shared/api/client';
import { toast } from '@/shared/utils/toast';
import { cn } from '@/shared/utils/cn';

/* ───────── types & API ───────── */

type Action =
  | { type: 'assign_lead'; userIds: string[] }
  | { type: 'create_task'; title: string; description?: string; priority: string; dueInDays: number; assignTo: string }
  | { type: 'create_followup'; title: string; notes?: string; dueInDays: number; time: string; assignTo: string }
  | { type: 'notify'; to: string; title: string; body?: string }
  | { type: 'notify_admin'; title: string; body?: string }
  | { type: 'send_template'; name: string; language: string; params: string[] }
  | { type: 'update_lead'; status?: string; priority?: string };
interface Conditions { services?: string[]; statuses?: string[]; employee?: string; response?: string; inactiveDays?: number; payment?: string; consent?: string }
interface RuleForm { name: string; trigger: string; triggerConfig: { days?: number; toStatuses?: string[] }; conditions: Conditions; actions: Action[]; enabled: boolean }
interface Rule extends RuleForm {
  id: string; triggerLabel: string; conditionText: string; actionText: string; runsAs: string;
  lastRun: { at: string; status: string; error: string | null } | null; success: number; failed: number; skipped: number;
}
interface Run { id: string; ruleId: string; ruleName: string; triggerLabel: string; label: string | null; status: string; steps: { i: number; type: string; status: string; message: string }[]; error: string | null; attempts: number; createdAt: string }
interface Options { triggers: { key: string; label: string; entity: string }[]; statuses: string[]; services: string[]; users: { id: string; name: string; role: string }[] }

const svc = {
  list: async () => (await api.get('/automation')).data.data as { stats: { total: number; active: number; success: number; failed: number }; rules: Rule[] },
  options: async () => (await api.get('/automation/options')).data.data as Options,
  runs: async (p: { ruleId?: string; status?: string }) => (await api.get('/automation/runs', { params: p })).data.data as Run[],
  save: async (id: string | null, body: RuleForm) => (id ? await api.put(`/automation/${id}`, body) : await api.post('/automation', body)).data.data as Rule,
  enabled: async (id: string, enabled: boolean) => (await api.post(`/automation/${id}/enabled`, { enabled })).data.data as Rule,
  retry: async (id: string) => (await api.post(`/automation/runs/${id}/retry`)).data.data as Run,
};
const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'Something went wrong';
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const roleName = (r: string) => (r === 'BDM' ? 'GM' : r === 'SALES_HEAD' ? 'Sales Head' : r);

const ACTIONS: { type: Action['type']; label: string; help: string }[] = [
  { type: 'assign_lead', label: 'Assign lead', help: 'Give the lead to one person, or share between several (fewest open leads first).' },
  { type: 'create_task', label: 'Create task', help: 'A task in Tasks, due in a number of days.' },
  { type: 'create_followup', label: 'Create follow-up', help: 'A follow-up on the lead or customer.' },
  { type: 'notify', label: 'Send notification', help: 'An in-app notification to CRM users.' },
  { type: 'send_template', label: 'Send approved WhatsApp template', help: 'Only Meta-approved templates. Never sent to customers who sent STOP.' },
  { type: 'update_lead', label: 'Update lead', help: 'Change status or priority (normal status rules apply).' },
  { type: 'notify_admin', label: 'Notify Admin', help: 'A notification to every Admin.' },
];
const newAction = (type: Action['type']): Action => {
  switch (type) {
    case 'assign_lead': return { type, userIds: [] };
    case 'create_task': return { type, title: 'Call {name}', priority: 'MEDIUM', dueInDays: 1, assignTo: 'owner' };
    case 'create_followup': return { type, title: 'Follow up with {name}', dueInDays: 1, time: '10:00', assignTo: 'owner' };
    case 'notify': return { type, to: 'owner', title: '{name} needs attention' };
    case 'notify_admin': return { type, title: '{name} needs attention' };
    case 'send_template': return { type, name: '', language: 'en', params: [] };
    case 'update_lead': return { type, priority: 'HIGH' };
  }
};
const EMPTY: RuleForm = { name: '', trigger: 'new_lead', triggerConfig: {}, conditions: {}, actions: [newAction('create_task')], enabled: true };

/* ───────── panel ───────── */

export default function AutomationPanel() {
  const q = useQuery({ queryKey: ['automation'], queryFn: svc.list, refetchInterval: 30_000 });
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [history, setHistory] = useState<{ ruleId?: string; status?: string; title: string } | null>(null);
  const toggle = useMutation({
    mutationFn: (r: Rule) => svc.enabled(r.id, !r.enabled),
    onSuccess: (r) => { toast(r.enabled ? 'Automation turned on' : 'Automation turned off', r.enabled ? `Runs as ${r.runsAs}` : undefined, 'success'); qc.invalidateQueries({ queryKey: ['automation'] }); },
    onError: (e) => toast('Could not change', errMsg(e), 'error'),
  });

  if (q.isError) return <div className="bg-white border border-ink-border rounded-xl p-8 text-center text-[13.5px] text-ink-muted">{errMsg(q.error)}</div>;
  if (!q.data) return <div className="text-[13px] text-ink-muted">Loading automations…</div>;
  const { stats, rules } = q.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <h2 className="text-lg font-semibold text-ink">Automation Rules</h2>
          <p className="text-[13px] text-ink-muted">When something happens in the CRM, do the next step automatically. Rules act as the person who last saved them, with that person's permissions.</p>
        </div>
        <button onClick={() => setHistory({ title: 'Execution history' })} className="h-9 px-3 rounded-md border border-ink-border bg-white text-[13px] flex items-center gap-1.5 hover:bg-gray-50"><History className="w-4 h-4" />Execution history</button>
        <button onClick={() => setEditing('new')} className="h-9 px-3 rounded-md bg-brand text-white text-[13px] font-medium flex items-center gap-1.5 hover:bg-brand-hover"><Plus className="w-4 h-4" />Create automation</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat icon={Workflow} label="Total automations" value={stats.total} />
        <Stat icon={Zap} label="Active automations" value={stats.active} />
        <Stat icon={CheckCircle2} label="Successful executions" value={stats.success} />
        <Stat icon={XCircle} label="Failed executions" value={stats.failed} tone={stats.failed ? 'bad' : undefined} onClick={stats.failed ? () => setHistory({ status: 'failed', title: 'Failed executions' }) : undefined} />
      </div>

      <div className="bg-white border border-ink-border rounded-xl overflow-hidden">
        {rules.length === 0 ? (
          <div className="p-10 text-center">
            <Workflow className="w-8 h-8 mx-auto text-ink-muted mb-2" />
            <p className="text-[14px] font-medium text-ink">No automations yet</p>
            <p className="text-[13px] text-ink-muted mb-3">For example: when a new SEO lead arrives, assign it and create a call task.</p>
            <button onClick={() => setEditing('new')} className="h-9 px-4 rounded-md bg-brand text-white text-[13px] font-medium">Create automation</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] min-w-[900px]">
              <thead><tr className="text-[12px] text-ink-muted border-b border-ink-border">
                {['Automation', 'Trigger', 'Condition', 'Action', 'Status', 'Last execution', ''].map((h, i) => <th key={i} className="text-left font-medium px-3 py-2.5">{h}</th>)}
              </tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="border-b border-ink-border/60 align-top">
                    <td className="px-3 py-2.5"><div className="font-medium text-ink">{r.name}</div><div className="text-[11.5px] text-ink-muted">Runs as {r.runsAs} · {r.success} ok · {r.failed} failed</div></td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.triggerLabel}</td>
                    <td className="px-3 py-2.5 text-ink-muted max-w-[220px]">{r.conditionText}</td>
                    <td className="px-3 py-2.5 max-w-[280px]">{r.actionText}</td>
                    <td className="px-3 py-2.5">
                      <button role="switch" aria-checked={r.enabled} aria-label={`${r.enabled ? 'Turn off' : 'Turn on'} ${r.name}`} disabled={toggle.isPending} onClick={() => toggle.mutate(r)}
                        className={cn('relative inline-flex h-5 w-9 rounded-full transition-colors', r.enabled ? 'bg-green-600' : 'bg-gray-300')}>
                        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', r.enabled ? 'left-[18px]' : 'left-0.5')} />
                      </button>
                      <div className="text-[11.5px] text-ink-muted mt-0.5">{r.enabled ? 'Active' : 'Off'}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.lastRun ? <><RunBadge status={r.lastRun.status} /><div className="text-[11.5px] text-ink-muted mt-0.5">{when(r.lastRun.at)}</div></> : <span className="text-ink-muted">Never</span>}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-right">
                      <button onClick={() => setEditing(r)} className="text-[12.5px] text-brand font-medium inline-flex items-center gap-1 mr-3"><Pencil className="w-3.5 h-3.5" />Edit</button>
                      <button onClick={() => setHistory({ ruleId: r.id, title: r.name })} className="text-[12.5px] text-brand font-medium inline-flex items-center gap-1"><History className="w-3.5 h-3.5" />History</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && <Editor rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {history && <HistoryModal filter={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone, onClick }: { icon: typeof Zap; label: string; value: number; tone?: 'bad'; onClick?: () => void }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={cn('bg-white border border-ink-border rounded-xl p-3.5 text-left', onClick && 'hover:border-brand')}>
      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted"><Icon className={cn('w-3.5 h-3.5', tone ? 'text-red-600' : 'text-brand')} />{label}</div>
      <div className={cn('text-[24px] font-semibold mt-1', tone ? 'text-red-600' : 'text-ink')}>{value}</div>
    </C>
  );
}

function RunBadge({ status }: { status: string }) {
  const m: Record<string, [string, string, typeof Zap]> = {
    success: ['Success', 'bg-green-50 text-green-700', CheckCircle2], failed: ['Failed', 'bg-red-50 text-red-700', XCircle],
    skipped: ['Skipped', 'bg-gray-100 text-gray-600', MinusCircle], running: ['Running', 'bg-blue-50 text-blue-700', Loader2],
  };
  const [label, cls, Icon] = m[status] ?? [status, 'bg-gray-100 text-gray-600', MinusCircle];
  return <span className={cn('inline-flex items-center gap-1 text-[11.5px] font-medium px-1.5 py-0.5 rounded', cls)}><Icon className={cn('w-3 h-3', status === 'running' && 'animate-spin')} />{label}</span>;
}

function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className={cn('bg-white w-full rounded-t-2xl sm:rounded-xl max-h-[90vh] flex flex-col', wide ? 'sm:max-w-3xl' : 'sm:max-w-2xl')} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center px-4 py-3 border-b border-ink-border"><h3 className="text-[15px] font-semibold text-ink flex-1 truncate">{title}</h3><button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-gray-100"><X className="w-4 h-4" /></button></div>
        <div className="p-4 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/* ───────── history ───────── */

function HistoryModal({ filter, onClose }: { filter: { ruleId?: string; status?: string; title: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(filter.status ?? '');
  const q = useQuery({ queryKey: ['automation-runs', filter.ruleId, status], queryFn: () => svc.runs({ ruleId: filter.ruleId, status: status || undefined }) });
  const retry = useMutation({
    mutationFn: svc.retry,
    onSuccess: (r) => { toast(r.status === 'success' ? 'Retry succeeded' : 'Retry failed again', r.error ?? undefined, r.status === 'success' ? 'success' : 'error'); qc.invalidateQueries({ queryKey: ['automation-runs'] }); qc.invalidateQueries({ queryKey: ['automation'] }); },
    onError: (e) => toast('Could not retry', errMsg(e), 'error'),
  });
  return (
    <Modal title={`${filter.title} · history`} onClose={onClose} wide>
      <div className="flex gap-1 mb-3">
        {[['', 'All'], ['success', 'Success'], ['failed', 'Failed'], ['skipped', 'Skipped']].map(([v, l]) => (
          <button key={v} onClick={() => setStatus(v)} className={cn('h-7 px-2.5 rounded-md text-[12px] border', status === v ? 'bg-ink text-white border-ink' : 'bg-white border-ink-border text-ink-muted')}>{l}</button>
        ))}
      </div>
      {!q.data ? <p className="text-[13px] text-ink-muted">Loading…</p> : q.data.length === 0 ? <p className="text-[13px] text-ink-muted">No executions yet.</p> : (
        <ul className="divide-y divide-ink-border">
          {q.data.map((r) => (
            <li key={r.id} className="py-2.5 text-[13px]">
              <div className="flex items-start gap-2 flex-wrap">
                <RunBadge status={r.status} />
                <div className="flex-1 min-w-[180px]">
                  <span className="font-medium text-ink">{r.label || 'Record'}</span>
                  <span className="text-ink-muted"> · {filter.ruleId ? r.triggerLabel : r.ruleName}</span>
                  <div className="text-[11.5px] text-ink-muted">{when(r.createdAt)}{r.attempts > 1 ? ` · ${r.attempts} attempts` : ''}</div>
                </div>
                {r.status === 'failed' && (
                  <button disabled={retry.isPending} onClick={() => retry.mutate(r.id)} className="h-7 px-2.5 rounded-md border border-ink-border text-[12px] font-medium flex items-center gap-1 hover:bg-gray-50 disabled:opacity-50">
                    <RotateCcw className={cn('w-3.5 h-3.5', retry.isPending && retry.variables === r.id && 'animate-spin')} />Retry failed steps
                  </button>
                )}
              </div>
              {r.status === 'skipped' && r.error && <div className="text-[12px] text-ink-muted mt-1 ml-1">{r.error}</div>}
              {r.steps.length > 0 && (
                <ul className="mt-1.5 ml-1 space-y-0.5">
                  {r.steps.map((s) => (
                    <li key={s.i} className="flex gap-1.5 text-[12px]">
                      {s.status === 'done' ? <CheckCircle2 className="w-3.5 h-3.5 text-green-600 mt-0.5 shrink-0" /> : s.status === 'failed' ? <XCircle className="w-3.5 h-3.5 text-red-600 mt-0.5 shrink-0" /> : <MinusCircle className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />}
                      <span className={cn(s.status === 'failed' ? 'text-red-700' : 'text-ink')}>{s.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {r.status === 'failed' && r.steps.length === 0 && r.error && <div className="text-[12px] text-red-700 mt-1 ml-1">{r.error}</div>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11.5px] text-ink-muted mt-3 flex gap-1"><Info className="w-3.5 h-3.5 shrink-0 mt-px" />Retry runs only the steps that failed. Steps that already worked are never done twice.</p>
    </Modal>
  );
}

/* ───────── editor ───────── */

const inputCls = 'w-full h-9 px-2 border border-ink-border rounded-md text-[13px] bg-white';
const Label = ({ children }: { children: React.ReactNode }) => <span className="block text-[12.5px] font-medium text-ink mb-1">{children}</span>;

function Chips({ all, value, onChange, render }: { all: string[]; value: string[]; onChange: (v: string[]) => void; render?: (s: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((s) => {
        const on = value.includes(s);
        return <button type="button" key={s} onClick={() => onChange(on ? value.filter((x) => x !== s) : [...value, s])} aria-pressed={on}
          className={cn('h-7 px-2.5 rounded-full text-[12px] border', on ? 'bg-brand text-white border-brand' : 'bg-white border-ink-border text-ink')}>{render ? render(s) : s}</button>;
      })}
    </div>
  );
}

function Editor({ rule, onClose }: { rule: Rule | null; onClose: () => void }) {
  const qc = useQueryClient();
  const opts = useQuery({ queryKey: ['automation-options'], queryFn: svc.options });
  const [f, setF] = useState<RuleForm>(() => rule ? { name: rule.name, trigger: rule.trigger, triggerConfig: rule.triggerConfig ?? {}, conditions: rule.conditions ?? {}, actions: rule.actions, enabled: rule.enabled } : EMPTY);
  const save = useMutation({
    mutationFn: () => svc.save(rule?.id ?? null, f),
    onSuccess: () => { toast(rule ? 'Automation saved' : 'Automation created', undefined, 'success'); qc.invalidateQueries({ queryKey: ['automation'] }); onClose(); },
    onError: (e) => toast('Could not save', errMsg(e), 'error'),
  });
  const o = opts.data;
  if (!o) return <Modal title={rule ? 'Edit automation' : 'Create automation'} onClose={onClose}><p className="text-[13px] text-ink-muted">Loading…</p></Modal>;
  const c = f.conditions;
  const setC = (k: keyof Conditions, v: any) => setF({ ...f, conditions: { ...c, [k]: v === '' || (Array.isArray(v) && !v.length) || Number.isNaN(v) ? undefined : v } });
  const setA = (i: number, a: Action) => setF({ ...f, actions: f.actions.map((x, k) => (k === i ? a : x)) });
  const move = (i: number, d: -1 | 1) => { const a = [...f.actions]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setF({ ...f, actions: a }); };
  const entity = o.triggers.find((t) => t.key === f.trigger)?.entity;
  const allowedActions = ACTIONS.filter((a) => !(entity === 'customer' && ['assign_lead', 'update_lead'].includes(a.type)) && !(f.trigger === 'employee_reassignment' && a.type === 'assign_lead'));
  const sel = (value: string | undefined, onChange: (v: string) => void, options: [string, string][], label: string) => (
    <label className="block"><Label>{label}</Label>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={inputCls}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  );
  const people: [string, string][] = o.users.map((u) => [u.id, `${u.name} · ${roleName(u.role)}`]);

  return (
    <Modal title={rule ? 'Edit automation' : 'Create automation'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-5 text-[13px]">
        <label className="block"><Label>Name</Label><input required maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. New SEO leads to sales" className={inputCls} /></label>

        <fieldset className="space-y-3">
          <legend className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">1 · When</legend>
          {sel(f.trigger, (v) => setF({ ...f, trigger: v, triggerConfig: {} }), o.triggers.map((t) => [t.key, t.label]), 'Trigger')}
          {f.trigger === 'customer_inactive' && <label className="block"><Label>Days without any contact</Label><input type="number" min={1} max={365} required value={f.triggerConfig.days ?? ''} onChange={(e) => setF({ ...f, triggerConfig: { days: Number(e.target.value) || undefined } })} className={cn(inputCls, 'max-w-[140px]')} /><span className="text-[12px] text-ink-muted">Open leads only, checked every few minutes, at most 50 per check. Leads that were already inactive before you save the rule are not included.</span></label>}
          {f.trigger === 'followup_due' && <p className="text-[12px] text-ink-muted">Runs when a pending follow-up reaches its due time (checked every few minutes).</p>}
          {f.trigger === 'lead_status_changed' && <div><Label>Only when changed to (optional)</Label><Chips all={o.statuses} value={f.triggerConfig.toStatuses ?? []} render={pretty} onChange={(v) => setF({ ...f, triggerConfig: { toStatuses: v.length ? v : undefined } })} /></div>}
          {f.trigger === 'payment_received' && <p className="text-[12px] text-ink-muted">Runs for a Razorpay payment recorded on a customer, or a new payment step saved in Accounts.</p>}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">2 · Only if (all optional)</legend>
          {o.services.length > 0 && <div><Label>Service category</Label><Chips all={o.services} value={c.services ?? []} onChange={(v) => setC('services', v)} /></div>}
          <div><Label>Lead status</Label><Chips all={o.statuses} value={c.statuses ?? []} render={pretty} onChange={(v) => setC('statuses', v)} /></div>
          <div className="grid sm:grid-cols-2 gap-3">
            {sel(c.employee, (v) => setC('employee', v), [['', 'Any'], ['active', 'Assigned employee is active'], ['inactive_or_none', 'Unassigned or employee inactive']], 'Employee availability')}
            {sel(c.response, (v) => setC('response', v), [['', 'Any'], ['customer_waiting', 'Customer is waiting for our reply'], ['no_reply', 'Customer has not replied to us'], ['never_messaged', 'No WhatsApp chat yet']], 'Customer response')}
            <label className="block"><Label>Time since last interaction (days, at least)</Label><input type="number" min={1} max={365} value={c.inactiveDays ?? ''} onChange={(e) => setC('inactiveDays', e.target.value ? Number(e.target.value) : '')} className={inputCls} placeholder="Any" /></label>
            {sel(c.payment, (v) => setC('payment', v), [['', 'Any'], ['paid', 'Paid'], ['pending', 'Pending'], ['failed', 'Failed'], ['none', 'No payment yet']], 'Payment status')}
            {sel(c.consent, (v) => setC('consent', v), [['', 'Any'], ['not_opted_out', 'Has not sent STOP'], ['gave_consent', 'Gave marketing consent on a form']], 'Customer consent')}
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">3 · Do this (in order)</legend>
          {f.actions.map((a, i) => (
            <div key={i} className="border border-ink-border rounded-lg p-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-ink text-white text-[11px] flex items-center justify-center shrink-0">{i + 1}</span>
                <select aria-label={`Action ${i + 1}`} value={a.type} onChange={(e) => setA(i, newAction(e.target.value as Action['type']))} className={cn(inputCls, 'flex-1')}>
                  {allowedActions.map((x) => <option key={x.type} value={x.type}>{x.label}</option>)}
                </select>
                <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="p-1 text-ink-muted hover:text-ink"><ChevronUp className="w-4 h-4" /></button>
                <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="p-1 text-ink-muted hover:text-ink"><ChevronDown className="w-4 h-4" /></button>
                <button type="button" aria-label="Remove action" disabled={f.actions.length === 1} onClick={() => setF({ ...f, actions: f.actions.filter((_, k) => k !== i) })} className="p-1 text-ink-muted hover:text-red-600 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
              </div>
              <p className="text-[12px] text-ink-muted">{ACTIONS.find((x) => x.type === a.type)?.help}</p>
              <ActionFields a={a} onChange={(x) => setA(i, x)} o={o} people={people} />
            </div>
          ))}
          {f.actions.length < 5 && <button type="button" onClick={() => setF({ ...f, actions: [...f.actions, newAction('notify')] })} className="text-[12.5px] text-brand font-medium inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Add action</button>}
          <p className="text-[12px] text-ink-muted">In text you can use {'{name}'}, {'{phone}'}, {'{service}'}, {'{status}'} and {'{owner}'}.</p>
        </fieldset>

        <label className="flex items-center gap-2"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />Active</label>
        <div className="flex justify-end gap-2 border-t border-ink-border pt-3">
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-md border border-ink-border">Cancel</button>
          <button disabled={save.isPending} className="h-9 px-4 rounded-md bg-brand text-white font-medium disabled:opacity-50">{save.isPending ? 'Saving…' : rule ? 'Save automation' : 'Create automation'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ActionFields({ a, onChange, o, people }: { a: Action; onChange: (a: Action) => void; o: Options; people: [string, string][] }) {
  const assignOpts: [string, string][] = [['owner', 'The lead / customer owner'], ...people];
  const text = (label: string, value: string, set: (v: string) => void, req = true) => <label className="block flex-1 min-w-[200px]"><Label>{label}</Label><input required={req} maxLength={150} value={value} onChange={(e) => set(e.target.value)} className={inputCls} /></label>;
  const select = (label: string, value: string, set: (v: string) => void, options: [string, string][]) => <label className="block"><Label>{label}</Label><select value={value} onChange={(e) => set(e.target.value)} className={inputCls}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  switch (a.type) {
    case 'assign_lead':
      return <div><Label>Assign to (choose one, or several to share)</Label><Chips all={o.users.map((u) => u.id)} value={a.userIds} render={(id) => o.users.find((u) => u.id === id)?.name ?? id} onChange={(v) => onChange({ ...a, userIds: v })} /></div>;
    case 'create_task':
      return <div className="grid sm:grid-cols-2 gap-2.5">
        {text('Task title', a.title, (v) => onChange({ ...a, title: v }))}
        {select('Assign to', a.assignTo, (v) => onChange({ ...a, assignTo: v }), assignOpts)}
        {select('Priority', a.priority, (v) => onChange({ ...a, priority: v }), [['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High'], ['URGENT', 'Urgent']])}
        <label className="block"><Label>Due in (days)</Label><input type="number" min={0} max={90} value={a.dueInDays} onChange={(e) => onChange({ ...a, dueInDays: Number(e.target.value) })} className={inputCls} /></label>
      </div>;
    case 'create_followup':
      return <div className="grid sm:grid-cols-2 gap-2.5">
        {text('Follow-up title', a.title, (v) => onChange({ ...a, title: v }))}
        {select('Assign to', a.assignTo, (v) => onChange({ ...a, assignTo: v }), assignOpts)}
        <label className="block"><Label>Due in (days)</Label><input type="number" min={0} max={90} value={a.dueInDays} onChange={(e) => onChange({ ...a, dueInDays: Number(e.target.value) })} className={inputCls} /></label>
        <label className="block"><Label>Time (India)</Label><input type="time" value={a.time} onChange={(e) => onChange({ ...a, time: e.target.value })} className={inputCls} /></label>
      </div>;
    case 'notify':
      return <div className="grid sm:grid-cols-2 gap-2.5">
        {select('Notify', a.to, (v) => onChange({ ...a, to: v }), [['owner', 'The lead / customer owner'], ['admins', 'All Admins'], ['gms', 'All GMs'], ...people])}
        {text('Title', a.title, (v) => onChange({ ...a, title: v }))}
      </div>;
    case 'notify_admin':
      return text('Title', a.title, (v) => onChange({ ...a, title: v }));
    case 'send_template':
      return <div className="grid sm:grid-cols-3 gap-2.5">
        <label className="block sm:col-span-2"><Label>Approved template name (as in Meta)</Label><input required pattern="[a-z0-9_]+" title="lowercase letters, numbers and _" value={a.name} onChange={(e) => onChange({ ...a, name: e.target.value.trim() })} placeholder="welcome_message" className={inputCls} /></label>
        <label className="block"><Label>Language</Label><input required value={a.language} onChange={(e) => onChange({ ...a, language: e.target.value.trim() })} placeholder="en" className={inputCls} /></label>
        <label className="block sm:col-span-3"><Label>Template values {'{{1}}'}, {'{{2}}'}… (comma separated, optional)</Label><input value={a.params.join(', ')} onChange={(e) => onChange({ ...a, params: e.target.value ? e.target.value.split(',').map((x) => x.trim()) : [] })} placeholder="{name}, {service}" className={inputCls} /></label>
      </div>;
    case 'update_lead':
      return <div className="grid sm:grid-cols-2 gap-2.5">
        {select('New status', a.status ?? '', (v) => onChange({ ...a, status: v || undefined }), [['', 'No change'], ...o.statuses.map((s) => [s, pretty(s)] as [string, string])])}
        {select('New priority', a.priority ?? '', (v) => onChange({ ...a, priority: v || undefined }), [['', 'No change'], ['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High'], ['HOT', 'Hot']])}
      </div>;
  }
}
