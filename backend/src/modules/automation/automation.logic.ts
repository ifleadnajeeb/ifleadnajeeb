import { z } from 'zod';

/**
 * CRM Automation Engine: rule shape, validation and condition checks (pure; unit-tested).
 * Rules only describe what to do. Every action is carried out by the CRM's existing services
 * acting as the person who last saved the rule, so permissions and lead rules still apply.
 */

export const TRIGGERS = [
  { key: 'new_lead', label: 'New lead', entity: 'lead' },
  { key: 'new_whatsapp_enquiry', label: 'New WhatsApp enquiry', entity: 'lead' },
  { key: 'lead_status_changed', label: 'Lead status changed', entity: 'lead' },
  { key: 'followup_due', label: 'Follow-up due', entity: 'any' },
  { key: 'appointment_created', label: 'Appointment created', entity: 'any' },
  { key: 'customer_inactive', label: 'Customer inactive', entity: 'lead' },
  { key: 'payment_received', label: 'Payment received', entity: 'customer' },
  { key: 'employee_reassignment', label: 'Employee reassignment', entity: 'any' },
] as const;
export type TriggerKey = (typeof TRIGGERS)[number]['key'];
export const TRIGGER_KEYS = TRIGGERS.map((t) => t.key) as [TriggerKey, ...TriggerKey[]];
export const triggerLabel = (k: string) => TRIGGERS.find((t) => t.key === k)?.label ?? k;

export const ACTION_TYPES = ['assign_lead', 'create_task', 'create_followup', 'notify', 'notify_admin', 'send_template', 'update_lead'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
export const LEAD_ONLY_ACTIONS: ActionType[] = ['assign_lead', 'update_lead'];

export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST', 'COMPLETED', 'PROPOSAL_REQUESTED', 'PROPOSAL_GIVEN', 'PENDING', 'FIRST_FOLLOWUP', 'LATER_FOLLOWUP'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'HOT'] as const;
const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
const text = (max: number) => z.string().trim().min(1).max(max);
const assignee = z.string().trim().min(1).max(40); // 'owner' or a user id

export const ActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('assign_lead'), userIds: z.array(z.string().min(1).max(40)).min(1).max(20) }),
  z.object({ type: z.literal('create_task'), title: text(150), description: z.string().max(1000).optional(), priority: z.enum(TASK_PRIORITIES).default('MEDIUM'), dueInDays: z.number().int().min(0).max(90).default(1), assignTo: assignee.default('owner') }),
  z.object({ type: z.literal('create_followup'), title: text(150), notes: z.string().max(1000).optional(), dueInDays: z.number().int().min(0).max(90).default(1), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('10:00'), assignTo: assignee.default('owner') }),
  z.object({ type: z.literal('notify'), to: assignee, title: text(120), body: z.string().max(500).optional() }),
  z.object({ type: z.literal('notify_admin'), title: text(120), body: z.string().max(500).optional() }),
  z.object({ type: z.literal('send_template'), name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Template names use lowercase letters, numbers and _'), language: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/).default('en'), params: z.array(z.string().max(200)).max(10).default([]) }),
  z.object({ type: z.literal('update_lead'), status: z.enum(LEAD_STATUSES).optional(), priority: z.enum(PRIORITIES).optional() }),
]);
export type Action = z.infer<typeof ActionSchema>;

export const ConditionsSchema = z.object({
  services: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  statuses: z.array(z.enum(LEAD_STATUSES)).max(10).optional(),
  employee: z.enum(['active', 'inactive_or_none']).optional(),
  response: z.enum(['customer_waiting', 'no_reply', 'never_messaged']).optional(),
  inactiveDays: z.number().int().min(1).max(365).optional(),
  payment: z.enum(['paid', 'pending', 'failed', 'none']).optional(),
  consent: z.enum(['not_opted_out', 'gave_consent']).optional(),
}).strict();
export type Conditions = z.infer<typeof ConditionsSchema>;

export const TriggerConfigSchema = z.object({
  days: z.number().int().min(1).max(365).optional(),           // customer_inactive
  toStatuses: z.array(z.enum(LEAD_STATUSES)).max(10).optional(), // lead_status_changed
}).strict();

