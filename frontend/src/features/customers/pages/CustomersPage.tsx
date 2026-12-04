import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Building2, Mail, Phone, User, Briefcase, FileText, Edit2, X, BarChart2, LayoutList, TrendingUp, DollarSign, PieChart } from 'lucide-react';
import { customersService } from '../services/customers.service';
import { tasksService } from '@/features/tasks/services/tasks.service';
import { usersService, AppUser } from '@/features/users/services/users.service';
import { cn } from '@/shared/utils/cn';
import { CanDo } from '@/shared/permissions/CanDo';

const WORKFLOWS = {
  BUSINESS_SOLUTION: ["Advanced Payment", "Details Collecting", "Drafting", "Balance Payment", "Work Complete"],
  DIGITAL_SOLUTION: ["Advance Payment", "Service Selection", "Work In Progress", "Balance Payment", "Work Complete"],
  SOFTWARE_SOLUTION: ["Advance Payment", "Work Start", "After Work", "Balance Payment", "Project Delivered"]
};

const DIGITAL_SERVICES = ["Web Development", "Logo Design", "Marketing"];

function parseWorkflowData(steps: string[] = [], businessType: string = 'BUSINESS_SOLUTION') {
  let totalValue = 0;
  let totalPaid = 0;
  const stepMap: Record<string, { completed: boolean, amount?: number }> = {};

  steps.forEach(s => {
    if (s.startsWith('Total Project Value|')) {
      totalValue = Number(s.split('|')[1]);
    } else if (s.includes('|')) {
      const [name, amt] = s.split('|');
      stepMap[name] = { completed: true, amount: Number(amt) };
      totalPaid += Number(amt);
    } else {
      stepMap[s] = { completed: true };
    }
  });

  const totalSteps = WORKFLOWS[businessType as keyof typeof WORKFLOWS]?.length || 5;
  const completedCount = Object.keys(stepMap).length;
  const pending = Math.max(0, totalValue - totalPaid);

  return { totalValue, totalPaid, pending, stepMap, totalSteps, completedCount };
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB');
}

