import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clock, AlertCircle, Calendar as CalIcon, CheckCircle2, ListTodo, Search, Phone, MessageCircle, CalendarClock,
  MoreVertical, XCircle, User, Check,
} from 'lucide-react';
import { followupsService, Followup } from '../services/followups.service';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';
import { FollowUpModal } from '@/features/leads/components/FollowUpModal';
import { WhatsAppModal } from '@/features/leads/components/WhatsAppModal';
import { ClientProfile } from '@/features/leads/components/ClientProfile';
import { useAuth } from '@/app/providers/auth-provider';

type Group = 'pending' | 'overdue' | 'today' | 'upcoming' | 'completed' | 'cancelled';

const TABS: { id: Exclude<Group, 'cancelled'>; label: string; sub: string; icon: any; tint: string }[] = [
  { id: 'pending',   label: 'All',       sub: 'All open follow-ups', icon: ListTodo,     tint: 'text-ink' },
  { id: 'overdue',   label: 'Overdue',   sub: 'Past due',            icon: AlertCircle,  tint: 'text-danger' },
  { id: 'today',     label: 'Today',     sub: 'Due today',           icon: Clock,        tint: 'text-amber-600' },
  { id: 'upcoming',  label: 'Upcoming',  sub: 'Scheduled',           icon: CalIcon,      tint: 'text-brand' },
  { id: 'completed', label: 'Completed', sub: 'Done',                icon: CheckCircle2, tint: 'text-emerald-600' },
];

/* ───────── India-time date helpers ───────── */
const TZ = 'Asia/Kolkata';
const IST_MS = 5.5 * 3600_000;
const dayKey = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dateLong = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** A Date for "N days from today at HH:MM India time". */
function istAt(daysFromToday: number, hh: number, mm = 0) {
  const today = dayKey(new Date());
  const d = new Date(`${today}T00:00:00+05:30`);
  return new Date(d.getTime() + daysFromToday * 86400_000 + (hh * 60 + mm) * 60_000);
}
function sectionOf(iso: string): { key: string; label: string; tone: string } {
  const k = dayKey(new Date(iso)), today = dayKey(new Date()), tomorrow = dayKey(new Date(Date.now() + 86400_000));
  if (k < today) return { key: 'overdue', label: 'Overdue', tone: 'text-danger' };
  if (k === today) return { key: today, label: 'Today', tone: 'text-amber-700' };
  if (k === tomorrow) return { key: k, label: 'Tomorrow', tone: 'text-ink' };
  return { key: k, label: dateLong(iso), tone: 'text-ink' };
}
function lateText(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${mins} min late`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h late`;
  const d = Math.floor(mins / 1440);
  return `${d} day${d > 1 ? 's' : ''} late`;
}
const errMsg = (e: any) => e?.response?.data?.message || 'Please try again.';

