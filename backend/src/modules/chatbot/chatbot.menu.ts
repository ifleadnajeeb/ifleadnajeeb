/**
 * WhatsApp button-menu bot (no database / network), unit-tested in chatbot.menu.test.ts.
 *
 * The customer taps through official WhatsApp reply buttons (up to 3) or a list (up to 10).
 * Each option either opens another menu, or finishes the menu with a CRM action:
 *  - "service": the lead gets that service and the AI chatbot takes over to ask its questions;
 *  - "team":    the chat is handed to a person (optionally with a task for the account owner).
 * The position in the menu is kept in the chat's requirements under "_menu" (keys starting with
 * "_" are hidden), so no database change is needed.
 */

export type Lang = 'en' | 'ml';
export interface MenuText { en: string; ml: string }
export type MenuAction =
  | { type: 'goto'; node: string }
  | { type: 'service'; service: string }
  | { type: 'team'; task: boolean; taskTitle: string; message: MenuText };
export interface MenuOption { id: string; label: MenuText; action: MenuAction }
export interface MenuNode { id: string; name: string; text: MenuText; options: MenuOption[] }
export interface MenuSettings {
  enabled: boolean;
  askLanguage: boolean;
  languageText: MenuText;
  invalidText: MenuText;
  restartWords: string[];
  nodes: MenuNode[]; // the first node is the main menu
}
export interface MenuState { node: string; lang: Lang; done: boolean; misses: number; path: string[] }
export interface OutMenu { text: string; options: { id: string; title: string }[]; button: string }

export const LANG_NODE = '_lang';
export const LIMITS = { nodes: 30, options: 10, label: 24, buttonTitle: 20, text: 1000 };

const t = (en: string, ml = ''): MenuText => ({ en, ml });
const svc = (id: string, name: string): MenuOption => ({ id, label: t(name), action: { type: 'service', service: name } });

