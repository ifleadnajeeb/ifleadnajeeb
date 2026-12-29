import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  MessageCircle, Bot, UserRound, Clock, UserX, MailWarning, Search, Send, StickyNote, Check, CheckCheck,
  AlertCircle, Hand, ArrowLeft, Info, X, Lock, FileText, History, Phone, ExternalLink, Filter, PlugZap, Sparkles,
} from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { assistantService } from '@/features/ai/assistant/assistant';
import {
  inboxService, INBOX_ROLES, SERVICES, ConversationRow, ConversationDetail, ConvStatus, ListFilters, WaMsg,
  errMsg, timeAgo, clock, dayOf, showPhone,
} from './inbox';

const STATUS_STYLE: Record<ConvStatus, string> = {
  OPEN: 'bg-green-50 text-green-700 border-green-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  CLOSED: 'bg-ink-bg text-ink-muted border-ink-border',
};

const initials = (s: string | null | undefined) =>
  (s || '?').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '#';

export default function InboxPage() {
  const { user } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const allowed = INBOX_ROLES.includes(role);
  const manager = ['ADMIN', 'BDM', 'CEO'].includes(role);

  const [filters, setFilters] = useState<ListFilters>({});
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  // ?c=<conversationId> opens that chat (used by AI Monitoring links)
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('c'));
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, q: search.trim() || undefined })), 300);
    return () => clearTimeout(t);
  }, [search]);

  const listFilters: ListFilters = {
    ...filters,
    from: fromDate ? new Date(fromDate + 'T00:00:00').toISOString() : undefined,
    to: toDate ? new Date(toDate + 'T23:59:59').toISOString() : undefined,
  };

  const stats = useQuery({ queryKey: ['inbox', 'stats'], queryFn: inboxService.stats, enabled: allowed, refetchInterval: 15000 });
  const list = useQuery({ queryKey: ['inbox', 'list', listFilters], queryFn: () => inboxService.list(listFilters), enabled: allowed, refetchInterval: 10000 });
  const people = useQuery({ queryKey: ['inbox', 'assignees'], queryFn: inboxService.assignees, enabled: allowed, staleTime: 300000 });

  if (!allowed) {
    return (
      <div className="p-10 text-center text-ink-muted">
        <Lock className="w-8 h-8 mx-auto mb-2 text-ink-muted" />
        The WhatsApp Inbox is available to Admin, GM and the sales team.
      </div>
    );
  }

  const s = stats.data;
  const cards = [
    { label: 'Total conversations', value: s?.total, icon: MessageCircle, onClick: () => setFilters({ q: filters.q }) },
    { label: 'AI-handled', value: s?.ai, icon: Bot, onClick: () => setFilters((f) => ({ ...f, handler: 'AI' })) },
    { label: 'Human-handled', value: s?.human, icon: UserRound, onClick: () => setFilters((f) => ({ ...f, handler: 'HUMAN' })) },
    { label: 'Pending', value: s?.pending, icon: Clock, onClick: () => setFilters((f) => ({ ...f, status: 'PENDING' })) },
    { label: 'Unassigned', value: s?.unassigned, icon: UserX, onClick: () => setFilters((f) => ({ ...f, employeeId: 'unassigned' })) },
    { label: 'Unread messages', value: s?.unread, icon: MailWarning, onClick: () => setFilters((f) => ({ ...f, unread: '1' })) },
  ];
  const activeFilterCount = ['status', 'handler', 'service', 'employeeId', 'unread'].filter((k) => (filters as any)[k]).length + (fromDate || toDate ? 1 : 0);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink flex items-center gap-2"><MessageCircle className="w-6 h-6 text-brand" /> AI &amp; WhatsApp Inbox</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">
            {manager ? 'All company WhatsApp conversations in one place.' : 'Your WhatsApp chats and unassigned enquiries you can pick up.'}
          </p>
        </div>
      </div>

      {s && !s.whatsapp.connected && (
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-[13.5px]">
          <PlugZap className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <b>WhatsApp is not connected yet.</b> Chats received earlier stay here, but replies cannot be sent until the official
            WhatsApp Cloud API keys are added on the server (Render → Environment).
          </div>
        </div>
      )}
      {s && s.whatsapp.connected && !s.whatsapp.appSecretSet && role === 'ADMIN' && (
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-[13.5px]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div><b>Webhook not verified.</b> Add META_APP_SECRET on the server so fake messages are rejected.</div>
        </div>
      )}

      <div className={cn('grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3', selected && 'hidden md:grid')}>
        {cards.map((c) => (
          <button key={c.label} onClick={c.onClick} className="text-left bg-white border border-ink-border rounded-xl px-4 py-3 shadow-sm hover:border-brand/40 hover:shadow transition">
            <div className="flex items-center gap-2 text-[11.5px] uppercase tracking-wider font-semibold text-ink-muted">
              <c.icon className="w-4 h-4 text-brand" /> <span className="truncate">{c.label}</span>
            </div>
            <div className="text-[22px] font-semibold text-ink mt-1">{c.value ?? '–'}</div>
          </button>
        ))}
      </div>

      <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden flex" style={{ height: 'calc(100vh - 330px)', minHeight: 520 }}>
        {/* Conversation list */}
        <div className={cn('flex flex-col border-r border-ink-border w-full md:w-[340px] shrink-0', selected && 'hidden md:flex')}>
          <div className="p-3 border-b border-ink-border space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or number…"
                  className="w-full h-9 pl-9 pr-3 border border-ink-border rounded-md text-[13.5px] focus:outline-none focus:border-brand" />
              </div>
              <button onClick={() => setShowFilters((v) => !v)} className={cn('h-9 px-2.5 rounded-md border text-[13px] flex items-center gap-1', activeFilterCount ? 'border-brand text-brand bg-brand-light' : 'border-ink-border text-ink-muted hover:text-ink')}>
                <Filter className="w-4 h-4" />{activeFilterCount > 0 && activeFilterCount}
              </button>
            </div>
            {showFilters && (
              <div className="grid grid-cols-2 gap-2 text-[12.5px]">
                <select value={filters.status || ''} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined }))} className="h-8 border border-ink-border rounded-md px-2 bg-white">
                  <option value="">All statuses</option><option value="OPEN">Open</option><option value="PENDING">Pending</option><option value="CLOSED">Closed</option>
                </select>
                <select value={filters.handler || ''} onChange={(e) => setFilters((f) => ({ ...f, handler: e.target.value || undefined }))} className="h-8 border border-ink-border rounded-md px-2 bg-white">
                  <option value="">AI &amp; human</option><option value="AI">AI handling</option><option value="HUMAN">Human handling</option>
                </select>
                <select value={filters.service || ''} onChange={(e) => setFilters((f) => ({ ...f, service: e.target.value || undefined }))} className="h-8 border border-ink-border rounded-md px-2 bg-white col-span-2">
                  <option value="">All services</option>{SERVICES.map((x) => <option key={x}>{x}</option>)}
                </select>
                <select value={filters.employeeId || ''} onChange={(e) => setFilters((f) => ({ ...f, employeeId: e.target.value || undefined }))} className="h-8 border border-ink-border rounded-md px-2 bg-white col-span-2">
                  <option value="">All employees</option><option value="unassigned">Unassigned</option>
                  {(people.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-8 border border-ink-border rounded-md px-2" title="From" />
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-8 border border-ink-border rounded-md px-2" title="To" />
                <label className="flex items-center gap-1.5 text-ink col-span-1"><input type="checkbox" checked={filters.unread === '1'} onChange={(e) => setFilters((f) => ({ ...f, unread: e.target.checked ? '1' : undefined }))} /> Unread only</label>
                <button onClick={() => { setFilters({ q: filters.q }); setFromDate(''); setToDate(''); }} className="text-brand text-right font-medium">Clear filters</button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-y-auto">
            {list.isLoading && <div className="p-6 text-center text-ink-muted text-[13.5px]">Loading…</div>}
            {list.data && list.data.length === 0 && (
              <div className="p-8 text-center text-ink-muted text-[13.5px]">
                <MessageCircle className="w-8 h-8 mx-auto mb-2 opacity-40" />
                {activeFilterCount || filters.q ? 'No conversations match these filters.' : 'No WhatsApp conversations yet. New enquiries appear here automatically.'}
              </div>
            )}
            {(list.data || []).map((c) => <ConvItem key={c.id} c={c} active={c.id === selected} onClick={() => setSelected(c.id)} />)}
          </div>
        </div>

        {/* Chat */}
        <div className={cn('flex-1 min-w-0 flex', !selected && 'hidden md:flex')}>
          {selected
            ? <ChatPane key={selected} id={selected} people={people.data || []} onBack={() => setSelected(null)} chatbotReady={Boolean(s?.chatbotReady)} />
            : <div className="flex-1 flex flex-col items-center justify-center text-ink-muted text-[14px] gap-2"><MessageCircle className="w-10 h-10 opacity-30" />Select a conversation</div>}
        </div>
      </div>
    </div>
  );
}

