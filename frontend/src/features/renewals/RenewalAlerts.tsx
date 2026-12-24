import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Globe, Phone, ChevronRight, RefreshCw, BellRing } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { WhatsAppButton } from './WhatsAppButton';
import { renewalsService, RENEWAL_ROLES, ALERT_DAYS, daysLeft, dueLabel, fmtDate, fmtDay, whenText } from './renewals';

/** Banner listing renewals that expire within 30 days (or already expired). Shows nothing when none are due. */
export function RenewalAlerts() {
  const { user } = useAuth();
  const allowed = RENEWAL_ROLES.includes(String(user?.role || '').toUpperCase());
  const { data = [] } = useQuery({ queryKey: ['renewals'], queryFn: renewalsService.list, enabled: allowed, staleTime: 60_000 });
  if (!allowed) return null;
  const due = data.map((r) => ({ ...r, left: daysLeft(r.renewalDate) })).filter((r) => r.left <= ALERT_DAYS).sort((a, b) => a.left - b.left);
  if (due.length === 0) return null;

  return (
    <div className="mb-5 rounded-xl border border-orange-200 bg-orange-50/70 overflow-hidden">
      <div className="px-4 py-2.5 flex items-center justify-between border-b border-orange-200 bg-orange-100/60">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-orange-800">
          <AlertTriangle className="w-4 h-4" /> Renewals due in the next {ALERT_DAYS} days ({due.length})
        </div>
        <Link to="/renewals" className="text-[12.5px] font-medium text-brand hover:underline flex items-center gap-0.5">Open Renewal Check <ChevronRight className="w-3.5 h-3.5" /></Link>
      </div>
      <div className="divide-y divide-orange-100 max-h-[260px] overflow-y-auto">
        {due.map((r) => (
          <div key={r.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-1 text-[13.5px]">
            <span className="font-semibold text-ink min-w-[160px]">{r.clientName}</span>
            <span className="flex items-center gap-1 text-ink-muted min-w-[180px]"><Globe className="w-3.5 h-3.5" />{r.domain}</span>
            {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1 text-ink-muted hover:text-brand"><Phone className="w-3.5 h-3.5" />{r.phone}</a>}
            <span className="text-ink-muted">Renewal: <b className="text-ink">{fmtDate(r.renewalDate)}</b></span>
            <span className={cn('ml-auto px-2 py-0.5 rounded-full text-[12px] font-semibold border',
              r.left < 0 ? 'bg-red-100 text-red-700 border-red-200' : r.left <= 7 ? 'bg-orange-100 text-orange-700 border-orange-200' : 'bg-amber-50 text-amber-700 border-amber-200')}>
              {dueLabel(r.left)}
            </span>
            {r.phone && <WhatsAppButton r={r} />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Dashboard card (same look as "Birthdays & work anniversaries"): always shown, with reminder messages for renewals due within 30 days. */
export function RenewalsCard() {
  const { user } = useAuth();
  const allowed = RENEWAL_ROLES.includes(String(user?.role || '').toUpperCase());
  const { data = [], isLoading } = useQuery({ queryKey: ['renewals'], queryFn: renewalsService.list, enabled: allowed, staleTime: 60_000 });
  if (!allowed) return null;
  const due = data.map((r) => ({ ...r, left: daysLeft(r.renewalDate) })).filter((r) => r.left <= ALERT_DAYS).sort((a, b) => a.left - b.left);

  return (
    <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-brand" />
          <h2 className="text-[15px] font-semibold text-ink">Domain renewals</h2>
          <span className="text-[12px] text-ink-muted">· next {ALERT_DAYS} days</span>
        </div>
        <Link to="/renewals" className="text-[12px] text-brand hover:underline whitespace-nowrap">Open Renewal Check</Link>
      </div>

      {due.length > 0 && (
        <div className="px-5 py-3 bg-orange-50 border-b border-orange-100 space-y-1.5">
          {due.map((r) => (
            <div key={r.id} className="flex items-center gap-2 text-[13px] text-orange-900">
              <BellRing className="w-4 h-4 shrink-0 text-orange-600" />
              <span>
                Reminder: <b>{r.domain}</b> ({r.clientName}) renewal is <b>{whenText(r.left)}</b> · {fmtDay(r.renewalDate)}
                {r.phone && <> · call <a href={`tel:${r.phone}`} className="underline">{r.phone}</a></>}
              </span>
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="p-6 text-center text-sm text-ink-muted">Loading…</div>
      ) : due.length === 0 ? (
        <div className="p-6 text-center text-sm text-ink-muted">
          No domain renewals in the next {ALERT_DAYS} days. {data.length > 0 ? `${data.length} renewal${data.length > 1 ? 's' : ''} tracked.` : <>Add them in <Link to="/renewals" className="text-brand hover:underline">Renewal Check</Link>.</>}
        </div>
      ) : (
        <ul className="divide-y divide-ink-border max-h-[320px] overflow-auto">
          {due.map((r) => (
            <li key={r.id} className="px-5 py-2.5 flex items-center gap-3">
              <div className={cn('w-8 h-8 rounded-full flex items-center justify-center shrink-0', r.left < 0 ? 'bg-red-50 text-red-600' : 'bg-orange-50 text-orange-600')}>
                <Globe className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-medium text-ink truncate">{r.domain}</div>
                <div className="text-[12px] text-ink-muted truncate">{r.clientName}{r.phone ? ` · ${r.phone}` : ''} · {r.years || 1} year{(r.years || 1) > 1 ? 's' : ''}</div>
              </div>
              <div className="text-right shrink-0">
                <div className={cn('text-[13px] font-semibold', r.left < 0 ? 'text-red-600' : 'text-ink')}>{dueLabel(r.left)}</div>
                <div className="text-[11.5px] text-ink-muted">{fmtDate(r.renewalDate)}</div>
              </div>
              {r.phone && <WhatsAppButton r={r} label="Send" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
