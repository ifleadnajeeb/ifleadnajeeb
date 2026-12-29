/**
 * Pure rules for employee handover, unit-tested in handover.logic.test.ts.
 */

export const CLOSED_LEAD_STATUSES = ['WON', 'LOST', 'COMPLETED'] as const;
export const OPEN_TASK_STATUSES = ['TODO', 'IN_PROGRESS'] as const;
export const ACTIVE_APPOINTMENT_STATUSES = ['PENDING', 'SCHEDULED', 'CONFIRMED', 'APPROVED'] as const;

/** Roles a GM (BDM) may hand over and deactivate: the same people GM can manage on the Users page. */
const GM_CAN_MANAGE = ['SALES_HEAD', 'BDE', 'OP_MANAGER', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER', 'DIGITAL_MARKETER', 'CONTENT_CREATOR', 'VIDEO_EDITOR', 'GRAPHIC_DESIGNER'];

export const VIEW_MEMORY_ROLES = ['ADMIN', 'BDM', 'CEO'];

export function canTransfer(actorRole: string, fromRole: string): boolean {
  if (actorRole === 'ADMIN') return true;
  if (actorRole === 'BDM') return GM_CAN_MANAGE.includes(fromRole);
  return false;
}

export interface TransferOptions {
  leads: 'all' | 'open' | 'none';
  customers: boolean;
  chats: boolean;
  followups: boolean;
  tasks: boolean;
  appointments: boolean;
  deactivate: boolean;
}

export const DEFAULT_TRANSFER: TransferOptions = {
  leads: 'all', customers: true, chats: true, followups: true, tasks: true, appointments: true, deactivate: false,
};

/** Validate a transfer request; returns an error message or null. */
export function transferProblem(input: { fromUserId: string; toUserId: string; fromActive: boolean; toActive: boolean; toExists: boolean; sameOrg: boolean }): string | null {
  if (!input.toExists || !input.sameOrg) return 'Choose the replacement employee';
  if (input.fromUserId === input.toUserId) return 'Choose a different employee to receive the work';
  if (!input.toActive) return 'The replacement employee must be active';
  return null;
}

/** Start of today in the server's clock, so today's appointments still move. */
export function startOfToday(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}
