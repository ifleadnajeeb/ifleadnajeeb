import { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus, Search, Building2, Mail, Phone, User, Briefcase, FileText, Edit2, X, BarChart2,
  LayoutList, TrendingUp, IndianRupee, PieChart, Check, Wallet, Clock, CalendarDays,
  AlertCircle, Percent, Zap, RotateCcw, Receipt, Trash2, TrendingDown,
} from 'lucide-react';
import { customersService } from '../services/customers.service';
import { tasksService } from '@/features/tasks/services/tasks.service';
import { usersService, AppUser } from '@/features/users/services/users.service';
import { cn } from '@/shared/utils/cn';
import { CanDo } from '@/shared/permissions/CanDo';
import { useAuth } from '@/app/providers/auth-provider';

// ═════════════════════════════════════════════════════════════
//  Config
// ═════════════════════════════════════════════════════════════
const WORKFLOWS = {
  BUSINESS_SOLUTION: ['Advanced Payment', 'Details Collecting', 'Drafting', 'Balance Payment', 'Work Complete'],
  DIGITAL_SOLUTION: ['Advance Payment', 'Service Selection', 'Work In Progress', 'Balance Payment', 'Work Complete'],
  SOFTWARE_SOLUTION: ['Advance Payment', 'Work Start', 'After Work', 'Balance Payment', 'Project Delivered'],
};
type BusinessType = keyof typeof WORKFLOWS;
const BUSINESS_TYPES = Object.keys(WORKFLOWS) as BusinessType[];
const DIGITAL_SERVICES = ['Web Development', 'Logo Design', 'Marketing'];
const TOTAL_KEY = 'Total Project Value|';

const TYPE_LABEL: Record<string, string> = {
  BUSINESS_SOLUTION: 'Business Solution',
  DIGITAL_SOLUTION: 'Digital Solution',
  SOFTWARE_SOLUTION: 'Software Solution',
};
const TYPE_BADGE: Record<string, string> = {
  BUSINESS_SOLUTION: 'bg-blue-50 text-blue-700 border-blue-100',
  DIGITAL_SOLUTION: 'bg-purple-50 text-purple-700 border-purple-100',
  SOFTWARE_SOLUTION: 'bg-amber-50 text-amber-700 border-amber-100',
};

// Small animation library (no extra Tailwind plugin needed)
const ANIM_CSS = `
@keyframes cp-fade-up { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
@keyframes cp-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes cp-slide-in { from { transform: translateX(100%) } to { transform: none } }
@keyframes cp-zoom-in { from { opacity: 0; transform: scale(.96) } to { opacity: 1; transform: none } }
@keyframes cp-pop { 0% { transform: scale(.4); opacity: 0 } 60% { transform: scale(1.2) } 100% { transform: scale(1); opacity: 1 } }
@keyframes cp-shimmer { 0% { background-position: -600px 0 } 100% { background-position: 600px 0 } }
@keyframes cp-shake { 0%,100% { transform: none } 25% { transform: translateX(-4px) } 75% { transform: translateX(4px) } }
.cp-fade-up { animation: cp-fade-up .4s cubic-bezier(.2,.8,.2,1) both }
.cp-fade { animation: cp-fade .2s ease-out both }
.cp-slide-in { animation: cp-slide-in .32s cubic-bezier(.2,.8,.2,1) both }
.cp-zoom-in { animation: cp-zoom-in .22s ease-out both }
.cp-pop { animation: cp-pop .38s ease-out both }
.cp-shake { animation: cp-shake .3s ease-in-out }
.cp-skeleton { background: linear-gradient(90deg,#f3f4f6 25%,#e5e7eb 50%,#f3f4f6 75%); background-size: 1200px 100%; animation: cp-shimmer 1.3s linear infinite }
@media (prefers-reduced-motion: reduce) {
  .cp-fade-up, .cp-fade, .cp-slide-in, .cp-zoom-in, .cp-pop, .cp-shake, .cp-skeleton { animation: none }
}
`;

// ═════════════════════════════════════════════════════════════
//  Helpers
// ═════════════════════════════════════════════════════════════
const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const typeOf = (c: any): BusinessType =>
  (BUSINESS_TYPES.includes(c?.businessType) ? c.businessType : 'BUSINESS_SOLUTION') as BusinessType;
const isPaymentStep = (step: string) => step.toLowerCase().includes('payment');
const isBalanceStep = (step: string) => step.toLowerCase().includes('balance');

function fmtDate(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString('en-GB') : '—';
}

/**
 * completedSteps storage format (unchanged, backwards compatible):
 *   "Total Project Value|50000"  → contract value
 *   "Advance Payment|20000"      → payment step done with amount
 *   "Drafting"                   → normal step done
 */
function parseWorkflowData(steps: string[] = [], businessType: string = 'BUSINESS_SOLUTION') {
  let totalValue = 0;
  let totalPaid = 0;
  const stepMap: Record<string, { completed: boolean; amount?: number }> = {};

  (steps || []).forEach((s) => {
    if (s.startsWith(TOTAL_KEY)) {
      totalValue = Number(s.split('|')[1]) || 0;
    } else if (s.includes('|')) {
      const [name, amt] = s.split('|');
      const amount = Number(amt) || 0;
      stepMap[name] = { completed: true, amount };
      totalPaid += amount;
    } else {
      stepMap[s] = { completed: true };
    }
  });

  const flow = WORKFLOWS[businessType as BusinessType] || WORKFLOWS.BUSINESS_SOLUTION;
  const totalSteps = flow.length;
  const completedCount = flow.filter((s) => stepMap[s]?.completed).length;
  const pending = Math.max(0, totalValue - totalPaid);
  const collectedPct = totalValue > 0 ? Math.min(100, (totalPaid / totalValue) * 100) : 0;

  let payStatus: 'NOT_SET' | 'UNPAID' | 'PARTIAL' | 'PAID' = 'NOT_SET';
  if (totalValue > 0) payStatus = totalPaid <= 0 ? 'UNPAID' : pending <= 0 ? 'PAID' : 'PARTIAL';

  return { totalValue, totalPaid, pending, stepMap, totalSteps, completedCount, collectedPct, payStatus };
}

/** The list API caps pageSize at 100 — fetch every page so reports include all customers. */
async function fetchAllCustomers() {
  const all: any[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const res: any = await customersService.list({ page, pageSize: 100 });
    all.push(...(res?.data || []));
    totalPages = res?.meta?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages && page <= 100);
  return all.filter((c) => !isLedger(c));
}

// ═════════════════════════════════════════════════════════════
//  Expenses
//  Stored as entries on one hidden system record ("[System] Expense Ledger")
//  through the existing customers API — no database migration needed.
//  Entry format: EXP|id|businessType|amount|yyyy-mm-dd|addedBy|reason
// ═════════════════════════════════════════════════════════════
const LEDGER_NAME = '[System] Expense Ledger';
const isLedger = (c: any) => c?.name === LEDGER_NAME;

type Expense = { id: string; businessType: BusinessType; amount: number; date: string; by: string; reason: string; ledgerId: string };

function parseExpenses(ledger: any): Expense[] {
  return (ledger?.completedSteps || [])
    .filter((s: string) => s.startsWith('EXP|'))
    .map((s: string) => {
      const [, id, type, amount, date, by, ...rest] = s.split('|');
      return {
        id,
        businessType: (BUSINESS_TYPES.includes(type as BusinessType) ? type : 'BUSINESS_SOLUTION') as BusinessType,
        amount: Number(amount) || 0,
        date,
        by: decodeURIComponent(by || ''),
        reason: decodeURIComponent(rest.join('|') || ''),
        ledgerId: ledger.id,
      };
    });
}

