import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { ListTodo, Plus, Bell, Check, X } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';
import { toast } from '@/shared/utils/toast';

interface QuickTask {
  id: string;
  title: string;
  description: string | null;
  status: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  reminderAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

const PRIORITY: Record<string, { label: string; cls: string }> = {
  LOW: { label: 'Low', cls: 'bg-sky-50 text-sky-700' },
  MEDIUM: { label: 'Medium', cls: 'bg-amber-50 text-amber-700' },
  HIGH: { label: 'High', cls: 'bg-orange-50 text-orange-700' },
  URGENT: { label: 'Urgent', cls: 'bg-red-50 text-red-700' },
};

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Today ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${time}`;
}

/** Dashboard card: the tasks you added with the Quick Task button */
export function QuickTasksCard({ className }: { className?: string }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['quick-tasks'],
    queryFn: async () => (await api.get<{ data: QuickTask[] }>('/tasks/quick')).data.data,
    refetchInterval: 60_000,
  });
  const tasks = data ?? [];
  const open = tasks.filter((t) => t.status !== 'DONE');
  const done = tasks.filter((t) => t.status === 'DONE');

  const setDone = async (t: QuickTask, isDone: boolean) => {
    // move it right away, undo if the server says no
    qc.setQueryData<QuickTask[]>(['quick-tasks'], (old) =>
      (old ?? []).map((x) => (x.id === t.id ? { ...x, status: isDone ? 'DONE' : 'TODO', completedAt: isDone ? new Date().toISOString() : null } : x)));
    try {
      await api.patch(`/tasks/quick/${t.id}`, { status: isDone ? 'DONE' : 'TODO' });
      if (isDone) toast('Task done', t.title);
      qc.invalidateQueries({ queryKey: ['tasks'] });
    } catch {
      toast('Could not update the task', 'Please try again.', 'error');
    }
    qc.invalidateQueries({ queryKey: ['quick-tasks'] });
  };

  const remove = async (t: QuickTask) => {
    if (!confirm(`Delete "${t.title}"?`)) return;
    qc.setQueryData<QuickTask[]>(['quick-tasks'], (old) => (old ?? []).filter((x) => x.id !== t.id));
    try { await api.delete(`/tasks/quick/${t.id}`); } catch { toast('Could not delete the task', 'Please try again.', 'error'); }
    qc.invalidateQueries({ queryKey: ['quick-tasks'] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };

  const Row = ({ t }: { t: QuickTask }) => {
    const isDone = t.status === 'DONE';
    const late = !isDone && t.reminderAt && new Date(t.reminderAt).getTime() < Date.now();
    return (
      <motion.li layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }}
        transition={{ duration: 0.2 }}
        className="group flex items-start gap-3 px-4 py-2.5 border-b border-ink-border last:border-0 hover:bg-gray-50/70">
        <button onClick={() => setDone(t, !isDone)} title={isDone ? 'Mark as not done' : 'Mark as done'}
          className={cn('mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all',
            isDone ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-ink-border hover:border-emerald-500 hover:bg-emerald-50')}>
          {isDone && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="w-3 h-3" strokeWidth={3} /></motion.span>}
        </button>
        <div className="min-w-0 flex-1">
          <div className={cn('text-[13.5px] font-medium leading-snug break-words', isDone ? 'text-ink-muted line-through' : 'text-ink')}>{t.title}</div>
          {t.description && !isDone && <div className="text-[12.5px] text-ink-muted truncate">{t.description}</div>}
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {!isDone && <span className={cn('px-1.5 py-0.5 rounded text-[10.5px] font-semibold', PRIORITY[t.priority]?.cls)}>{PRIORITY[t.priority]?.label ?? t.priority}</span>}
            {t.reminderAt && !isDone && (
              <span className={cn('inline-flex items-center gap-1 text-[11.5px]', late ? 'text-danger font-medium' : 'text-ink-muted')}>
                <Bell className="w-3 h-3" /> {when(t.reminderAt)}
              </span>
            )}
            {isDone && t.completedAt && <span className="text-[11.5px] text-emerald-600">Done {when(t.completedAt)}</span>}
          </div>
        </div>
        <button onClick={() => remove(t)} title="Delete"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-md text-ink-muted hover:text-danger hover:bg-red-50 flex items-center justify-center transition-opacity">
          <X className="w-4 h-4" />
        </button>
      </motion.li>
    );
  };

  return (
    <div className={cn('bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden', className)}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-ink-border">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-light text-brand flex items-center justify-center"><ListTodo className="w-4 h-4" /></div>
          <div>
            <h2 className="text-[15px] font-semibold text-ink leading-tight">My quick tasks</h2>
            <p className="text-[12px] text-ink-muted">{open.length} to do{done.length ? ` · ${done.length} done today` : ''}</p>
          </div>
        </div>
        <button onClick={() => window.dispatchEvent(new Event('quick-task:open'))}
          className="h-8 px-3 rounded-lg bg-brand text-white text-[12.5px] font-medium flex items-center gap-1 hover:bg-brand-hover active:scale-[.97] transition-all">
          <Plus className="w-3.5 h-3.5" /> Add
        </button>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-[13px] text-ink-muted">Loading…</div>
      ) : tasks.length === 0 ? (
        <div className="py-8 px-4 text-center">
          <p className="text-[13.5px] text-ink">No quick tasks yet</p>
          <p className="text-[12.5px] text-ink-muted mt-0.5">Add one with the Task button. It will show here.</p>
        </div>
      ) : (
        <ul className="max-h-[340px] overflow-y-auto">
          <AnimatePresence initial={false}>
            {open.map((t) => <Row key={t.id} t={t} />)}
            {done.map((t) => <Row key={t.id} t={t} />)}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}
