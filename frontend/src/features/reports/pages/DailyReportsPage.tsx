import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Search, Calendar as CalIcon, Clock, CheckCircle, AlertCircle,
  FileText, Download, LayoutList, Users, X, ChevronDown, ChevronUp, Briefcase, CalendarDays,
} from 'lucide-react';
import { operationsService } from '@/features/operations/services/operations.service';
import { cn } from '@/shared/utils/cn';
import { WORK_CATEGORIES, OTHER_WORK, workTypeOf } from '@/shared/constants/workTypes';
import { ExtraWorkReport } from '@/features/extra-work/ExtraWorkReport';
import { extraWorkService, dayStartISO, dayEndISO } from '@/features/extra-work/extraWork';

// ─── helpers ───
/** Local YYYY-MM-DD (toISOString() is UTC and gives yesterday's date in IST before 5:30 AM). */
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Avoids floating-point noise like 32.00000000000001 */
const round2 = (n: number) => Math.round(n * 100) / 100;
const isDone = (r: any) => r.progress === 100 || r.workStatus === 'Completed';
const statusOf = (r: any) => (r.progress === 100 ? 'Completed' : r.workStatus || 'In Progress');
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

function StatusBadge({ r }: { r: any }) {
  const s = statusOf(r);
  return (
    <span className={cn('px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap',
      s === 'Completed' ? 'bg-green-100 text-green-700' : s === 'Blocked' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700')}>
      {s}
    </span>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden min-w-[60px]">
        <div className={cn('h-full rounded-full', value >= 100 ? 'bg-green-500' : 'bg-brand')} style={{ width: `${Math.min(value, 100)}%` }} />
      </div>
      <span className="text-[11px] font-semibold text-ink w-8 text-right">{value}%</span>
    </div>
  );
}

export default function DailyReportsPage() {
  const [activeTab, setActiveTab] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [viewMode, setViewMode] = useState<'detailed' | 'employee'>('detailed');
  const [search, setSearch] = useState('');

  const [selectedWork, setSelectedWork] = useState('all');
  const [selectedEmployee, setSelectedEmployee] = useState('all');

  const [selectedReport, setSelectedReport] = useState<any>(null);

  const today = ymd(new Date());
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);

  const handleTabChange = (tab: 'daily' | 'weekly' | 'monthly') => {
    setActiveTab(tab);
    const now = new Date();
    if (tab === 'daily') {
      setStartDate(ymd(now));
    } else if (tab === 'weekly') {
      const lastWeek = new Date(now);
      lastWeek.setDate(now.getDate() - 7);
      setStartDate(ymd(lastWeek));
    } else {
      setStartDate(ymd(new Date(now.getFullYear(), now.getMonth(), 1)));
    }
    setEndDate(ymd(now));
  };

  const { data, isLoading } = useQuery({
    queryKey: ['daily-reports', startDate, endDate, search, activeTab],
    queryFn: () => operationsService.listDailyReports({ startDate, endDate, search }),
  });

  const rawReports = Array.isArray(data?.data) ? data.data : [];

  // Number of different works (tasks) of each work type in the period
  const worksPerType = new Map<string, Set<string>>();
  for (const r of rawReports) {
    const t = workTypeOf(r.task?.title).type;
    if (!worksPerType.has(t)) worksPerType.set(t, new Set());
    worksPerType.get(t)!.add(r.taskId ?? r.task?.title ?? r.id);
  }
  const typeCount = (t: string) => worksPerType.get(t)?.size ?? 0;

  // Extra Work entries for the same dates (same cache as the Extra Work section below)
  const extraQ = useQuery({
    queryKey: ['extra-work', 'report', startDate, endDate],
    queryFn: () => extraWorkService.list({ from: dayStartISO(startDate), to: dayEndISO(endDate) }),
    refetchInterval: 60_000,
  });

  const uniqueEmployees = Array.from(new Map([
    ...(extraQ.data ?? []).filter((x) => x.employeeId).map((x) => [x.employeeId, { id: x.employeeId, name: x.employee?.name || 'Unknown' }] as const),
    ...rawReports.map((r: any) => [r.employeeId, { id: r.employeeId, name: r.employee?.name || 'Unknown' }] as const),
  ]).values()).sort((a: any, b: any) => a.name.localeCompare(b.name));

  const filteredReports = rawReports.filter((r: any) => {
    const wt = workTypeOf(r.task?.title);
    const matchesWork = selectedWork === 'all' || wt.type === selectedWork || (selectedWork.startsWith('cat:') && wt.category === selectedWork.slice(4));
    const matchesEmployee = selectedEmployee === 'all' || r.employeeId === selectedEmployee;
    return matchesWork && matchesEmployee;
  });

  const summary = {
    totalReports: filteredReports.length,
    totalHours: round2(filteredReports.reduce((sum: number, r: any) => sum + (r.timeSpent || 0), 0)),
    completedTasks: filteredReports.filter(isDone).length,
    uniqueEmployees: new Set(filteredReports.map((r: any) => r.employeeId)).size,
  };

  const employeeSummaries = filteredReports.reduce((acc: any, report: any) => {
    const empId = report.employeeId;
    if (!acc[empId]) {
      acc[empId] = {
        id: empId,
        name: report.employee?.name || 'Unknown',
        department: report.employee?.department?.name || 'General',
        totalReports: 0,
        totalHours: 0,
        completedTasks: 0,
        inProgress: 0,
        works: new Set<string>(),
        worksDone: new Set<string>(),
      };
    }
    acc[empId].totalReports += 1;
    const workKey = report.taskId ?? report.task?.title ?? report.id;
    acc[empId].works.add(workKey);
    if (isDone(report)) acc[empId].worksDone.add(workKey);
    acc[empId].totalHours += (report.timeSpent || 0);
    if (isDone(report)) acc[empId].completedTasks += 1;
    else acc[empId].inProgress += 1;
    return acc;
  }, {});

  const employeeList = Object.values(employeeSummaries);

  const handleExport = () => {
    if (!filteredReports || filteredReports.length === 0) {
      alert('No reports to export');
      return;
    }

    const headers = ['Employee', 'Department', 'Task', 'Work Completed', 'Date', 'Progress', 'Hours', 'Status', 'Submitted'];

    const csvRows = filteredReports.map((r: any) => [
      `"${r.employee?.name || 'Unknown'}"`,
      `"${r.employee?.department?.name || 'General'}"`,
      `"${r.task?.title || 'N/A'}"`,
      `"${(r.workCompleted || '').replace(/"/g, '""')}"`,
      `"${new Date(r.createdAt).toLocaleDateString('en-GB')}"`,
      `"${r.progress || 0}%"`,
      `"${r.timeSpent || 0}h"`,
      `"${statusOf(r)}"`,
      `"${new Date(r.createdAt).toLocaleTimeString('en-IN')}"`,
    ]);

    const csvContent = [headers.join(','), ...csvRows.map((row: string[]) => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const empName = selectedEmployee !== 'all'
      ? `-${(uniqueEmployees.find((e: any) => e.id === selectedEmployee) as any)?.name?.replace(/\s+/g, '_') ?? 'employee'}`
      : '';
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `reports${empName}-${startDate}-to-${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const showProfile = selectedEmployee !== 'all';

  return (
    <div className="space-y-5 pb-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Daily Work Reports</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">View all employee timesheets and daily progress updates</p>
        </div>

        <div className="flex items-center gap-2">
          {!showProfile && (
            <div className="flex bg-ink-bg p-1 rounded-lg border border-ink-border">
              <button
                onClick={() => setViewMode('detailed')}
                className={cn('px-3 py-1.5 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition-colors', viewMode === 'detailed' ? 'bg-white shadow-sm text-ink' : 'text-ink-muted hover:text-ink')}
              >
                <LayoutList className="w-3.5 h-3.5" /> Detailed
              </button>
              <button
                onClick={() => setViewMode('employee')}
                className={cn('px-3 py-1.5 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition-colors', viewMode === 'employee' ? 'bg-white shadow-sm text-ink' : 'text-ink-muted hover:text-ink')}
              >
                <Users className="w-3.5 h-3.5" /> Employee Summary
              </button>
            </div>
          )}

          <button
            onClick={handleExport}
            className="h-9 px-4 rounded-md border border-ink-border bg-white text-[13px] font-medium flex items-center gap-2 hover:bg-gray-50 transition-colors"
          >
            <Download className="w-4 h-4" /> Export
          </button>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="bg-white border border-ink-border rounded-xl shadow-sm p-4 space-y-4">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">

          <div className="flex bg-gray-100 p-1 rounded-lg">
            {['daily', 'weekly', 'monthly'].map((tab) => (
              <button
                key={tab}
                onClick={() => handleTabChange(tab as any)}
                className={cn(
                  'px-6 py-1.5 rounded-md text-[13px] font-medium capitalize transition-colors',
                  activeTab === tab ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                )}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-white border border-ink-border rounded-md px-3 h-9">
              <CalIcon className="w-4 h-4 text-ink-muted" />
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="text-[12.5px] outline-none bg-transparent" />
              <span className="text-ink-muted text-[12px]">to</span>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="text-[12.5px] outline-none bg-transparent" />
            </div>

            <select
              value={selectedEmployee}
              onChange={e => setSelectedEmployee(e.target.value)}
              className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand max-w-[160px]"
            >
              <option value="all">All Employees</option>
              {uniqueEmployees.map((emp: any) => (
                <option key={emp.id} value={emp.id}>{emp.name}</option>
              ))}
            </select>

            <select
              value={selectedWork}
              onChange={e => setSelectedWork(e.target.value)}
              className="h-9 px-3 border border-ink-border rounded-md text-[13px] bg-white focus:outline-none focus:border-brand max-w-[230px]"
            >
              <option value="all">All work types</option>
              {WORK_CATEGORIES.map((c) => (
                <optgroup key={c.name} label={c.name}>
                  <option value={`cat:${c.name}`}>All {c.name}</option>
                  {c.types.map((t) => (
                    <option key={t} value={t}>{t}{typeCount(t) ? ` (${typeCount(t)})` : ''}</option>
                  ))}
                </optgroup>
              ))}
              <option value={OTHER_WORK}>Other{typeCount(OTHER_WORK) ? ` (${typeCount(OTHER_WORK)})` : ''}</option>
            </select>

            <div className="relative w-full sm:w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted" />
              <input
                value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Search employee, task..."
                className="w-full h-9 pl-9 pr-3 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white border border-ink-border rounded-xl p-4 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center shrink-0"><FileText className="w-5 h-5 text-blue-600" /></div>
          <div><div className="text-[12px] font-semibold text-ink-muted uppercase tracking-wider">Total Reports</div><div className="text-xl font-bold text-ink">{summary.totalReports}</div></div>
        </div>
        <div className="bg-white border border-ink-border rounded-xl p-4 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center shrink-0"><Clock className="w-5 h-5 text-amber-600" /></div>
          <div><div className="text-[12px] font-semibold text-ink-muted uppercase tracking-wider">Total Hours</div><div className="text-xl font-bold text-ink">{summary.totalHours}</div></div>
        </div>
        <div className="bg-white border border-ink-border rounded-xl p-4 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-green-50 flex items-center justify-center shrink-0"><CheckCircle className="w-5 h-5 text-green-600" /></div>
          <div><div className="text-[12px] font-semibold text-ink-muted uppercase tracking-wider">Completed Tasks</div><div className="text-xl font-bold text-ink">{summary.completedTasks}</div></div>
        </div>
        <div className="bg-white border border-ink-border rounded-xl p-4 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-brand-light flex items-center justify-center shrink-0"><AlertCircle className="w-5 h-5 text-brand" /></div>
          <div><div className="text-[12px] font-semibold text-ink-muted uppercase tracking-wider">Active Employees</div><div className="text-xl font-bold text-ink">{summary.uniqueEmployees}</div></div>
        </div>
      </div>

      {/* Employee work profile (shown when one employee is selected) */}
      {showProfile && (
        isLoading ? (
          <div className="bg-white border border-ink-border rounded-xl p-10 text-center text-ink-muted text-sm">Loading reports...</div>
        ) : (
          <EmployeeWorkProfile
            reports={filteredReports}
            startDate={startDate}
            endDate={endDate}
            onClear={() => setSelectedEmployee('all')}
          />
        )
      )}

      {/* Data Table */}
      {!showProfile && (
        <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">

            {viewMode === 'detailed' && (
              <table className="w-full text-[13px] min-w-[900px]">
                <thead className="bg-gray-50 border-b border-ink-border">
                  <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-5 py-3">Task</th>
                    <th className="px-5 py-3 text-left font-semibold text-ink-muted">Work Completed</th>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3 w-[150px]">Progress</th>
                    <th className="px-5 py-3">Hours</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-border">
                  {isLoading && <tr><td colSpan={8} className="p-10 text-center text-ink-muted">Loading reports...</td></tr>}
                  {!isLoading && filteredReports.length === 0 && <tr><td colSpan={8} className="p-10 text-center text-ink-muted">No reports found for this selection.</td></tr>}

                  {filteredReports.map((r: any) => (
                    <tr key={r.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-3">
                        <button onClick={() => setSelectedEmployee(r.employeeId)} className="flex items-center gap-3 text-left group" title="View this employee's work profile">
                          <div className="w-8 h-8 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[12px]">{r.employee?.name?.charAt(0) || 'U'}</div>
                          <div>
                            <div className="font-semibold text-ink group-hover:text-brand group-hover:underline">{r.employee?.name || 'Unknown'}</div>
                            <div className="text-[11px] text-ink-muted">{r.employee?.department?.name || 'General'}</div>
                          </div>
                        </button>
                      </td>
                      <td className="px-5 py-3 font-medium text-ink">{r.task?.title || 'N/A'}</td>
                      <td className="px-5 py-3 text-left max-w-[200px]">
                        <div className="flex items-center gap-1 text-[13px] text-ink-muted">
                          <span className="truncate" title={r.workCompleted}>{r.workCompleted || '—'}</span>
                          {r.workCompleted && r.workCompleted.length > 20 && (
                            <button
                              onClick={() => setSelectedReport(r)}
                              className="text-brand text-[11px] font-medium hover:underline shrink-0"
                            >
                              [View]
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-ink-muted whitespace-nowrap">{new Date(r.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</td>
                      <td className="px-5 py-3"><ProgressBar value={r.progress || 0} /></td>
                      <td className="px-5 py-3 font-medium text-ink">{r.timeSpent ? `${r.timeSpent}h` : '-'}</td>
                      <td className="px-5 py-3"><StatusBadge r={r} /></td>
                      <td className="px-5 py-3 text-ink-muted whitespace-nowrap">{fmtTime(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {viewMode === 'employee' && (
              <table className="w-full text-[13px] min-w-[800px]">
                <thead className="bg-gray-50 border-b border-ink-border">
                  <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-5 py-3 text-center">Works done</th>
                    <th className="px-5 py-3 text-center">Total Reports</th>
                    <th className="px-5 py-3 text-center">Total Hours</th>
                    <th className="px-5 py-3 text-center">Completed Tasks</th>
                    <th className="px-5 py-3 text-center">In Progress</th>
                    <th className="px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-border">
                  {isLoading && <tr><td colSpan={7} className="p-10 text-center text-ink-muted">Loading...</td></tr>}
                  {!isLoading && employeeList.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-ink-muted">No reports found for this selection.</td></tr>}

                  {employeeList.map((emp: any) => (
                    <tr key={emp.id} onClick={() => setSelectedEmployee(emp.id)} className="hover:bg-gray-50/50 transition-colors cursor-pointer">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[12px]">{emp.name.charAt(0)}</div>
                          <div>
                            <div className="font-semibold text-ink">{emp.name}</div>
                            <div className="text-[11px] text-ink-muted">{emp.department}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-center"><span className="font-bold text-green-700">{emp.worksDone.size}</span><span className="text-ink-muted"> / {emp.works.size}</span></td>
                      <td className="px-5 py-3 text-center font-bold text-ink">{emp.totalReports}</td>
                      <td className="px-5 py-3 text-center font-bold text-brand">{round2(emp.totalHours)} hrs</td>
                      <td className="px-5 py-3 text-center"><span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-green-100 text-green-700">{emp.completedTasks} Done</span></td>
                      <td className="px-5 py-3 text-center"><span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-100 text-blue-700">{emp.inProgress} Active</span></td>
                      <td className="px-5 py-3 text-right"><span className="text-brand text-[12px] font-medium hover:underline whitespace-nowrap">View work profile →</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

          </div>
        </div>
      )}

      {/* Extra Work entries (added by employees besides their assigned works) */}
      <ExtraWorkReport
        startDate={startDate}
        endDate={endDate}
        employeeId={selectedEmployee}
        search={search}
        onPickEmployee={setSelectedEmployee}
      />

      {/* VIEW REPORT MODAL */}
      {selectedReport && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40" onClick={() => setSelectedReport(null)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-[500px] w-full p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-ink">Report Details</h2>
              <button onClick={() => setSelectedReport(null)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-500">Employee</p>
                <p className="font-medium text-ink">{selectedReport.employee?.name || 'Unknown'}</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">Task</p>
                <p className="font-medium text-ink">{selectedReport.task?.title || 'N/A'}</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">Work Completed</p>
                <p className="text-[14px] bg-gray-50 p-3 rounded-md border border-gray-100 whitespace-pre-wrap text-ink mt-1">
                  {selectedReport.workCompleted || 'No description provided.'}
                </p>
              </div>
              <div className="flex gap-6">
                <div>
                  <p className="text-sm text-gray-500">Hours</p>
                  <p className="font-medium text-ink">{selectedReport.timeSpent || 0}h</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Progress</p>
                  <p className="font-medium text-ink">{selectedReport.progress || 0}%</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Status</p>
                  <p className={cn('font-medium', selectedReport.progress === 100 ? 'text-green-600' : 'text-blue-600')}>
                    {statusOf(selectedReport)}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button onClick={() => setSelectedReport(null)} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200 transition-colors text-[14px] font-medium">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Employee work profile: everything one person did in the period, grouped by work ───
function EmployeeWorkProfile({
  reports, startDate, endDate, onClear,
}: { reports: any[]; startDate: string; endDate: string; onClear: () => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (!reports.length) {
    return (
      <div className="bg-white border border-ink-border rounded-xl p-10 text-center text-ink-muted text-sm">
        No reports from this employee for this selection.
        <button onClick={onClear} className="block mx-auto mt-2 text-brand font-medium hover:underline">Show all employees</button>
      </div>
    );
  }

  const emp = reports[0].employee;
  const totalHours = round2(reports.reduce((s, r) => s + (r.timeSpent || 0), 0));
  const activeDays = new Set(reports.map((r) => ymd(new Date(r.createdAt)))).size;

  // Group entries by work (task)
  const groups = new Map<string, any[]>();
  for (const r of reports) {
    const key = r.taskId ?? r.task?.id ?? r.task?.title ?? 'general';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const works = [...groups.entries()]
    .map(([key, entries]) => {
      const sorted = [...entries].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
      const latest = sorted[0];
      return {
        key,
        title: latest.task?.title || 'General work',
        entries: sorted,
        hours: round2(sorted.reduce((s, r) => s + (r.timeSpent || 0), 0)),
        progress: Math.max(...sorted.map((r) => r.progress || 0)),
        latest,
        done: sorted.some(isDone),
        firstDate: sorted[sorted.length - 1].createdAt,
        lastDate: latest.createdAt,
      };
    })
    .sort((a, b) => b.hours - a.hours);

  const completedWorks = works.filter((w) => w.done).length;

  // How many works of each type (e.g. posters) this person did
  const byType = new Map<string, { type: string; category: string; works: number; done: number; hours: number }>();
  for (const w of works) {
    const t = workTypeOf(w.title);
    const row = byType.get(t.type) ?? { ...t, works: 0, done: 0, hours: 0 };
    row.works += 1;
    if (w.done) row.done += 1;
    row.hours = round2(row.hours + w.hours);
    byType.set(t.type, row);
  }
  const typeRows = [...byType.values()].sort((a, b) => b.done - a.done || b.works - a.works || a.type.localeCompare(b.type));
  const period = startDate === endDate ? fmtDay(startDate) : `${fmtDay(startDate)} – ${fmtDay(endDate)}`;

  return (
    <div className="space-y-4">
      {/* Profile header */}
      <div className="bg-white border border-ink-border rounded-xl shadow-sm p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[20px]">
              {emp?.name?.charAt(0) || 'U'}
            </div>
            <div>
              <h2 className="text-[18px] font-semibold text-ink">{emp?.name || 'Unknown'}</h2>
              <p className="text-[13px] text-ink-muted">{emp?.department?.name || 'General'} · Work profile for {period}</p>
            </div>
          </div>
          <button onClick={onClear} className="h-8 px-3 rounded-md border border-ink-border text-[12.5px] text-ink-muted hover:text-ink hover:bg-gray-50 inline-flex items-center gap-1.5">
            <X className="w-3.5 h-3.5" /> All employees
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-5">
          <MiniStat icon={Briefcase} label="Works" value={works.length} />
          <MiniStat icon={CheckCircle} label="Works completed" value={`${completedWorks} / ${works.length}`} />
          <MiniStat icon={FileText} label="Report entries" value={reports.length} />
          <MiniStat icon={Clock} label="Total hours" value={`${totalHours}h`} />
          <MiniStat icon={CalendarDays} label="Days reported" value={`${activeDays} · ${round2(totalHours / activeDays)}h/day`} />
        </div>
      </div>

      {/* Work done by type */}
      <div className="bg-white border border-ink-border rounded-xl shadow-sm p-5">
        <div className="flex items-baseline justify-between mb-3">
          <h3 className="text-[14.5px] font-semibold text-ink">Work done by type</h3>
          <span className="text-[12px] text-ink-muted">Completed / total works in this period</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {typeRows.map((t) => (
            <div key={t.type} className="rounded-lg border border-ink-border px-3.5 py-3">
              <div className="text-[13px] font-semibold text-ink truncate" title={t.type}>{t.type}</div>
              <div className="text-[11px] text-ink-muted truncate">{t.category}</div>
              <div className="flex items-end justify-between mt-2">
                <div className="text-[22px] font-bold text-ink leading-none">
                  <span className="text-green-700">{t.done}</span>
                  <span className="text-[13px] font-medium text-ink-muted"> / {t.works} done</span>
                </div>
                <div className="text-[12px] font-semibold text-ink-muted">{t.hours}h</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* One card per work */}
      {works.map((w, i) => {
        const isOpen = open[w.key] ?? i === 0;
        const share = totalHours ? Math.round((w.hours / totalHours) * 100) : 0;
        return (
          <div key={w.key} className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
            <button
              onClick={() => setOpen((o) => ({ ...o, [w.key]: !isOpen }))}
              className="w-full text-left px-5 py-4 flex flex-col md:flex-row md:items-center gap-3 hover:bg-gray-50/60"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Briefcase className="w-4 h-4 text-brand shrink-0" />
                  <span className="font-semibold text-[14.5px] text-ink">{w.title}</span>
                  <span className="px-2 py-0.5 rounded bg-gray-100 text-[11px] font-medium text-ink-muted">{workTypeOf(w.title).type}</span>
                  <StatusBadge r={w.done ? { progress: 100 } : w.latest} />
                </div>
                <div className="text-[12px] text-ink-muted mt-1">
                  {w.entries.length} {w.entries.length === 1 ? 'entry' : 'entries'} · {fmtDay(w.firstDate)}
                  {w.firstDate !== w.lastDate && ` → ${fmtDay(w.lastDate)}`}
                </div>
              </div>
              <div className="flex items-center gap-5 md:w-[420px]">
                <div className="w-[150px]"><div className="text-[11px] text-ink-muted mb-0.5">Progress</div><ProgressBar value={w.progress} /></div>
                <div className="text-right">
                  <div className="text-[15px] font-bold text-ink">{w.hours}h</div>
                  <div className="text-[11px] text-ink-muted">{share}% of time</div>
                </div>
                <div className="ml-auto text-ink-muted">{isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</div>
              </div>
            </button>

            {isOpen && (
              <div className="border-t border-ink-border overflow-x-auto">
                <table className="w-full text-[13px] min-w-[760px]">
                  <thead className="bg-gray-50">
                    <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                      <th className="px-5 py-2.5 w-[130px]">Date</th>
                      <th className="px-5 py-2.5">Work completed</th>
                      <th className="px-5 py-2.5 w-[80px]">Hours</th>
                      <th className="px-5 py-2.5 w-[150px]">Progress</th>
                      <th className="px-5 py-2.5 w-[110px]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-border">
                    {w.entries.map((r) => (
                      <tr key={r.id} className="align-top">
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-medium text-ink">{fmtDay(r.createdAt)}</div>
                          <div className="text-[11px] text-ink-muted">{fmtTime(r.createdAt)}</div>
                        </td>
                        <td className="px-5 py-3 text-ink whitespace-pre-wrap break-words">{r.workCompleted || <span className="text-ink-muted">—</span>}</td>
                        <td className="px-5 py-3 font-medium text-ink">{r.timeSpent ? `${r.timeSpent}h` : '-'}</td>
                        <td className="px-5 py-3"><ProgressBar value={r.progress || 0} /></td>
                        <td className="px-5 py-3"><StatusBadge r={r} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MiniStat({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-gray-50 border border-ink-border px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
        <Icon className="w-3.5 h-3.5" /> {label}
      </div>
      <div className="text-[16px] font-bold text-ink mt-0.5">{value}</div>
    </div>
  );
}
