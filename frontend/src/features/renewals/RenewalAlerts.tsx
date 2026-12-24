import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Globe, Phone, ChevronRight } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { cn } from '@/shared/utils/cn';
import { renewalsService, RENEWAL_ROLES, ALERT_DAYS, daysLeft, dueLabel, fmtDate } from './renewals';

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
          </div>
        ))}
      </div>
    </div>
  );
}
