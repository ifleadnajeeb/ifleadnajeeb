import { prisma } from '../../config/database.js';
import type { AuthUser } from '../../middleware/auth.middleware.js';
import { ForbiddenError, ValidationError } from '../../shared/errors.js';
import { getChatbotSettings } from '../chatbot/chatbot.service.js';
import { buildReport, MONITOR_ROLES } from './monitoring.logic.js';

export interface MonitorQuery { from?: string; to?: string; employeeId?: string; service?: string; status?: string; handler?: string }

const DAY = 86400000;
const istStart = (d: string) => new Date(`${d}T00:00:00+05:30`);
const istEnd = (d: string) => new Date(`${d}T23:59:59.999+05:30`);
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export const monitoringService = {
  async report(actor: AuthUser, q: MonitorQuery) {
    if (!MONITOR_ROLES.includes(actor.role)) throw new ForbiddenError('AI Monitoring is for Admin and GM');
    const org = actor.organizationId;
    const toDay = q.to || istToday();
    const fromDay = q.from || new Date(istStart(toDay).getTime() - 29 * DAY + 5.5 * 3600e3).toISOString().slice(0, 10);
    const range = { from: istStart(fromDay), to: istEnd(toDay) };
    if (isNaN(+range.from) || isNaN(+range.to) || range.from > range.to) throw new ValidationError('Choose a valid date range');
    if (+range.to - +range.from > 367 * DAY) throw new ValidationError('Choose a range of one year or less');

    const where: any = {
      organizationId: org,
      createdAt: { lte: range.to },
      OR: [{ createdAt: { gte: range.from } }, { lastMessageAt: { gte: range.from } }],
    };
    if (q.employeeId) where.assignedToId = q.employeeId === 'none' ? null : q.employeeId;
    if (q.service) where.serviceInterest = q.service === 'none' ? null : q.service;
    if (q.status) where.status = q.status;
    if (q.handler) where.handler = q.handler;

    const convs = await prisma.waConversation.findMany({
      where, take: 5000, orderBy: { lastMessageAt: 'desc' },
      select: { id: true, phone: true, name: true, createdAt: true, status: true, handler: true, assignedToId: true, serviceInterest: true, leadId: true, lastMessageAt: true },
    });
    const ids = convs.map((c) => c.id);
    const [msgs, leads, users, settings, serviceRows] = await Promise.all([
      ids.length
        ? prisma.waMessage.findMany({
          where: { conversationId: { in: ids }, createdAt: { gte: new Date(+range.from - 30 * DAY) } },
          select: { id: true, conversationId: true, direction: true, kind: true, status: true, byAi: true, sentById: true, createdAt: true, error: true, body: true },
          orderBy: { createdAt: 'asc' }, take: 100000,
        })
        : Promise.resolve([]),
      prisma.lead.findMany({ where: { id: { in: convs.map((c) => c.leadId).filter(Boolean) as string[] } }, select: { id: true, status: true, service: true } }),
      prisma.user.findMany({ where: { organizationId: org }, select: { id: true, name: true, status: true, role: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      getChatbotSettings(org),
      prisma.waConversation.findMany({ where: { organizationId: org, serviceInterest: { not: null } }, distinct: ['serviceInterest'], select: { serviceInterest: true } }),
    ]);

    const report = buildReport({ convs, msgs, leads: leads.map((l) => ({ ...l, status: String(l.status) })), users, range });
    const services = [...new Set([...settings.services.map((s) => s.name), ...serviceRows.map((r) => r.serviceInterest!)])].sort();
    const SALES = ['ADMIN', 'BDM', 'CEO', 'SALES_HEAD', 'BDE'];
    return {
      ...report,
      filters: { from: fromDay, to: toDay, employeeId: q.employeeId ?? '', service: q.service ?? '', status: q.status ?? '', handler: q.handler ?? '' },
      options: {
        employees: users.filter((u) => SALES.includes(u.role?.name ?? '') || convs.some((c) => c.assignedToId === u.id)).map((u) => ({ id: u.id, name: u.name + (u.status === 'ACTIVE' ? '' : ' (inactive)') })),
        services,
      },
      chatbotEnabled: settings.enabled,
      generatedAt: new Date(),
      truncated: convs.length >= 5000 || msgs.length >= 100000,
    };
  },
};
