import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Plus, Trash2, ArrowUp, ArrowDown, MousePointerClick, Languages, ListTree, Info } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { configService } from '@/features/config/services/config.service';
import { MenuAction, MenuNode, MenuOption, MenuSettings, MenuText } from './chatbot';

const card = 'bg-white border border-ink-border rounded-xl shadow-sm p-5';
const label = 'block text-[12.5px] font-semibold text-ink mb-1.5';
const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand disabled:bg-ink-bg';
const small = 'w-full h-9 px-2.5 border border-ink-border rounded-md text-[13.5px] bg-white focus:outline-none focus:border-brand disabled:bg-ink-bg';
const area = 'w-full px-3 py-2 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand disabled:bg-ink-bg';
const MAX_OPTIONS = 10;
const LABEL_MAX = 24;

const uid = (p: string) => p + '-' + Math.random().toString(36).slice(2, 7);

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={() => onChange(!on)} className={cn('w-11 h-6 rounded-full relative transition shrink-0 disabled:opacity-50', on ? 'bg-brand' : 'bg-ink-border')}>
      <span className={cn('absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all', on ? 'left-[23px]' : 'left-[3px]')} />
    </button>
  );
}

function TextPair({ value, onChange, ro, rows = 2, max }: { value: MenuText; onChange: (v: MenuText) => void; ro: boolean; rows?: number; max?: number }) {
  return (
    <div className="grid sm:grid-cols-2 gap-2">
      <div>
        <div className="text-[11px] text-ink-muted mb-0.5">English</div>
        <textarea disabled={ro} rows={rows} maxLength={max} value={value.en} onChange={(e) => onChange({ ...value, en: e.target.value })} className={area} />
      </div>
      <div>
        <div className="text-[11px] text-ink-muted mb-0.5">മലയാളം (optional, English is used if empty)</div>
        <textarea disabled={ro} rows={rows} maxLength={max} value={value.ml} onChange={(e) => onChange({ ...value, ml: e.target.value })} className={area} />
      </div>
    </div>
  );
}

const ACTION_LABEL: Record<MenuAction['type'], string> = {
  goto: 'Open another menu',
  service: 'Choose a service → AI asks questions',
  team: 'Hand over to the team',
};

