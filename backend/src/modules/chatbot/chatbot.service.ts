import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { AppError, ForbiddenError } from '../../shared/errors.js';
import {
  buildSystemPrompt, ChatbotSettings, ChatTurn, keywordHandover, mergeRequirements, normalizeSettings,
  parseBotOutput, toChatHistory, DEFAULT_MODELS,
} from './chatbot.logic.js';
import { complete, KEY_NAMES, LlmError, providerStatus } from './chatbot.llm.js';
import { sendInteractive, sendText } from '../inbox/whatsapp.cloud.js';
import { isRestartWord, Lang, menuAsText, MenuState, menuStep, menuText, OutMenu, readMenuState, writeMenuState } from './chatbot.menu.js';
import { optCommand } from '../inbox/inbox.logic.js';

/**
 * Settings live in the existing Activity table (type "ai_chatbot.settings", metadata = JSON),
 * the same way WhatsApp templates are stored, so no database change is needed.
 */
const SETTINGS_TYPE = 'ai_chatbot.settings';
const EDIT_ROLES = ['ADMIN', 'BDM'];
const VIEW_ROLES = ['ADMIN', 'BDM', 'CEO'];
const BURST_WAIT_MS = Number(process.env.CHATBOT_BURST_WAIT_MS ?? 2500);

const cache = new Map<string, { at: number; value: ChatbotSettings }>();

export async function getChatbotSettings(organizationId: string): Promise<ChatbotSettings> {
  const hit = cache.get(organizationId);
  if (hit && Date.now() - hit.at < 20000) return hit.value;
  const row = await prisma.activity.findFirst({ where: { organizationId, type: SETTINGS_TYPE }, orderBy: { createdAt: 'desc' } });
  const value = normalizeSettings(row?.metadata ?? null);
  cache.set(organizationId, { at: Date.now(), value });
  return value;
}

/** True when the bot is switched on and can answer (an AI key, or the WhatsApp menu), so new chats start with the bot. */
export async function chatbotReady(organizationId: string): Promise<boolean> {
  const s = await getChatbotSettings(organizationId);
  return s.enabled && (providerStatus()[s.provider] || s.menu.enabled);
}

const preview = (s: string) => (s.length > 120 ? s.slice(0, 117) + '…' : s);

async function notifyTeam(organizationId: string, assignedToId: string | null, title: string, body: string, conversationId: string) {
  const ids = assignedToId
    ? [assignedToId]
    : (await prisma.user.findMany({ where: { organizationId, status: 'ACTIVE', role: { name: { in: ['ADMIN', 'BDM'] as any } } }, select: { id: true } })).map((u) => u.id);
  if (!ids.length) return;
  await prisma.notification.createMany({
    data: ids.map((userId) => ({ organizationId, userId, type: 'whatsapp_handover', title, body, data: { conversationId } })),
  }).catch(() => undefined);
}

/** Store a bot message, send it, and record sent/failed. Returns false when sending failed. */
async function sendAiMessage(conv: { id: string; organizationId: string; phone: string }, body: string, menu?: OutMenu): Promise<boolean> {
  const msg = await prisma.waMessage.create({
    data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'OUT', kind: menu ? 'menu' : 'text', body, status: 'queued', byAi: true },
  });
  await prisma.waConversation.update({ where: { id: conv.id }, data: { lastMessageAt: new Date(), lastMessage: preview(body) } });
  try {
    const waMessageId = menu ? await sendInteractive(conv.phone, menu.text, menu.options, menu.button) : await sendText(conv.phone, body);
    await prisma.waMessage.update({ where: { id: msg.id }, data: { status: 'sent', waMessageId } });
    return true;
  } catch (e: any) {
    await prisma.waMessage.update({ where: { id: msg.id }, data: { status: 'failed', error: String(e?.message || 'Send failed').slice(0, 300) } });
    return false;
  }
}

