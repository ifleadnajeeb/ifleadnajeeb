import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { getChatbotSettings } from '../chatbot/chatbot.service.js';
import { RuleInputSchema, TRIGGERS, LEAD_STATUSES, describeAction, describeConditions, triggerLabel, Action } from './automation.logic.js';
import { retryRun } from './automation.engine.js';

/** Automation Rules: Admin and GM. Rules run as the person who last saved them. */
const ROLES = ['ADMIN', 'BDM'];
function allowed(actor: AuthUser) {
  if (!ROLES.includes(actor.role)) throw new ForbiddenError('Automation Rules are for Admin and GM');
}
async function audit(actor: AuthUser, action: string, entityId: string, metadata: any) {
  await prisma.auditLog.create({ data: { userId: actor.id, action, entityType: 'automation_rule', entityId, metadata } }).catch(() => undefined);
}

/** Every user a rule names must be an active member who the saver may give work to. */
async function checkUsers(actor: AuthUser, actions: Action[]) {
  const ids = new Set<string>();
  for (const a of actions) {
    if (a.type === 'assign_lead') a.userIds.forEach((i) => ids.add(i));
    if ((a.type === 'create_task' || a.type === 'create_followup') && a.assignTo !== 'owner') ids.add(a.assignTo);
    if (a.type === 'notify' && !['owner', 'admins', 'gms'].includes(a.to)) ids.add(a.to);
  }
  if (!ids.size) return;
  const users = await prisma.user.findMany({ where: { id: { in: [...ids] }, organizationId: actor.organizationId, status: 'ACTIVE' }, select: { id: true, role: { select: { name: true } } } });
  if (users.length !== ids.size) throw new ValidationError('A person chosen in an action is not an active user');
  if (actor.role === 'BDM' && users.some((u) => ['ADMIN', 'CEO'].includes(u.role.name))) throw new ForbiddenError('A GM cannot give work to Admin or CEO');
}

function parse(body: unknown) {
  const r = RuleInputSchema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new ValidationError(i.message === 'Required' ? `${i.path.join(' ')} is required` : i.message);
  }
  return r.data;
}

async function shape(rules: any[]) {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rules.map((r) => r.updatedById))] } }, select: { id: true, name: true } });
  const ids = rules.map((r) => r.id);
  const counts = ids.length ? await prisma.automationRun.groupBy({ by: ['ruleId', 'status'], where: { ruleId: { in: ids } }, _count: { _all: true } }) : [];
  const last = ids.length ? await prisma.automationRun.findMany({ where: { ruleId: { in: ids }, status: { not: 'running' } }, distinct: ['ruleId'], orderBy: { createdAt: 'desc' }, select: { ruleId: true, status: true, createdAt: true, error: true } }) : [];
  return rules.map((r) => {
    const c = (st: string) => counts.find((x) => x.ruleId === r.id && x.status === st)?._count._all ?? 0;
    const l = last.find((x) => x.ruleId === r.id);
    return {
      id: r.id, name: r.name, trigger: r.trigger, triggerLabel: triggerLabel(r.trigger), triggerConfig: r.triggerConfig ?? {}, conditions: r.conditions ?? {}, actions: r.actions,
      conditionText: describeConditions(r.conditions ?? {}, r.triggerConfig ?? {}), actionText: (r.actions as Action[]).map(describeAction).join(' → '),
      enabled: r.enabled, runsAs: users.find((u) => u.id === r.updatedById)?.name ?? 'Unknown', createdAt: r.createdAt, updatedAt: r.updatedAt,
      lastRun: l ? { at: l.createdAt, status: l.status, error: l.error } : null,
      success: c('success'), failed: c('failed'), skipped: c('skipped'),
    };
  });
}