function OptionRow({ o, i, count, nodes, selfId, ro, services, onChange, onMove, onRemove }: {
  o: MenuOption; i: number; count: number; nodes: MenuNode[]; selfId: string; ro: boolean; services: string[];
  onChange: (o: MenuOption) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
}) {
  const a = o.action;
  const setType = (type: MenuAction['type']) => {
    if (type === 'goto') onChange({ ...o, action: { type, node: nodes.find((n) => n.id !== selfId)?.id ?? '' } });
    else if (type === 'service') onChange({ ...o, action: { type, service: o.label.en } });
    else onChange({ ...o, action: { type, task: false, taskTitle: '', message: { en: '', ml: '' } } });
  };
  return (
    <div className="rounded-lg border border-ink-border bg-ink-bg/40 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="w-6 h-6 rounded-full bg-white border border-ink-border text-[12px] font-semibold text-ink-muted grid place-items-center shrink-0">{i + 1}</span>
        <input disabled={ro} maxLength={LABEL_MAX} value={o.label.en} onChange={(e) => onChange({ ...o, label: { ...o.label, en: e.target.value } })} placeholder="Button text (English)" className={small} />
        <input disabled={ro} maxLength={LABEL_MAX} value={o.label.ml} onChange={(e) => onChange({ ...o, label: { ...o.label, ml: e.target.value } })} placeholder="മലയാളം (optional)" className={small} />
        {!ro && (
          <div className="flex shrink-0">
            <button disabled={i === 0} onClick={() => onMove(-1)} className="w-7 h-8 text-ink-muted hover:text-ink disabled:opacity-30" title="Move up"><ArrowUp className="w-4 h-4 mx-auto" /></button>
            <button disabled={i === count - 1} onClick={() => onMove(1)} className="w-7 h-8 text-ink-muted hover:text-ink disabled:opacity-30" title="Move down"><ArrowDown className="w-4 h-4 mx-auto" /></button>
            <button onClick={onRemove} className="w-7 h-8 text-ink-muted hover:text-brand" title="Remove option"><Trash2 className="w-4 h-4 mx-auto" /></button>
          </div>
        )}
      </div>
      <div className="grid sm:grid-cols-[220px_1fr] gap-2 sm:pl-8">
        <select disabled={ro} value={a.type} onChange={(e) => setType(e.target.value as MenuAction['type'])} className={small}>
          {(Object.keys(ACTION_LABEL) as MenuAction['type'][]).map((t) => <option key={t} value={t}>{ACTION_LABEL[t]}</option>)}
        </select>
        {a.type === 'goto' && (
          <select disabled={ro} value={a.node} onChange={(e) => onChange({ ...o, action: { type: 'goto', node: e.target.value } })} className={small}>
            {nodes.filter((n) => n.id !== selfId).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        )}
        {a.type === 'service' && (
          <div>
            <input disabled={ro} list="menu-services" value={a.service} onChange={(e) => onChange({ ...o, action: { type: 'service', service: e.target.value } })} placeholder="Service saved on the lead" className={small} />
            <datalist id="menu-services">{services.map((x) => <option key={x} value={x} />)}</datalist>
          </div>
        )}
        {a.type === 'team' && (
          <div className="space-y-2">
            <TextPair ro={ro} rows={2} value={a.message} onChange={(message) => onChange({ ...o, action: { ...a, message } })} />
            <div className="text-[11.5px] text-ink-muted -mt-1">Message sent to the customer. Empty = the handover message from Handover rules.</div>
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <Toggle disabled={ro} on={a.task} onChange={(task) => onChange({ ...o, action: { ...a, task, taskTitle: a.taskTitle || o.label.en } })} />
              Also create a task for the account owner
            </label>
            {a.task && <input disabled={ro} maxLength={80} value={a.taskTitle} onChange={(e) => onChange({ ...o, action: { ...a, taskTitle: e.target.value } })} placeholder="Task title, e.g. Complaint" className={small} />}
          </div>
        )}
      </div>
    </div>
  );
}

export default function MenuEditor({ menu, ro, onChange }: { menu: MenuSettings; ro: boolean; onChange: (m: MenuSettings) => void }) {
  const [open, setOpen] = useState<string | null>(menu.nodes[0]?.id ?? null);
  const svcQ = useQuery({ queryKey: ['config', 'service'], queryFn: () => configService.list('service') });
  const services: string[] = ((svcQ.data as any[]) ?? []).map((x: any) => x?.name).filter(Boolean);
  const set = (patch: Partial<MenuSettings>) => onChange({ ...menu, ...patch });
  const setNode = (id: string, patch: Partial<MenuNode>) => set({ nodes: menu.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const linksTo = (id: string) => menu.nodes.filter((n) => n.options.some((o) => o.action.type === 'goto' && o.action.node === id)).map((n) => n.name);

  const addNode = () => {
    const id = uid('menu');
    set({ nodes: [...menu.nodes, { id, name: 'New menu', text: { en: 'Please choose an option.', ml: '' }, options: [] }] });
    setOpen(id);
  };
  const removeNode = (id: string) => {
    const from = linksTo(id);
    if (!confirm(from.length ? `Options in ${from.join(', ')} open this menu. They will hand over to the team instead. Remove it?` : 'Remove this menu?')) return;
    set({
      nodes: menu.nodes.filter((n) => n.id !== id).map((n) => ({
        ...n,
        options: n.options.map((o) => (o.action.type === 'goto' && o.action.node === id ? { ...o, action: { type: 'team', task: false, taskTitle: '', message: { en: '', ml: '' } } as MenuAction } : o)),
      })),
    });
  };

  return (
    <div className="space-y-4">
      <div className={cn('flex items-center gap-4 rounded-xl border px-5 py-4', menu.enabled ? 'bg-green-50 border-green-200' : 'bg-white border-ink-border')}>
        <MousePointerClick className={cn('w-8 h-8 shrink-0', menu.enabled ? 'text-green-700' : 'text-ink-muted')} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-ink">{menu.enabled ? 'WhatsApp menu is ON' : 'WhatsApp menu is OFF'}</div>
          <div className="text-[13px] text-ink-muted">
            New WhatsApp chats first get tap-able buttons (language, then your menus). When the customer picks a service, it is saved on the lead and the AI asks that service's questions.
            Typing <b>{menu.restartWords[0] || 'menu'}</b> shows the menu again. The chatbot switch at the top must also be on.
          </div>
        </div>
        <Toggle on={menu.enabled} disabled={ro} onChange={(enabled) => set({ enabled })} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className={card}>
          <h2 className="font-semibold text-ink mb-3 flex items-center gap-2"><Languages className="w-4 h-4 text-brand" />Language choice</h2>
          <label className="flex items-center justify-between gap-3 text-[14px] text-ink mb-3">Ask English / മലയാളം first<Toggle disabled={ro} on={menu.askLanguage} onChange={(askLanguage) => set({ askLanguage })} /></label>
          {menu.askLanguage && (
            <>
              <label className={label}>Welcome + language question <span className="font-normal text-ink-muted">({'{company}'} = company name)</span></label>
              <TextPair ro={ro} value={menu.languageText} onChange={(languageText) => set({ languageText })} />
            </>
          )}
        </div>
        <div className={card}>
          <h2 className="font-semibold text-ink mb-3">When the reply is not an option</h2>
          <label className={label}>Message shown above the menu again</label>
          <TextPair ro={ro} value={menu.invalidText} onChange={(invalidText) => set({ invalidText })} />
          <div className="text-[12px] text-ink-muted mt-1">After 3 unclear replies the AI takes over the chat. Customers can also type the option number.</div>
          <label className={cn(label, 'mt-3')}>Words that show the menu again (comma separated)</label>
          <input disabled={ro} value={menu.restartWords.join(', ')} onChange={(e) => set({ restartWords: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} className={input} />
        </div>
      </div>

      <div className="flex items-center gap-2 text-[13px] text-ink-muted"><ListTree className="w-4 h-4" />Menus. The first one is the main menu. Up to 3 short options show as buttons, more show as a list (max {MAX_OPTIONS}).</div>
      {menu.nodes.map((n, idx) => {
        const isOpen = open === n.id;
        const from = linksTo(n.id);
        const orphan = idx > 0 && !from.length;
        return (
          <div key={n.id} className="bg-white border border-ink-border rounded-xl shadow-sm">
            <div className="flex items-center gap-3 px-4 py-3">
              <button onClick={() => setOpen(isOpen ? null : n.id)} className="flex-1 text-left flex items-center gap-2 min-w-0">
                {isOpen ? <ChevronUp className="w-4 h-4 text-ink-muted" /> : <ChevronDown className="w-4 h-4 text-ink-muted" />}
                <span className="font-semibold text-ink truncate">{n.name}</span>
                {idx === 0 && <span className="text-[11px] bg-brand-light text-brand rounded px-1.5 py-0.5 font-semibold shrink-0">Main menu</span>}
                <span className="text-[12px] text-ink-muted shrink-0">{n.options.length} options</span>
                {orphan && <span className="text-[11.5px] text-amber-700 shrink-0">not opened by any option</span>}
                {!n.options.length && <span className="text-[11.5px] text-red-600 shrink-0">add options</span>}
              </button>
              {!ro && idx > 0 && <button onClick={() => removeNode(n.id)} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light hover:text-brand" title="Remove menu"><Trash2 className="w-4 h-4 mx-auto" /></button>}
            </div>
            {isOpen && (
              <div className="px-4 pb-4 border-t border-ink-border pt-4 space-y-3">
                <div className="grid sm:grid-cols-[260px_1fr] gap-3">
                  <div>
                    <label className={label}>Menu name (only you see it)</label>
                    <input disabled={ro} maxLength={60} value={n.name} onChange={(e) => setNode(n.id, { name: e.target.value })} className={input} />
                    {from.length > 0 && <div className="text-[12px] text-ink-muted mt-1">Opened from: {from.join(', ')}</div>}
                  </div>
                  <div>
                    <label className={label}>Message</label>
                    <TextPair ro={ro} value={n.text} onChange={(text) => setNode(n.id, { text })} max={1000} />
                  </div>
                </div>
                <div className="space-y-2">
                  {n.options.map((o, i) => (
                    <OptionRow key={o.id} o={o} i={i} count={n.options.length} nodes={menu.nodes} selfId={n.id} ro={ro} services={services}
                      onChange={(no) => setNode(n.id, { options: n.options.map((x) => (x.id === o.id ? no : x)) })}
                      onMove={(d) => { const opts = [...n.options]; [opts[i], opts[i + d]] = [opts[i + d], opts[i]]; setNode(n.id, { options: opts }); }}
                      onRemove={() => setNode(n.id, { options: n.options.filter((x) => x.id !== o.id) })} />
                  ))}
                </div>
                {!ro && n.options.length < MAX_OPTIONS && (
                  <button onClick={() => setNode(n.id, { options: [...n.options, { id: uid('opt'), label: { en: 'New option', ml: '' }, action: { type: 'team', task: false, taskTitle: '', message: { en: '', ml: '' } } }] })}
                    className="h-9 px-3 rounded-md border border-dashed border-brand text-brand text-[13.5px] font-medium hover:bg-brand-light flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />Add option
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {!ro && (
        <button onClick={addNode} className="h-10 px-4 rounded-md border border-dashed border-brand text-brand text-[14px] font-medium hover:bg-brand-light flex items-center gap-1.5">
          <Plus className="w-4 h-4" />Add menu
        </button>
      )}
      <div className="rounded-lg bg-ink-bg p-3 text-[12.5px] text-ink space-y-1">
        <div className="font-semibold flex items-center gap-1.5"><Info className="w-4 h-4" />What each choice does in the CRM</div>
        <div>• <b>Choose a service</b>: the service is added to the lead, the chat shows "Customer chose …", and the AI asks that service's questions (Services &amp; questions tab).</div>
        <div>• <b>Hand over to the team</b>: the chat goes to Pending in the Inbox and the owner is notified; with "create a task" a high-priority task is added too.</div>
        <div>• The customer's choices are saved in the chat's Customer requirements as "Menu choice".</div>
        <div>• Use "Test chatbot" to tap through the menu before saving. Nothing is sent on WhatsApp there.</div>
      </div>
    </div>
  );
}