function ConvItem({ c, active, onClick }: { c: ConversationRow; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn('w-full text-left px-3 py-3 border-b border-ink-border/70 flex gap-3 hover:bg-ink-bg/60 transition', active && 'bg-brand-light hover:bg-brand-light')}>
      <div className="w-10 h-10 rounded-full bg-brand/10 text-brand font-semibold text-[13px] flex items-center justify-center shrink-0">{initials(c.name)}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn('truncate text-[14px] text-ink', c.unreadCount ? 'font-semibold' : 'font-medium')}>{c.name || showPhone(c.phone)}</span>
          <span className="ml-auto text-[11.5px] text-ink-muted shrink-0">{timeAgo(c.lastMessageAt)}</span>
        </div>
        <div className="text-[12px] text-ink-muted">{showPhone(c.phone)}{c.serviceInterest ? ` · ${c.serviceInterest}` : ''}</div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className={cn('truncate text-[12.5px] flex-1', c.unreadCount ? 'text-ink' : 'text-ink-muted')}>{c.lastMessage || '—'}</span>
          {c.unreadCount > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-brand text-white text-[11px] font-semibold flex items-center justify-center">{c.unreadCount}</span>}
        </div>
        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
          <span className={cn('text-[10.5px] font-semibold px-1.5 py-0.5 rounded border', STATUS_STYLE[c.status])}>{c.status}</span>
          <span className={cn('text-[10.5px] font-semibold px-1.5 py-0.5 rounded border flex items-center gap-1', c.handler === 'AI' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-white text-ink border-ink-border')}>
            {c.handler === 'AI' ? <Bot className="w-3 h-3" /> : <UserRound className="w-3 h-3" />}{c.handler === 'AI' ? 'AI' : 'Human'}
          </span>
          <span className={cn('text-[10.5px] px-1.5 py-0.5 rounded truncate max-w-[140px]', c.assignedTo ? 'text-ink-muted' : 'text-brand font-semibold')}>{c.assignedTo ? c.assignedTo.name : 'Unassigned'}</span>
          {c.optedOut && <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-ink text-white">STOP</span>}
        </div>
      </div>
    </button>
  );
}

function Ticks({ m }: { m: WaMsg }) {
  if (m.status === 'failed') return <AlertCircle className="w-3.5 h-3.5 text-red-600" />;
  if (m.status === 'queued') return <Clock className="w-3 h-3" />;
  if (m.status === 'sent') return <Check className="w-3.5 h-3.5" />;
  if (m.status === 'delivered') return <CheckCheck className="w-3.5 h-3.5" />;
  if (m.status === 'read') return <CheckCheck className="w-3.5 h-3.5 text-sky-500" />;
  return null;
}

function ChatPane({ id, people, onBack, chatbotReady }: { id: string; people: { id: string; name: string; role: string }[]; onBack: () => void; chatbotReady: boolean }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: ['inbox', 'conv', id], queryFn: () => inboxService.get(id), refetchInterval: 5000 });
  const [mode, setMode] = useState<'reply' | 'note'>('reply');
  const [suggesting, setSuggesting] = useState(false);
  const suggest = async () => {
    setSuggesting(true);
    try {
      const r = await assistantService.suggestReply(id, text.trim());
      setText(r.reply);
    } catch (e: any) { toast('No suggestion', e?.response?.data?.message || 'Could not write a reply', 'error'); }
    finally { setSuggesting(false); }
  };
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [tpl, setTpl] = useState({ name: '', language: 'en', params: '' });
  const endRef = useRef<HTMLDivElement>(null);
  const d = detail.data;
  const count = d?.messages.length ?? 0;

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [count]);
  useEffect(() => { if (d) qc.invalidateQueries({ queryKey: ['inbox', 'stats'] }); }, [d?.id]); // unread count changed

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['inbox', 'conv', id] });
    qc.invalidateQueries({ queryKey: ['inbox', 'list'] });
    qc.invalidateQueries({ queryKey: ['inbox', 'stats'] });
  };
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok); refresh(); return true; }
    catch (e) { toast('Not done', errMsg(e), 'error'); refresh(); return false; }
    finally { setBusy(false); }
  };

  const groups = useMemo(() => {
    const out: { day: string; items: WaMsg[] }[] = [];
    for (const m of d?.messages || []) {
      const day = dayOf(m.createdAt);
      if (!out.length || out[out.length - 1].day !== day) out.push({ day, items: [] });
      out[out.length - 1].items.push(m);
    }
    return out;
  }, [d?.messages]);

  if (detail.isLoading) return <div className="flex-1 flex items-center justify-center text-ink-muted">Loading…</div>;
  if (detail.isError || !d) {
    return <div className="flex-1 flex flex-col items-center justify-center text-ink-muted gap-2"><AlertCircle className="w-8 h-8" />{errMsg(detail.error, 'Conversation not available')}<button onClick={onBack} className="text-brand text-[13px]">Back</button></div>;
  }

  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const ok = mode === 'reply'
      ? await run(() => inboxService.send(id, t))
      : await run(() => inboxService.note(id, t), 'Note added');
    if (ok) setText('');
  };
  const sendTemplate = async () => {
    if (!tpl.name.trim()) return toast('Template name needed', 'Use the exact name approved in Meta.', 'error');
    const params = tpl.params.split('|').map((x) => x.trim()).filter(Boolean);
    if (await run(() => inboxService.template(id, { name: tpl.name.trim(), language: tpl.language.trim() || 'en', params }), 'Template sent')) {
      setTpl({ name: '', language: 'en', params: '' });
    }
  };

  const mine = d.assignedTo?.id === user?.id;
  const canTakeOver = d.handler === 'AI' || !mine;

  return (
    <div className="flex-1 min-w-0 flex relative">
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Header */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-ink-border flex items-center gap-2 flex-wrap">
          <button onClick={onBack} className="md:hidden w-8 h-8 rounded-md hover:bg-ink-bg flex items-center justify-center"><ArrowLeft className="w-4 h-4" /></button>
          <div className="w-9 h-9 rounded-full bg-brand/10 text-brand font-semibold text-[13px] flex items-center justify-center shrink-0">{initials(d.name)}</div>
          <div className="min-w-0 mr-auto">
            <div className="font-semibold text-ink text-[14.5px] truncate">{d.name || showPhone(d.phone)}</div>
            <div className="text-[12px] text-ink-muted flex items-center gap-1"><Phone className="w-3 h-3" />{showPhone(d.phone)}</div>
          </div>
          <select disabled={busy} value={d.status} onChange={(e) => run(() => inboxService.update(id, { status: e.target.value as ConvStatus }), 'Status updated')}
            className={cn('h-8 px-2 rounded-md border text-[12.5px] font-semibold', STATUS_STYLE[d.status])} title="Chat status">
            <option value="OPEN">Open</option><option value="PENDING">Pending</option><option value="CLOSED">Closed</option>
          </select>
          {d.permissions.canAssign ? (
            <select disabled={busy} value={d.assignedTo?.id || ''} onChange={(e) => run(() => inboxService.assign(id, e.target.value || null), e.target.value ? 'Chat assigned' : 'Chat unassigned')}
              className="h-8 px-2 rounded-md border border-ink-border text-[12.5px] max-w-[160px]" title="Assigned employee">
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          ) : !d.assignedTo && (
            <button disabled={busy} onClick={() => run(() => inboxService.assign(id, user!.id), 'Chat is now yours')} className="h-8 px-3 rounded-md border border-brand text-brand text-[12.5px] font-medium hover:bg-brand-light">Pick up</button>
          )}
          {canTakeOver && (
            <button disabled={busy} onClick={() => run(() => inboxService.takeOver(id), 'You took over this chat')} className="h-8 px-3 rounded-md bg-ink text-white text-[12.5px] font-medium hover:bg-black flex items-center gap-1" title="Take over: AI stops, chat is assigned to you">
              <Hand className="w-3.5 h-3.5" /> Take over
            </button>
          )}
          <button
            disabled={busy || (!d.aiEnabled && !chatbotReady)}
            onClick={() => run(() => inboxService.update(id, { aiEnabled: !d.aiEnabled }), d.aiEnabled ? 'AI replies off for this chat' : 'AI will answer this chat')}
            className={cn('flex items-center gap-1.5 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-60', d.aiEnabled ? 'text-purple-700 font-semibold' : 'text-ink-muted')}
            title={d.aiEnabled ? 'AI is answering this chat. Click to stop it.' : chatbotReady ? 'Let the AI chatbot answer this chat' : 'Switch the chatbot on in AI Chatbot Settings first'}
          >
            <span className={cn('w-8 h-[18px] rounded-full relative transition', d.aiEnabled ? 'bg-purple-600' : 'bg-ink-border')}>
              <span className={cn('absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all', d.aiEnabled ? 'left-[16px]' : 'left-[2px]')} />
            </span>
            AI
          </button>
          <button onClick={() => setShowInfo((v) => !v)} className={cn('w-8 h-8 rounded-md flex items-center justify-center xl:hidden', showInfo ? 'bg-brand-light text-brand' : 'hover:bg-ink-bg text-ink-muted')} title="Customer info"><Info className="w-4 h-4" /></button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 bg-[#faf7f5] space-y-1">
          {groups.map((g) => (
            <div key={g.day} className="space-y-2">
              <div className="flex justify-center my-2"><span className="text-[11px] font-semibold text-ink-muted bg-white border border-ink-border rounded-full px-3 py-0.5">{g.day}</span></div>
              {g.items.map((m) => <Bubble key={m.id} m={m} />)}
            </div>
          ))}
          {!d.messages.length && <div className="text-center text-ink-muted text-[13px] py-10">No messages yet.</div>}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <div className="border-t border-ink-border p-3 bg-white">
          {d.optedOut && (
            <div className="mb-2 text-[12.5px] bg-ink text-white rounded-md px-3 py-1.5">This customer sent STOP. Do not send marketing; only reply to their questions.</div>
          )}
          <div className="flex gap-1 mb-2 items-center min-w-0">
            <button onClick={() => setMode('reply')} className={cn('h-7 px-3 rounded-md text-[12.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0', mode === 'reply' ? 'bg-brand text-white' : 'text-ink-muted hover:bg-ink-bg')}><Send className="w-3.5 h-3.5" />Reply</button>
            <button onClick={() => setMode('note')} className={cn('h-7 px-3 rounded-md text-[12.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0', mode === 'note' ? 'bg-amber-500 text-white' : 'text-ink-muted hover:bg-ink-bg')}><StickyNote className="w-3.5 h-3.5" />Internal note</button>
            {mode === 'reply' && d.windowOpen && (
              <button disabled={suggesting} onClick={suggest} title="AI drafts a reply from this chat and the CRM record. You check it before sending."
                className="h-7 px-2.5 rounded-md text-[12.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 text-brand hover:bg-brand-light disabled:opacity-50">
                <Sparkles className={cn('w-3.5 h-3.5', suggesting && 'animate-pulse')} />{suggesting ? 'Writing…' : 'Suggest reply'}
              </button>
            )}
            {mode === 'reply' && d.windowOpen && d.windowClosesAt && (
              <span className="ml-auto min-w-0 truncate text-[11.5px] text-ink-muted self-center hidden sm:inline" title={'Reply window open until ' + clock(d.windowClosesAt)}>Reply window open until {clock(d.windowClosesAt)}</span>
            )}
          </div>
          {mode === 'reply' && !d.windowOpen ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
              <div className="text-[12.5px] text-amber-800 flex items-start gap-1.5"><Clock className="w-4 h-4 shrink-0 mt-px" />
                {d.lastInboundAt ? 'More than 24 hours since the customer\'s last message.' : 'The customer has not messaged yet.'} WhatsApp allows only a Meta-approved template now.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_80px] gap-2">
                <input value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} placeholder="Approved template name, e.g. follow_up_1" className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white" />
                <input value={tpl.language} onChange={(e) => setTpl({ ...tpl, language: e.target.value })} placeholder="en" title="Language code" className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white" />
              </div>
              <div className="flex gap-2">
                <input value={tpl.params} onChange={(e) => setTpl({ ...tpl, params: e.target.value })} placeholder="Values for {{1}} | {{2}} (optional)" className="flex-1 h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white" />
                <button disabled={busy || d.optedOut} onClick={sendTemplate} className="h-9 px-4 rounded-md bg-brand text-white text-[13px] font-medium hover:bg-brand-hover disabled:opacity-50 flex items-center gap-1"><FileText className="w-4 h-4" />Send template</button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 items-end">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
                placeholder={mode === 'reply' ? 'Type a WhatsApp reply… (Enter to send, Shift+Enter for new line)' : 'Note for the team — the customer will not see this'}
                className={cn('flex-1 resize-none px-3 py-2 border rounded-md text-[14px] focus:outline-none', mode === 'note' ? 'border-amber-300 bg-amber-50/50 focus:border-amber-500' : 'border-ink-border focus:border-brand')} />
              <button disabled={busy || !text.trim()} onClick={submit} className={cn('h-10 px-4 rounded-md text-white text-[13.5px] font-medium disabled:opacity-50 flex items-center gap-1.5', mode === 'note' ? 'bg-amber-500 hover:bg-amber-600' : 'bg-brand hover:bg-brand-hover')}>
                {mode === 'note' ? <StickyNote className="w-4 h-4" /> : <Send className="w-4 h-4" />}{mode === 'note' ? 'Add note' : 'Send'}
              </button>
            </div>
          )}
          {mode === 'reply' && d.handler === 'AI' && <div className="text-[11.5px] text-ink-muted mt-1.5">Sending a reply takes the chat over from the AI.</div>}
        </div>
      </div>

      {/* Customer info */}
      <div className={cn('w-[300px] shrink-0 border-l border-ink-border overflow-y-auto bg-white', showInfo ? 'block absolute right-0 inset-y-0 z-20 shadow-xl xl:static xl:shadow-none' : 'hidden xl:block')}>
        <InfoPanel d={d} busy={busy} onClose={() => setShowInfo(false)} onService={(v) => run(() => inboxService.update(id, { serviceInterest: v || null }), 'Service updated')} />
      </div>
    </div>
  );
}

