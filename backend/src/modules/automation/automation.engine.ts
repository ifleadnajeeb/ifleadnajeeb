import { AsyncLocalStorage } from 'node:async_hooks';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { AuthRequest, AuthUser } from '../../middleware/auth.middleware.js';
import { EXTRA_PERMISSIONS } from '../../middleware/auth.middleware.js';
import {
  Action, Conditions, Facts, Step, TriggerKey, checkConditions, fill, pickAssignee, runStatus, stepsToRetry,
  LEAD_ONLY_ACTIONS, triggerLabel,
} from './automation.logic.js';

/**
 * Runs automation rules. Every trigger calls emit() after the CRM change is saved. Each rule runs
 * at most once per event (unique ruleId + dedupeKey in AutomationRun), and changes made by an
 * automation do not trigger further automations, so rules cannot loop.
 */

export interface TriggerEvent {
  organizationId: string;
  trigger: TriggerKey;
  key: string;                 // unique per real event, e.g. lead id, `${leadId}:${toStatus}:${time}`
  leadId?: string | null;
  customerId?: string | null;
  conversationId?: string | null;
  toStatus?: string;
  paymentStatus?: 'paid' | 'pending' | 'failed';
  label?: string;
}

const inAutomation = new AsyncLocalStorage<boolean>();
const CLOSED = ['WON', 'LOST', 'COMPLETED'];

/** Fire-and-forget: never slows down or breaks the CRM action that raised it. */
export function emit(ev: TriggerEvent) {
  if (inAutomation.getStore()) return; // an automation's own change: do not chain
  setImmediate(() => { void handle(ev).catch((e) => console.error('[automation] emit failed', ev.trigger, e)); });
}

async function handle(ev: TriggerEvent) {
  const rules = await prisma.automationRule.findMany({ where: { organizationId: ev.organizationId, trigger: ev.trigger, enabled: true } });
  for (const rule of rules) {
    const cfg: any = rule.triggerConfig ?? {};
    if (ev.trigger === 'lead_status_changed' && cfg.toStatuses?.length && !cfg.toStatuses.includes(ev.toStatus)) continue;
    await runRule(rule, ev);
  }
}

/* ───────────── facts ───────────── */

async function loadContext(ev: { organizationId: string; leadId?: string | null; customerId?: string | null; conversationId?: string | null; paymentStatus?: Facts['paymentStatus'] }) {
  // A customer-only event (payment, appointment) uses the customer's most recent lead for its phone and chat.
  const lead = ev.leadId ? await prisma.lead.findFirst({ where: { id: ev.leadId, organizationId: ev.organizationId } })
    : ev.customerId ? await prisma.lead.findFirst({ where: { customerId: ev.customerId, organizationId: ev.organizationId }, orderBy: { updatedAt: 'desc' } }) : null;
  const customerId = ev.customerId ?? lead?.customerId ?? null;
  const customer = customerId ? await prisma.customer.findFirst({ where: { id: customerId, organizationId: ev.organizationId } }) : null;
  let conv = ev.conversationId ? await prisma.waConversation.findFirst({ where: { id: ev.conversationId, organizationId: ev.organizationId } }) : null;
  if (!conv && (lead || customer)) conv = await prisma.waConversation.findFirst({ where: { organizationId: ev.organizationId, OR: [lead ? { leadId: lead.id } : {}, customer ? { customerId: customer.id } : {}].filter((x) => Object.keys(x).length) }, orderBy: { lastMessageAt: 'desc' } });
  const ownerId = lead?.assignedToId ?? customer?.ownerId ?? conv?.assignedToId ?? null;
  const owner = ownerId ? await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true, status: true } }) : null;
  const [lastMsg, lastAct, payment, consentAct] = await Promise.all([
    conv ? prisma.waMessage.findFirst({ where: { conversationId: conv.id, direction: { in: ['IN', 'OUT'] }, NOT: { direction: 'OUT', status: 'failed' } }, orderBy: { createdAt: 'desc' }, select: { direction: true, createdAt: true } }) : null,
    lead || customer ? prisma.activity.findFirst({ where: { organizationId: ev.organizationId, OR: [lead ? { leadId: lead.id } : {}, customer ? { customerId: customer.id } : {}].filter((x) => Object.keys(x).length) }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }) : null,
    customer && !ev.paymentStatus ? prisma.payment.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: 'desc' }, select: { status: true } }) : null,
    lead ? prisma.activity.findFirst({ where: { leadId: lead.id, type: 'website.enquiry' }, orderBy: { createdAt: 'desc' }, select: { metadata: true } }) : null,
  ]);
  const times = [lead?.updatedAt, customer?.updatedAt, lastMsg?.createdAt, lastAct?.createdAt].filter(Boolean) as Date[];
  const facts: Facts = {
    service: lead?.service ?? conv?.serviceInterest ?? customer?.serviceType ?? null,
    leadStatus: lead?.status ?? null,
    ownerActive: owner ? owner.status === 'ACTIVE' : null,
    lastMessageDirection: (lastMsg?.direction as any) ?? null,
    lastInteractionAt: times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null,
    paymentStatus: ev.paymentStatus ?? (payment ? (payment.status === 'PAID' ? 'paid' : payment.status === 'FAILED' ? 'failed' : payment.status === 'PENDING' ? 'pending' : null) : null),
    optedOut: Boolean(conv?.optedOut),
    formConsent: Boolean((consentAct?.metadata as any)?.consent),
  };
  const vars = { name: lead?.name ?? customer?.name ?? conv?.name ?? '', phone: lead?.phone ?? customer?.phone ?? (conv ? '+' + conv.phone : ''), service: facts.service ?? '', status: (lead?.status ?? '').toLowerCase().replace(/_/g, ' '), owner: owner?.name ?? '' };
  return { lead, customer, conv, owner, facts, vars };
}
type Ctx = Awaited<ReturnType<typeof loadContext>>;

