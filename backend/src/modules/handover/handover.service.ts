import { emit as automationEmit } from '../automation/automation.engine.js';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';
import {
  ACTIVE_APPOINTMENT_STATUSES, CLOSED_LEAD_STATUSES, OPEN_TASK_STATUSES, VIEW_MEMORY_ROLES,
  canTransfer, transferProblem, startOfToday, TransferOptions,
} from './handover.logic.js';

/**
 * Employee handover and central customer memory.
 * Nothing is ever deleted here: records only change owner, and every move is written to the
 * history (Activity "assignment.transfer" rows on leads/customers, WaAssignment rows on chats,
 * and one AuditLog row per batch).
 */
const HISTORY_TYPE = 'assignment.transfer';

async function loadUser(actor: AuthUser, id: string) {
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, status: true, organizationId: true, role: { select: { name: true } } } });
  if (!u || u.organizationId !== actor.organizationId) throw new NotFoundError('Employee not found');
  return { id: u.id, name: u.name, status: u.status, role: u.role?.name ?? '' };
}

function assertCanTransfer(actor: AuthUser, fromRole: string) {
  if (!canTransfer(actor.role, fromRole)) {
    throw new ForbiddenError(actor.role === 'BDM' ? `GM cannot transfer work from a ${fromRole} user` : 'Only Admin or GM can transfer work');
  }
}

/** Where-clauses for everything an employee currently holds. */
function holdings(orgId: string, userId: string, leadScope: 'all' | 'open' | 'none') {
  const today = startOfToday();
  return {
    leads: leadScope === 'none' ? null : {
      organizationId: orgId, assignedToId: userId,
      ...(leadScope === 'open' ? { status: { notIn: [...CLOSED_LEAD_STATUSES] as any } } : {}),
    },
    customers: { organizationId: orgId, ownerId: userId },
    chats: { organizationId: orgId, assignedToId: userId },
    followups: { organizationId: orgId, assignedToId: userId, status: 'PENDING' as const },
    tasks: { organizationId: orgId, assignedToId: userId, status: { in: [...OPEN_TASK_STATUSES] as any }, isPrivate: false },
    appointments: { organizationId: orgId, assignedToId: userId, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] as any }, startAt: { gte: today } },
  };
}

