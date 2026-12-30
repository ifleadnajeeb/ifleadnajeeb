import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot, Save, KeyRound, BookOpen, ListChecks, Hand, FlaskConical, Plus, Trash2, ChevronDown, ChevronUp,
  CheckCircle2, AlertTriangle, Lock, Send, RotateCcw, Languages, IndianRupee, MousePointerClick,
} from 'lucide-react';
import MenuEditor from './MenuEditor';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { chatbotService, ChatbotSettings, Provider, PROVIDER_LABEL, CHATBOT_ROLES, ServiceCategory, TestTurn, TestResult } from './chatbot';

type Tab = 'general' | 'menu' | 'knowledge' | 'services' | 'handover' | 'test';
const TABS: { id: Tab; label: string; icon: typeof Bot }[] = [
  { id: 'general', label: 'General', icon: KeyRound },
  { id: 'menu', label: 'WhatsApp menu', icon: MousePointerClick },
  { id: 'knowledge', label: 'Company knowledge', icon: BookOpen },
  { id: 'services', label: 'Services & questions', icon: ListChecks },
  { id: 'handover', label: 'Handover rules', icon: Hand },
  { id: 'test', label: 'Test chatbot', icon: FlaskConical },
];

const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'Something went wrong';
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const commas = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

const card = 'bg-white border border-ink-border rounded-xl shadow-sm p-5';
const label = 'block text-[12.5px] font-semibold text-ink mb-1.5';
const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand disabled:bg-ink-bg';
const area = 'w-full px-3 py-2 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand disabled:bg-ink-bg';

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={() => onChange(!on)} className={cn('w-11 h-6 rounded-full relative transition shrink-0 disabled:opacity-50', on ? 'bg-brand' : 'bg-ink-border')}>
      <span className={cn('absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all', on ? 'left-[23px]' : 'left-[3px]')} />
    </button>
  );
}