/* ───────────── acting as the rule owner ───────────── */

async function actorRequest(userId: string): Promise<AuthRequest> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
  if (!user || user.status !== 'ACTIVE') throw new Error('The person who saved this rule is no longer active. Open the rule and save it again.');
  if (!['ADMIN', 'BDM'].includes(user.role.name)) throw new Error('Rules run as the Admin or GM who saved them; this person is no longer Admin or GM.');
  const actor: AuthUser = {
    id: user.id, email: user.email, name: user.name, role: user.role.name, roleLevel: user.role.level, organizationId: user.organizationId,
    teamId: user.teamId ?? undefined, managerId: user.managerId ?? undefined,
    permissions: new Set([...user.role.permissions.map((rp) => rp.permission.key), ...(EXTRA_PERMISSIONS[user.role.name] ?? [])]),
  };
  return { user: actor, headers: {}, ip: 'automation', get: () => undefined, query: {}, params: {}, body: {} } as unknown as AuthRequest;
}
const can = (req: AuthRequest, p: string) => req.user!.role === 'ADMIN' || req.user!.permissions.has(p);

async function resolveUser(to: string, ctx: Ctx, organizationId: string): Promise<string | null> {
  if (to === 'owner') return ctx.owner?.status === 'ACTIVE' ? ctx.owner.id : null;
  const u = await prisma.user.findFirst({ where: { id: to, organizationId, status: 'ACTIVE' }, select: { id: true } });
  return u?.id ?? null;
}
async function roleUsers(organizationId: string, roles: string[]) {
  return (await prisma.user.findMany({ where: { organizationId, status: 'ACTIVE', role: { name: { in: roles as any } } }, select: { id: true } })).map((u) => u.id);
}
/** A date `days` from today (India time) at `time`; never in the past (then 15 minutes from now). */
const ist = (days: number, time = '18:00') => {
  const d = new Date(Date.now() + 5.5 * 3600e3 + days * 86400e3).toISOString().slice(0, 10);
  const at = new Date(`${d}T${time}:00+05:30`);
  return at.getTime() < Date.now() ? new Date(Date.now() + 15 * 60e3) : at;
};

