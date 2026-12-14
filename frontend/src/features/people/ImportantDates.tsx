import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cake, Award, CalendarHeart, X, Search, Check, BellRing } from 'lucide-react';
import { api } from '@/shared/api/client';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { displayRole } from '@/features/users/services/users.service';

// Birthdays & join dates: an editor for Admin (Users page) and a reminder card for Admin / GM dashboards.

const VIEW_ROLES = ['ADMIN', 'CEO', 'BDM'];
const EDIT_ROLES = ['ADMIN', 'CEO'];
const REMIND_DAYS = 2;
const roleText = (r: string) => displayRole(r).replace(/_/g, ' ');

type Person = { id: string; name: string; email: string; role: string; birthDate: string | null; joinDate: string | null };
type Event = { userId: string; name: string; role: string; type: 'BIRTHDAY' | 'ANNIVERSARY'; date: string; daysLeft: number; years: number };

const fmtDay = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const whenText = (d: number) => (d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`);
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const eventLabel = (e: Event) =>
  e.type === 'BIRTHDAY' ? 'Birthday' : `${ordinal(e.years)} work anniversary`;

// ─── Dashboard card ─────────────────────────────────────────
export function CelebrationsCard({ days = 30 }: { days?: number }) {
  const { user } = useAuth();
  const allowed = VIEW_ROLES.includes(user?.role ?? '');
  const { data, isLoading } = useQuery({
    queryKey: ['important-dates', 'upcoming', days],
    queryFn: async () => (await api.get('/important-dates/upcoming', { params: { days } })).data.data as Event[],
    enabled: allowed,
    staleTime: 5 * 60 * 1000,
  });
  if (!allowed) return null;

  const events = data ?? [];
  const soon = events.filter((e) => e.daysLeft <= REMIND_DAYS);
  const later = events.filter((e) => e.daysLeft > REMIND_DAYS);
  const canEdit = EDIT_ROLES.includes(user?.role ?? '');

  return (
    <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarHeart className="w-4 h-4 text-brand" />
          <h2 className="text-[15px] font-semibold text-ink">Birthdays &amp; work anniversaries</h2>
          <span className="text-[12px] text-ink-muted">· next {days} days</span>
        </div>
        {canEdit && (
          <Link to="/users" className="text-[12px] text-brand hover:underline whitespace-nowrap">Edit dates</Link>
        )}
      </div>

      {soon.length > 0 && (
        <div className="px-5 py-3 bg-pink-50 border-b border-pink-100 space-y-1.5">
          {soon.map((e) => (
            <div key={e.userId + e.type} className="flex items-center gap-2 text-[13px] text-pink-900">
              <BellRing className="w-4 h-4 shrink-0 text-pink-600" />
              <span>
                <b>{e.name}</b>'s {eventLabel(e).toLowerCase()} is <b>{whenText(e.daysLeft).toLowerCase()}</b>
                {e.daysLeft > 0 && <> · {fmtDay(e.date)}</>}
                {e.daysLeft === 0 && ' 🎉'}
              </span>
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="p-6 text-center text-sm text-ink-muted">Loading…</div>
      ) : events.length === 0 ? (
        <div className="p-6 text-center text-sm text-ink-muted">
          No birthdays or work anniversaries in the next {days} days.
          {canEdit && <> Add dates from <Link to="/users" className="text-brand hover:underline">Users → Birthdays &amp; join dates</Link>.</>}
        </div>
      ) : (
        <ul className="divide-y divide-ink-border max-h-[320px] overflow-auto">
          {[...soon, ...later].map((e) => {
            const Icon = e.type === 'BIRTHDAY' ? Cake : Award;
            return (
              <li key={e.userId + e.type} className="px-5 py-2.5 flex items-center gap-3">
                <div className={cn('w-8 h-8 rounded-full flex items-center justify-center shrink-0',
                  e.type === 'BIRTHDAY' ? 'bg-pink-50 text-pink-600' : 'bg-amber-50 text-amber-600')}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-ink truncate">{e.name}</div>
                  <div className="text-[12px] text-ink-muted truncate">{eventLabel(e)} · {roleText(e.role)}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className={cn('text-[12.5px] font-semibold',
                    e.daysLeft <= REMIND_DAYS ? 'text-pink-600' : 'text-ink')}>{whenText(e.daysLeft)}</div>
                  <div className="text-[11.5px] text-ink-muted">{fmtDay(e.date)}</div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ─── Users page button + editor ─────────────────────────────
export function ImportantDatesButton() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!EDIT_ROLES.includes(user?.role ?? '')) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-ink-border bg-white text-ink
                   text-[13.5px] font-medium hover:bg-ink-bg transition-colors"
      >
        <Cake className="w-4 h-4 text-brand" />
        Birthdays &amp; join dates
      </button>
      {open && <ImportantDatesModal onClose={() => setOpen(false)} />}
    </>
  );
}

function ImportantDatesModal({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState('');
  const { data, isLoading, error } = useQuery({
    queryKey: ['important-dates', 'people'],
    queryFn: async () => (await api.get('/important-dates')).data.data as Person[],
  });
  const people = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q));
  }, [data, search]);

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[760px] w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-5 pb-3 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">Birthdays &amp; join dates</h2>
            <p className="text-[12.5px] text-ink-muted mt-0.5">
              Admin and GM dashboards remind you {REMIND_DAYS} days before each birthday and work anniversary.
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 pb-3">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or email"
              className="w-full h-9 pl-9 pr-3 border border-ink-border rounded-md text-[13.5px] focus:outline-none focus:border-brand"
            />
          </div>
        </div>
        <div className="flex-1 overflow-auto border-t border-ink-border">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-ink-muted">Loading…</div>
          ) : error ? (
            <div className="p-8 text-center text-sm text-red-600">Could not load users. The server might be restarting.</div>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-white z-10">
                <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted border-b border-ink-border">
                  <th className="px-6 py-2 font-semibold">Name</th>
                  <th className="px-2 py-2 font-semibold">Birthday</th>
                  <th className="px-2 py-2 font-semibold">Join date</th>
                  <th className="px-6 py-2" />
                </tr>
              </thead>
              <tbody>
                {people.map((p) => <DatesRow key={p.id} person={p} />)}
                {people.length === 0 && (
                  <tr><td colSpan={4} className="p-8 text-center text-ink-muted">No users found.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        <div className="px-6 py-3 border-t border-ink-border flex justify-end">
          <button onClick={onClose} className="px-4 py-2 text-sm border rounded-md hover:bg-gray-50">Done</button>
        </div>
      </div>
    </div>
  );
}

function DatesRow({ person }: { person: Person }) {
  const qc = useQueryClient();
  const [birth, setBirth] = useState(person.birthDate ?? '');
  const [join, setJoin] = useState(person.joinDate ?? '');
  const [saved, setSaved] = useState({ birth: person.birthDate ?? '', join: person.joinDate ?? '' });
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const dirty = birth !== saved.birth || join !== saved.join;
  const today = new Date().toISOString().slice(0, 10);

  const save = async () => {
    setState('saving');
    try {
      await api.put(`/important-dates/${person.id}`, { birthDate: birth || null, joinDate: join || null });
      setSaved({ birth, join });
      setState('done');
      qc.invalidateQueries({ queryKey: ['important-dates'] });
    } catch {
      setState('error');
    }
  };

  const input = 'h-8 px-2 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand';
  return (
    <tr className="border-b border-ink-border last:border-0">
      <td className="px-6 py-2">
        <div className="font-medium text-ink">{person.name}</div>
        <div className="text-[11.5px] text-ink-muted">{roleText(person.role)}</div>
      </td>
      <td className="px-2 py-2">
        <input type="date" max={today} value={birth} onChange={(e) => { setBirth(e.target.value); setState('idle'); }} className={input} />
      </td>
      <td className="px-2 py-2">
        <input type="date" value={join} onChange={(e) => { setJoin(e.target.value); setState('idle'); }} className={input} />
      </td>
      <td className="px-6 py-2 text-right whitespace-nowrap">
        {state === 'done' && !dirty ? (
          <span className="inline-flex items-center gap-1 text-[12px] text-green-600"><Check className="w-3.5 h-3.5" /> Saved</span>
        ) : (
          <button
            onClick={save}
            disabled={!dirty || state === 'saving'}
            className="px-3 py-1.5 text-[12px] font-medium text-white bg-brand rounded-md hover:bg-brand-hover disabled:opacity-40"
          >
            {state === 'saving' ? 'Saving…' : 'Save'}
          </button>
        )}
        {state === 'error' && <div className="text-[11px] text-red-600 mt-0.5">Failed, try again</div>}
      </td>
    </tr>
  );
}
