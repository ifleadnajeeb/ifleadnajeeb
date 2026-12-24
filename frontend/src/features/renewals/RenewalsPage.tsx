import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Plus, Search, Edit2, Trash2, X, Globe, Phone, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { renewalsService, Renewal, RenewalInput, RENEWAL_ROLES, ALERT_DAYS, daysLeft, dueLabel, fmtDate, addYears, addDays, todayIST } from './renewals';
import { BellRing, CalendarCheck } from 'lucide-react';
import { WhatsAppButton } from './WhatsAppButton';

type Filter = 'ALL' | 'DUE' | 'EXPIRED';

export default function RenewalsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const allowed = RENEWAL_ROLES.includes(String(user?.role || '').toUpperCase());
  const { data = [], isLoading } = useQuery({ queryKey: ['renewals'], queryFn: renewalsService.list, enabled: allowed });
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Renewal | 'new' | null>(null);
  const [busy, setBusy] = useState('');

  const rows = useMemo(() => data.map((r) => ({ ...r, left: daysLeft(r.renewalDate) })), [data]);
  const counts = {
    ALL: rows.length,
    DUE: rows.filter((r) => r.left >= 0 && r.left <= ALERT_DAYS).length,
    EXPIRED: rows.filter((r) => r.left < 0).length,
  };
  const shown = rows
    .filter((r) => filter === 'ALL' || (filter === 'DUE' ? r.left >= 0 && r.left <= ALERT_DAYS : r.left < 0))
    .filter((r) => !q.trim() || `${r.clientName} ${r.domain} ${r.phone}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.left - b.left);

  const refresh = () => qc.invalidateQueries({ queryKey: ['renewals'] });

  const markRenewed = async (r: Renewal) => {
    const next = addYears(r.renewalDate, r.years || 1);
    if (!confirm(`Mark ${r.domain} as renewed?\nNext renewal date: ${fmtDate(next)} (${r.years || 1} year${(r.years || 1) > 1 ? 's' : ''} later)`)) return;
    setBusy(r.id);
    try { await renewalsService.update(r.id, { ...r, purchaseDate: r.renewalDate, renewalDate: next }); await refresh(); }
    catch (e: any) { alert(e?.response?.data?.message || 'Could not update'); }
    finally { setBusy(''); }
  };
  const remove = async (r: Renewal) => {
    if (!confirm(`Delete the renewal for ${r.domain} (${r.clientName})?`)) return;
    setBusy(r.id);
    try { await renewalsService.remove(r.id); await refresh(); }
    catch (e: any) { alert(e?.response?.data?.message || 'Could not delete'); }
    finally { setBusy(''); }
  };

  if (!allowed) return <div className="p-10 text-center text-ink-muted">Renewal Check is available to developers, Admin and GM.</div>;

  const TABS: { k: Filter; label: string; icon: typeof Clock }[] = [
    { k: 'ALL', label: 'All', icon: Globe },
    { k: 'DUE', label: `Due in ${ALERT_DAYS} days`, icon: Clock },
    { k: 'EXPIRED', label: 'Expired', icon: AlertTriangle },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink flex items-center gap-2"><RefreshCw className="w-6 h-6 text-brand" /> Renewal Check</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Client domain and hosting renewals. The renewal date is worked out from the purchase date and period; {ALERT_DAYS} days before it a reminder shows to Admin, GM and the developers.</p>
        </div>
        <button onClick={() => setEditing('new')} className="h-10 px-4 rounded-md bg-brand text-white text-[14px] font-medium hover:bg-brand-hover flex items-center gap-1.5 shadow-sm"><Plus className="w-4 h-4" /> Add Renewal</button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex bg-ink-bg p-1 rounded-lg">
          {TABS.map((t) => (
            <button key={t.k} onClick={() => setFilter(t.k)} className={cn('px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-1.5 transition-all', filter === t.k ? 'bg-white text-brand shadow-sm' : 'text-ink-muted hover:text-ink')}>
              <t.icon className="w-3.5 h-3.5" /> {t.label}
              <span className={cn('px-1.5 rounded-full text-[11px]', t.k === 'EXPIRED' && counts.EXPIRED ? 'bg-red-100 text-red-700' : t.k === 'DUE' && counts.DUE ? 'bg-orange-100 text-orange-700' : 'bg-gray-200 text-ink-muted')}>{counts[t.k]}</span>
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, domain or number…" className="w-full h-10 pl-9 pr-3 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand" />
        </div>
      </div>

      <div className="bg-white border border-ink-border rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead className="bg-ink-bg">
              <tr className="text-left text-[11.5px] uppercase tracking-wider text-ink-muted font-semibold">
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Number</th>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3">Purchase date</th>
                <th className="px-4 py-3">Renewal date</th>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={8} className="px-4 py-10 text-center text-ink-muted">Loading…</td></tr>}
              {!isLoading && shown.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-ink-muted">
                  {rows.length === 0 ? <>No renewals yet. Click <b>Add Renewal</b> to add the first one.</> : 'Nothing here.'}
                </td></tr>
              )}
              {shown.map((r) => (
                <tr key={r.id} className={cn('border-t border-ink-border hover:bg-ink-bg/40', r.left < 0 && 'bg-red-50/40', r.left >= 0 && r.left <= ALERT_DAYS && 'bg-orange-50/40')}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{r.clientName}</div>
                    {r.notes && <div className="text-[12px] text-ink-muted truncate max-w-[220px]" title={r.notes}>{r.notes}</div>}
                  </td>
                  <td className="px-4 py-3 text-ink-muted">{r.phone ? <a href={`tel:${r.phone}`} className="flex items-center gap-1 hover:text-brand"><Phone className="w-3.5 h-3.5" />{r.phone}</a> : '—'}</td>
                  <td className="px-4 py-3"><span className="flex items-center gap-1 text-ink"><Globe className="w-3.5 h-3.5 text-ink-muted" />{r.domain}</span></td>
                  <td className="px-4 py-3 text-ink-muted">{fmtDate(r.purchaseDate || addYears(r.renewalDate, -(r.years || 1)))}</td>
                  <td className="px-4 py-3 font-medium text-ink">{fmtDate(r.renewalDate)}</td>
                  <td className="px-4 py-3 text-ink-muted">{r.years || 1} year{(r.years || 1) > 1 ? 's' : ''}</td>
                  <td className="px-4 py-3">
                    <span className={cn('px-2 py-0.5 rounded-full text-[12px] font-semibold border whitespace-nowrap',
                      r.left < 0 ? 'bg-red-100 text-red-700 border-red-200' : r.left <= ALERT_DAYS ? 'bg-orange-100 text-orange-700 border-orange-200' : 'bg-green-50 text-green-700 border-green-200')}>
                      {r.left > ALERT_DAYS ? `Active · ${dueLabel(r.left)}` : dueLabel(r.left)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {r.phone && <WhatsAppButton r={r} />}
                      <button disabled={busy === r.id} onClick={() => markRenewed(r)} title="Mark as renewed (moves the date forward)" className="h-8 px-2.5 rounded-md border border-green-200 text-green-700 text-[12.5px] font-medium hover:bg-green-50 flex items-center gap-1 disabled:opacity-50"><CheckCircle2 className="w-3.5 h-3.5" /> Renewed</button>
                      <button disabled={busy === r.id} onClick={() => setEditing(r)} title="Edit" className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light hover:text-brand"><Edit2 className="w-4 h-4 mx-auto" /></button>
                      <button disabled={busy === r.id} onClick={() => remove(r)} title="Delete" className="w-8 h-8 rounded-md text-ink-muted hover:bg-red-50 hover:text-red-600"><Trash2 className="w-4 h-4 mx-auto" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <RenewalModal item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />}
    </div>
  );
}

function RenewalModal({ item, onClose, onSaved }: { item?: Renewal; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<RenewalInput>({
    clientName: item?.clientName ?? '', phone: item?.phone ?? '', domain: item?.domain ?? '',
    purchaseDate: item?.purchaseDate ?? (item ? addYears(item.renewalDate, -(item.years || 1)) : todayIST()),
    renewalDate: item?.renewalDate ?? addYears(todayIST(), 1), years: item?.years ?? 1, notes: item?.notes ?? '',
  });
  // renewal date = purchase date + renewal period (always worked out, never typed)
  const renewalDate = f.purchaseDate ? addYears(f.purchaseDate, f.years || 1) : '';
  const remindFrom = renewalDate ? addDays(renewalDate, -ALERT_DAYS) : '';
  const left = renewalDate ? daysLeft(renewalDate) : 0;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof RenewalInput, v: any) => setF((p) => ({ ...p, [k]: v }));
  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10';

  const save = async () => {
    setError('');
    if (!f.clientName.trim()) return setError('Enter the client name.');
    if (!f.domain.trim()) return setError('Enter the domain name.');
    if (!f.purchaseDate) return setError('Pick the purchase date.');
    setSaving(true);
    try {
      const body = { ...f, renewalDate, domain: f.domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') };
      if (item) await renewalsService.update(item.id, body); else await renewalsService.create(body);
      onSaved();
    } catch (e: any) { setError(e?.response?.data?.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[480px] w-full" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-ink flex items-center gap-2"><RefreshCw className="w-4 h-4 text-brand" /> {item ? 'Edit Renewal' : 'Add Renewal'}</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>
        <div className="px-5 py-4 space-y-3.5">
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Client name *</label><input autoFocus value={f.clientName} onChange={(e) => set('clientName', e.target.value)} placeholder="e.g. Hastha Kala" className={input} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Number</label><input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="e.g. 9876543210" className={input} /></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Domain name *</label><input value={f.domain} onChange={(e) => set('domain', e.target.value)} placeholder="e.g. hasthakala.com" className={input} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Purchase date *</label><input type="date" value={f.purchaseDate} max={todayIST()} onChange={(e) => set('purchaseDate', e.target.value)} className={input} /></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Renewal period</label>
              <select value={f.years} onChange={(e) => set('years', Number(e.target.value))} className={cn(input, 'bg-white')}>
                {[1, 2, 3, 5, 10].map((y) => <option key={y} value={y}>{y} year{y > 1 ? 's' : ''}</option>)}
              </select>
            </div>
          </div>
          {renewalDate && (
            <div className="rounded-lg border border-ink-border bg-ink-bg/60 px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[13.5px]">
                <span className="flex items-center gap-1.5 text-ink-muted"><CalendarCheck className="w-4 h-4 text-brand" /> Renewal date <span className="text-[11.5px]">(auto)</span></span>
                <span className="font-semibold text-ink">{fmtDate(renewalDate)} <span className={cn('ml-1 text-[12px] font-medium', left < 0 ? 'text-red-600' : left <= ALERT_DAYS ? 'text-orange-600' : 'text-green-700')}>· {dueLabel(left)}</span></span>
              </div>
              <div className="flex items-start gap-1.5 text-[12.5px] text-orange-800">
                <BellRing className="w-3.5 h-3.5 mt-0.5 shrink-0 text-orange-500" />
                {left <= ALERT_DAYS
                  ? <span>The reminder will show <b>right away</b> on the Admin, GM and developer dashboards.</span>
                  : <span>A reminder will show on the Admin, GM and developer dashboards from <b>{fmtDate(remindFrom)}</b> ({ALERT_DAYS} days before renewal).</span>}
              </div>
            </div>
          )}
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Notes</label><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={300} placeholder="e.g. GoDaddy, hosting + domain" className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px] resize-none focus:outline-none focus:border-brand" /></div>
          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button>
          <button onClick={save} disabled={saving} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover disabled:opacity-50">{saving ? 'Saving…' : item ? 'Save Changes' : 'Add Renewal'}</button>
        </div>
      </div>
    </div>
  );
}
