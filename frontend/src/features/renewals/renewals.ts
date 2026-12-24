import { api } from '@/shared/api/client';

export type Renewal = {
  id: string; clientName: string; phone: string; domain: string;
  renewalDate: string; years: number; notes?: string;
  createdById?: string; createdByName?: string; updatedAt?: string;
};
export type RenewalInput = Pick<Renewal, 'clientName' | 'phone' | 'domain' | 'renewalDate' | 'years' | 'notes'>;

export const RENEWAL_ROLES = ['ADMIN', 'CEO', 'BDM', 'GM', 'WEB_DEVELOPER', 'SOFTWARE_DEVELOPER'];
export const ALERT_DAYS = 30;

export const renewalsService = {
  list: async () => (await api.get<{ data: Renewal[] }>('/renewals')).data.data,
  create: async (b: RenewalInput) => (await api.post<{ data: Renewal }>('/renewals', b)).data.data,
  update: async (id: string, b: RenewalInput) => (await api.put<{ data: Renewal }>(`/renewals/${id}`, b)).data.data,
  remove: async (id: string) => (await api.delete(`/renewals/${id}`)).data,
};

/** Today in India time, as YYYY-MM-DD */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Whole days from today until the renewal date (negative = overdue) */
export function daysLeft(date: string) {
  const a = Date.parse(todayIST() + 'T00:00:00Z');
  const b = Date.parse(date + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

/** Same day, N years later (29 Feb falls back to 28 Feb) */
export function addYears(date: string, years: number) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y + years, m - 1, d));
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0);
  return t.toISOString().slice(0, 10);
}

export const fmtDate = (d: string) => d.split('-').reverse().join('/');

export function dueLabel(n: number) {
  if (n < 0) return `Expired ${-n} day${n === -1 ? '' : 's'} ago`;
  if (n === 0) return 'Expires today';
  return `${n} day${n === 1 ? '' : 's'} left`;
}
