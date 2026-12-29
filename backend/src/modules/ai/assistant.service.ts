import { prisma } from '../../config/database.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';
import { buildScopeFilter } from '../../middleware/scope.middleware.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { customerService } from '../customers/customer.service.js';
import { leadService } from '../leads/lead.service.js';
import { taskService } from '../tasks/task.service.js';
import { handoverService } from '../handover/handover.service.js';
import { getAccessible } from '../inbox/inbox.service.js';
import { getChatbotSettings } from '../chatbot/chatbot.service.js';
import { complete, providerStatus, LlmError } from '../chatbot/chatbot.llm.js';
import { PROVIDERS, ChatTurn } from '../chatbot/chatbot.logic.js';
import {
  ASSISTANT_ROLES, buildCustomerContext, insightsPrompt, askPrompt, replyPrompt,
  parseInsights, parseAsk, parseReply, cleanProposal, Proposal,
} from './assistant.logic.js';

/**
 * Personal AI Sales Assistant.
 * Every call first checks that the employee may see this customer, using the same scope rules as
 * the Leads and Accounts pages. The AI only reads and proposes; proposals run through apply()
 * after the employee approves them, with the employee's own permissions.
 */

type Target = { leadId?: string; customerId?: string };

function assertRole(req: AuthRequest) {
  if (!ASSISTANT_ROLES.includes(req.user!.role)) throw new ForbiddenError('The AI Sales Assistant is not available for your role');
}

const hasPerm = (req: AuthRequest, p: string) => req.user!.role === 'ADMIN' || req.user!.permissions.has(p);

/** Find what this employee may see. Throws 404 when they may see neither the lead nor the account. */
async function resolve(req: AuthRequest, t: Target) {
  const scope = await buildScopeFilter(req);
  const lead = t.leadId ? await prisma.lead.findFirst({ where: { id: t.leadId, ...scope.where } }) : null;
  const customerId = t.customerId ?? lead?.customerId ?? null;
  const customer = customerId ? await customerService.getById(req, customerId).then(() => prisma.customer.findUnique({ where: { id: customerId } })).catch(() => null) : null;
  if (!lead && !customer) throw new NotFoundError('Customer not found in your scope');
  return { lead, customer };
}

async function load(req: AuthRequest, t: Target) {
  const { lead, customer } = await resolve(req, t);
  const memory = await handoverService.memory(req.user!, { leadId: lead?.id, customerId: customer?.id }, { internal: true, leadOnly: !customer });
  return { lead, customer, memory };
}

/** The provider chosen in AI Chatbot Settings, or the first one with a key on the server. */
async function model(organizationId: string) {
  const s = await getChatbotSettings(organizationId);
  const keys = providerStatus();
  if (keys[s.provider]) return { provider: s.provider, model: s.model, company: s.companyName };
  const p = PROVIDERS.find((x) => keys[x]);
  if (!p) throw new AppError(409, 'AI_NOT_CONFIGURED', 'No AI provider key is set on the server yet. Admin: add GROQ_API_KEY (or another provider key) in the backend environment.');
  return { provider: p, model: '', company: s.companyName };
}

// Small per-employee limit so a stuck button cannot burn through the AI quota.
const recent = new Map<string, number[]>();
function rateLimit(userId: string) {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 20) throw new AppError(429, 'TOO_MANY', 'Too many AI requests. Please wait a minute.');
  list.push(now); recent.set(userId, list);
}

async function llm(req: AuthRequest, system: string, turns: ChatTurn[], maxTokens: number) {
  rateLimit(req.user!.id);
  const m = await model(req.user!.organizationId);
  try {
    return await complete(m.provider, m.model, system, turns, { maxTokens });
  } catch (e) {
    if (e instanceof LlmError) throw new AppError(502, 'AI_ERROR', e.message);
    throw e;
  }
}

async function audit(req: AuthRequest, action: string, t: { lead: any; customer: any }, metadata: any) {
  await prisma.auditLog.create({
    data: {
      userId: req.user!.id, action,
      entityType: t.lead ? 'lead' : 'customer', entityId: t.lead?.id ?? t.customer?.id,
      metadata,
    },
  }).catch(() => undefined);
}

