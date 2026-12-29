import { emit as automationEmit } from '../automation/automation.engine.js';
import { Prisma, LeadStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { leadRepository } from './lead.repository.js';
import { buildScopeFilter } from '../../middleware/scope.middleware.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.js';
import { AuthUser, AuthRequest } from '../../middleware/auth.middleware.js';
import { notificationService } from '../notifications/notification.service.js';
import { customerService } from '../customers/customer.service.js';
import type {
  CreateLeadInput,
  ListLeadsQuery,
  UpdateLeadInput,
} from './lead.schema.js';

function toDTO(lead: any, userMap?: Map<string, string>) {
  const nextFollowup = lead.followups?.[0];
  const lastActivity = lead.activities?.[0];
  const lastChangedById = lastActivity?.userId ?? null;
  const lastChangedByName = lastChangedById && userMap
    ? userMap.get(lastChangedById) ?? null
    : null;
  return {
    id: lead.id,
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    company: lead.company,
    service: lead.service ?? null,
    source: lead.source,
    status: lead.status,
    priority: lead.priority,
    value: lead.value ? Number(lead.value) : null,
    notes: lead.notes,
    tags: lead.tags ?? [],
    assignedTo: lead.assignedTo
      ? {
          id: lead.assignedTo.id,
          name: lead.assignedTo.name,
          email: lead.assignedTo.email,
        }
      : null,
    createdBy: lead.createdBy
      ? { id: lead.createdBy.id, name: lead.createdBy.name }
      : null,
    customer: lead.customer
      ? { id: lead.customer.id, name: lead.customer.name }
      : null,
    nextFollowupAt:
      nextFollowup?.status === 'PENDING' ? nextFollowup.dueAt : null,
    lastActivityAt: lastActivity?.createdAt ?? null,
    lastChangedBy: lastActivity?.userId
      ? { id: lastActivity.userId, name: null }
      : null,
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
  };
}

export const leadService = {
  // ✅ NEW: Autocomplete / Duplicate Check endpoint
  async checkDuplicate(req: AuthRequest, query: { name?: string; phone?: string; email?: string }) {
    const { organizationId } = req.user!;
    const { name, phone, email } = query;

    if (!name && !phone && !email) return { duplicates: [] };

    const OR: any[] = [];
    if (phone && phone.length > 5) OR.push({ phone: { contains: phone } });
    if (email) OR.push({ email: { equals: email, mode: 'insensitive' } });
    if (name && name.length > 2) OR.push({ name: { contains: name, mode: 'insensitive' } });

    const duplicates = await prisma.lead.findMany({
      where: {
        organizationId,
        OR,
        status: { notIn: ['WON', 'LOST'] } // Only check active leads
      },
      take: 5,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        status: true,
        assignedTo: { select: { name: true } }
      }
    });

    return { duplicates };
  },

  async create(
    req: AuthRequest,
    input: CreateLeadInput,
    actor: AuthUser
  ) {
    // ✅ MODIFIED: Only check duplicates if forceCreate is NOT true
    if (!(input as any).forceCreate) {
      const dupes = await leadRepository.findDuplicates(
        actor.organizationId,
        input.email || undefined,
        input.phone || undefined
      );
      if (dupes.length) {
        throw new ConflictError(
          `Possible duplicate: ${dupes.map((d) => d.name).join(', ')}`
        );
      }
    }

    let assignedToId = input.assignedToId;
    if (assignedToId) {
      await assertCanAssignTo(actor, assignedToId);
    } else {
      assignedToId = actor.id;
    }

    const created = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          name: input.name,
          email: input.email || null,
          phone: input.phone || null,
          company: input.company,
          service: input.service || null,
          source: input.source ?? 'manual',
          status: input.status ?? LeadStatus.NEW,
          priority: input.priority ?? 'MEDIUM',
          value: input.value,
          notes: input.notes,
          tags: input.tags ?? [],
          organizationId: actor.organizationId,
          assignedToId,
          createdById: actor.id,
        },
      });

      await tx.activity.create({
        data: {
          organizationId: actor.organizationId,
          type: 'created',
          title: `Lead "${lead.name}" created by ${actor.name}`,
          body: `Owner: ${assignedToId === actor.id ? 'self' : 'on behalf'}`,
          userId: actor.id,
          leadId: lead.id,
        },
      });

      if (assignedToId && assignedToId !== actor.id) {
        await tx.notification.create({
          data: {
            organizationId: actor.organizationId,
            userId: assignedToId,
            type: 'lead.created',
            title: `${actor.name} added "${lead.name}" to your leads`,
            data: { leadId: lead.id, actorId: actor.id, actorName: actor.name },
          },
        });
      }

      // ✅ create Followup record if nextFollowupAt provided
      if (input.nextFollowupAt) {
        await tx.followup.create({
          data: {
            organizationId: actor.organizationId,
            title: `Follow up: ${lead.name}`,
            notes: input.notes ?? null,
            dueAt: new Date(input.nextFollowupAt),
            status: 'PENDING',
            leadId: lead.id,
            assignedToId: assignedToId,
            createdById: actor.id,
          },
        });

        await tx.notification.create({
          data: {
            organizationId: actor.organizationId,
            userId: assignedToId,
            type: 'followup.created',
            title: `Follow-up scheduled for "${lead.name}"`,
            data: { leadId: lead.id, dueAt: input.nextFollowupAt },
          },
        });
      }

      return lead;
    });

    automationEmit({ organizationId: actor.organizationId, trigger: 'new_lead', key: created.id, leadId: created.id, label: created.name });
    const full = await leadRepository.findById(created.id);
    return toDTO(full);
  },

  async list(req: AuthRequest, query: ListLeadsQuery) {
    const actor = req.user!;
    const scope = await buildScopeFilter(req);
    
    // ✅ Force CEO to only see leads assigned to them (like BDE)
    if (actor.role === 'CEO') {
      scope.where.assignedToId = actor.id;
    }
    
    let where: any = { ...scope.where };

    // 1. Filter the main table data
    if (query.view === 'won') {
      where.status = 'WON';
    } else if (query.view === 'lost') {
      where.status = 'LOST';
    } else {
      where.status = { notIn: ['WON', 'LOST'] };
    }

    if (query.view === 'mine') {
      where.assignedToId = actor.id;
    } else if (query.view === 'hot') {
      where.priority = 'HOT';
    } else if (query.view === 'today') {
      const start = new Date(); start.setHours(0,0,0,0);
      const end = new Date(start); end.setDate(end.getDate() + 1);
      where.followups = { some: { status: 'PENDING', dueAt: { gte: start, lt: end } } };
    } else if (query.view === 'overdue') {
      where.followups = { some: { status: 'PENDING', dueAt: { lt: new Date() } } };
    } else if (query.view === 'user' && query.userId) {
      const allowed = await canViewUserLeads(req, query.userId);
      if (!allowed) throw new NotFoundError('User not found in your scope');
      where.assignedToId = query.userId;

      // ✅ Filter by the tab clicked inside the User Panel
      const tab = (query as any).tab;
      if (tab === 'hot') {
        where.priority = 'HOT';
      } else if (tab === 'overdue') {
        where.followups = { some: { status: 'PENDING', dueAt: { lt: new Date() } } };
      } else if (tab === 'mine') { 
        // In the User Panel, the 'mine' tab is labeled "Today's follow-ups"
        const start = new Date(); start.setHours(0,0,0,0);
        const end = new Date(start); end.setDate(end.getDate() + 1);
        where.followups = { some: { status: 'PENDING', dueAt: { gte: start, lt: end } } };
      }
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
        { company: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.pageSize;

    const [data, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: {
          assignedTo: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          // ✅ CRITICAL FIX: Fetch pending followups so we can calculate nextFollowupAt for the table
          followups: {
            where: { status: 'PENDING' },
            orderBy: { dueAt: 'asc' },
            take: 1,
          },
        },
        orderBy: { [query.sortBy]: query.sortDir },
        skip,
        take: query.pageSize,
      }),
      prisma.lead.count({ where }),
    ]);

    // 2. Counts for KPI cards (base scope only)
    const baseCountWhere: any = { ...scope.where };
    
    // ✅ CRITICAL FIX: If viewing a specific user's panel, scope the counts to that user!
    if (query.view === 'user' && query.userId) {
      baseCountWhere.assignedToId = query.userId;
    } else if (query.view === 'mine') {
      baseCountWhere.assignedToId = actor.id;
    }

    const now = new Date();
    const startOfToday = new Date(now); startOfToday.setHours(0,0,0,0);
    const endOfToday = new Date(startOfToday); endOfToday.setDate(endOfToday.getDate() + 1);

    const [allCount, mineCount, hotCount, todayCount, overdueCount, wonCount, lostCount] = await Promise.all([
      prisma.lead.count({ where: { ...baseCountWhere, status: { notIn: ['WON', 'LOST'] } } }),
      prisma.lead.count({ where: { ...baseCountWhere, assignedToId: actor.id, status: { notIn: ['WON', 'LOST'] } } }),
      prisma.lead.count({ where: { ...baseCountWhere, priority: 'HOT', status: { notIn: ['WON', 'LOST'] } } }),
      prisma.lead.count({ where: { ...baseCountWhere, followups: { some: { status: 'PENDING', dueAt: { gte: startOfToday, lt: endOfToday } } } } }),
      prisma.lead.count({ where: { ...baseCountWhere, followups: { some: { status: 'PENDING', dueAt: { lt: startOfToday } } } } }),
      prisma.lead.count({ where: { ...baseCountWhere, status: 'WON' } }),
      prisma.lead.count({ where: { ...baseCountWhere, status: 'LOST' } }),
    ]);

    return {
      data: data.map((d: any) => toDTO(d)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
        counts: {
          all: allCount,
          mine: mineCount,
          hot: hotCount,
          today: todayCount,
          overdue: overdueCount,
          won: wonCount,
          lost: lostCount
        }
      },
    };
  },

  async getById(req: AuthRequest, id: string) {
    const scope = await buildScopeFilter(req);
    const lead = await prisma.lead.findFirst({
      where: { id, ...scope.where },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true } },
        followups: {
          orderBy: { dueAt: 'desc' },
          take: 1,
          select: { dueAt: true, status: true },
        },
        activities: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true, userId: true },
        },
      },
    });
    if (!lead) throw new NotFoundError('Lead not found in your scope');

    const ids = new Set<string>();
    const a = (lead as any).activities?.[0];
    if (a?.userId) ids.add(a.userId);
    if (lead.assignedToId) ids.add(lead.assignedToId);
    if (lead.createdById) ids.add(lead.createdById);
    const us = ids.size
      ? await prisma.user.findMany({
          where: { id: { in: [...ids] } },
          select: { id: true, name: true },
        })
      : [];
    const map = new Map(us.map((u) => [u.id, u.name]));

    return toDTO(lead, map);
  },

  async update(req: AuthRequest, id: string, input: UpdateLeadInput) {
    const actor = req.user!;
    const scope = await buildScopeFilter(req);

    const existing = await prisma.lead.findFirst({
      where: { id, ...scope.where },
    });
    if (!existing) throw new NotFoundError('Lead not found in your scope');

    if (
      input.assignedToId !== undefined &&
      input.assignedToId !== existing.assignedToId
    ) {
      if (input.assignedToId) {
        await assertCanAssignTo(actor, input.assignedToId);
      }
    }

    const wasNotWon = existing.status !== 'WON';
    const willBeWon  = input.status === 'WON';
    console.log('[lead.update] status change:', existing.status, '→', input.status);

    const updated = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.update({
        where: { id },
        data: {
          name: input.name,
          email: input.email === '' ? null : input.email,
          phone: input.phone === '' ? null : input.phone,
          company: input.company,
          service: input.service,
          source: input.source,
          status: input.status,
          priority: input.priority,
          value: input.value,
          notes: input.notes,
          tags: input.tags,
          assignedToId: input.assignedToId,
        },
      });

      await tx.activity.create({
        data: {
          organizationId: actor.organizationId,
          type: 'updated',
          title: `Lead "${lead.name}" updated by ${actor.name}`,
          metadata: { changed: Object.keys(input) },
          userId: actor.id,
          leadId: lead.id,
        },
      });

      if (existing.assignedToId && existing.assignedToId !== actor.id) {
        await tx.notification.create({
          data: {
            organizationId: actor.organizationId,
            userId: existing.assignedToId,
            type: 'lead.updated',
            title: `${actor.name} updated "${lead.name}"`,
            data: { leadId: lead.id, actorId: actor.id, actorName: actor.name },
          },
        });
      }

      return lead;
    });

    await autoConvertIfWon(req, id, existing.status, input.status);

    const full = await leadRepository.findById(updated.id);
    return toDTO(full);
  },

  async changeStatus(
    req: AuthRequest,
    id: string,
    status: LeadStatus,
    note?: string
  ) {
    const actor = req.user!;
    const scope = await buildScopeFilter(req);

    const existing = await prisma.lead.findFirst({
      where: { id, ...scope.where },
    });
    if (!existing) throw new NotFoundError('Lead not found in your scope');

    if (existing.status === status) return this.getById(req, id);

    const allowedTransitions: Record<string, string[]> = {
      NEW: ['CONTACTED', 'LOST', 'PENDING', 'FIRST_FOLLOWUP', 'LATER_FOLLOWUP', 'PROPOSAL_REQUESTED'],
      CONTACTED: ['QUALIFIED', 'LOST', 'PENDING', 'FIRST_FOLLOWUP', 'LATER_FOLLOWUP', 'PROPOSAL_REQUESTED'],
      QUALIFIED: ['PROPOSAL', 'LOST', 'PENDING', 'PROPOSAL_REQUESTED', 'PROPOSAL_GIVEN'],
      PROPOSAL: ['NEGOTIATION', 'WON', 'LOST', 'PROPOSAL_GIVEN', 'PENDING'],
      NEGOTIATION: ['WON', 'LOST', 'COMPLETED'],
      WON: ['COMPLETED'],
      LOST: ['NEW'],
      COMPLETED: [],
      PROPOSAL_REQUESTED: ['PROPOSAL_GIVEN', 'LOST', 'PENDING'],
      PROPOSAL_GIVEN: ['WON', 'LOST', 'NEGOTIATION'],
      PENDING: ['FIRST_FOLLOWUP', 'LATER_FOLLOWUP', 'CONTACTED', 'LOST'],
      FIRST_FOLLOWUP: ['CONTACTED', 'QUALIFIED', 'LOST', 'PENDING'],
      LATER_FOLLOWUP: ['CONTACTED', 'QUALIFIED', 'LOST', 'PENDING'],
    };
    if (!allowedTransitions[existing.status]?.includes(status)) {
      throw new ValidationError(
        `Cannot transition ${existing.status} to ${status}`
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.update({
        where: { id },
        data: { status: status as LeadStatus },
      });
      await tx.activity.create({
        data: {
          organizationId: actor.organizationId,
          type: 'status_change',
          title: `Status: ${existing.status} to ${status}`,
          body: note,
          metadata: { from: existing.status, to: status },
          userId: actor.id,
          leadId: lead.id,
        },
      });
      return lead;
    });

    await autoConvertIfWon(req, id, existing.status, status);
    automationEmit({ organizationId: req.user!.organizationId, trigger: 'lead_status_changed', key: `${id}:${status}:${updated.updatedAt.toISOString()}`, leadId: id, toStatus: status, label: updated.name });

    const full = await leadRepository.findById(updated.id);
    return toDTO(full);
  },

  async assign(req: AuthRequest, id: string, assignedToId: string | null) {
    const actor = req.user!;
    const scope = await buildScopeFilter(req);

    const existing = await prisma.lead.findFirst({
      where: { id, ...scope.where },
    });
    if (!existing) throw new NotFoundError('Lead not found in your scope');

    if (assignedToId) await assertCanAssignTo(actor, assignedToId);

    const updated = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.update({
        where: { id },
        data: { assignedToId },
      });
      await tx.activity.create({
        data: {
          organizationId: actor.organizationId,
          type: 'assigned',
          title: assignedToId ? 'Lead reassigned' : 'Lead unassigned',
          metadata: { from: existing.assignedToId, to: assignedToId },
          userId: actor.id,
          leadId: lead.id,
        },
      });
      return lead;
    });

    if (existing.assignedToId !== assignedToId && assignedToId) {
      automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `lead:${id}:${updated.updatedAt.toISOString()}`, leadId: id, label: updated.name });
    }
    const full = await leadRepository.findById(updated.id);
    return toDTO(full);
  },

  async remove(req: AuthRequest, id: string) {
    const scope = await buildScopeFilter(req);
    const existing = await prisma.lead.findFirst({
      where: { id, ...scope.where },
    });
    if (!existing) throw new NotFoundError('Lead not found in your scope');
    await leadRepository.delete(id);
  },

  async bulkAssign(req: AuthRequest, leadIds: string[], assignedToId: string) {
    const actor = req.user!;
    await assertCanAssignTo(actor, assignedToId);
    const scope = await buildScopeFilter(req);

    const allowed = await prisma.lead.count({
      where: { id: { in: leadIds }, ...scope.where },
    });
    if (allowed !== leadIds.length) {
      throw new ForbiddenError('Some leads are outside your scope');
    }

    const before = await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, assignedToId: true, name: true } });
    const result = await leadRepository.bulkAssign(leadIds, assignedToId);
    const stamp = Date.now();
    for (const l of before) if (l.assignedToId !== assignedToId) automationEmit({ organizationId: actor.organizationId, trigger: 'employee_reassignment', key: `lead:${l.id}:bulk:${stamp}`, leadId: l.id, label: l.name });
    return { count: result.count };
  },

  async bulkDelete(req: AuthRequest, leadIds: string[]) {
    const scope = await buildScopeFilter(req);
    const allowed = await prisma.lead.count({
      where: { id: { in: leadIds }, ...scope.where },
    });
    if (allowed !== leadIds.length) {
      throw new ForbiddenError('Some leads are outside your scope');
    }
    const result = await leadRepository.bulkDelete(leadIds);
    return { count: result.count };
  },

  async bulkStatus(req: AuthRequest, leadIds: string[], status: LeadStatus) {
    const actor = req.user!;
    const scope = await buildScopeFilter(req);

    const allowed = await prisma.lead.count({
      where: { id: { in: leadIds }, ...scope.where },
    });
    if (allowed !== leadIds.length) {
      throw new ForbiddenError('Some leads are outside your scope');
    }

    const before = await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, status: true, name: true } });
    const result = await prisma.$transaction(async (tx) => {
      // Log activity per lead
      for (const id of leadIds) {
        await tx.activity.create({
          data: {
            organizationId: actor.organizationId,
            type: 'status_change',
            title: `Status changed to ${status} (bulk)`,
            metadata: { to: status },
            userId: actor.id,
            leadId: id,
          },
        });
      }
      return tx.lead.updateMany({
        where: { id: { in: leadIds } },
        data: { status },
      });
    });

    const stamp = Date.now();
    for (const l of before) if (l.status !== status) automationEmit({ organizationId: actor.organizationId, trigger: 'lead_status_changed', key: `${l.id}:${status}:bulk:${stamp}`, leadId: l.id, toStatus: status, label: l.name });
    return { count: result.count };
  },

  async bulkCreate(req: AuthRequest, input: { leads: any[] }) {
    const actor = req.user!;
    const rows = input.leads ?? [];
    if (rows.length === 0) return { created: 0, failed: 0, errors: [] };
    const errors: { row: number; name: string; error: string }[] = [];
    let created = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        await prisma.$transaction(async (tx) => {
          const lead = await tx.lead.create({
            data: {
              organizationId: actor.organizationId,
              name: r.name.trim(),
              phone: r.phone?.toString().trim() || null,
              email: r.email?.toString().trim() || null,
              company: r.company?.toString().trim() || null,
              source: (r.source?.toString().trim().toLowerCase() as any) || 'manual',
              status: (r.status?.toString().trim().toUpperCase() as any) || 'NEW',
              priority: (() => {
                const p = r.priority?.toString().trim().toUpperCase() || '';
                if (['LOW', 'MEDIUM', 'HIGH', 'HOT'].includes(p)) return p as any;
                if (p === 'COLD') return 'LOW';
                if (p === 'URGENT' || p === 'WARM') return p === 'URGENT' ? 'HOT' : 'HIGH';
                return 'MEDIUM';
              })(),
              value: r.value ?? null,
              notes: r.notes?.toString().trim() || null,
              assignedToId: actor.id,
              createdById: actor.id,
            },
          });
          await tx.activity.create({
            data: {
              organizationId: actor.organizationId,
              type: 'lead.import',
              title: `Lead imported: ${lead.name}`,
              userId: actor.id,
              leadId: lead.id,
            },
          });
        });
        created++;
      } catch (e: any) {
        errors.push({ row: i + 1, name: r.name ?? 'Unknown', error: e?.message ?? 'Failed' });
      }
    }
    return { created, failed: errors.length, errors };
  },

};

