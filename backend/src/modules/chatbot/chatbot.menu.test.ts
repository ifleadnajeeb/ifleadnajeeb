import { describe, it, expect } from 'vitest';
import { DEFAULT_MENU, LANG_NODE, menuAsText, menuStep, normalizeMenu, readMenuState, MenuState } from './chatbot.menu.js';

const menu = normalizeMenu({ ...DEFAULT_MENU, enabled: true });
const run = (steps: string[]) => {
  let st: MenuState | null = null;
  let last: any = null;
  for (const s of steps) {
    last = menuStep(menu, st, s, 'Creatif');
    if ('state' in last) st = last.state;
  }
  return { last, st };
};

describe('WhatsApp menu bot', () => {
  it('starts with the language choice, then the main menu in that language', () => {
    const a = run(['Hi']);
    expect(a.last.kind).toBe('send');
    expect(a.st!.node).toBe(LANG_NODE);
    expect(a.last.out.options.map((o: any) => o.title)).toEqual(['English', 'മലയാളം']);
    expect(a.last.out.text).toContain('Welcome to Creatif');
    const b = run(['Hi', 'മലയാളം']);
    expect(b.st).toMatchObject({ node: 'main', lang: 'ml' });
    expect(b.last.out.options[0].title).toBe('പുതിയ അന്വേഷണം');
  });

  it('a service choice finishes the menu with the service (by tap or by number)', () => {
    const a = run(['Hi', 'English', 'New enquiry', 'Business Solution', 'Trademark']);
    expect(a.last).toMatchObject({ kind: 'service', service: 'Trademark', lang: 'en' });
    expect(a.st!.done).toBe(true);
    expect(a.st!.path).toEqual(['English', 'New enquiry', 'Business Solution', 'Trademark']);
    const b = run(['hello', '1', '1', '3', '2']);
    expect(b.last).toMatchObject({ kind: 'service', service: 'CRM' });
  });

  it('support options hand over with a task; once done the AI handles messages', () => {
    const a = run(['Hi', 'English', 'Existing client', 'Complaint']);
    expect(a.last.kind).toBe('team');
    expect(a.last.action).toMatchObject({ task: true, taskTitle: 'Complaint' });
    expect(menuStep(menu, a.st, 'my site is down', 'Creatif').kind).toBe('skip');
  });

  it('unclear answers repeat the menu, then the AI takes over; "menu" restarts', () => {
    const a = run(['Hi', 'English', 'blah']);
    expect(a.last).toMatchObject({ kind: 'send', unmatched: true });
    expect(a.last.out.text).toContain('Please tap one of the options');
    expect(run(['Hi', 'English', 'x', 'y', 'z']).last.kind).toBe('giveup');
    const done = run(['Hi', 'English', 'New enquiry', 'Software Solution', 'ERP']).st;
    const r = menuStep(menu, done, 'Menu', 'Creatif');
    expect(r).toMatchObject({ kind: 'send', state: { done: false } });
  });

  it('is off unless enabled, keeps state in hidden requirements, and cleans bad settings', () => {
    expect(menuStep(normalizeMenu({ ...DEFAULT_MENU, enabled: false }), null, 'Hi', 'C').kind).toBe('skip');
    expect(readMenuState({ Budget: '1L', _menu: JSON.stringify({ node: 'main', lang: 'ml', done: false }) })).toMatchObject({ node: 'main', lang: 'ml' });
    expect(readMenuState({ Budget: '1L' })).toBeNull();
    const bad = normalizeMenu({ enabled: true, nodes: [{ id: 'a', options: [{ label: { en: 'Go' }, action: { type: 'goto', node: 'missing' } }, { label: { en: 'go' } }] }] });
    expect(bad.nodes[0].options).toHaveLength(1); // duplicate label removed
    expect(bad.nodes[0].options[0].action.type).toBe('team'); // dangling link becomes a handover
    const list = run(['Hi', 'English', 'New enquiry', 'Business Solution']).last.out;
    expect(list.options).toHaveLength(10);
    expect(menuAsText(list)).toContain('10. Business Consulting');
  });
});