async function fetchLedgers() {
  const res: any = await customersService.list({ search: LEDGER_NAME, page: 1, pageSize: 100 });
  return ((res?.data || []) as any[])
    .filter(isLedger)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

async function fetchExpenses(): Promise<Expense[]> {
  const ledgers = await fetchLedgers();
  return ledgers.flatMap(parseExpenses).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

async function addExpense(e: { businessType: BusinessType; amount: number; date: string; reason: string; by: string }) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const entry = ['EXP', id, e.businessType, String(e.amount), e.date, encodeURIComponent(e.by), encodeURIComponent(e.reason)].join('|');
  const ledgers = await fetchLedgers();
  if (ledgers.length === 0) {
    await customersService.create({
      name: LEDGER_NAME,
      businessType: 'BUSINESS_SOLUTION',
      notes: 'System record that stores company expenses. Do not edit or delete.',
      completedSteps: [entry],
    } as any);
    return;
  }
  const fresh: any = await customersService.get(ledgers[0].id); // latest copy, so we never overwrite other entries
  await customersService.update(ledgers[0].id, { completedSteps: [...(fresh?.completedSteps || []), entry] } as any);
}

async function deleteExpense(exp: Expense) {
  const fresh: any = await customersService.get(exp.ledgerId);
  const steps = (fresh?.completedSteps || []).filter((s: string) => !s.startsWith(`EXP|${exp.id}|`));
  await customersService.update(exp.ledgerId, { completedSteps: steps } as any);
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ═════════════════════════════════════════════════════════════
//  Animated UI primitives
// ═════════════════════════════════════════════════════════════
function useCountUp(target: number, duration = 800) {
  const [value, setValue] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    const from = current.current;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      current.current = from + (target - from) * eased;
      setValue(current.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return Math.round(value);
}

function Money({ value, className }: { value: number; className?: string }) {
  const v = useCountUp(value);
  return <span className={cn('tabular-nums', className)}>{inr(v)}</span>;
}

function AnimatedBar({ pct, className, height = 'h-1.5', track = 'bg-gray-200' }: { pct: number; className?: string; height?: string; track?: string }) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setW(Math.min(100, Math.max(0, pct))));
    return () => cancelAnimationFrame(id);
  }, [pct]);
  return (
    <div className={cn('w-full rounded-full overflow-hidden', track, height)}>
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', className ?? 'bg-brand')} style={{ width: `${w}%` }} />
    </div>
  );
}

function TypeBadge({ type }: { type: string }) {
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap', TYPE_BADGE[type] || TYPE_BADGE.BUSINESS_SOLUTION)}>
      {TYPE_LABEL[type] || type}
    </span>
  );
}

function PayStatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    PAID: ['Fully Paid', 'bg-green-50 text-green-700 border-green-200'],
    PARTIAL: ['Partially Paid', 'bg-amber-50 text-amber-700 border-amber-200'],
    UNPAID: ['Not Paid', 'bg-red-50 text-red-600 border-red-200'],
    NOT_SET: ['Value not set', 'bg-gray-50 text-ink-muted border-gray-200'],
  };
  const [label, cls] = map[status] || map.NOT_SET;
  return <span className={cn('inline-flex px-2 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap', cls)}>{label}</span>;
}

function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="cp-skeleton h-11 rounded-md" style={{ animationDelay: `${i * 80}ms` }} />
      ))}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Page