async function assertCanAssignTo(actor: AuthUser, targetUserId: string) {
  if (targetUserId === actor.id) return;

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    include: { role: true },
  });
  if (!target) throw new ValidationError('Assignee not found');
  if (target.organizationId !== actor.organizationId) {
    throw new ForbiddenError('Cannot assign to another organization');
  }

  if (actor.role === 'ADMIN' || actor.role === 'CEO') return;
  if (actor.role === 'BDE') {
    throw new ForbiddenError('BDE cannot assign leads to others');
  }

  const subtreeIds = await collectDescendants(actor.id);
  if (!subtreeIds.includes(targetUserId)) {
    throw new ForbiddenError('Assignee is outside your management subtree');
  }
}

async function collectDescendants(rootId: string): Promise<string[]> {
  const ids: string[] = [rootId];
  const queue = [rootId];
  while (queue.length) {
    const current = queue.shift()!;
    const children = await prisma.user.findMany({
      where: { managerId: current },
      select: { id: true },
    });
    for (const c of children) {
      ids.push(c.id);
      queue.push(c.id);
    }
  }
  return ids;
}

async function canViewUserLeads(
  req: AuthRequest,
  targetUserId: string
): Promise<boolean> {
  const actor = req.user!;
  if (actor.id === targetUserId) return true;
  if (actor.role === 'ADMIN' || actor.role === 'CEO') return true;
  if (actor.role === 'BDE') return false;

  if (actor.role === 'BDM' || actor.role === 'OP_MANAGER') {
    // GM sees every user's panel in the organization
    const t = await prisma.user.findUnique({ where: { id: targetUserId }, select: { organizationId: true } });
    return !!t && t.organizationId === actor.organizationId;
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
  });
  if (!target || target.organizationId !== actor.organizationId) return false;

  if (actor.role === 'SALES_HEAD') {
    const t = await prisma.user.findUnique({ where: { id: targetUserId }, include: { role: true } });
    if (t?.role?.name === 'BDE') return true;
    if (actor.teamId && t?.teamId === actor.teamId) return true;
  }

  const subtree = await collectDescendants(actor.id);
  return subtree.includes(targetUserId);
}