export const RuleInputSchema = z.object({
  name: text(100),
  trigger: z.enum(TRIGGER_KEYS),
  triggerConfig: TriggerConfigSchema.default({}),
  conditions: ConditionsSchema.default({}),
  actions: z.array(ActionSchema).min(1, 'Add at least one action').max(5),
  enabled: z.boolean().default(true),
}).superRefine((r, ctx) => {
  const entity = TRIGGERS.find((t) => t.key === r.trigger)!.entity;
  if (entity === 'customer') {
    r.actions.forEach((a, i) => {
      if (LEAD_ONLY_ACTIONS.includes(a.type)) ctx.addIssue({ code: 'custom', path: ['actions', i], message: `"${a.type === 'assign_lead' ? 'Assign lead' : 'Update lead'}" cannot run on a payment (it has no lead)` });
    });
  }
  if (r.trigger === 'customer_inactive' && !r.triggerConfig.days) ctx.addIssue({ code: 'custom', path: ['triggerConfig', 'days'], message: 'Enter after how many days without contact' });
  r.actions.forEach((a, i) => {
    if (a.type === 'update_lead' && !a.status && !a.priority) ctx.addIssue({ code: 'custom', path: ['actions', i], message: 'Choose a status or a priority' });
  });
  const assigns = r.actions.filter((a) => a.type === 'assign_lead').length;
  if (assigns > 1) ctx.addIssue({ code: 'custom', path: ['actions'], message: 'Use only one "Assign lead" action' });
  if (r.trigger === 'employee_reassignment' && assigns) ctx.addIssue({ code: 'custom', path: ['actions'], message: '"Assign lead" cannot run on a reassignment (it would reassign again)' });
});
export type RuleInput = z.infer<typeof RuleInputSchema>;

/* ───────────── Conditions ───────────── */

export interface Facts {
  service: string | null;
  leadStatus: string | null;
  ownerActive: boolean | null;  // null = no owner
  lastMessageDirection: 'IN' | 'OUT' | null; // last WhatsApp message (notes ignored); null = never messaged
  lastInteractionAt: Date | null;
  paymentStatus: 'paid' | 'pending' | 'failed' | null;
  optedOut: boolean;
  formConsent: boolean;
}

const norm = (s: string) => s.trim().toLowerCase();

/** All set conditions must hold. Returns the first one that fails, in plain words. */
export function checkConditions(c: Conditions, f: Facts, now = new Date()): { ok: true } | { ok: false; reason: string } {
  if (c.services?.length && !(f.service && f.service.split(',').some((x) => c.services!.map(norm).includes(norm(x))))) return { ok: false, reason: `service is ${f.service ?? 'not known'}` };
  if (c.statuses?.length && !(f.leadStatus && c.statuses.includes(f.leadStatus as any))) return { ok: false, reason: `lead status is ${f.leadStatus ?? 'none'}` };
  if (c.employee === 'active' && f.ownerActive !== true) return { ok: false, reason: f.ownerActive === null ? 'nobody is assigned' : 'the assigned employee is inactive' };
  if (c.employee === 'inactive_or_none' && f.ownerActive === true) return { ok: false, reason: 'the assigned employee is active' };
  if (c.response === 'customer_waiting' && f.lastMessageDirection !== 'IN') return { ok: false, reason: 'the customer is not waiting for a reply' };
  if (c.response === 'no_reply' && f.lastMessageDirection !== 'OUT') return { ok: false, reason: 'the customer has replied' };
  if (c.response === 'never_messaged' && f.lastMessageDirection !== null) return { ok: false, reason: 'the customer has a WhatsApp chat' };
  if (c.inactiveDays) {
    const days = f.lastInteractionAt ? (now.getTime() - f.lastInteractionAt.getTime()) / 86400e3 : Infinity;
    if (days < c.inactiveDays) return { ok: false, reason: `last contact was ${Math.floor(days)} day(s) ago` };
  }
  if (c.payment === 'none' ? f.paymentStatus !== null : c.payment && f.paymentStatus !== c.payment) return { ok: false, reason: `payment is ${f.paymentStatus ?? 'none'}` };
  if (c.consent === 'not_opted_out' && f.optedOut) return { ok: false, reason: 'the customer sent STOP' };
  if (c.consent === 'gave_consent' && (!f.formConsent || f.optedOut)) return { ok: false, reason: f.optedOut ? 'the customer sent STOP' : 'no marketing consent on record' };
  return { ok: true };
}

