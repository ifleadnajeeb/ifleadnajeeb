import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { X, ListTodo, Search, ChevronDown, AlertTriangle, Clock, UserX, ExternalLink } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';

type PendingTask = {
  id: string; title: string; status: 'TODO' | 'IN_PROGRESS'; priority: string;
  dueAt: string | null; createdAt: string; acceptance: string; reviewStatus: string;
  userId: string | null; userName: string | null; userRole: string | null; createdBy: string | null;
};

const ROLE_LABEL: Record<string, string> = { BDM: 'GM', OP_MANAGER: 'Op Manager', SALES_HEAD: 'Sales Head' };
const roleText = (r: string | null) => (r ? ROLE_LABEL[r] ?? r.replace(/_/g, ' ') : '');
const PRIORITY: Record<string, string> = {
  URGENT: 'bg-red-100 text-red-700', HIGH: 'bg-orange-100 text-orange-700',
  MEDIUM: 'bg-blue-50 text-blue-700', LOW: 'bg-gray-100 text-gray-600',
};

function dueInfo(dueAt: string | null) {
  if (!dueAt) return { text: 'No due date', overdue: false };
  const d = new Date(dueAt);
  const days = Math.floor((d.getTime() - Date.now()) / 86400000);
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  if (d.getTime() < Date.now()) return { text: `Overdue · ${date}`, overdue: true };
  if (days === 0) return { text: `Due today · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`, overdue: false };
  return { text: `Due ${date}`, overdue: false };
}

/** All open tasks (To do / In progress), grouped by the person they are assigned to. */
export function PendingTasksModal({ onClose }: { onClose: () => void }) {
  const { data = [], isLoading } = useQuery({
    queryKey: ['admin-pending-tasks'],
    queryFn: async () => (await api.get<{ data: PendingTask[] }>('/dashboard/admin/pending-tasks')).data.data,
  });
  const [q, setQ] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const map = new Map<string, { key: string; name: string; role: string; tasks: PendingTask[]; overdue: number }>();
    for (const t of data) {
      const due = dueInfo(t.dueAt);
      if (onlyOverdue && !due.overdue) continue;
      if (term && !`${t.title} ${t.userName ?? ''}`.toLowerCase().includes(term)) continue;
      const key = t.userId ?? '__none__';
      const g = map.get(key) ?? { key, name: t.userName ?? 'Not assigned', role: roleText(t.userRole), tasks: [], overdue: 0 };
      g.tasks.push(t);
      if (due.overdue) g.overdue++;
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => b.tasks.length - a.tasks.length || a.name.localeCompare(b.name));
  }, [data, q, onlyOverdue]);

  const total = groups.reduce((n, g) => n + g.tasks.length, 0);
  const overdueTotal = data.filter((t) => dueInfo(t.dueAt).overdue).length;
  const isOpen = (k: string) => open[k] ?? groups.length <= 3;

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[760px] w-full max-h-[88vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-ink flex items-center gap-2"><ListTodo className="w-4 h-4 text-brand" /> Pending tasks</h2>
            <p className="text-[12.5px] text-ink-muted">{data.length} open tasks across {new Set(data.map((t) => t.userId ?? '__none__')).size} people · {overdueTotal} overdue</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>

        <div className="px-5 py-3 border-b border-ink-border flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search person or task…" className="w-full h-9 pl-9 pr-3 border border-ink-border rounded-md text-[13.5px] focus:outline-none focus:border-brand" />
          </div>
          <button onClick={() => setOnlyOverdue((v) => !v)} className={cn('h-9 px-3 rounded-md border text-[13px] font-medium flex items-center gap-1.5', onlyOverdue ? 'bg-red-50 border-red-200 text-red-700' : 'border-ink-border text-ink-muted hover:bg-gray-50')}>
            <AlertTriangle className="w-3.5 h-3.5" /> Overdue only
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="p-10 text-center text-sm text-ink-muted">Loading…</div>
          ) : total === 0 ? (
            <div className="p-10 text-center text-sm text-ink-muted">{data.length === 0 ? 'No pending tasks. Everything is done 🎉' : 'No tasks match.'}</div>
          ) : (
            groups.map((g) => (
              <div key={g.key} className="border-b border-ink-border last:border-b-0">
                <button onClick={() => setOpen((o) => ({ ...o, [g.key]: !isOpen(g.key) }))} className="w-full px-5 py-3 flex items-center gap-3 hover:bg-ink-bg/50 text-left">
                  <div className={cn('w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-semibold shrink-0', g.key === '__none__' ? 'bg-gray-100 text-gray-500' : 'bg-brand-light text-brand')}>
                    {g.key === '__none__' ? <UserX className="w-4 h-4" /> : g.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-semibold text-ink truncate">{g.name}</div>
                    {g.role && <div className="text-[11.5px] text-ink-muted uppercase tracking-wide">{g.role}</div>}
                  </div>
                  {g.overdue > 0 && <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-red-100 text-red-700">{g.overdue} overdue</span>}
                  <span className="px-2 py-0.5 rounded-full text-[12px] font-semibold bg-amber-100 text-amber-800">{g.tasks.length} pending</span>
                  <ChevronDown className={cn('w-4 h-4 text-ink-muted transition-transform', isOpen(g.key) && 'rotate-180')} />
                </button>
                {isOpen(g.key) && (
                  <ul className="pb-2">
                    {g.tasks.map((t) => {
                      const due = dueInfo(t.dueAt);
                      return (
                        <li key={t.id} className="pl-[68px] pr-5 py-2 flex items-center gap-3 text-[13.5px]">
                          <span className={cn('w-2 h-2 rounded-full shrink-0', t.status === 'IN_PROGRESS' ? 'bg-blue-500' : 'bg-gray-300')} title={t.status === 'IN_PROGRESS' ? 'In progress' : 'To do'} />
                          <div className="flex-1 min-w-0">
                            <div className="text-ink truncate">{t.title}</div>
                            <div className="text-[11.5px] text-ink-muted">
                              {t.status === 'IN_PROGRESS' ? 'In progress' : 'To do'}
                              {t.acceptance === 'PENDING' && ' · not accepted yet'}
                              {t.reviewStatus === 'PENDING_REVIEW' && ' · waiting for review'}
                              {t.createdBy && ` · given by ${t.createdBy}`}
                            </div>
                          </div>
                          <span className={cn('px-1.5 py-0.5 rounded text-[10.5px] font-semibold uppercase', PRIORITY[t.priority] ?? 'bg-gray-100 text-gray-600')}>{t.priority}</span>
                          <span className={cn('text-[12px] whitespace-nowrap flex items-center gap-1 w-[130px] justify-end', due.overdue ? 'text-red-600 font-semibold' : 'text-ink-muted')}>
                            <Clock className="w-3 h-3" /> {due.text}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-3 border-t border-ink-border flex justify-between items-center">
          <span className="text-[12px] text-ink-muted">Showing {total} task{total === 1 ? '' : 's'}</span>
          <Link to="/tasks" onClick={onClose} className="text-[13px] text-brand font-medium hover:underline flex items-center gap-1">Open Tasks page <ExternalLink className="w-3.5 h-3.5" /></Link>
        </div>
      </div>
    </div>
  );
}