function Bubble({ m }: { m: WaMsg }) {
  if (m.direction === 'NOTE') {
    if (m.kind === 'system') {
      return <div className="flex justify-center"><span className="text-[11.5px] text-ink-muted bg-white/80 border border-ink-border rounded-md px-2.5 py-1 max-w-[85%] text-center">{m.body} · {clock(m.createdAt)}</span></div>;
    }
    return (
      <div className="flex justify-center">
        <div className="max-w-[85%] bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[13px] text-amber-900">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-700 flex items-center gap-1"><StickyNote className="w-3 h-3" />Internal note · {m.sentBy?.name || 'Team'}</div>
          <div className="whitespace-pre-wrap break-words">{m.body}</div>
          <div className="text-[10.5px] text-amber-700/80 text-right">{clock(m.createdAt)}</div>
        </div>
      </div>
    );
  }
  const out = m.direction === 'OUT';
  return (
    <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[78%] rounded-xl px-3 py-2 shadow-sm text-[14px] leading-snug', out ? 'bg-[#fde8ea] rounded-tr-sm' : 'bg-white rounded-tl-sm border border-ink-border/60', m.status === 'failed' && 'ring-1 ring-red-300')}>
        {out && (m.byAi || m.sentBy) && (
          <div className="text-[10.5px] font-semibold text-brand mb-0.5 flex items-center gap-1">{m.byAi ? <><Bot className="w-3 h-3" />AI</> : m.sentBy?.name}</div>
        )}
        <div className={cn('whitespace-pre-wrap break-words text-ink', m.kind === 'template' && 'italic')}>{m.body}</div>
        <div className="flex items-center justify-end gap-1 text-[10.5px] text-ink-muted mt-0.5">{clock(m.createdAt)}{out && <Ticks m={m} />}</div>
        {m.status === 'failed' && <div className="text-[11.5px] text-red-600 mt-0.5">Not delivered{m.error ? `: ${m.error}` : ''}</div>}
      </div>
    </div>
  );
}

function InfoPanel({ d, busy, onClose, onService }: { d: ConversationDetail; busy: boolean; onClose: () => void; onService: (v: string) => void }) {
  const req = d.requirements && typeof d.requirements === 'object' ? Object.entries(d.requirements) : [];
  return (
    <div className="p-4 space-y-5 text-[13px]">
      <div className="flex items-center justify-between xl:hidden">
        <span className="font-semibold text-ink">Customer</span>
        <button onClick={onClose} className="w-7 h-7 rounded-md hover:bg-ink-bg flex items-center justify-center"><X className="w-4 h-4" /></button>
      </div>
      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Customer information</h3>
        <div className="space-y-1.5">
          <Row k="Name" v={d.lead?.name || d.customer?.name || d.name || '—'} />
          <Row k="WhatsApp" v={showPhone(d.phone)} />
          {(d.lead?.email || d.customer?.email) && <Row k="Email" v={d.lead?.email || d.customer?.email || ''} />}
          {(d.lead?.company || d.customer?.company) && <Row k="Company" v={d.lead?.company || d.customer?.company || ''} />}
          <Row k="Assigned" v={d.assignedTo?.name || 'Unassigned'} />
          <Row k="First contact" v={new Date(d.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} />
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          {d.lead && <Link to="/leads" className="h-7 px-2.5 rounded-md border border-ink-border text-[12px] flex items-center gap-1 hover:border-brand hover:text-brand"><ExternalLink className="w-3 h-3" />Lead · {d.lead.status}</Link>}
          {d.customer && <Link to="/customers" className="h-7 px-2.5 rounded-md border border-ink-border text-[12px] flex items-center gap-1 hover:border-brand hover:text-brand"><ExternalLink className="w-3 h-3" />Account</Link>}
        </div>
      </section>

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Service interest</h3>
        <select disabled={busy} value={d.serviceInterest || ''} onChange={(e) => onService(e.target.value)} className="w-full h-9 px-2 rounded-md border border-ink-border bg-white">
          <option value="">Not known yet</option>
          {[...new Set([...SERVICES, ...(d.serviceInterest ? [d.serviceInterest] : [])])].map((x) => <option key={x}>{x}</option>)}
        </select>
      </section>

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Customer requirements</h3>
        {req.length ? (
          <div className="space-y-1.5">{req.map(([k, v]) => <Row key={k} k={k} v={String(v)} />)}</div>
        ) : (
          <p className="text-ink-muted">{d.lead?.notes || 'Requirements collected by the AI chatbot will show here.'}</p>
        )}
      </section>

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2 flex items-center gap-1"><History className="w-3.5 h-3.5" />Assignment history</h3>
        {d.assignments.length ? (
          <ol className="space-y-2">
            {d.assignments.map((a) => (
              <li key={a.id} className="border-l-2 border-brand/40 pl-2.5">
                <div className="text-ink">{a.from?.name || 'Unassigned'} → <b>{a.to?.name || 'Unassigned'}</b></div>
                <div className="text-[11.5px] text-ink-muted">{a.reason ? a.reason + ' · ' : ''}by {a.by?.name || 'system'} · {new Date(a.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
              </li>
            ))}
          </ol>
        ) : <p className="text-ink-muted">No transfers yet.</p>}
      </section>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex gap-2"><span className="text-ink-muted w-[92px] shrink-0">{k}</span><span className="text-ink break-words min-w-0">{v}</span></div>
);