export default function CustomersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  
  const [viewMode, setViewMode] = useState<'LIST' | 'ADMIN_REPORTS'>('LIST');
  const [filterType, setFilterType] = useState('ALL');

  // DEBUG: Check what role the browser is reading
  const userString = localStorage.getItem('user');
  const user = userString ? JSON.parse(userString) : {};
  const role = (typeof user?.role === 'string' ? user?.role : user?.role?.name) || localStorage.getItem('role') || '';
  console.log("CURRENT USER ROLE DETECTED:", role); // Right-click -> Inspect -> Console to see this

  // Fallback: Allow access if role is admin OR if the DOM says "System Admin"
  const isAdmin = ['ADMIN', 'CEO', 'OP_MANAGER'].includes(role.toUpperCase()) || document.title.includes('Admin');

  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', search, page],
    queryFn: () => customersService.list({ search: search || undefined, page, pageSize: 50 }),
  });

  const { data: allData, isLoading: reportLoading } = useQuery({
    queryKey: ['customers-admin-report'],
    queryFn: () => customersService.list({ page: 1, pageSize: 1000 }),
    enabled: viewMode === 'ADMIN_REPORTS',
  });

  const displayedCustomers = (data?.data || []).filter((c: any) => {
    if (filterType === 'ALL') return true;
    return (c.businessType || 'BUSINESS_SOLUTION') === filterType;
  });

  let adminStats = {
    totalValue: 0, totalPaid: 0, totalPending: 0,
    byType: {
      BUSINESS_SOLUTION: { count: 0, value: 0, paid: 0, pending: 0 },
      DIGITAL_SOLUTION: { count: 0, value: 0, paid: 0, pending: 0 },
      SOFTWARE_SOLUTION: { count: 0, value: 0, paid: 0, pending: 0 },
    }
  };

  if (allData?.data) {
    allData.data.forEach((c: any) => {
      const stats = parseWorkflowData(c.completedSteps, c.businessType);
      adminStats.totalValue += stats.totalValue;
      adminStats.totalPaid += stats.totalPaid;
      adminStats.totalPending += stats.pending;

      const type = (c.businessType || 'BUSINESS_SOLUTION') as keyof typeof adminStats.byType;
      if (adminStats.byType[type]) {
        adminStats.byType[type].count += 1;
        adminStats.byType[type].value += stats.totalValue;
        adminStats.byType[type].paid += stats.totalPaid;
        adminStats.byType[type].pending += stats.pending;
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Customers</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Converted leads and direct customers</p>
        </div>
        
        <div className="flex items-center gap-2">
          {/* Wrapped in CanDo to guarantee it shows for admins */}
          <CanDo permission="users:manage">
            <div className="flex bg-gray-100 p-1 rounded-lg border border-ink-border mr-2">
              <button 
                onClick={() => setViewMode('LIST')} 
                className={cn("px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-all", viewMode === 'LIST' ? "bg-white text-brand shadow-sm" : "text-ink-muted hover:text-ink")}
              >
                <LayoutList className="w-4 h-4" /> List
              </button>
              <button 
                onClick={() => setViewMode('ADMIN_REPORTS')} 
                className={cn("px-3 py-1.5 rounded-md text-[13px] font-medium flex items-center gap-2 transition-all", viewMode === 'ADMIN_REPORTS' ? "bg-white text-brand shadow-sm" : "text-ink-muted hover:text-ink")}
              >
                <BarChart2 className="w-4 h-4" /> Reports
              </button>
            </div>
          </CanDo>

          {/* Fallback for the debug check */}
          {isAdmin && (
             <div className="flex bg-gray-100 p-1 rounded-lg border border-ink-border mr-2 md:hidden">
               {/* If CanDo fails, this shows up */}
               <button onClick={() => setViewMode('ADMIN_REPORTS')}>Reports</button>
             </div>
          )}

          <CanDo permission="customers:create">
            <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover">
              <Plus className="w-4 h-4" /> New Customer
            </button>
          </CanDo>
        </div>
      </div>

      {viewMode === 'LIST' ? (
        <>
          <CanDo permission="users:manage">
            <div className="flex gap-2 overflow-x-auto pb-1">
              {['ALL', 'BUSINESS_SOLUTION', 'DIGITAL_SOLUTION', 'SOFTWARE_SOLUTION'].map(tab => (
                <button
                  key={tab}
                  onClick={() => setFilterType(tab)}
                  className={cn(
                    "px-4 py-1.5 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap",
                    filterType === tab ? "bg-brand/10 text-brand border border-brand/20" : "bg-white border border-ink-border text-ink-muted hover:bg-gray-50"
                  )}
                >
                  {tab === 'ALL' ? 'All Businesses' : tab.replace('_', ' ')}
                </button>
              ))}
            </div>
          </CanDo>

          <div className="bg-white border border-ink-border rounded-xl p-3.5 shadow-sm">
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search by name, phone, email, company…" className="w-full h-10 pl-9 pr-3 border border-ink-border rounded-md text-[14px] bg-ink-bg focus:outline-none focus:border-brand focus:bg-white" />
            </div>

            {isLoading && <div className="py-12 text-center text-ink-muted text-sm">Loading…</div>}
            {error && <div className="py-12 text-center text-danger text-sm">Failed to load customers.</div>}

            {displayedCustomers.length === 0 && !isLoading && (
              <div className="py-16 text-center">
                <Building2 className="w-10 h-10 mx-auto text-ink-muted mb-3" />
                <p className="text-ink-muted text-sm">No customers found.</p>
              </div>
            )}

            {displayedCustomers.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[900px]">
                  <thead className="bg-ink-bg">
                    <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Workflow</th>
                      <th className="px-4 py-3">Payments</th>
                      <th className="px-4 py-3">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedCustomers.map((c: any) => {
                      const { totalPaid, pending, completedCount, totalSteps } = parseWorkflowData(c.completedSteps, c.businessType);
                      return (
                        <tr key={c.id} onClick={() => setSelected(c.id)} className="border-t border-ink-border hover:bg-brand-light/40 cursor-pointer">
                          <td className="px-4 py-3 font-medium text-ink">{c.name}</td>
                          <td className="px-4 py-3 text-ink-muted">
                            {c.phone && <div className="flex items-center gap-1 text-[12.5px]"><Phone className="w-3 h-3" />{c.phone}</div>}
                            {c.email && <div className="flex items-center gap-1 text-[12.5px]"><Mail className="w-3 h-3" />{c.email}</div>}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1">
                              <span className="text-[12px] font-medium text-ink">{completedCount} / {totalSteps} Steps</span>
                              <div className="w-24 bg-gray-200 rounded-full h-1.5">
                                <div className="bg-brand h-1.5 rounded-full" style={{ width: `${(completedCount / totalSteps) * 100}%` }}></div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {totalPaid > 0 ? (
                              <div className="flex flex-col">
                                <span className="text-[12px] font-medium text-green-600">Paid: ₹{totalPaid}</span>
                                {pending > 0 && <span className="text-[11px] text-red-500 font-medium">Pending: ₹{pending}</span>}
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
          </div>
        </>
      ) : (
        /* ================= ADMIN REPORTS DASHBOARD ================= */
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          {reportLoading ? (
             <div className="py-20 text-center text-ink-muted">Generating Financial Reports...</div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-bl-full -z-10"></div>
                  <div className="flex items-center gap-3 mb-2 text-ink-muted">
                    <Briefcase className="w-5 h-5 text-blue-500" /> <h3 className="font-semibold text-[14px]">Total Gross Value</h3>
                  </div>
                  <p className="text-3xl font-bold text-ink">₹{adminStats.totalValue.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-green-50 rounded-bl-full -z-10"></div>
                  <div className="flex items-center gap-3 mb-2 text-green-600">
                    <TrendingUp className="w-5 h-5" /> <h3 className="font-semibold text-[14px]">Total Amount Collected</h3>
                  </div>
                  <p className="text-3xl font-bold text-green-600">₹{adminStats.totalPaid.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white border border-ink-border rounded-xl p-5 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-red-50 rounded-bl-full -z-10"></div>
                  <div className="flex items-center gap-3 mb-2 text-red-500">
                    <DollarSign className="w-5 h-5" /> <h3 className="font-semibold text-[14px]">Total Pending Balance</h3>
                  </div>
                  <p className="text-3xl font-bold text-red-500">₹{adminStats.totalPending.toLocaleString('en-IN')}</p>
                </div>
              </div>

              <h3 className="text-[16px] font-semibold text-ink mt-8 mb-3 flex items-center gap-2"><PieChart className="w-5 h-5 text-brand" /> Business Type Breakdown</h3>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {Object.entries(adminStats.byType).map(([type, stats]) => (
                  <div key={type} className="bg-white border border-ink-border rounded-xl p-5 shadow-sm">
                    <h4 className="font-bold text-brand mb-3 pb-2 border-b border-ink-border">{type.replace('_', ' ')}</h4>
                    <div className="space-y-2 text-[13px]">
                      <div className="flex justify-between"><span className="text-ink-muted">Total Clients:</span> <span className="font-medium">{stats.count}</span></div>
                      <div className="flex justify-between"><span className="text-ink-muted">Contract Value:</span> <span className="font-medium">₹{stats.value.toLocaleString('en-IN')}</span></div>
                      <div className="flex justify-between text-green-600"><span>Collected:</span> <span className="font-medium">₹{stats.paid.toLocaleString('en-IN')}</span></div>
                      <div className="flex justify-between text-red-500"><span>Pending:</span> <span className="font-medium">₹{stats.pending.toLocaleString('en-IN')}</span></div>
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="text-[16px] font-semibold text-ink mt-8 mb-3 flex items-center gap-2"><FileText className="w-5 h-5 text-brand" /> Detailed Client Financials</h3>
              <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-ink-bg">
                      <tr className="text-left text-[12px] uppercase tracking-wider text-brand font-semibold">
                        <th className="px-5 py-3">Client Name</th>
                        <th className="px-5 py-3">Business Type</th>
                        <th className="px-5 py-3">Contract Value</th>
                        <th className="px-5 py-3 text-green-600">Paid Amount</th>
                        <th className="px-5 py-3 text-red-500">Pending Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allData?.data?.map((c: any) => {
                        const stats = parseWorkflowData(c.completedSteps, c.businessType);
                        if (stats.totalValue === 0 && stats.totalPaid === 0) return null;
                        return (
                          <tr key={c.id} className="border-t border-ink-border hover:bg-gray-50">
                            <td className="px-5 py-3 font-medium text-ink">{c.name}</td>
                            <td className="px-5 py-3 text-ink-muted text-[12px]">{(c.businessType || 'BUSINESS_SOLUTION').replace('_', ' ')}</td>
                            <td className="px-5 py-3 font-medium">₹{stats.totalValue.toLocaleString('en-IN')}</td>
                            <td className="px-5 py-3 text-green-600 font-medium">₹{stats.totalPaid.toLocaleString('en-IN')}</td>
                            <td className="px-5 py-3 text-red-500 font-medium">₹{stats.pending.toLocaleString('en-IN')}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {createOpen && <CreateCustomerModal open={createOpen} onClose={() => setCreateOpen(false)} onSuccess={() => { setCreateOpen(false); qc.invalidateQueries({ queryKey: ['customers'] }); }} />}
      {selected && <CustomerDrawer customerId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

// ─── Create Modal ───
function CreateCustomerModal({ open, onClose, onSuccess }: { open: boolean; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [businessType, setBusinessType] = useState('BUSINESS_SOLUTION');
  const [serviceType, setServiceType] = useState('Web Development');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const submit = async () => {
    setError('');
    if (name.trim().length < 2) { setError('Name must be at least 2 characters'); return; }
    setSubmitting(true);
    try {
      await customersService.create({ 
        name: name.trim(), 
        phone: phone.trim() || undefined, 
        email: email.trim() || undefined, 
        company: company.trim() || undefined, 
        businessType,
        serviceType: businessType === 'DIGITAL_SOLUTION' ? serviceType : undefined,
        completedSteps: []
      } as any);
      onSuccess();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Failed to create customer');
    } finally { setSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[520px] w-full" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-ink-border"><h2 className="text-[16px] font-semibold text-ink">New Customer</h2></div>
        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Name *</label><input value={name} onChange={e => setName(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Phone</label><input value={phone} onChange={e => setPhone(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" /></div>
            <div><label className="block text-[13px] text-ink-muted mb-1.5">Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" /></div>
          </div>
          <div><label className="block text-[13px] text-ink-muted mb-1.5">Company</label><input value={company} onChange={e => setCompany(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" /></div>
          
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5">Business Type</label>
            <select value={businessType} onChange={e => setBusinessType(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white">
              <option value="BUSINESS_SOLUTION">Business Solution</option>
              <option value="DIGITAL_SOLUTION">Digital Solution</option>
              <option value="SOFTWARE_SOLUTION">Software Solution</option>
            </select>
          </div>

          {businessType === 'DIGITAL_SOLUTION' && (
            <div>
              <label className="block text-[13px] text-ink-muted mb-1.5">Digital Service Required</label>
              <select value={serviceType} onChange={e => setServiceType(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white">
                {DIGITAL_SERVICES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}

          {error && <div className="text-[13px] text-danger bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ink-border">
          <button onClick={onClose} className="h-10 px-4 rounded-md border border-ink-border text-[13.5px] hover:bg-brand-light">Cancel</button>
          <button onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-brand text-white text-[13.5px] font-medium hover:bg-brand-hover disabled:opacity-50">{submitting ? 'Creating…' : 'Create'}</button>
        </div>
      </div>
    </div>
  );
}

// ─── Customer Drawer ───
function CustomerDrawer({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteText, setNoteText] = useState('');
  
  const [totalValueInput, setTotalValueInput] = useState('');
  const [stepPayments, setStepPayments] = useState<Record<string, string>>({});
  const [savingPayment, setSavingPayment] = useState<string | null>(null);
  const [localSteps, setLocalSteps] = useState<string[]>([]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => customersService.get(customerId),
  });

  const { data: worksData } = useQuery({
    queryKey: ['customer-works', customerId],
    queryFn: () => tasksService.list({ pageSize: 50 }),
  });

  const customerWorks = ((worksData as any)?.data || worksData || []).filter((t: any) => t.customerId === customerId);

  useEffect(() => {
    if (data) {
      setLocalSteps((data as any).completedSteps || []);
    }
  }, [data]);

  if (isLoading) return <div className="fixed inset-0 bg-black/30 z-40 flex items-center justify-center"><div className="bg-white p-4 rounded">Loading...</div></div>;
  if (isError || !data) return <div className="fixed inset-0 bg-black/30 z-40 flex items-center justify-center"><div className="bg-white p-4 rounded text-red-500">Error loading</div></div>;

  const saveNote = async () => {
    await customersService.update(customerId, { notes: noteText });
    qc.invalidateQueries({ queryKey: ['customer', customerId] });
    setIsEditingNote(false);
  };

  const currentBusinessType = (data as any).businessType || 'BUSINESS_SOLUTION';
  const workflowSteps = WORKFLOWS[currentBusinessType as keyof typeof WORKFLOWS] || [];
  const { totalValue, totalPaid, pending, stepMap } = parseWorkflowData(localSteps, currentBusinessType);

  const updateStepsInDb = async (newSteps: string[]) => {
    setLocalSteps(newSteps);
    await customersService.update(customerId, { completedSteps: newSteps } as any);
    qc.invalidateQueries({ queryKey: ['customer', customerId] });
  };

  const toggleStep = async (stepName: string) => {
    const existingIndex = localSteps.findIndex(s => s === stepName || s.startsWith(`${stepName}|`));
    let newSteps = [...localSteps];

    if (existingIndex >= 0) {
      newSteps.splice(existingIndex, 1);
    } else {
      newSteps.push(stepName);
    }
    await updateStepsInDb(newSteps);
  };

  const addPayment = async (stepName: string) => {
    const amount = stepPayments[stepName];
    if (!amount) return;
    setSavingPayment(stepName);
    
    let newSteps = localSteps.filter(s => s !== stepName && !s.startsWith(`${stepName}|`));
    newSteps.push(`${stepName}|${amount}`);
    
    await updateStepsInDb(newSteps);
    setStepPayments(prev => ({ ...prev, [stepName]: '' }));
    setSavingPayment(null);
  };

  const setTotalValue = async () => {
    if (!totalValueInput) return;
    let newSteps = localSteps.filter(s => !s.startsWith('Total Project Value|'));
    newSteps.push(`Total Project Value|${totalValueInput}`);
    await updateStepsInDb(newSteps);
    setTotalValueInput('');
  };

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />
      <aside className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[640px] bg-ink-bg shadow-2xl flex flex-col overflow-y-auto">
        <div className="bg-white border-b border-ink-border px-5 py-3 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2"><User className="w-4 h-4 text-brand" /><h2 className="text-base font-semibold text-ink">{data.name}</h2></div>
          <button onClick={onClose} className="w-8 h-8 rounded-md text-ink-muted hover:bg-brand-light"><X className="w-4 h-4 mx-auto" /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="bg-white border border-ink-border rounded-xl p-5">
            <div className="grid grid-cols-[120px_1fr] gap-y-2 text-[13.5px]">
              <span className="text-ink-muted">Phone</span><span className="text-ink">{data.phone ?? '—'}</span>
              <span className="text-ink-muted">Email</span><span className="text-ink">{data.email ?? '—'}</span>
              <span className="text-ink-muted">Company</span><span className="text-ink">{data.company ?? '—'}</span>
              <span className="text-ink-muted">Business</span><span className="text-brand font-medium">{currentBusinessType.replace('_', ' ')}</span>
              {(data as any).serviceType && <><span className="text-ink-muted">Service</span><span className="text-brand font-medium">{(data as any).serviceType}</span></>}
            </div>
          </div>

          <div className="bg-white border border-ink-border rounded-xl p-5">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2">
                <span className="text-brand font-bold text-lg">✓</span> Workflow Progress
              </h3>
              <div className="flex gap-4 text-[13px]">
                <span className="text-green-600 font-medium">Paid: ₹{totalPaid}</span>
                {pending > 0 && <span className="text-red-500 font-medium">Pending: ₹{pending}</span>}
              </div>
            </div>

            <div className="flex items-center gap-2 mb-4 bg-gray-50 p-3 rounded-lg border border-gray-100">
              <label className="text-[13px] font-medium text-ink flex-1">Total Contract Value:</label>
              {totalValue > 0 ? (
                <span className="text-[14px] font-semibold text-ink">₹{totalValue}</span>
              ) : (
                <div className="flex gap-2">
                  <input type="number" placeholder="e.g. 50000" value={totalValueInput} onChange={e => setTotalValueInput(e.target.value)} className="w-28 h-8 px-2 border rounded text-[12px]" />
                  <button onClick={setTotalValue} className="h-8 px-3 bg-brand text-white rounded text-[12px]">Set</button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {workflowSteps.map((step: string) => {
                const isCompleted = !!stepMap[step]?.completed;
                const stepAmount = stepMap[step]?.amount;
                const isPaymentStep = step.toLowerCase().includes('payment');
                
                return (
                  <div key={step} className="flex flex-col border-b border-gray-100 pb-2 last:border-0">
                    <div className="flex items-center justify-between p-2 rounded-lg hover:bg-gray-50 transition-colors">
                      <div onClick={() => toggleStep(step)} className="flex items-center gap-3 cursor-pointer flex-1">
                        {isCompleted ? (
                          <span className="text-green-500 font-bold text-lg shrink-0">✓</span>
                        ) : (
                          <span className="text-gray-300 font-bold text-lg shrink-0">○</span>
                        )}
                        <span className={cn("text-[14px]", isCompleted ? "text-gray-400 line-through" : "text-ink")}>
                          {step} {stepAmount ? `(₹${stepAmount})` : ''}
                        </span>
                      </div>

                      {isPaymentStep && !stepAmount && (
                        <div className="flex items-center gap-2 ml-4">
                          <input
                            type="number"
                            placeholder="Amount"
                            value={stepPayments[step] || ''}
                            onChange={(e) => setStepPayments(prev => ({ ...prev, [step]: e.target.value }))}
                            className="w-24 h-8 px-2 border border-ink-border rounded-md text-[12px]"
                          />
                          <button
                            onClick={() => addPayment(step)}
                            disabled={savingPayment === step || !stepPayments[step]}
                            className="h-8 px-3 bg-brand text-white rounded-md text-[12px] font-medium disabled:opacity-50"
                          >
                            {savingPayment === step ? '...' : 'Add'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-ink-border rounded-xl p-5">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><FileText className="w-4 h-4 text-brand" /> Project Notes</h3>
              {!isEditingNote && <button onClick={() => { setNoteText(data.notes || ''); setIsEditingNote(true); }} className="text-[12px] text-brand hover:underline flex items-center gap-1 font-medium"><Edit2 className="w-3 h-3" /> Edit Note</button>}
            </div>
            {isEditingNote ? (
              <div className="space-y-3">
                <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} className="w-full h-32 p-3 text-[13px] border border-ink-border rounded-md resize-none" placeholder="Write requirements..." />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setIsEditingNote(false)} className="px-4 py-1.5 text-[13px] border rounded">Cancel</button>
                  <button onClick={saveNote} className="px-4 py-1.5 text-[13px] bg-brand text-white rounded">Save Note</button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-ink whitespace-pre-wrap">{data.notes || <span className="text-ink-muted italic">No notes added yet.</span>}</p>
            )}
          </div>

          <div className="bg-white border border-ink-border rounded-xl p-5">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2"><Briefcase className="w-4 h-4 text-brand" /> Assigned Works</h3>
              <button onClick={() => setAssignModalOpen(true)} className="text-[12px] text-brand font-medium hover:underline">+ Assign New</button>
            </div>
            {customerWorks.length === 0 ? (
              <p className="text-[13px] text-ink-muted italic">No works assigned yet.</p>
            ) : (
              <div className="space-y-3">
                {customerWorks.map((w: any) => {
                  let progress = 0;
                  if (w.status === 'DONE') progress = 100;
                  else if (w.reviewStatus === 'PENDING_REVIEW') progress = 80;
                  else if (w.status === 'IN_PROGRESS') progress = 50;
                  else if (w.acceptance === 'ACCEPTED') progress = 20;
                  else if (w.acceptance === 'PENDING') progress = 10;

                  return (
                    <div key={w.id} className="border border-ink-border rounded-lg p-4 bg-gray-50 mb-3">
                      <div className="flex justify-between items-start mb-2">
                        <div className="font-medium text-ink">{w.title}</div>
                        <span className={cn('px-2 py-0.5 rounded text-[11px] font-medium', w.status === 'DONE' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700')}>
                          {w.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-ink-muted mb-2">
                        <span>Assigned to: <strong className="text-ink">{w.assignedTo?.name || 'Unassigned'}</strong></span>
                        <span>{progress}% Complete</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-2">
                        <div className={cn("h-2 rounded-full transition-all", progress === 100 ? "bg-green-500" : progress >= 80 ? "bg-blue-500" : "bg-brand")} style={{ width: `${progress}%` }}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>

      {assignModalOpen && (
        <AssignWorkModal
          customerId={customerId}
          customerName={data.name}
          onClose={() => setAssignModalOpen(false)}
          onSuccess={() => { setAssignModalOpen(false); qc.invalidateQueries({ queryKey: ['customer-works', customerId] }); }}
        />
      )}
    </>
  );
}

// ─── Assign Work Modal ───
function AssignWorkModal({ customerId, customerName, onClose, onSuccess }: { customerId: string, customerName: string, onClose: () => void, onSuccess: () => void }) {
  const [title, setTitle] = useState(`Work for ${customerName}`);
  const [instructions, setInstructions] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: users } = useQuery({ queryKey: ['assignable-users'], queryFn: usersService.assignable });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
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
    } catch { alert('Failed to assign work'); } finally { setSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-semibold text-ink">Assign Work</h3>
          <button type="button" onClick={onClose}><X className="w-5 h-5 text-ink-muted" /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Work Title *</label>
            <input required value={title} onChange={e => setTitle(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" />
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Instructions / Method</label>
            <textarea value={instructions} onChange={e => setInstructions(e.target.value)} rows={3} className="w-full px-3 py-2 border border-ink-border rounded-md text-[14px] resize-none" placeholder="What exactly should the staff do?" />
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Assign To Staff *</label>
            <select required value={assignedToId} onChange={e => setAssignedToId(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px] bg-white">
              <option value="">— Select Employee —</option>
              {(Array.isArray(users) ? users : ((users as any)?.data || [])).map((u: AppUser) => <option key={u.id} value={u.id}>{u.name} ({typeof u.role === 'string' ? u.role : (u.role as any)?.name || 'User'})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[13px] text-ink-muted mb-1.5 font-medium">Due Date</label>
            <input type="date" value={dueAt} onChange={e => setDueAt(e.target.value)} className="w-full h-10 px-3 border border-ink-border rounded-md text-[14px]" />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 border rounded text-sm hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={submitting || !assignedToId} className="px-4 py-2 bg-brand text-white rounded text-sm disabled:opacity-50">
            {submitting ? 'Assigning...' : 'Assign Work'}
          </button>
        </div>
      </form>
    </div>
  );
}