/** Fill {name}, {phone}, {service}, {status}, {owner} in action text. Unknown placeholders stay as typed. */
export function fill(template: string, v: Record<string, string | null | undefined>): string {
  return template.replace(/\{(name|phone|service|status|owner)\}/g, (m, k) => (v[k] ?? '').toString() || m.replace(/[{}]/g, ''));
}

/** Pick the next person for "Assign lead": the one with the fewest open leads, ties in list order. */
export function pickAssignee(candidates: { id: string; active: boolean; openLeads: number }[]): string | null {
  const ok = candidates.filter((c) => c.active);
  if (!ok.length) return null;
  if (ok.length === 1) return ok[0].id;
  let best = ok[0];
  for (const c of ok) if (c.openLeads < best.openLeads) best = c;
  return best.id;
}

/* ───────────── Run steps ───────────── */

export interface Step { i: number; type: ActionType; status: 'done' | 'failed' | 'skipped'; message: string; at: string }

/** Overall run status from its steps: any failure = failed; all skipped = skipped. */
export function runStatus(steps: Step[]): 'success' | 'failed' | 'skipped' {
  if (steps.some((s) => s.status === 'failed')) return 'failed';
  if (steps.length && steps.every((s) => s.status === 'skipped')) return 'skipped';
  return 'success';
}

/** Steps a retry should run again: never the ones already done, so nothing happens twice. */
export function stepsToRetry(steps: Step[]): number[] {
  return steps.filter((s) => s.status === 'failed').map((s) => s.i);
}

/** Short summaries for the rules table. */
export function describeConditions(c: Conditions, cfg: z.infer<typeof TriggerConfigSchema> = {}): string {
  const out: string[] = [];
  if (cfg.days) out.push(`no contact for ${cfg.days} days`);
  if (cfg.toStatuses?.length) out.push(`changed to ${cfg.toStatuses.map((s) => s.toLowerCase().replace(/_/g, ' ')).join(' / ')}`);
  if (c.services?.length) out.push(`service: ${c.services.join(', ')}`);
  if (c.statuses?.length) out.push(`status: ${c.statuses.map((s) => s.toLowerCase().replace(/_/g, ' ')).join(', ')}`);
  if (c.employee) out.push(c.employee === 'active' ? 'employee active' : 'employee inactive or none');
  if (c.response) out.push({ customer_waiting: 'customer waiting for reply', no_reply: 'customer has not replied', never_messaged: 'no WhatsApp chat yet' }[c.response]);
  if (c.inactiveDays) out.push(`last contact ${c.inactiveDays}+ days ago`);
  if (c.payment) out.push(`payment: ${c.payment}`);
  if (c.consent) out.push(c.consent === 'gave_consent' ? 'gave marketing consent' : 'not opted out (no STOP)');
  return out.join(' · ') || 'Always';
}

export function describeAction(a: Action): string {
  switch (a.type) {
    case 'assign_lead': return a.userIds.length > 1 ? `Assign lead (share between ${a.userIds.length} people)` : 'Assign lead';
    case 'create_task': return `Create task "${a.title}"`;
    case 'create_followup': return `Create follow-up "${a.title}" in ${a.dueInDays} day(s)`;
    case 'notify': return `Notify ${a.to === 'owner' ? 'owner' : a.to === 'admins' ? 'Admins' : a.to === 'gms' ? 'GMs' : 'a user'}`;
    case 'notify_admin': return 'Notify Admin';
    case 'send_template': return `Send WhatsApp template "${a.name}"`;
    case 'update_lead': return `Update lead${a.status ? ` → ${a.status.toLowerCase().replace(/_/g, ' ')}` : ''}${a.priority ? ` · ${a.priority.toLowerCase()} priority` : ''}`;
  }
}