async function handOver(conv: { id: string; organizationId: string; phone: string; name: string | null; assignedToId: string | null }, reason: string) {
  await prisma.$transaction([
    prisma.waConversation.update({ where: { id: conv.id }, data: { handler: 'HUMAN', aiEnabled: false, status: 'PENDING' } }),
    prisma.waMessage.create({
      data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'NOTE', kind: 'system', status: 'note', body: `AI handed this chat to the team: ${reason}` },
    }),
  ]);
  await notifyTeam(conv.organizationId, conv.assignedToId, `WhatsApp needs a person: ${conv.name || '+' + conv.phone}`, reason, conv.id);
}

type Conv = NonNullable<Awaited<ReturnType<typeof prisma.waConversation.findUnique>>>;

const pathText = (st: MenuState) => st.path.join(' → ');

/** Keep the menu position (hidden "_menu") and, when finished, the customer's choices in the chat's requirements. */
async function saveMenu(conv: Conv, st: MenuState, finished = false) {
  const base = conv.requirements && typeof conv.requirements === 'object' && !Array.isArray(conv.requirements) ? (conv.requirements as Record<string, unknown>) : {};
  const requirements = { ...base, _menu: writeMenuState(st), ...(finished && st.path.length ? { 'Menu choice': pathText(st) } : {}) };
  await prisma.waConversation.update({ where: { id: conv.id }, data: { requirements: requirements as any } });
}

async function menuNote(conv: Conv, body: string) {
  await prisma.waMessage.create({ data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'NOTE', kind: 'system', status: 'note', body } });
}

