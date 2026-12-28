import { useState, useEffect, useRef } from 'react';
import { Plus, CheckSquare, BellRing, Clock } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { tasksService, TaskPriority, TaskStatus } from '../services/tasks.service';
import { unlockAudio, startAlarm, stopAlarm } from '../lib/taskAudio';

const PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'DONE', 'CANCELLED'];

const REMINDER_GRACE_MS = 5 * 60 * 1000; // ignore reminders older than 5 min
const REMINDER_POLL_MS = 15_000;

export function TaskFloatingButton({ inline = false }: { inline?: boolean } = {}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [status, setStatus] = useState<TaskStatus>('TODO');
  const [reminderDate, setReminderDate] = useState('');
  const [reminderTime, setReminderTime] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // 🔔 Active reminder shown in the blocking modal
  const [activeReminder, setActiveReminder] = useState<any | null>(null);
  const activeReminderRef = useRef<any | null>(null);

  // Tasks we've already rung for (so we don't re-ring the same one)
  const rungTaskIds = useRef<Set<string>>(new Set());

  // The dashboard "My quick tasks" card opens this form (only the floating copy listens, so one form opens)
  useEffect(() => {
    if (inline) return;
    const openForm = () => { unlockAudio(); setOpen(true); };
    window.addEventListener('quick-task:open', openForm);
    return () => window.removeEventListener('quick-task:open', openForm);
  }, [inline]);

  // Keep ref in sync so the interval closure sees the current value
  useEffect(() => {
    activeReminderRef.current = activeReminder;
  }, [activeReminder]);

  // ─── REMINDER WATCHER ───
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }

    const checkReminders = async () => {
      // Don't look for a new reminder if one is already ringing
      if (activeReminderRef.current) return;

      try {
        const res: any = await tasksService.list({ pageSize: 100 });
        const tasks: any[] = res?.data ?? [];
        const now = Date.now();
        const graceStart = now - REMINDER_GRACE_MS;

        const dueTasks = tasks.filter((t) => {
          if (!t.reminderAt) return false;
          const at = new Date(t.reminderAt).getTime();
          if (at > now) return false;
          if (at < graceStart) return false;
          if (t.reminderFiredAt) return false;
          if (t.status === 'DONE' || t.status === 'CANCELLED') return false;
          if (rungTaskIds.current.has(t.id)) return false;
          return true;
        });

        if (dueTasks.length === 0) return;

        const task = dueTasks[0];
        rungTaskIds.current.add(task.id);
        setActiveReminder(task);
        activeReminderRef.current = task;

        // Start the repeating alarm (rings until user acts)
        startAlarm();

        // Browser notification too
        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('⏰ Task Reminder', {
              body: task.title,
              icon: '/logo192.png',
              tag: task.id,
            });
          } catch { /* ignore */ }
        }
      } catch (err) {
        console.warn('[taskReminder] check failed:', err);
      }
    };

    // Delay first check by 5s (don't ring on page load)
    const firstRun = setTimeout(checkReminders, 5_000);
    const interval = setInterval(checkReminders, REMINDER_POLL_MS);

    return () => {
      clearTimeout(firstRun);
      clearInterval(interval);
    };
  }, [qc]);

  // ─── REMINDER ACTIONS ───

  const handleReminderDone = async () => {
    if (!activeReminder) return;
    stopAlarm();
    try {
      await tasksService.update(activeReminder.id, {
        status: 'DONE',
        completedAt: new Date().toISOString(),
        reminderFiredAt: new Date().toISOString(),
      });
    } catch (e) {
      console.warn('[taskReminder] mark done failed:', e);
      // fallback: at least mark reminder fired
      try { await tasksService.markReminderFired(activeReminder.id); } catch {}
    }
    setActiveReminder(null);
    activeReminderRef.current = null;
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };

  const handleReminderDismiss = async () => {
    if (!activeReminder) return;
    stopAlarm();
    try {
      await tasksService.markReminderFired(activeReminder.id);
    } catch (e) {
      console.warn('[taskReminder] mark fired failed:', e);
    }
    setActiveReminder(null);
    activeReminderRef.current = null;
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };

  const handleReminderSnooze = async (minutes: number) => {
    if (!activeReminder) return;
    stopAlarm();
    const newTime = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    try {
      await tasksService.update(activeReminder.id, {
        reminderAt: newTime,
        reminderFiredAt: null,
      });
    } catch (e) {
      console.warn('[taskReminder] snooze failed:', e);
    }
    // Allow it to ring again
    rungTaskIds.current.delete(activeReminder.id);
    setActiveReminder(null);
    activeReminderRef.current = null;
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };

  // ─── QUICK TASK FORM ───
  const close = () => {
    setTitle(''); setDescription(''); setPriority('MEDIUM'); setStatus('TODO');
    setReminderDate(''); setReminderTime(''); setError(''); setOpen(false);
  };

  const setQuick = (minutes: number) => {
    const d = new Date(Date.now() + minutes * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    setReminderDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setReminderTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
    unlockAudio();
  };

  const submit = async () => {
    setError('');
    if (title.trim().length < 2) { setError('Title too short'); return; }

    let reminderAt = undefined;
    if (reminderDate) {
      reminderAt = new Date(`${reminderDate}T${reminderTime || '09:00'}:00`).toISOString();
    }
    if (reminderAt && new Date(reminderAt) < new Date(Date.now() - 60000)) {
      setError('Reminder must be in the future'); return;
    }

    setSubmitting(true);
    try {
      await tasksService.create({
        isPrivate: true,
        title: title.trim(),
        description: description.trim() || undefined,
        priority,
        status,
        reminderAt,
      } as any);
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['quick-tasks'] });
      close();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        onClick={() => { unlockAudio(); setOpen(true); }}
        title="Quick Task"
        className={
          inline
            ? "w-9 h-9 flex items-center justify-center rounded-md text-ink-muted hover:bg-brand-light hover:text-brand-primary transition-colors"
            : "fixed bottom-4 right-[180px] z-30 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-ink-border text-ink text-[13px] font-medium shadow-lg hover:shadow-xl hover:border-brand transition-all"
        }
      >
        <CheckSquare className="w-5 h-5" />
        {!inline && <span>Task</span>}
      </button>

      {open && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={close}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-[500px] w-full" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-ink-border">
              <h2 className="text-[16px] font-semibold text-ink">Quick Task</h2>
              <button onClick={close} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light">
                <Plus className="w-4 h-4 rotate-45" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="block text-[13px] text-ink-muted mb-1.5">Title *</label>
                <input value={title} onChange={e => setTitle(e.target.value)} autoFocus
                  placeholder="What needs to be done?"
                  className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand" />
              </div>

              <div>
                <label className="block text-[13px] text-ink-muted mb-1.5">Description</label>
                <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2}
                  className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px] resize-none focus:outline-none focus:border-brand" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] text-ink-muted mb-1.5">Priority</label>
                  <select value={priority} onChange={e => setPriority(e.target.value as TaskPriority)}
                    className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]">
                    {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[13px] text-ink-muted mb-1.5">Status</label>
                  <select value={status} onChange={e => setStatus(e.target.value as TaskStatus)}
                    className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]">
                    {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              <div className="border-2 border-brand/30 rounded-lg p-3 bg-brand-light/40">
                <label className="block text-[12px] uppercase tracking-wider text-brand font-semibold mb-2">
                  🔔 Reminder — alert + sound
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[1, 5, 15, 60].map((m) => (
                    <button key={m} type="button" onClick={() => setQuick(m)}
                      className="px-2.5 py-1 rounded-md border border-brand/40 bg-white text-brand text-[11.5px] font-medium hover:bg-brand hover:text-white">
                      {m < 60 ? `${m} min` : '1 hr'}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" value={reminderDate} onChange={e => setReminderDate(e.target.value)}
                    className="w-full h-9 px-2 border border-ink-border rounded-md text-[13px] bg-white" />
                  <input type="time" value={reminderTime} onChange={e => setReminderTime(e.target.value)}
                    className="w-full h-9 px-2 border border-ink-border rounded-md text-[13px] bg-white" />
                </div>
              </div>

              {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</div>}
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
              <button onClick={close} className="h-10 px-4 rounded-md border border-ink-border hover:bg-brand-light text-[13.5px]">Cancel</button>
              <button onClick={submit} disabled={submitting}
                className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover disabled:opacity-50">
                {submitting ? 'Creating…' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🔔 BLOCKING REMINDER MODAL — user MUST act to stop the sound */}
      {activeReminder && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-[460px] w-full animate-pulse-once">
            <div className="flex items-center gap-3 px-5 py-4 border-b border-ink-border bg-red-50 rounded-t-2xl">
              <div className="w-10 h-10 rounded-full bg-red-500 text-white flex items-center justify-center animate-pulse">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-[16px] font-bold text-ink">⏰ Task Reminder</h2>
                <p className="text-[12px] text-ink-muted">Ringing until you respond</p>
              </div>
            </div>

            <div className="px-5 py-5 space-y-3">
              <div>
                <p className="text-[15px] font-semibold text-ink">{activeReminder.title}</p>
                {activeReminder.description && (
                  <p className="text-[13px] text-ink-muted mt-1">{activeReminder.description}</p>
                )}
              </div>

              <div className="flex items-center gap-3 text-[12px] text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {new Date(activeReminder.reminderAt).toLocaleString('en-IN')}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  activeReminder.priority === 'URGENT' ? 'bg-red-100 text-red-700' :
                  activeReminder.priority === 'HIGH'   ? 'bg-orange-100 text-orange-700' :
                  activeReminder.priority === 'MEDIUM' ? 'bg-amber-100 text-amber-700' :
                                                          'bg-gray-100 text-gray-700'
                }`}>
                  {activeReminder.priority}
                </span>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-ink-border space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleReminderSnooze(5)}
                  className="h-10 rounded-md border border-ink-border text-[13px] font-medium hover:bg-brand-light"
                >
                  😴 Snooze 5 min
                </button>
                <button
                  onClick={handleReminderDismiss}
                  className="h-10 rounded-md border border-ink-border text-[13px] font-medium hover:bg-brand-light"
                >
                  🔕 Dismiss
                </button>
              </div>
              <button
                onClick={handleReminderDone}
                className="w-full h-11 rounded-md bg-emerald-600 text-white text-[14px] font-bold hover:bg-emerald-700"
              >
                ✅ Done — stop & mark complete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
