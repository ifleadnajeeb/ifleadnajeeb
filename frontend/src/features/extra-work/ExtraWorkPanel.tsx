import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { toast } from '@/shared/utils/toast';
import { extraWorkService, groupByDay, timeLabel } from './extraWork';

/** Works page → Extra Work: one text box, one button, and the employee's own past entries */
export function ExtraWorkPanel() {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['extra-work', 'mine'],
    queryFn: () => extraWorkService.list({ mine: true }),
  });
  const rows = data ?? [];

  const submit = async () => {
    const t = text.trim();
    setError('');
    if (t.length < 3) { setError('Write what extra work you did.'); return; }
    setSaving(true);
    try {
      await extraWorkService.add(t);
      setText('');
      toast('Extra work added', 'Admin can see it in Daily Reports.');
      qc.invalidateQueries({ queryKey: ['extra-work'] });
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Remove this extra work entry?')) return;
    try { await extraWorkService.remove(id); qc.invalidateQueries({ queryKey: ['extra-work'] }); }
    catch { toast('Could not remove', 'Entries can be removed only on the day they were added.', 'error'); }
  };

  const canRemove = (iso: string) => Date.now() - +new Date(iso) < 24 * 3600000;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-5 max-w-3xl">
      <div className="bg-white border border-ink-border rounded-xl shadow-sm p-5">
        <h2 className="text-[16px] font-semibold text-ink mb-3">Extra Work</h2>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }}
          placeholder="What extra work did you do today?"
          rows={3}
          maxLength={1000}
          className="w-full px-3.5 py-3 border border-ink-border rounded-lg text-[14.5px] bg-white resize-none focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
        />
        {error && <div className="mt-2 text-[13px] text-danger">{error}</div>}
        <button
          onClick={submit}
          disabled={saving}
          className="mt-3 w-full h-11 rounded-lg bg-brand text-white text-[14.5px] font-semibold flex items-center justify-center gap-1.5 hover:bg-brand-hover active:scale-[.99] transition-all disabled:opacity-60"
        >
          <Plus className="w-4 h-4" /> {saving ? 'Adding…' : 'Add Extra Work'}
        </button>
      </div>

      <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between">
          <h3 className="text-[14.5px] font-semibold text-ink">My extra work</h3>
          <span className="text-[12px] text-ink-muted">{rows.length} {rows.length === 1 ? 'entry' : 'entries'}</span>
        </div>
        {isLoading ? (
          <div className="py-10 text-center text-[13px] text-ink-muted">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="py-10 px-5 text-center">
            <Sparkles className="w-6 h-6 text-brand mx-auto mb-2" />
            <p className="text-[13.5px] text-ink">No extra work added yet</p>
            <p className="text-[12.5px] text-ink-muted mt-0.5">Anything you do besides your assigned works, add it above.</p>
          </div>
        ) : (
          <div>
            {groupByDay(rows).map((g) => (
              <div key={g.day}>
                <div className="px-5 py-2 bg-gray-50 border-b border-ink-border text-[11.5px] font-semibold uppercase tracking-wider text-ink-muted">{g.label}</div>
                <ul>
                  <AnimatePresence initial={false}>
                    {g.items.map((r) => (
                      <motion.li key={r.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 20 }}
                        className="group flex items-start gap-3 px-5 py-3 border-b border-ink-border last:border-0">
                        <span className="mt-1.5 w-2 h-2 rounded-full bg-brand shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] text-ink whitespace-pre-wrap break-words">{r.text}</p>
                          <p className="text-[11.5px] text-ink-muted mt-0.5">{timeLabel(r.createdAt)}</p>
                        </div>
                        {canRemove(r.createdAt) && (
                          <button onClick={() => remove(r.id)} title="Remove"
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-md text-ink-muted hover:text-danger hover:bg-red-50 flex items-center justify-center transition-opacity">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
