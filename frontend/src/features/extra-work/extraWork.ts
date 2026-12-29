import { api } from '@/shared/api/client';

export interface ExtraWork {
  id: string;
  text: string;
  createdAt: string;
  employeeId: string | null;
  employee: { id: string; name: string; role?: string | null; department?: string | null } | null;
}

export const extraWorkService = {
  list: async (params: { from?: string; to?: string; employeeId?: string; mine?: boolean } = {}) => {
    const res = await api.get<{ data: ExtraWork[] }>('/extra-work', {
      params: { from: params.from, to: params.to, employeeId: params.employeeId, mine: params.mine ? '1' : undefined },
    });
    return res.data.data;
  },
  add: async (text: string) => (await api.post<{ data: ExtraWork }>('/extra-work', { text })).data.data,
  remove: async (id: string) => { await api.delete(`/extra-work/${id}`); },
};

/** Start / end of a local YYYY-MM-DD day as ISO (so IST days are not cut at 5:30 AM) */
export const dayStartISO = (ymd: string) => new Date(`${ymd}T00:00:00`).toISOString();
export const dayEndISO = (ymd: string) => new Date(`${ymd}T23:59:59.999`).toISOString();

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (sameDay(d, today)) return 'Today';
  if (sameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}
export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Group entries (already newest first) by local day */
export function groupByDay<T extends { createdAt: string }>(rows: T[]) {
  const out: { day: string; label: string; items: T[] }[] = [];
  for (const r of rows) {
    const day = new Date(r.createdAt).toDateString();
    let g = out[out.length - 1];
    if (!g || g.day !== day) { g = { day, label: dayLabel(r.createdAt), items: [] }; out.push(g); }
    g.items.push(r);
  }
  return out;
}