export const DEFAULT_MENU: MenuSettings = {
  enabled: false,
  askLanguage: true,
  languageText: t('Welcome to {company}! Please select your language.', 'ദയവായി ഭാഷ തിരഞ്ഞെടുക്കുക.'),
  invalidText: t('Please tap one of the options below.', 'ദയവായി താഴെയുള്ള ഒരു ഓപ്ഷൻ തിരഞ്ഞെടുക്കുക.'),
  restartWords: ['menu', 'main menu', 'restart', 'start over', '0'],
  nodes: [
    {
      id: 'main', name: 'Main menu',
      text: t('How can we help you today?', 'ഞങ്ങൾ എങ്ങനെ സഹായിക്കണം?'),
      options: [
        { id: 'new', label: t('New enquiry', 'പുതിയ അന്വേഷണം'), action: { type: 'goto', node: 'type' } },
        { id: 'existing', label: t('Existing client', 'നിലവിലെ ക്ലയന്റ്'), action: { type: 'goto', node: 'support' } },
        { id: 'team', label: t('Talk to our team', 'ടീമുമായി സംസാരിക്കാം'), action: { type: 'team', task: false, taskTitle: '', message: t('Sure! A team member will reply to you here shortly.', 'തീർച്ചയായും! ഞങ്ങളുടെ ടീം ഉടൻ മറുപടി നൽകും.') } },
      ],
    },
    {
      id: 'type', name: 'Business type',
      text: t('Which area do you need help with?', 'ഏത് വിഭാഗത്തിലാണ് സഹായം വേണ്ടത്?'),
      options: [
        { id: 'bs', label: t('Business Solution'), action: { type: 'goto', node: 'bs' } },
        { id: 'ds', label: t('Digital Solution'), action: { type: 'goto', node: 'ds' } },
        { id: 'ss', label: t('Software Solution'), action: { type: 'goto', node: 'ss' } },
        svc('fg', 'Podcast (Foundersgram)'),
      ],
    },
    {
      id: 'bs', name: 'Business Solution services',
      text: t('Please choose a service.', 'ദയവായി ഒരു സേവനം തിരഞ്ഞെടുക്കുക.'),
      options: [
        svc('tm', 'Trademark'), svc('cr', 'Company Registration'), svc('gst', 'GST'), svc('msme', 'MSME'), svc('fssai', 'FSSAI'),
        svc('ks', 'K-Swift'), svc('iec', 'IE Code'), svc('apeda', 'APEDA'), svc('pr', 'Project Report'), svc('bc', 'Business Consulting'),
      ],
    },
    {
      id: 'ds', name: 'Digital Solution services',
      text: t('Please choose a service.', 'ദയവായി ഒരു സേവനം തിരഞ്ഞെടുക്കുക.'),
      options: [svc('web', 'Web Development'), svc('logo', 'Logo Design'), svc('design', 'Design'), svc('video', 'Video Production'), svc('mkt', 'Marketing')],
    },
    {
      id: 'ss', name: 'Software Solution services',
      text: t('Please choose a service.', 'ദയവായി ഒരു സേവനം തിരഞ്ഞെടുക്കുക.'),
      options: [svc('erp', 'ERP'), svc('crm', 'CRM'), svc('cs', 'Custom Software')],
    },
    {
      id: 'support', name: 'Existing work / Support',
      text: t('What is it about?', 'എന്തിനെക്കുറിച്ചാണ്?'),
      options: [
        { id: 'status', label: t('Work status', 'ജോലിയുടെ സ്ഥിതി'), action: { type: 'team', task: true, taskTitle: 'Work status request', message: t('Thank you! Your account manager will update you shortly.', 'നന്ദി! നിങ്ങളുടെ അക്കൗണ്ട് മാനേജർ ഉടൻ അറിയിക്കും.') } },
        { id: 'payment', label: t('Payment', 'പേയ്മെന്റ്'), action: { type: 'team', task: true, taskTitle: 'Payment query', message: t('Thank you! Our accounts team will contact you shortly.', 'നന്ദി! ഞങ്ങളുടെ അക്കൗണ്ട്സ് ടീം ഉടൻ ബന്ധപ്പെടും.') } },
        { id: 'complaint', label: t('Complaint', 'പരാതി'), action: { type: 'team', task: true, taskTitle: 'Complaint', message: t('We are sorry for the trouble. A team member will contact you shortly.', 'ബുദ്ധിമുട്ടിന് ക്ഷമിക്കണം. ഞങ്ങളുടെ ടീം ഉടൻ ബന്ധപ്പെടും.') } },
      ],
    },
  ],
};

/* ───────── normalize (saved settings may be old, partial or hand-edited) ───────── */

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const text = (v: any, fallback: MenuText, max = LIMITS.text): MenuText => {
  const en = s(v?.en, max) || fallback.en;
  return { en, ml: s(v?.ml, max) };
};
const slug = (v: unknown) => s(v, 40).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

