import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, RefreshCw, Copy, MessageCircle, HelpCircle, ListChecks, CalendarClock, Send, Clock, CheckSquare, CalendarCheck, Bot, User as UserIcon, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { assistantService, ASSISTANT_ROLES, errMsg, niceDate, Proposal, Target, Turn, waLink } from './assistant';
import { ProposalCard } from './ProposalCard';

type ChatItem = { role: 'user' | 'assistant'; content: string; proposal?: Proposal | null; resolved?: string | null };

const QUICK = [
  'What did this customer discuss last time?',
  'Summarise the conversation',
  'Write a WhatsApp reply',
  'What should I do next?',
  'Create a follow-up for tomorrow',
];

/**
 * Personal AI Sales Assistant for one customer (lead and/or account).
 * Reads only what the employee may see (checked on the server). Changes need the employee's approval.
 */
export function CustomerAssistant({ leadId, customerId }: Target) {
  const { user } = useAuth();
  const allowed = ASSISTANT_ROLES.includes(String(user?.role || '').toUpperCase());
  const target: Target = { leadId, customerId };
  const q = useQuery({
    queryKey: ['assistant', 'insights', leadId ?? null, customerId ?? null],
    queryFn: () => assistantService.insights(target),
    enabled: allowed && !!(leadId || customerId),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [followup, setFollowup] = useState<Proposal | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [chat.length, busy]);
  if (!allowed) return null;

  const name = q.data?.profile.name || 'this customer';
  const phone = q.data?.profile.phone ?? null;

  const ask = async (message: string) => {
    const m = message.trim();
    if (!m || busy) return;
    setText('');
    const history: Turn[] = chat.slice(-8).map((c) => ({ role: c.role, content: c.content }));
    setChat((c) => [...c, { role: 'user', content: m }]);
    setBusy(true);
    try {
      const r = await assistantService.ask(target, m, history);
      setChat((c) => [...c, { role: 'assistant', content: r.answer, proposal: r.proposal }]);
    } catch (e) {
      setChat((c) => [...c, { role: 'assistant', content: '⚠ ' + errMsg(e) }]);
    } finally { setBusy(false); }
  };

  const copy = (s: string) => navigator.clipboard?.writeText(s).then(() => toast('Copied', 'Paste it in WhatsApp or the Inbox.')).catch(() => undefined);
  const ins = q.data?.insights;

  return (
    <section className="bg-white border border-ink-border rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-ink-border flex items-center gap-2 bg-gradient-to-r from-brand-light/60 to-white">
        <Sparkles className="w-4 h-4 text-brand" />
        <h3 className="text-[14px] font-semibold text-ink flex-1">AI Sales Assistant</h3>
        {q.data && <span className="text-[11px] text-ink-muted hidden sm:inline">{q.data.messageCount} WhatsApp messages read</span>}
        <button onClick={() => q.refetch()} disabled={q.isFetching} className="text-[12px] text-brand font-medium flex items-center gap-1 disabled:opacity-50">
          <RefreshCw className={cn('w-3.5 h-3.5', q.isFetching && 'animate-spin')} />{q.isFetching ? 'Reading…' : 'Refresh'}
        </button>
      </div>

      <div className="p-5 space-y-5">
        {q.isLoading && <Skeleton />}
        {q.isError && (
          <div className="text-[13px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-px" />{errMsg(q.error)}</div>
        )}

        {ins && q.data && (
          <>
            <div className="text-[13.5px] text-ink leading-relaxed whitespace-pre-wrap">{ins.summary}</div>

            {(ins.requirements.length > 0 || ins.services.length > 0) && (
              <div className="space-y-2">
                {ins.services.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">{ins.services.map((s) => <span key={s} className="px-2 py-0.5 rounded-full bg-brand-light text-brand text-[12px] font-medium">{s}</span>)}</div>
                )}
                {ins.requirements.length > 0 && (
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] bg-ink-bg/60 rounded-lg p-3">
                    {ins.requirements.map((r, i) => <div key={i} className="contents"><span className="text-ink-muted">{r.label}</span><span className="text-ink">{r.value}</span></div>)}
                  </div>
                )}
              </div>
            )}

            {ins.suggestedReplies.length > 0 && (
              <Block icon={MessageCircle} title="Suggested WhatsApp replies">
                {ins.suggestedReplies.map((r, i) => (
                  <div key={i} className="rounded-lg border border-green-200 bg-green-50/60 p-2.5 text-[13px] text-ink">
                    <div className="whitespace-pre-wrap">{r}</div>
                    <div className="flex gap-3 mt-1.5 text-[12px] font-medium">
                      <button onClick={() => copy(r)} className="text-brand flex items-center gap-1"><Copy className="w-3 h-3" />Copy</button>
                      {phone && <a href={waLink(phone, r)} target="_blank" rel="noreferrer" className="text-green-700 flex items-center gap-1"><MessageCircle className="w-3 h-3" />Open in WhatsApp</a>}
                    </div>
                  </div>
                ))}
              </Block>
            )}

            <div className="grid sm:grid-cols-2 gap-5">
              {ins.suggestedQuestions.length > 0 && (
                <Block icon={HelpCircle} title="Ask the customer">
                  <ul className="space-y-1 text-[13px] text-ink list-disc pl-4">{ins.suggestedQuestions.map((x, i) => <li key={i}>{x}</li>)}</ul>
                </Block>
              )}
              {ins.nextActions.length > 0 && (
                <Block icon={ListChecks} title="Next actions">
                  <ol className="space-y-1 text-[13px] text-ink list-decimal pl-4">{ins.nextActions.map((x, i) => <li key={i}>{x}</li>)}</ol>
                </Block>
              )}
            </div>

            <Block icon={CalendarClock} title="Follow-up">
              {followup ? (
                <ProposalCard target={target} customerName={name} proposal={followup} onDone={() => setFollowup(null)} />
              ) : ins.followup ? (
                <div className="flex items-center gap-3 text-[13px]">
                  <div className="flex-1 min-w-0"><div className="text-ink font-medium">{ins.followup.title} · {ins.followup.date} {ins.followup.time}</div>{ins.followup.reason && <div className="text-ink-muted text-[12px]">{ins.followup.reason}</div>}</div>
                  <button onClick={() => setFollowup({ type: 'followup', title: ins.followup!.title, date: ins.followup!.date, time: ins.followup!.time, notes: ins.followup!.reason })} className="h-8 px-3 rounded-md bg-brand text-white text-[12.5px] font-medium shrink-0">Create…</button>
                </div>
              ) : <p className="text-[13px] text-ink-muted">No follow-up suggested.</p>}
            </Block>

            <Pending data={q.data.pending} />
          </>
        )}

        {/* Ask the assistant */}
        <div className="border-t border-ink-border pt-4 space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Ask about {name}</div>
          {chat.length > 0 && (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {chat.map((c, i) => (
                <div key={i} className="space-y-2">
                  <div className={cn('flex gap-2', c.role === 'user' && 'flex-row-reverse')}>
                    <div className={cn('w-6 h-6 rounded-full flex items-center justify-center shrink-0', c.role === 'user' ? 'bg-ink-bg' : 'bg-brand-light')}>
                      {c.role === 'user' ? <UserIcon className="w-3.5 h-3.5 text-ink-muted" /> : <Bot className="w-3.5 h-3.5 text-brand" />}
                    </div>
                    <div className={cn('max-w-[85%] rounded-lg px-3 py-2 text-[13px] whitespace-pre-wrap break-words', c.role === 'user' ? 'bg-ink text-white' : 'bg-ink-bg/70 text-ink')}>
                      {c.content}
                      {c.role === 'assistant' && !c.proposal && c.content.length > 40 && !c.content.startsWith('⚠') && (
                        <button onClick={() => copy(c.content)} className="block mt-1 text-[11.5px] text-brand font-medium"><Copy className="w-3 h-3 inline mr-0.5" />Copy</button>
                      )}
                    </div>
                  </div>
                  {c.proposal && !c.resolved && (
                    <div className="pl-8">
                      <ProposalCard target={target} customerName={name} proposal={c.proposal}
                        onDone={(msg) => setChat((all) => all.map((x, j) => (j === i ? { ...x, resolved: msg ?? 'Cancelled' } : x)))} />
                    </div>
                  )}
                  {c.proposal && c.resolved && <div className="pl-8 text-[12px] text-ink-muted">{c.resolved === 'Cancelled' ? 'Cancelled, nothing was changed.' : '✓ ' + c.resolved}</div>}
                </div>
              ))}
              {busy && <div className="pl-8 text-[12.5px] text-ink-muted animate-pulse">Thinking…</div>}
              <div ref={endRef} />
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map((x) => (
              <button key={x} disabled={busy} onClick={() => ask(x)} className="px-2.5 py-1 rounded-full border border-ink-border text-[12px] text-ink hover:border-brand hover:text-brand disabled:opacity-50">{x}</button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Ask anything about ${name}…`} maxLength={2000}
              className="flex-1 h-10 px-3 border border-ink-border rounded-md text-[13.5px] focus:outline-none focus:border-brand" />
            <button disabled={busy || !text.trim()} className="h-10 w-10 rounded-md bg-brand text-white flex items-center justify-center disabled:opacity-50" aria-label="Ask"><Send className="w-4 h-4" /></button>
          </form>
          <p className="text-[11px] text-ink-muted">AI can make mistakes. Follow-ups, tasks and lead changes are only saved after you approve them.</p>
        </div>
      </div>
    </section>
  );
}

function Pending({ data }: { data: { followups: any[]; tasks: any[]; appointments: any[] } }) {
  const appts = data.appointments.filter((a) => a.upcoming);
  const n = data.followups.length + data.tasks.length + appts.length;
  return (
    <Block icon={Clock} title={`Pending (${n})`}>
      {n === 0 ? <p className="text-[13px] text-ink-muted">Nothing pending.</p> : (
        <div className="space-y-1.5 text-[13px]">
          {data.followups.map((f) => <Row key={f.id} icon={Clock} text={f.title} meta={'Follow-up · ' + niceDate(f.dueAt)} />)}
          {data.tasks.map((t) => <Row key={t.id} icon={CheckSquare} text={t.title} meta={'Task · ' + niceDate(t.dueAt)} />)}
          {appts.map((a) => <Row key={a.id} icon={CalendarCheck} text={a.title} meta={'Appointment · ' + niceDate(a.startAt)} />)}
        </div>
      )}
    </Block>
  );
}

const Row = ({ icon: Icon, text, meta }: { icon: typeof Clock; text: string; meta: string }) => (
  <div className="flex gap-2"><Icon className="w-3.5 h-3.5 text-brand mt-0.5 shrink-0" /><span className="text-ink flex-1 truncate">{text}</span><span className="text-[11.5px] text-ink-muted shrink-0">{meta}</span></div>
);

function Block({ icon: Icon, title, children }: { icon: typeof Clock; title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2 flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" />{title}</h4>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

const Skeleton = () => (
  <div className="space-y-2 animate-pulse">
    <div className="text-[12.5px] text-ink-muted">Reading the conversation and CRM record…</div>
    {[90, 75, 82, 60].map((w) => <div key={w} className="h-3 rounded bg-ink-bg" style={{ width: w + '%' }} />)}
  </div>
);
