import { emit as automationEmit } from '../automation/automation.engine.js';
import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';
import {
  canAssign, inboxScopeFor, isWindowOpen, nextStatus, normalizePhone, optCommand,
  parseWhatsAppValue, phoneKey, windowClosesAt,
} from './inbox.logic.js';
import { chatbotReady, chatbotService } from '../chatbot/chatbot.service.js';
import { sendTemplate as cloudTemplate, sendText as cloudText, WhatsAppSendError, whatsappStatus } from './whatsapp.cloud.js';

const STATUSES = ['OPEN', 'PENDING', 'CLOSED'] as const;
const ASSIGNABLE_ROLES = ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'];

const preview = (s: string) => (s.length > 120 ? s.slice(0, 117) + '…' : s);

async function audit(actor: AuthUser, action: string, entityId: string, metadata: any) {
  try {
    await prisma.auditLog.create({ data: { userId: actor.id, action, entityType: 'wa_conversation', entityId, metadata } });
  } catch { /* audit must never block the action */ }
}

/** Where-clause limiting conversations to what this user may see. Throws for roles with no access. */
async function scopeWhere(actor: AuthUser): Promise<any> {
  const scope = inboxScopeFor(actor.role);
  const base = { organizationId: actor.organizationId };
  if (scope === 'ALL') return base;
  if (scope === 'NONE') throw new ForbiddenError('You do not have access to the WhatsApp Inbox');
  if (scope === 'OWN') return { ...base, OR: [{ assignedToId: actor.id }, { assignedToId: null }] };
  const team = actor.teamId
    ? await prisma.user.findMany({ where: { teamId: actor.teamId }, select: { id: true } })
    : [];
  const ids = [actor.id, ...team.map((t) => t.id)];
  return { ...base, OR: [{ assignedToId: { in: ids } }, { assignedToId: null }] };
}

export async function getAccessible(actor: AuthUser, id: string) {
  const where = await scopeWhere(actor);
  const conv = await prisma.waConversation.findFirst({ where: { ...where, id } });
  if (!conv) throw new NotFoundError('Conversation not found');
  return conv;
}

async function userNames(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter(Boolean) as string[])];
  if (!list.length) return new Map<string, { id: string; name: string; role: string }>();
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true, role: { select: { name: true } } } });
  return new Map(users.map((u) => [u.id, { id: u.id, name: u.name, role: u.role?.name ?? '' }]));
}

/** Find the existing lead or customer for this number so we never create a duplicate record. */
export async function findCrmRecord(organizationId: string, phone: string) {
  const key = phoneKey(phone);
  const tail = key.slice(-4);
  const [leads, customers] = await Promise.all([
    prisma.lead.findMany({
      where: { organizationId, phone: { contains: tail } },
      select: { id: true, phone: true, assignedToId: true, customerId: true, service: true, name: true },
      orderBy: { updatedAt: 'desc' }, take: 50,
    }),
    prisma.customer.findMany({
      where: { organizationId, phone: { contains: tail } },
      select: { id: true, phone: true, ownerId: true, name: true },
      orderBy: { updatedAt: 'desc' }, take: 50,
    }),
  ]);
  const lead = leads.find((l) => phoneKey(l.phone) === key) ?? null;
  const customer = customers.find((c) => phoneKey(c.phone) === key) ?? null;
  return { lead, customer };
}

async function recordStatus(organizationId: string, waMessageId: string, status: string, error: string | null) {
  const msg = await prisma.waMessage.findUnique({ where: { waMessageId } });
  if (!msg || msg.organizationId !== organizationId) return;
  const next = nextStatus(msg.status, status);
  if (next === msg.status && !(next === 'failed' && error && !msg.error)) return;
  await prisma.waMessage.update({ where: { id: msg.id }, data: { status: next, error: next === 'failed' ? error ?? msg.error : msg.error } });
}