async function notifyOwnerOnBehalfOf(
  actor: AuthUser,
  ownerId: string | null,
  organizationId: string,
  action: string,
  leadName: string,
  leadId: string,
) {
  if (!ownerId || ownerId === actor.id) return;
  try {
    await notificationService.create({
      organizationId,
      userId: ownerId,
      type: 'lead.' + action,
      title: `${actor.name} ${action}ed "${leadName}" in your panel`,
      body: `On ${new Date().toLocaleString('en-IN')}`,
      data: { leadId, actorId: actor.id, actorName: actor.name, action },
    });
  } catch (e) {
    console.error('[notify]', e);
  }
}

// ─────────────────────────────────────────────────────────
// Shared helper — auto-convert a lead to a customer when WON
// ─────────────────────────────────────────────────────────
async function autoConvertIfWon(
  req: AuthRequest,
  leadId: string,
  oldStatus: string,
  newStatus: string,
) {
  if (oldStatus === 'WON' || newStatus !== 'WON') return;
  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { id: true, name: true, customerId: true },
    });
    if (!lead) return;
    if (lead.customerId) {
      console.log(`[auto-convert] "${lead.name}" already a customer`);
      return;
    }
    const r = await customerService.convertFromLead(req, leadId, {});
    console.log(`[auto-convert] ✅ "${lead.name}" converted to customer`, r);
  } catch (e: any) {
    console.error('[auto-convert] failed:', e?.message ?? e);
  }
}