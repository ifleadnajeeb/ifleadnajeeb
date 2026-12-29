import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckSquare, RefreshCw, Check, X } from 'lucide-react';
import { toast } from '@/shared/utils/toast';
import { assistantService, errMsg, Proposal, Target, todayIST } from './assistant';

const STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST', 'PROPOSAL_REQUESTED', 'PROPOSAL_GIVEN', 'PENDING', 'FIRST_FOLLOWUP', 'LATER_FOLLOWUP'];
const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const input = 'w-full h-9 px-2.5 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand';

/**
 * What the AI wants to do, shown for approval. Nothing happens until the employee presses Approve;
 * they can change any field first.
 */
export function ProposalCard({ target, customerName, proposal, onDone }: { target: Target; customerName: string; proposal: Proposal; onDone: (msg: string | null) => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState<any>(proposal);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string | null) => setP({ ...p, [k]: v });

  const approve = async () => {
    if (p.type === 'followup' && !p.date) return toast('Choose a date', 'Pick the follow-up date first.', 'error');
    setBusy(true);
    try {
      const r = await assistantService.apply(target, p);
      toast('Done', r.message);
      ['leads', 'lead', 'followups', 'tasks', 'customer', 'customers', 'handover', 'assistant'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onDone(r.message);
    } catch (e) { toast('Not saved', errMsg(e), 'error'); } finally { setBusy(false); }
  };

  const Icon = p.type === 'followup' ? CalendarClock : p.type === 'task' ? CheckSquare : RefreshCw;
  const title = p.type === 'followup' ? 'Create follow-up' : p.type === 'task' ? 'Create task' : 'Update lead';

  return (
    <div className="border-2 border-brand/30 bg-brand-light/30 rounded-xl p-3 space-y-2.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink"><Icon className="w-4 h-4 text-brand" />{title}<span className="font-normal text-ink-muted">· {customerName}</span></div>
      {p.type !== 'lead_update' && (
        <input className={input} value={p.title} onChange={(e) => set('title', e.target.value)} placeholder="Title" />
      )}
      {p.type === 'followup' && (
        <div className="grid grid-cols-2 gap-2">
          <input type="date" min={todayIST()} className={input} value={p.date} onChange={(e) => set('date', e.target.value)} />
          <input type="time" className={input} value={p.time} onChange={(e) => set('time', e.target.value)} />
        </div>
      )}
      {p.type === 'task' && (
        <div className="grid grid-cols-2 gap-2">
          <input type="date" min={todayIST()} className={input} value={p.date} onChange={(e) => set('date', e.target.value)} />
          <select className={input} value={p.priority} onChange={(e) => set('priority', e.target.value)}>
            {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((x) => <option key={x} value={x}>{label(x)} priority</option>)}
          </select>
        </div>
      )}
      {p.type === 'lead_update' && (
        <div className="grid grid-cols-2 gap-2">
          <select className={input} value={p.status || ''} onChange={(e) => set('status', e.target.value || null)}>
            <option value="">Status: no change</option>
            {STATUSES.map((x) => <option key={x} value={x}>{label(x)}</option>)}
          </select>
          <select className={input} value={p.priority || ''} onChange={(e) => set('priority', e.target.value || null)}>
            <option value="">Priority: no change</option>
            {['LOW', 'MEDIUM', 'HIGH', 'HOT'].map((x) => <option key={x} value={x}>{label(x)}</option>)}
          </select>
        </div>
      )}
      {(p.type === 'followup' || p.type === 'lead_update') && (
        <textarea rows={2} className={input + ' h-auto py-1.5 resize-none'} value={p.type === 'followup' ? p.notes : p.note} onChange={(e) => set(p.type === 'followup' ? 'notes' : 'note', e.target.value)} placeholder="Note (optional)" />
      )}
      {p.type === 'task' && (
        <textarea rows={2} className={input + ' h-auto py-1.5 resize-none'} value={p.description} onChange={(e) => set('description', e.target.value)} placeholder="Details (optional)" />
      )}
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => onDone(null)} className="flex-1 h-9 rounded-md border border-ink-border bg-white text-[13px] flex items-center justify-center gap-1"><X className="w-3.5 h-3.5" />Cancel</button>
        <button disabled={busy} onClick={approve} className="flex-[2] h-9 rounded-md bg-brand text-white text-[13px] font-medium hover:bg-brand-hover disabled:opacity-60 flex items-center justify-center gap-1"><Check className="w-3.5 h-3.5" />{busy ? 'Saving…' : 'Approve'}</button>
      </div>
    </div>
  );
}