async function recordInbound(organizationId: string, m: ReturnType<typeof parseWhatsAppValue>['messages'][number]) {
  // A repeated webhook (Meta retries) must not store the message twice.
  const seen = await prisma.waMessage.findUnique({ where: { waMessageId: m.waMessageId }, select: { id: true } });
  if (seen) return { duplicate: true };

  let conv = await prisma.waConversation.findUnique({ where: { organizationId_phone: { organizationId, phone: m.from } } });
  let newConversation = false;
  if (!conv) {
    const { lead, customer } = await findCrmRecord(organizationId, m.from);
    let leadId = lead?.id ?? null;
    if (!lead && !customer) {
      // New enquiry: create one lead, owned by the first Admin, source WhatsApp.
      const admin = await prisma.user.findFirst({ where: { organizationId, role: { name: 'ADMIN' } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (admin) {
        const created = await prisma.lead.create({
          data: {
            organizationId, name: m.name || '+' + m.from, phone: '+' + m.from, source: 'WhatsApp',
            createdById: admin.id, notes: 'Created from a WhatsApp enquiry.',
          },
        });
        leadId = created.id;
        automationEmit({ organizationId, trigger: 'new_lead', key: created.id, leadId: created.id, label: created.name });
      }
    }
    newConversation = true;
    try {
      conv = await prisma.waConversation.create({
        data: {
          organizationId, phone: m.from, name: m.name || lead?.name || customer?.name || null,
          leadId, customerId: lead?.customerId ?? customer?.id ?? null,
          assignedToId: lead?.assignedToId ?? customer?.ownerId ?? null,
          serviceInterest: lead?.service ?? null,
          // New enquiries start with the AI chatbot when it is switched on in AI Chatbot Settings.
          ...((await chatbotReady(organizationId)) ? { aiEnabled: true, handler: 'AI' } : {}),
        },
      });
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e; // created by a parallel webhook
      newConversation = false;
      conv = await prisma.waConversation.findUniqueOrThrow({ where: { organizationId_phone: { organizationId, phone: m.from } } });
    }
  }

  try {
    await prisma.waMessage.create({
      data: {
        organizationId, conversationId: conv.id, direction: 'IN', kind: m.kind, body: m.body || '[empty message]',
        // Arrival time keeps messages in order (WhatsApp timestamps only have whole seconds).
        waMessageId: m.waMessageId, status: 'received',
      },
    });
  } catch (e: any) {
    if (e?.code === 'P2002') return { duplicate: true };
    throw e;
  }

  if (newConversation) automationEmit({ organizationId, trigger: 'new_whatsapp_enquiry', key: conv.id, leadId: conv.leadId, customerId: conv.customerId, conversationId: conv.id, label: conv.name || '+' + conv.phone });
  const cmd = optCommand(m.body);
  await prisma.waConversation.update({
    where: { id: conv.id },
    data: {
      lastInboundAt: m.timestamp, lastMessageAt: m.timestamp, lastMessage: preview(m.body),
      unreadCount: { increment: 1 },
      status: conv.status === 'CLOSED' ? 'OPEN' : conv.status,
      name: conv.name || m.name || undefined,
      ...(cmd === 'STOP' ? { optedOut: true, optedOutAt: new Date() } : {}),
      ...(cmd === 'START' ? { optedOut: false, optedOutAt: null } : {}),
    },
  });
  if (cmd) {
    await prisma.waMessage.create({
      data: {
        organizationId, conversationId: conv.id, direction: 'NOTE', kind: 'system', status: 'note',
        body: cmd === 'STOP' ? 'Customer opted out of marketing messages (STOP).' : 'Customer opted back in to messages (START).',
      },
    });
  }
  // If the bot was switched off, chats still marked AI are treated as human so the owner is alerted.
  const aiHandling = conv.aiEnabled && conv.handler === 'AI' && (await chatbotReady(organizationId));
  if (aiHandling && !cmd) chatbotService.onInbound(organizationId, conv.id);
  if (conv.assignedToId && !aiHandling) {
    await prisma.notification.create({
      data: {
        organizationId, userId: conv.assignedToId, type: 'whatsapp_message',
        title: `WhatsApp from ${conv.name || '+' + conv.phone}`, body: preview(m.body), data: { conversationId: conv.id },
      },
    }).catch(() => undefined);
  }
  return { duplicate: false, conversationId: conv.id };
}

export const inboxService = {
  status: whatsappStatus,

  /** Called by the Meta webhook for each WhatsApp "value" object. */
  async handleWebhookValue(organizationId: string, value: any) {
    const { messages, statuses } = parseWhatsAppValue(value);
    for (const m of messages) await recordInbound(organizationId, m);
    for (const s of statuses) await recordStatus(organizationId, s.waMessageId, s.status, s.error);
    return { messages: messages.length, statuses: statuses.length };
  },

  async stats(actor: AuthUser) {
    const where = await scopeWhere(actor);
    const [total, ai, human, pending, unassigned, unread] = await Promise.all([
      prisma.waConversation.count({ where }),
      prisma.waConversation.count({ where: { ...where, handler: 'AI' } }),
      prisma.waConversation.count({ where: { ...where, handler: 'HUMAN' } }),
      prisma.waConversation.count({ where: { ...where, status: 'PENDING' } }),
      prisma.waConversation.count({ where: { AND: [where, { assignedToId: null }] } }),
      prisma.waConversation.aggregate({ where, _sum: { unreadCount: true } }),
    ]);
    return { total, ai, human, pending, unassigned, unread: unread._sum.unreadCount ?? 0, whatsapp: whatsappStatus(), chatbotReady: await chatbotReady(actor.organizationId) };
  },

  async list(actor: AuthUser, q: any) {
    const scope = await scopeWhere(actor);
    const and: any[] = [scope];
    if (q.status) and.push({ status: q.status });
    if (q.handler) and.push({ handler: q.handler });
    if (q.service) and.push({ serviceInterest: q.service });
    if (q.employeeId === 'unassigned') and.push({ assignedToId: null });
    else if (q.employeeId) and.push({ assignedToId: q.employeeId });
    if (q.unread === '1') and.push({ unreadCount: { gt: 0 } });
    if (q.from || q.to) {
      and.push({ lastMessageAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } });
    }
    if (q.q) {
      const t = String(q.q).trim();
      const digits = t.replace(/\D/g, '');
      and.push({ OR: [{ name: { contains: t, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] });
    }
    const rows = await prisma.waConversation.findMany({
      where: { AND: and }, orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }], take: 300,
    });
    const names = await userNames(rows.map((r) => r.assignedToId));
    const leadIds = rows.map((r) => r.leadId).filter(Boolean) as string[];
    const leads = leadIds.length
      ? await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, status: true } })
      : [];
    const leadStatus = new Map(leads.map((l) => [l.id, l.status]));
    return rows.map((r) => ({
      id: r.id, phone: r.phone, name: r.name, status: r.status, handler: r.handler, aiEnabled: r.aiEnabled,
      serviceInterest: r.serviceInterest, lastMessage: r.lastMessage, lastMessageAt: r.lastMessageAt,
      unreadCount: r.unreadCount, optedOut: r.optedOut, leadId: r.leadId, leadStatus: r.leadId ? leadStatus.get(r.leadId) ?? null : null,
      windowOpen: isWindowOpen(r.lastInboundAt), assignedTo: r.assignedToId ? names.get(r.assignedToId) ?? null : null,
    }));
  },

  async get(actor: AuthUser, id: string) {
    const conv = await getAccessible(actor, id);
    const [messages, assignments, lead, customer] = await Promise.all([
      prisma.waMessage.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' }, take: 1000 }),
      prisma.waAssignment.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      conv.leadId ? prisma.lead.findUnique({
        where: { id: conv.leadId },
        select: { id: true, name: true, phone: true, email: true, company: true, status: true, priority: true, service: true, source: true, notes: true, assignedToId: true },
      }) : null,
      conv.customerId ? prisma.customer.findUnique({
        where: { id: conv.customerId },
        select: { id: true, name: true, phone: true, email: true, company: true, serviceType: true, ownerId: true },
      }) : null,
    ]);
    const names = await userNames([
      conv.assignedToId, ...messages.map((m) => m.sentById),
      ...assignments.flatMap((a) => [a.fromUserId, a.toUserId, a.byUserId]),
    ]);
    if (conv.unreadCount > 0) {
      await prisma.waConversation.update({ where: { id }, data: { unreadCount: 0 } });
    }
    return {
      id: conv.id, phone: conv.phone, name: conv.name, status: conv.status, handler: conv.handler, aiEnabled: conv.aiEnabled,
      serviceInterest: conv.serviceInterest, requirements: conv.requirements, optedOut: conv.optedOut, optedOutAt: conv.optedOutAt,
      lastInboundAt: conv.lastInboundAt, windowOpen: isWindowOpen(conv.lastInboundAt), windowClosesAt: windowClosesAt(conv.lastInboundAt),
      createdAt: conv.createdAt, assignedTo: conv.assignedToId ? names.get(conv.assignedToId) ?? null : null,
      lead, customer,
      messages: messages.map((m) => ({
        id: m.id, direction: m.direction, kind: m.kind, body: m.body, status: m.status, error: m.error, byAi: m.byAi,
        createdAt: m.createdAt, sentBy: m.sentById ? names.get(m.sentById) ?? null : null,
      })),
      assignments: assignments.map((a) => ({
        id: a.id, reason: a.reason, createdAt: a.createdAt,
        from: a.fromUserId ? names.get(a.fromUserId) ?? null : null,
        to: a.toUserId ? names.get(a.toUserId) ?? null : null,
        by: a.byUserId ? names.get(a.byUserId) ?? null : null,
      })),
      permissions: { canAssign: canAssign(actor.role) },
    };
  },

  /** Store the outgoing message first, then send it, so a failed send is still visible with its error. */
  async _sendAndStore(actor: AuthUser, conv: { id: string; phone: string; organizationId: string; assignedToId: string | null }, kind: 'text' | 'template', body: string, send: () => Promise<string>, opts: { automated?: boolean } = {}) {
    const msg = await prisma.waMessage.create({
      data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'OUT', kind, body, status: 'queued', sentById: actor.id },
    });
    // A human reply always stops the AI for this chat, so AI and people never answer at the same time.
    // An automation's template is not a human reply: it leaves the handler and owner as they are.
    await prisma.waConversation.update({
      where: { id: conv.id },
      data: opts.automated ? { lastMessageAt: new Date(), lastMessage: preview(body) } : {
        handler: 'HUMAN', aiEnabled: false, lastMessageAt: new Date(), lastMessage: preview(body),
        ...(conv.assignedToId ? {} : { assignedToId: actor.id }),
      },
    });
    if (!conv.assignedToId && !opts.automated) {
      await prisma.waAssignment.create({ data: { conversationId: conv.id, toUserId: actor.id, byUserId: actor.id, reason: 'Replied to an unassigned chat' } });
    }
    try {
      const waMessageId = await send();
      return prisma.waMessage.update({ where: { id: msg.id }, data: { status: 'sent', waMessageId } });
    } catch (e: any) {
      const error = e instanceof WhatsAppSendError ? e.message : 'Send failed';
      await prisma.waMessage.update({ where: { id: msg.id }, data: { status: 'failed', error } });
      throw new AppError(502, 'WHATSAPP_SEND_FAILED', error);
    }
  },

  async sendText(actor: AuthUser, id: string, text: string) {
    const conv = await getAccessible(actor, id);
    if (!isWindowOpen(conv.lastInboundAt)) {
      throw new AppError(409, 'WINDOW_CLOSED', 'The 24-hour reply window is closed. Send an approved template instead.');
    }
    return this._sendAndStore(actor, conv, 'text', text, () => cloudText(conv.phone, text));
  },

  async sendTemplate(actor: AuthUser, id: string, input: { name: string; language: string; params: string[] }, opts: { automated?: boolean } = {}) {
    const conv = await getAccessible(actor, id);
    if (conv.optedOut) throw new AppError(409, 'OPTED_OUT', 'This customer sent STOP. Templates cannot be sent until they send START.');
    const body = `[template: ${input.name}]` + (input.params.length ? ' ' + input.params.join(' | ') : '');
    return this._sendAndStore(actor, conv, 'template', body, () => cloudTemplate(conv.phone, input.name, input.language, input.params), opts);
  },

  async addNote(actor: AuthUser, id: string, text: string) {
    const conv = await getAccessible(actor, id);
    return prisma.waMessage.create({
      data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'NOTE', kind: 'note', body: text, status: 'note', sentById: actor.id },
    });
  },

  async assign(actor: AuthUser, id: string, toUserId: string | null, reason?: string) {
    const conv = await getAccessible(actor, id);
    const selfClaim = toUserId === actor.id && !conv.assignedToId;
    if (!canAssign(actor.role) && !selfClaim) throw new ForbiddenError('Only Admin, GM or Sales Head can assign chats');
    if (toUserId) {
      const target = await prisma.user.findFirst({
        where: { id: toUserId, organizationId: actor.organizationId, status: 'ACTIVE' }, select: { id: true, role: { select: { name: true } } },
      });
      if (!target || !ASSIGNABLE_ROLES.includes(target.role?.name ?? '')) throw new ValidationError('Choose an active sales employee');
    }
    if (conv.assignedToId === toUserId) return { ok: true };
    await prisma.$transaction(async (tx) => {
      await tx.waConversation.update({ where: { id }, data: { assignedToId: toUserId } });
      await tx.waAssignment.create({ data: { conversationId: id, fromUserId: conv.assignedToId, toUserId, byUserId: actor.id, reason: reason || null } });
      // Keep the linked lead with the same person, unless someone else already owns it.
      if (conv.leadId && toUserId) {
        await tx.lead.updateMany({
          where: { id: conv.leadId, OR: [{ assignedToId: null }, ...(conv.assignedToId ? [{ assignedToId: conv.assignedToId }] : [])] },
          data: { assignedToId: toUserId },
        });
      }
    });
    if (toUserId && toUserId !== actor.id) {
      await prisma.notification.create({
        data: {
          organizationId: actor.organizationId, userId: toUserId, type: 'whatsapp_assigned',
          title: 'WhatsApp chat assigned to you', body: `${actor.name} assigned ${conv.name || '+' + conv.phone} to you.`, data: { conversationId: id },
        },
      }).catch(() => undefined);
    }
    await audit(actor, 'wa.assign', id, { from: conv.assignedToId, to: toUserId, reason });
    if (toUserId) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `chat:${id}:${Date.now()}`, leadId: conv.leadId, customerId: conv.customerId, conversationId: id, label: conv.name || '+' + conv.phone });
    return { ok: true };
  },

  async takeOver(actor: AuthUser, id: string) {
    const conv = await getAccessible(actor, id);
    if (conv.assignedToId && conv.assignedToId !== actor.id && !canAssign(actor.role)) {
      throw new ForbiddenError('This chat belongs to another employee');
    }
    await prisma.$transaction(async (tx) => {
      await tx.waConversation.update({ where: { id }, data: { handler: 'HUMAN', aiEnabled: false, assignedToId: actor.id } });
      if (conv.assignedToId !== actor.id) {
        await tx.waAssignment.create({ data: { conversationId: id, fromUserId: conv.assignedToId, toUserId: actor.id, byUserId: actor.id, reason: 'Took over' } });
      }
      await tx.waMessage.create({
        data: { organizationId: conv.organizationId, conversationId: id, direction: 'NOTE', kind: 'system', status: 'note', body: `${actor.name} took over this chat. AI replies are off.`, sentById: actor.id },
      });
    });
    await audit(actor, 'wa.takeover', id, { from: conv.assignedToId, handler: conv.handler });
    return { ok: true };
  },

  async update(actor: AuthUser, id: string, input: { status?: string; aiEnabled?: boolean; serviceInterest?: string | null }) {
    const conv = await getAccessible(actor, id);
    if (input.aiEnabled === true && !(await chatbotReady(actor.organizationId))) {
      throw new AppError(409, 'AI_NOT_READY', 'Switch the chatbot on in AI Chatbot Settings first (it needs an AI provider key).');
    }
    if (input.status && !STATUSES.includes(input.status as any)) throw new ValidationError('Unknown status');
    const data: any = {};
    if (input.status) data.status = input.status;
    if (input.aiEnabled === false) { data.aiEnabled = false; data.handler = 'HUMAN'; }
    if (input.aiEnabled === true) { data.aiEnabled = true; data.handler = 'AI'; }
    if (input.serviceInterest !== undefined) data.serviceInterest = input.serviceInterest || null;
    await prisma.waConversation.update({ where: { id }, data });
    await audit(actor, 'wa.update', id, { before: { status: conv.status, aiEnabled: conv.aiEnabled, serviceInterest: conv.serviceInterest }, after: input });
    return { ok: true };
  },

  async assignees(actor: AuthUser) {
    if (inboxScopeFor(actor.role) === 'NONE') throw new ForbiddenError();
    const users = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, status: 'ACTIVE', role: { name: { in: ASSIGNABLE_ROLES as any } } },
      select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' },
    });
    return users.map((u) => ({ id: u.id, name: u.name, role: u.role?.name ?? '' }));
  },

  /** Admin/GM: start a chat with a lead's number (only templates can open a new conversation). */
  async startForLead(actor: AuthUser, leadId: string) {
    if (inboxScopeFor(actor.role) === 'NONE') throw new ForbiddenError();
    const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId: actor.organizationId } });
    if (!lead?.phone) throw new ValidationError('This lead has no phone number');
    if (inboxScopeFor(actor.role) === 'OWN' && lead.assignedToId && lead.assignedToId !== actor.id) throw new ForbiddenError();
    const phone = normalizePhone(lead.phone);
    const conv = await prisma.waConversation.upsert({
      where: { organizationId_phone: { organizationId: actor.organizationId, phone } },
      update: {},
      create: {
        organizationId: actor.organizationId, phone, name: lead.name, leadId: lead.id, customerId: lead.customerId,
        assignedToId: lead.assignedToId, serviceInterest: lead.service,
      },
    });
    return { id: conv.id };
  },
};
