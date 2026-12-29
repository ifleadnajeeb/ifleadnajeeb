import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, ArrowRight, Users, UserSquare, MessageCircle, Clock, CheckSquare, CalendarCheck, UserX, CheckCircle2, AlertTriangle } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { handoverService, TransferResult, errMsg } from './handover';

/**
 * "Employee leaves" flow: shows what the employee holds, lets Admin/GM pick a replacement and
 * what to move, and can deactivate the employee in the same step. Nothing is deleted.
 */
export function TransferWorkModal({ user, deactivate: startDeactivate = false, onClose }: { user: { id: string; name: string; status?: string }; deactivate?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ['handover', 'summary', user.id], queryFn: () => handoverService.summary(user.id) });
  const receivers = useQuery({ queryKey: ['handover', 'receivers'], queryFn: handoverService.receivers });
  const [toUserId, setTo] = useState('');
  const [leads, setLeads] = useState<'all' | 'open' | 'none'>('all');
  const [opt, setOpt] = useState({ customers: true, chats: true, followups: true, tasks: true, appointments: true });
  const [deactivate, setDeactivate] = useState(startDeactivate && user.status !== 'INACTIVE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<TransferResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [busy, onClose]);

  const c = summary.data?.counts;
  const choices = receivers.data?.filter((r) => r.id !== user.id) ?? [];
  const rows = c ? [
    { key: 'customers', icon: UserSquare, label: 'Accounts (customers)', n: c.customers },
    { key: 'chats', icon: MessageCircle, label: 'WhatsApp chats', n: c.chats },
    { key: 'followups', icon: Clock, label: 'Pending follow-ups', n: c.followups },
    { key: 'tasks', icon: CheckSquare, label: 'Open tasks', n: c.tasks },
    { key: 'appointments', icon: CalendarCheck, label: 'Upcoming appointments', n: c.appointments },
  ] as const : [];

  const submit = async () => {
    setError('');
    if (!toUserId) return setError('Choose who receives the work.');
    const toName = choices.find((x) => x.id === toUserId)?.name;
    if (deactivate && !confirm(`Move the selected work to ${toName} and deactivate ${user.name}? ${user.name} will be logged out and cannot sign in.`)) return;
    setBusy(true);
    try {
      const r = await handoverService.transfer({ fromUserId: user.id, toUserId, leads, ...opt, deactivate, reason: reason.trim() || undefined });
      setDone(r);
      ['users', 'leads', 'customers', 'followups', 'tasks', 'appointments', 'inbox', 'handover'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Work transferred', `${user.name} → ${r.to.name}`);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[560px] max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-ink-border flex items-center gap-2">
          <h2 className="font-semibold text-ink text-[16px] flex-1">Transfer work from {user.name}</h2>
          <button onClick={onClose} disabled={busy} className="w-8 h-8 rounded-md hover:bg-ink-bg flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>

        {done ? (
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-3 text-green-700"><CheckCircle2 className="w-8 h-8" /><div className="font-semibold text-[16px]">Done: everything is now with {done.to.name}</div></div>
            <ul className="text-[14px] text-ink space-y-1 bg-ink-bg rounded-lg p-4">
              <li>{done.counts.leads} leads</li><li>{done.counts.customers} accounts</li><li>{done.counts.chats} WhatsApp chats</li>
              <li>{done.counts.followups} follow-ups</li><li>{done.counts.tasks} tasks</li><li>{done.counts.appointments} appointments</li>
              {done.deactivated && <li className="font-semibold text-amber-700">{user.name} is deactivated and logged out.</li>}
            </ul>
            <p className="text-[13px] text-ink-muted">History is kept: {done.to.name} sees all earlier conversations and notes, and each record shows who handled it before.</p>
            <button onClick={onClose} className="w-full h-10 rounded-md bg-brand text-white font-medium hover:bg-brand-hover">Close</button>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {summary.isLoading && <div className="text-ink-muted text-[14px]">Loading what {user.name} holds…</div>}
            {summary.isError && <div className="text-red-600 text-[14px]">{errMsg(summary.error)}</div>}
            {c && (
              <>
                <div>
                  <label className="block text-[12.5px] font-semibold text-ink mb-1.5">Give the work to</label>
                  <select value={toUserId} onChange={(e) => setTo(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand">
                    <option value="">Choose the replacement employee…</option>
                    {choices.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.role.replace(/_/g, ' ').toLowerCase()}</option>)}
                  </select>
                </div>

                <div className="border border-ink-border rounded-xl divide-y divide-ink-border">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <Users className="w-4 h-4 text-brand shrink-0" />
                    <span className="flex-1 text-[14px] text-ink">Leads</span>
                    <select value={leads} onChange={(e) => setLeads(e.target.value as any)} className="h-8 px-2 border border-ink-border rounded-md text-[13px] bg-white">
                      <option value="all">All ({c.leadsAll})</option>
                      <option value="open">Only open ({c.leadsOpen})</option>
                      <option value="none">Keep with {user.name}</option>
                    </select>
                  </div>
                  {rows.map((r) => (
                    <label key={r.key} className="flex items-center gap-3 px-4 py-3 cursor-pointer">
                      <r.icon className="w-4 h-4 text-brand shrink-0" />
                      <span className="flex-1 text-[14px] text-ink">{r.label}</span>
                      <span className="text-[13px] text-ink-muted w-8 text-right">{r.n}</span>
                      <input type="checkbox" checked={opt[r.key]} onChange={(e) => setOpt({ ...opt, [r.key]: e.target.checked })} className="w-4 h-4 accent-[#e71d33]" />
                    </label>
                  ))}
                </div>
                {c.privateTasks > 0 && <p className="text-[12px] text-ink-muted -mt-3">{c.privateTasks} private quick task(s) stay with {user.name}.</p>}

                <div>
                  <label className="block text-[12.5px] font-semibold text-ink mb-1.5">Reason (optional, saved in history)</label>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Resigned, moved to another team" className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand" />
                </div>

                {user.status !== 'INACTIVE' && (
                  <label className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer', deactivate ? 'border-amber-300 bg-amber-50' : 'border-ink-border')}>
                    <input type="checkbox" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} className="w-4 h-4 mt-0.5 accent-[#e71d33]" />
                    <span className="text-[14px] text-ink"><span className="font-semibold flex items-center gap-1.5"><UserX className="w-4 h-4" />Deactivate {user.name} after the transfer</span>
                      <span className="text-[12.5px] text-ink-muted">They are logged out and cannot open any company records. Their history is kept.</span></span>
                  </label>
                )}

                {error && <div className="text-[13px] text-red-600 flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-px" />{error}</div>}
                <div className="flex gap-2">
                  <button onClick={onClose} disabled={busy} className="flex-1 h-10 rounded-md border border-ink-border text-[14px]">Cancel</button>
                  <button onClick={submit} disabled={busy || !toUserId} className="flex-[2] h-10 rounded-md bg-brand text-white text-[14px] font-medium hover:bg-brand-hover disabled:opacity-50 flex items-center justify-center gap-1.5">
                    {busy ? 'Transferring…' : <>Transfer{deactivate ? ' & deactivate' : ''} <ArrowRight className="w-4 h-4" /></>}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
