import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, getDaysInMonth, startOfMonth, endOfMonth, isSunday, isAfter, isBefore, setHours, setMinutes } from 'date-fns';
import { X, Calendar as CalIcon, User, Coffee, Clock, CalendarX, LogIn, LogOut, CheckCircle2 } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';

const MODES = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

const formatIST = (dateStr: string) => {
  if (!dateStr) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true
  }).format(new Date(dateStr));
};

export default function AttendancePage() {
  const [mode, setMode] = useState('daily');
  const [dateStr, setDateStr] = useState(new Date().toISOString().split('T')[0]);
  const [selectedUser, setSelectedUser] = useState<{ id: string; name: string; date: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', mode, dateStr],
    queryFn: async () => {
      const res = await api.get('/attendance', { params: { mode, date: dateStr } });
      return res.data;
    },
  });

  const { data: userLogs, isLoading: loadingLogs } = useQuery({
    queryKey: ['attendance-user', selectedUser?.id, selectedUser?.date],
    queryFn: async () => {
      if (!selectedUser) return null;
      const res = await api.get(`/attendance/user/${selectedUser.id}`, { params: { date: selectedUser.date } });
      return res.data.data;
    },
    enabled: !!selectedUser,
  });

  // Calculate Working Days in Month
  const workingDaysInMonth = useMemo(() => {
    if (mode !== 'monthly') return 0;
    const target = new Date(dateStr);
    const days = getDaysInMonth(target);
    let count = 0;
    for (let i = 1; i <= days; i++) {
      if (!isSunday(new Date(target.getFullYear(), target.getMonth(), i))) count++;
    }
    return count;
  }, [mode, dateStr]);

  const processedMonthlyData = useMemo(() => {
    if (mode !== 'monthly' || !data?.data) return [];
    
    return data.data.map((row: any) => {
      let lateLogins = 0;
      let earlyLogouts = 0;
      let absentDays = workingDaysInMonth - (row.daysPresent || 0);
      if (absentDays < 0) absentDays = 0;

      row.allSessions.forEach((s: any) => {
        const checkInDate = new Date(s.checkIn);
        // Late if after 10:00 AM
        const lateThreshold = setMinutes(setHours(checkInDate, 10), 0);
        if (isAfter(checkInDate, lateThreshold)) lateLogins++;

        if (s.checkOut) {
          const checkOutDate = new Date(s.checkOut);
          // Early if before 06:30 PM
          const earlyThreshold = setMinutes(setHours(checkOutDate, 18), 30);
          if (isBefore(checkOutDate, earlyThreshold)) earlyLogouts++;
        }
      });

      return { ...row, lateLogins, earlyLogouts, absentDays };
    });
  }, [data, mode, workingDaysInMonth]);

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Attendance</h1>
          <p className="text-[13.5px] text-ink-muted mt-0.5">Track employee check-ins, check-outs, and working hours</p>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className="h-10 px-3 border border-ink-border rounded-md text-[13.5px] bg-white focus:outline-none focus:border-brand"
          />
        </div>
      </div>

      <div className="bg-white border border-ink-border rounded-xl p-2 shadow-sm inline-flex flex-wrap gap-1">
        <span className="px-3 py-2 text-[13.5px] text-ink-muted font-medium">Report Mode:</span>
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={cn(
              'px-4 py-2 rounded-lg text-[13.5px] font-medium transition-colors',
              mode === m.id ? 'bg-brand text-white shadow-sm' : 'text-ink hover:bg-ink-bg'
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-ink-border rounded-xl shadow-sm overflow-hidden">
        {isLoading && <div className="p-12 text-center text-ink-muted text-sm">Loading attendance data...</div>}

        {!isLoading && data?.data?.length === 0 && (
          <div className="p-16 text-center text-ink-muted text-sm">
            <CalIcon className="w-8 h-8 mx-auto mb-3 opacity-30" />
            No records found for this period.
          </div>
        )}

        {!isLoading && data?.data?.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#f8f9fa] text-[11.5px] uppercase tracking-wider text-ink-muted font-semibold border-b border-ink-border">
                <tr>
                  <th className="text-left px-5 py-3">Employee</th>
                  {mode === 'daily' ? (
                    <>
                      <th className="text-left px-5 py-3">Date</th>
                      <th className="text-left px-5 py-3">First Login</th>
                      <th className="text-left px-5 py-3">Last Logout</th>
                      <th className="text-left px-5 py-3">Break Times</th>
                      <th className="text-left px-5 py-3">Total Break</th>
                      <th className="text-left px-5 py-3">Total Hours</th>
                    </>
                  ) : mode === 'monthly' ? (
                    <>
                      <th className="text-left px-5 py-3">Days Present</th>
                      <th className="text-left px-5 py-3">Absent Days</th>
                      <th className="text-left px-5 py-3">Late Logins</th>
                      <th className="text-left px-5 py-3">Early Logouts</th>
                      <th className="text-left px-5 py-3">Total Hours</th>
                      <th className="text-right px-5 py-3">Action</th>
                    </>
                  ) : (
                    <>
                      <th className="text-left px-5 py-3">Days Worked</th>
                      <th className="text-left px-5 py-3">Total Hours</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {(mode === 'monthly' ? processedMonthlyData : data.data).map((row: any, i: number) => (
                  <tr key={row.id || i} className="border-b border-ink-border last:border-0 hover:bg-brand-light/10 transition-colors">
                    <td className="px-5 py-3 align-top">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-brand-light text-brand flex items-center justify-center font-bold text-[12px]">
                          {row.user?.name?.charAt(0) || 'U'}
                        </div>
                        <div>
                          <p className="font-semibold text-ink">{row.user?.name}</p>
                          <p className="text-[11.5px] text-ink-muted uppercase mt-0.5">{row.user?.role?.name || row.user?.role}</p>
                        </div>
                      </div>
                    </td>

                    {mode === 'daily' ? (
                      <>
                        <td className="px-5 py-3 text-ink-muted align-top">{row.firstLogin ? format(new Date(row.firstLogin), 'dd/MM/yyyy') : '—'}</td>
                        <td className="px-5 py-3 text-green-600 font-medium align-top">{row.firstLogin ? formatIST(row.firstLogin) : '—'}</td>
                        <td className="px-5 py-3 text-red-500 font-medium align-top">
                          {row.lastLogout ? formatIST(row.lastLogout) : <span className="text-ink-muted text-[12px] bg-green-50 text-green-700 border border-green-200 px-2 py-0.5 rounded">Active</span>}
                        </td>
                        <td className="px-5 py-3 align-top">
                          {row.breaks && row.breaks.length > 0 ? (
                            <div className="flex flex-col gap-1.5">
                              {row.breaks.map((b: any, idx: number) => (
                                <span key={idx} className="text-[11.5px] font-medium text-amber-700 bg-amber-50 px-2 py-1 rounded-md border border-amber-200 inline-flex items-center gap-1.5 w-fit">
                                  <Coffee className="w-3 h-3" /> {formatIST(b.start)} - {formatIST(b.end)}
                                </span>
                              ))}
                            </div>
                          ) : <span className="text-ink-muted">—</span>}
                        </td>
                        <td className="px-5 py-3 text-amber-700 font-medium align-top">{row.totalBreakHours > 0 ? `${row.totalBreakHours} hrs` : '—'}</td>
                        <td className="px-5 py-3 text-brand font-medium align-top">{row.totalHours > 0 ? `${row.totalHours.toFixed(1)} hrs` : '—'}</td>
                      </>
                    ) : mode === 'monthly' ? (
                      <>
                        <td className="px-5 py-3 align-top font-medium text-ink">{row.daysPresent} / {workingDaysInMonth}</td>
                        <td className="px-5 py-3 align-top">
                          <span className={cn('px-2 py-0.5 rounded text-[12px] font-medium', row.absentDays > 0 ? 'bg-red-50 text-red-600 border border-red-100' : 'text-gray-400')}>
                            {row.absentDays} days
                          </span>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <span className={cn('px-2 py-0.5 rounded text-[12px] font-medium', row.lateLogins > 0 ? 'bg-amber-100 text-amber-700' : 'text-gray-400')}>
                            {row.lateLogins} late
                          </span>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <span className={cn('px-2 py-0.5 rounded text-[12px] font-medium', row.earlyLogouts > 0 ? 'bg-orange-100 text-orange-700' : 'text-gray-400')}>
                            {row.earlyLogouts} early
                          </span>
                        </td>
                        <td className="px-5 py-3 text-brand font-medium align-top">{row.totalHours} hrs</td>
                        <td className="px-5 py-3 align-top text-right">
                          <button 
                            onClick={() => setSelectedUser({ id: row.userId, name: row.user?.name, date: dateStr })}
                            className="text-[12px] font-medium text-brand hover:underline inline-flex items-center gap-1"
                          >
                            View Month <Clock className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-5 py-3 text-ink align-top">{row.daysPresent} days</td>
                        <td className="px-5 py-3 text-brand font-medium align-top">{row.totalHours} hrs</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* DETAILED MODAL FOR MONTHLY VIEW */}
      {selectedUser && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={() => setSelectedUser(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-ink-border flex items-center justify-between bg-ink-bg/50">
              <div>
                <h3 className="text-[16px] font-bold text-ink flex items-center gap-2">
                  <User className="w-4 h-4 text-brand" /> {selectedUser.name} — Monthly Breakdown
                </h3>
                <p className="text-[12px] text-ink-muted mt-0.5">{format(new Date(selectedUser.date), 'MMMM yyyy')}</p>
              </div>
              <button onClick={() => setSelectedUser(null)} className="p-1.5 hover:bg-white rounded-md text-ink-muted transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">
              {loadingLogs && <p className="text-center text-sm text-ink-muted py-8">Loading details...</p>}
              
              {!loadingLogs && (
                <table className="w-full text-sm min-w-[600px]">
                  <thead className="bg-gray-50 border-b border-ink-border">
                    <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">First Login</th>
                      <th className="px-4 py-3">Last Logout</th>
                      <th className="px-4 py-3">Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-border">
                    {/* Generate all days in the month and match with logs */}
                    {Array.from({ length: getDaysInMonth(new Date(selectedUser.date)) }).map((_, i) => {
                      const d = new Date(selectedUser.date);
                      d.setDate(i + 1);
                      const dateString = d.toISOString().split('T')[0];
                      
                      if (isSunday(d)) {
                        return (
                          <tr key={dateString} className="bg-gray-50/50">
                            <td className="px-4 py-2.5 text-ink-muted">{format(d, 'dd MMM')}</td>
                            <td className="px-4 py-2.5 text-ink-muted text-xs italic">Sunday (Holiday)</td>
                            <td className="px-4 py-2.5">—</td>
                            <td className="px-4 py-2.5">—</td>
                            <td className="px-4 py-2.5">—</td>
                          </tr>
                        );
                      }

                      const dayLog = userLogs?.find((l: any) => new Date(l.checkIn).toISOString().split('T')[0] === dateString);

                      if (!dayLog) {
                        return (
                          <tr key={dateString}>
                            <td className="px-4 py-2.5 text-ink">{format(d, 'dd MMM')}</td>
                            <td className="px-4 py-2.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">
                                <CalendarX className="w-3 h-3" /> Absent
                              </span>
                            </td>
                            <td className="px-4 py-2.5">—</td>
                            <td className="px-4 py-2.5">—</td>
                            <td className="px-4 py-2.5">—</td>
                          </tr>
                        );
                      }

                      // Determine Late/Early
                      const checkInDate = new Date(dayLog.checkIn);
                      const isLate = isAfter(checkInDate, setMinutes(setHours(checkInDate, 10), 0));
                      const checkOutDate = dayLog.checkOut ? new Date(dayLog.checkOut) : null;
                      const isEarly = checkOutDate ? isBefore(checkOutDate, setMinutes(setHours(checkOutDate, 18), 30)) : false;

                      return (
                        <tr key={dateString} className="hover:bg-gray-50">
                          <td className="px-4 py-2.5 text-ink font-medium">{format(d, 'dd MMM')}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex gap-1 flex-wrap">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-100">
                                <CheckCircle2 className="w-3 h-3" /> Present
                              </span>
                              {isLate && <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded font-bold">LATE</span>}
                              {isEarly && <span className="text-[10px] text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded font-bold">EARLY</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-green-600 font-medium flex items-center gap-1"><LogIn className="w-3.5 h-3.5"/> {formatIST(dayLog.checkIn)}</td>
                          <td className="px-4 py-2.5 text-red-500 font-medium">
                            {dayLog.checkOut ? <span className="flex items-center gap-1"><LogOut className="w-3.5 h-3.5"/> {formatIST(dayLog.checkOut)}</span> : <span className="text-[11px] bg-gray-100 text-gray-500 px-2 rounded-full py-0.5">Active</span>}
                          </td>
                          <td className="px-4 py-2.5 text-brand font-medium">{dayLog.totalHours ? `${dayLog.totalHours.toFixed(1)}h` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
