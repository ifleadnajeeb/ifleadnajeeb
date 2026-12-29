import { emit as automationEmit } from '../automation/automation.engine.js';
// @ts-nocheck — TODO: fix types after first deploy
import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { awardXpOnce } from '../missions/missions.service.js';
import type {
  AddBusinessInput,
  CreateCustomerInput,
  UpdateCustomerInput,
  ConvertLeadInput,
  ListCustomersQuery,
} from './customer.schema.js';

/**
 * Deleted customers are "soft deleted": a marker is added to completedSteps and they are
 * hidden everywhere below. Nothing linked to them (leads, tasks, activities…) has to be
 * removed, so the database can never block the delete, and the auto-convert job does not
 * re-create them (their leads stay linked).
 */
const DELETED_MARK = '__DELETED__';
const NOT_DELETED = { NOT: { completedSteps: { has: DELETED_MARK } } };

async function scopeFor(req: AuthRequest): Promise<any> {
  const u = req.user!;
  if (u.role === 'ADMIN') return {};
  if (u.role === 'CEO' || u.role === 'OP_MANAGER' || u.role === 'BDM') return { organizationId: u.organizationId };
  if (u.role === 'BDM') {
    const ids = await collectDesc(u.id);
    return { organizationId: u.organizationId, ownerId: { in: ids } };
  }
  if (u.role === 'SALES_HEAD') {
    if (!u.teamId) return { ownerId: u.id };
    const mem = await prisma.user.findMany({
      where: { teamId: u.teamId, organizationId: u.organizationId },
      select: { id: true },
    });
    return { organizationId: u.organizationId, ownerId: { in: [u.id, ...mem.map(m => m.id)] } };
  }
  return { organizationId: u.organizationId, ownerId: u.id };
}

async function collectDesc(root: string): Promise<string[]> {
  const out = [root]; const q = [root];
  while (q.length) {
    const cur = q.shift()!;
    const ch = await prisma.user.findMany({ where: { managerId: cur }, select: { id: true } });
    for (const c of ch) { out.push(c.id); q.push(c.id); }
  }
  return out;
}

function toDTO(c: any) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    company: c.company,
    serviceType: c.serviceType,
    businessType: c.businessType,
    completedSteps: c.completedSteps ?? [],
    address: c.address,
    notes: c.notes,
    tags: c.tags ?? [],
    groupId: c.groupId ?? null,
    owner: c.owner ? { id: c.owner.id, name: c.owner.name } : null,
    leadCount: c._count?.leads ?? undefined,
    projectCount: c._count?.projects ?? undefined,
    createdAt: c.createdAt,
  };
}