export default function ChatbotSettingsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const role = String(user?.role || '').toUpperCase();
  const allowed = CHATBOT_ROLES.includes(role);
  const q = useQuery({ queryKey: ['chatbot', 'settings'], queryFn: chatbotService.get, enabled: allowed });
  const [draft, setDraft] = useState<ChatbotSettings | null>(null);
  const [tab, setTab] = useState<Tab>('general');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (q.data && !draft) setDraft(structuredClone(q.data.settings)); }, [q.data]);
  const dirty = useMemo(() => !!draft && !!q.data && JSON.stringify(draft) !== JSON.stringify(q.data.settings), [draft, q.data]);

  if (!allowed) return <div className="p-10 text-center text-ink-muted"><Lock className="w-8 h-8 mx-auto mb-2" />AI Chatbot Settings are for Admin and GM.</div>;
  if (q.isLoading || !draft || !q.data) return <div className="p-10 text-center text-ink-muted">Loading…</div>;
  if (q.isError) return <div className="p-10 text-center text-ink-muted">{errMsg(q.error)}</div>;

  const { providers, keyNames, defaultModels, canEdit } = q.data;
  const ro = !canEdit;
  const set = (patch: Partial<ChatbotSettings>) => setDraft((d) => ({ ...d!, ...patch }));
  const keyOk = providers[draft.provider];
  const canRun = keyOk || draft.menu.enabled;

  const save = async () => {
    setSaving(true);
    try {
      await chatbotService.save(draft);
      await qc.invalidateQueries({ queryKey: ['chatbot', 'settings'] });
      const fresh = await qc.fetchQuery({ queryKey: ['chatbot', 'settings'], queryFn: chatbotService.get });
      setDraft(structuredClone(fresh.settings));
      qc.invalidateQueries({ queryKey: ['inbox'] });
      toast('Chatbot settings saved', draft.enabled ? 'The AI now answers new WhatsApp enquiries.' : 'The chatbot is off.');
    } catch (e) {
      toast('Not saved', errMsg(e), 'error');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink flex items-center gap-2"><Bot className="w-6 h-6 text-brand" /> AI Chatbot Settings</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">
            The chatbot answers new WhatsApp enquiries, asks the right questions for each service and hands the chat to your team.
            {q.data.savedAt && <> Last saved {new Date(q.data.savedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{q.data.savedBy ? ` by ${q.data.savedBy}` : ''}.</>}
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            {dirty && <button onClick={() => setDraft(structuredClone(q.data!.settings))} className="h-10 px-3 rounded-md border border-ink-border text-[13.5px] text-ink-muted hover:text-ink flex items-center gap-1.5"><RotateCcw className="w-4 h-4" />Undo changes</button>}
            <button disabled={!dirty || saving} onClick={save} className="h-10 px-4 rounded-md bg-brand text-white text-[14px] font-medium hover:bg-brand-hover disabled:opacity-50 flex items-center gap-1.5 shadow-sm">
              <Save className="w-4 h-4" />{saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
            </button>
          </div>
        )}
      </div>

      {ro && <div className="text-[13px] bg-ink-bg border border-ink-border rounded-lg px-4 py-2.5 text-ink-muted">View only. Admin or GM can change these settings.</div>}

      <div className={cn('flex items-center gap-4 rounded-xl border px-5 py-4', draft.enabled ? 'bg-green-50 border-green-200' : 'bg-white border-ink-border')}>
        <Bot className={cn('w-8 h-8 shrink-0', draft.enabled ? 'text-green-700' : 'text-ink-muted')} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-ink">{draft.enabled ? 'Chatbot is ON' : 'Chatbot is OFF'}</div>
          <div className="text-[13px] text-ink-muted">
            {draft.enabled ? (draft.menu.enabled ? 'New WhatsApp chats get the button menu, then the AI, until a person takes over.' : 'New WhatsApp chats are answered by AI until a person takes over.') : 'All WhatsApp chats are answered by your team.'}
            {!keyOk && <span className="text-amber-700"> Add {keyNames[draft.provider]} on the server to use {PROVIDER_LABEL[draft.provider]}.{draft.menu.enabled ? ' Until then, after the menu the chat goes to your team.' : ''}</span>}
          </div>
        </div>
        <Toggle on={draft.enabled} disabled={ro || (!draft.enabled && !canRun)} onChange={(v) => set({ enabled: v })} />
      </div>

      <div className="flex gap-1 overflow-x-auto bg-ink-bg p-1 rounded-lg">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn('h-9 px-3 rounded-md text-[13.5px] font-medium flex items-center gap-1.5 whitespace-nowrap', tab === t.id ? 'bg-white text-brand shadow-sm' : 'text-ink-muted hover:text-ink')}>
            <t.icon className="w-4 h-4" />{t.label}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className={card}>
            <h2 className="font-semibold text-ink mb-3 flex items-center gap-2"><KeyRound className="w-4 h-4 text-brand" />AI provider</h2>
            <div className="space-y-2">
              {(Object.keys(PROVIDER_LABEL) as Provider[]).map((p) => (
                <label key={p} className={cn('flex items-center gap-3 border rounded-lg px-3 py-2.5 cursor-pointer', draft.provider === p ? 'border-brand bg-brand-light/50' : 'border-ink-border')}>
                  <input type="radio" disabled={ro} checked={draft.provider === p} onChange={() => set({ provider: p, model: '' })} className="accent-[#e71d33]" />
                  <span className="flex-1 text-[14px] text-ink">{PROVIDER_LABEL[p]}</span>
                  {providers[p]
                    ? <span className="text-[11.5px] font-semibold text-green-700 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Key added</span>
                    : <span className="text-[11.5px] text-ink-muted" title={`Add ${keyNames[p]} in Render → Environment`}>No key</span>}
                </label>
              ))}
            </div>
            <div className="mt-4">
              <label className={label}>Model</label>
              <input disabled={ro} value={draft.model} onChange={(e) => set({ model: e.target.value })} placeholder={defaultModels[draft.provider] ? `Default: ${defaultModels[draft.provider]}` : 'Model name, e.g. mistral-small-latest'} className={input} />
            </div>
            <p className="text-[12px] text-ink-muted mt-3 flex items-start gap-1.5"><Lock className="w-3.5 h-3.5 shrink-0 mt-px" />API keys are never typed here. They are added on the server (Render → Environment) as {keyNames[draft.provider]}, so they never reach the browser.</p>
          </div>
          <div className={card}>
            <h2 className="font-semibold text-ink mb-3 flex items-center gap-2"><Languages className="w-4 h-4 text-brand" />Welcome &amp; languages</h2>
            <label className={label}>Company name</label>
            <input disabled={ro} value={draft.companyName} onChange={(e) => set({ companyName: e.target.value })} className={input} />
            <label className={cn(label, 'mt-4')}>Welcome message (first reply)</label>
            <textarea disabled={ro} rows={3} value={draft.welcomeMessage} onChange={(e) => set({ welcomeMessage: e.target.value })} className={area} />
            <div className={cn(label, 'mt-4')}>Reply in</div>
            <div className="space-y-2">
              {([['english', 'English'], ['malayalam', 'Malayalam (മലയാളം)'], ['manglish', 'Manglish (Malayalam in English letters)']] as const).map(([k, l]) => (
                <label key={k} className="flex items-center justify-between gap-3 text-[14px] text-ink">
                  {l}<Toggle disabled={ro} on={draft.languages[k]} onChange={(v) => set({ languages: { ...draft.languages, [k]: v } })} />
                </label>
              ))}
            </div>
            <p className="text-[12px] text-ink-muted mt-2">The AI replies in the same language the customer uses.</p>
          </div>
        </div>
      )}

      {tab === 'menu' && <MenuEditor menu={draft.menu} ro={ro} onChange={(menu) => set({ menu })} />}

      {tab === 'knowledge' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className={card}>
            <h2 className="font-semibold text-ink mb-1 flex items-center gap-2"><BookOpen className="w-4 h-4 text-brand" />Company knowledge</h2>
            <p className="text-[12.5px] text-ink-muted mb-3">The ONLY facts the AI may tell customers: address, working hours, what is included, past work, process. Anything not written here, the AI will not claim.</p>
            <textarea disabled={ro} rows={16} value={draft.knowledge} onChange={(e) => set({ knowledge: e.target.value })}
              placeholder={'Office: …, Kochi\nWorking hours: Mon–Sat, 9:30 AM – 6:00 PM\nWebsites include: mobile-friendly design, 1 year free support…\nWe have done 200+ projects for…'} className={area} />
            <div className="text-[11.5px] text-ink-muted text-right">{draft.knowledge.length} / 20000</div>
          </div>
          <div className={card}>
            <h2 className="font-semibold text-ink mb-1 flex items-center gap-2"><IndianRupee className="w-4 h-4 text-brand" />Approved pricing</h2>
            <p className="text-[12.5px] text-ink-muted mb-3">Leave empty and the AI never mentions a price. Only prices written here can be shared, e.g. "Basic website starts from ₹15,000".</p>
            <textarea disabled={ro} rows={8} value={draft.approvedPricing} onChange={(e) => set({ approvedPricing: e.target.value })} placeholder="Leave empty to never share prices" className={area} />
            <div className="mt-4 rounded-lg bg-ink-bg p-3 text-[12.5px] text-ink space-y-1">
              <div className="font-semibold">Always enforced</div>
              <div>• No invented company information</div>
              <div>• No prices outside approved pricing</div>
              <div>• No promised delivery dates</div>
              <div>• No AI reply after a person takes over</div>
            </div>
          </div>
        </div>
      )}

      {tab === 'services' && <ServicesEditor services={draft.services} ro={ro} onChange={(services) => set({ services })} />}

      {tab === 'handover' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className={card}>
            <h2 className="font-semibold text-ink mb-3 flex items-center gap-2"><Hand className="w-4 h-4 text-brand" />When to give the chat to a person</h2>
            <div className="space-y-3 text-[14px] text-ink">
              <label className="flex items-center justify-between gap-3">Customer asks for a price not in approved pricing<Toggle disabled={ro} on={draft.handover.onPricing} onChange={(v) => set({ handover: { ...draft.handover, onPricing: v } })} /></label>
              <label className="flex items-center justify-between gap-3">Customer is upset or complains<Toggle disabled={ro} on={draft.handover.onComplaint} onChange={(v) => set({ handover: { ...draft.handover, onComplaint: v } })} /></label>
              <div className="text-[12.5px] text-ink-muted">Always: when all questions are answered, or when the AI cannot answer.</div>
            </div>
            <label className={cn(label, 'mt-4')}>Customer words that always go to a person (comma separated)</label>
            <textarea disabled={ro} rows={3} value={draft.handover.keywords.join(', ')} onChange={(e) => set({ handover: { ...draft.handover, keywords: commas(e.target.value) } })} className={area} />
            <label className={cn(label, 'mt-4')}>Maximum AI replies per chat</label>
            <input disabled={ro} type="number" min={1} max={50} value={draft.handover.maxAiReplies} onChange={(e) => set({ handover: { ...draft.handover, maxAiReplies: Number(e.target.value) || 1 } })} className={cn(input, 'w-32')} />
          </div>
          <div className={card}>
            <h2 className="font-semibold text-ink mb-3">Message sent at handover</h2>
            <textarea disabled={ro} rows={4} value={draft.handover.message} onChange={(e) => set({ handover: { ...draft.handover, message: e.target.value } })} className={area} />
            <div className="mt-4 rounded-lg bg-ink-bg p-3 text-[12.5px] text-ink space-y-1">
              <div className="font-semibold">What happens at handover</div>
              <div>1. The AI stops replying in that chat.</div>
              <div>2. The chat is marked <b>Pending</b> in the Inbox.</div>
              <div>3. The assigned employee (or Admin and GM if nobody is assigned) gets a notification.</div>
              <div>4. Collected answers stay in the chat's Customer requirements.</div>
            </div>
          </div>
        </div>
      )}

      {tab === 'test' && <TestChat draft={draft} keyOk={keyOk} canTest={canEdit} />}
    </div>
  );
}