export function normalizeMenu(raw: any): MenuSettings {
  const d = DEFAULT_MENU;
  const r = raw && typeof raw === 'object' ? raw : null;
  if (!r) return structuredClone(d);
  const seenNodes = new Set<string>();
  const nodes: MenuNode[] = (Array.isArray(r.nodes) ? r.nodes : d.nodes).slice(0, LIMITS.nodes).map((n: any, i: number) => {
    let id = slug(n?.id) || `node-${i + 1}`;
    while (seenNodes.has(id) || id === LANG_NODE) id += '-x';
    seenNodes.add(id);
    const seenOpts = new Set<string>();
    const seenLabels = new Set<string>();
    const options: MenuOption[] = (Array.isArray(n?.options) ? n.options : []).slice(0, LIMITS.options).map((o: any, j: number) => {
      let oid = slug(o?.id) || `opt-${j + 1}`;
      while (seenOpts.has(oid)) oid += '-x';
      seenOpts.add(oid);
      const label = text(o?.label, { en: `Option ${j + 1}`, ml: '' }, LIMITS.label);
      const a = o?.action ?? {};
      let action: MenuAction;
      if (a.type === 'service') action = { type: 'service', service: s(a.service, 80) || label.en };
      else if (a.type === 'team') action = { type: 'team', task: a.task === true, taskTitle: s(a.taskTitle, 80), message: text(a.message, { en: '', ml: '' }) };
      else action = { type: 'goto', node: slug(a.node) };
      return { id: oid, label, action };
    }).filter((o: MenuOption) => {
      const k = o.label.en.toLowerCase();
      if (seenLabels.has(k)) return false; // two options with the same text cannot be told apart
      seenLabels.add(k);
      return true;
    });
    return { id, name: s(n?.name, 60) || `Menu ${i + 1}`, text: text(n?.text, { en: 'Please choose an option.', ml: '' }), options };
  });
  // a "go to" pointing at a removed menu becomes a handover, so the customer is never stuck
  for (const n of nodes) for (const o of n.options) {
    if (o.action.type === 'goto' && !seenNodes.has(o.action.node)) o.action = { type: 'team', task: false, taskTitle: '', message: { en: '', ml: '' } };
  }
  const words = Array.isArray(r.restartWords) ? r.restartWords.filter((w: unknown) => typeof w === 'string').map((w: string) => w.trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 20) : d.restartWords;
  return {
    enabled: r.enabled === true && nodes.length > 0 && nodes[0].options.length > 0,
    askLanguage: r.askLanguage !== false,
    languageText: text(r.languageText, d.languageText),
    invalidText: text(r.invalidText, d.invalidText),
    restartWords: words,
    nodes,
  };
}

/** Problems that make a menu unusable, shown in the editor before saving. */
export function menuProblems(m: MenuSettings): string[] {
  const out: string[] = [];
  if (!m.nodes.length) out.push('Add at least one menu.');
  for (const n of m.nodes) {
    if (!n.options.length) out.push(`"${n.name}" has no options.`);
    for (const o of n.options) if (o.label.en.length > LIMITS.label) out.push(`"${o.label.en}" is longer than ${LIMITS.label} characters.`);
  }
  return out;
}

/* ───────── running the menu ───────── */