// ═════════════════════════════════════════════════════════════
export default function CustomersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'LIST' | 'ADMIN_REPORTS'>('LIST');
  const [filterType, setFilterType] = useState<'ALL' | BusinessType>('ALL');
  const [expenseOpen, setExpenseOpen] = useState(false);

  // Reports, expenses + business filters: Admin and BDM only
  const REPORT_ROLES = ['ADMIN', 'BDM']; // add 'CEO', 'OP_MANAGER' here if they should see it too
  const auth: any = useAuth();
  const authUser: any = auth?.user ?? auth;
  const role = String(typeof authUser?.role === 'string' ? authUser.role : authUser?.role?.name ?? '').toUpperCase();
  const canSeeReports = REPORT_ROLES.includes(role);

  useEffect(() => {
    if (!canSeeReports) { setViewMode('LIST'); setFilterType('ALL'); }
  }, [canSeeReports]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', 'list', search, page],
    queryFn: () => customersService.list({ search: search || undefined, page, pageSize: 50 }),
  });

  const displayedCustomers = ((data as any)?.data || []).filter((c: any) => !isLedger(c) && (filterType === 'ALL' || typeOf(c) === filterType));
  const totalPages = (data as any)?.meta?.totalPages ?? 1;

  return (
    <div className="space-y-5 pb-24">
      <style>{ANIM_CSS}</style>

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 cp-fade-up">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Customers</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Manage clients, workflows, payments and financial reports.</p>
        </div>

        <div className="flex items-center gap-2">
          {canSeeReports && (
            <div className="relative flex bg-gray-100 p-1 rounded-lg border border-ink-border">
              <span
                className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-md bg-white shadow-sm transition-transform duration-300 ease-out"
                style={{ transform: viewMode === 'LIST' ? 'translateX(0)' : 'translateX(100%)' }}
              />
              <button
                onClick={() => setViewMode('LIST')}
                className={cn('relative z-10 w-28 justify-center px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-colors', viewMode === 'LIST' ? 'text-brand' : 'text-ink-muted hover:text-ink')}
              >
                <LayoutList className="w-4 h-4" /> List
              </button>
              <button
                onClick={() => setViewMode('ADMIN_REPORTS')}
                className={cn('relative z-10 w-28 justify-center px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-colors', viewMode === 'ADMIN_REPORTS' ? 'text-brand' : 'text-ink-muted hover:text-ink')}
              >
                <BarChart2 className="w-4 h-4" /> Reports
              </button>
            </div>
          )}

          {canSeeReports && (
            <button onClick={() => setExpenseOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-brand text-brand bg-white text-[13.5px] font-medium hover:bg-brand-light active:scale-[.97] transition-all shadow-sm">
              <Receipt className="w-4 h-4" /> Add Expense
            </button>
          )}

          <CanDo permission="customers:create">
            <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all shadow-sm hover:shadow">
              <Plus className="w-4 h-4" /> New Customer
            </button>
          </CanDo>
        </div>
      </div>

      {viewMode === 'LIST' || !canSeeReports ? (
        <div key="list" className="space-y-4 cp-fade-up">
          {canSeeReports && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {(['ALL', ...BUSINESS_TYPES] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setFilterType(tab)}
                  className={cn(
                    'px-4 py-1.5 rounded-full text-[13px] font-medium transition-all whitespace-nowrap border',
                    filterType === tab ? 'bg-brand text-white border-brand shadow-sm' : 'bg-white border-ink-border text-ink-muted hover:bg-gray-50 hover:text-ink',
                  )}
                >
                  {tab === 'ALL' ? 'All Businesses' : TYPE_LABEL[tab]}
                </button>
              ))}
            </div>
          )}

          <div className="bg-white border border-ink-border rounded-xl p-3.5 shadow-sm">
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search by name, phone, email, company…"
                className="w-full h-10 pl-9 pr-3 border border-ink-border rounded-md text-[14px] bg-ink-bg focus:outline-none focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/10 transition-all"
              />
            </div>

            {isLoading && <SkeletonRows />}
            {error && <div className="py-12 text-center text-danger text-sm">Failed to load customers.</div>}

            {!isLoading && !error && displayedCustomers.length === 0 && (
              <div className="py-16 text-center cp-fade">
                <Building2 className="w-10 h-10 mx-auto text-ink-muted mb-3" />
                <p className="text-ink-muted text-sm">No customers found.</p>
              </div>
            )}

            {!isLoading && displayedCustomers.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[960px]">
                  <thead className="bg-ink-bg">
                    <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Business</th>
                      <th className="px-4 py-3">Workflow</th>
                      <th className="px-4 py-3">Payments</th>
                      <th className="px-4 py-3">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedCustomers.map((c: any, i: number) => {
                      const s = parseWorkflowData(c.completedSteps, typeOf(c));
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setSelected(c.id)}
                          className="border-t border-ink-border hover:bg-brand-light/40 cursor-pointer transition-colors cp-fade-up"
                          style={{ animationDelay: `${Math.min(i, 15) * 35}ms` }}
                        >
                          <td className="px-4 py-3">
                            <div className="font-medium text-ink">{c.name}</div>
                            {c.company && <div className="text-[12px] text-ink-muted">{c.company}</div>}
                          </td>
                          <td className="px-4 py-3 text-ink-muted">
                            {c.phone && <div className="flex items-center gap-1 text-[12.5px]"><Phone className="w-3 h-3" />{c.phone}</div>}
                            {c.email && <div className="flex items-center gap-1 text-[12.5px]"><Mail className="w-3 h-3" />{c.email}</div>}
                          </td>
                          <td className="px-4 py-3"><TypeBadge type={typeOf(c)} /></td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1 w-28">
                              <span className="text-[12px] font-medium text-ink">{s.completedCount} / {s.totalSteps} steps</span>
                              <AnimatedBar pct={(s.completedCount / s.totalSteps) * 100} className={s.completedCount === s.totalSteps ? 'bg-green-500' : 'bg-brand'} />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {s.totalValue > 0 || s.totalPaid > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="text-[12px] font-medium text-green-600">Paid: {inr(s.totalPaid)}</span>
                                {s.pending > 0
                                  ? <span className="text-[11.5px] text-red-500 font-medium">Pending: {inr(s.pending)}</span>
                                  : s.totalValue > 0 && <span className="text-[11.5px] text-green-700 font-medium flex items-center gap-1"><Check className="w-3 h-3" /> Fully paid</span>}
                              </div>
                            ) : (
                              <span className="text-[12px] text-ink-muted italic">No payments</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-ink-muted">{fmtDate(c.createdAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 pt-3 text-[13px]">
                <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 border border-ink-border rounded-md disabled:opacity-40 hover:bg-gray-50">Prev</button>
                <span className="text-ink-muted">Page {page} of {totalPages}</span>
                <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 border border-ink-border rounded-md disabled:opacity-40 hover:bg-gray-50">Next</button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <AdminReports key="reports" onOpenCustomer={setSelected} />
      )}

      {createOpen && (
        <CreateCustomerModal
          onClose={() => setCreateOpen(false)}
          onSuccess={() => { setCreateOpen(false); qc.invalidateQueries({ queryKey: ['customers'] }); }}
        />
      )}
      {selected && <CustomerDrawer customerId={selected} onClose={() => setSelected(null)} />}
      {expenseOpen && canSeeReports && (
        <AddExpenseModal
          userName={authUser?.name || role || 'User'}
          onClose={() => setExpenseOpen(false)}
          onSuccess={() => { setExpenseOpen(false); qc.invalidateQueries({ queryKey: ['customers'] }); }}
        />
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Add Expense Modal
// ═════════════════════════════════════════════════════════════
function AddExpenseModal({ userName, onClose, onSuccess }: { userName: string; onClose: () => void; onSuccess: () => void }) {
  const [businessType, setBusinessType] = useState<BusinessType>('BUSINESS_SOLUTION');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const value = Number(amount);
    if (!value || value <= 0) { setError('Enter a valid amount.'); return; }
    if (!date) { setError('Select the date.'); return; }
    if (reason.trim().length < 2) { setError('Enter what the expense was for.'); return; }
    setSubmitting(true);
    try {
      await addExpense({ businessType, amount: value, date, reason: reason.trim().slice(0, 300), by: userName });
      onSuccess();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Failed to save expense');
    } finally { setSubmitting(false); }
  };

  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4 cp-fade" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[480px] w-full cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-ink flex items-center gap-2"><Receipt className="w-4 h-4 text-brand" /> Add Expense</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">Business *</label>
            <div className="grid grid-cols-3 gap-2">
              {BUSINESS_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setBusinessType(t)}
                  className={cn('px-2 py-2 rounded-md border text-[12.5px] font-medium transition-all', businessType === t ? 'bg-brand text-white border-brand shadow-sm' : 'bg-white border-ink-border text-ink-muted hover:bg-gray-50')}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] text-ink-muted mb-1.5">Amount (₹) *</label>
              <input type="number" min={0} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 2500" className={input} />
            </div>
            <div>
              <label className="block text-[13px] text-ink-muted mb-1.5">Date *</label>
              <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className={input} />
            </div>
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">Reason / What for *</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} placeholder="e.g. Facebook ads for Digital Solution clients" className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px] resize-none focus:outline-none focus:border-brand" />
          </div>
          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button>
          <button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">{submitting ? 'Saving…' : 'Save Expense'}</button>
        </div>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Admin Reports
// ═════════════════════════════════════════════════════════════
function AdminReports({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const [reportType, setReportType] = useState<'ALL' | BusinessType>('ALL');
  const [reportSearch, setReportSearch] = useState('');

  const { data: allCustomers, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['customers', 'report-all'],
    queryFn: fetchAllCustomers,
  });

  const qc = useQueryClient();
  const { data: expenses = [], isLoading: expensesLoading } = useQuery({
    queryKey: ['customers', 'expenses'],
    queryFn: fetchExpenses,
  });
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const removeExpense = async (exp: Expense) => {
    if (!window.confirm(`Delete expense of ${inr(exp.amount)} (${exp.reason})?`)) return;
    setDeletingId(exp.id);
    try {
      await deleteExpense(exp);
      qc.invalidateQueries({ queryKey: ['customers'] });
    } catch { window.alert('Could not delete the expense. Please try again.'); } finally { setDeletingId(null); }
  };

  const expenseByType = useMemo(() => {
    const out = Object.fromEntries(BUSINESS_TYPES.map((t) => [t, 0])) as Record<BusinessType, number>;
    expenses.forEach((e) => { out[e.businessType] += e.amount; });
    return out;
  }, [expenses]);
  const totalExpenses = BUSINESS_TYPES.reduce((a, t) => a + expenseByType[t], 0);

  const stats = useMemo(() => {
    const out = {
      totalValue: 0, totalPaid: 0, totalPending: 0, clients: 0, fullyPaid: 0,
      byType: Object.fromEntries(BUSINESS_TYPES.map((t) => [t, { count: 0, value: 0, paid: 0, pending: 0 }])) as Record<BusinessType, { count: number; value: number; paid: number; pending: number }>,
      rows: [] as any[],
    };
    (allCustomers || []).forEach((c: any) => {
      const t = typeOf(c);
      const s = parseWorkflowData(c.completedSteps, t);
      out.totalValue += s.totalValue;
      out.totalPaid += s.totalPaid;
      out.totalPending += s.pending;
      out.clients += 1;
      if (s.payStatus === 'PAID') out.fullyPaid += 1;
      out.byType[t].count += 1;
      out.byType[t].value += s.totalValue;
      out.byType[t].paid += s.totalPaid;
      out.byType[t].pending += s.pending;
      out.rows.push({ ...c, _type: t, _s: s });
    });
    out.rows.sort((a, b) => b._s.pending - a._s.pending || b._s.totalValue - a._s.totalValue);
    return out;
  }, [allCustomers]);

  const collectionRate = stats.totalValue > 0 ? (stats.totalPaid / stats.totalValue) * 100 : 0;
  const netProfit = stats.totalPaid - totalExpenses;
  const rows = stats.rows.filter((r) =>
    (reportType === 'ALL' || r._type === reportType) &&
    (!reportSearch || String(r.name).toLowerCase().includes(reportSearch.toLowerCase())),
  );

  if (isLoading || expensesLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-28 rounded-xl" />)}
        </div>
        <div className="cp-skeleton h-6 w-56 rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-44 rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-8 text-center cp-fade-up">
        <AlertCircle className="w-8 h-8 text-red-500 mx-auto mb-2" />
        <p className="text-ink font-medium">Could not load the financial report.</p>
        <button onClick={() => refetch()} className="mt-3 px-4 py-2 rounded-md bg-brand text-white text-[13px]">Try again</button>
      </div>
    );
  }

  const kpis = [
    { label: 'Total Gross Value', value: stats.totalValue, icon: Briefcase, tone: 'text-ink', iconTone: 'text-blue-500', bg: 'bg-blue-50', sub: `${stats.clients} clients` },
    { label: 'Total Amount Collected', value: stats.totalPaid, icon: TrendingUp, tone: 'text-green-600', iconTone: 'text-green-600', bg: 'bg-green-50', sub: `${stats.fullyPaid} fully paid` },
    { label: 'Total Pending Balance', value: stats.totalPending, icon: IndianRupee, tone: 'text-red-500', iconTone: 'text-red-500', bg: 'bg-red-50', sub: `${stats.clients - stats.fullyPaid} with balance / not set` },
    { label: 'Total Expenses', value: totalExpenses, icon: TrendingDown, tone: 'text-orange-600', iconTone: 'text-orange-600', bg: 'bg-orange-50', sub: `${expenses.length} expense entries` },
    { label: 'Net Profit', value: netProfit, icon: Wallet, tone: netProfit >= 0 ? 'text-emerald-700' : 'text-red-600', iconTone: 'text-emerald-700', bg: 'bg-emerald-50', sub: 'Collected − Expenses' },
  ];
  const visibleExpenses = expenses.filter((e) => reportType === 'ALL' || e.businessType === reportType);

  return (
    <div className="space-y-6">
      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {kpis.map((k, i) => (
          <div key={k.label} className="group bg-white border border-ink-border rounded-xl p-5 shadow-sm relative overflow-hidden hover:shadow-md hover:-translate-y-0.5 transition-all cp-fade-up" style={{ animationDelay: `${i * 80}ms` }}>
            <div className={cn('absolute -top-6 -right-6 w-28 h-28 rounded-full transition-transform duration-500 group-hover:scale-125', k.bg)} />
            <div className="relative">
              <div className={cn('flex items-center gap-2.5 mb-2', k.iconTone)}>
                <k.icon className="w-5 h-5" />
                <h3 className={cn('font-semibold text-[14px]', i === 0 ? 'text-ink-muted' : '')}>{k.label}</h3>
              </div>
              <p className={cn('text-2xl font-bold', k.tone)}>{k.value < 0 && '−'}<Money value={Math.abs(k.value)} /></p>
              <p className="text-[12px] text-ink-muted mt-1">{k.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Collection rate */}
      <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm cp-fade-up" style={{ animationDelay: '240ms' }}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><Percent className="w-4 h-4 text-brand" /> Overall Collection Rate</h3>
          <div className="flex items-center gap-3">
            {isFetching && <span className="text-[11px] text-ink-muted">Refreshing…</span>}
            <span className="text-[15px] font-bold text-green-600">{collectionRate.toFixed(1)}%</span>
          </div>
        </div>
        <AnimatedBar pct={collectionRate} height="h-3" className="bg-gradient-to-r from-green-400 to-green-600" />
        <div className="flex justify-between text-[12px] text-ink-muted mt-2">
          <span>Collected {inr(stats.totalPaid)}</span>
          <span>Target {inr(stats.totalValue)}</span>
        </div>
      </div>

      {/* Business type breakdown */}
      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2"><PieChart className="w-5 h-5 text-brand" /> Business Type Breakdown</h3>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {BUSINESS_TYPES.map((type, i) => {
            const s = stats.byType[type];
            const pct = s.value > 0 ? (s.paid / s.value) * 100 : 0;
            const exp = expenseByType[type];
            const profit = s.paid - exp;
            return (
              <button
                key={type}
                onClick={() => setReportType(reportType === type ? 'ALL' : type)}
                className={cn(
                  'text-left bg-white border rounded-xl p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all cp-fade-up',
                  reportType === type ? 'border-brand ring-2 ring-brand/15' : 'border-ink-border',
                )}
                style={{ animationDelay: `${300 + i * 80}ms` }}
              >
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-ink-border">
                  <h4 className="font-bold text-brand uppercase tracking-wide text-[14px]">{TYPE_LABEL[type]}</h4>
                  <span className="text-[11px] text-ink-muted">{reportType === type ? 'Filtering ✓' : 'Click to filter'}</span>
                </div>
                <div className="space-y-2 text-[13px]">
                  <div className="flex justify-between"><span className="text-ink-muted">Total Clients</span><span className="font-semibold">{s.count}</span></div>
                  <div className="flex justify-between"><span className="text-ink-muted">Contract Value</span><Money value={s.value} className="font-semibold" /></div>
                  <div className="flex justify-between text-green-600"><span>Collected</span><Money value={s.paid} className="font-semibold" /></div>
                  <div className="flex justify-between text-red-500"><span>Pending</span><Money value={s.pending} className="font-semibold" /></div>
                  <div className="flex justify-between text-orange-600"><span>Expenses</span><Money value={exp} className="font-semibold" /></div>
                  <div className={cn('flex justify-between pt-2 border-t border-dashed border-ink-border font-bold', profit >= 0 ? 'text-emerald-700' : 'text-red-600')}>
                    <span>Profit</span><span>{profit < 0 && '−'}<Money value={Math.abs(profit)} /></span>
                  </div>
                </div>
                <div className="mt-3">
                  <AnimatedBar pct={pct} className="bg-green-500" />
                  <div className="text-[11px] text-ink-muted mt-1 text-right">{pct.toFixed(0)}% collected</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Detailed table */}
      <div>
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h3 className="text-[16px] font-semibold text-ink flex items-center gap-2">
            <FileText className="w-5 h-5 text-brand" /> Detailed Client Financials
            {reportType !== 'ALL' && (
              <button onClick={() => setReportType('ALL')} className="ml-1 inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand">
                {TYPE_LABEL[reportType]} <X className="w-3 h-3" />
              </button>
            )}
          </h3>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted" />
            <input value={reportSearch} onChange={(e) => setReportSearch(e.target.value)} placeholder="Search client…" className="h-9 pl-8 pr-3 w-56 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand" />
          </div>
        </div>

        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead className="bg-ink-bg">
                <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                  <th className="px-5 py-3">Client Name</th>
                  <th className="px-5 py-3">Business Type</th>
                  <th className="px-5 py-3">Contract Value</th>
                  <th className="px-5 py-3 text-green-600">Paid Amount</th>
                  <th className="px-5 py-3 text-red-500">Pending Amount</th>
                  <th className="px-5 py-3">Collection</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-ink-muted">No clients to show.</td></tr>
                )}
                {rows.map((c: any, i: number) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenCustomer(c.id)}
                    className="border-t border-ink-border hover:bg-brand-light/40 cursor-pointer transition-colors cp-fade-up"
                    style={{ animationDelay: `${Math.min(i, 15) * 30}ms` }}
                  >
                    <td className="px-5 py-3 font-medium text-ink">{c.name}</td>
                    <td className="px-5 py-3"><TypeBadge type={c._type} /></td>
                    <td className="px-5 py-3 font-medium">{c._s.totalValue > 0 ? inr(c._s.totalValue) : <span className="text-ink-muted italic text-[12px]">Not set</span>}</td>
                    <td className="px-5 py-3 text-green-600 font-medium">{inr(c._s.totalPaid)}</td>
                    <td className="px-5 py-3 text-red-500 font-medium">{inr(c._s.pending)}</td>
                    <td className="px-5 py-3 w-36">
                      <AnimatedBar pct={c._s.collectedPct} className={c._s.collectedPct >= 100 ? 'bg-green-500' : 'bg-amber-400'} />
                      <div className="text-[11px] text-ink-muted mt-0.5">{c._s.collectedPct.toFixed(0)}%</div>
                    </td>
                    <td className="px-5 py-3"><PayStatusBadge status={c._s.payStatus} /></td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 0 && (
                <tfoot className="bg-ink-bg border-t border-ink-border font-semibold text-[13px]">
                  <tr>
                    <td className="px-5 py-3" colSpan={2}>Total ({rows.length} clients)</td>
                    <td className="px-5 py-3">{inr(rows.reduce((a, r) => a + r._s.totalValue, 0))}</td>
                    <td className="px-5 py-3 text-green-600">{inr(rows.reduce((a, r) => a + r._s.totalPaid, 0))}</td>
                    <td className="px-5 py-3 text-red-500">{inr(rows.reduce((a, r) => a + r._s.pending, 0))}</td>
                    <td className="px-5 py-3" colSpan={2}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>

      {/* Expenses list */}
      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2">
          <Receipt className="w-5 h-5 text-brand" /> Expenses
          {reportType !== 'ALL' && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand">{TYPE_LABEL[reportType]}</span>}
          <span className="ml-auto text-[13px] font-semibold text-orange-600">{inr(visibleExpenses.reduce((a, e) => a + e.amount, 0))}</span>
        </h3>
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-ink-bg">
                <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Business</th>
                  <th className="px-5 py-3">Reason</th>
                  <th className="px-5 py-3">Added By</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {visibleExpenses.length === 0 && (
                  <tr><td colSpan={6} className="px-5 py-10 text-center text-ink-muted">No expenses added yet. Use <b>Add Expense</b> at the top.</td></tr>
                )}
                {visibleExpenses.map((e, i) => (
                  <tr key={e.id} className="border-t border-ink-border hover:bg-gray-50 transition-colors cp-fade-up" style={{ animationDelay: `${Math.min(i, 15) * 30}ms` }}>
                    <td className="px-5 py-3 text-ink-muted whitespace-nowrap">{e.date ? fmtDate(e.date) : '—'}</td>
                    <td className="px-5 py-3"><TypeBadge type={e.businessType} /></td>
                    <td className="px-5 py-3 text-ink">{e.reason}</td>
                    <td className="px-5 py-3 text-ink-muted">{e.by || '—'}</td>
                    <td className="px-5 py-3 text-right font-semibold text-orange-600 whitespace-nowrap">{inr(e.amount)}</td>
                    <td className="px-5 py-3 text-right">
                      <button onClick={() => removeExpense(e)} disabled={deletingId === e.id} title="Delete expense" className="w-8 h-8 rounded-md text-ink-muted hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40">
                        <Trash2 className="w-4 h-4 mx-auto" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Create Modal
// ═════════════════════════════════════════════════════════════
function CreateCustomerModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('BUSINESS_SOLUTION');
  const [serviceType, setServiceType] = useState('Web Development');
  const [contractValue, setContractValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (name.trim().length < 2) { setError('Name must be at least 2 characters'); return; }
    const value = Number(contractValue);
    if (contractValue && (!value || value < 0)) { setError('Contract value must be a positive number'); return; }
    setSubmitting(true);
    try {
      await customersService.create({
        name: name.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        company: company.trim() || undefined,
        businessType,
        serviceType: businessType === 'DIGITAL_SOLUTION' ? serviceType : undefined,
        completedSteps: value > 0 ? [`${TOTAL_KEY}${value}`] : [],
      } as any);
      onSuccess();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Failed to create customer');
    } finally { setSubmitting(false); }
  };

  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4 cp-fade" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[520px] w-full cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-ink">New Customer</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>
        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Name *</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={input} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Phone</label><input value={phone} onChange={(e) => setPhone(e.target.value)} className={input} /></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></div>
          </div>
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Company</label><input value={company} onChange={(e) => setCompany(e.target.value)} className={input} /></div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] text-ink-muted mb-1.5">Business Type</label>
              <select value={businessType} onChange={(e) => setBusinessType(e.target.value as BusinessType)} className={cn(input, 'bg-white')}>
                {BUSINESS_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[13px] text-ink-muted mb-1.5">Contract Value (₹)</label>
              <input type="number" min={0} value={contractValue} onChange={(e) => setContractValue(e.target.value)} placeholder="Optional" className={input} />
            </div>
          </div>

          {businessType === 'DIGITAL_SOLUTION' && (
            <div className="cp-fade-up">
              <label className="block text-[13px] text-ink-muted mb-1.5">Digital Service Required</label>
              <select value={serviceType} onChange={(e) => setServiceType(e.target.value)} className={cn(input, 'bg-white')}>
                {DIGITAL_SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}

          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button>
          <button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">{submitting ? 'Creating…' : 'Create'}</button>
        </div>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Customer Drawer
// ═════════════════════════════════════════════════════════════
function CustomerDrawer({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [editingTotal, setEditingTotal] = useState(false);
  const [totalValueInput, setTotalValueInput] = useState('');
  const [stepPayments, setStepPayments] = useState<Record<string, string>>({});
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [stepError, setStepError] = useState<{ step: string; msg: string } | null>(null);
  const [localSteps, setLocalSteps] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => customersService.get(customerId),
  });

  const { data: worksData, isLoading: worksLoading } = useQuery({
    queryKey: ['customer-works', customerId],
    queryFn: () => tasksService.list({ pageSize: 50 } as any),
  });

  useEffect(() => {
    if (data) setLocalSteps((data as any).completedSteps || []);
  }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const c: any = data;
  const currentBusinessType = typeOf(c);
  const workflowSteps = WORKFLOWS[currentBusinessType];
  const wf = parseWorkflowData(localSteps, currentBusinessType);
  const customerWorks = (((worksData as any)?.data || worksData || []) as any[]).filter((t: any) => t.customerId === customerId);

  // ── persistence ──
  const saveSteps = async (newSteps: string[], successMsg?: string) => {
    const prev = localSteps;
    setLocalSteps(newSteps); // optimistic
    try {
      await customersService.update(customerId, { completedSteps: newSteps } as any);
      qc.invalidateQueries({ queryKey: ['customer', customerId] });
      qc.invalidateQueries({ queryKey: ['customers'] }); // refreshes list + admin report
      if (successMsg) setToast(successMsg);
      return true;
    } catch (e: any) {
      setLocalSteps(prev);
      setToast(e?.response?.data?.message || 'Could not save. Please try again.');
      return false;
    }
  };

  const withoutStep = (steps: string[], step: string) => steps.filter((s) => s !== step && !s.startsWith(`${step}|`));

  /** Pending balance if this step's own recorded amount is ignored (so you can re-enter a step's payment). */
  const pendingExcluding = (step: string) => Math.max(0, wf.totalValue - (wf.totalPaid - (wf.stepMap[step]?.amount || 0)));

  const recordPayment = async (step: string, amount: number) => {
    setStepError(null);
    if (!amount || amount <= 0) { setStepError({ step, msg: 'Enter a valid amount.' }); return; }
    if (wf.totalValue > 0 && amount > pendingExcluding(step)) {
      setStepError({ step, msg: `Amount is more than the pending balance (${inr(pendingExcluding(step))}).` });
      return;
    }
    setBusyStep(step);
    const ok = await saveSteps([...withoutStep(localSteps, step), `${step}|${amount}`], `${step}: ${inr(amount)} recorded`);
    if (ok) setStepPayments((p) => ({ ...p, [step]: '' }));
    setBusyStep(null);
  };

  const onStepClick = async (step: string) => {
    setStepError(null);
    const info = wf.stepMap[step];

    // Un-complete a step
    if (info?.completed) {
      if (info.amount && !window.confirm(`Remove the ${inr(info.amount)} payment recorded for "${step}"?`)) return;
      setBusyStep(step);
      await saveSteps(withoutStep(localSteps, step), `${step} marked as not done`);
      setBusyStep(null);
      return;
    }

    if (isPaymentStep(step)) {
      // Balance Payment → automatically settle the whole pending amount
      if (isBalanceStep(step)) {
        if (wf.totalValue <= 0) { setStepError({ step, msg: 'Set the Total Contract Value first.' }); return; }
        const remaining = pendingExcluding(step);
        if (remaining <= 0) {
          setBusyStep(step);
          await saveSteps([...withoutStep(localSteps, step), step], 'Already fully paid — step completed');
          setBusyStep(null);
          return;
        }
        await recordPayment(step, remaining);
        return;
      }
      // Other payment steps need an amount
      const typed = Number(stepPayments[step]);
      if (typed > 0) { await recordPayment(step, typed); return; }
      setStepError({ step, msg: 'Enter the amount received, then press Add.' });
      return;
    }

    setBusyStep(step);
    await saveSteps([...localSteps, step], `${step} completed`);
    setBusyStep(null);
  };

  const saveTotalValue = async () => {
    const v = Number(totalValueInput);
    if (!v || v <= 0) { setStepError({ step: '__total', msg: 'Enter a valid contract value.' }); return; }
    if (v < wf.totalPaid) { setStepError({ step: '__total', msg: `Contract value cannot be less than already collected (${inr(wf.totalPaid)}).` }); return; }
    setStepError(null);
    setBusyStep('__total');
    const ok = await saveSteps([...localSteps.filter((s) => !s.startsWith(TOTAL_KEY)), `${TOTAL_KEY}${v}`], 'Contract value saved');
    if (ok) { setTotalValueInput(''); setEditingTotal(false); }
    setBusyStep(null);
  };

  const saveNote = async () => {
    setSavingNote(true);
    try {
      await customersService.update(customerId, { notes: noteText });
      qc.invalidateQueries({ queryKey: ['customer', customerId] });
      setIsEditingNote(false);
      setToast('Notes saved');
    } catch { setToast('Could not save notes'); } finally { setSavingNote(false); }
  };

  const firstOpenIdx = workflowSteps.findIndex((s) => !wf.stepMap[s]?.completed);

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40 cp-fade" onClick={onClose} />
      <aside className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[660px] bg-ink-bg shadow-2xl flex flex-col overflow-y-auto cp-slide-in">
        <div className="bg-white border-b border-ink-border px-5 py-3 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-brand/10 text-brand flex items-center justify-center shrink-0"><User className="w-4 h-4" /></div>
            <h2 className="text-base font-semibold text-ink truncate">{c?.name || 'Customer'}</h2>
            {c && <TypeBadge type={currentBusinessType} />}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>

        {isLoading && <div className="p-5 space-y-4">{[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-36 rounded-xl" />)}</div>}
        {isError && <div className="p-10 text-center text-red-500">Error loading customer.</div>}

        {c && (
          <div className="p-5 space-y-4">
            {/* ── Profile ── */}
            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up">
              <div className="grid grid-cols-[120px_1fr] gap-y-2 text-[13.5px]">
                <span className="text-ink-muted">Phone</span><span className="text-ink">{c.phone ?? '—'}</span>
                <span className="text-ink-muted">Email</span><span className="text-ink break-all">{c.email ?? '—'}</span>
                <span className="text-ink-muted">Company</span><span className="text-ink">{c.company ?? '—'}</span>
                <span className="text-ink-muted">Business</span><span className="text-brand font-medium">{TYPE_LABEL[currentBusinessType]}</span>
                {c.serviceType && <><span className="text-ink-muted">Service</span><span className="text-brand font-medium">{c.serviceType}</span></>}
                {c.owner?.name && <><span className="text-ink-muted">Owner</span><span className="text-ink">{c.owner.name}</span></>}
                <span className="text-ink-muted">Created</span><span className="text-ink">{fmtDate(c.createdAt)}</span>
              </div>
            </section>

            {/* ── Workflow & Payments ── */}
            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '60ms' }}>
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2">
                  <Check className="w-4 h-4 text-brand" strokeWidth={3} /> Workflow Progress
                </h3>
                <span className="text-[12px] font-medium text-ink-muted">{wf.completedCount} / {wf.totalSteps} steps</span>
              </div>
              <AnimatedBar pct={(wf.completedCount / wf.totalSteps) * 100} height="h-2" className={wf.completedCount === wf.totalSteps ? 'bg-green-500' : 'bg-brand'} />

              {/* Financial summary */}
              <div className="grid grid-cols-3 gap-2 mt-4">
                <div className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                  <div className="text-[11px] uppercase tracking-wide text-ink-muted flex items-center gap-1"><Wallet className="w-3 h-3" /> Contract Value</div>
                  <Money value={wf.totalValue} className="block text-[16px] font-bold text-ink mt-0.5" />
                </div>
                <div className="rounded-lg border border-green-100 bg-green-50 p-3">
                  <div className="text-[11px] uppercase tracking-wide text-green-700 flex items-center gap-1"><TrendingUp className="w-3 h-3" /> Collected</div>
                  <Money value={wf.totalPaid} className="block text-[16px] font-bold text-green-600 mt-0.5" />
                </div>
                <div className={cn('rounded-lg border p-3 transition-colors', wf.totalValue > 0 && wf.pending === 0 ? 'border-green-100 bg-green-50' : 'border-red-100 bg-red-50')}>
                  <div className={cn('text-[11px] uppercase tracking-wide flex items-center gap-1', wf.totalValue > 0 && wf.pending === 0 ? 'text-green-700' : 'text-red-600')}><Clock className="w-3 h-3" /> Pending</div>
                  {wf.totalValue > 0 && wf.pending === 0
                    ? <span className="block text-[14px] font-bold text-green-600 mt-0.5 cp-pop">Fully Paid ✓</span>
                    : <Money value={wf.pending} className="block text-[16px] font-bold text-red-500 mt-0.5" />}
                </div>
              </div>
              {wf.totalValue > 0 && (
                <div className="mt-2">
                  <AnimatedBar pct={wf.collectedPct} className="bg-green-500" />
                  <div className="text-[11px] text-ink-muted mt-1 text-right">{wf.collectedPct.toFixed(0)}% collected</div>
                </div>
              )}

              {/* Contract value editor */}
              <div className="flex items-center gap-2 mt-3 bg-gray-50 p-3 rounded-lg border border-gray-100">
                <label className="text-[13px] font-medium text-ink flex-1">Total Contract Value</label>
                {wf.totalValue > 0 && !editingTotal ? (
                  <div className="flex items-center gap-3">
                    <span className="text-[14px] font-semibold text-ink">{inr(wf.totalValue)}</span>
                    <button onClick={() => { setTotalValueInput(String(wf.totalValue)); setEditingTotal(true); }} className="text-[12px] text-brand hover:underline flex items-center gap-1"><Edit2 className="w-3 h-3" /> Edit</button>
                  </div>
                ) : (
                  <div className="flex gap-2 cp-fade">
                    <input
                      type="number" min={0} autoFocus={editingTotal} placeholder="e.g. 50000"
                      value={totalValueInput}
                      onChange={(e) => setTotalValueInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && saveTotalValue()}
                      className="w-32 h-8 px-2 border border-ink-border rounded-md text-[12px] focus:outline-none focus:border-brand"
                    />
                    <button onClick={saveTotalValue} disabled={busyStep === '__total'} className="h-8 px-3 bg-brand text-white rounded-md text-[12px] font-medium disabled:opacity-50 active:scale-95 transition-transform">
                      {busyStep === '__total' ? '…' : 'Set'}
                    </button>
                    {editingTotal && <button onClick={() => { setEditingTotal(false); setStepError(null); }} className="h-8 px-2 text-[12px] text-ink-muted hover:text-ink">Cancel</button>}
                  </div>
                )}
              </div>
              {stepError?.step === '__total' && <p className="text-[12px] text-red-500 mt-1.5 cp-shake">{stepError.msg}</p>}

              {/* Steps timeline */}
              <ol className="mt-4 relative">
                {workflowSteps.map((step, idx) => {
                  const info = wf.stepMap[step];
                  const done = !!info?.completed;
                  const amount = info?.amount;
                  const payment = isPaymentStep(step);
                  const balance = isBalanceStep(step);
                  const isNext = idx === firstOpenIdx;
                  const remaining = pendingExcluding(step);
                  const busy = busyStep === step;
                  const last = idx === workflowSteps.length - 1;

                  return (
                    <li key={step} className="relative pl-11 pb-4 last:pb-0">
                      {!last && <span className={cn('absolute left-[15px] top-8 bottom-0 w-0.5 transition-colors duration-500', done ? 'bg-green-400' : 'bg-gray-200')} />}
                      <button
                        onClick={() => onStepClick(step)}
                        disabled={busy}
                        title={done ? 'Click to undo' : balance ? 'Click to collect the full pending balance' : 'Click to complete'}
                        className={cn(
                          'absolute left-0 top-0 w-8 h-8 rounded-full border-2 flex items-center justify-center transition-all duration-300 hover:scale-110 active:scale-95',
                          done ? 'bg-green-500 border-green-500 text-white' : isNext ? 'bg-white border-brand text-brand ring-4 ring-brand/10' : 'bg-white border-gray-300 text-gray-400',
                          busy && 'animate-pulse',
                        )}
                      >
                        {done ? <Check key="c" className="w-4 h-4 cp-pop" strokeWidth={3} /> : <span className="text-[12px] font-semibold">{idx + 1}</span>}
                      </button>

                      <div className={cn('rounded-lg border p-3 transition-all duration-300', done ? 'border-green-100 bg-green-50/50' : isNext ? 'border-brand/30 bg-white shadow-sm' : 'border-gray-100 bg-white')}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 cursor-pointer" onClick={() => onStepClick(step)}>
                            <span className={cn('text-[14px] font-medium transition-colors', done ? 'text-green-700' : 'text-ink')}>{step}</span>
                            {isNext && !done && <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-brand/10 text-brand">Next</span>}
                            {done && amount ? <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700 cp-pop">{inr(amount)} paid</span> : null}
                            {done && <span className="text-[11px] text-ink-muted flex items-center gap-0.5"><RotateCcw className="w-3 h-3" /> undo</span>}
                          </div>

                          {payment && !amount && (
                            <div className="flex items-center gap-2">
                              <input
                                type="number" min={0}
                                placeholder={balance && wf.totalValue > 0 ? String(remaining) : 'Amount'}
                                value={stepPayments[step] || ''}
                                onChange={(e) => setStepPayments((p) => ({ ...p, [step]: e.target.value }))}
                                onKeyDown={(e) => e.key === 'Enter' && recordPayment(step, Number(stepPayments[step] || (balance ? remaining : 0)))}
                                className="w-28 h-8 px-2 border border-ink-border rounded-md text-[12px] focus:outline-none focus:border-brand"
                              />
                              <button
                                onClick={() => recordPayment(step, Number(stepPayments[step] || (balance ? remaining : 0)))}
                                disabled={busy || (!stepPayments[step] && !(balance && remaining > 0))}
                                className="h-8 px-3 bg-brand text-white rounded-md text-[12px] font-medium disabled:opacity-40 active:scale-95 transition-all"
                              >
                                {busy ? '…' : 'Add'}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Balance helper: auto-fills remaining amount */}
                        {payment && balance && !amount && wf.totalValue > 0 && remaining > 0 && (
                          <button
                            onClick={() => recordPayment(step, remaining)}
                            disabled={busy}
                            className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-green-700 bg-green-50 border border-green-200 rounded-full px-3 py-1 hover:bg-green-100 transition-colors"
                          >
                            <Zap className="w-3.5 h-3.5" /> Collect full balance {inr(remaining)}
                          </button>
                        )}
                        {payment && done && !amount && (
                          <p className="mt-1.5 text-[11.5px] text-amber-600">Marked done without an amount — enter the amount to include it in reports.</p>
                        )}
                        {stepError?.step === step && <p className="text-[12px] text-red-500 mt-1.5 cp-shake">{stepError.msg}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* ── Notes ── */}
            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '120ms' }}>
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><FileText className="w-4 h-4 text-brand" /> Customer Notes & Requirements</h3>
                {!isEditingNote && (
                  <button onClick={() => { setNoteText(c.notes || ''); setIsEditingNote(true); }} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium">
                    <Edit2 className="w-3 h-3" /> {c.notes ? 'Edit Note' : 'Add Note'}
                  </button>
                )}
              </div>
              {isEditingNote ? (
                <div className="space-y-3 cp-fade">
                  <textarea autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={5000} className="w-full h-32 p-3 text-[13px] border border-ink-border rounded-md resize-none focus:outline-none focus:border-brand" placeholder="Write details, requirements, or notes here…" />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-ink-muted">{noteText.length} / 5000</span>
                    <div className="flex gap-2">
                      <button onClick={() => setIsEditingNote(false)} className="px-4 py-1.5 text-[13px] border border-ink-border rounded-md hover:bg-gray-50">Cancel</button>
                      <button onClick={saveNote} disabled={savingNote} className="px-4 py-1.5 text-[13px] bg-brand text-white rounded-md disabled:opacity-50">{savingNote ? 'Saving…' : 'Save Note'}</button>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[13px] text-ink whitespace-pre-wrap leading-relaxed">{c.notes || <span className="text-ink-muted italic">No notes added yet.</span>}</p>
              )}
            </section>

            {/* ── Assigned works ── */}
            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '180ms' }}>
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-brand" /> Assigned Works
                  {customerWorks.length > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-gray-100 text-ink-muted">{customerWorks.length}</span>}
                </h3>
                <button onClick={() => setAssignModalOpen(true)} className="inline-flex items-center gap-1 text-[12px] text-white bg-brand px-3 py-1.5 rounded-md font-medium hover:bg-brand-hover active:scale-95 transition-all">
                  <Plus className="w-3.5 h-3.5" /> Assign Work
                </button>
              </div>

              {worksLoading ? (
                <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="cp-skeleton h-24 rounded-lg" />)}</div>
              ) : customerWorks.length === 0 ? (
                <div className="text-center py-8 border border-dashed border-ink-border rounded-lg">
                  <Briefcase className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  <p className="text-[13px] text-ink-muted">No works assigned yet.</p>
                  <button onClick={() => setAssignModalOpen(true)} className="mt-2 text-[12px] text-brand font-medium hover:underline">Assign the first work →</button>
                </div>
              ) : (
                <div className="space-y-3">
                  {customerWorks.map((w: any, i: number) => <WorkCard key={w.id} work={w} index={i} />)}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div className="sticky bottom-4 mx-auto mb-4 z-20 cp-fade-up">
            <div className="px-4 py-2 rounded-full bg-ink text-white text-[13px] shadow-lg flex items-center gap-2">
              <Check className="w-4 h-4 text-green-400" /> {toast}
            </div>
          </div>
        )}
      </aside>

      {assignModalOpen && c && (
        <AssignWorkModal
          customerId={customerId}
          customerName={c.name}
          onClose={() => setAssignModalOpen(false)}
          onSuccess={() => { setAssignModalOpen(false); setToast('Work assigned'); qc.invalidateQueries({ queryKey: ['customer-works', customerId] }); }}
        />
      )}
    </>
  );
}

// ─── Work card ───
const WORK_STAGES = ['Assigned', 'Accepted', 'In Progress', 'Review', 'Done'];

function workStage(w: any) {
  if (w.status === 'DONE') return 4;
  if (w.reviewStatus === 'PENDING_REVIEW') return 3;
  if (w.status === 'IN_PROGRESS') return 2;
  if (w.acceptance === 'ACCEPTED') return 1;
  return 0;
}

function WorkCard({ work: w, index }: { work: any; index: number }) {
  const stage = workStage(w);
  const progress = [10, 25, 55, 80, 100][stage];
  const overdue = w.dueAt && w.status !== 'DONE' && new Date(w.dueAt).getTime() < Date.now();
  const statusText = String(w.status || 'TODO').replace(/_/g, ' ');
  const statusCls =
    w.status === 'DONE' ? 'bg-green-100 text-green-700'
      : w.status === 'IN_PROGRESS' ? 'bg-blue-100 text-blue-700'
        : w.acceptance === 'REJECTED' ? 'bg-red-100 text-red-600'
          : 'bg-amber-100 text-amber-700';

  return (
    <div className="border border-ink-border rounded-lg p-4 bg-white hover:shadow-md hover:border-brand/30 transition-all cp-fade-up" style={{ animationDelay: `${index * 60}ms` }}>
      <div className="flex justify-between items-start gap-2 mb-2">
        <div className="min-w-0">
          <div className="font-medium text-ink truncate">{w.title}</div>
          {w.description && <p className="text-[12px] text-ink-muted mt-0.5 line-clamp-2">{w.description}</p>}
        </div>
        <span className={cn('px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap capitalize', statusCls)}>{statusText.toLowerCase()}</span>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 text-[12px] text-ink-muted mb-3">
        <span className="flex items-center gap-1.5">
          <span className="w-5 h-5 rounded-full bg-brand/10 text-brand text-[10px] font-bold flex items-center justify-center">
            {(w.assignedTo?.name || '?').charAt(0).toUpperCase()}
          </span>
          <strong className="text-ink font-medium">{w.assignedTo?.name || 'Unassigned'}</strong>
        </span>
        {w.dueAt && (
          <span className={cn('flex items-center gap-1', overdue && 'text-red-500 font-medium')}>
            <CalendarDays className="w-3.5 h-3.5" /> {overdue ? 'Overdue · ' : 'Due '}{fmtDate(w.dueAt)}
          </span>
        )}
      </div>

      {/* Stage stepper */}
      <div className="flex items-center gap-1 mb-2">
        {WORK_STAGES.map((s, i) => (
          <div key={s} className="flex-1">
            <div className={cn('h-1.5 rounded-full transition-colors duration-500', i <= stage ? (stage === 4 ? 'bg-green-500' : 'bg-brand') : 'bg-gray-200')} style={{ transitionDelay: `${i * 90}ms` }} />
            <div className={cn('text-[10px] mt-1 text-center', i === stage ? 'text-ink font-semibold' : 'text-ink-muted')}>{s}</div>
          </div>
        ))}
      </div>
      <div className="text-right text-[11px] text-ink-muted">{progress}% complete</div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════
//  Assign Work Modal
// ═════════════════════════════════════════════════════════════
function AssignWorkModal({ customerId, customerName, onClose, onSuccess }: { customerId: string; customerName: string; onClose: () => void; onSuccess: () => void }) {
  const [title, setTitle] = useState(`Work for ${customerName}`);
  const [instructions, setInstructions] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: users, isLoading } = useQuery({ queryKey: ['assignable-users'], queryFn: usersService.assignable });
  const userList: AppUser[] = Array.isArray(users) ? users : ((users as any)?.data || []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await tasksService.create({
        title,
        description: instructions,
        assignedToId: assignedToId || undefined,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
        customerId,
      } as any);
      onSuccess();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Failed to assign work');
    } finally { setSubmitting(false); }
  };

  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 cp-fade" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-semibold text-ink">Assign Work</h3>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-md hover:bg-brand-light"><X className="w-5 h-5 text-ink-muted mx-auto" /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Work Title *</label>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Instructions / Method</label>
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={3} className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px] resize-none focus:outline-none focus:border-brand" placeholder="What exactly should the staff do?" />
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Assign To Staff *</label>
            <select required value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className={cn(input, 'bg-white')}>
              <option value="">{isLoading ? 'Loading staff…' : '— Select Employee —'}</option>
              {userList.map((u: AppUser) => (
                <option key={u.id} value={u.id}>{u.name} ({typeof u.role === 'string' ? u.role : (u.role as any)?.name || 'User'})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Due Date</label>
            <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={input} />
          </div>
          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-ink-border rounded-md text-sm hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={submitting || !assignedToId} className="px-4 py-2 bg-brand text-white rounded-md text-sm font-medium disabled:opacity-50 active:scale-95 transition-all">
            {submitting ? 'Assigning…' : 'Assign Work'}
          </button>
        </div>
      </form>
    </div>
  );
}