let templateCache: { at: number; names: Set<string> } | null = null;
async function approvedTemplates(): Promise<Set<string> | null> {
  if (!env.WHATSAPP_BUSINESS_ACCOUNT_ID || !env.WHATSAPP_TOKEN) return null;
  if (templateCache && Date.now() - templateCache.at < 10 * 60e3) return templateCache.names;
  const res = await fetch(`${env.WHATSAPP_API_BASE.replace(/\/$/, '')}/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates?fields=name,status,language&limit=200`, { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  const data: any = res?.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(data?.data)) return null;
  templateCache = { at: Date.now(), names: new Set(data.data.filter((t: any) => t.status === 'APPROVED').map((t: any) => `${t.name}|${t.language}`)) };
  return templateCache.names;
}

/** Do one action. Returns a message for the history, or throws. 'skip' means it did not apply. */
async function doAction(a: Action, req: AuthRequest, ctx: Ctx, organizationId: string, ruleName: string): Promise<{ skip?: boolean; message: string }> {
  const { leadService } = await import('../leads/lead.service.js');
  const { taskService } = await import('../tasks/task.service.js');
  const { inboxService } = await import('../inbox/inbox.service.js');
  const actor = req.user!;
  const v = ctx.vars;
  if (LEAD_ONLY_ACTIONS.includes(a.type) && !ctx.lead) return { skip: true, message: 'No lead for this event' };

  switch (a.type) {
    case 'assign_lead': {
      const lead = ctx.lead!;
      const people = await prisma.user.findMany({ where: { id: { in: a.userIds }, organizationId }, select: { id: true, status: true } });
      const counts = await prisma.lead.groupBy({ by: ['assignedToId'], where: { organizationId, assignedToId: { in: a.userIds }, status: { notIn: CLOSED as any } }, _count: { _all: true } });
      const to = pickAssignee(a.userIds.map((id) => ({ id, active: people.find((p) => p.id === id)?.status === 'ACTIVE', openLeads: counts.find((c) => c.assignedToId === id)?._count._all ?? 0 })));
      if (!to) throw new Error('None of the chosen people is active');
      if (to === lead.assignedToId) return { skip: true, message: 'Already assigned to that person' };
      await leadService.assign(req, lead.id, to);
      if (ctx.conv && ctx.conv.assignedToId !== to) await inboxService.assign(actor, ctx.conv.id, to, `Automation: ${ruleName}`).catch(() => undefined);
      const name = (await prisma.user.findUnique({ where: { id: to }, select: { name: true } }))?.name;
      return { message: `Lead assigned to ${name}` };
    }
    case 'create_task': {
      if (!can(req, 'tasks:create')) throw new Error('The rule owner cannot create tasks');
      const assignee = (await resolveUser(a.assignTo, ctx, organizationId)) ?? actor.id;
      const desc = [a.description && fill(a.description, v), v.name && `Customer: ${v.name}${v.phone ? ` (${v.phone})` : ''}`, `Created by automation "${ruleName}"`].filter(Boolean).join('\n');
      const task: any = await taskService.create(req, { title: fill(a.title, v).slice(0, 200), description: desc, priority: a.priority, dueAt: ist(a.dueInDays).toISOString(), customerId: ctx.customer?.id, assignedToId: assignee } as any);
      return { message: `Task "${task?.title ?? a.title}" created` };
    }
    case 'create_followup': {
      if (!can(req, 'followups:create')) throw new Error('The rule owner cannot create follow-ups');
      if (!ctx.lead && !ctx.customer) return { skip: true, message: 'No lead or customer for this event' };
      const assignee = (await resolveUser(a.assignTo, ctx, organizationId)) ?? actor.id;
      const dueAt = ist(a.dueInDays, a.time);
      await prisma.followup.create({ data: { organizationId, title: fill(a.title, v).slice(0, 200), notes: a.notes ? fill(a.notes, v) : `Created by automation "${ruleName}"`, dueAt, status: 'PENDING', leadId: ctx.lead?.id ?? null, customerId: ctx.customer?.id ?? null, assignedToId: assignee, createdById: actor.id } });
      return { message: `Follow-up created for ${dueAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` };
    }
    case 'notify':
    case 'notify_admin': {
      const to = a.type === 'notify_admin' ? 'admins' : a.to;
      const ids = to === 'admins' ? await roleUsers(organizationId, ['ADMIN']) : to === 'gms' ? await roleUsers(organizationId, ['BDM']) : [await resolveUser(to, ctx, organizationId)].filter(Boolean) as string[];
      if (!ids.length) return { skip: true, message: to === 'owner' ? 'No active owner to notify' : 'Nobody to notify' };
      await prisma.notification.createMany({ data: ids.map((userId) => ({ organizationId, userId, type: 'automation', title: fill(a.title, v).slice(0, 200), body: a.body ? fill(a.body, v).slice(0, 500) : null, data: { leadId: ctx.lead?.id ?? null, customerId: ctx.customer?.id ?? null, conversationId: ctx.conv?.id ?? null } as any })) });
      return { message: `Notified ${ids.length} ${ids.length === 1 ? 'person' : 'people'}` };
    }
    case 'send_template': {
      // Consent is always required for template messages, whatever the rule says.
      if (ctx.conv?.optedOut) return { skip: true, message: 'Not sent: the customer sent STOP' };
      if (!ctx.conv && !ctx.lead?.phone) return { skip: true, message: ctx.customer?.phone ? 'The customer has no lead or WhatsApp chat yet' : 'No WhatsApp number' };
      const approved = await approvedTemplates();
      if (approved && !approved.has(`${a.name}|${a.language}`)) throw new Error(`Template "${a.name}" (${a.language}) is not approved by Meta`);
      const convId = ctx.conv?.id ?? (await inboxService.startForLead(actor, ctx.lead!.id)).id;
      await inboxService.sendTemplate(actor, convId, { name: a.name, language: a.language, params: a.params.map((p) => fill(p, v)) }, { automated: true });
      return { message: `WhatsApp template "${a.name}" sent` };
    }
    case 'update_lead': {
      if (!can(req, 'leads:update')) throw new Error('The rule owner cannot update leads');
      const lead = ctx.lead!;
      const done: string[] = [];
      if (a.status && a.status !== lead.status) { await leadService.changeStatus(req, lead.id, a.status as any, `Automation: ${ruleName}`); done.push(`status ${a.status.toLowerCase().replace(/_/g, ' ')}`); }
      if (a.priority && a.priority !== lead.priority) { await leadService.update(req, lead.id, { priority: a.priority as any } as any); done.push(`priority ${a.priority.toLowerCase()}`); }
      return done.length ? { message: `Lead updated: ${done.join(', ')}` } : { skip: true, message: 'Lead already had these values' };
    }
  }
}

async function runSteps(rule: { id: string; name: string; updatedById: string; actions: any }, ctx: Ctx, organizationId: string, only: number[] | null, previous: Step[]) {
  const actions = (rule.actions as Action[]) ?? [];
  const steps: Step[] = previous.length ? previous.map((s) => ({ ...s })) : [];
  let req: AuthRequest | null = null; let actorError: string | null = null;
  try { req = await actorRequest(rule.updatedById); } catch (e: any) { actorError = e.message; }
  for (let i = 0; i < actions.length; i++) {
    if (only && !only.includes(i)) continue;
    const at = new Date().toISOString();
    let step: Step;
    if (!req) step = { i, type: actions[i].type, status: 'failed', message: actorError!, at };
    else {
      try {
        const r = await inAutomation.run(true, () => doAction(actions[i], req!, ctx, organizationId, rule.name));
        step = { i, type: actions[i].type, status: r.skip ? 'skipped' : 'done', message: r.message, at };
      } catch (e: any) {
        step = { i, type: actions[i].type, status: 'failed', message: String(e?.message ?? 'failed').slice(0, 300), at };
      }
    }
    const k = steps.findIndex((s) => s.i === i);
    if (k >= 0) steps[k] = step; else steps.push(step);
  }
  steps.sort((a, b) => a.i - b.i);
  return steps;
}

export async function runRule(rule: any, ev: TriggerEvent) {
  // Cheap check first (scheduled scans meet the same events again); the unique index still guards races.
  const seen = await prisma.automationRun.findUnique({ where: { ruleId_dedupeKey: { ruleId: rule.id, dedupeKey: ev.key } }, select: { id: true } });
  if (seen) return null;
  let run;
  try {
    run = await prisma.automationRun.create({
      data: { organizationId: ev.organizationId, ruleId: rule.id, trigger: ev.trigger, dedupeKey: ev.key, leadId: ev.leadId ?? null, customerId: ev.customerId ?? null, label: ev.label ?? null, status: 'running' },
    });
  } catch (e: any) {
    if (e?.code === 'P2002') return null; // this rule already handled this event
    throw e;
  }
  try {
    const ctx = await loadContext(ev);
    if (!run.leadId && ctx.lead) run.leadId = ctx.lead.id;
    const label = ev.label ?? ctx.vars.name ?? null;
    const check = checkConditions((rule.conditions ?? {}) as Conditions, ctx.facts);
    if (!check.ok) {
      await prisma.automationRun.update({ where: { id: run.id }, data: { status: 'skipped', error: `Conditions not met: ${(check as { reason: string }).reason}`, finishedAt: new Date(), label, leadId: run.leadId, customerId: ctx.customer?.id ?? run.customerId } });
      return run.id;
    }
    const steps = await runSteps(rule, ctx, ev.organizationId, null, []);
    const status = runStatus(steps);
    await prisma.automationRun.update({ where: { id: run.id }, data: { status, steps: steps as any, error: steps.find((s) => s.status === 'failed')?.message ?? null, finishedAt: new Date(), label, leadId: run.leadId, customerId: ctx.customer?.id ?? run.customerId } });
    await prisma.automationRule.update({ where: { id: rule.id }, data: { lastRunAt: new Date() } });
  } catch (e: any) {
    await prisma.automationRun.update({ where: { id: run.id }, data: { status: 'failed', error: String(e?.message ?? 'failed').slice(0, 300), finishedAt: new Date() } }).catch(() => undefined);
  }
  return run.id;
}

/**
 * Retry only the failed steps of a failed run; steps already done are never repeated.
 * The run row is claimed first (status failed → running) so two clicks cannot retry it twice.
 */
export async function retryRun(organizationId: string, runId: string) {
  const claimed = await prisma.automationRun.updateMany({ where: { id: runId, organizationId, status: 'failed' }, data: { status: 'running', attempts: { increment: 1 } } });
  if (!claimed.count) return null;
  const run = await prisma.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { rule: true } });
  const previous = (run.steps as unknown as Step[]) ?? [];
  try {
    const ctx = await loadContext({ organizationId, leadId: run.leadId, customerId: run.customerId });
    const only = previous.length ? stepsToRetry(previous) : null; // no steps = it failed before acting: run all
    const steps = await runSteps(run.rule, ctx, organizationId, only, previous);
    const status = runStatus(steps);
    await prisma.automationRun.update({ where: { id: runId }, data: { status, steps: steps as any, error: steps.find((s) => s.status === 'failed')?.message ?? null, finishedAt: new Date() } });
  } catch (e: any) {
    await prisma.automationRun.update({ where: { id: runId }, data: { status: 'failed', error: String(e?.message ?? 'failed').slice(0, 300), finishedAt: new Date() } });
  }
  return runId;
}

