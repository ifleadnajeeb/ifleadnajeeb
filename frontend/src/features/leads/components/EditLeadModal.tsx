import { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, User, Phone, Mail, Building2, Flag, Activity, Globe, FileText } from 'lucide-react';
import { api } from '@/shared/api/client';
import { toast } from '@/shared/utils/toast';
import { cn } from '@/shared/utils/cn';
import { Lead } from '../services/leads.service';
import { ServicePicker, splitServices, joinServices } from './ServicePicker';

interface Props {
  lead: Lead | null;
  onClose: () => void;
  onSuccess?: () => void;
}

const SOURCES = ['manual', 'website', 'facebook', 'instagram', 'whatsapp', 'referral', 'walk-in'];
// must match the database (LeadPriority)
const PRIORITIES: { value: string; label: string; dot: string }[] = [
  { value: 'LOW', label: 'Low', dot: 'bg-sky-400' },
  { value: 'MEDIUM', label: 'Medium', dot: 'bg-amber-400' },
  { value: 'HIGH', label: 'High', dot: 'bg-orange-500' },
  { value: 'HOT', label: 'Hot', dot: 'bg-red-500' },
];
const STATUSES: { value: string; label: string }[] = [
  { value: 'NEW', label: 'New' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'PROPOSAL', label: 'Proposal' },
  { value: 'NEGOTIATION', label: 'Negotiation' },
  { value: 'WON', label: 'Won' },
  { value: 'LOST', label: 'Lost' },
];

const field = 'w-full h-10 pl-9 pr-3 border border-ink-border rounded-lg text-[14px] bg-white focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';
const label = 'block text-[12.5px] font-medium text-ink-muted mb-1.5';

function Field({ icon: Icon, children }: { icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="relative">
      <Icon className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      {children}
    </div>
  );
}

export function EditLeadModal({ lead, onClose, onSuccess }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('NEW');
  const [source, setSource] = useState('manual');
  const [priority, setPriority] = useState('MEDIUM');
  const [company, setCompany] = useState('');
  const [services, setServices] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // fill the form each time a (different) lead is opened
  useEffect(() => {
    if (!lead) return;
    setName(lead.name || '');
    setPhone(lead.phone || '');
    setEmail(lead.email || '');
    setStatus(lead.status || 'NEW');
    setSource(lead.source || 'manual');
    setPriority(PRIORITIES.some((p) => p.value === lead.priority) ? lead.priority : 'MEDIUM');
    setCompany(lead.company || '');
    setServices(splitServices((lead as any).service));
    setNotes((lead as any).notes || '');
    setError('');
    setSubmitting(false);
  }, [lead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sources = lead?.source && !SOURCES.includes(lead.source) ? [lead.source, ...SOURCES] : SOURCES;

  const handleSubmit = async () => {
    if (!lead) return;
    setError('');
    const cleanPhone = phone.trim();
    const cleanEmail = email.trim();
    if (!name.trim()) return setError('Enter the lead name.');
    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 6) return setError('Enter a valid phone number.');
    if (cleanPhone.length > 20) return setError('Phone number is too long.');
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return setError('Enter a valid email address, or leave it empty.');
    setSubmitting(true);
    try {
      await api.patch(`/leads/${lead.id}`, {
        name: name.trim(),
        phone: cleanPhone,
        email: cleanEmail,
        status, source, priority,
        company: company.trim() || null,
        service: services.length ? joinServices(services) : null,
        notes: notes.trim() || null,
      });
      toast('Lead updated', `${name.trim()} has been saved.`);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not save the lead. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {lead && (
        <motion.div
          key="edit-lead"
          className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            className="bg-white rounded-2xl shadow-2xl max-w-[560px] w-full max-h-[92vh] flex flex-col"
            initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center px-5 py-3.5 border-b border-ink-border">
              <div>
                <h2 className="text-[16px] font-semibold text-ink">Edit lead</h2>
                <p className="text-[12.5px] text-ink-muted">{lead.name}</p>
              </div>
              <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light hover:text-ink"><X className="w-4 h-4 mx-auto" /></button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Contact</div>
              <div>
                <label className={label}>Name *</label>
                <Field icon={User}><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className={field} placeholder="Lead name" /></Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Phone number</label>
                  <Field icon={Phone}><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} className={field} placeholder="e.g. +91 98765 43210" /></Field>
                </div>
                <div>
                  <label className={label}>Email</label>
                  <Field icon={Mail}><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} placeholder="name@example.com" /></Field>
                </div>
              </div>
              <div>
                <label className={label}>Project / Company</label>
                <Field icon={Building2}><input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={100} className={field} placeholder="e.g. Trademark" /></Field>
              </div>
              <div>
                <label className={label}>Services <span className="font-normal">(choose one or more)</span></label>
                <ServicePicker value={services} onChange={setServices} />
              </div>

              <div className="pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Lead details</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Status</label>
                  <Field icon={Activity}>
                    <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
                      {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </Field>
                </div>
                <div>
                  <label className={label}>Source</label>
                  <Field icon={Globe}>
                    <select value={source} onChange={(e) => setSource(e.target.value)} className={cn(field, 'capitalize')}>
                      {sources.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </Field>
                </div>
              </div>
              <div>
                <label className={label}><Flag className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />Priority</label>
                <div className="grid grid-cols-4 gap-2">
                  {PRIORITIES.map((p) => (
                    <button key={p.value} type="button" onClick={() => setPriority(p.value)}
                      className={cn('h-9 rounded-lg border text-[13px] font-medium flex items-center justify-center gap-1.5 transition-all',
                        priority === p.value ? 'border-brand bg-brand-light text-brand shadow-sm' : 'border-ink-border text-ink-muted hover:bg-gray-50')}>
                      <span className={cn('w-2 h-2 rounded-full', p.dot)} /> {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={label}><FileText className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />Description / Notes</label>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full px-3 py-2 border border-ink-border rounded-lg text-[14px] bg-white focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 resize-none" />
              </div>

              <AnimatePresence>
                {error && (
                  <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className="text-[13px] text-danger bg-red-50 px-3 py-2 rounded-md border border-red-200">{error}</motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
              <button onClick={onClose} className="h-10 px-4 rounded-lg border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button>
              <button onClick={handleSubmit} disabled={submitting} className="h-10 px-5 rounded-lg bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">
                {submitting ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