/** A task for the account owner (or the first Admin) when a menu option asks for one, e.g. a complaint. */
async function menuTask(conv: Conv, title: string, st: MenuState) {
  const admin = await prisma.user.findFirst({ where: { organizationId: conv.organizationId, status: 'ACTIVE', role: { name: 'ADMIN' } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!admin) return;
  const who = conv.name || '+' + conv.phone;
  const task = await prisma.task.create({
    data: {
      organizationId: conv.organizationId, title: `${title}: ${who}`.slice(0, 200), priority: 'HIGH',
      description: `WhatsApp +${conv.phone} chose "${pathText(st)}" in the WhatsApp menu. Reply from the Inbox chat.`,
      assignedToId: conv.assignedToId ?? admin.id, createdById: admin.id, customerId: conv.customerId ?? undefined, acceptance: 'ACCEPTED',
    },
  });
  await menuNote(conv, `Task created from the menu: "${task.title}".`);
}

/**
 * The button menu runs first. Returns "done" when the menu answered (or handed over),
 * otherwise the language chosen in the menu so the AI continues in it.
 */
async function runMenu(conv: Conv, settings: ChatbotSettings, input: string, isNewChat: boolean, keyOk: boolean): Promise<{ done: true } | { done: false; lang: Lang | null }> {
  const m = settings.menu;
  const state = readMenuState(conv.requirements);
  if (!m.enabled || (!state && !isNewChat && !isRestartWord(m, input))) return { done: false, lang: state?.lang ?? null };
  const r = menuStep(m, state, input, settings.companyName);
  if (r.kind === 'skip') return { done: false, lang: state?.lang ?? null };
  if (r.kind === 'send') {
    const kw = r.unmatched ? keywordHandover(input, settings.handover.keywords) : null;
    if (kw) {
      await saveMenu(conv, { ...r.state, done: true });
      await sendAiMessage(conv, settings.handover.message);
      await handOver(conv, `customer wrote "${kw}"`);
      return { done: true };
    }
    await saveMenu(conv, r.state);
    if (!(await sendAiMessage(conv, menuAsText(r.out), r.out))) await handOver(conv, 'the menu could not be sent on WhatsApp');
    return { done: true };
  }
  await saveMenu(conv, r.state, true);
  if (r.kind === 'team') {
    await sendAiMessage(conv, menuText(r.action.message, r.lang) || settings.handover.message);
    if (r.action.task) await menuTask(conv, r.action.taskTitle || r.choice, r.state);
    await handOver(conv, `customer chose "${pathText(r.state)}" in the menu`);
    return { done: true };
  }
  if (r.kind === 'service') {
    await prisma.waConversation.update({ where: { id: conv.id }, data: { serviceInterest: r.service } });
    if (conv.leadId) {
      const lead = await prisma.lead.findUnique({ where: { id: conv.leadId }, select: { service: true } });
      const list = (lead?.service || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (lead && !list.some((x) => x.toLowerCase() === r.service.toLowerCase())) {
        await prisma.lead.update({ where: { id: conv.leadId }, data: { service: [...list, r.service].join(', ').slice(0, 500) } });
      }
    }
    await menuNote(conv, `Customer chose "${pathText(r.state)}" in the menu. Service: ${r.service}.`);
  }
  if (!keyOk) {
    await sendAiMessage(conv, settings.handover.message);
    await handOver(conv, r.kind === 'service' ? `customer chose "${pathText(r.state)}" in the menu` : 'the customer did not pick a menu option');
    return { done: true };
  }
  return { done: false, lang: r.state.lang };
}

async function replyOnce(organizationId: string, conversationId: string) {
  await new Promise((r) => setTimeout(r, BURST_WAIT_MS)); // let a burst of short messages arrive first
  const settings = await getChatbotSettings(organizationId);
  if (!settings.enabled) return;
  let conv = await prisma.waConversation.findUnique({ where: { id: conversationId } });
  if (!conv || conv.organizationId !== organizationId || !conv.aiEnabled || conv.handler !== 'AI') return;
  const keyOk = providerStatus()[settings.provider];

  const recent = await prisma.waMessage.findMany({ where: { conversationId }, orderBy: { createdAt: 'desc' }, take: 40 });
  const messages = recent.reverse();
  const last = messages[messages.length - 1];
  if (!last || last.direction !== 'IN' || optCommand(last.body)) return;
  const lastOutIdx = messages.map((m) => m.direction).lastIndexOf('OUT');
  const newCustomerText = messages.slice(lastOutIdx + 1).filter((m) => m.direction === 'IN').map((m) => m.body).join('\n');

  const menu = await runMenu(conv, settings, last.body, lastOutIdx === -1, keyOk);
  if (menu.done) return;
  if (!keyOk) return handOver(conv, 'no AI key on the server'); // menu off or finished, and no AI to answer
  conv = (await prisma.waConversation.findUnique({ where: { id: conversationId } }))!;

  const kw = keywordHandover(newCustomerText, settings.handover.keywords);
  if (kw) {
    await sendAiMessage(conv, settings.handover.message);
    return handOver(conv, `customer wrote "${kw}"`);
  }
  const aiCount = await prisma.waMessage.count({ where: { conversationId, byAi: true, kind: { not: 'menu' } } });
  if (aiCount >= settings.handover.maxAiReplies) {
    await sendAiMessage(conv, settings.handover.message);
    return handOver(conv, `reached the limit of ${settings.handover.maxAiReplies} AI replies`);
  }

  const startedAt = new Date();
  const system = buildSystemPrompt(settings, {
    customerName: conv.name, knownService: conv.serviceInterest,
    requirements: conv.requirements as Record<string, unknown> | null, isFirstReply: aiCount === 0 && lastOutIdx === -1,
    menuLanguage: 'lang' in menu ? menu.lang : null,
  });
  let out;
  try {
    const { text } = await complete(settings.provider, settings.model, system, toChatHistory(messages));
    out = parseBotOutput(text, settings.services.map((s) => s.name));
    if (!out) throw new LlmError('The AI answer could not be read');
  } catch (e: any) {
    console.error('[chatbot]', e?.message);
    await sendAiMessage(conv, settings.handover.message);
    return handOver(conv, `AI could not reply (${String(e?.message || 'error').slice(0, 120)})`);
  }

  // A person may have taken over while the AI was thinking: then the AI must stay silent.
  const fresh = await prisma.waConversation.findUnique({ where: { id: conversationId } });
  const humanReplied = await prisma.waMessage.count({ where: { conversationId, direction: 'OUT', byAi: false, createdAt: { gte: startedAt } } });
  if (!fresh || !fresh.aiEnabled || fresh.handler !== 'AI' || humanReplied) return;

  const requirements = mergeRequirements(fresh.requirements, out.answers);
  await prisma.waConversation.update({
    where: { id: conversationId },
    // a service the customer picked in the menu is kept
    data: { requirements, ...(out.service && !(readMenuState(fresh.requirements)?.done && fresh.serviceInterest) ? { serviceInterest: out.service } : {}) },
  });
  if (out.service && fresh.leadId) {
    await prisma.lead.updateMany({ where: { id: fresh.leadId, OR: [{ service: null }, { service: '' }] }, data: { service: out.service } });
  }

  const reply = out.reply || (out.handover ? settings.handover.message : '');
  const sent = reply ? await sendAiMessage(fresh, reply) : true;
  if (!sent) return handOver(fresh, 'the AI reply could not be sent on WhatsApp');
  if (out.handover) return handOver(fresh, out.handoverReason || 'the AI asked for a team member');
}

const running = new Set<string>();
const pending = new Set<string>();

export const chatbotService = {
  /** Called after each customer message is stored. Never throws; one reply runs per chat at a time. */
  onInbound(organizationId: string, conversationId: string) {
    if (running.has(conversationId)) { pending.add(conversationId); return; }
    running.add(conversationId);
    (async () => {
      try {
        do {
          pending.delete(conversationId);
          await replyOnce(organizationId, conversationId);
        } while (pending.has(conversationId));
      } catch (e) {
        console.error('[chatbot] reply failed', e);
      } finally {
        running.delete(conversationId);
      }
    })();
  },

  async getSettings(actor: AuthUser) {
    if (!VIEW_ROLES.includes(actor.role)) throw new ForbiddenError('Only Admin and GM can open AI Chatbot Settings');
    const settings = await getChatbotSettings(actor.organizationId);
    const row = await prisma.activity.findFirst({ where: { organizationId: actor.organizationId, type: SETTINGS_TYPE }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, userId: true } });
    const by = row ? await prisma.user.findUnique({ where: { id: row.userId }, select: { name: true } }) : null;
    return {
      settings,
      providers: providerStatus(),
      keyNames: KEY_NAMES,
      defaultModels: DEFAULT_MODELS,
      canEdit: EDIT_ROLES.includes(actor.role),
      savedAt: row?.createdAt ?? null,
      savedBy: by?.name ?? null,
    };
  },

  async saveSettings(actor: AuthUser, input: unknown) {
    if (!EDIT_ROLES.includes(actor.role)) throw new ForbiddenError('Only Admin and GM can change AI Chatbot Settings');
    const settings = normalizeSettings(input);
    if (settings.enabled && !providerStatus()[settings.provider] && !settings.menu.enabled) {
      throw new AppError(409, 'NO_KEY', `Add ${KEY_NAMES[settings.provider]} on the server, or switch on the WhatsApp menu, before switching the chatbot on.`);
    }
    if (settings.provider === 'custom' && !settings.model) throw new AppError(422, 'VALIDATION', 'Enter the model name for the custom provider.');
    const existing = await prisma.activity.findFirst({ where: { organizationId: actor.organizationId, type: SETTINGS_TYPE }, orderBy: { createdAt: 'desc' } });
    const before = existing ? normalizeSettings(existing.metadata) : null;
    // Each save is a new row: the latest one is used, older ones remain as change history.
    await prisma.activity.create({ data: { organizationId: actor.organizationId, type: SETTINGS_TYPE, title: 'AI chatbot settings', metadata: settings as any, userId: actor.id } });
    cache.delete(actor.organizationId);
    await prisma.auditLog.create({
      data: { userId: actor.id, action: 'chatbot.settings', entityType: 'ai_chatbot', metadata: { enabledBefore: before?.enabled ?? false, enabledAfter: settings.enabled, provider: settings.provider } },
    }).catch(() => undefined);
    return { settings };
  },

  /** Try the bot with unsaved settings. Nothing is sent on WhatsApp and nothing is stored. */
  async test(actor: AuthUser, input: { settings: unknown; messages: ChatTurn[]; requirements?: Record<string, string> }) {
    if (!EDIT_ROLES.includes(actor.role)) throw new ForbiddenError();
    const settings = normalizeSettings(input.settings);
    const history = input.messages.filter((m) => m.content.trim()).slice(-30);
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    const hasReply = history.some((m) => m.role === 'assistant');
    let requirements: Record<string, string> = { ...(input.requirements ?? {}) };
    let menuAnswers: Record<string, string> = {};
    let menuLanguage: Lang | null = null;
    let knownService: string | null = null;

    // The WhatsApp menu, exactly as on WhatsApp: its position travels in requirements._menu.
    const state = readMenuState(requirements);
    if (lastUser && settings.menu.enabled && (state || !hasReply || isRestartWord(settings.menu, lastUser.content))) {
      const r = menuStep(settings.menu, state, lastUser.content, settings.companyName);
      if (r.kind !== 'skip') {
        const kw = r.kind === 'send' && r.unmatched ? keywordHandover(lastUser.content, settings.handover.keywords) : null;
        if (kw) return { reply: settings.handover.message, service: null, answers: { _menu: writeMenuState({ ...r.state, done: true }) }, handover: true, handoverReason: `customer wrote "${kw}"`, language: null, raw: null };
        if (r.kind === 'send') return { reply: menuAsText(r.out), menu: r.out, service: null, answers: { _menu: writeMenuState(r.state) }, handover: false, handoverReason: null, language: r.state.lang === 'ml' ? 'malayalam' : 'english', raw: null };
        menuAnswers = { _menu: writeMenuState(r.state), ...(r.state.path.length ? { 'Menu choice': pathText(r.state) } : {}) };
        if (r.kind === 'team') {
          return {
            reply: menuText(r.action.message, r.lang) || settings.handover.message, service: null, answers: menuAnswers, handover: true,
            handoverReason: `customer chose "${pathText(r.state)}" in the menu${r.action.task ? ` · a task "${r.action.taskTitle || r.choice}" is created` : ''}`, language: null, raw: null,
          };
        }
        if (r.kind === 'service') knownService = r.service;
        menuLanguage = r.state.lang;
        requirements = { ...requirements, ...menuAnswers };
        if (!providerStatus()[settings.provider]) {
          return { reply: settings.handover.message, service: knownService, answers: menuAnswers, handover: true, handoverReason: 'menu finished; no AI key on the server, so the team takes over', language: null, raw: null };
        }
      } else menuLanguage = state?.lang ?? null;
    } else menuLanguage = state?.lang ?? null;

    const kw = lastUser && !knownService ? keywordHandover(lastUser.content, settings.handover.keywords) : null;
    if (kw) {
      return { reply: settings.handover.message, service: null, answers: menuAnswers, handover: true, handoverReason: `customer wrote "${kw}"`, language: null, raw: null };
    }
    const system = buildSystemPrompt(settings, {
      requirements, isFirstReply: !hasReply, menuLanguage,
      knownService: knownService ?? (state?.done ? requirements['Menu choice']?.split(' → ').pop() ?? null : null),
    });
    try {
      const { text, model } = await complete(settings.provider, settings.model, system, history);
      const out = parseBotOutput(text, settings.services.map((s) => s.name));
      if (!out) return { error: 'The AI answered, but not in the expected format. Try again or choose another model.', raw: text.slice(0, 2000), model };
      return { ...out, service: knownService ?? out.service, answers: { ...menuAnswers, ...out.answers }, model };
    } catch (e: any) {
      throw new AppError(502, 'AI_ERROR', e instanceof LlmError ? e.message : 'AI request failed');
    }
  },
};
