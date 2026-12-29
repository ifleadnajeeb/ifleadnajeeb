import { CustomerMemory } from '@/features/handover/CustomerMemory';
import { AssistantToggle } from '@/features/ai/assistant/AssistantToggle';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus, Search, Building2, Mail, Phone, User, Briefcase, FileText, Edit2, X, BarChart2,
  LayoutList, TrendingUp, IndianRupee, PieChart, Check, Wallet, Clock, CalendarDays,
  AlertCircle, Percent, Zap, RotateCcw, Receipt, Trash2, TrendingDown, ChevronLeft, ChevronRight, Calendar,
} from 'lucide-react';
import { customersService } from '../services/customers.service';
import { tasksService } from '@/features/tasks/services/tasks.service';
import { usersService, AppUser } from '@/features/users/services/users.service';
import { cn } from '@/shared/utils/cn';
import { CanDo } from '@/shared/permissions/CanDo';
import { useAuth } from '@/app/providers/auth-provider';
import { TargetsView, targetsApi, thisMonth } from '@/features/targets/TargetsPanel';
import { PeopleBulletChart, TargetTrendChart, ChartCard } from '@/features/targets/TargetCharts';
import { Target as TargetIcon } from 'lucide-react';

// ═════════════════════════════════════════════════════════════
//  Config
// ═════════════════════════════════════════════════════════════
const WORKFLOWS = {
  BUSINESS_SOLUTION: ['Advanced Payment', 'Details Collecting', 'Drafting', 'Balance Payment', 'Work Complete'],
  DIGITAL_SOLUTION: ['Advance Payment', 'Service Selection', 'Work In Progress', 'Balance Payment', 'Work Complete'],
  SOFTWARE_SOLUTION: ['Advance Payment', 'Work Start', 'After Work', 'Balance Payment', 'Project Delivered'],
  FOUNDERSGRAM: ['Advance Payment', 'Work Start', 'Work In Progress', 'Balance Payment', 'Work Complete'],
};
type BusinessType = keyof typeof WORKFLOWS;
const BUSINESS_TYPES = Object.keys(WORKFLOWS) as BusinessType[];

type ServiceItem = { name: string; options?: string[] };
const SERVICE_CATALOG: Record<string, ServiceItem[]> = {
  BUSINESS_SOLUTION: [
    { name: 'Trademark' },
    { name: 'K-Swift' },
    { name: 'MSME' },
    { name: 'GST' },
    { name: 'Project Report' },
    { name: 'IE Code' },
    { name: 'APEDA' },
    { name: 'Package Licence' },
    { name: 'Company Registration', options: ['Private Limited', 'LLP', 'Partnership', 'OPC'] },
    { name: 'FSSAI', options: ['Central', 'State', 'Basic'] },
    { name: 'Business Consulting' },
  ],
  DIGITAL_SOLUTION: [
    { name: 'Web Development' },
    { name: 'Logo Design' },
    { name: 'Design' },
    { name: 'Video Production' },
    { name: 'Marketing' },
  ],
  SOFTWARE_SOLUTION: [{ name: 'ERP' }, { name: 'CRM' }, { name: 'Custom Software' }],
  FOUNDERSGRAM: [{ name: 'Podcast' }],
};
const svcKey = (name: string, option?: string) => (option ? `${name} - ${option}` : name);
const parseServices = (v?: string | null) => (v || '').split(',').map((x) => x.trim()).filter(Boolean);
const joinServices = (list: string[]) => list.join(', ');
const TOTAL_KEY = 'Total Project Value|';
const START_KEY = 'Work Start Date|';
const END_KEY = 'Work End Date|';

const TYPE_LABEL: Record<string, string> = {
  BUSINESS_SOLUTION: 'Business Solution',
  DIGITAL_SOLUTION: 'Digital Solution',
  SOFTWARE_SOLUTION: 'Software Solution',
  FOUNDERSGRAM: 'Foundersgram',
};
const TYPE_BADGE: Record<string, string> = {
  BUSINESS_SOLUTION: 'bg-blue-50 text-blue-700 border-blue-100',
  DIGITAL_SOLUTION: 'bg-purple-50 text-purple-700 border-purple-100',
  SOFTWARE_SOLUTION: 'bg-amber-50 text-amber-700 border-amber-100',
  FOUNDERSGRAM: 'bg-emerald-50 text-emerald-700 border-emerald-100',
};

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

type Payment = { step: string; amount: number; date: string };
type Installment = { n: number; amount: number; date: string };
// Extra advances are stored as "<step>#<n>|amount|date" (n = 2, 3, …); the first stays "<step>|amount|date"
const INST_SEP = '#';
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const svcStepKey = (service: string, step: string) => `SVC::${service}::${step}`;

function parseWorkflowData(steps: string[] = [], businessType: string = 'BUSINESS_SOLUTION', serviceType?: string | null) {
  let totalValue = 0;
  let totalPaid = 0;
  const stepMap: Record<string, { completed: boolean; amount?: number; date?: string }> = {};
  const payments: Payment[] = [];
  const installments: Record<string, Installment[]> = {};
  let startDate = '';
  let endDate = '';

  const svcKeys = new Set<string>();

  (steps || []).forEach((s) => {
    if (s.startsWith('SVC::')) {
      svcKeys.add(s);
    } else if (s.startsWith(START_KEY)) {
      startDate = s.slice(START_KEY.length);
    } else if (s.startsWith(END_KEY)) {
      endDate = s.slice(END_KEY.length);
    } else if (s.startsWith(TOTAL_KEY)) {
      totalValue = Number(s.split('|')[1]) || 0;
    } else if (s.includes('|')) {
      const [name, amt, date] = s.split('|');
      const amount = Number(amt) || 0;
      const hashAt = name.lastIndexOf(INST_SEP);
      const n = hashAt > 0 ? Number(name.slice(hashAt + 1)) : 1;
      const base = hashAt > 0 && n > 1 ? name.slice(0, hashAt) : name;
      if (base === name) stepMap[name] = { completed: true, amount, date: date || '' };
      (installments[base] ||= []).push({ n: base === name ? 1 : n, amount, date: date || '' });
      totalPaid += amount;
      if (amount > 0) payments.push({ step: base === name ? name : `${base} (${ordinal(n)})`, amount, date: date || '' });
    } else {
      stepMap[s] = { completed: true };
    }
  });

  const flow = WORKFLOWS[businessType as BusinessType] || WORKFLOWS.BUSINESS_SOLUTION;
  const services = parseServices(serviceType);
  const isPackage = services.length >= 2;
  const paySteps = flow.filter(isPaymentStep);
  const workSteps = flow.filter((st) => !isPaymentStep(st));

  const svcDone: Record<string, boolean> = {};
  const svcProgress = services.map((svc) => {
    let done = 0;
    workSteps.forEach((st) => {
      const k = svcStepKey(svc, st);
      svcDone[k] = svcKeys.has(k) || !!stepMap[st]?.completed;
      if (svcDone[k]) done += 1;
    });
    return { service: svc, done, total: workSteps.length };
  });

  const totalSteps = isPackage ? paySteps.length + services.length * workSteps.length : flow.length;
  const completedCount = isPackage
    ? paySteps.filter((st) => stepMap[st]?.completed).length + svcProgress.reduce((a, x) => a + x.done, 0)
    : flow.filter((st) => stepMap[st]?.completed).length;
  const pending = Math.max(0, totalValue - totalPaid);
  const collectedPct = totalValue > 0 ? Math.min(100, (totalPaid / totalValue) * 100) : 0;

  let payStatus: 'NOT_SET' | 'UNPAID' | 'PARTIAL' | 'PAID' = 'NOT_SET';
  if (totalValue > 0) payStatus = totalPaid <= 0 ? 'UNPAID' : pending <= 0 ? 'PAID' : 'PARTIAL';

  const workDone = isPackage ? svcProgress.every((x) => x.done === x.total) : !!stepMap[flow[flow.length - 1]]?.completed;

  return {
    totalValue, totalPaid, pending, stepMap, payments, installments, totalSteps, completedCount, collectedPct, payStatus, startDate, endDate, workDone,
    services, isPackage, workSteps, svcDone, svcProgress,
  };
}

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

/** Split a whole-rupee amount equally; the last share takes the remainder so the total stays exact. */
function splitAmount(total: number, parts: number): number[] {
  if (parts <= 1) return [total];
  const each = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) => (i === parts - 1 ? total - each * (parts - 1) : each));
}

/** Add one or more expense entries in a single save (one entry per business). */
async function addExpenses(list: { businessType: BusinessType; amount: number; date: string; reason: string; by: string }[]) {
  const entries = list.map((e) => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return ['EXP', id, e.businessType, String(e.amount), e.date, encodeURIComponent(e.by), encodeURIComponent(e.reason)].join('|');
  });
  const ledgers = await fetchLedgers();
  if (ledgers.length === 0) {
    await customersService.create({
      name: LEDGER_NAME,
      businessType: 'BUSINESS_SOLUTION',
      notes: 'System record that stores company expenses. Do not edit or delete.',
      completedSteps: entries,
    } as any);
    return;
  }
  const fresh: any = await customersService.get(ledgers[0].id);
  await customersService.update(ledgers[0].id, { completedSteps: [...(fresh?.completedSteps || []), ...entries] } as any);
}

async function updateExpense(exp: Expense, e: { businessType: BusinessType; amount: number; date: string; reason: string }) {
  const fresh: any = await customersService.get(exp.ledgerId);
  const entry = ['EXP', exp.id, e.businessType, String(e.amount), e.date, encodeURIComponent(exp.by), encodeURIComponent(e.reason)].join('|');
  const steps = (fresh?.completedSteps || []).map((s: string) => (s.startsWith(`EXP|${exp.id}|`) ? entry : s));
  await customersService.update(exp.ledgerId, { completedSteps: steps } as any);
}

async function deleteExpense(exp: Expense) {
  const fresh: any = await customersService.get(exp.ledgerId);
  const steps = (fresh?.completedSteps || []).filter((s: string) => !s.startsWith(`EXP|${exp.id}|`));
  await customersService.update(exp.ledgerId, { completedSteps: steps } as any);
}

async function deleteCustomer(id: string) {
  const svc: any = customersService;
  const fn = svc.remove || svc.delete || svc.destroy;
  if (typeof fn !== 'function') throw new Error('Delete is not available in customers.service.ts');
  await fn.call(svc, id);
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isoDay = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const monthKeyOf = (day: string) => (day || '').slice(0, 7);
const monthLabel = (key: string, short = false) => {
  const [y, m] = key.split('-').map(Number);
  if (!y || !m) return key;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: short ? 'short' : 'long', year: 'numeric' });
};
const zeroByType = () => Object.fromEntries(BUSINESS_TYPES.map((t) => [t, 0])) as Record<BusinessType, number>;
const sumByType = (r: Record<BusinessType, number>) => BUSINESS_TYPES.reduce((a, t) => a + r[t], 0);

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

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