export const handoverService = {
  /** What an employee holds right now, to show before a transfer. */
  async summary(actor: AuthUser, userId: string) {
    const from = await loadUser(actor, userId);
    assertCanTransfer(actor, from.role);
    const all = holdings(actor.organizationId, userId, 'all');
    const open = holdings(actor.organizationId, userId, 'open');
    const [leadsAll, leadsOpen, customers, chats, followups, tasks, appointments, privateTasks] = await Promise.all([
      prisma.lead.count({ where: all.leads! }),
      prisma.lead.count({ where: open.leads! }),
      prisma.customer.count({ where: all.customers }),
      prisma.waConversation.count({ where: all.chats }),
      prisma.followup.count({ where: all.followups }),
      prisma.task.count({ where: all.tasks }),
      prisma.appointment.count({ where: all.appointments }),
      prisma.task.count({ where: { organizationId: actor.organizationId, assignedToId: userId, isPrivate: true, status: { in: [...OPEN_TASK_STATUSES] as any } } }),
    ]);
    return { employee: from, counts: { leadsAll, leadsOpen, customers, chats, followups, tasks, appointments, privateTasks } };
  },

  /** Move everything (or the chosen parts) from one employee to another, then optionally deactivate. */
  async transferAll(actor: AuthUser, input: { fromUserId: string; toUserId: string; reason?: string } & TransferOptions) {
    const from = await loadUser(actor, input.fromUserId);
    assertCanTransfer(actor, from.role);
    const to = await prisma.user.findUnique({ where: { id: input.toUserId }, select: { id: true, name: true, status: true, organizationId: true } });
    const problem = transferProblem({
      fromUserId: from.id, toUserId: input.toUserId, fromActive: from.status === 'ACTIVE',
      toActive: to?.status === 'ACTIVE', toExists: !!to, sameOrg: to?.organizationId === actor.organizationId,
    });
    if (problem) throw new ValidationError(problem);
    if (input.deactivate && from.id === actor.id) throw new ValidationError('You cannot deactivate yourself');

    const w = holdings(actor.organizationId, from.id, input.leads);
    const batchId = randomUUID();
    const reason = input.reason?.trim() || null;
    const meta = { batchId, fromUserId: from.id, fromName: from.name, toUserId: to!.id, toName: to!.name, reason };

    const result = await prisma.$transaction(async (tx) => {
      const leadIds = w.leads ? (await tx.lead.findMany({ where: w.leads, select: { id: true } })).map((x) => x.id) : [];
      const customerIds = input.customers ? (await tx.customer.findMany({ where: w.customers, select: { id: true } })).map((x) => x.id) : [];
      const chatIds = input.chats ? (await tx.waConversation.findMany({ where: w.chats, select: { id: true } })).map((x) => x.id) : [];

      if (leadIds.length) await tx.lead.updateMany({ where: { id: { in: leadIds } }, data: { assignedToId: to!.id } });
      if (customerIds.length) await tx.customer.updateMany({ where: { id: { in: customerIds } }, data: { ownerId: to!.id } });
      if (chatIds.length) {
        await tx.waConversation.updateMany({ where: { id: { in: chatIds } }, data: { assignedToId: to!.id } });
        await tx.waAssignment.createMany({ data: chatIds.map((conversationId) => ({ conversationId, fromUserId: from.id, toUserId: to!.id, byUserId: actor.id, reason: reason || 'Employee handover' })) });
      }
      const followups = input.followups ? (await tx.followup.updateMany({ where: w.followups, data: { assignedToId: to!.id } })).count : 0;
      const tasks = input.tasks ? (await tx.task.updateMany({ where: w.tasks, data: { assignedToId: to!.id } })).count : 0;
      const appointments = input.appointments ? (await tx.appointment.updateMany({ where: w.appointments, data: { assignedToId: to!.id } })).count : 0;

      const title = `Transferred from ${from.name} to ${to!.name}`;
      if (leadIds.length || customerIds.length) {
        await tx.activity.createMany({
          data: [
            ...leadIds.map((leadId) => ({ organizationId: actor.organizationId, type: HISTORY_TYPE, title, body: reason, metadata: meta, userId: actor.id, leadId })),
            ...customerIds.map((customerId) => ({ organizationId: actor.organizationId, type: HISTORY_TYPE, title, body: reason, metadata: meta, userId: actor.id, customerId })),
          ],
        });
      }
      let deactivated = false;
      if (input.deactivate && from.status === 'ACTIVE') {
        await tx.user.update({ where: { id: from.id }, data: { status: 'INACTIVE' } });
        await tx.session.updateMany({ where: { userId: from.id, revokedAt: null }, data: { revokedAt: new Date() } });
        deactivated = true;
      }
      const counts = { leads: leadIds.length, customers: customerIds.length, chats: chatIds.length, followups, tasks, appointments };
      await tx.auditLog.create({ data: { userId: actor.id, action: 'handover.transfer_all', entityType: 'user', entityId: from.id, metadata: { ...meta, counts, deactivated } } });
      return { counts, deactivated, leadIds, customerIds };
    }, { timeout: 30000 });

    if (result.counts.leads + result.counts.customers + result.counts.chats + result.counts.followups + result.counts.tasks + result.counts.appointments > 0) {
      await prisma.notification.create({
        data: {
          organizationId: actor.organizationId, userId: to!.id, type: 'handover',
          title: `Work from ${from.name} is now yours`,
          body: `${actor.name} moved ${result.counts.leads} leads, ${result.counts.customers} accounts, ${result.counts.chats} chats, ${result.counts.followups} follow-ups, ${result.counts.tasks} tasks and ${result.counts.appointments} appointments to you.`,
          data: { batchId },
        },
      }).catch(() => undefined);
    }
    const { leadIds: movedLeads, customerIds: movedCustomers, ...summary } = result;
    for (const leadId of movedLeads) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `transfer:${batchId}:lead:${leadId}`, leadId });
    for (const customerId of movedCustomers) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `transfer:${batchId}:customer:${customerId}`, customerId });
    return { ...summary, from: { id: from.id, name: from.name }, to: { id: to!.id, name: to!.name }, batchId };
  },

  /** Move one customer (lead and/or account) and, optionally, its open follow-ups, tasks, appointments and chats. */
  async transferRecord(actor: AuthUser, input: { leadId?: string; customerId?: string; toUserId: string; moveRelated: boolean; reason?: string }) {
    if (!['ADMIN', 'BDM'].includes(actor.role)) throw new ForbiddenError('Only Admin or GM can transfer customers');
    const to = await prisma.user.findFirst({ where: { id: input.toUserId, organizationId: actor.organizationId, status: 'ACTIVE' }, select: { id: true, name: true } });
    if (!to) throw new ValidationError('Choose an active employee');
    const lead = input.leadId ? await prisma.lead.findFirst({ where: { id: input.leadId, organizationId: actor.organizationId } }) : null;
    const customerId = input.customerId ?? lead?.customerId ?? null;
    const customer = customerId ? await prisma.customer.findFirst({ where: { id: customerId, organizationId: actor.organizationId } }) : null;
    if (!lead && !customer) throw new NotFoundError('Customer not found');

    const leads = customer
      ? await prisma.lead.findMany({ where: { organizationId: actor.organizationId, OR: [{ customerId: customer.id }, ...(lead ? [{ id: lead.id }] : [])] }, select: { id: true, assignedToId: true } })
      : [{ id: lead!.id, assignedToId: lead!.assignedToId }];
    const leadIds = leads.map((l) => l.id);
    const previousOwners = [...new Set([...leads.map((l) => l.assignedToId), customer?.ownerId].filter(Boolean) as string[])].filter((id) => id !== to.id);
    for (const id of previousOwners) {
      const u = await prisma.user.findUnique({ where: { id }, select: { role: { select: { name: true } } } });
      if (u) assertCanTransfer(actor, u.role?.name ?? '');
    }
    const prevNames = previousOwners.length
      ? (await prisma.user.findMany({ where: { id: { in: previousOwners } }, select: { name: true } })).map((u) => u.name).join(', ')
      : 'Unassigned';
    const reason = input.reason?.trim() || null;
    const meta = { fromUserIds: previousOwners, fromName: prevNames, toUserId: to.id, toName: to.name, reason };
    const relatedWhere = (extra: any) => ({
      organizationId: actor.organizationId,
      OR: [{ leadId: { in: leadIds } }, ...(customer ? [{ customerId: customer.id }] : [])],
      ...extra,
    });
    const fromOld = previousOwners.length ? { OR: [{ assignedToId: { in: previousOwners } }, { assignedToId: null }] } : { assignedToId: null };

    const counts = await prisma.$transaction(async (tx) => {
      await tx.lead.updateMany({ where: { id: { in: leadIds } }, data: { assignedToId: to.id } });
      if (customer) await tx.customer.update({ where: { id: customer.id }, data: { ownerId: to.id } });
      let followups = 0, tasks = 0, appointments = 0, chats = 0;
      if (input.moveRelated) {
        followups = (await tx.followup.updateMany({ where: { AND: [relatedWhere({ status: 'PENDING' }), fromOld] }, data: { assignedToId: to.id } })).count;
        appointments = (await tx.appointment.updateMany({
          where: { AND: [relatedWhere({ status: { in: [...ACTIVE_APPOINTMENT_STATUSES] as any }, startAt: { gte: startOfToday() } }), fromOld] }, data: { assignedToId: to.id },
        })).count;
        if (customer) {
          tasks = (await tx.task.updateMany({
            where: { AND: [{ organizationId: actor.organizationId, customerId: customer.id, status: { in: [...OPEN_TASK_STATUSES] as any }, isPrivate: false }, fromOld] }, data: { assignedToId: to.id },
          })).count;
        }
        const convs = await tx.waConversation.findMany({ where: relatedWhere({}), select: { id: true, assignedToId: true } });
        const move = convs.filter((c) => c.assignedToId !== to.id);
        if (move.length) {
          await tx.waConversation.updateMany({ where: { id: { in: move.map((c) => c.id) } }, data: { assignedToId: to.id } });
          await tx.waAssignment.createMany({ data: move.map((c) => ({ conversationId: c.id, fromUserId: c.assignedToId, toUserId: to.id, byUserId: actor.id, reason: reason || 'Customer transferred' })) });
        }
        chats = move.length;
      }
      const title = `Transferred from ${prevNames} to ${to.name}`;
      await tx.activity.createMany({
        data: [
          ...leadIds.map((leadId) => ({ organizationId: actor.organizationId, type: HISTORY_TYPE, title, body: reason, metadata: meta, userId: actor.id, leadId })),
          ...(customer ? [{ organizationId: actor.organizationId, type: HISTORY_TYPE, title, body: reason, metadata: meta, userId: actor.id, customerId: customer.id }] : []),
        ],
      });
      const c = { leads: leadIds.length, customers: customer ? 1 : 0, followups, tasks, appointments, chats };
      await tx.auditLog.create({ data: { userId: actor.id, action: 'handover.transfer_record', entityType: customer ? 'customer' : 'lead', entityId: customer?.id ?? lead!.id, metadata: { ...meta, counts: c } } });
      return c;
    });
    if (to.id !== actor.id) {
      await prisma.notification.create({
        data: { organizationId: actor.organizationId, userId: to.id, type: 'handover', title: `${customer?.name || lead?.name} is now your customer`, body: `${actor.name} transferred this customer to you.`, data: { leadId: lead?.id ?? null, customerId: customer?.id ?? null } },
      }).catch(() => undefined);
    }
    const stamp = Date.now();
    for (const leadId of leadIds) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `transfer:${stamp}:lead:${leadId}`, leadId });
    if (customer && !leadIds.length) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `transfer:${stamp}:customer:${customer.id}`, customerId: customer.id });
    return { counts, to };
  },

  /** Everything the company knows about one customer, independent of who handles them. */
  async memory(actor: AuthUser, q: { leadId?: string; customerId?: string }, opts: { internal?: boolean; leadOnly?: boolean } = {}) {
    // internal: called by the Personal AI Assistant after it has checked the employee's own lead/account scope.
    // leadOnly: the employee may see this lead but not the whole account, so the account's other leads stay hidden.
    if (!opts.internal && !VIEW_MEMORY_ROLES.includes(actor.role)) throw new ForbiddenError('Customer memory is for Admin and GM');
    const org = actor.organizationId;
    const lead = q.leadId ? await prisma.lead.findFirst({ where: { id: q.leadId, organizationId: org } }) : null;
    const customerId = opts.leadOnly ? null : (q.customerId ?? lead?.customerId ?? null);
    const customer = customerId ? await prisma.customer.findFirst({ where: { id: customerId, organizationId: org } }) : null;
    if (!lead && !customer) throw new NotFoundError('Customer not found');
    const leads = customer
      ? await prisma.lead.findMany({ where: { organizationId: org, OR: [{ customerId: customer.id }, ...(lead ? [{ id: lead.id }] : [])] }, orderBy: { createdAt: 'desc' } })
      : [lead!];
    const leadIds = leads.map((l) => l.id);
    const linked = { OR: [{ leadId: { in: leadIds } }, ...(customer ? [{ customerId: customer.id }] : [])] };
    const today = startOfToday();

    const [convs, history, followups, tasks, appointments] = await Promise.all([
      prisma.waConversation.findMany({ where: { organizationId: org, ...linked }, orderBy: { lastMessageAt: 'desc' } }),
      prisma.activity.findMany({ where: { organizationId: org, type: HISTORY_TYPE, ...linked }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.followup.findMany({ where: { organizationId: org, status: 'PENDING', ...linked }, orderBy: { dueAt: 'asc' }, take: 50 }),
      customer
        ? prisma.task.findMany({ where: { organizationId: org, customerId: customer.id, status: { in: [...OPEN_TASK_STATUSES] as any }, isPrivate: false }, orderBy: { dueAt: 'asc' }, take: 50 })
        : Promise.resolve([] as any[]),
      prisma.appointment.findMany({ where: { organizationId: org, ...linked, startAt: { gte: new Date(today.getTime() - 90 * 86400000) } }, orderBy: { startAt: 'desc' }, take: 30 }),
    ]);
    const convIds = convs.map((c) => c.id);
    const [messages, waAssignments] = convIds.length
      ? await Promise.all([
        prisma.waMessage.findMany({ where: { conversationId: { in: convIds } }, orderBy: { createdAt: 'desc' }, take: 300 }),
        prisma.waAssignment.findMany({ where: { conversationId: { in: convIds } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      ])
      : [[], []];

    const userIds = [
      ...leads.map((l) => l.assignedToId), customer?.ownerId, ...followups.map((f) => f.assignedToId), ...tasks.map((t: any) => t.assignedToId),
      ...appointments.map((a) => a.assignedToId), ...convs.map((c) => c.assignedToId), ...messages.map((m) => m.sentById), ...history.map((h) => h.userId),
      ...waAssignments.flatMap((a) => [a.fromUserId, a.toUserId, a.byUserId]),
    ].filter(Boolean) as string[];
    const users = await prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, name: true, status: true } });
    const u = (id: string | null | undefined) => (id ? (users.find((x) => x.id === id) ?? null) : null);

    const primary = lead ?? leads[0] ?? null;
    const assigned = u(primary?.assignedToId) ?? u(customer?.ownerId);
    const notes = [
      ...(customer?.notes ? [{ source: 'Account notes', text: customer.notes, at: customer.updatedAt, by: null }] : []),
      ...leads.filter((l) => l.notes).map((l) => ({ source: 'Lead notes', text: l.notes!, at: l.updatedAt, by: null })),
      ...messages.filter((m) => m.direction === 'NOTE' && m.kind === 'note').map((m) => ({ source: 'WhatsApp note', text: m.body, at: m.createdAt, by: u(m.sentById)?.name ?? null })),
    ];
    const timeline = [
      ...history.map((h) => ({ at: h.createdAt, text: h.title, reason: h.body, by: u(h.userId)?.name ?? null, kind: 'record' })),
      ...waAssignments.map((a) => ({ at: a.createdAt, text: `WhatsApp chat: ${u(a.fromUserId)?.name ?? 'Unassigned'} → ${u(a.toUserId)?.name ?? 'Unassigned'}`, reason: a.reason, by: u(a.byUserId)?.name ?? null, kind: 'chat' })),
    ].sort((a, b) => +new Date(b.at) - +new Date(a.at));

    return {
      profile: {
        name: customer?.name ?? primary?.name ?? '',
        phone: customer?.phone ?? primary?.phone ?? null,
        email: customer?.email ?? primary?.email ?? null,
        company: customer?.company ?? primary?.company ?? null,
        service: primary?.service ?? customer?.serviceType ?? convs[0]?.serviceInterest ?? null,
        leadStatus: primary?.status ?? null,
        assignedTo: assigned ? { id: assigned.id, name: assigned.name, active: assigned.status === 'ACTIVE' } : null,
        leadId: primary?.id ?? null,
        customerId: customer?.id ?? null,
      },
      leads: leads.map((l) => ({ id: l.id, name: l.name, status: l.status, service: l.service, assignedTo: u(l.assignedToId)?.name ?? null, createdAt: l.createdAt })),
      conversations: convs.map((c) => ({
        id: c.id, phone: c.phone, status: c.status, handler: c.handler, requirements: c.requirements, assignedTo: u(c.assignedToId)?.name ?? null,
        messages: messages.filter((m) => m.conversationId === c.id).reverse().map((m) => ({
          id: m.id, direction: m.direction, kind: m.kind, body: m.body, status: m.status, byAi: m.byAi, createdAt: m.createdAt, sentBy: u(m.sentById)?.name ?? null,
        })),
      })),
      notes,
      history: timeline,
      pending: {
        followups: followups.map((f) => ({ id: f.id, title: f.title, dueAt: f.dueAt, assignedTo: u(f.assignedToId)?.name ?? null })),
        tasks: tasks.map((t: any) => ({ id: t.id, title: t.title, status: t.status, dueAt: t.dueAt, assignedTo: u(t.assignedToId)?.name ?? null })),
        appointments: appointments.map((a) => ({ id: a.id, title: a.title, status: a.status, startAt: a.startAt, assignedTo: u(a.assignedToId)?.name ?? null, upcoming: a.startAt >= today })),
      },
      canTransfer: ['ADMIN', 'BDM'].includes(actor.role),
    };
  },

  /** Active employees who can receive work. */
  async receivers(actor: AuthUser) {
    if (!VIEW_MEMORY_ROLES.includes(actor.role)) throw new ForbiddenError();
    const users = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, status: 'ACTIVE' },
      select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' },
    });
    return users.map((x) => ({ id: x.id, name: x.name, role: x.role?.name ?? '' }));
  },

  /** Recent handovers (one row per batch / customer transfer). */
  async recent(actor: AuthUser) {
    if (!VIEW_MEMORY_ROLES.includes(actor.role)) throw new ForbiddenError();
    const rows = await prisma.auditLog.findMany({
      where: { action: { in: ['handover.transfer_all', 'handover.transfer_record'] }, user: { organizationId: actor.organizationId } },
      orderBy: { createdAt: 'desc' }, take: 30, include: { user: { select: { name: true } } },
    });
    return rows.map((r) => ({ id: r.id, action: r.action, at: r.createdAt, by: r.user?.name ?? null, ...(r.metadata as any) }));
  },
};
