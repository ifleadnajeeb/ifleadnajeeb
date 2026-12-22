import bcrypt from 'bcrypt';
import { Prisma, RoleName, UserStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AuthUser } from '../../middleware/auth.middleware.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';

const CAN_CREATE: Record<RoleName, RoleName[]> = {
  ADMIN: ['CEO', 'BDM', 'SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  CEO:   ['BDM', 'SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  BDM:   ['SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  SALES_HEAD: ['BDE'],
  BDE: [],
  OP_MANAGER: ['WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  WEB_DEVELOPER: [],
  SOFTWARE_DEVELOPER: [],
  DIGITAL_MARKETER: [],
  CONTENT_CREATOR: [],
  VIDEO_EDITOR: [],
  GRAPHIC_DESIGNER: [],
};

const CAN_MANAGE: Record<RoleName, RoleName[]> = {
  ADMIN: ['CEO', 'BDM', 'SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  CEO:   ['BDM', 'SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  BDM:   ['SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  SALES_HEAD: ['BDE'],
  BDE: [],
  OP_MANAGER: ['WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'],
  WEB_DEVELOPER: [],
  SOFTWARE_DEVELOPER: [],
  DIGITAL_MARKETER: [],
  CONTENT_CREATOR: [],
  VIDEO_EDITOR: [],
  GRAPHIC_DESIGNER: [],
};

function toDTO(u: any) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    role: u.role?.name || 'UNKNOWN', // 👈 Safely handle missing roles
    roleLevel: u.role?.level || 0,
    teamId: u.teamId,
    teamName: u.team?.name ?? null,
    managerId: u.managerId ?? null,
    managerName: u.manager?.name ?? null,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

export const userService = {
  async create(actor: AuthUser, input: any) {
    const allowed = CAN_CREATE[actor.role as RoleName] ?? [];
    if (!allowed.includes(input.role)) {
      throw new Error(`${actor.role} cannot create ${input.role}`);
    }

    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new Error('Email already in use');

    const role = await prisma.role.findUnique({ where: { name: input.role } });
    if (!role) throw new Error('Invalid role');

    const passwordHash = await bcrypt.hash(input.password, 12);

    const created = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash,
        status: UserStatus.ACTIVE,
        organizationId: actor.organizationId,
        roleId: role.id,
        managerId: input.managerId ?? actor.id,
        teamId: input.teamId ?? null,
      },
      include: { role: true, team: true, manager: true },
    });

    return toDTO(created);
  },

  async list(actor: AuthUser, query: any) {
    const where: any = { organizationId: actor.organizationId };

    if (actor.role === 'BDE') {
      where.id = actor.id;
    } else if (actor.role === 'SALES_HEAD') {
      where.OR = [
        { id: actor.id },
        { teamId: actor.teamId ?? '__none__' },
        { role: { name: 'BDE' } }, // Sales Head sees every BDE
      ];
    } else if (actor.role === 'BDM' || actor.role === 'GM' || actor.role === 'ADMIN' || actor.role === 'CEO') {
      // Admin, CEO, BDM see all users
    }

    if (query.search) {
      where.AND = [
        {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
          ],
        },
      ];
    }
    if (query.role) {
      where.role = { name: query.role };
    }
    if (query.status) where.status = query.status;

    // 👇 FIXED: Explicitly parse page and pageSize as Numbers 👇
    const page = Number(query.page) || 1;
    const pageSize = Number(query.pageSize) || 20;

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: { role: true, team: true, manager: true },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      data: data.map(toDTO),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  },

  async getById(actor: AuthUser, id: string) {
    const target = await prisma.user.findUnique({
      where: { id },
      include: { role: true, team: true, manager: true },
    });
    if (!target) throw new Error('User not found');
    if (target.organizationId !== actor.organizationId) {
      throw new Error('Cross-organization access denied');
    }
    return toDTO(target);
  },

  async update(actor: AuthUser, id: string, input: any) {
    const target = await prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!target) throw new Error('User not found');
    if (target.organizationId !== actor.organizationId) {
      throw new Error('Cross-organization access denied');
    }
    if (actor.role !== 'ADMIN') {
      const allowed = CAN_MANAGE[actor.role as RoleName] ?? [];
      if (!allowed.includes(target.role.name)) {
        throw new Error(`Cannot manage ${target.role.name}`);
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        name: input.name,
        phone: input.phone,
        status: input.status,
      },
      include: { role: true, team: true, manager: true },
    });

    return toDTO(updated);
  },

  async deactivate(actor: AuthUser, id: string) {
    if (id === actor.id) throw new Error('Cannot deactivate yourself');
    const target = await prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!target) throw new Error('User not found');
    if (target.organizationId !== actor.organizationId) {
      throw new Error('Cross-organization access denied');
    }
    if (actor.role !== 'ADMIN') {
      const allowed = CAN_MANAGE[actor.role as RoleName] ?? [];
      if (!allowed.includes(target.role.name)) {
        throw new Error(`Cannot manage ${target.role.name}`);
      }
    }
    await prisma.user.update({
      where: { id },
      data: { status: UserStatus.INACTIVE },
    });
  },

  async remove(actor: AuthUser, id: string) {
    if (id === actor.id) throw new ForbiddenError('You cannot delete your own account');

    const target = await prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!target) throw new NotFoundError('User not found');
    if (target.organizationId !== actor.organizationId) {
      throw new ForbiddenError('Cross-organization access denied');
    }

    if (target.role.name === 'ADMIN') {
      throw new ForbiddenError('An ADMIN user cannot be deleted');
    }

    if (actor.role !== 'ADMIN') {
      const allowed = CAN_MANAGE[actor.role as RoleName] ?? [];
      if (!allowed.includes(target.role.name)) {
        throw new ForbiddenError(`You cannot delete a ${target.role.name} user`);
      }
    }

    await prisma.user.updateMany({
      where: { managerId: id },
      data: { managerId: actor.id },
    });

    try {
    await prisma.$transaction([
      prisma.chatMessage.deleteMany({ where: { senderId: id } }),
      prisma.followup.updateMany({ where: { createdById: id }, data: { createdById: actor.id } }),
      prisma.lead.updateMany({ where: { createdById: id }, data: { createdById: actor.id } }),
      prisma.task.updateMany({ where: { createdById: id }, data: { createdById: actor.id } }),
      prisma.timeBlock.updateMany({ where: { createdById: id }, data: { createdById: actor.id } }),
      prisma.timeBlock.updateMany({ where: { userId: id }, data: { userId: actor.id } }),
      prisma.lead.updateMany({
        where: { assignedToId: id },
        data: { assignedToId: null },
      }),
      // clear every other link to this user so the delete can never be blocked
      prisma.customer.updateMany({ where: { ownerId: id }, data: { ownerId: null } }),
      prisma.followup.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.task.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.appointment.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.appointment.updateMany({ where: { requestedById: id }, data: { requestedById: null } }),
      prisma.appointment.updateMany({ where: { forUserId: id }, data: { forUserId: null } }),
      prisma.appointment.updateMany({ where: { approverId: id }, data: { approverId: null } }),
      prisma.dailyReport.updateMany({ where: { employeeId: id }, data: { employeeId: actor.id } }),
      prisma.auditLog.updateMany({ where: { userId: id }, data: { userId: null } }),
      prisma.user.delete({ where: { id } }),
    ]);
    } catch (e: any) {
      // a record somewhere still points at this user: say which one instead of a blank 500
      if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2003' || e.code === 'P2014')) {
        const where = String((e.meta as any)?.field_name || (e.meta as any)?.relation_name || 'another record');
        console.error('[user.remove] blocked by', where, e.message);
        throw new ConflictError(`${target.name} is still linked to ${where}. Deactivate the user instead, or contact support.`);
      }
      throw e;
    }

    const still = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (still) throw new ConflictError('User could not be deleted. Please try again.');
  },

  canCreate(actorRole: string): RoleName[] {
    return CAN_CREATE[actorRole as RoleName] ?? [];
  },
  
  async bookable(actor: AuthUser, q: any) {
    const page = Number(q.page) || 1;
    const pageSize = Math.min(Number(q.pageSize) || 100, 200);
    const where: any = {
      organizationId: actor.organizationId,
      status: 'ACTIVE',
    };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          role: { select: { name: true } },
          team: { select: { id: true, name: true } },
          manager: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    return {
      data: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        status: u.status,
        role: u.role?.name,
        teamId: u.team?.id ?? null,
        teamName: u.team?.name ?? null,
        managerId: u.manager?.id ?? null,
        managerName: u.manager?.name ?? null,
      })),
      meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  },
};
