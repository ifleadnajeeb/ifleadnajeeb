import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { NotFoundError } from '../../shared/errors.js';
import { awardXpOnce } from '../missions/missions.service.js';
import type { ListFollowupsQuery, CompleteFollowupInput } from './followup.schema.js';
import { ValidationError as BadRequestError } from '../../shared/errors.js';
import { customerService } from '../customers/customer.service.js';

async function buildScope(req: AuthRequest): Promise<any> {
  const user = req.user!;
  switch (user.role) {
    case 'ADMIN':
      return {};
    case 'CEO':
      return { organizationId: user.organizationId };
    case 'BDM': {
      const ids = await collectDescendants(user.id);
      return { organizationId: user.organizationId, assignedToId: { in: ids } };
    }
    case 'SALES_HEAD': {
      if (!user.teamId) return { assignedToId: user.id };
      const members = await prisma.user.findMany({
        where: { teamId: user.teamId, organizationId: user.organizationId },
        select: { id: true },
      });
      return {
        organizationId: user.organizationId,
        assignedToId: { in: [user.id, ...members.map((m) => m.id)] },
      };
    }
    case 'BDE':
    default:
      return { organizationId: user.organizationId, assignedToId: user.id };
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
    for (const c of children) { ids.push(c.id); queue.push(c.id); }
  }
  return ids;
}

// Day boundaries in India time (the server runs on UTC).
const IST_MS = 5.5 * 3600_000;
function startOfToday(): Date {
  const d = new Date(Date.now() + IST_MS);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() - IST_MS);
}
function startOfTomorrow(): Date {
  return new Date(startOfToday().getTime() + 24 * 3600_000);
}

