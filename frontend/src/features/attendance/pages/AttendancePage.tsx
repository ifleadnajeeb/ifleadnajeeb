import { displayRole } from '@/features/users/services/users.service';
import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, getDaysInMonth, isSunday, isAfter, isBefore, setHours, setMinutes } from 'date-fns';
import { X, Calendar as CalIcon, User, Coffee, Clock, CalendarX, LogIn, LogOut, CheckCircle2, Download, FileText } from 'lucide-react';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';
import jsPDF from 'jspdf';
import { breakLates, fmtMinutes, lateMinutes, sumLate } from '../attendanceRules';
import autoTable from 'jspdf-autotable';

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
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [modalFilter, setModalFilter] = useState<'all' | 'late' | 'early' | 'absent' | 'breaklate'>('all');

  const { data, isLoading } = useQuery({
    queryKey: ['attendance', mode, dateStr],
    queryFn: async () => {
      const res = await api.get('/attendance', { params: { mode, date: dateStr } });
      return res.data;
    },
  });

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
      let lateMinutesTotal = 0;
      let breakLateMinutes = 0;
      let breakLateDays = 0;
      let absentDays = workingDaysInMonth - (row.daysPresent || 0);
      if (absentDays < 0) absentDays = 0;

      const dailyGroups: Record<string, any[]> = {};
      row.allSessions?.forEach((s: any) => {
        const d = format(new Date(s.checkIn), 'yyyy-MM-dd');
        if (!dailyGroups[d]) dailyGroups[d] = [];
        dailyGroups[d].push(s);
      });

      Object.values(dailyGroups).forEach((sessions) => {
        sessions.sort((a: any, b: any) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime());
        const firstLogin = new Date(sessions[0].checkIn);
        if (isAfter(firstLogin, setMinutes(setHours(firstLogin, 10), 0))) lateLogins++;
        lateMinutesTotal += lateMinutes(firstLogin);
        const bl = sumLate(breakLates(sessions));
        if (bl > 0) { breakLateMinutes += bl; breakLateDays++; }

        const closed = sessions.filter((s: any) => s.checkOut);
        if (closed.length > 0) {
          const lastLogout = new Date(closed[closed.length - 1].checkOut);
          if (isBefore(lastLogout, setMinutes(setHours(lastLogout, 18), 30))) earlyLogouts++;
        }
      });

      return { ...row, lateLogins, earlyLogouts, absentDays, lateMinutesTotal, breakLateMinutes, breakLateDays };
    });
  }, [data, mode, workingDaysInMonth]);

  const generateMonthlyBreakdown = (userRow: any, filterOverride?: 'all' | 'late' | 'early' | 'absent' | 'breaklate') => {
    if (!userRow) return [];
    const targetDate = new Date(dateStr);
    const daysInMonth = getDaysInMonth(targetDate);
    const breakdown = [];
    const activeFilter = filterOverride || modalFilter;

    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(targetDate.getFullYear(), targetDate.getMonth(), i);
      const dateString = format(d, 'yyyy-MM-dd'); 
      
      if (isSunday(d)) {
        breakdown.push({ date: d, status: 'HOLIDAY', log: null });
        continue;
      }

      const daySessions = userRow.allSessions?.filter((s: any) => 
        format(new Date(s.checkIn), 'yyyy-MM-dd') === dateString
      );

      if (!daySessions || daySessions.length === 0) {
        breakdown.push({ date: d, status: 'ABSENT', log: null });
      } else {
        daySessions.sort((a: any, b: any) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime());
        
        let totalBreakMinutes = 0;
        const breaks: string[] = [];
        for (let j = 0; j < daySessions.length - 1; j++) {
          const current = daySessions[j];
          const next = daySessions[j+1];
          if (current.checkOut && next.checkIn) {
            const gapMinutes = (new Date(next.checkIn).getTime() - new Date(current.checkOut).getTime()) / (1000 * 60);
            if (gapMinutes > 20) {
              breaks.push(`${formatIST(current.checkOut)} - ${formatIST(next.checkIn)}`);
              totalBreakMinutes += gapMinutes;
            }
          }
        }

        const firstLogin = daySessions[0].checkIn;
        const isLate = isAfter(new Date(firstLogin), setMinutes(setHours(new Date(firstLogin), 10), 0));
        
        const closedSessions = daySessions.filter((s:any) => s.checkOut);
        const lastLogout = closedSessions.length > 0 ? closedSessions[closedSessions.length - 1].checkOut : null;
        const isEarly = lastLogout ? isBefore(new Date(lastLogout), setMinutes(setHours(new Date(lastLogout), 18), 30)) : false;

        let dayHours = 0;
        if (lastLogout) {
            dayHours = (new Date(lastLogout).getTime() - new Date(firstLogin).getTime()) / (1000 * 60 * 60);
            dayHours -= (totalBreakMinutes / 60);
        }

        breakdown.push({ 
          date: d, 
          status: 'PRESENT', 
          log: { firstLogin, lastLogout, isLate, isEarly, breaks, totalHours: Math.max(0, dayHours), lateBy: lateMinutes(firstLogin), breakLate: breakLates(daySessions) } 
        });
      }
    }

    if (activeFilter === 'late') return breakdown.filter(r => r.log?.isLate);
    if (activeFilter === 'early') return breakdown.filter(r => r.log?.isEarly);
    if (activeFilter === 'absent') return breakdown.filter(r => r.status === 'ABSENT');
    if (activeFilter === 'breaklate') return breakdown.filter(r => r.log && r.log.breakLate.length > 0);
    return breakdown;
  };

  const breakLateText = (log: any) => log && log.breakLate.length ? log.breakLate.map((b: any) => `${b.name} +${b.minutes} min`).join(', ') : '—';
  const pdfRow = (row: any, holidayLabel: string) => [
    format(row.date, 'dd MMM'),
    row.status === 'HOLIDAY' ? holidayLabel : row.status === 'ABSENT' ? 'Absent' : 'Present',
    row.log ? formatIST(row.log.firstLogin) + (row.log.isLate ? ' (Late)' : '') : '—',
    row.log && row.log.lateBy ? fmtMinutes(row.log.lateBy) : '—',
    row.log && row.log.lastLogout ? formatIST(row.log.lastLogout) + (row.log.isEarly ? ' (Early)' : '') : row.log ? 'Active' : '—',
    row.log ? (row.log.breaks.length > 0 ? row.log.breaks.join(', ') : '—') : '—',
    breakLateText(row.log),
    row.log ? `${row.log.totalHours.toFixed(1)}h` : '—',
  ];

  // 👇 NEW: Generic function to download PDF for a specific user 👇
  const downloadUserPDF = (userRow: any, filter: 'all' | 'late' | 'early' | 'absent' | 'breaklate' = 'all') => {
    if (!userRow) return;
    const breakdown = generateMonthlyBreakdown(userRow, filter);
    const doc = new jsPDF();

    doc.setFontSize(20);
    doc.setTextColor(220, 38, 38); // Brand Red
    doc.text(`Attendance Report`, 14, 22);
    
    doc.setFontSize(14);
    doc.setTextColor(0);
    doc.text(`${userRow.user?.name} (${displayRole(userRow.user?.role)})`, 14, 32);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Month: ${format(new Date(dateStr), 'MMMM yyyy')}`, 14, 38);
    doc.text(`Filter: ${filter.toUpperCase()}`, 14, 44);
    
    // Add Summary Stats Box
    doc.setDrawColor(200);
    doc.setFillColor(250, 250, 250);
    doc.rect(14, 50, 182, 22, 'FD');
    doc.setTextColor(0);
    doc.setFontSize(10);
    doc.text(`Days Present: ${userRow.daysPresent} / ${workingDaysInMonth}`, 18, 58);
    doc.text(`Absent: ${userRow.absentDays}`, 75, 58);
    doc.text(`Late Logins: ${userRow.lateLogins}`, 120, 58);
    doc.text(`Early Logouts: ${userRow.earlyLogouts}`, 160, 58);
    doc.text(`Late by (total): ${fmtMinutes(userRow.lateMinutesTotal || 0)}`, 18, 66);
    doc.text(`Break late (total): ${fmtMinutes(userRow.breakLateMinutes || 0)} on ${userRow.breakLateDays || 0} days`, 75, 66);

    const tableData = breakdown.map(row => pdfRow(row, 'Sunday (Holiday)'));

    autoTable(doc, {
      startY: 77,
      head: [['Date', 'Status', 'First Login', 'Late By', 'Last Logout', 'Breaks', 'Break Late', 'Total Hours']],
      body: tableData,
      theme: 'grid',
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [220, 38, 38] },
      didDrawPage: (data: any) => {
        const str = 'Page ' + doc.getNumberOfPages();
        doc.setFontSize(8);
        doc.text(str, data.settings.margin.left, doc.internal.pageSize.height - 10);
      }
    });

    doc.save(`${userRow.user?.name}_Attendance_${filter}_${format(new Date(dateStr), 'MMM_yyyy')}.pdf`);
  };

  const downloadAllPDF = () => {
    if (!processedMonthlyData || processedMonthlyData.length === 0) return;
    const doc = new jsPDF();
    let currentY = 20;

    doc.setFontSize(22);
    doc.setTextColor(220, 38, 38);
    doc.text(`Full Attendance Report`, 14, currentY);
    currentY += 10;
    doc.setFontSize(14);
    doc.setTextColor(100);
    doc.text(`Month: ${format(new Date(dateStr), 'MMMM yyyy')}`, 14, currentY);
    doc.text(`Total Employees: ${processedMonthlyData.length}`, 14, currentY + 8);
    currentY += 20;

    processedMonthlyData.forEach((userRow: any, index: number) => {
      const breakdown = generateMonthlyBreakdown(userRow, 'all');
      
      if (currentY > 240) {
        doc.addPage();
        currentY = 20;
      }

      doc.setFontSize(14);
      doc.setTextColor(0);
      doc.text(`${index + 1}. ${userRow.user?.name} (${displayRole(userRow.user?.role)})`, 14, currentY);
      
      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text(`Present: ${userRow.daysPresent} | Absent: ${userRow.absentDays} | Late: ${userRow.lateLogins} (${fmtMinutes(userRow.lateMinutesTotal || 0)}) | Early: ${userRow.earlyLogouts} | Break late: ${fmtMinutes(userRow.breakLateMinutes || 0)}`, 14, currentY + 6);
      
      currentY += 10;

      const tableData = breakdown.map((row: any) => pdfRow(row, 'Sunday'));

      autoTable(doc, {
        startY: currentY,
        head: [['Date', 'Status', 'First Login', 'Late By', 'Last Logout', 'Breaks', 'Break Late', 'Hours']],
        body: tableData,
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [40, 40, 40] },
        margin: { left: 14, right: 14 },
      });

      currentY = (doc as any).lastAutoTable.finalY + 15;
    });

    doc.save(`All_Attendance_${format(new Date(dateStr), 'MMM_yyyy')}.pdf`);
  };

  const openModal = (row: any, filter: 'all' | 'late' | 'early' | 'absent' | 'breaklate') => {
    setSelectedUser(row);
    setModalFilter(filter);
  };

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
          {mode === 'monthly' && (
            <button 
              onClick={downloadAllPDF}
              className="h-10 px-4 rounded-md bg-brand text-white text-[13.5px] font-medium flex items-center gap-2 hover:bg-brand-hover transition-colors shadow-sm"
            >
              <FileText className="w-4 h-4" /> Download All Report
            </button>
          )}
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
                      <th className="text-left px-5 py-3">Late By</th>
                      <th className="text-left px-5 py-3">Last Logout</th>
                      <th className="text-left px-5 py-3">Break Times</th>
                      <th className="text-left px-5 py-3">Break Late</th>
                      <th className="text-left px-5 py-3">Total Break</th>
                      <th className="text-left px-5 py-3">Total Hours</th>
                    </>
                  ) : mode === 'monthly' ? (
                    <>
                      <th className="text-left px-5 py-3">Days Present</th>
                      <th className="text-left px-5 py-3">Absent Days</th>
                      <th className="text-left px-5 py-3">Late Logins</th>
                      <th className="text-left px-5 py-3">Late By</th>
                      <th className="text-left px-5 py-3">Early Logouts</th>
                      <th className="text-left px-5 py-3">Break Late</th>
                      <th className="text-left px-5 py-3">Total Hours</th>
                      <th className="text-right px-5 py-3">Actions</th>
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
                          <p className="text-[11.5px] text-ink-muted uppercase mt-0.5">{displayRole(row.user?.role)}</p>
                        </div>
                      </div>
                    </td>

                    {mode === 'daily' ? (
                      <>
                        <td className="px-5 py-3 text-ink-muted align-top">{row.firstLogin ? format(new Date(row.firstLogin), 'dd/MM/yyyy') : '—'}</td>
                        <td className="px-5 py-3 text-green-600 font-medium align-top">{row.firstLogin ? formatIST(row.firstLogin) : '—'}</td>
                        <td className="px-5 py-3 align-top">
                          {lateMinutes(row.firstLogin) > 0
                            ? <span className="px-2 py-0.5 rounded text-[12px] font-medium bg-amber-100 text-amber-700 whitespace-nowrap">{fmtMinutes(lateMinutes(row.firstLogin))} late</span>
                            : <span className="text-[12px] text-green-700">On time</span>}
                        </td>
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
                        <td className="px-5 py-3 align-top">
                          {(() => {
                            const bl = breakLates(row.allSessions || []);
                            return bl.length ? (
                              <div className="flex flex-col gap-1">
                                {bl.map((b) => <span key={b.name} className="text-[11.5px] font-medium text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-100 w-fit whitespace-nowrap">{b.name} +{fmtMinutes(b.minutes)}</span>)}
                              </div>
                            ) : <span className="text-ink-muted">—</span>;
                          })()}
                        </td>
                        <td className="px-5 py-3 text-amber-700 font-medium align-top">{row.totalBreakHours > 0 ? `${row.totalBreakHours} hrs` : '—'}</td>
                        <td className="px-5 py-3 text-brand font-medium align-top">{row.totalHours > 0 ? `${row.totalHours.toFixed(1)} hrs` : '—'}</td>
                      </>
                    ) : mode === 'monthly' ? (
                      <>
                        <td className="px-5 py-3 align-top font-medium text-ink">{row.daysPresent} / {workingDaysInMonth}</td>
                        <td className="px-5 py-3 align-top">
                          <button onClick={() => openModal(row, 'absent')} className={cn('px-2 py-0.5 rounded text-[12px] font-medium hover:underline cursor-pointer', row.absentDays > 0 ? 'bg-red-50 text-red-600 border border-red-100' : 'text-gray-400')}>
                            {row.absentDays} days
                          </button>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <button onClick={() => openModal(row, 'late')} className={cn('px-2 py-0.5 rounded text-[12px] font-medium hover:underline cursor-pointer', row.lateLogins > 0 ? 'bg-amber-100 text-amber-700' : 'text-gray-400')}>
                            {row.lateLogins} late
                          </button>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <button onClick={() => openModal(row, 'late')} className={cn('px-2 py-0.5 rounded text-[12px] font-medium hover:underline cursor-pointer whitespace-nowrap', row.lateMinutesTotal > 0 ? 'bg-amber-100 text-amber-700' : 'text-gray-400')}>
                            {fmtMinutes(row.lateMinutesTotal || 0)}
                          </button>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <button onClick={() => openModal(row, 'early')} className={cn('px-2 py-0.5 rounded text-[12px] font-medium hover:underline cursor-pointer', row.earlyLogouts > 0 ? 'bg-orange-100 text-orange-700' : 'text-gray-400')}>
                            {row.earlyLogouts} early
                          </button>
                        </td>
                        <td className="px-5 py-3 align-top">
                          <button onClick={() => openModal(row, 'breaklate')} className={cn('px-2 py-0.5 rounded text-[12px] font-medium hover:underline cursor-pointer whitespace-nowrap', row.breakLateMinutes > 0 ? 'bg-red-50 text-red-600 border border-red-100' : 'text-gray-400')}>
                            {fmtMinutes(row.breakLateMinutes || 0)}
                          </button>
                          {row.breakLateDays > 0 && <div className="text-[11px] text-ink-muted mt-0.5">on {row.breakLateDays} {row.breakLateDays === 1 ? 'day' : 'days'}</div>}
                        </td>
                        <td className="px-5 py-3 text-brand font-medium align-top">{row.totalHours} hrs</td>
                        
                        {/* 👇 NEW: Download button directly in the table 👇 */}
                        <td className="px-5 py-3 align-top text-right">
                          <button 
                            onClick={() => downloadUserPDF(row, 'all')}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-gray-50 text-ink text-[12px] font-medium border border-ink-border rounded-md hover:bg-gray-100 transition-colors"
                            title="Download Full Report"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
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

      {selectedUser && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => setSelectedUser(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-ink-border flex items-center justify-between bg-ink-bg/50">
              <div>
                <h3 className="text-[18px] font-bold text-ink flex items-center gap-2">
                  <User className="w-5 h-5 text-brand" /> {selectedUser.user?.name} — {modalFilter === 'all' ? 'Full Report' : modalFilter === 'breaklate' ? 'BREAK LATE Report' : `${modalFilter.toUpperCase()} Report`}
                </h3>
                <p className="text-[13px] text-ink-muted mt-0.5">{format(new Date(dateStr), 'MMMM yyyy')} · Office 10:00 am · Lunch 1–2 pm · Tea 4–4:30 pm</p>
              </div>
              <div className="flex items-center gap-3">
                <button onClick={() => downloadUserPDF(selectedUser, modalFilter)} className="flex items-center gap-2 px-4 py-2 bg-brand text-white text-[13px] font-medium rounded-md hover:bg-brand-hover transition-colors">
                  <Download className="w-4 h-4" /> Download PDF
                </button>
                <button onClick={() => setSelectedUser(null)} className="p-2 hover:bg-white rounded-md text-ink-muted transition-colors border border-transparent hover:border-ink-border">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-0 overflow-y-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead className="bg-gray-50 border-b border-ink-border sticky top-0 z-10">
                  <tr className="text-left text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">First Login</th>
                    <th className="px-5 py-3">Late By</th>
                    <th className="px-5 py-3">Last Logout</th>
                    <th className="px-5 py-3">Break Times</th>
                    <th className="px-5 py-3">Break Late</th>
                    <th className="px-5 py-3">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-border">
                  {generateMonthlyBreakdown(selectedUser).map((row: any, idx: number) => (
                    <tr key={idx} className={cn("hover:bg-gray-50 transition-colors", row.status === 'HOLIDAY' ? 'bg-gray-50/50' : '')}>
                      <td className="px-5 py-3 text-ink font-medium">{format(row.date, 'dd MMM')}</td>
                      
                      <td className="px-5 py-3">
                        {row.status === 'HOLIDAY' ? (
                          <span className="text-[12px] text-gray-500 italic">Sunday</span>
                        ) : row.status === 'ABSENT' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">
                            <CalendarX className="w-3 h-3" /> Absent
                          </span>
                        ) : (
                          <div className="flex gap-1 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-100">
                              <CheckCircle2 className="w-3 h-3" /> Present
                            </span>
                            {row.log.isLate && <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded font-bold">LATE</span>}
                            {row.log.isEarly && <span className="text-[10px] text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded font-bold">EARLY</span>}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-3">
                        {row.log ? (
                          <span className="text-green-600 font-medium flex items-center gap-1">
                            <LogIn className="w-3.5 h-3.5"/> {formatIST(row.log.firstLogin)}
                          </span>
                        ) : '—'}
                      </td>

                      <td className="px-5 py-3">
                        {row.log && row.log.lateBy > 0 ? <span className="text-[12px] font-medium text-amber-700 whitespace-nowrap">{fmtMinutes(row.log.lateBy)}</span> : row.log ? <span className="text-[12px] text-green-700">On time</span> : '—'}
                      </td>

                      <td className="px-5 py-3">
                        {row.log ? (
                          row.log.lastLogout ? (
                            <span className="text-red-500 font-medium flex items-center gap-1">
                              <LogOut className="w-3.5 h-3.5"/> {formatIST(row.log.lastLogout)}
                            </span>
                          ) : (
                            <span className="text-[11px] bg-green-50 text-green-700 border border-green-200 px-2 py-0.5 rounded font-medium">Active</span>
                          )
                        ) : '—'}
                      </td>

                      <td className="px-5 py-3">
                        {row.log && row.log.breaks.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {row.log.breaks.map((b: string, i: number) => (
                              <span key={i} className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 w-fit">
                                {b}
                              </span>
                            ))}
                          </div>
                        ) : '—'}
                      </td>

                      <td className="px-5 py-3">
                        {row.log && row.log.breakLate.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {row.log.breakLate.map((b: any) => (
                              <span key={b.name} className="text-[11px] font-medium text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-100 w-fit whitespace-nowrap">
                                {b.name} +{fmtMinutes(b.minutes)} <span className="text-red-500/80">(back {formatIST(b.backAt)})</span>
                              </span>
                            ))}
                          </div>
                        ) : '—'}
                      </td>

                      <td className="px-5 py-3 text-brand font-medium">
                        {row.log ? `${row.log.totalHours.toFixed(1)}h` : '—'}
                      </td>
                    </tr>
                  ))}
                  {generateMonthlyBreakdown(selectedUser).length === 0 && (
                     <tr>
                        <td colSpan={8} className="px-5 py-10 text-center text-ink-muted">No records found for this filter.</td>
                     </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}