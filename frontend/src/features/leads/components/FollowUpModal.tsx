// @ts-nocheck — TODO: fix types
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, CheckCircle2, Search, ChevronDown, Check } from 'lucide-react';
import { toast } from '@/shared/utils/toast';
import { leadsService, FollowupResult } from '../services/leads.service';

interface Props {
  lead: { id: string; name: string } | null;
  onClose: () => void;
  onSuccess?: () => void;
}

// ─── Result options + auto-fill rules (mirrors backend) ───
const RESULTS: {
  value: string;
  status: string;
  nextAction: string;
  days: number;
  closes: boolean;
}[] = [
  { value: 'No answer',            status: 'CONTACTED',   nextAction: 'Call customer',          days: 1, closes: false },
  { value: 'Call back later',      status: 'CONTACTED',   nextAction: 'Call customer',          days: 1, closes: false },
  { value: 'Slightly interested',  status: 'CONTACTED',   nextAction: 'Follow up later',        days: 3, closes: false },
  { value: 'Interested',           status: 'QUALIFIED',   nextAction: 'Send quotation',         days: 2, closes: false },
  { value: 'Very interested',      status: 'QUALIFIED',   nextAction: 'Send quotation',         days: 1, closes: false },
  { value: 'Requested quotation',  status: 'PROPOSAL',    nextAction: 'Send quotation',         days: 2, closes: false },
  { value: 'Quotation sent',       status: 'PROPOSAL',    nextAction: 'Check quotation status', days: 2, closes: false },
  { value: 'Negotiation',          status: 'NEGOTIATION', nextAction: 'Follow up later',        days: 2, closes: false },
  { value: 'Meeting scheduled',    status: 'NEGOTIATION', nextAction: 'Attend meeting',         days: 3, closes: false },
  { value: 'Waiting for customer', status: 'NEGOTIATION', nextAction: 'Follow up later',        days: 3, closes: false },
  { value: 'Not interested',       status: 'LOST',        nextAction: '',                       days: 0, closes: true },
  { value: 'Wrong number',         status: 'LOST',        nextAction: '',                       days: 0, closes: true },
  { value: 'Converted',            status: 'WON',         nextAction: '',                       days: 0, closes: true },
  { value: 'Other',                status: 'CONTACTED',   nextAction: 'Follow up later',        days: 2, closes: false },
];

const METHODS = ['Phone', 'WhatsApp', 'Email', 'Meeting', 'Other'] as const;

const NEXT_ACTIONS = [
  'Call customer',
  'Send quotation',
  'Check quotation status',
  'Follow up later',
  'Attend meeting',
  'Send WhatsApp',
  'Send Email',
  'Other (Manual)'
];