export const followupService = {
  async list(req: AuthRequest, query: ListFollowupsQuery) {
    const scope = await buildScope(req);
    const now = new Date();
    const today = startOfToday();
    const tomorrow = startOfTomorrow();

    // Base filters (scope only — no group yet)
    const baseWhere: any = { ...scope };
    if (query.search) {
      const q = query.search.trim();
      const digits = q.replace(/\D/g, '');
      baseWhere.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { lead: { name: { contains: q, mode: 'insensitive' } } },
        ...(digits.length >= 4 ? [{ lead: { phone: { contains: digits } } }] : []),
      ];
    }
    if (query.assignedToId) baseWhere.assignedToId = query.assignedToId;
    if (query.leadId) baseWhere.leadId = query.leadId;

    // Group filter
    const where: any = { ...baseWhere };
    if (query.group === 'pending') {
      where.status = 'PENDING';
    } else if (query.group === 'cancelled') {
      where.status = 'CANCELLED';
    } else if (query.group === 'overdue') {
      where.status = 'PENDING';
      where.dueAt = { lt: today };
    } else if (query.group === 'today') {
      where.status = 'PENDING';
      where.dueAt = { gte: today, lt: tomorrow };
    } else if (query.group === 'upcoming') {
      where.status = 'PENDING';
      where.dueAt = { gte: tomorrow };
    } else if (query.group === 'completed') {
      where.status = 'COMPLETED';
    }

    // Counts for KPI cards (always using baseWhere, no group filter)
    const [overdue, todayCount, upcoming, completed, cancelled] = await Promise.all([
      prisma.followup.count({ where: { ...baseWhere, status: 'PENDING', dueAt: { lt: today } } }),
      prisma.followup.count({ where: { ...baseWhere, status: 'PENDING', dueAt: { gte: today, lt: tomorrow } } }),
      prisma.followup.count({ where: { ...baseWhere, status: 'PENDING', dueAt: { gte: tomorrow } } }),
      prisma.followup.count({ where: { ...baseWhere, status: 'COMPLETED' } }),
      prisma.followup.count({ where: { ...baseWhere, status: 'CANCELLED' } }),
    ]);

    const [data, total] = await Promise.all([
      prisma.followup.findMany({
        where,
        include: {
          lead: { select: { id: true, name: true, phone: true, notes: true, status: true, service: true } },
          assignedTo: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: query.group === 'completed' || query.group === 'cancelled' ? { updatedAt: 'desc' } : { dueAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.followup.count({ where }),
    ]);

    return {
      data: data.map((f) => ({
        id: f.id,
        title: f.title,
        notes: f.notes,
        dueAt: f.dueAt,
        status: f.status,
        completedAt: f.completedAt,
        result: f.result,
        lead: f.lead,
    description: (f as any).note || (f.lead as any)?.notes,
        assignedTo: f.assignedTo,
        createdBy: f.createdBy,
        createdAt: f.createdAt,
      })),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
        counts: { pending: overdue + todayCount + upcoming, overdue, today: todayCount, upcoming, completed, cancelled },
      },
    };
  },

  /** Move a pending follow-up to a new time. The change is written to the lead's history. */
  async reschedule(req: AuthRequest, id: string, input: { dueAt: string; reason?: string }) {
    const actor = req.user!;
    const existing = await prisma.followup.findFirst({ where: { id, ...(await buildScope(req)) } });
    if (!existing) throw new NotFoundError('Follow-up not found in your scope');
    if (existing.status !== 'PENDING') throw new BadRequestError('Only pending follow-ups can be rescheduled');
    const dueAt = new Date(input.dueAt);
    if (dueAt.getTime() < Date.now() - 5 * 60_000) throw new BadRequestError('Choose a time in the future');
    const fmt = (d: Date) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    await prisma.$transaction(async (tx) => {
      await tx.followup.update({ where: { id }, data: { dueAt } });
      if (existing.leadId) {
        await tx.activity.create({ data: {
          organizationId: actor.organizationId, type: 'followup', userId: actor.id, leadId: existing.leadId,
          title: `Follow-up rescheduled: ${existing.title}`,
          body: `${fmt(existing.dueAt)} → ${fmt(dueAt)}${input.reason ? ` · ${input.reason}` : ''}`,
          metadata: { followupId: id, from: existing.dueAt, to: dueAt, reason: input.reason ?? null },
        } });
      }
    });
    return { success: true, dueAt };
  },

  /** Cancel a pending follow-up. It is kept (status CANCELLED), never deleted. */
  async cancel(req: AuthRequest, id: string, input: { reason?: string }) {
    const actor = req.user!;
    const existing = await prisma.followup.findFirst({ where: { id, ...(await buildScope(req)) } });
    if (!existing) throw new NotFoundError('Follow-up not found in your scope');
    if (existing.status !== 'PENDING') throw new BadRequestError('Only pending follow-ups can be cancelled');
    await prisma.$transaction(async (tx) => {
      await tx.followup.update({ where: { id }, data: { status: 'CANCELLED', result: input.reason ? `Cancelled: ${input.reason}` : 'Cancelled' } });
      if (existing.leadId) {
        await tx.activity.create({ data: {
          organizationId: actor.organizationId, type: 'followup', userId: actor.id, leadId: existing.leadId,
          title: `Follow-up cancelled: ${existing.title}`, body: input.reason ?? null,
          metadata: { followupId: id, reason: input.reason ?? null },
        } });
      }
    });
    return { success: true };
  },

  async complete(req: AuthRequest, id: string, input: CompleteFollowupInput) {
    const actor = req.user!;
    const scope = await buildScope(req);

    const existing = await prisma.followup.findFirst({
      where: { id, ...scope },
    });
    if (!existing) throw new NotFoundError('Follow-up not found in your scope');

    if (existing.status === 'COMPLETED') {
      return { success: true, alreadyDone: true };
    }

    await prisma.$transaction(async (tx) => {
      await tx.followup.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          result: input.result ?? null,
          notes: input.notes ? input.notes : existing.notes,
        },
      });

      if (existing.leadId) {
        await tx.activity.create({
          data: {
            organizationId: actor.organizationId,
            type: 'followup',
            title: `Follow-up completed: ${existing.title}`,
            body: input.result ?? null,
            metadata: {
              followupId: id,
              result: input.result ?? null,
            },
            userId: actor.id,
            leadId: existing.leadId,
          },
        });

        // ✅ NEW: Update Lead's description if provided
        if (input.notes) {
          await tx.lead.update({
            where: { id: existing.leadId },
            data: { notes: input.notes },
          });
        }

        // ✅ NEW: Create the Next Follow-up automatically
        if (input.nextFollowupAt) {
          await tx.followup.create({
            data: {
              organizationId: actor.organizationId,
              title: input.nextAction ? `Follow up: ${input.nextAction}` : `Follow up: ${existing.title}`,
              notes: input.nextAction ?? null,
              dueAt: new Date(input.nextFollowupAt),
              status: 'PENDING',
              leadId: existing.leadId,
              assignedToId: existing.assignedToId,
              createdById: actor.id,
            },
          });
        }
      }
    });

    // Auto-convert lead → customer when result starts with "Converted"
    const isConverted =
      typeof input.result === 'string' &&
      /^converted/i.test(input.result.trim());

    if (isConverted && existing.leadId) {
      try {
        const lead = await prisma.lead.findUnique({
          where: { id: existing.leadId },
          select: { id: true, status: true, customerId: true, name: true },
        });
        if (lead && !lead.customerId && lead.status !== 'WON') {
          await customerService.convertFromLead(req, existing.leadId, {});
          console.log(`[followup] auto-converted lead "${lead.name}"`);
        }
      } catch (e: any) {
        console.error('[followup.auto-convert]', e?.message ?? e);
      }
    }

    // Award XP (idempotent — safe to retry)
    awardXpOnce(actor.id, 'followup.complete', id, actor.organizationId).catch((e) =>
      console.error('[xp] followup.complete failed', e),
    );

    return { success: true };
  },
};