/* ───────────── scheduled triggers ───────────── */

/**
 * Follow-up due and Customer inactive are checked every few minutes. Both act only on things that
 * happen after the rule was created, so turning on a rule never floods old records.
 */
export async function scanScheduled(now = new Date()) {
  const rules = await prisma.automationRule.findMany({ where: { enabled: true, trigger: { in: ['followup_due', 'customer_inactive'] } } });
  for (const rule of rules) {
    try {
      if (rule.trigger === 'followup_due') {
        const due = await prisma.followup.findMany({
          where: { organizationId: rule.organizationId, status: 'PENDING', dueAt: { lte: now, gt: new Date(Math.max(rule.createdAt.getTime(), now.getTime() - 6 * 3600e3)) } },
          select: { id: true, dueAt: true, leadId: true, customerId: true, title: true }, take: 100, orderBy: { dueAt: 'asc' },
        });
        for (const f of due) await runRule(rule, { organizationId: rule.organizationId, trigger: 'followup_due', key: `${f.id}:${f.dueAt.toISOString()}`, leadId: f.leadId, customerId: f.customerId, label: f.title });
      } else {
        const days = Number((rule.triggerConfig as any)?.days ?? 0);
        if (!days) continue;
        const cutoff = new Date(now.getTime() - days * 86400e3);
        const since = new Date(rule.createdAt.getTime() - days * 86400e3); // became inactive after the rule was created
        const leads = await prisma.lead.findMany({
          where: { organizationId: rule.organizationId, status: { notIn: CLOSED as any }, updatedAt: { lte: cutoff, gt: since } },
          select: { id: true, updatedAt: true, name: true }, take: 300, orderBy: { updatedAt: 'asc' },
        });
        let ran = 0;
        for (const l of leads) {
          if (ran >= 50) break; // at most 50 per check
          const ctx = await loadContext({ organizationId: rule.organizationId, leadId: l.id });
          const last = ctx.facts.lastInteractionAt ?? l.updatedAt;
          if (last > cutoff || last <= since) continue;
          const id = await runRule(rule, { organizationId: rule.organizationId, trigger: 'customer_inactive', key: `${l.id}:${last.toISOString()}`, leadId: l.id, label: l.name });
          if (id) ran++;
        }
      }
    } catch (e) {
      console.error('[automation] scan failed for rule', rule.id, e);
    }
  }
}

let timer: NodeJS.Timeout | null = null;
export function startAutomationWorker(intervalMs = Number(process.env.AUTOMATION_SCAN_MS ?? 5 * 60e3)) {
  if (timer) return;
  timer = setInterval(() => { void scanScheduled().catch((e) => console.error('[automation] scan failed', e)); }, intervalMs);
  setTimeout(() => { void scanScheduled().catch(() => undefined); }, 30e3);
}

export { triggerLabel };