const pick = (x: MenuText, lang: Lang) => (lang === 'ml' && x.ml ? x.ml : x.en);
const norm = (v: string) => v.toLowerCase().normalize('NFC').replace(/[\s.,!?*_~"'`]+/g, ' ').trim();

function render(m: MenuSettings, nodeId: string, lang: Lang, company: string, prefix = ''): OutMenu {
  if (nodeId === LANG_NODE) {
    return {
      text: (prefix ? prefix + '\n\n' : '') + [m.languageText.en, m.languageText.ml].filter(Boolean).join('\n').replace(/\{company\}/g, company),
      options: [{ id: 'lang:en', title: 'English' }, { id: 'lang:ml', title: 'മലയാളം' }],
      button: 'Choose',
    };
  }
  const node = m.nodes.find((n) => n.id === nodeId) ?? m.nodes[0];
  return {
    text: (prefix ? prefix + '\n\n' : '') + pick(node.text, lang).replace(/\{company\}/g, company),
    options: node.options.map((o) => ({ id: `${node.id}:${o.id}`, title: pick(o.label, lang).slice(0, LIMITS.label) })),
    button: lang === 'ml' ? 'തിരഞ്ഞെടുക്കുക' : 'Choose',
  };
}

/** Plain-text copy of a menu message, stored in the Inbox and used as AI chat history. */
export function menuAsText(o: OutMenu): string {
  return o.text + '\n' + o.options.map((x, i) => `${i + 1}. ${x.title}`).join('\n');
}

export type MenuResult =
  | { kind: 'skip' } // menu off or finished: the AI handles the message
  | { kind: 'send'; out: OutMenu; state: MenuState; unmatched?: boolean }
  | { kind: 'service'; service: string; state: MenuState; lang: Lang; choice: string }
  | { kind: 'team'; action: Extract<MenuAction, { type: 'team' }>; state: MenuState; lang: Lang; choice: string }
  | { kind: 'giveup'; state: MenuState }; // too many unclear answers: the AI takes over

/** Stored as a JSON string, because requirements values are strings. */
export function readMenuState(requirements: unknown): MenuState | null {
  let v: any = requirements && typeof requirements === 'object' ? (requirements as any)._menu : null;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  if (!v || typeof v !== 'object' || typeof v.node !== 'string') return null;
  return { node: v.node, lang: v.lang === 'ml' ? 'ml' : 'en', done: v.done === true, misses: Number(v.misses) || 0, path: Array.isArray(v.path) ? v.path.slice(-10).map(String) : [] };
}

export const writeMenuState = (st: MenuState) => JSON.stringify(st);

export function isRestartWord(m: MenuSettings, input: string) {
  const msg = norm(input);
  return m.restartWords.some((w) => norm(w) === msg);
}

/**
 * One step of the menu for the customer's latest message.
 * A null state starts the menu (the caller decides whether a chat is new enough for that).
 */
export function menuStep(m: MenuSettings, state: MenuState | null, input: string, company: string): MenuResult {
  if (!m.enabled || !m.nodes.length) return { kind: 'skip' };
  const msg = norm(input);
  const restart = isRestartWord(m, input);
  const start = (lang: Lang = 'en'): MenuResult => {
    const node = m.askLanguage ? LANG_NODE : m.nodes[0].id;
    const st: MenuState = { node, lang, done: false, misses: 0, path: [] };
    return { kind: 'send', out: render(m, node, lang, company), state: st };
  };
  if (!state) return start();
  if (restart) return start(state.lang);
  if (state.done) return { kind: 'skip' };

  const out = render(m, state.node, state.lang, company);
  const idx = /^\d{1,2}$/.test(msg) ? Number(msg) - 1 : -1;
  let hit = out.options.findIndex((o, i) => i === idx || norm(o.title) === msg);
  if (hit === -1 && state.node !== LANG_NODE) {
    // the customer may type the label in the other language
    const node = m.nodes.find((n) => n.id === state.node);
    hit = node ? node.options.findIndex((o) => [o.label.en, o.label.ml].filter(Boolean).some((l) => norm(l.slice(0, LIMITS.label)) === msg)) : -1;
  }
  if (hit === -1 && state.node === LANG_NODE) {
    if (/^(english|eng|en)$/.test(msg)) hit = 0;
    else if (/^(malayalam|മലയാളം|mal|ml)$/.test(msg)) hit = 1;
  }

  if (hit === -1) {
    const misses = state.misses + 1;
    if (misses >= 3) return { kind: 'giveup', state: { ...state, done: true, misses } };
    return { kind: 'send', unmatched: true, state: { ...state, misses }, out: render(m, state.node, state.lang, company, pick(m.invalidText, state.lang)) };
  }

  if (state.node === LANG_NODE) {
    const lang: Lang = hit === 1 ? 'ml' : 'en';
    const node = m.nodes[0].id;
    return { kind: 'send', out: render(m, node, lang, company), state: { node, lang, done: false, misses: 0, path: [hit === 1 ? 'Malayalam' : 'English'] } };
  }

  const node = m.nodes.find((n) => n.id === state.node) ?? m.nodes[0];
  const opt = node.options[hit];
  const choice = opt.label.en;
  const path = [...state.path, choice].slice(-10);
  const a = opt.action;
  if (a.type === 'goto') {
    return { kind: 'send', out: render(m, a.node, state.lang, company), state: { ...state, node: a.node, misses: 0, path } };
  }
  const done: MenuState = { ...state, done: true, misses: 0, path };
  if (a.type === 'service') return { kind: 'service', service: a.service, state: done, lang: state.lang, choice };
  return { kind: 'team', action: a, state: done, lang: state.lang, choice };
}

export const menuText = pick;