export default function FollowupsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [showMine, setShowMine] = useState(false);
  const [group, setGroup] = useState<Group>('pending');
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [doneLead, setDoneLead] = useState<{ id: string; name: string } | null>(null);
  const [waLead, setWaLead] = useState<{ id: string; name: string; phone: string | null } | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState<Followup | null>(null);
  const [cancelling, setCancelling] = useState<Followup | null>(null);

  useEffect(() => { const t = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [searchText]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['followups', group, page, showMine, user?.id, search],
    queryFn: () => followupsService.list({ group, page, pageSize: 50, search: search || undefined, assignedToId: showMine ? user?.id : undefined }),
  });
  const counts = data?.meta.counts;
  const refresh = () => qc.invalidateQueries({ queryKey: ['followups'] });

  // With a lead: the same follow-up form as the Leads page (records the result and books the next one).
  const onDone = async (f: Followup) => {
    if (f.lead) { setDoneLead({ id: f.lead.id, name: f.lead.name }); return; }
    setBusy(f.id);
    try { await followupsService.complete(f.id, {}); refresh(); toast('Follow-up done', f.title, 'success'); }
    catch (e) { toast('Could not save', errMsg(e), 'error'); }
    finally { setBusy(null); }
  };
  const call = (f: Followup) => { if (f.lead?.phone) window.location.href = `tel:+${f.lead.phone.replace(/\D/g, '')}`; };

  const rows = data?.data ?? [];
  const pendingView = group !== 'completed' && group !== 'cancelled';
  // pending views are grouped by day
  const sections: { key: string; label: string; tone: string; items: Followup[] }[] = [];
  for (const f of rows) {
    const s = pendingView ? sectionOf(f.dueAt) : { key: 'all', label: '', tone: '' };
    const last = sections[sections.length - 1];
    if (last && last.key === s.key) last.items.push(f); else sections.push({ ...s, items: [f] });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Follow-ups</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Every scheduled call and reminder, with what to do next</p>
        </div>
        <label className="flex items-center gap-2 cursor-pointer text-[13px] font-medium text-ink bg-white border border-ink-border px-3 py-2 rounded-lg shadow-sm hover:border-brand/40 transition-colors">
          <input type="checkbox" checked={showMine} onChange={(e) => { setShowMine(e.target.checked); setPage(1); }} className="w-4 h-4 rounded border-gray-300 text-brand focus:ring-brand" />
          Only My Follow-ups
        </label>
      </div>

      {/* group cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => { setGroup(t.id); setPage(1); }} aria-pressed={group === t.id}
              className={cn('bg-white border rounded-xl px-3.5 py-3 text-left shadow-sm transition-all',
                group === t.id ? 'border-brand ring-1 ring-brand' : 'border-ink-border hover:border-brand/40')}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[13px] text-ink-muted">{t.label}</span>
                <Icon className={cn('w-4 h-4', t.tint)} />
              </div>
              <strong className="block text-[26px] font-bold text-ink leading-tight">{counts?.[t.id] ?? 0}</strong>
              <span className="block text-[12px] text-ink-muted">{t.sub}</span>
            </button>
          );
        })}
      </div>

      {/* search */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search by lead name, phone or follow-up title"
            className="w-full h-10 pl-9 pr-3 border border-ink-border rounded-lg text-[13.5px] bg-white focus:outline-none focus:border-brand" />
        </div>
        <button onClick={() => { setGroup(group === 'cancelled' ? 'pending' : 'cancelled'); setPage(1); }}
          className={cn('text-[12.5px] font-medium', group === 'cancelled' ? 'text-brand' : 'text-ink-muted hover:text-ink')}>
          {group === 'cancelled' ? '← Back to open follow-ups' : `Cancelled (${counts?.cancelled ?? 0})`}
        </button>
      </div>

      {/* list */}
      <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
        {isLoading && <div className="py-12 text-center text-ink-muted text-sm">Loading…</div>}
        {error && <div className="py-12 text-center text-danger text-sm">Failed to load follow-ups.</div>}
        {data && rows.length === 0 && (
          <div className="py-16 text-center">
            <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
            <p className="text-ink text-sm font-medium">{search ? 'No follow-ups match your search.' : group === 'pending' ? 'No open follow-ups. All caught up!' : 'No follow-ups in this group.'}</p>
          </div>
        )}

        {sections.map((s) => (
          <section key={s.key}>
            {s.label && (
              <div className={cn('px-4 sm:px-5 py-2 bg-ink-bg border-b border-ink-border text-[12px] font-semibold uppercase tracking-wide flex items-center gap-2', s.tone)}>
                {s.label}<span className="text-ink-muted font-normal normal-case">· {s.items.length}</span>
              </div>
            )}
            <ul className="divide-y divide-ink-border">
              {s.items.map((f) => (
                <Row key={f.id} f={f} busy={busy === f.id}
                  onDone={() => onDone(f)} onCall={() => call(f)}
                  onWhatsApp={() => f.lead && setWaLead({ id: f.lead.id, name: f.lead.name, phone: f.lead.phone })}
                  onReschedule={() => setRescheduling(f)} onCancel={() => setCancelling(f)}
                  onOpenLead={() => f.lead && setProfileId(f.lead.id)} />
              ))}
            </ul>
          </section>
        ))}

        {data && data.meta.totalPages > 1 && (
          <div className="border-t border-ink-border px-5 py-3 flex items-center justify-between">
            <span className="text-[12px] text-ink-muted">Page {data.meta.page} of {data.meta.totalPages} · {data.meta.total} follow-ups</span>
            <div className="flex gap-2">
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border border-ink-border rounded text-[12px] disabled:opacity-40">Previous</button>
              <button disabled={page >= data.meta.totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border border-ink-border rounded text-[12px] disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </div>

      <FollowUpModal lead={doneLead} onClose={() => setDoneLead(null)} onSuccess={refresh} />
      <WhatsAppModal lead={waLead} onClose={() => setWaLead(null)} />
      <ClientProfile leadId={profileId} onClose={() => setProfileId(null)} />
      {rescheduling && <RescheduleModal f={rescheduling} onClose={() => setRescheduling(null)} onSaved={refresh} />}
      {cancelling && <CancelModal f={cancelling} onClose={() => setCancelling(null)} onSaved={refresh} />}
    </div>
  );
}

/* ───────── one follow-up ───────── */

function Row({ f, busy, onDone, onCall, onWhatsApp, onReschedule, onCancel, onOpenLead }: {
  f: Followup; busy: boolean; onDone: () => void; onCall: () => void; onWhatsApp: () => void; onReschedule: () => void; onCancel: () => void; onOpenLead: () => void;
}) {
  const pending = f.status === 'PENDING';
  const overdue = pending && new Date(f.dueAt) < new Date();
  const pastDay = overdue && dayKey(new Date(f.dueAt)) < dayKey(new Date()); // red only for an earlier day
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  const note = f.notes || f.description;
  const iconBtn = 'w-9 h-9 rounded-lg border border-ink-border bg-white flex items-center justify-center hover:border-brand hover:text-brand transition-colors disabled:opacity-30 disabled:hover:border-ink-border disabled:hover:text-ink';

  return (
    <li className={cn('px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center gap-3', pastDay && 'bg-red-50/40')}>
      {/* time */}
      <div className="md:w-[96px] shrink-0 flex md:flex-col items-center md:items-start gap-2 md:gap-0.5">
        <span className={cn('text-[15px] font-semibold', pastDay ? 'text-danger' : overdue ? 'text-amber-700' : pending ? 'text-ink' : 'text-ink-muted')}>{time(f.dueAt)}</span>
        {overdue && <span className={cn('text-[11.5px] font-medium', pastDay ? 'text-danger' : 'text-amber-700')}>{new Date(f.dueAt).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' })} · {lateText(f.dueAt)}</span>}
        {!pending && <span className="text-[11.5px] text-ink-muted">{new Date(f.dueAt).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' })}</span>}
      </div>

      {/* details */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          {f.lead ? (
            <button onClick={onOpenLead} className="text-[14.5px] font-semibold text-ink hover:text-brand text-left">{f.lead.name}</button>
          ) : <span className="text-[14.5px] font-semibold text-ink">{f.title}</span>}
          {f.lead?.phone && <span className="text-[12.5px] text-ink-muted">{f.lead.phone}</span>}
          {f.status === 'COMPLETED' && <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-emerald-100 text-emerald-700">Done</span>}
          {f.status === 'CANCELLED' && <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-gray-100 text-gray-600">Cancelled</span>}
          {overdue && (pastDay ? <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-red-100 text-red-700">Overdue</span> : <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-800">Late</span>)}
        </div>
        {f.lead && <div className="text-[13px] text-ink mt-0.5">{f.title}</div>}
        {note && (
          <button onClick={() => setMore(!more)} className={cn('text-[12.5px] text-ink-muted mt-0.5 text-left block max-w-full', !more && 'truncate')} title={more ? undefined : 'Show full note'}>
            {note}
          </button>
        )}
        {f.result && !pending && <div className="text-[12.5px] text-emerald-700 mt-0.5">Result: {f.result}{f.completedAt ? ` · ${dateTime(f.completedAt)}` : ''}</div>}
        <div className="flex items-center gap-3 text-[12px] text-ink-muted mt-1 flex-wrap">
          <span className="inline-flex items-center gap-1"><User className="w-3.5 h-3.5" />{f.assignedTo?.name ?? 'Unassigned'}</span>
          {f.lead?.service && <span>{f.lead.service}</span>}
        </div>
      </div>

      {/* actions */}
      {pending && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button onClick={onDone} disabled={busy}
            className="h-9 px-3.5 rounded-lg bg-brand text-white text-[13px] font-medium hover:bg-brand-hover inline-flex items-center gap-1.5 disabled:opacity-50">
            <Check className="w-4 h-4" />{busy ? 'Saving…' : 'Done'}
          </button>
          <button onClick={onCall} disabled={!f.lead?.phone} className={iconBtn} title="Call" aria-label={`Call ${f.lead?.name ?? ''}`}><Phone className="w-4 h-4" /></button>
          <button onClick={onWhatsApp} disabled={!f.lead?.phone} className={iconBtn} title="WhatsApp" aria-label={`WhatsApp ${f.lead?.name ?? ''}`}><MessageCircle className="w-4 h-4" /></button>
          <button onClick={onReschedule} className={iconBtn} title="Reschedule" aria-label="Reschedule"><CalendarClock className="w-4 h-4" /></button>
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenu(!menu)} className={iconBtn} title="More" aria-label="More actions"><MoreVertical className="w-4 h-4" /></button>
            {menu && (
              <div className="absolute right-0 top-10 z-20 w-48 bg-white border border-ink-border rounded-lg shadow-lg py-1 text-[13px]">
                {f.lead && <button onClick={() => { setMenu(false); onOpenLead(); }} className="w-full text-left px-3 py-2 hover:bg-gray-50 flex items-center gap-2"><User className="w-4 h-4" />Open lead profile</button>}
                <button onClick={() => { setMenu(false); onCancel(); }} className="w-full text-left px-3 py-2 hover:bg-red-50 text-red-700 flex items-center gap-2"><XCircle className="w-4 h-4" />Cancel follow-up</button>
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/* ───────── reschedule & cancel ───────── */

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="bg-white w-full sm:max-w-[420px] rounded-t-2xl sm:rounded-xl shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border font-semibold text-ink text-[15px]">{title}</div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function RescheduleModal({ f, onClose, onSaved }: { f: Followup; onClose: () => void; onSaved: () => void }) {
  const quick: { label: string; at: () => Date }[] = [
    { label: 'In 1 hour', at: () => new Date(Math.ceil((Date.now() + 3600_000) / 300_000) * 300_000) },
    { label: 'Tomorrow 10 am', at: () => istAt(1, 10) },
    { label: 'In 3 days', at: () => istAt(3, 10) },
    { label: 'Next week', at: () => istAt(7, 10) },
  ];
  const tomorrow = istAt(1, 10);
  const [date, setDate] = useState(dayKey(tomorrow));
  const [hm, setHm] = useState('10:00');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (at: Date) => {
    setSaving(true);
    try {
      await followupsService.reschedule(f.id, { dueAt: at.toISOString(), reason: reason.trim() || undefined });
      toast('Follow-up rescheduled', `${f.lead?.name ?? f.title} → ${dateTime(at.toISOString())}`, 'success');
      onSaved(); onClose();
    } catch (e) { toast('Could not reschedule', errMsg(e), 'error'); }
    finally { setSaving(false); }
  };
  return (
    <Dialog title={`Reschedule · ${f.lead?.name ?? f.title}`} onClose={onClose}>
      <p className="text-[12.5px] text-ink-muted mb-3">Now due {dateTime(f.dueAt)}</p>
      <div className="grid grid-cols-2 gap-2 mb-4">
        {quick.map((q) => (
          <button key={q.label} disabled={saving} onClick={() => save(q.at())} className="h-10 rounded-lg border border-ink-border text-[13px] font-medium hover:border-brand hover:text-brand disabled:opacity-50">{q.label}</button>
        ))}
      </div>
      <div className="text-[12px] font-medium text-ink-muted mb-1.5">Or choose a date and time</div>
      <div className="flex gap-2 mb-3">
        <input type="date" value={date} min={dayKey(new Date())} onChange={(e) => setDate(e.target.value)} className="flex-1 h-10 px-2 border border-ink-border rounded-md text-[13px]" />
        <input type="time" value={hm} onChange={(e) => setHm(e.target.value)} className="w-[120px] h-10 px-2 border border-ink-border rounded-md text-[13px]" />
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional), e.g. customer asked to call later" className="w-full h-10 px-3 border border-ink-border rounded-md text-[13px] mb-4" />
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="h-9 px-4 rounded-md border border-ink-border text-[13px]">Close</button>
        <button disabled={saving || !date || !hm} onClick={() => save(new Date(`${date}T${hm}:00+05:30`))} className="h-9 px-4 rounded-md bg-brand text-white text-[13px] font-medium disabled:opacity-50">{saving ? 'Saving…' : 'Save new time'}</button>
      </div>
    </Dialog>
  );
}

function CancelModal({ f, onClose, onSaved }: { f: Followup; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await followupsService.cancel(f.id, { reason: reason.trim() || undefined }); toast('Follow-up cancelled', f.lead?.name ?? f.title, 'success'); onSaved(); onClose(); }
    catch (e) { toast('Could not cancel', errMsg(e), 'error'); }
    finally { setSaving(false); }
  };
  return (
    <Dialog title="Cancel this follow-up?" onClose={onClose}>
      <p className="text-[13px] text-ink mb-3"><strong>{f.lead?.name ?? f.title}</strong> · due {dateTime(f.dueAt)}</p>
      <p className="text-[12.5px] text-ink-muted mb-3">It stays in the lead's history (nothing is deleted). You can see it under Cancelled.</p>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional)" className="w-full h-10 px-3 border border-ink-border rounded-md text-[13px] mb-4" />
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="h-9 px-4 rounded-md border border-ink-border text-[13px]">Keep it</button>
        <button disabled={saving} onClick={save} className="h-9 px-4 rounded-md bg-red-600 text-white text-[13px] font-medium disabled:opacity-50">{saving ? 'Cancelling…' : 'Cancel follow-up'}</button>
      </div>
    </Dialog>
  );
}