export const automationService = {
  async list(actor: AuthUser) {
    allowed(actor);
    const rules = await prisma.automationRule.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: 'desc' } });
    const [success, failed] = await Promise.all([
      prisma.automationRun.count({ where: { organizationId: actor.organizationId, status: 'success' } }),
      prisma.automationRun.count({ where: { organizationId: actor.organizationId, status: 'failed' } }),
    ]);
    return { stats: { total: rules.length, active: rules.filter((r) => r.enabled).length, success, failed }, rules: await shape(rules) };
  },

  async options(actor: AuthUser) {
    allowed(actor);
    const [users, settings, leadServices] = await Promise.all([
      prisma.user.findMany({ where: { organizationId: actor.organizationId, status: 'ACTIVE', role: { name: { in: ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'] as any } } }, select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      getChatbotSettings(actor.organizationId),
      prisma.lead.findMany({ where: { organizationId: actor.organizationId, service: { not: null } }, distinct: ['service'], select: { service: true }, take: 50 }),
    ]);
    const services = [...new Set([...(settings.services ?? []).map((s: any) => s.name), ...leadServices.flatMap((l) => l.service!.split(',').map((x) => x.trim()))].filter(Boolean))];
    return {
      triggers: TRIGGERS, statuses: LEAD_STATUSES, services,
      users: users.filter((u) => actor.role === 'ADMIN' || !['ADMIN', 'CEO'].includes(u.role.name)).map((u) => ({ id: u.id, name: u.name, role: u.role.name })),
    };
  },

  async create(actor: AuthUser, body: unknown) {
    allowed(actor);
    const r = parse(body);
    await checkUsers(actor, r.actions);
    const rule = await prisma.automationRule.create({
      data: { organizationId: actor.organizationId, name: r.name, trigger: r.trigger, triggerConfig: r.triggerConfig as any, conditions: r.conditions as any, actions: r.actions as any, enabled: r.enabled, createdById: actor.id, updatedById: actor.id },
    });
    await audit(actor, 'automation.create', rule.id, { name: r.name, trigger: r.trigger });
    return (await shape([rule]))[0];
  },

  async update(actor: AuthUser, id: string, body: unknown) {
    allowed(actor);
    const existing = await prisma.automationRule.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!existing) throw new NotFoundError('Rule not found');
    const r = parse(body);
    await checkUsers(actor, r.actions);
    const rule = await prisma.automationRule.update({
      where: { id },
      data: { name: r.name, trigger: r.trigger, triggerConfig: r.triggerConfig as any, conditions: r.conditions as any, actions: r.actions as any, enabled: r.enabled, updatedById: actor.id },
    });
    await audit(actor, 'automation.update', id, { name: r.name, trigger: r.trigger, enabled: r.enabled });
    return (await shape([rule]))[0];
  },

  async setEnabled(actor: AuthUser, id: string, enabled: boolean) {
    allowed(actor);
    const existing = await prisma.automationRule.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!existing) throw new NotFoundError('Rule not found');
    // Turning a rule on makes it run as the person who turned it on.
    const rule = await prisma.automationRule.update({ where: { id }, data: { enabled, ...(enabled ? { updatedById: actor.id } : {}) } });
    await audit(actor, enabled ? 'automation.enable' : 'automation.disable', id, { name: rule.name });
    return (await shape([rule]))[0];
  },

  async history(actor: AuthUser, q: { ruleId?: string; status?: string }) {
    allowed(actor);
    const runs = await prisma.automationRun.findMany({
      where: { organizationId: actor.organizationId, ...(q.ruleId ? { ruleId: q.ruleId } : {}), ...(q.status ? { status: q.status } : {}) },
      orderBy: { createdAt: 'desc' }, take: 200, include: { rule: { select: { name: true } } },
    });
    return runs.map((r) => ({
      id: r.id, ruleId: r.ruleId, ruleName: r.rule.name, trigger: r.trigger, triggerLabel: triggerLabel(r.trigger), label: r.label,
      leadId: r.leadId, customerId: r.customerId, status: r.status, steps: r.steps ?? [], error: r.error, attempts: r.attempts, createdAt: r.createdAt, finishedAt: r.finishedAt,
    }));
  },

  async retry(actor: AuthUser, runId: string) {
    allowed(actor);
    const run = await prisma.automationRun.findFirst({ where: { id: runId, organizationId: actor.organizationId }, select: { status: true } });
    if (!run) throw new NotFoundError('Run not found');
    if (run.status !== 'failed') throw new AppError(409, 'NOT_FAILED', 'Only failed runs can be retried');
    const done = await retryRun(actor.organizationId, runId);
    if (!done) throw new AppError(409, 'ALREADY_RETRYING', 'This run is already being retried');
    await audit(actor, 'automation.retry', runId, {});
    return (await this.history(actor, {})).find((r) => r.id === runId);
  },
};
