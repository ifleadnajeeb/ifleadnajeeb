import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { extraWorkService, dayStartISO, dayEndISO, groupByDay, timeLabel, ExtraWork } from './extraWork';

/** Daily Reports → "Extra Work" section: what employees added besides their assigned works, by date */
export function ExtraWorkReport({ startDate, endDate, employeeId, search, onPickEmployee }: {
  startDate: string; endDate: string; employeeId: string; search: string;
  onPickEmployee?: (id: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['extra-work', 'report', startDate, endDate],
    queryFn: () => extraWorkService.list({ from: dayStartISO(startDate), to: dayEndISO(endDate) }),
    refetchInterval: 60_000,
  });
  const q = search.trim().toLowerCase();
  const rows = (data ?? []).filter((r) =>
    (employeeId === 'all' || r.employeeId === employeeId) &&
    (!q || r.text.toLowerCase().includes(q) || (r.employee?.name || '').toLowerCase().includes(q)));
  const people = new Set(rows.map((r) => r.employeeId)).size;

  return (
    <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="px-2 py-0.5 rounded-md bg-brand text-white text-[11px] font-bold uppercase tracking-wider">Extra Work</span>
          <span className="text-[13px] text-ink-muted">Work done besides assigned works</span>
        </div>
        <span className="text-[12.5px] text-ink-muted">{rows.length} {rows.length === 1 ? 'entry' : 'entries'}{rows.length ? ` · ${people} ${people === 1 ? 'employee' : 'employees'}` : ''}</span>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-[13px] text-ink-muted">Loading extra work…</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-ink-muted flex items-center justify-center gap-2">
          <Sparkles className="w-4 h-4 text-brand" /> No extra work added for this selection.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[640px]">
            <thead className="bg-gray-50 border-b border-ink-border">
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                <th className="px-5 py-2.5 w-[230px]">Employee</th>
                <th className="px-5 py-2.5">Extra work</th>
                <th className="px-5 py-2.5 w-[110px]">Submitted</th>
              </tr>
            </thead>
            {groupByDay<ExtraWork>(rows).map((g) => (
              <tbody key={g.day} className="divide-y divide-ink-border">
                <tr><td colSpan={3} className="px-5 py-1.5 bg-brand-light/50 text-[11.5px] font-semibold text-brand uppercase tracking-wider">{g.label}</td></tr>
                {g.items.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-gray-50/50">
                    <td className="px-5 py-3">
                      <button onClick={() => r.employeeId && onPickEmployee?.(r.employeeId)} className="flex items-center gap-3 text-left group">
                        <div className="w-8 h-8 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[12px] shrink-0">{r.employee?.name?.charAt(0) || 'U'}</div>
                        <div>
                          <div className="font-semibold text-ink group-hover:text-brand">{r.employee?.name || 'Unknown'}</div>
                          <div className="text-[11px] text-ink-muted">{r.employee?.department || (r.employee?.role || '').replace(/_/g, ' ').toLowerCase() || 'General'}</div>
                        </div>
                      </button>
                    </td>
                    <td className="px-5 py-3 text-ink whitespace-pre-wrap break-words">{r.text}</td>
                    <td className="px-5 py-3 text-ink-muted whitespace-nowrap">
                      <div>{new Date(r.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div>
                      <div className="text-[11px]">{timeLabel(r.createdAt)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