function WorkDates({ start, end, done }: { start: string; end: string; done: boolean }) {
  if (!start && !end) return <span className="text-[12px] text-ink-muted italic">Not set</span>;
  const today = todayISO();
  let tag: [string, string] | null = null;
  if (done) tag = ['Completed', 'bg-green-50 text-green-700 border-green-200'];
  else if (end && end < today) tag = [`Overdue ${daysBetween(end, today)}d`, 'bg-red-50 text-red-600 border-red-200'];
  else if (start && start > today) tag = [`Starts in ${daysBetween(today, start)}d`, 'bg-gray-50 text-ink-muted border-gray-200'];
  else if (end) {
    const left = daysBetween(today, end);
    tag = [left === 0 ? 'Due today' : `${left}d left`, left <= 3 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-blue-50 text-blue-700 border-blue-200'];
  }
  return (
    <div className="flex flex-col gap-0.5 text-[12px] whitespace-nowrap">
      <span className="text-ink"><span className="text-ink-muted">Start:</span> {start ? fmtDate(start) : '—'}</span>
      <span className="text-ink"><span className="text-ink-muted">End:</span> {end ? fmtDate(end) : '—'}</span>
      {tag && <span className={cn('self-start mt-0.5 px-1.5 py-0.5 rounded-full border text-[10.5px] font-medium', tag[1])}>{tag[0]}</span>}
    </div>
  );
}

function ServicePicker({ type, value, onChange }: { type: string; value: string[]; onChange: (v: string[]) => void }) {
  const items = SERVICE_CATALOG[type] || [];
  const known = new Set(items.flatMap((i) => (i.options ? i.options.map((o) => svcKey(i.name, o)) : [i.name])));
  const extras = value.filter((v) => !known.has(v));
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  const chip = (k: string, label: string) => {
    const on = value.includes(k);
    return (
      <button
        key={k}
        type="button"
        onClick={() => toggle(k)}
        className={cn(
          'px-3 py-1.5 rounded-full border text-[12.5px] font-medium transition-all inline-flex items-center gap-1 active:scale-95',
          on ? 'bg-brand text-white border-brand shadow-sm' : 'bg-white border-ink-border text-ink-muted hover:bg-gray-50 hover:text-ink',
        )}
      >
        {on && <Check className="w-3 h-3 cp-pop" strokeWidth={3} />}
        {label}
      </button>
    );
  };
  if (!items.length && !extras.length) return <p className="text-[12.5px] text-ink-muted italic">No services listed for this business.</p>;
  return (
    <div className="space-y-3">
      {items.some((i) => !i.options) && <div className="flex flex-wrap gap-2">{items.filter((i) => !i.options).map((i) => chip(i.name, i.name))}</div>}
      {items.filter((i) => i.options).map((i) => (
        <div key={i.name}>
          <div className="text-[12px] font-semibold text-ink mb-1.5">{i.name}</div>
          <div className="flex flex-wrap gap-2">{i.options!.map((o) => chip(svcKey(i.name, o), o))}</div>
        </div>
      ))}
      {extras.length > 0 && (
        <div>
          <div className="text-[12px] font-semibold text-ink mb-1.5">Other</div>
          <div className="flex flex-wrap gap-2">{extras.map((x) => chip(x, x))}</div>
        </div>
      )}
      <div className="text-[11.5px] text-ink-muted">{value.length ? `${value.length} service${value.length > 1 ? 's' : ''} selected` : 'Select one or more services'}</div>
    </div>
  );
}

function ServiceTags({ value, max = 2 }: { value?: string | null; max?: number }) {
  const list = parseServices(value);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1 max-w-[220px]" title={list.join(', ')}>
      {list.slice(0, max).map((x) => (
        <span key={x} className="px-1.5 py-0.5 rounded bg-gray-100 text-[10.5px] text-ink-muted whitespace-nowrap">{x}</span>
      ))}
      {list.length > max && <span className="px-1.5 py-0.5 rounded bg-brand/10 text-[10.5px] font-medium text-brand">+{list.length - max} more</span>}
    </div>
  );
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

export default function CustomersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'LIST' | 'ADMIN_REPORTS' | 'TARGETS'>('LIST');
  const [filterType, setFilterType] = useState<'ALL' | BusinessType>('ALL');
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmDel, setConfirmDel] = useState<{ ids: string[]; names: string[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const REPORT_ROLES = ['ADMIN', 'BDM', 'OP_MANAGER'];
  const MANAGE_ROLES = ['ADMIN', 'BDM']; // delete accounts + set targets
  const auth: any = useAuth();
  const authUser: any = auth?.user ?? auth;
  const role = String(typeof authUser?.role === 'string' ? authUser.role : authUser?.role?.name ?? '').toUpperCase();
  const canSeeReports = REPORT_ROLES.includes(role);
  const canManage = MANAGE_ROLES.includes(role);
  const canDelete = canManage;

  useEffect(() => {
    if (!canManage && viewMode === 'TARGETS') setViewMode('ADMIN_REPORTS');
  }, [canManage, viewMode]);

  useEffect(() => {
    if (!canSeeReports) { setViewMode('LIST'); setFilterType('ALL'); }
  }, [canSeeReports]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', 'list', search, page],
    queryFn: () => customersService.list({ search: search || undefined, page, pageSize: 50 }),
  });

  const displayedCustomers = ((data as any)?.data || []).filter((c: any) => !isLedger(c) && (filterType === 'ALL' || typeOf(c) === filterType));
  const totalPages = (data as any)?.meta?.totalPages ?? 1;

  const allChecked = displayedCustomers.length > 0 && displayedCustomers.every((c: any) => checked.has(c.id));
  const toggleOne = (id: string) => setChecked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set(displayedCustomers.map((c: any) => c.id)));
  const askDeleteSelected = () => {
    const list = displayedCustomers.filter((c: any) => checked.has(c.id));
    if (list.length) setConfirmDel({ ids: list.map((c: any) => c.id), names: list.map((c: any) => c.name) });
  };

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  return (
    <div className="space-y-5 pb-24">
      <style>{ANIM_CSS}</style>

      <div className="flex items-center justify-between flex-wrap gap-3 cp-fade-up">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Accounts</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Manage clients, workflows, payments and financial reports.</p>
        </div>

        <div className="flex items-center gap-2">
          {canSeeReports && (
            <div className="relative flex bg-gray-100 p-1 rounded-lg border border-ink-border">
              <span className="absolute top-1 bottom-1 left-1 w-28 rounded-md bg-white shadow-sm transition-transform duration-300 ease-out" style={{ transform: `translateX(${viewMode === 'LIST' ? 0 : viewMode === 'ADMIN_REPORTS' ? 100 : 200}%)` }} />
              <button onClick={() => setViewMode('LIST')} className={cn('relative z-10 w-28 justify-center px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-colors', viewMode === 'LIST' ? 'text-brand' : 'text-ink-muted hover:text-ink')}>
                <LayoutList className="w-4 h-4" /> List
              </button>
              <button onClick={() => setViewMode('ADMIN_REPORTS')} className={cn('relative z-10 w-28 justify-center px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-colors', viewMode === 'ADMIN_REPORTS' ? 'text-brand' : 'text-ink-muted hover:text-ink')}>
                {canManage ? <><BarChart2 className="w-4 h-4" /> Reports</> : <><Receipt className="w-4 h-4" /> Expenses</>}
              </button>
              {canManage && <button onClick={() => setViewMode('TARGETS')} className={cn('relative z-10 w-28 justify-center px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-colors', viewMode === 'TARGETS' ? 'text-brand' : 'text-ink-muted hover:text-ink')}>
                <TargetIcon className="w-4 h-4" /> Targets
              </button>}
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
                <button key={tab} onClick={() => setFilterType(tab)} className={cn('px-4 py-1.5 rounded-full text-[13px] font-medium transition-all whitespace-nowrap border', filterType === tab ? 'bg-brand text-white border-brand shadow-sm' : 'bg-white border-ink-border text-ink-muted hover:bg-gray-50 hover:text-ink')}>
                  {tab === 'ALL' ? 'All Businesses' : TYPE_LABEL[tab]}
                </button>
              ))}
            </div>
          )}

          <div className="bg-white border border-ink-border rounded-xl p-3.5 shadow-sm">
            {canDelete && checked.size > 0 && (
              <div className="flex items-center justify-between gap-3 mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 cp-fade-up">
                <span className="text-[13px] font-medium text-red-700">{checked.size} customer{checked.size > 1 ? 's' : ''} selected</span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setChecked(new Set())} className="h-8 px-3 rounded-md border border-ink-border bg-white text-[12.5px] hover:bg-gray-50">Clear</button>
                  <button onClick={askDeleteSelected} className="h-8 px-3 rounded-md bg-red-600 text-white text-[12.5px] font-medium hover:bg-red-700 active:scale-95 transition-all flex items-center gap-1.5">
                    <Trash2 className="w-3.5 h-3.5" /> Delete selected
                  </button>
                </div>
              </div>
            )}
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search by name, phone, email, company…" className="w-full h-10 pl-9 pr-3 border border-ink-border rounded-md text-[14px] bg-ink-bg focus:outline-none focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/10 transition-all" />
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
                <table className="w-full text-sm min-w-[1300px]">
                  <thead className="bg-ink-bg">
                    <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                      {canDelete && (
                        <th className="pl-4 py-3 w-8">
                          <input type="checkbox" checked={allChecked} onChange={toggleAll} title="Select all" className="w-4 h-4 accent-red-600 cursor-pointer" />
                        </th>
                      )}
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Business</th>
                      <th className="px-4 py-3">Workflow</th>
                      <th className="px-4 py-3">Payments</th>
                      <th className="px-4 py-3">Notes</th>
                      <th className="px-4 py-3">Work Dates</th>
                      <th className="px-4 py-3">Created</th>
                      {canDelete && <th className="px-4 py-3 w-12"></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedCustomers.map((c: any, i: number) => {
                      const s = parseWorkflowData(c.completedSteps, typeOf(c), c.serviceType);
                      return (
                        <tr key={c.id} onClick={() => setSelected(c.id)} className={cn('border-t border-ink-border hover:bg-brand-light/40 cursor-pointer transition-colors cp-fade-up', checked.has(c.id) && 'bg-red-50/60')} style={{ animationDelay: `${Math.min(i, 15) * 35}ms` }}>
                          {canDelete && (
                            <td className="pl-4 py-3" onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" checked={checked.has(c.id)} onChange={() => toggleOne(c.id)} className="w-4 h-4 accent-red-600 cursor-pointer" />
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <div className="font-medium text-ink">{c.name}</div>
                            {c.company && <div className="text-[12px] text-ink-muted">{c.company}</div>}
                          </td>
                          <td className="px-4 py-3 text-ink-muted">
                            {c.phone && <div className="flex items-center gap-1 text-[12.5px]"><Phone className="w-3 h-3" />{c.phone}</div>}
                            {c.email && <div className="flex items-center gap-1 text-[12.5px]"><Mail className="w-3 h-3" />{c.email}</div>}
                          </td>
                          <td className="px-4 py-3"><TypeBadge type={typeOf(c)} /><ServiceTags value={c.serviceType} /></td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1 w-28">
                              <span className="text-[12px] font-medium text-ink">{s.completedCount} / {s.totalSteps} steps</span>
                              {s.isPackage && <span className="text-[10.5px] text-brand font-medium">Package · {s.services.length} services</span>}
                              <AnimatedBar pct={(s.completedCount / s.totalSteps) * 100} className={s.completedCount === s.totalSteps ? 'bg-green-500' : 'bg-brand'} />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {s.totalValue > 0 || s.totalPaid > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="text-[12px] font-medium text-green-600">Paid: {inr(s.totalPaid)}</span>
                                {s.pending > 0 ? <span className="text-[11.5px] text-red-500 font-medium">Pending: {inr(s.pending)}</span> : s.totalValue > 0 && <span className="text-[11.5px] text-green-700 font-medium flex items-center gap-1"><Check className="w-3 h-3" /> Fully paid</span>}
                              </div>
                            ) : (
                              <span className="text-[12px] text-ink-muted italic">No payments</span>
                            )}
                          </td>
                          <td className="px-4 py-3 max-w-[220px]">
                            {c.notes ? (
                              <p title={c.notes} className="text-[12px] text-ink line-clamp-3 whitespace-pre-line break-words">{c.notes}</p>
                            ) : (
                              <span className="text-[12px] text-ink-muted italic">No notes</span>
                            )}
                          </td>
                          <td className="px-4 py-3"><WorkDates start={s.startDate} end={s.endDate} done={s.workDone} /></td>
                          <td className="px-4 py-3 text-ink-muted">{fmtDate(c.createdAt)}</td>
                          {canDelete && (
                            <td className="px-4 py-3 text-right">
                              <button onClick={(e) => { e.stopPropagation(); setConfirmDel({ ids: [c.id], names: [c.name] }); }} title="Delete customer" className="w-8 h-8 rounded-md text-ink-muted hover:text-red-600 hover:bg-red-50 transition-colors">
                                <Trash2 className="w-4 h-4 mx-auto" />
                              </button>
                            </td>
                          )}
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
        viewMode === 'TARGETS' ? <TargetsView key="targets" /> : <AdminReports key="reports" onOpenCustomer={setSelected} onManageTargets={canManage ? () => setViewMode('TARGETS') : undefined} expensesOnly={!canManage} />
      )}

      {createOpen && <CreateCustomerModal onClose={() => setCreateOpen(false)} onSuccess={() => { setCreateOpen(false); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
      {selected && <CustomerDrawer customerId={selected} onOpen={setSelected} onClose={() => setSelected(null)} onDelete={canDelete ? (id, name) => setConfirmDel({ ids: [id], names: [name] }) : undefined} />}
      {confirmDel && (
        <ConfirmDeleteModal
          ids={confirmDel.ids}
          names={confirmDel.names}
          onClose={() => setConfirmDel(null)}
          onDone={(deletedIds, failed) => {
            setConfirmDel(null);
            setChecked((prev) => { const n = new Set(prev); deletedIds.forEach((id) => n.delete(id)); return n; });
            if (selected && deletedIds.includes(selected)) setSelected(null);
            qc.invalidateQueries({ queryKey: ['customers'] });
            qc.invalidateQueries({ queryKey: ['targets'] });
            setNotice(failed > 0 ? `${deletedIds.length} deleted, ${failed} could not be deleted (no permission or server error).` : `${deletedIds.length} customer${deletedIds.length > 1 ? 's' : ''} deleted.`);
          }}
        />
      )}
      {notice && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] cp-fade-up">
          <div className="px-4 py-2 rounded-full bg-ink text-white text-[13px] shadow-lg flex items-center gap-2">
            <Check className="w-4 h-4 text-green-400" /> {notice}
          </div>
        </div>
      )}
      {expenseOpen && canSeeReports && <AddExpenseModal userName={authUser?.name || role || 'User'} onClose={() => setExpenseOpen(false)} onSuccess={() => { setExpenseOpen(false); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
    </div>
  );
}

function ConfirmDeleteModal({ ids, names, onClose, onDone }: { ids: string[]; names: string[]; onClose: () => void; onDone: (deletedIds: string[], failed: number) => void }) {
  const [deleting, setDeleting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const run = async () => {
    setDeleting(true);
    setError('');
    const done: string[] = [];
    let failed = 0;
    let lastMsg = '';
    for (const id of ids) {
      try { await deleteCustomer(id); done.push(id); } catch (e: any) { failed += 1; lastMsg = e?.response?.data?.message || e?.message || ''; }
      setProgress((p) => p + 1);
    }
    if (done.length === 0) {
      setDeleting(false);
      setProgress(0);
      setError(lastMsg || 'Could not delete. You may not have permission.');
      return;
    }
    onDone(done, failed);
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[70] flex items-center justify-center p-4 cp-fade" onClick={() => !deleting && onClose()}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[440px] w-full cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-5 pb-3 flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0"><Trash2 className="w-5 h-5" /></div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-ink">Delete {ids.length > 1 ? `${ids.length} customers` : 'customer'}?</h2>
            <p className="text-[13px] text-ink-muted mt-1">This permanently removes the customer with all workflow steps, payments and notes. It cannot be undone.</p>
          </div>
        </div>
        <div className="px-5 pb-3">
          <ul className="max-h-40 overflow-y-auto rounded-md border border-ink-border divide-y divide-ink-border text-[13px]">
            {names.map((n, i) => <li key={ids[i]} className="px-3 py-1.5 text-ink truncate">{n}</li>)}
          </ul>
          {deleting && ids.length > 1 && (
            <div className="mt-3">
              <AnimatedBar pct={(progress / ids.length) * 100} className="bg-red-500" />
              <div className="text-[11px] text-ink-muted mt-1">Deleting {progress} / {ids.length}…</div>
            </div>
          )}
          {error && <div className="mt-3 text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button onClick={onClose} disabled={deleting} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-gray-50 disabled:opacity-50">Cancel</button>
          <button onClick={run} disabled={deleting} className="h-10 px-5 rounded-md bg-red-600 text-white text-[13.5px] font-medium hover:bg-red-700 active:scale-[.97] transition-all disabled:opacity-60">
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddExpenseModal({ userName, expense, onClose, onSuccess }: { userName: string; expense?: Expense; onClose: () => void; onSuccess: () => void }) {
  const editing = !!expense;
  const [businessType, setBusinessType] = useState<BusinessType>(expense?.businessType ?? 'BUSINESS_SOLUTION');
  // new expense: one or more businesses share it equally
  const [picked, setPicked] = useState<BusinessType[]>([expense?.businessType ?? 'BUSINESS_SOLUTION']);
  const togglePick = (t: BusinessType) => setPicked((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : BUSINESS_TYPES.filter((x) => x === t || prev.includes(x))));
  const allPicked = picked.length === BUSINESS_TYPES.length;
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [date, setDate] = useState(expense?.date || todayISO());
  const [reason, setReason] = useState(expense?.reason ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const value = Number(amount);
    if (!value || value <= 0) { setError('Enter a valid amount.'); return; }
    if (!editing && picked.length === 0) { setError('Select at least one business.'); return; }
    if (!editing && picked.length > 1 && !Number.isInteger(value)) { setError('Use a whole rupee amount when sharing between businesses.'); return; }
    if (!date) { setError('Select the date.'); return; }
    if (reason.trim().length < 2) { setError('Enter what the expense was for.'); return; }
    setSubmitting(true);
    try {
      if (expense) await updateExpense(expense, { businessType, amount: value, date, reason: reason.trim().slice(0, 300) });
      else {
        const shares = splitAmount(value, picked.length);
        const why = reason.trim().slice(0, 240);
        const note = picked.length > 1 ? ` (shared: ${value.toLocaleString('en-IN')} ÷ ${picked.length} businesses)` : '';
        await addExpenses(picked.map((t, i) => ({ businessType: t, amount: shares[i], date, reason: (why + note).slice(0, 300), by: userName })));
      }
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
          <h2 className="text-[16px] font-semibold text-ink flex items-center gap-2">{editing ? <Edit2 className="w-4 h-4 text-brand" /> : <Receipt className="w-4 h-4 text-brand" />} {editing ? 'Edit Expense' : 'Add Expense'}</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[13px] text-ink-muted">Business *{!editing && <span className="text-[11.5px]"> (select one or more, the amount is shared equally)</span>}</label>
              {!editing && (
                <button type="button" onClick={() => setPicked(allPicked ? [] : [...BUSINESS_TYPES])} className="text-[12px] text-brand font-medium hover:underline">
                  {allPicked ? 'Clear' : 'Select all'}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {BUSINESS_TYPES.map((t) => {
                const on = editing ? businessType === t : picked.includes(t);
                return (
                  <button key={t} type="button" onClick={() => (editing ? setBusinessType(t) : togglePick(t))} className={cn('relative px-2 py-2 rounded-md border text-[12.5px] font-medium transition-all', on ? 'bg-brand text-white border-brand shadow-sm' : 'bg-white border-ink-border text-ink-muted hover:bg-gray-50')}>
                    {!editing && on && <Check className="w-3 h-3 absolute top-1 right-1" />}
                    {TYPE_LABEL[t]}
                  </button>
                );
              })}
            </div>
            {!editing && picked.length > 1 && Number(amount) > 0 && (() => {
              const shares = splitAmount(Math.round(Number(amount)), picked.length);
              return (
                <div className="mt-2 px-3 py-2 rounded-md bg-orange-50 border border-orange-100 text-[12.5px] text-ink">
                  <b>{inr(Math.round(Number(amount)))}</b> shared by {picked.length} businesses:
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                    {picked.map((t, i) => <span key={t}>{TYPE_LABEL[t]}: <b className="text-orange-700">{inr(shares[i])}</b></span>)}
                  </div>
                </div>
              );
            })()}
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
          <button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">{submitting ? 'Saving…' : editing ? 'Save Changes' : picked.length > 1 ? `Save for ${picked.length} businesses` : 'Save Expense'}</button>
        </div>
      </div>
    </div>
  );
}

function AdminReports({ onOpenCustomer, onManageTargets, expensesOnly }: { onOpenCustomer: (id: string) => void; onManageTargets?: () => void; expensesOnly?: boolean }) {
  const [reportType, setReportType] = useState<'ALL' | BusinessType>('ALL');
  const [reportSearch, setReportSearch] = useState('');
  const [month, setMonth] = useState<string>('ALL');
  const visibleTypes = reportType === 'ALL' ? BUSINESS_TYPES : [reportType];

  const { data: allCustomers, isLoading, isError, refetch, isFetching } = useQuery({ queryKey: ['customers', 'report-all'], queryFn: fetchAllCustomers });
  const qc = useQueryClient();
  const { data: expenses = [], isLoading: expensesLoading } = useQuery({ queryKey: ['customers', 'expenses'], queryFn: fetchExpenses });
  // Sales target card: the chosen month (or the current month for "All Time")
  const targetMonth = month === 'ALL' ? thisMonth() : month;
  const { data: targetData } = useQuery({ queryKey: ['targets', targetMonth], queryFn: () => targetsApi.overview(targetMonth) });
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  const removeExpense = async (exp: Expense) => {
    if (!window.confirm(`Delete expense of ${inr(exp.amount)} (${exp.reason})?`)) return;
    setDeletingId(exp.id);
    try {
      await deleteExpense(exp);
      qc.invalidateQueries({ queryKey: ['customers'] });
    } catch { window.alert('Could not delete the expense. Please try again.'); } finally { setDeletingId(null); }
  };

  const stats = useMemo(() => {
    const out = {
      totalValue: 0, totalPaid: 0, totalPending: 0, clients: 0, fullyPaid: 0,
      byType: Object.fromEntries(BUSINESS_TYPES.map((t) => [t, { count: 0, value: 0, paid: 0, pending: 0 }])) as Record<BusinessType, { count: number; value: number; paid: number; pending: number }>,
      rows: [] as any[],
    };
    (allCustomers || []).forEach((c: any) => {
      const t = typeOf(c);
      const s = parseWorkflowData(c.completedSteps, t, c.serviceType);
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

  const reportStats = useMemo(() => {
    if (reportType === 'ALL') return stats;
    const filteredRows = stats.rows.filter((r: any) => r._type === reportType);
    return { ...stats, totalValue: filteredRows.reduce((a, r) => a + r._s.totalValue, 0), totalPaid: filteredRows.reduce((a, r) => a + r._s.totalPaid, 0), totalPending: filteredRows.reduce((a, r) => a + r._s.pending, 0), clients: filteredRows.length, fullyPaid: filteredRows.filter((r) => r._s.payStatus === 'PAID').length };
  }, [stats, reportType]);

  const allPayments = useMemo(() => {
    const out: { step: string; amount: number; date: string; dated: boolean; customerId: string; name: string; type: BusinessType }[] = [];
    (allCustomers || []).forEach((c: any) => {
      const t = typeOf(c);
      parseWorkflowData(c.completedSteps, t).payments.forEach((p) => { out.push({ ...p, date: p.date || isoDay(c.createdAt), dated: !!p.date, customerId: c.id, name: c.name, type: t }); });
    });
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [allCustomers]);

  const monthly = useMemo(() => {
    const map: Record<string, { collected: Record<BusinessType, number>; expenses: Record<BusinessType, number>; payments: number; newClients: number }> = {};
    const get = (k: string) => { if (!map[k]) map[k] = { collected: zeroByType(), expenses: zeroByType(), payments: 0, newClients: 0 }; return map[k]; };
    allPayments.forEach((p) => { if (p.date) { const m = get(monthKeyOf(p.date)); m.collected[p.type] += p.amount; m.payments += 1; } });
    expenses.forEach((e) => { if (e.date) get(monthKeyOf(e.date)).expenses[e.businessType] += e.amount; });
    (allCustomers || []).forEach((c: any) => { const d = isoDay(c.createdAt); if (d) get(monthKeyOf(d)).newClients += 1; });
    get(monthKeyOf(todayISO()));
    return Object.entries(map).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([key, v]) => ({ key, ...v, totalCollected: sumByType(v.collected), totalExpenses: sumByType(v.expenses) }));
  }, [allPayments, expenses, allCustomers]);

  const isAll = month === 'ALL';
  const inMonth = (day: string) => isAll || monthKeyOf(day) === month;
  const periodName = isAll ? 'All Time' : monthLabel(month);
  const monthKeys = monthly.map((m) => m.key);
  const monthIdx = monthKeys.indexOf(month);
  const olderMonth = isAll ? monthKeys[0] : monthKeys[monthIdx + 1];
  const newerMonth = isAll ? undefined : monthKeys[monthIdx - 1];

  const periodExpenseList = expenses.filter((e) => inMonth(e.date));
  const periodByType = Object.fromEntries(BUSINESS_TYPES.map((t) => {
    const newClients = stats.rows.filter((r) => r._type === t && (isAll || monthKeyOf(isoDay(r.createdAt)) === month));
    return [t, { count: newClients.length, value: newClients.reduce((a, r) => a + r._s.totalValue, 0), paid: allPayments.filter((p) => p.type === t && inMonth(p.date)).reduce((a, p) => a + p.amount, 0), pending: stats.byType[t].pending, expenses: periodExpenseList.filter((e) => e.businessType === t).reduce((a, e) => a + e.amount, 0) }];
  })) as Record<BusinessType, { count: number; value: number; paid: number; pending: number; expenses: number }>;

  const periodValue = reportType === 'ALL' ? BUSINESS_TYPES.reduce((a, t) => a + periodByType[t].value, 0) : periodByType[reportType].value;
  const periodClients = reportType === 'ALL' ? BUSINESS_TYPES.reduce((a, t) => a + periodByType[t].count, 0) : periodByType[reportType].count;
  const periodPayments = allPayments.filter((p) => inMonth(p.date) && (reportType === 'ALL' || p.type === reportType));
  const periodPaid = periodPayments.reduce((a, p) => a + p.amount, 0);
  const periodExpenseListFiltered = periodExpenseList.filter((e) => reportType === 'ALL' || e.businessType === reportType);
  const periodExpenses = periodExpenseListFiltered.reduce((a, e) => a + e.amount, 0);
  const monthClientIds = new Set(allPayments.filter((p) => inMonth(p.date)).map((p) => p.customerId));
  const maxMonthCollected = Math.max(1, ...monthly.map((m) => m.totalCollected));
  const collectionRate = reportStats.totalValue > 0 ? (reportStats.totalPaid / reportStats.totalValue) * 100 : 0;
  const netProfit = periodPaid - periodExpenses;
  const rows = stats.rows.filter((r) => (reportType === 'ALL' || r._type === reportType) && (isAll || monthClientIds.has(r.id) || monthKeyOf(isoDay(r.createdAt)) === month) && (!reportSearch || String(r.name).toLowerCase().includes(reportSearch.toLowerCase())));

  if (isLoading || expensesLoading) return <div className="space-y-4"><div className="grid grid-cols-1 md:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-28 rounded-xl" />)}</div><div className="cp-skeleton h-6 w-56 rounded" /><div className="grid grid-cols-1 lg:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-44 rounded-xl" />)}</div></div>;
  if (isError) return <div className="bg-white border border-red-200 rounded-xl p-8 text-center cp-fade-up"><AlertCircle className="w-8 h-8 text-red-500 mx-auto mb-2" /><p className="text-ink font-medium">Could not load the financial report.</p><button onClick={() => refetch()} className="mt-3 px-4 py-2 rounded-md bg-brand text-white text-[13px]">Try again</button></div>;

  const targetRows = (targetData?.business || []).filter((b) => reportType === 'ALL' || b.businessType === reportType);
  const salesTarget = targetRows.reduce((a, b) => a + b.target.amount, 0);
  const targetCollected = targetRows.reduce((a, b) => a + b.achieved.amount, 0);
  const targetPct = salesTarget > 0 ? Math.round((targetCollected / salesTarget) * 100) : 0;
  const targetMonthName = monthLabel(targetMonth);
  const kpis = [
    { label: 'Sales Target', value: salesTarget, icon: TargetIcon, tone: 'text-brand', iconTone: 'text-brand', bg: 'bg-red-50', sub: salesTarget > 0 ? `${inr(targetCollected)} collected · ${targetPct}% · ${targetMonthName}` : `No target set for ${targetMonthName}` },
    isAll ? { label: 'Total Gross Value', value: reportStats.totalValue, icon: Briefcase, tone: 'text-ink', iconTone: 'text-blue-500', bg: 'bg-blue-50', sub: `${reportStats.clients} clients` } : { label: 'New Contracts Value', value: periodValue, icon: Briefcase, tone: 'text-ink', iconTone: 'text-blue-500', bg: 'bg-blue-50', sub: `${periodClients} new clients this month` },
    { label: isAll ? 'Total Amount Collected' : 'Collected This Month', value: periodPaid, icon: TrendingUp, tone: 'text-green-600', iconTone: 'text-green-600', bg: 'bg-green-50', sub: isAll ? `${reportStats.fullyPaid} fully paid` : `${periodPayments.length} payments received` },
    { label: 'Total Pending Balance', value: reportStats.totalPending, icon: IndianRupee, tone: 'text-red-500', iconTone: 'text-red-500', bg: 'bg-red-50', sub: isAll ? `${reportStats.clients - reportStats.fullyPaid} with balance / not set` : 'All clients, as of today' },
    { label: isAll ? 'Total Expenses' : 'Expenses This Month', value: periodExpenses, icon: TrendingDown, tone: 'text-orange-600', iconTone: 'text-orange-600', bg: 'bg-orange-50', sub: `${periodExpenseListFiltered.length} expense entries` },
    { label: isAll ? 'Net Profit' : 'Profit This Month', value: netProfit, icon: Wallet, tone: netProfit >= 0 ? 'text-emerald-700' : 'text-red-600', iconTone: 'text-emerald-700', bg: 'bg-emerald-50', sub: 'Collected − Expenses' },
  ];

  return (
    <div className="space-y-6">
      {editingExpense && <AddExpenseModal userName={editingExpense.by} expense={editingExpense} onClose={() => setEditingExpense(null)} onSuccess={() => { setEditingExpense(null); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
      <div className="bg-white border border-ink-border rounded-xl p-3 shadow-sm flex items-center justify-between flex-wrap gap-3 cp-fade-up">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2"><Calendar className="w-5 h-5 text-brand" /><span className="text-[14px] font-semibold text-ink">Report period:</span><span key={month} className="text-[14px] font-bold text-brand cp-fade">{periodName}</span></div>
          <div className="flex items-center gap-2 border-l border-ink-border pl-4">
            <Briefcase className="w-4 h-4 text-ink-muted" />
            <select value={reportType} onChange={(e) => setReportType(e.target.value as any)} className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand font-medium">
              <option value="ALL">All Businesses Report</option>
              {BUSINESS_TYPES.map(t => <option key={t} value={t}>{TYPE_LABEL[t]} Report</option>)}
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => olderMonth && setMonth(olderMonth)} disabled={!olderMonth} title="Previous month" className="w-9 h-9 rounded-md border border-ink-border flex items-center justify-center text-ink-muted hover:bg-gray-50 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand"><option value="ALL">All Time</option>{monthKeys.map((k) => <option key={k} value={k}>{monthLabel(k)}</option>)}</select>
          <button onClick={() => newerMonth && setMonth(newerMonth)} disabled={!newerMonth} title="Next month" className="w-9 h-9 rounded-md border border-ink-border flex items-center justify-center text-ink-muted hover:bg-gray-50 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          <button onClick={() => setMonth(monthKeyOf(todayISO()))} className={cn('h-9 px-3 rounded-md text-[13px] font-medium border transition-all', month === monthKeyOf(todayISO()) ? 'bg-brand text-white border-brand' : 'border-ink-border text-ink-muted hover:bg-gray-50')}>This Month</button>
          <button onClick={() => setMonth('ALL')} className={cn('h-9 px-3 rounded-md text-[13px] font-medium border transition-all', isAll ? 'bg-brand text-white border-brand' : 'border-ink-border text-ink-muted hover:bg-gray-50')}>All Time</button>
        </div>
      </div>

      <div className={cn('grid gap-4', expensesOnly ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6')}>
        {kpis.filter((k) => !expensesOnly || /expense/i.test(k.label)).map((k, i) => (
          <div key={`${k.label}-${month}`} className="group bg-white border border-ink-border rounded-xl p-5 shadow-sm relative overflow-hidden hover:shadow-md hover:-translate-y-0.5 transition-all cp-fade-up" style={{ animationDelay: `${i * 80}ms` }}>
            <div className={cn('absolute -top-6 -right-6 w-28 h-28 rounded-full transition-transform duration-500 group-hover:scale-125', k.bg)} />
            <div className="relative"><div className={cn('flex items-center gap-2.5 mb-2', k.iconTone)}><k.icon className="w-5 h-5" /><h3 className={cn('font-semibold text-[14px]', k.label === 'Total Gross Value' || k.label === 'New Contracts Value' ? 'text-ink-muted' : '')}>{k.label}</h3></div><p className={cn('text-2xl font-bold', k.tone)}>{k.value < 0 && '−'}<Money value={Math.abs(k.value)} /></p><p className="text-[12px] text-ink-muted mt-1">{k.sub}</p></div>
          </div>
        ))}
      </div>

      {!expensesOnly && (<>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <ChartCard title={<>Target vs collected <span className="text-[12px] font-normal text-ink-muted">· {reportType === 'ALL' ? 'all businesses' : TYPE_LABEL[reportType]}, last 6 months</span></>} delay={0.1}
          right={onManageTargets && <button onClick={onManageTargets} className="text-[12.5px] text-brand hover:underline font-medium">Set / edit targets</button>}>
          <TargetTrendChart endMonth={targetMonth} businessType={reportType} fetcher={targetsApi.overview} />
        </ChartCard>
        <ChartCard title={<>Person progress <span className="text-[12px] font-normal text-ink-muted">· {targetMonthName}</span></>} delay={0.18}>
          <PeopleBulletChart people={targetData?.people || []} />
        </ChartCard>
      </div>

      <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm cp-fade-up" style={{ animationDelay: '240ms' }}>
        <div className="flex items-center justify-between mb-2"><h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><Percent className="w-4 h-4 text-brand" /> Overall Collection Rate <span className="text-[11px] font-normal text-ink-muted">(all time)</span></h3><div className="flex items-center gap-3">{isFetching && <span className="text-[11px] text-ink-muted">Refreshing…</span>}<span className="text-[15px] font-bold text-green-600">{collectionRate.toFixed(1)}%</span></div></div>
        <AnimatedBar pct={collectionRate} height="h-3" className="bg-gradient-to-r from-green-400 to-green-600" />
        <div className="flex justify-between text-[12px] text-ink-muted mt-2"><span>Collected {inr(reportStats.totalPaid)}</span><span>Target {inr(reportStats.totalValue)}</span></div>
      </div>

      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2"><PieChart className="w-5 h-5 text-brand" /> Business Type Breakdown <span className="text-[12px] font-medium text-ink-muted">— {periodName}</span></h3>
        <div className={cn("grid gap-4", visibleTypes.length > 1 ? "grid-cols-1 md:grid-cols-2 xl:grid-cols-4" : "grid-cols-1")}>
          {visibleTypes.map((type, i) => {
            const s = periodByType[type]; const all = stats.byType[type]; const pct = all.value > 0 ? (all.paid / all.value) * 100 : 0; const exp = s.expenses; const profit = s.paid - exp;
            return (
              <button key={`${type}-${month}`} onClick={() => setReportType(reportType === type ? 'ALL' : type)} className={cn('text-left bg-white border rounded-xl p-5 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all cp-fade-up', reportType === type ? 'border-brand ring-2 ring-brand/15' : 'border-ink-border')} style={{ animationDelay: `${300 + i * 80}ms` }}>
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-ink-border"><h4 className="font-bold text-brand uppercase tracking-wide text-[14px]">{TYPE_LABEL[type]}</h4><span className="text-[11px] text-ink-muted">{reportType === type ? 'Filtering ✓' : 'Click to filter'}</span></div>
                <div className="space-y-2 text-[13px]">
                  <div className="flex justify-between"><span className="text-ink-muted">{isAll ? 'Total Clients' : 'New Clients'}</span><span className="font-semibold">{s.count}</span></div>
                  <div className="flex justify-between"><span className="text-ink-muted">{isAll ? 'Contract Value' : 'New Contract Value'}</span><Money value={s.value} className="font-semibold" /></div>
                  <div className="flex justify-between text-green-600"><span>{isAll ? 'Collected' : 'Collected this month'}</span><Money value={s.paid} className="font-semibold" /></div>
                  <div className="flex justify-between text-red-500"><span>Pending {!isAll && <span className="text-[10.5px] text-ink-muted">(as of today)</span>}</span><Money value={s.pending} className="font-semibold" /></div>
                  <div className="flex justify-between text-orange-600"><span>{isAll ? 'Expenses' : 'Expenses this month'}</span><Money value={exp} className="font-semibold" /></div>
                  <div className={cn('flex justify-between pt-2 border-t border-dashed border-ink-border font-bold', profit >= 0 ? 'text-emerald-700' : 'text-red-600')}><span>Profit</span><span>{profit < 0 && '−'}<Money value={Math.abs(profit)} /></span></div>
                </div>
                <div className="mt-3"><AnimatedBar pct={pct} className="bg-green-500" /><div className="text-[11px] text-ink-muted mt-1 text-right">{pct.toFixed(0)}% collected (all time)</div></div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2"><CalendarDays className="w-5 h-5 text-brand" /> Month-wise Report <span className="text-[12px] font-normal text-ink-muted">Click a month to see its details</span></h3>
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[980px]">
              <thead className="bg-ink-bg">
                <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                  <th className="px-4 py-3">Month</th>
                  {visibleTypes.map((t) => <th key={t} className="px-4 py-3 text-right">{TYPE_LABEL[t].split(' ')[0]}</th>)}
                  <th className="px-4 py-3 text-green-600">Total Collected</th>
                  <th className="px-4 py-3 text-right text-orange-600">Expenses</th>
                  <th className="px-4 py-3 text-right">Profit</th>
                  <th className="px-4 py-3 text-right">Payments</th>
                  <th className="px-4 py-3 text-right">New Clients</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((m, i) => {
                  const profit = m.totalCollected - m.totalExpenses; const active = month === m.key;
                  return (
                    <tr key={m.key} onClick={() => setMonth(active ? 'ALL' : m.key)} className={cn('border-t border-ink-border cursor-pointer transition-colors cp-fade-up', active ? 'bg-brand-light/60' : 'hover:bg-brand-light/30')} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                      <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">{monthLabel(m.key)}{m.key === monthKeyOf(todayISO()) && <span className="ml-2 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-brand/10 text-brand">Current</span>}</td>
                      {visibleTypes.map((t) => (<td key={t} className="px-4 py-3 text-right text-ink-muted">{m.collected[t] > 0 ? inr(m.collected[t]) : '—'}</td>))}
                      <td className="px-4 py-3 w-48"><div className="font-semibold text-green-600">{inr(m.totalCollected)}</div><AnimatedBar pct={(m.totalCollected / maxMonthCollected) * 100} className="bg-green-500" height="h-1" /></td>
                      <td className="px-4 py-3 text-right font-medium text-orange-600">{inr(m.totalExpenses)}</td>
                      <td className={cn('px-4 py-3 text-right font-bold', profit >= 0 ? 'text-emerald-700' : 'text-red-600')}>{profit < 0 ? '−' : ''}{inr(Math.abs(profit))}</td>
                      <td className="px-4 py-3 text-right text-ink-muted">{m.payments}</td>
                      <td className="px-4 py-3 text-right text-ink-muted">{m.newClients}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-ink-bg border-t border-ink-border font-semibold text-[13px]">
                <tr>
                  <td className="px-4 py-3">Total</td>
                  {visibleTypes.map((t) => <td key={t} className="px-4 py-3 text-right">{inr(monthly.reduce((a, m) => a + m.collected[t], 0))}</td>)}
                  <td className="px-4 py-3 text-green-600">{inr(monthly.reduce((a, m) => a + m.totalCollected, 0))}</td>
                  <td className="px-4 py-3 text-right text-orange-600">{inr(monthly.reduce((a, m) => a + m.totalExpenses, 0))}</td>
                  <td className="px-4 py-3 text-right">{inr(monthly.reduce((a, m) => a + m.totalCollected - m.totalExpenses, 0))}</td>
                  <td className="px-4 py-3 text-right">{monthly.reduce((a, m) => a + m.payments, 0)}</td>
                  <td className="px-4 py-3 text-right">{monthly.reduce((a, m) => a + m.newClients, 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2">
          <IndianRupee className="w-5 h-5 text-brand" /> Payments Received — {periodName}
          {reportType !== 'ALL' && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand">{TYPE_LABEL[reportType]}</span>}
          <span className="ml-auto text-[13px] font-semibold text-green-600">{inr(periodPayments.reduce((a, p) => a + p.amount, 0))}</span>
        </h3>
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-ink-bg sticky top-0"><tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold"><th className="px-5 py-3">Date</th><th className="px-5 py-3">Client</th><th className="px-5 py-3">Business</th><th className="px-5 py-3">Payment Step</th><th className="px-5 py-3 text-right">Amount</th></tr></thead>
              <tbody>
                {periodPayments.length === 0 && (<tr><td colSpan={5} className="px-5 py-10 text-center text-ink-muted">No payments received in {periodName}.</td></tr>)}
                {periodPayments.map((p, i) => (
                  <tr key={`${p.customerId}-${p.step}`} onClick={() => onOpenCustomer(p.customerId)} className="border-t border-ink-border hover:bg-brand-light/40 cursor-pointer transition-colors cp-fade-up" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }}>
                    <td className="px-5 py-3 text-ink-muted whitespace-nowrap" title={p.dated ? '' : 'Payment date was not recorded — showing the client created date'}>{fmtDate(p.date)}{!p.dated && <span className="text-amber-500"> *</span>}</td>
                    <td className="px-5 py-3 font-medium text-ink">{p.name}</td><td className="px-5 py-3"><TypeBadge type={p.type} /></td><td className="px-5 py-3 text-ink-muted">{p.step}</td><td className="px-5 py-3 text-right font-semibold text-green-600 whitespace-nowrap">{inr(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h3 className="text-[16px] font-semibold text-ink flex items-center gap-2"><FileText className="w-5 h-5 text-brand" /> Detailed Client Financials {!isAll && <span className="text-[12px] font-medium text-ink-muted">— clients with activity in {periodName}</span>}{reportType !== 'ALL' && (<button onClick={() => setReportType('ALL')} className="ml-1 inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand">{TYPE_LABEL[reportType]} <X className="w-3 h-3" /></button>)}</h3>
          <div className="relative"><Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted" /><input value={reportSearch} onChange={(e) => setReportSearch(e.target.value)} placeholder="Search client…" className="h-9 pl-8 pr-3 w-56 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand" /></div>
        </div>
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[1040px]">
              <thead className="bg-ink-bg"><tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold"><th className="px-5 py-3">Client Name</th><th className="px-5 py-3">Business Type</th><th className="px-5 py-3">Contract Value</th><th className="px-5 py-3 text-green-600">Paid Amount</th><th className="px-5 py-3 text-red-500">Pending Amount</th><th className="px-5 py-3">Collection</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Work Dates</th></tr></thead>
              <tbody>
                {rows.length === 0 && (<tr><td colSpan={8} className="px-5 py-10 text-center text-ink-muted">No clients to show.</td></tr>)}
                {rows.map((c: any, i: number) => (
                  <tr key={c.id} onClick={() => onOpenCustomer(c.id)} className="border-t border-ink-border hover:bg-brand-light/40 cursor-pointer transition-colors cp-fade-up" style={{ animationDelay: `${Math.min(i, 15) * 30}ms` }}>
                    <td className="px-5 py-3 font-medium text-ink">{c.name}</td><td className="px-5 py-3"><TypeBadge type={c._type} /></td>
                    <td className="px-5 py-3 font-medium">{c._s.totalValue > 0 ? inr(c._s.totalValue) : <span className="text-ink-muted italic text-[12px]">Not set</span>}</td>
                    <td className="px-5 py-3 text-green-600 font-medium">{inr(c._s.totalPaid)}</td><td className="px-5 py-3 text-red-500 font-medium">{inr(c._s.pending)}</td>
                    <td className="px-5 py-3 w-36"><AnimatedBar pct={c._s.collectedPct} className={c._s.collectedPct >= 100 ? 'bg-green-500' : 'bg-amber-400'} /><div className="text-[11px] text-ink-muted mt-0.5">{c._s.collectedPct.toFixed(0)}%</div></td>
                    <td className="px-5 py-3"><PayStatusBadge status={c._s.payStatus} /></td><td className="px-5 py-3"><WorkDates start={c._s.startDate} end={c._s.endDate} done={c._s.workDone} /></td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 0 && (<tfoot className="bg-ink-bg border-t border-ink-border font-semibold text-[13px]"><tr><td className="px-5 py-3" colSpan={2}>Total ({rows.length} clients)</td><td className="px-5 py-3">{inr(rows.reduce((a, r) => a + r._s.totalValue, 0))}</td><td className="px-5 py-3 text-green-600">{inr(rows.reduce((a, r) => a + r._s.totalPaid, 0))}</td><td className="px-5 py-3 text-red-500">{inr(rows.reduce((a, r) => a + r._s.pending, 0))}</td><td className="px-5 py-3" colSpan={3}></td></tr></tfoot>)}
            </table>
          </div>
        </div>
      </div>
      </>)}

      <div>
        <h3 className="text-[16px] font-semibold text-ink mb-3 flex items-center gap-2"><Receipt className="w-5 h-5 text-brand" /> Expenses — {periodName} {reportType !== 'ALL' && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand/10 text-brand">{TYPE_LABEL[reportType]}</span>}<span className="ml-auto text-[13px] font-semibold text-orange-600">{inr(periodExpenseListFiltered.reduce((a, e) => a + e.amount, 0))}</span></h3>
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-ink-bg"><tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold"><th className="px-5 py-3">Date</th><th className="px-5 py-3">Business</th><th className="px-5 py-3">Reason</th><th className="px-5 py-3">Added By</th><th className="px-5 py-3 text-right">Amount</th><th className="px-5 py-3"></th></tr></thead>
              <tbody>
                {periodExpenseListFiltered.length === 0 && (<tr><td colSpan={6} className="px-5 py-10 text-center text-ink-muted">No expenses for {periodName}. Use <b>Add Expense</b> at the top.</td></tr>)}
                {periodExpenseListFiltered.map((e, i) => (
                  <tr key={e.id} className="border-t border-ink-border hover:bg-gray-50 transition-colors cp-fade-up" style={{ animationDelay: `${Math.min(i, 15) * 30}ms` }}>
                    <td className="px-5 py-3 text-ink-muted whitespace-nowrap">{e.date ? fmtDate(e.date) : '—'}</td><td className="px-5 py-3"><TypeBadge type={e.businessType} /></td>
                    <td className="px-5 py-3 text-ink">{e.reason}</td><td className="px-5 py-3 text-ink-muted">{e.by || '—'}</td><td className="px-5 py-3 text-right font-semibold text-orange-600 whitespace-nowrap">{inr(e.amount)}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap"><button onClick={() => setEditingExpense(e)} title="Edit expense" className="w-8 h-8 rounded-md text-ink-muted hover:text-brand hover:bg-brand-light transition-colors"><Edit2 className="w-4 h-4 mx-auto" /></button><button onClick={() => removeExpense(e)} disabled={deletingId === e.id} title="Delete expense" className="w-8 h-8 rounded-md text-ink-muted hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40"><Trash2 className="w-4 h-4 mx-auto" /></button></td>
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

/** The client's businesses: each is its own account with its own contract value and payments. */
function BusinessesCard({ c, currentId, wf, onOpen, onAdd }: { c: any; currentId: string; wf: any; onOpen?: (id: string) => void; onAdd: () => void }) {
  const list: any[] = c?.businesses?.length ? c.businesses : [{ id: currentId, businessType: c?.businessType, serviceType: c?.serviceType, completedSteps: c?.completedSteps }];
  const rows = list.map((b) => {
    const w = b.id === currentId ? wf : parseWorkflowData(b.completedSteps || [], typeOf(b), b.serviceType);
    return { ...b, value: w.totalValue, paid: w.totalPaid, pending: w.pending };
  });
  const sum = (k: 'value' | 'paid' | 'pending') => rows.reduce((a, r) => a + (r[k] || 0), 0);
  return (
    <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '20ms' }}>
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><Briefcase className="w-4 h-4 text-brand" /> Businesses <span className="text-[12px] font-normal text-ink-muted">({rows.length})</span></h3>
        <button onClick={onAdd} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium"><Plus className="w-3.5 h-3.5" /> Add business</button>
      </div>
      <div className="space-y-2">
        {rows.map((r) => {
          const here = r.id === currentId;
          return (
            <button key={r.id} disabled={here || !onOpen} onClick={() => onOpen?.(r.id)}
              className={cn('w-full text-left border rounded-lg px-3 py-2.5 transition-colors', here ? 'border-brand bg-brand-light/40 cursor-default' : 'border-ink-border hover:border-brand')}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={cn('text-[11.5px] font-medium px-2 py-0.5 rounded-full border', TYPE_BADGE[typeOf(r)])}>{TYPE_LABEL[typeOf(r)]}</span>
                {here ? <span className="text-[11px] text-brand font-medium">Viewing</span> : <span className="text-[11px] text-ink-muted">Open →</span>}
                <span className="ml-auto text-[13px] font-semibold text-ink">{r.value > 0 ? inr(r.value) : <span className="text-ink-muted font-normal">No contract value</span>}</span>
              </div>
              {r.serviceType && <div className="text-[12px] text-ink-muted mt-1 truncate">{r.serviceType}</div>}
              {r.value > 0 && <div className="text-[12px] mt-0.5"><span className="text-green-700">Paid {inr(r.paid)}</span><span className="text-ink-muted"> · </span><span className="text-red-600">Pending {inr(r.pending)}</span></div>}
            </button>
          );
        })}
      </div>
      {rows.length > 1 && (
        <div className="mt-3 pt-3 border-t border-ink-border flex justify-between text-[12.5px]">
          <span className="text-ink-muted">All businesses</span>
          <span><b className="text-ink">{inr(sum('value'))}</b> <span className="text-green-700">· Paid {inr(sum('paid'))}</span> <span className="text-red-600">· Pending {inr(sum('pending'))}</span></span>
        </div>
      )}
    </section>
  );
}

function AddBusinessModal({ c, onClose, onCreated }: { c: any; onClose: () => void; onCreated: (id: string) => void }) {
  const [businessType, setBusinessType] = useState<BusinessType>(() => BUSINESS_TYPES.find((t) => t !== typeOf(c)) ?? 'BUSINESS_SOLUTION');
  const [services, setServices] = useState<string[]>([]);
  const [contractValue, setContractValue] = useState(''); const [startDate, setStartDate] = useState(''); const [endDate, setEndDate] = useState('');
  const [submitting, setSubmitting] = useState(false); const [error, setError] = useState('');
  const submit = async () => {
    setError('');
    const value = Number(contractValue); if (contractValue && (!value || value < 0)) { setError('Contract value must be a positive number'); return; }
    if (startDate && endDate && endDate < startDate) { setError('Work end date cannot be before the start date'); return; }
    setSubmitting(true);
    try {
      const created = await customersService.addBusiness(c.id, { businessType, serviceType: services.length ? joinServices(services) : undefined, completedSteps: [...(value > 0 ? [`${TOTAL_KEY}${value}`] : []), ...(startDate ? [`${START_KEY}${startDate}`] : []), ...(endDate ? [`${END_KEY}${endDate}`] : [])] });
      onCreated(created.id);
    } catch (e: any) { setError(e?.response?.data?.message || 'Could not add the business'); } finally { setSubmitting(false); }
  };
  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';
  return (
    <div className="fixed inset-0 bg-black/40 z-[70] flex items-center justify-center p-4 cp-fade" onClick={onClose}>
      <div role="dialog" aria-label="Add business" className="bg-white rounded-2xl shadow-2xl max-w-[520px] w-full cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between"><div><h2 className="text-[16px] font-semibold text-ink">Add business</h2><p className="text-[12px] text-ink-muted">For {c.name}{c.phone ? ` · ${c.phone}` : ''}. It gets its own contract value, workflow and payments.</p></div><button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button></div>
        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Business Type</label><select value={businessType} onChange={(e) => { setBusinessType(e.target.value as BusinessType); setServices([]); }} className={cn(input, 'bg-white')}>{BUSINESS_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Contract Value (₹)</label><input type="number" min={0} value={contractValue} onChange={(e) => setContractValue(e.target.value)} placeholder="Optional" className={input} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Work Start Date</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={input} /></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Work End Date</label><input type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className={input} /></div>
          </div>
          {(SERVICE_CATALOG[businessType] || []).length > 0 && (
            <div key={businessType} className="cp-fade-up"><label className="block text-[13px] text-ink-muted mb-1.5">Services Required <span className="text-[11.5px]">(select one or more)</span></label><div className="border border-ink-border rounded-lg p-3 bg-ink-bg/40"><ServicePicker type={businessType} value={services} onChange={setServices} /></div></div>
          )}
          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border"><button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button><button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">{submitting ? 'Adding…' : 'Add business'}</button></div>
      </div>
    </div>
  );
}

type BizDraft = { key: number; type: BusinessType; services: string[]; value: string; start: string; end: string };
const bizSteps = (b: BizDraft) => {
  const v = Number(b.value);
  return [...(v > 0 ? [`${TOTAL_KEY}${v}`] : []), ...(b.start ? [`${START_KEY}${b.start}`] : []), ...(b.end ? [`${END_KEY}${b.end}`] : [])];
};

function CreateCustomerModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [email, setEmail] = useState(''); const [company, setCompany] = useState('');
  const nextKey = useRef(1);
  const newBiz = (type: BusinessType): BizDraft => ({ key: nextKey.current++, type, services: [], value: '', start: '', end: '' });
  const [biz, setBiz] = useState<BizDraft[]>(() => [newBiz('BUSINESS_SOLUTION')]);
  const [submitting, setSubmitting] = useState(false); const [error, setError] = useState('');
  const setB = (k: number, patch: Partial<BizDraft>) => setBiz((list) => list.map((b) => (b.key === k ? { ...b, ...patch } : b)));
  const addBiz = () => setBiz((list) => [...list, newBiz(BUSINESS_TYPES.find((t) => !list.some((b) => b.type === t)) ?? 'BUSINESS_SOLUTION')]);
  const total = biz.reduce((a, b) => a + (Number(b.value) > 0 ? Number(b.value) : 0), 0);

  const submit = async () => {
    setError(''); if (name.trim().length < 2) { setError('Name must be at least 2 characters'); return; }
    for (const [n, b] of biz.entries()) {
      const label = biz.length > 1 ? `Business ${n + 1} (${TYPE_LABEL[b.type]}): ` : '';
      const value = Number(b.value); if (b.value && (!value || value < 0)) { setError(`${label}contract value must be a positive number`); return; }
      if (b.start && b.end && b.end < b.start) { setError(`${label}work end date cannot be before the start date`); return; }
    }
    setSubmitting(true);
    const [first, ...rest] = biz;
    let created: any;
    try {
      created = await customersService.create({ name: name.trim(), phone: phone.trim() || undefined, email: email.trim() || undefined, company: company.trim() || undefined, businessType: first.type, serviceType: first.services.length ? joinServices(first.services) : undefined, completedSteps: bizSteps(first) } as any);
    } catch (e: any) { setError(e?.response?.data?.message || 'Failed to create customer'); setSubmitting(false); return; }
    // the other businesses become linked accounts of the same client
    const failed: string[] = [];
    for (const b of rest) {
      try { await customersService.addBusiness(created.id, { businessType: b.type, serviceType: b.services.length ? joinServices(b.services) : undefined, completedSteps: bizSteps(b) }); }
      catch { failed.push(TYPE_LABEL[b.type]); }
    }
    setSubmitting(false);
    if (failed.length) { setError(`Customer created, but these businesses could not be added: ${failed.join(', ')}. Open the customer and use "Add business".`); return; }
    onSuccess();
  };
  const input = 'w-full h-10 px-3 border border-ink-border rounded-md text-[14px] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4 cp-fade" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[560px] w-full cp-zoom-in" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border flex items-center justify-between"><h2 className="text-[16px] font-semibold text-ink">New Customer</h2><button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button></div>
        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Name *</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={input} /></div>
          <div className="grid grid-cols-2 gap-3"><div><label className="block text-[13px] text-ink-muted mb-1.5">Phone</label><input value={phone} onChange={(e) => setPhone(e.target.value)} className={input} /></div><div><label className="block text-[13px] text-ink-muted mb-1.5">Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></div></div>
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Company</label><input value={company} onChange={(e) => setCompany(e.target.value)} className={input} /></div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">Businesses ({biz.length})</span>
            {biz.length > 1 && total > 0 && <span className="text-[12.5px] text-ink">Total contract value <b>{inr(total)}</b></span>}
          </div>
          {biz.map((b, n) => (
            <div key={b.key} className="border border-ink-border rounded-xl p-3.5 space-y-3 cp-fade-up" aria-label={`Business ${n + 1}`} role="group">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-ink flex items-center gap-2"><span className="w-5 h-5 rounded-full bg-ink text-white text-[11px] flex items-center justify-center">{n + 1}</span>Business {n + 1}</span>
                {biz.length > 1 && <button type="button" onClick={() => setBiz((list) => list.filter((x) => x.key !== b.key))} className="text-[12px] text-ink-muted hover:text-danger flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" />Remove</button>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-[13px] text-ink-muted mb-1.5">Business Type</label><select value={b.type} onChange={(e) => setB(b.key, { type: e.target.value as BusinessType, services: [] })} className={cn(input, 'bg-white')}>{BUSINESS_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></div>
                <div><label className="block text-[13px] text-ink-muted mb-1.5">Contract Value (₹)</label><input type="number" min={0} value={b.value} onChange={(e) => setB(b.key, { value: e.target.value })} placeholder="Optional" className={input} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-[13px] text-ink-muted mb-1.5">Work Start Date</label><input type="date" value={b.start} onChange={(e) => setB(b.key, { start: e.target.value })} className={input} /></div>
                <div><label className="block text-[13px] text-ink-muted mb-1.5">Work End Date</label><input type="date" value={b.end} min={b.start || undefined} onChange={(e) => setB(b.key, { end: e.target.value })} className={input} /></div>
              </div>
              {(SERVICE_CATALOG[b.type] || []).length > 0 && (
                <div key={b.type}><label className="block text-[13px] text-ink-muted mb-1.5">Services Required <span className="text-[11.5px]">(select one or more)</span></label><div className="border border-ink-border rounded-lg p-3 bg-ink-bg/40"><ServicePicker type={b.type} value={b.services} onChange={(v) => setB(b.key, { services: v })} /></div></div>
              )}
            </div>
          ))}
          {biz.length < 6 && (
            <button type="button" onClick={addBiz} className="w-full h-10 rounded-xl border border-dashed border-brand/60 text-brand text-[13px] font-medium flex items-center justify-center gap-1.5 hover:bg-brand-light/40"><Plus className="w-4 h-4" />Add another business</button>
          )}
          {biz.length > 1 && <p className="text-[12px] text-ink-muted">Each business gets its own contract value, workflow and payments, and shows on its own line in reports.</p>}
          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2 cp-shake">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border"><button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button><button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover active:scale-[.97] transition-all disabled:opacity-50">{submitting ? 'Creating…' : biz.length > 1 ? `Create with ${biz.length} businesses` : 'Create'}</button></div>
      </div>
    </div>
  );
}

function CustomerDrawer({ customerId, onClose, onDelete, onOpen }: { customerId: string; onClose: () => void; onDelete?: (id: string, name: string) => void; onOpen?: (id: string) => void }) {
  const qc = useQueryClient();
  const [addingBusiness, setAddingBusiness] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [editingServices, setEditingServices] = useState(false);
  const [svcDraft, setSvcDraft] = useState<string[]>([]);
  const [savingSvc, setSavingSvc] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState({ name: '', phone: '', email: '', company: '', address: '' });
  const [profileError, setProfileError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [editingTotal, setEditingTotal] = useState(false);
  const [totalValueInput, setTotalValueInput] = useState('');
  const [stepPayments, setStepPayments] = useState<Record<string, string>>({});
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [stepError, setStepError] = useState<{ step: string; msg: string } | null>(null);
  const [localSteps, setLocalSteps] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(todayISO());
  // Advance installments: which one is being edited / the "add another" form
  const [instEdit, setInstEdit] = useState<{ step: string; n: number; amount: string; date: string } | null>(null);
  const [instAdd, setInstAdd] = useState<{ step: string; amount: string; date: string } | null>(null);

  const { data, isLoading, isError } = useQuery({ queryKey: ['customer', customerId], queryFn: () => customersService.get(customerId) });
  const { data: worksData } = useQuery({ queryKey: ['customer-works', customerId], queryFn: () => tasksService.list({ pageSize: 50 } as any) });

  useEffect(() => { if (data) setLocalSteps((data as any).completedSteps || []); }, [data]);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); }, [toast]);

  const c: any = data;
  const currentBusinessType = typeOf(c);
  const workflowSteps = WORKFLOWS[currentBusinessType];
  const wf = parseWorkflowData(localSteps, currentBusinessType, c?.serviceType);

  const saveSteps = async (newSteps: string[], successMsg?: string) => {
    const prev = localSteps; setLocalSteps(newSteps);
    try {
      await customersService.update(customerId, { completedSteps: newSteps } as any);
      qc.invalidateQueries({ queryKey: ['customer', customerId] });
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['targets'] });
      if (successMsg) setToast(successMsg);
      return true;
    } catch (e: any) { setLocalSteps(prev); setToast(e?.response?.data?.message || 'Could not save.'); return false; }
  };

  const toggleSvcStep = async (svc: string, step: string) => {
    const key = svcStepKey(svc, step); const done = !!wf.svcDone[key]; let next = [...localSteps];
    if (done) { next = next.filter((x) => x !== key); if (next.includes(step)) { next = next.filter((x) => x !== step); wf.services.filter((o) => o !== svc).forEach((o) => { const k = svcStepKey(o, step); if (!next.includes(k)) next.push(k); }); } } else { next.push(key); }
    setBusyStep(key); await saveSteps(next, `${svc}: ${step} ${done ? 'marked not done' : 'done'}`); setBusyStep(null);
  };

  const withoutStep = (steps: string[], step: string) => steps.filter((s) => s !== step && !s.startsWith(`${step}|`) && !s.startsWith(`${step}${INST_SEP}`));
  const instKey = (step: string, n: number) => (n === 1 ? step : `${step}${INST_SEP}${n}`);
  const instsOf = (step: string) => [...(wf.installments[step] || [])].sort((a, b) => a.n - b.n);
  const instTotal = (step: string) => instsOf(step).reduce((a, x) => a + x.amount, 0);

  // Save a new or edited advance installment (amount + date)
  const saveInstallment = async (step: string, n: number, amountStr: string, date: string, isNew: boolean) => {
    setStepError(null);
    const amount = Number(amountStr);
    if (!amount || amount <= 0) { setStepError({ step, msg: 'Enter a valid amount.' }); return false; }
    if (!date) { setStepError({ step, msg: 'Pick the date the advance was received.' }); return false; }
    const old = isNew ? 0 : (instsOf(step).find((x) => x.n === n)?.amount || 0);
    const room = Math.max(0, wf.totalValue - (wf.totalPaid - old));
    if (wf.totalValue > 0 && amount > room) { setStepError({ step, msg: `Amount is more than the pending balance (${inr(room)}).` }); return false; }
    const key = instKey(step, n);
    const next = [...localSteps.filter((x) => !x.startsWith(`${key}|`) && x !== key), `${key}|${amount}|${date}`];
    setBusyStep(step);
    const ok = await saveSteps(next, isNew ? `${ordinal(n)} advance of ${inr(amount)} added` : `${ordinal(n)} advance updated`);
    setBusyStep(null);
    return ok;
  };

  const deleteInstallment = async (step: string, n: number) => {
    const it = instsOf(step).find((x) => x.n === n); if (!it) return;
    if (!window.confirm(`Delete the ${ordinal(n)} advance of ${inr(it.amount)} (${fmtDate(it.date)})?`)) return;
    const key = instKey(step, n);
    setBusyStep(step);
    await saveSteps(localSteps.filter((x) => !x.startsWith(`${key}|`)), `${ordinal(n)} advance deleted`);
    setBusyStep(null);
  };
  const pendingExcluding = (step: string) => Math.max(0, wf.totalValue - (wf.totalPaid - (wf.stepMap[step]?.amount || 0)));

  const recordPayment = async (step: string, amount: number) => {
    setStepError(null);
    if (!amount || amount <= 0) { setStepError({ step, msg: 'Enter a valid amount.' }); return; }
    if (wf.totalValue > 0 && amount > pendingExcluding(step)) { setStepError({ step, msg: `Amount is more than the pending balance (${inr(pendingExcluding(step))}).` }); return; }
    setBusyStep(step);
    const ok = await saveSteps([...withoutStep(localSteps, step), `${step}|${amount}|${payDate || todayISO()}`], `${step}: ${inr(amount)} recorded`);
    if (ok) setStepPayments((p) => ({ ...p, [step]: '' }));
    setBusyStep(null);
  };

  const onStepClick = async (step: string) => {
    setStepError(null); const info = wf.stepMap[step];
    if (info?.completed) { const all = instTotal(step) || info.amount || 0; const cnt = instsOf(step).length; if (all && !window.confirm(cnt > 1 ? `Remove all ${cnt} advances (${inr(all)} in total) recorded for "${step}"?` : `Remove the ${inr(all)} payment recorded for "${step}"?`)) return; setBusyStep(step); await saveSteps(withoutStep(localSteps, step), `${step} marked as not done`); setBusyStep(null); return; }
    if (isPaymentStep(step)) {
      if (isBalanceStep(step)) {
        if (wf.totalValue <= 0) { setStepError({ step, msg: 'Set the Total Contract Value first.' }); return; }
        const remaining = pendingExcluding(step);
        if (remaining <= 0) { setBusyStep(step); await saveSteps([...withoutStep(localSteps, step), step], 'Already fully paid'); setBusyStep(null); return; }
        await recordPayment(step, remaining); return;
      }
      const typed = Number(stepPayments[step]); if (typed > 0) { await recordPayment(step, typed); return; }
      setStepError({ step, msg: 'Enter the amount received, then press Add.' }); return;
    }
    setBusyStep(step); await saveSteps([...localSteps, step], `${step} completed`); setBusyStep(null);
  };

  const saveTotalValue = async () => {
    const v = Number(totalValueInput);
    if (!v || v <= 0) { setStepError({ step: '__total', msg: 'Enter a valid contract value.' }); return; }
    if (v < wf.totalPaid) { setStepError({ step: '__total', msg: `Contract value cannot be less than already collected (${inr(wf.totalPaid)}).` }); return; }
    setStepError(null); setBusyStep('__total');
    const ok = await saveSteps([...localSteps.filter((s) => !s.startsWith(TOTAL_KEY)), `${TOTAL_KEY}${v}`], 'Contract value saved');
    if (ok) { setTotalValueInput(''); setEditingTotal(false); } setBusyStep(null);
  };

  const saveWorkDate = async (key: string, value: string) => {
    const nextStart = key === START_KEY ? value : wf.startDate; const nextEnd = key === END_KEY ? value : wf.endDate;
    if (nextStart && nextEnd && nextEnd < nextStart) { setStepError({ step: '__dates', msg: 'Work end date cannot be before the start date.' }); return; }
    setStepError(null); const label = key === START_KEY ? 'Work start date' : 'Work end date';
    await saveSteps([...localSteps.filter((s) => !s.startsWith(key)), ...(value ? [`${key}${value}`] : [])], value ? `${label} saved` : `${label} cleared`);
  };

  const saveServices = async () => {
    setSavingSvc(true);
    try { await customersService.update(customerId, { serviceType: joinServices(svcDraft) } as any); qc.invalidateQueries({ queryKey: ['customer', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }); setEditingServices(false); setToast('Services saved'); } catch { setToast('Could not save services'); } finally { setSavingSvc(false); }
  };

  const startEditProfile = () => { setProfileDraft({ name: c?.name ?? '', phone: c?.phone ?? '', email: c?.email ?? '', company: c?.company ?? '', address: (c as any)?.address ?? '' }); setProfileError(''); setEditingProfile(true); };
  const saveProfile = async () => {
    const d = { name: profileDraft.name.trim(), phone: profileDraft.phone.trim(), email: profileDraft.email.trim(), company: profileDraft.company.trim(), address: profileDraft.address.trim() };
    if (d.name.length < 2) { setProfileError('Name must be at least 2 characters.'); return; }
    if (d.phone && (d.phone.length < 6 || d.phone.length > 20)) { setProfileError('Phone number must be 6 to 20 characters.'); return; }
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { setProfileError('Please enter a valid email address.'); return; }
    setSavingProfile(true); setProfileError('');
    try { await customersService.update(customerId, d as any); qc.invalidateQueries({ queryKey: ['customer', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }); setEditingProfile(false); setToast('Customer details saved'); } catch (e: any) { setProfileError(e?.response?.data?.error?.message || e?.response?.data?.message || 'Could not save details.'); } finally { setSavingProfile(false); }
  };

  const saveNote = async () => { setSavingNote(true); try { await customersService.update(customerId, { notes: noteText }); qc.invalidateQueries({ queryKey: ['customer', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }); setIsEditingNote(false); setToast('Notes saved'); } catch { setToast('Could not save notes'); } finally { setSavingNote(false); } };

  const stepDoneAll = (st: string) => wf.isPackage && !isPaymentStep(st) ? wf.services.every((svc) => wf.svcDone[svcStepKey(svc, st)]) : !!wf.stepMap[st]?.completed;
  const firstOpenIdx = workflowSteps.findIndex((s) => !stepDoneAll(s));

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40 cp-fade" onClick={onClose} />
      <aside className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[660px] bg-ink-bg shadow-2xl flex flex-col overflow-y-auto cp-slide-in">
        <div className="bg-white border-b border-ink-border px-5 py-3 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2 min-w-0"><div className="w-8 h-8 rounded-full bg-brand/10 text-brand flex items-center justify-center shrink-0"><User className="w-4 h-4" /></div><h2 className="text-base font-semibold text-ink truncate">{c?.name || 'Customer'}</h2>{c && <TypeBadge type={currentBusinessType} />}</div>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>

        {isLoading && <div className="p-5 space-y-4">{[0, 1, 2].map((i) => <div key={i} className="cp-skeleton h-36 rounded-xl" />)}</div>}
        {isError && <div className="p-10 text-center text-red-500">Error loading customer.</div>}

        {c && (
          <div className="p-5 space-y-4">
            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up">
              <div className="flex items-center justify-between mb-3"><span className="text-[13px] font-semibold text-ink flex items-center gap-1.5"><User className="w-4 h-4 text-brand" /> Customer Details</span>{!editingProfile && (<button onClick={startEditProfile} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium"><Edit2 className="w-3 h-3" /> Edit</button>)}</div>
              {editingProfile && (
                <div className="space-y-3 mb-4 cp-fade">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {([['name', 'Name *', 'text'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['company', 'Company', 'text']] as const).map(([k, label, type]) => (
                      <div key={k}><label className="block text-[12px] text-ink-muted mb-1">{label}</label><input type={type} value={profileDraft[k]} onChange={(e) => setProfileDraft({ ...profileDraft, [k]: e.target.value })} className="w-full px-3 py-2 text-[13.5px] border border-ink-border rounded-md focus:outline-none focus:border-brand" /></div>
                    ))}
                  </div>
                  <div><label className="block text-[12px] text-ink-muted mb-1">Address</label><textarea rows={2} value={profileDraft.address} onChange={(e) => setProfileDraft({ ...profileDraft, address: e.target.value })} className="w-full px-3 py-2 text-[13.5px] border border-ink-border rounded-md focus:outline-none focus:border-brand" /></div>
                  {profileError && <div className="text-[12.5px] text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{profileError}</div>}
                  <div className="flex justify-end gap-2"><button onClick={() => setEditingProfile(false)} className="px-4 py-1.5 text-[13px] border border-ink-border rounded-md hover:bg-gray-50">Cancel</button><button onClick={saveProfile} disabled={savingProfile} className="px-4 py-1.5 text-[13px] bg-brand text-white rounded-md disabled:opacity-50">{savingProfile ? 'Saving…' : 'Save Details'}</button></div>
                </div>
              )}
              <div className={`grid grid-cols-[120px_1fr] gap-y-2 text-[13.5px] ${editingProfile ? 'hidden' : ''}`}>
                <span className="text-ink-muted">Phone</span><span className="text-ink">{c.phone || '—'}</span>
                <span className="text-ink-muted">Email</span><span className="text-ink break-all">{c.email || '—'}</span>
                <span className="text-ink-muted">Company</span><span className="text-ink">{c.company || '—'}</span>
                {(c as any).address && <><span className="text-ink-muted">Address</span><span className="text-ink whitespace-pre-line">{(c as any).address}</span></>}
                <span className="text-ink-muted">Business</span><span className="text-brand font-medium">{TYPE_LABEL[currentBusinessType]}</span>
                {c.owner?.name && <><span className="text-ink-muted">Owner</span><span className="text-ink">{c.owner.name}</span></>}
                <span className="text-ink-muted">Created</span><span className="text-ink">{fmtDate(c.createdAt)}</span>
              </div>

              <div className="mt-4 pt-4 border-t border-ink-border">
                <div className="flex items-center justify-between mb-2"><span className="text-[13px] font-semibold text-ink flex items-center gap-1.5"><Briefcase className="w-4 h-4 text-brand" /> Services</span>{!editingServices && (<button onClick={() => { setSvcDraft(parseServices(c.serviceType)); setEditingServices(true); }} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium"><Edit2 className="w-3 h-3" /> {parseServices(c.serviceType).length ? 'Edit' : 'Add'}</button>)}</div>
                {editingServices ? (
                  <div className="space-y-3 cp-fade"><ServicePicker type={currentBusinessType} value={svcDraft} onChange={setSvcDraft} /><div className="flex justify-end gap-2"><button onClick={() => setEditingServices(false)} className="px-4 py-1.5 text-[13px] border border-ink-border rounded-md hover:bg-gray-50">Cancel</button><button onClick={saveServices} disabled={savingSvc} className="px-4 py-1.5 text-[13px] bg-brand text-white rounded-md disabled:opacity-50">{savingSvc ? 'Saving…' : 'Save Services'}</button></div></div>
                ) : parseServices(c.serviceType).length ? (
                  <div className="flex flex-wrap gap-1.5">{parseServices(c.serviceType).map((x) => (<span key={x} className="px-2.5 py-1 rounded-full bg-brand/10 text-brand text-[12px] font-medium cp-fade">{x}</span>))}</div>
                ) : (<p className="text-[12.5px] text-ink-muted italic">No services selected.</p>)}
              </div>
            </section>

            <BusinessesCard c={c} currentId={customerId} wf={wf} onOpen={onOpen} onAdd={() => setAddingBusiness(true)} />

            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '30ms' }}>
              <div className="flex justify-between items-center mb-3"><h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><CalendarDays className="w-4 h-4 text-brand" /> Work Schedule</h3><WorkDates start={wf.startDate} end={wf.endDate} done={wf.workDone} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-[12px] text-ink-muted mb-1">Work Start Date</label><input type="date" value={wf.startDate} onChange={(e) => saveWorkDate(START_KEY, e.target.value)} className="w-full h-9 px-2 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand" /></div>
                <div><label className="block text-[12px] text-ink-muted mb-1">Work End Date</label><input type="date" value={wf.endDate} min={wf.startDate || undefined} onChange={(e) => saveWorkDate(END_KEY, e.target.value)} className="w-full h-9 px-2 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand" /></div>
              </div>
              {wf.startDate && wf.endDate && (<p className="text-[12px] text-ink-muted mt-2">Duration: <b className="text-ink">{daysBetween(wf.startDate, wf.endDate) + 1} days</b></p>)}
              {stepError?.step === '__dates' && <p className="text-[12px] text-red-500 mt-1.5 cp-shake">{stepError.msg}</p>}
            </section>

            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '60ms' }}>
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-ink-border"><h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><Zap className="w-4 h-4 text-brand" /> Workflow & Payments</h3><div className="flex items-center gap-2 bg-gray-50 border border-ink-border rounded-md px-2 py-1"><span className="text-[12px] text-ink-muted">Pay Date:</span><input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="text-[12px] bg-transparent outline-none cursor-pointer" /></div></div>
              <div className="mb-5 bg-ink-bg rounded-lg p-3 border border-ink-border">
                <div className="flex items-center justify-between mb-1"><span className="text-[13px] font-medium text-ink">Total Project Value</span><span className="text-[15px] font-bold text-brand">{inr(wf.totalValue)}</span></div>
                {editingTotal ? (<div className="flex items-center gap-2 mt-2"><input type="number" autoFocus value={totalValueInput} onChange={(e) => setTotalValueInput(e.target.value)} placeholder="e.g. 50000" className="flex-1 h-8 px-2 text-[13px] border border-brand rounded focus:outline-none" /><button onClick={saveTotalValue} disabled={busyStep === '__total'} className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded disabled:opacity-50">Save</button><button onClick={() => setEditingTotal(false)} className="h-8 px-3 border border-ink-border text-[12px] rounded hover:bg-gray-50">Cancel</button></div>) : (<button onClick={() => { setTotalValueInput(String(wf.totalValue || '')); setEditingTotal(true); }} className="text-[11.5px] text-brand hover:underline font-medium mt-1">Edit Value</button>)}
                {stepError?.step === '__total' && <p className="text-[11.5px] text-red-500 mt-1 cp-shake">{stepError.msg}</p>}
              </div>
              <div className="space-y-3">
                {workflowSteps.map((step, idx) => {
                  const isPay = isPaymentStep(step); const isBal = isBalanceStep(step); const isDone = stepDoneAll(step); const isBusy = busyStep === step || busyStep === `SVC::${step}`; const isFirstOpen = idx === firstOpenIdx;
                  if (wf.isPackage && !isPay) {
                    return (
                      <div key={step} className="border border-ink-border rounded-lg p-3 bg-white">
                        <div className="flex items-center gap-2 mb-2"><div className={cn("w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold", isDone ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500")}>{isDone ? <Check className="w-3 h-3" /> : idx + 1}</div><span className="text-[13px] font-semibold text-ink">{step}</span></div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-7">{wf.services.map(svc => { const k = svcStepKey(svc, step); const sDone = wf.svcDone[k]; return (<label key={svc} className={cn("flex items-center gap-2 p-2 rounded border cursor-pointer transition-colors", sDone ? "bg-green-50 border-green-200" : "bg-gray-50 border-ink-border hover:bg-gray-100")}><input type="checkbox" checked={!!sDone} onChange={() => toggleSvcStep(svc, step)} disabled={isBusy} className="w-3.5 h-3.5 accent-brand" /><span className={cn("text-[12px]", sDone ? "text-green-700 font-medium" : "text-ink-muted")}>{svc}</span></label>); })}</div>
                      </div>
                    );
                  }
                  return (
                    <div key={step} className={cn("border rounded-lg p-3 transition-colors", isDone ? "bg-green-50 border-green-200" : "bg-white border-ink-border")}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 flex-1">
                          <button onClick={() => onStepClick(step)} disabled={isBusy} className={cn("mt-0.5 w-5 h-5 shrink-0 rounded flex items-center justify-center border transition-colors", isDone ? "bg-green-500 border-green-500 text-white" : isFirstOpen ? "border-brand ring-4 ring-brand/10" : "border-gray-300 hover:border-brand")}>{isBusy ? <RotateCcw className="w-3 h-3 animate-spin" /> : isDone ? <Check className="w-3.5 h-3.5" /> : null}</button>
                          <div>
                            <div className="flex items-center gap-2"><span className={cn("text-[13.5px] font-semibold", isDone ? "text-green-800" : "text-ink")}>{step}</span>{isDone && (instTotal(step) || wf.stepMap[step]?.amount) ? (<span className="px-2 py-0.5 rounded-full bg-green-200 text-green-900 text-[11px] font-bold">{inr(instTotal(step) || wf.stepMap[step].amount!)}</span>) : null}</div>
                            {isDone && isPay && !isBal && wf.stepMap[step]?.amount ? (
                              <div className="mt-2 space-y-1.5">
                                {instsOf(step).map((it) => instEdit && instEdit.step === step && instEdit.n === it.n ? (
                                  <div key={it.n} className="flex flex-wrap items-center gap-2 bg-white border border-green-200 rounded-md p-2">
                                    <span className="text-[12px] font-medium text-ink w-[78px]">{ordinal(it.n)} advance</span>
                                    <input type="number" min={0} autoFocus value={instEdit.amount} onChange={(e) => setInstEdit({ ...instEdit, amount: e.target.value })} placeholder="Amount (₹)" className="h-8 px-2 w-28 text-[12.5px] border border-ink-border rounded focus:outline-none focus:border-brand" />
                                    <input type="date" value={instEdit.date} onChange={(e) => setInstEdit({ ...instEdit, date: e.target.value })} className="h-8 px-2 text-[12.5px] border border-ink-border rounded focus:outline-none focus:border-brand" />
                                    <button onClick={async () => { if (await saveInstallment(step, it.n, instEdit.amount, instEdit.date, false)) setInstEdit(null); }} disabled={isBusy} className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50">Save</button>
                                    <button onClick={() => { setInstEdit(null); setStepError(null); }} className="h-8 px-3 border border-ink-border text-[12px] rounded hover:bg-gray-50">Cancel</button>
                                  </div>
                                ) : (
                                  <div key={it.n} className="flex items-center gap-2 text-[12px] bg-white/70 border border-green-100 rounded-md px-2.5 py-1.5">
                                    <span className="font-medium text-green-900 w-[78px]">{ordinal(it.n)} advance</span>
                                    <span className="font-semibold text-green-800">{inr(it.amount)}</span>
                                    <span className="text-green-700/70">· {it.date ? `Added on ${fmtDate(it.date)}` : 'No date'}</span>
                                    <span className="ml-auto flex items-center gap-1">
                                      <button onClick={() => { setInstAdd(null); setStepError(null); setInstEdit({ step, n: it.n, amount: String(it.amount), date: it.date || todayISO() }); }} disabled={isBusy} title="Edit amount / date" className="w-7 h-7 rounded text-ink-muted hover:text-brand hover:bg-brand-light flex items-center justify-center"><Edit2 className="w-3.5 h-3.5" /></button>
                                      {it.n > 1 && <button onClick={() => deleteInstallment(step, it.n)} disabled={isBusy} title="Delete this advance" className="w-7 h-7 rounded text-ink-muted hover:text-red-600 hover:bg-red-50 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>}
                                    </span>
                                  </div>
                                ))}
                                {instAdd && instAdd.step === step ? (
                                  <div className="flex flex-wrap items-center gap-2 bg-white border border-brand/30 rounded-md p-2">
                                    <span className="text-[12px] font-medium text-ink w-[78px]">{ordinal(Math.max(...instsOf(step).map((x) => x.n)) + 1)} advance</span>
                                    <input type="number" min={0} autoFocus value={instAdd.amount} onChange={(e) => setInstAdd({ ...instAdd, amount: e.target.value })} placeholder="Amount (₹)" className="h-8 px-2 w-28 text-[12.5px] border border-ink-border rounded focus:outline-none focus:border-brand" />
                                    <input type="date" value={instAdd.date} onChange={(e) => setInstAdd({ ...instAdd, date: e.target.value })} className="h-8 px-2 text-[12.5px] border border-ink-border rounded focus:outline-none focus:border-brand" />
                                    <button onClick={async () => { if (await saveInstallment(step, Math.max(...instsOf(step).map((x) => x.n)) + 1, instAdd.amount, instAdd.date, true)) setInstAdd(null); }} disabled={isBusy || !instAdd.amount} className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50">Add</button>
                                    <button onClick={() => { setInstAdd(null); setStepError(null); }} className="h-8 px-3 border border-ink-border text-[12px] rounded hover:bg-gray-50">Cancel</button>
                                  </div>
                                ) : (
                                  <button onClick={() => { setInstEdit(null); setStepError(null); setInstAdd({ step, amount: '', date: payDate || todayISO() }); }} disabled={isBusy || (wf.totalValue > 0 && wf.pending <= 0)} title={wf.totalValue > 0 && wf.pending <= 0 ? 'Fully paid' : undefined} className="text-[12px] text-brand font-medium hover:underline disabled:opacity-40 disabled:no-underline">+ Add another advance</button>
                                )}
                              </div>
                            ) : isDone && wf.stepMap[step]?.date ? <p className="text-[11.5px] text-green-700/70 mt-0.5">Paid on {fmtDate(wf.stepMap[step].date)}</p> : null}
                            {!isDone && isPay && !isBal && (<div className="mt-2 flex items-center gap-2"><input type="number" value={stepPayments[step] || ''} onChange={(e) => setStepPayments({ ...stepPayments, [step]: e.target.value })} placeholder={`Amount (₹)`} className="h-8 px-2 w-32 text-[12.5px] border border-ink-border rounded focus:outline-none focus:border-brand" /><button onClick={() => onStepClick(step)} disabled={isBusy || !stepPayments[step]} className="h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50">Add</button></div>)}
                            {!isDone && isBal && (<button onClick={() => onStepClick(step)} disabled={isBusy} className="mt-2 h-8 px-3 bg-brand text-white text-[12px] font-medium rounded hover:bg-brand-hover disabled:opacity-50">Settle Balance ({inr(pendingExcluding(step))})</button>)}
                            {stepError?.step === step && <p className="text-[11.5px] text-red-500 mt-1.5 cp-shake">{stepError.msg}</p>}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-white border border-ink-border rounded-xl p-5 cp-fade-up" style={{ animationDelay: '90ms' }}>
              <div className="flex items-center justify-between mb-3"><h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><FileText className="w-4 h-4 text-brand" /> Notes</h3>{!isEditingNote && (<button onClick={() => { setNoteText(c.notes || ''); setIsEditingNote(true); }} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium"><Edit2 className="w-3 h-3" /> Edit</button>)}</div>
              {isEditingNote ? (<div className="space-y-2 cp-fade"><textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={3} className="w-full px-3 py-2 border border-ink-border rounded-md text-[13.5px] resize-none focus:outline-none focus:border-brand" placeholder="Add notes about this customer…" /><div className="flex justify-end gap-2"><button onClick={() => setIsEditingNote(false)} className="px-4 py-1.5 text-[13px] border border-ink-border rounded-md hover:bg-gray-50">Cancel</button><button onClick={saveNote} disabled={savingNote} className="px-4 py-1.5 text-[13px] bg-brand text-white rounded-md disabled:opacity-50">{savingNote ? 'Saving…' : 'Save'}</button></div></div>) : c.notes ? (<p className="text-[13.5px] text-ink whitespace-pre-wrap">{c.notes}</p>) : (<p className="text-[12.5px] text-ink-muted italic">No notes added.</p>)}
            </section>

            <AssistantToggle customerId={customerId} />

            <CustomerMemory customerId={customerId} />
          </div>
        )}
      </aside>
      {addingBusiness && c && <AddBusinessModal c={c} onClose={() => setAddingBusiness(false)} onCreated={(id) => { setAddingBusiness(false); qc.invalidateQueries({ queryKey: ['customers'] }); qc.invalidateQueries({ queryKey: ['customer'] }); onOpen?.(id); }} />}
      {toast && (<div className="fixed bottom-6 right-6 z-50 cp-fade-up"><div className="bg-ink text-white px-4 py-2 rounded-md shadow-lg text-[13px] flex items-center gap-2"><Check className="w-4 h-4 text-green-400" /> {toast}</div></div>)}
    </>
  );
}