/** Today + N days as YYYY-MM-DD in the user's own time zone (toISOString would give yesterday before 5:30 AM in India) */
function addDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Result picker with a search box: type to filter, ↑/↓ + Enter to choose, Esc to close */
function ResultPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const list = RESULTS.filter((r) => r.value.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openIt = () => {
    setQ('');
    setActive(Math.max(0, RESULTS.findIndex((r) => r.value === value)));
    setOpen(true);
  };
  const pick = (v: string) => { onChange(v); setOpen(false); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (list[active]) pick(list[active].value); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };
  const current = RESULTS.find((r) => r.value === value);

  return (
    <div ref={boxRef} className="relative">
      <button type="button" onClick={() => (open ? setOpen(false) : openIt())}
        className={`w-full h-10 px-3 border rounded-md text-[14px] bg-white flex items-center justify-between text-left transition-colors ${open ? 'border-brand ring-2 ring-brand/10' : 'border-ink-border hover:border-brand/40'}`}>
        <span className="truncate">
          {value}
          {current?.closes && <span className="text-ink-muted"> — closes lead</span>}
        </span>
        <ChevronDown className={`w-4 h-4 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
          className="absolute z-20 left-0 right-0 mt-1 bg-white border border-ink-border rounded-lg shadow-xl overflow-hidden">
          <div className="relative border-b border-ink-border">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
              placeholder="Search result…" className="w-full h-10 pl-9 pr-3 text-[14px] focus:outline-none" />
          </div>
          <div ref={listRef} className="max-h-56 overflow-y-auto py-1">
            {list.length === 0 && <div className="px-3 py-3 text-[13px] text-ink-muted text-center">No match for “{q}”</div>}
            {list.map((r, i) => (
              <button type="button" key={r.value} data-i={i} onMouseEnter={() => setActive(i)} onClick={() => pick(r.value)}
                className={`w-full px-3 py-2 text-left text-[14px] flex items-center justify-between ${i === active ? 'bg-brand-light text-brand' : 'text-ink'}`}>
                <span>{r.value}{r.closes && <span className="text-[12px] text-ink-muted"> — closes lead</span>}</span>
                {r.value === value && <Check className="w-4 h-4 text-brand" />}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </div>
  );
}

export function FollowUpModal({ lead, onClose, onSuccess }: Props) {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<(typeof METHODS)[number]>('Phone');
  const [result, setResult] = useState('Interested');
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState('Send quotation');
  const [isManualAction, setIsManualAction] = useState(false);
  const [manualAction, setManualAction] = useState('');
  const [nextDate, setNextDate] = useState(addDays(2));
  const [nextTime, setNextTime] = useState('10:30');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // start with a fresh form every time a lead is opened
  useEffect(() => {
    if (!lead) return;
    setMethod('Phone');
    setResult('Interested');
    setNote('');
    setNextAction('Send quotation');
    setIsManualAction(false);
    setManualAction('');
    setNextDate(addDays(2));
    setNextTime('10:30');
    setSubmitting(false);
    setError('');
  }, [lead?.id]);

  if (!lead) return null;

  // Auto-fill nextAction + nextDate when result changes
  const handleResultChange = (newResult: string) => {
    setResult(newResult);
    const rule = RESULTS.find((r) => r.value === newResult);
    if (!rule) return;
    setIsManualAction(false);
    setManualAction('');

    if (rule.closes) {
      setNextAction('');
    } else {
      setNextAction(rule.nextAction);
      setNextDate(addDays(rule.days));
    }
    setError('');
  };

  const currentRule = RESULTS.find((r) => r.value === result);
  const closesLead = currentRule?.closes ?? false;

  const handleSubmit = async () => {
    setError('');
    if (!closesLead && !nextDate) {
      setError('Please pick the next follow-up date.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await leadsService.completeFollowup(lead.id, {
        method,
        result,
        note: note.trim() || undefined,
        nextAction: closesLead ? undefined : (isManualAction ? manualAction : nextAction),
        nextDate: closesLead ? null : nextDate,
        nextTime: closesLead ? null : nextTime,
      });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['followups'] });
      const next = res?.suggestedNextDate
        ? new Date(res.suggestedNextDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
        : '';
      toast(
        'Follow-up saved',
        res?.closesLead
          ? `${lead.name} is now closed as ${String(res.newStatus || '').toLowerCase()}.`
          : `${lead.name}: ${res?.suggestedNextAction || 'next follow-up'}${next ? ` on ${next}` : ''}`,
      );
      onSuccess?.();
      onClose();
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Could not save the follow-up. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Form ───
  return (
    <motion.div
      className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4 overflow-y-auto"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <motion.div
        className="bg-white rounded-2xl shadow-2xl max-w-[520px] w-full my-8"
        initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-ink-border">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">
              Complete Follow-up
            </h2>
            <p className="text-[12.5px] text-ink-muted">{lead.name}</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-md
                       text-ink-muted hover:bg-brand-light hover:text-brand transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Contact method */}
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">
              Contact method
            </label>
            <div className="flex flex-wrap gap-1.5">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={
                    'px-3 py-1.5 rounded-md border text-[13px] font-medium transition-colors ' +
                    (method === m
                      ? 'bg-brand text-white border-brand'
                      : 'bg-white text-ink border-ink-border hover:border-brand')
                  }
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Result */}
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">
              Result
            </label>
            <ResultPicker value={result} onChange={handleResultChange} />
          </div>

          {/* Note */}
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">
              Description
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Describe the conversation..."
              className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px]
                         bg-white focus:outline-none focus:border-brand resize-none"
            />
          </div>

          {/* Next action + date — only if not closing */}
          {!closesLead && (
            <>
              <div>
                <label className="block text-[13px] text-ink-muted mb-1.5">
                  Next action
                </label>
                <select
                  value={isManualAction ? 'Other (Manual)' : nextAction}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'Other (Manual)') {
                      setIsManualAction(true);
                    } else {
                      setIsManualAction(false);
                      setNextAction(val);
                    }
                  }}
                  className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand"
                >
                  {NEXT_ACTIONS.map((action) => (
                    <option key={action} value={action}>{action}</option>
                  ))}
                </select>
                {isManualAction && (
                  <input
                    value={manualAction}
                    onChange={(e) => setManualAction(e.target.value)}
                    placeholder="Type your custom next action..."
                    className="w-full h-10 px-3 mt-2 border border-ink-border rounded-md text-[14px] bg-white focus:outline-none focus:border-brand"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] text-ink-muted mb-1.5">
                    Next follow-up
                  </label>
                  <input
                    type="date"
                    value={nextDate}
                    onChange={(e) => setNextDate(e.target.value)}
                    className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]
                               bg-white focus:outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-[13px] text-ink-muted mb-1.5">
                    Time
                  </label>
                  <input
                    type="time"
                    value={nextTime}
                    onChange={(e) => setNextTime(e.target.value)}
                    className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]
                               bg-white focus:outline-none focus:border-brand"
                  />
                </div>
              </div>
            </>
          )}

          {closesLead && (
            <div className="text-[13px] text-amber-700 bg-amber-50 border border-amber-200
                            rounded-md px-3 py-2">
              ⚠ This result will <strong>close</strong> the lead (status:{' '}
              {currentRule?.status}).
            </div>
          )}

          {error && (
            <div className="text-[13px] text-danger bg-red-50 border border-red-200
                            rounded-md px-3 py-2">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button
            onClick={onClose}
            className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] text-ink
                       hover:bg-brand-light transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium
                       hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed
                       transition-colors flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {submitting ? 'Saving…' : 'Save follow-up'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
