import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { AppError, ForbiddenError } from '../../shared/errors.js';
import {
  buildSystemPrompt, ChatbotSettings, ChatTurn, keywordHandover, mergeRequirements, normalizeSettings,
  parseBotOutput, toChatHistory, DEFAULT_MODELS,
} from './chatbot.logic.js';
import { complete, KEY_NAMES, LlmError, providerStatus } from './chatbot.llm.js';
import { sendText } from '../inbox/whatsapp.cloud.js';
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

/** True when the bot is switched on and its provider has a key, so new chats can start with AI. */
export async function chatbotReady(organizationId: string): Promise<boolean> {
  const s = await getChatbotSettings(organizationId);
  return s.enabled && providerStatus()[s.provider];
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

/** Store an AI message, send it, and record sent/failed. Returns false when sending failed. */
async function sendAiMessage(conv: { id: string; organizationId: string; phone: string }, body: string): Promise<boolean> {
  const msg = await prisma.waMessage.create({
    data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'OUT', kind: 'text', body, status: 'queued', byAi: true },
  });
  await prisma.waConversation.update({ where: { id: conv.id }, data: { lastMessageAt: new Date(), lastMessage: preview(body) } });
  try {
    const waMessageId = await sendText(conv.phone, body);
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

async function replyOnce(organizationId: string, conversationId: string) {
  await new Promise((r) => setTimeout(r, BURST_WAIT_MS)); // let a burst of short messages arrive first
  const settings = await getChatbotSettings(organizationId);
  if (!settings.enabled) return;
  const conv = await prisma.waConversation.findUnique({ where: { id: conversationId } });
  if (!conv || conv.organizationId !== organizationId || !conv.aiEnabled || conv.handler !== 'AI') return;

  const recent = await prisma.waMessage.findMany({ where: { conversationId }, orderBy: { createdAt: 'desc' }, take: 40 });
  const messages = recent.reverse();
  const last = messages[messages.length - 1];
  if (!last || last.direction !== 'IN' || optCommand(last.body)) return;
  const lastOutIdx = messages.map((m) => m.direction).lastIndexOf('OUT');
  const newCustomerText = messages.slice(lastOutIdx + 1).filter((m) => m.direction === 'IN').map((m) => m.body).join('\n');

  const kw = keywordHandover(newCustomerText, settings.handover.keywords);
  if (kw) {
    await sendAiMessage(conv, settings.handover.message);
    return handOver(conv, `customer wrote "${kw}"`);
  }
  const aiCount = await prisma.waMessage.count({ where: { conversationId, byAi: true } });
  if (aiCount >= settings.handover.maxAiReplies) {
    await sendAiMessage(conv, settings.handover.message);
    return handOver(conv, `reached the limit of ${settings.handover.maxAiReplies} AI replies`);
  }

  const startedAt = new Date();
  const system = buildSystemPrompt(settings, {
    customerName: conv.name, knownService: conv.serviceInterest,
    requirements: conv.requirements as Record<string, unknown> | null, isFirstReply: aiCount === 0 && lastOutIdx === -1,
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
    data: { requirements, ...(out.service ? { serviceInterest: out.service } : {}) },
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
    if (settings.enabled && !providerStatus()[settings.provider]) {
      throw new AppError(409, 'NO_KEY', `Add ${KEY_NAMES[settings.provider]} on the server before switching the chatbot on.`);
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
    const kw = lastUser ? keywordHandover(lastUser.content, settings.handover.keywords) : null;
    if (kw) {
      return { reply: settings.handover.message, service: null, answers: {}, handover: true, handoverReason: `customer wrote "${kw}"`, language: null, raw: null };
    }
    const system = buildSystemPrompt(settings, {
      requirements: input.requirements ?? null, isFirstReply: !history.some((m) => m.role === 'assistant'),
    });
    try {
      const { text, model } = await complete(settings.provider, settings.model, system, history);
      const out = parseBotOutput(text, settings.services.map((s) => s.name));
      if (!out) return { error: 'The AI answered, but not in the expected format. Try again or choose another model.', raw: text.slice(0, 2000), model };
      return { ...out, model };
    } catch (e: any) {
      throw new AppError(502, 'AI_ERROR', e instanceof LlmError ? e.message : 'AI request failed');
    }
  },
};