export const customerService = {
  async list(req: AuthRequest, q: ListCustomersQuery) {
    const scope = await scopeFor(req);
    const where: any = { ...scope, ...NOT_DELETED };
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: 'insensitive' } },
        { email: { contains: q.search, mode: 'insensitive' } },
        { phone: { contains: q.search, mode: 'insensitive' } },
        { company: { contains: q.search, mode: 'insensitive' } },
      ];
    }
    if (q.ownerId) where.ownerId = q.ownerId;

    const [data, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        include: {
          owner: { select: { id: true, name: true } },
          _count: { select: { leads: true, projects: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      prisma.customer.count({ where }),
    ]);

    return {
      data: data.map(toDTO),
      meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) },
    };
  },

  async getById(req: AuthRequest, id: string) {
    const scope = await scopeFor(req);
    const c = await prisma.customer.findFirst({
      where: { id, ...scope, ...NOT_DELETED },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        leads: {
          select: {
            id: true, name: true, status: true, priority: true,
            createdAt: true, source: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        projects: {
          select: { id: true, name: true, description: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
        documents: {
          select: { id: true, name: true, url: true, mimeType: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
        activities: {
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
        appointments: {
          select: { id: true, title: true, startAt: true, status: true },
          orderBy: { startAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!c) throw new NotFoundError('Customer not found in your scope');

    // the client's other businesses (each is its own account)
    const businesses = c.groupId
      ? await prisma.customer.findMany({
          where: { groupId: c.groupId, ...scope, ...NOT_DELETED },
          select: { id: true, businessType: true, serviceType: true, completedSteps: true, createdAt: true, owner: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    return {
      groupId: c.groupId ?? null,
      businesses,
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      company: c.company,
      serviceType: c.serviceType,
      businessType: c.businessType,
      completedSteps: c.completedSteps ?? [],
      address: c.address,
      notes: c.notes,
      tags: c.tags ?? [],
      owner: c.owner,
      leads: c.leads,
      projects: c.projects,
      documents: c.documents,
      activities: c.activities.map(a => ({
        id: a.id, type: a.type, title: a.title, body: a.body,
        createdAt: a.createdAt, by: null,
      })),
      appointments: c.appointments,
      createdAt: c.createdAt,
    };
  },

  async create(req: AuthRequest, input: CreateCustomerInput) {
    const actor = req.user!;

    // Duplicate check (deleted customers don't count)
    const dupWhere: any[] = [];
    if (input.phone) dupWhere.push({ phone: input.phone });
    if (input.email) dupWhere.push({ email: input.email });
    if (dupWhere.length) {
      const existing = await prisma.customer.findFirst({
        where: { organizationId: actor.organizationId, OR: dupWhere, ...NOT_DELETED },
      });
      if (existing) throw new ConflictError(`Customer already exists: ${existing.name}`);
    }

    const created = await prisma.customer.create({
      data: {
        organizationId: actor.organizationId,
        name: input.name,
        email: input.email || null,
        phone: input.phone || null,
        company: input.company,
        serviceType: input.serviceType,
        businessType: input.businessType || 'BUSINESS_SOLUTION',
        completedSteps: input.completedSteps || [],
        address: input.address,
        notes: input.notes,
        ownerId: input.ownerId ?? actor.id,
      },
      include: { owner: { select: { id: true, name: true } } },
    });

    await prisma.activity.create({
      data: {
        organizationId: actor.organizationId,
        type: 'customer.created',
        title: `Customer "${created.name}" created`,
        userId: actor.id,
        customerId: created.id,
      },
    });

    return toDTO(created);
  },

  /**
   * Add another business for the same client. It becomes its own account (own contract value,
   * workflow and payments) linked to the client, so every report shows it on its own line.
   */
  async addBusiness(req: AuthRequest, id: string, input: AddBusinessInput) {
    const actor = req.user!;
    const scope = await scopeFor(req);
    const base = await prisma.customer.findFirst({ where: { id, ...scope, ...NOT_DELETED } });
    if (!base) throw new NotFoundError('Customer not found in your scope');
    const groupId = base.groupId ?? base.id;

    const created = await prisma.$transaction(async (tx) => {
      if (!base.groupId) await tx.customer.update({ where: { id: base.id }, data: { groupId } });
      const c = await tx.customer.create({
        data: {
          organizationId: base.organizationId,
          groupId,
          name: base.name, email: base.email, phone: base.phone, company: base.company, address: base.address,
          ownerId: base.ownerId ?? actor.id,
          businessType: input.businessType,
          serviceType: input.serviceType || null,
          completedSteps: (input.completedSteps ?? []).filter((x) => x !== DELETED_MARK),
        },
        include: { owner: { select: { id: true, name: true } } },
      });
      for (const cid of [base.id, c.id]) {
        await tx.activity.create({
          data: {
            organizationId: actor.organizationId, type: 'customer.business_added', userId: actor.id, customerId: cid,
            title: `Business added for "${base.name}": ${input.businessType.replace(/_/g, ' ').toLowerCase()}`,
            metadata: { groupId, newAccountId: c.id, fromAccountId: base.id },
          },
        });
      }
      return c;
    });
    return toDTO(created);
  },

  async update(req: AuthRequest, id: string, input: UpdateCustomerInput) {
    const scope = await scopeFor(req);
    const existing = await prisma.customer.findFirst({ where: { id, ...scope, ...NOT_DELETED } });
    if (!existing) throw new NotFoundError('Customer not found');

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        name: input.name !== undefined ? input.name : undefined,
        email: input.email === '' ? null : input.email,
        phone: input.phone === '' ? null : input.phone,
        company: input.company !== undefined ? input.company : undefined,
        serviceType: input.serviceType !== undefined ? input.serviceType : undefined,
        businessType: input.businessType !== undefined ? input.businessType : undefined,
        completedSteps: input.completedSteps !== undefined ? { set: input.completedSteps } : undefined,
        address: input.address !== undefined ? input.address : undefined,
        notes: input.notes !== undefined ? input.notes : undefined,
        ownerId: input.ownerId !== undefined ? input.ownerId : undefined,
      },
      include: { owner: { select: { id: true, name: true } } },
    });
    // The client's contact details are shared by all of their businesses: keep them the same.
    if (existing.groupId) {
      const shared: any = {};
      if (input.name !== undefined) shared.name = input.name;
      if (input.email !== undefined) shared.email = input.email === '' ? null : input.email;
      if (input.phone !== undefined) shared.phone = input.phone === '' ? null : input.phone;
      if (input.company !== undefined) shared.company = input.company;
      if (input.address !== undefined) shared.address = input.address;
      if (Object.keys(shared).length) {
        await prisma.customer.updateMany({ where: { groupId: existing.groupId, id: { not: id }, ...NOT_DELETED }, data: shared });
      }
    }
    // Automation triggers: a new payment step in Accounts, or a new account owner.
    const before = new Set(existing.completedSteps ?? []);
    for (const step of updated.completedSteps ?? []) {
      const [name, amount] = step.split('|');
      if (!before.has(step) && /payment/i.test(name ?? '') && Number(amount) > 0) {
        automationEmit({ organizationId: existing.organizationId, trigger: 'payment_received', key: `step:${id}:${step}`, customerId: id, paymentStatus: 'paid', label: `${updated.name} · ₹${Number(amount).toLocaleString('en-IN')}` });
      }
    }
    if (input.ownerId && input.ownerId !== existing.ownerId) {
      automationEmit({ organizationId: existing.organizationId, trigger: 'employee_reassignment', key: `customer:${id}:${updated.updatedAt.toISOString()}`, customerId: id, label: updated.name });
    }
    return toDTO(updated);
  },

  async remove(req: AuthRequest, id: string) {
    const actor = req.user!;
    const scope = await scopeFor(req);
    const existing = await prisma.customer.findFirst({ where: { id, ...scope, ...NOT_DELETED } });
    if (!existing) throw new NotFoundError('Customer not found');

    // Soft delete: hide the customer everywhere (see DELETED_MARK at the top)
    await prisma.customer.update({
      where: { id },
      data: { completedSteps: { push: DELETED_MARK } },
    });

    // Log entry is optional — never fail the delete because of it
    await prisma.activity
      .create({
        data: {
          organizationId: existing.organizationId,
          type: 'customer.deleted',
          title: `Customer "${existing.name}" deleted`,
          userId: actor.id,
        },
      })
      .catch(() => {});
  },

  /**
   * Convert a Lead → Customer.
   * - Preserves the lead (does NOT delete it)
   * - Links lead.customerId to the new customer
   * - Records activity + audit
   */
  async convertFromLead(req: AuthRequest, leadId: string, input: ConvertLeadInput) {
    const actor = req.user!;
    const scope = await buildLeadScope(req);

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, ...scope },
    });
    if (!lead) throw new NotFoundError('Lead not found in your scope');
    if (lead.customerId) {
      throw new ConflictError('Lead is already converted to a customer');
    }

    // Duplicate customer check (deleted customers don't count)
    const dupWhere: any[] = [];
    if (lead.phone) dupWhere.push({ phone: lead.phone });
    if (lead.email) dupWhere.push({ email: lead.email });
    if (dupWhere.length) {
      const existing = await prisma.customer.findFirst({
        where: { organizationId: actor.organizationId, OR: dupWhere, ...NOT_DELETED },
      });
      if (existing) {
        // Link lead to the existing customer instead of creating duplicate
        await prisma.lead.update({
          where: { id: leadId },
          data: { customerId: existing.id },
        });
        return { customer: toDTO(existing), linked: true };
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      // Create the customer
      const customer = await tx.customer.create({
        data: {
          organizationId: actor.organizationId,
          name: lead.name,
          email: input.email ?? lead.email ?? null,
          phone: lead.phone ?? null,
          company: input.company ?? lead.company ?? null,
          serviceType: input.serviceType || 'Website',
          businessType: input.businessType || 'BUSINESS_SOLUTION',
          completedSteps: input.completedSteps || [],
          address: input.address,
          notes: input.notes ?? lead.notes,
          ownerId: lead.assignedToId ?? actor.id,
        },
        include: { owner: { select: { id: true, name: true } } },
      });

      // Link the lead (do NOT delete it)
      await tx.lead.update({
        where: { id: leadId },
        data: { customerId: customer.id, status: 'WON' },
      });

      // Activity log
      await tx.activity.create({
        data: {
          organizationId: actor.organizationId,
          type: 'lead.converted',
          title: `Lead "${lead.name}" converted to customer`,
          body: `Converted by ${actor.name}`,
          userId: actor.id,
          leadId: lead.id,
          customerId: customer.id,
        },
      });

      // Optional: create empty project
      if (input.createProject) {
        await tx.project.create({
          data: {
            organizationId: actor.organizationId,
            name: `${customer.name} — Project`,
            customerId: customer.id,
          },
        });
      }

      return customer;
    });

    // Award XP to the actor (idempotent)
    awardXpOnce(actor.id, 'lead.convert', leadId, actor.organizationId).catch((e) =>
      console.error('[xp] lead.convert failed', e),
    );

    return { customer: toDTO(result), linked: false };
  },
};

async function buildLeadScope(req: AuthRequest): Promise<any> {
  const u = req.user!;
  if (u.role === 'ADMIN') return {};
  if (u.role === 'CEO' || u.role === 'OP_MANAGER' || u.role === 'BDM') return { organizationId: u.organizationId };
  if (u.role === 'BDM') {
    const ids = await collectDesc(u.id);
    return { organizationId: u.organizationId, assignedToId: { in: ids } };
  }
  if (u.role === 'SALES_HEAD') {
    if (!u.teamId) return { assignedToId: u.id };
    const mem = await prisma.user.findMany({
      where: { teamId: u.teamId, organizationId: u.organizationId },
      select: { id: true },
    });
    return { organizationId: u.organizationId, assignedToId: { in: [u.id, ...mem.map(m => m.id)] } };
  }
  return { organizationId: u.organizationId, assignedToId: u.id };
}