export const assistantService = {
  async insights(req: AuthRequest, t: Target) {
    assertRole(req);
    const ctx = await load(req, t);
    const company = (await model(req.user!.organizationId)).company;
    const r = await llm(req, insightsPrompt(company, buildCustomerContext(ctx.memory as any)), [{ role: 'user', content: 'Analyse this customer now.' }], 1400);
    const insights = parseInsights(r.text);
    if (!insights) throw new AppError(502, 'AI_ERROR', 'The AI answer could not be read. Please try again.');
    await audit(req, 'ai.assistant.insights', ctx, {});
    return {
      insights,
      profile: ctx.memory.profile,
      pending: ctx.memory.pending,
      messageCount: ctx.memory.conversations.reduce((n, c) => n + c.messages.filter((x) => x.direction !== 'NOTE').length, 0),
      generatedAt: new Date(),
    };
  },

  async ask(req: AuthRequest, t: Target & { message: string; history: ChatTurn[] }) {
    assertRole(req);
    const ctx = await load(req, t);
    const company = (await model(req.user!.organizationId)).company;
    const turns: ChatTurn[] = [...t.history.slice(-8), { role: 'user', content: t.message }];
    const r = await llm(req, askPrompt(company, req.user!.name, buildCustomerContext(ctx.memory as any)), turns, 1200);
    const out = parseAsk(r.text);
    await audit(req, 'ai.assistant.ask', ctx, { question: t.message.slice(0, 200), proposal: out.proposal?.type ?? null });
    return { ...out, customer: { name: ctx.memory.profile.name, leadId: ctx.lead?.id ?? null, customerId: ctx.customer?.id ?? null } };
  },

  /** Draft a WhatsApp reply for an Inbox conversation (never sent automatically). */
  async suggestReply(req: AuthRequest, conversationId: string, instruction: string) {
    assertRole(req);
    const conv = await getAccessible(req.user!, conversationId);
    if (!conv.leadId && !conv.customerId) throw new ValidationError('This chat is not linked to a lead yet');
    const memory = await handoverService.memory(req.user!, { leadId: conv.leadId ?? undefined, customerId: conv.leadId ? undefined : conv.customerId ?? undefined }, { internal: true, leadOnly: !!conv.leadId });
    // Make sure this very chat is in the context even if it is linked differently.
    if (!memory.conversations.some((c) => c.id === conv.id)) throw new NotFoundError('Conversation not found');
    memory.conversations = memory.conversations.filter((c) => c.id === conv.id);
    const company = (await model(req.user!.organizationId)).company;
    const r = await llm(req, replyPrompt(company, buildCustomerContext(memory as any, 40), instruction), [{ role: 'user', content: 'Write the reply.' }], 500);
    const reply = parseReply(r.text);
    if (!reply) throw new AppError(502, 'AI_ERROR', 'The AI did not return a reply. Please try again.');
    return { reply };
  },

  /** Run a proposal the employee approved (possibly after editing it). */
  async apply(req: AuthRequest, t: Target & { proposal: unknown }) {
    assertRole(req);
    const p = cleanProposal(t.proposal) as Proposal | null;
    if (!p) throw new ValidationError('Nothing to apply');
    const { lead, customer } = await resolve(req, t);
    const actor = req.user!;
    const name = customer?.name ?? lead?.name ?? 'customer';

    if (p.type === 'followup') {
      if (!hasPerm(req, 'followups:create')) throw new ForbiddenError('You cannot create follow-ups');
      if (!p.date) throw new ValidationError('Choose a date for the follow-up (today or later)');
      const dueAt = new Date(`${p.date}T${p.time}:00+05:30`);
      const f = await prisma.followup.create({
        data: {
          organizationId: actor.organizationId, title: p.title, notes: p.notes || null, dueAt, status: 'PENDING',
          leadId: lead?.id ?? null, customerId: customer?.id ?? null,
          assignedToId: lead?.assignedToId ?? customer?.ownerId ?? actor.id, createdById: actor.id,
        },
      });
      await prisma.activity.create({
        data: { organizationId: actor.organizationId, type: 'ai_assistant', title: `Follow-up scheduled: ${p.title}`, body: `${p.date} ${p.time} · approved by ${actor.name}`, userId: actor.id, leadId: lead?.id ?? null, customerId: lead ? null : customer?.id ?? null },
      }).catch(() => undefined);
      await audit(req, 'ai.assistant.apply', { lead, customer }, { type: p.type, followupId: f.id });
      return { done: 'followup', id: f.id, message: `Follow-up created for ${name} on ${p.date} at ${p.time}` };
    }

    if (p.type === 'task') {
      if (!hasPerm(req, 'tasks:create')) throw new ForbiddenError('You cannot create tasks');
      const contact = [lead?.phone || customer?.phone].filter(Boolean).join('');
      const task = await taskService.create(req, {
        title: p.title,
        description: [p.description, `Customer: ${name}${contact ? ` (${contact})` : ''}`].filter(Boolean).join('\n'),
        priority: p.priority as any,
        dueAt: p.date ? new Date(`${p.date}T18:00:00+05:30`).toISOString() : undefined,
        customerId: customer?.id,
        assignedToId: actor.id,
      } as any);
      await audit(req, 'ai.assistant.apply', { lead, customer }, { type: p.type, taskId: (task as any)?.id });
      return { done: 'task', id: (task as any)?.id, message: `Task "${p.title}" created` };
    }

    // lead_update
    if (!lead) throw new ValidationError('Lead updates need a lead record');
    if (!hasPerm(req, 'leads:update')) throw new ForbiddenError('You cannot update leads');
    if (p.status && p.status !== lead.status) await leadService.changeStatus(req, lead.id, p.status as any, p.note || 'Updated with AI assistant');
    if (p.priority && p.priority !== lead.priority) await leadService.update(req, lead.id, { priority: p.priority as any });
    await audit(req, 'ai.assistant.apply', { lead, customer }, { type: p.type, status: p.status, priority: p.priority });
    return { done: 'lead_update', id: lead.id, message: `Lead updated${p.status ? ` to ${p.status.replace(/_/g, ' ').toLowerCase()}` : ''}${p.priority ? `, priority ${p.priority.toLowerCase()}` : ''}` };
  },
};