function ServicesEditor({ services, ro, onChange }: { services: ServiceCategory[]; ro: boolean; onChange: (s: ServiceCategory[]) => void }) {
  const [open, setOpen] = useState<number | null>(0);
  const update = (i: number, patch: Partial<ServiceCategory>) => onChange(services.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">The AI works out which service the customer needs (even in their own words), then asks that service's questions one or two at a time, skipping anything already answered.</p>
      {services.map((s, i) => (
        <div key={i} className={cn('bg-white border rounded-xl shadow-sm', s.active ? 'border-ink-border' : 'border-dashed border-ink-border opacity-70')}>
          <div className="flex items-center gap-3 px-4 py-3">
            <button onClick={() => setOpen(open === i ? null : i)} className="flex-1 text-left flex items-center gap-2 min-w-0">
              {open === i ? <ChevronUp className="w-4 h-4 text-ink-muted" /> : <ChevronDown className="w-4 h-4 text-ink-muted" />}
              <span className="font-semibold text-ink truncate">{s.name || 'New service'}</span>
              <span className="text-[12px] text-ink-muted shrink-0">{s.questions.length} questions</span>
            </button>
            <Toggle disabled={ro} on={s.active} onChange={(v) => update(i, { active: v })} />
            {!ro && <button onClick={() => { if (confirm(`Remove "${s.name}"?`)) onChange(services.filter((_, j) => j !== i)); }} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light hover:text-brand" title="Remove"><Trash2 className="w-4 h-4 mx-auto" /></button>}
          </div>
          {open === i && (
            <div className="px-4 pb-4 grid md:grid-cols-2 gap-4 border-t border-ink-border pt-4">
              <div>
                <label className={label}>Service name</label>
                <input disabled={ro} value={s.name} onChange={(e) => update(i, { name: e.target.value })} className={input} />
                <label className={cn(label, 'mt-3')}>Words that point to this service (comma separated)</label>
                <textarea disabled={ro} rows={3} value={s.keywords.join(', ')} onChange={(e) => update(i, { keywords: commas(e.target.value) })} className={area} />
              </div>
              <div>
                <label className={label}>Questions to ask (one per line)</label>
                <textarea disabled={ro} rows={7} value={s.questions.join('\n')} onChange={(e) => update(i, { questions: lines(e.target.value) })} className={area} />
              </div>
            </div>
          )}
        </div>
      ))}
      {!ro && (
        <button onClick={() => { onChange([...services, { name: 'New service', keywords: [], questions: [], active: true }]); setOpen(services.length); }}
          className="h-10 px-4 rounded-md border border-dashed border-brand text-brand text-[14px] font-medium hover:bg-brand-light flex items-center gap-1.5">
          <Plus className="w-4 h-4" />Add service category
        </button>
      )}
    </div>
  );
}

function TestChat({ draft, keyOk, canTest }: { draft: ChatbotSettings; keyOk: boolean; canTest: boolean }) {
  const [turns, setTurns] = useState<TestTurn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<TestResult | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [turns.length, busy]);

  const canType = keyOk || draft.menu.enabled;
  const send = async (value?: string) => {
    const t = (value ?? text).trim();
    if (!t || busy) return;
    const next = [...turns, { role: 'user' as const, content: t }];
    setTurns(next); if (value === undefined) setText(''); setBusy(true);
    try {
      const r = await chatbotService.test(draft, next, answers);
      setLast(r);
      if (r.reply) setTurns([...next, { role: 'assistant', content: r.menu ? r.menu.text : r.reply, menu: r.menu }]);
      if (r.answers) setAnswers((a) => ({ ...a, ...r.answers }));
    } catch (e) {
      setLast({ error: errMsg(e) });
    } finally { setBusy(false); }
  };
  const reset = () => { setTurns([]); setLast(null); setAnswers({}); };

  if (!canTest) return <div className={card + ' text-ink-muted text-[14px]'}>Only Admin or GM can test the chatbot.</div>;
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-4">
      <div className="bg-white border border-ink-border rounded-xl shadow-sm flex flex-col" style={{ height: 520 }}>
        <div className="px-4 py-3 border-b border-ink-border flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-brand" /><span className="font-semibold text-ink">Test chat</span>
          <span className="text-[12px] text-ink-muted">Uses your unsaved settings. Nothing is sent on WhatsApp.</span>
          <button onClick={reset} className="ml-auto text-[12.5px] text-brand font-medium flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" />Restart</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#faf7f5]">
          {!turns.length && (
            <div className="text-center text-ink-muted text-[13px] py-8 space-y-2">
              <div>Type as a customer would. Try:</div>
              {(draft.menu.enabled ? ['Hi', 'Hello, I need some help'] : ['I need an e-commerce website', 'Enikku shop-inu software venam', 'I want to promote my business', 'What is the price?']).map((x) => (
                <button key={x} onClick={() => setText(x)} className="block mx-auto text-brand hover:underline">"{x}"</button>
              ))}
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={cn('flex', t.role === 'user' ? 'justify-start' : 'justify-end')}>
              <div className={cn('max-w-[78%] rounded-xl px-3 py-2 text-[14px] whitespace-pre-wrap shadow-sm', t.role === 'user' ? 'bg-white border border-ink-border/60' : 'bg-[#fde8ea]')}>
                {t.role === 'assistant' && <div className="text-[10.5px] font-semibold text-brand flex items-center gap-1"><Bot className="w-3 h-3" />{t.menu ? 'Menu' : 'AI'}</div>}
                {t.content}
                {t.menu && (
                  <div className="mt-2 -mx-1 flex flex-col gap-1">
                    {t.menu.options.map((o) => (
                      <button key={o.id} disabled={busy || i !== turns.length - 1} onClick={() => send(o.title)}
                        className="w-full bg-white/80 hover:bg-white border border-brand/20 rounded-lg px-3 py-1.5 text-[13.5px] text-[#0a7cff] font-medium text-center disabled:opacity-60 disabled:cursor-default">
                        {o.title}
                      </button>
                    ))}
                    <div className="text-[10.5px] text-ink-muted text-center">{t.menu.options.length <= 3 && t.menu.options.every((o) => o.title.length <= 20) ? 'Shown as reply buttons on WhatsApp' : `Shown as a list ("${t.menu.button}") on WhatsApp`}</div>
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <div className="flex justify-end"><div className="bg-[#fde8ea] rounded-xl px-3 py-2 text-[13px] text-ink-muted">AI is typing…</div></div>}
          {last?.handover && <div className="flex justify-center"><span className="text-[12px] bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-3 py-1">Handed to the team: {last.handoverReason || 'needs a person'}</span></div>}
          {last?.error && <div className="flex justify-center"><span className="text-[12px] bg-red-50 border border-red-200 text-red-700 rounded-md px-3 py-1 max-w-[90%]">{last.error}</span></div>}
          <div ref={endRef} />
        </div>
        <div className="border-t border-ink-border p-3 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} disabled={!canType}
            placeholder={canType ? 'Type a customer message…' : 'Add an API key for this provider on the server to test'} className={input} />
          <button disabled={busy || !canType || !text.trim()} onClick={() => send()} className="h-10 px-4 rounded-md bg-brand text-white font-medium disabled:opacity-50 flex items-center gap-1.5"><Send className="w-4 h-4" />Send</button>
        </div>
      </div>
      <div className={card}>
        <h3 className="font-semibold text-ink mb-3">What the AI understood</h3>
        <div className="text-[13px] space-y-2">
          <div className="flex gap-2"><span className="text-ink-muted w-24 shrink-0">Service</span><span className="text-ink font-medium">{last?.service || '—'}</span></div>
          <div className="flex gap-2"><span className="text-ink-muted w-24 shrink-0">Language</span><span className="text-ink">{last?.language || '—'}</span></div>
          <div className="flex gap-2"><span className="text-ink-muted w-24 shrink-0">Handover</span><span className={last?.handover ? 'text-amber-700 font-medium' : 'text-ink'}>{last ? (last.handover ? 'Yes' : 'No') : '—'}</span></div>
          {last?.model && <div className="flex gap-2"><span className="text-ink-muted w-24 shrink-0">Model</span><span className="text-ink">{last.model}</span></div>}
        </div>
        <h3 className="font-semibold text-ink mt-5 mb-2">Answers saved to the CRM</h3>
        {Object.keys(answers).some((k) => !k.startsWith('_')) ? (
          <div className="text-[13px] space-y-1.5">{Object.entries(answers).filter(([k]) => !k.startsWith('_')).map(([k, v]) => <div key={k} className="flex gap-2"><span className="text-ink-muted w-24 shrink-0 break-words">{k}</span><span className="text-ink break-words min-w-0">{v}</span></div>)}</div>
        ) : <p className="text-[13px] text-ink-muted">Nothing yet.</p>}
        {!keyOk && <p className="mt-4 text-[12.5px] text-amber-700 flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />This provider has no API key on the server yet.</p>}
      </div>
    </div>
  );
}
