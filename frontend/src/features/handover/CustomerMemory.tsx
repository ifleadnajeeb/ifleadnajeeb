import { Fragment, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Brain, MessageCircle, StickyNote, History, Clock, CheckSquare, CalendarCheck, ArrowRightLeft, Bot, ExternalLink, UserRound } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { handoverService, MEMORY_ROLES, errMsg, when, dateOnly } from './handover';

/**
 * Central customer memory: everything the company knows about one customer (lead and/or account),
 * whoever handles them now. Admin and GM can transfer the customer to another employee from here.
 * Renders nothing for other roles.
 */
export function CustomerMemory({ leadId, customerId }: { leadId?: string; customerId?: string }) {
  const { user } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const allowed = MEMORY_ROLES.includes(role);
  const qc = useQueryClient();
  const key = ['handover', 'memory', leadId ?? null, customerId ?? null];
  const q = useQuery({ queryKey: key, queryFn: () => handoverService.memory({ leadId, customerId }), enabled: allowed && !!(leadId || customerId) });
  const receivers = useQuery({ queryKey: ['handover', 'receivers'], queryFn: handoverService.receivers, enabled: allowed && !!q.data?.canTransfer });
  const [to, setTo] = useState('');
  const [moveRelated, setMoveRelated] = useState(true);
  const [busy, setBusy] = useState(false);
  const [openChat, setOpenChat] = useState<string | null>(null);

  if (!allowed) return null;
  if (q.isLoading) return <section className="bg-white border border-ink-border rounded-xl p-5 text-[13px] text-ink-muted">Loading customer memory…</section>;
  if (q.isError || !q.data) return <section className="bg-white border border-ink-border rounded-xl p-5 text-[13px] text-ink-muted">{errMsg(q.error)}</section>;
  const m = q.data;

  const transfer = async () => {
    if (!to) return;
    const name = receivers.data?.find((r) => r.id === to)?.name;
    if (!confirm(`Transfer ${m.profile.name} to ${name}?${moveRelated ? ' Their open follow-ups, tasks, appointments and WhatsApp chats move too.' : ''}`)) return;
    setBusy(true);
    try {
      const r = await handoverService.transferRecord({ leadId: m.profile.leadId ?? undefined, customerId: m.profile.customerId ?? undefined, toUserId: to, moveRelated });
      toast('Customer transferred', `Now with ${r.to.name}`);
      setTo('');
      ['handover', 'leads', 'customers', 'customer', 'inbox', 'followups', 'tasks'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) { toast('Not transferred', errMsg(e), 'error'); } finally { setBusy(false); }
  };

  const msgCount = m.conversations.reduce((n, c) => n + c.messages.filter((x) => x.direction !== 'NOTE').length, 0);
  const pendingCount = m.pending.followups.length + m.pending.tasks.length + m.pending.appointments.filter((a) => a.upcoming).length;

  return (
    <section className="bg-white border border-ink-border rounded-xl p-5 space-y-5">
      <div className="flex items-start gap-2 flex-wrap">
        <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2 flex-1"><Brain className="w-4 h-4 text-brand" />Customer memory</h3>
        <span className="text-[11.5px] text-ink-muted">Kept with the company, whoever handles this customer</span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
        <Field k="Assigned" v={m.profile.assignedTo ? m.profile.assignedTo.name + (m.profile.assignedTo.active ? '' : ' (inactive)') : 'Unassigned'} warn={!m.profile.assignedTo || !m.profile.assignedTo.active} />
        <Field k="Lead status" v={m.profile.leadStatus || '—'} />
        <Field k="Service" v={m.profile.service || '—'} />
        <Field k="Phone" v={m.profile.phone || '—'} />
        <Field k="WhatsApp" v={`${msgCount} messages`} />
        <Field k="Pending" v={`${pendingCount} items`} />
      </div>

      {m.canTransfer && (
        <div className="rounded-lg border border-ink-border bg-ink-bg/50 p-3 space-y-2">
          <div className="text-[12.5px] font-semibold text-ink flex items-center gap-1.5"><ArrowRightLeft className="w-3.5 h-3.5 text-brand" />Transfer this customer</div>
          <div className="flex gap-2">
            <select value={to} onChange={(e) => setTo(e.target.value)} className="flex-1 h-9 px-2 border border-ink-border rounded-md text-[13px] bg-white">
              <option value="">Choose employee…</option>
              {(receivers.data || []).filter((r) => r.id !== m.profile.assignedTo?.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button disabled={!to || busy} onClick={transfer} className="h-9 px-3 rounded-md bg-brand text-white text-[13px] font-medium disabled:opacity-50">{busy ? 'Moving…' : 'Transfer'}</button>
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-ink"><input type="checkbox" checked={moveRelated} onChange={(e) => setMoveRelated(e.target.checked)} className="accent-[#e71d33]" />Also move open follow-ups, tasks, appointments and WhatsApp chats</label>
        </div>
      )}

      <Block icon={MessageCircle} title="WhatsApp history" empty={!m.conversations.length && 'No WhatsApp conversations yet.'}>
        {m.conversations.map((c) => {
          const msgs = c.messages.filter((x) => x.direction !== 'NOTE' || x.kind === 'system');
          const shown = openChat === c.id ? msgs : msgs.slice(-6);
          return (
            <div key={c.id} className="border border-ink-border rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-ink-bg/60 text-[12px] flex items-center gap-2">
                <span className="font-medium text-ink">+{c.phone}</span><span className="text-ink-muted">· {c.status} · {c.assignedTo || 'Unassigned'}</span>
                <Link to="/inbox" className="ml-auto text-brand flex items-center gap-1 font-medium"><ExternalLink className="w-3 h-3" />Inbox</Link>
              </div>
              <div className="p-3 space-y-1.5 bg-[#faf7f5] max-h-[320px] overflow-y-auto">
                {msgs.length > shown.length && <button onClick={() => setOpenChat(c.id)} className="text-[12px] text-brand w-full">Show all {msgs.length} messages</button>}
                {shown.map((x) => x.direction === 'NOTE' ? (
                  <div key={x.id} className="text-center text-[11px] text-ink-muted">{x.body} · {when(x.createdAt)}</div>
                ) : (
                  <div key={x.id} className={cn('flex', x.direction === 'OUT' ? 'justify-end' : 'justify-start')}>
                    <div className={cn('max-w-[85%] rounded-lg px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap break-words', x.direction === 'OUT' ? 'bg-[#fde8ea]' : 'bg-white border border-ink-border/60')}>
                      {x.direction === 'OUT' && <div className="text-[10px] font-semibold text-brand flex items-center gap-1">{x.byAi ? <><Bot className="w-3 h-3" />AI</> : x.sentBy || 'Team'}</div>}
                      {x.body}
                      <div className="text-[10px] text-ink-muted text-right">{when(x.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
              {c.requirements && Object.keys(c.requirements).length > 0 && (
                <div className="px-3 py-2 border-t border-ink-border text-[12px] grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  {Object.entries(c.requirements).map(([k, v]) => <Fragment key={k}><span className="text-ink-muted">{k}</span><span className="text-ink">{String(v)}</span></Fragment>)}
                </div>
              )}
            </div>
          );
        })}
      </Block>

      <Block icon={StickyNote} title="Internal notes" empty={!m.notes.length && 'No notes yet.'}>
        {m.notes.map((n, i) => (
          <div key={i} className="text-[13px] border-l-2 border-amber-300 pl-2.5">
            <div className="text-ink whitespace-pre-wrap break-words">{n.text}</div>
            <div className="text-[11px] text-ink-muted">{n.source}{n.by ? ` · ${n.by}` : ''} · {dateOnly(n.at)}</div>
          </div>
        ))}
      </Block>

      <Block icon={Clock} title="Pending" empty={!pendingCount && 'Nothing pending.'}>
        {m.pending.followups.map((f) => <Item key={f.id} icon={Clock} text={f.title} meta={`Follow-up · ${dateOnly(f.dueAt)} · ${f.assignedTo || 'Unassigned'}`} />)}
        {m.pending.tasks.map((t) => <Item key={t.id} icon={CheckSquare} text={t.title} meta={`Task · ${t.status.replace('_', ' ').toLowerCase()} · ${t.dueAt ? dateOnly(t.dueAt) : 'no due date'} · ${t.assignedTo || 'Unassigned'}`} />)}
        {m.pending.appointments.filter((a) => a.upcoming).map((a) => <Item key={a.id} icon={CalendarCheck} text={a.title} meta={`Appointment · ${when(a.startAt)} · ${a.assignedTo || 'Unassigned'}`} />)}
      </Block>

      <Block icon={History} title="Assignment history" empty={!m.history.length && 'Never transferred.'}>
        <ol className="space-y-2">
          {m.history.map((h, i) => (
            <li key={i} className="border-l-2 border-brand/40 pl-2.5 text-[13px]">
              <div className="text-ink">{h.text}</div>
              <div className="text-[11px] text-ink-muted">{h.reason ? h.reason + ' · ' : ''}{h.by ? `by ${h.by} · ` : ''}{when(h.at)}</div>
            </li>
          ))}
        </ol>
      </Block>

      {m.leads.length > 1 && (
        <Block icon={UserRound} title={`Leads for this customer (${m.leads.length})`} empty={false}>
          {m.leads.map((l) => <Item key={l.id} icon={UserRound} text={l.name} meta={`${l.status} · ${l.service || 'no service'} · ${l.assignedTo || 'Unassigned'} · ${dateOnly(l.createdAt)}`} />)}
        </Block>
      )}
    </section>
  );
}

const Field = ({ k, v, warn }: { k: string; v: string; warn?: boolean }) => (
  <div className="flex gap-2 min-w-0"><span className="text-ink-muted w-[78px] shrink-0">{k}</span><span className={cn('truncate', warn ? 'text-amber-700 font-medium' : 'text-ink')}>{v}</span></div>
);

function Block({ icon: Icon, title, empty, children }: { icon: typeof Brain; title: string; empty: string | false; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2 flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" />{title}</h4>
      {empty ? <p className="text-[13px] text-ink-muted">{empty}</p> : <div className="space-y-2">{children}</div>}
    </div>
  );
}

const Item = ({ icon: Icon, text, meta }: { icon: typeof Brain; text: string; meta: string }) => (
  <div className="flex gap-2 text-[13px]"><Icon className="w-3.5 h-3.5 text-brand mt-0.5 shrink-0" /><div className="min-w-0"><div className="text-ink truncate">{text}</div><div className="text-[11px] text-ink-muted">{meta}</div></div></div>
);
