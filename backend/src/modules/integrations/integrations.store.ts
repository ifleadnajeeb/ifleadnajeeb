import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { EMPTY_STATE, IntegrationKey, IntegrationState, getDef } from './integrations.logic.js';

/**
 * Integration settings, test results and event logs are kept in the existing AuditLog table
 * (entityType 'integration', entityId = integration key), so no new table is needed and every
 * change is also an audit record. The newest row of each kind wins. Secrets are never stored here.
 */

export interface IntegrationSettings {
  enabled: boolean;
  // website
  formKey?: string;
  allowedSites?: string[];
  // website + facebook leads: who new leads go to (null = an Admin)
  ownerId?: string | null;
}

const ENTITY = 'integration';
const A_SETTINGS = 'integration.settings';
const A_TEST = 'integration.test';
const A_EVENT = 'integration.event';

const cache = new Map<string, { at: number; value: IntegrationSettings }>();

function normalize(raw: any): IntegrationSettings {
  const m = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: m.enabled !== false,
    formKey: typeof m.formKey === 'string' ? m.formKey : undefined,
    allowedSites: Array.isArray(m.allowedSites) ? m.allowedSites.filter((x: any) => typeof x === 'string').slice(0, 20) : [],
    ownerId: typeof m.ownerId === 'string' ? m.ownerId : null,
  };
}

export async function getSettings(key: IntegrationKey): Promise<IntegrationSettings> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15000) return hit.value;
  const row = await prisma.auditLog.findFirst({ where: { entityType: ENTITY, entityId: key, action: A_SETTINGS }, orderBy: { createdAt: 'desc' } });
  const value = normalize(row?.metadata);
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Synchronous check for hot paths (WhatsApp send). Uses the cached value; refreshes in the background. */
export function isEnabledCached(key: IntegrationKey): boolean {
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > 15000) void getSettings(key).catch(() => undefined);
  return hit ? hit.value.enabled : true;
}

export async function saveSettings(key: IntegrationKey, value: IntegrationSettings, userId: string, change: string) {
  const v = normalize(value);
  await prisma.auditLog.create({ data: { userId, action: A_SETTINGS, entityType: ENTITY, entityId: key, metadata: { ...v, change } as any } });
  cache.set(key, { at: Date.now(), value: v });
  return v;
}

export async function recordTest(key: IntegrationKey, userId: string | null, ok: boolean, account: string | null, error: string | null, detail?: Record<string, unknown>) {
  await prisma.auditLog.create({ data: { userId, action: A_TEST, entityType: ENTITY, entityId: key, metadata: { ok, account, error, ...(detail ?? {}) } as any } });
}

/** One processed (or rejected) external event, e.g. a website enquiry or a Razorpay payment. */
export async function logEvent(key: IntegrationKey, event: string, ok: boolean, detail: Record<string, unknown> = {}, ref?: string) {
  await prisma.auditLog.create({
    data: { userId: null, action: A_EVENT, entityType: ENTITY, entityId: key, metadata: { event, ok, ref: ref ?? null, ...detail } as any },
  }).catch((e) => console.error('[integrations] log failed', e));
}

/** True when an event with this reference was already processed (webhook retries, duplicates). */
export async function seenEvent(key: IntegrationKey, ref: string): Promise<boolean> {
  const row = await prisma.auditLog.findFirst({
    where: { entityType: ENTITY, entityId: key, action: A_EVENT, metadata: { path: ['ref'], equals: ref } },
    select: { id: true },
  });
  return Boolean(row);
}

export async function getState(key: IntegrationKey): Promise<IntegrationState> {
  const [settings, test, sync, lastEvent] = await Promise.all([
    getSettings(key),
    prisma.auditLog.findFirst({ where: { entityType: ENTITY, entityId: key, action: A_TEST }, orderBy: { createdAt: 'desc' } }),
    prisma.auditLog.findFirst({ where: { entityType: ENTITY, entityId: key, action: A_EVENT, metadata: { path: ['ok'], equals: true } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    prisma.auditLog.findFirst({ where: { entityType: ENTITY, entityId: key, action: A_EVENT }, orderBy: { createdAt: 'desc' } }),
  ]);
  const t: any = test?.metadata ?? null;
  const e: any = lastEvent?.metadata ?? null;
  const lastEventError = e && e.ok === false && lastEvent!.createdAt > (test?.createdAt ?? new Date(0)) ? `${e.event}: ${e.error ?? 'failed'}` : null;
  return {
    ...EMPTY_STATE,
    enabled: settings.enabled,
    account: t?.account ?? null,
    lastTestAt: test?.createdAt.toISOString() ?? null,
    lastTestOk: t ? Boolean(t.ok) : null,
    lastError: (t && !t.ok ? t.error : null) ?? lastEventError,
    lastSyncAt: sync?.createdAt.toISOString() ?? null,
  };
}

export async function getLogs(key: IntegrationKey, take = 50) {
  const rows = await prisma.auditLog.findMany({
    where: { entityType: ENTITY, entityId: key },
    orderBy: { createdAt: 'desc' }, take,
    include: { user: { select: { name: true } } },
  });
  return rows.map((r) => {
    const m: any = r.metadata ?? {};
    const kind = r.action === A_TEST ? 'test' : r.action === A_SETTINGS ? 'settings' : 'event';
    const text = kind === 'test' ? (m.ok ? `Test passed${m.account ? ` · ${m.account}` : ''}` : `Test failed: ${m.error ?? 'unknown error'}`)
      : kind === 'settings' ? String(m.change ?? 'Settings changed')
      : `${m.event}${m.summary ? ` · ${m.summary}` : ''}${m.error ? ` · ${m.error}` : ''}`;
    return { id: r.id, at: r.createdAt.toISOString(), kind, ok: kind === 'settings' ? true : Boolean(m.ok), text, by: r.user?.name ?? (kind === 'event' ? 'System' : null) };
  });
}

/** Names of required server variables that are missing. Values are never returned. */
export function missingEnv(key: IntegrationKey): string[] {
  const def = getDef(key)!;
  return def.env.filter((n) => !(env as any)[n]);
}
