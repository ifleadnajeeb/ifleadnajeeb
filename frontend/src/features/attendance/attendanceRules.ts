/**
 * Office timings used by the Attendance page (India time, whatever the viewer's timezone).
 * Late login = minutes after OFFICE_START. Break late = minutes back after a break ends.
 */
export const OFFICE_START = 10 * 60; // 10:00 am
export const BREAKS = [
  { name: 'Lunch', start: 13 * 60, end: 14 * 60 }, // 1:00 – 2:00 pm
  { name: 'Tea', start: 16 * 60, end: 16 * 60 + 30 }, // 4:00 – 4:30 pm
];
/** A logout up to this many minutes before a break starts still counts as going on that break. */
const EARLY_LEAVE_WINDOW = 30;

const IST_OFFSET = 330; // minutes
/** Minutes since midnight in India time (seconds are dropped, so 10:04:59 is 4 min late). */
export function istMinutes(d: string | Date): number {
  const t = new Date(d).getTime();
  return Math.floor(((t / 60000 + IST_OFFSET) % 1440 + 1440) % 1440);
}

export function lateMinutes(firstLogin: string | Date | null | undefined): number {
  if (!firstLogin) return 0;
  return Math.max(0, istMinutes(firstLogin) - OFFICE_START);
}

export interface BreakLate { name: string; minutes: number; backAt: string }

/**
 * For each break, the latest return after the break's end time, from one day's sessions.
 * A gap counts for a break when the employee logged out between 30 min before the break and its end,
 * and logged back in after the end. 1:05 pm back from lunch = 5 min late.
 */
export function breakLates(daySessions: { checkIn: string; checkOut: string | null }[]): BreakLate[] {
  const s = [...daySessions].sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime());
  const out: BreakLate[] = [];
  for (const br of BREAKS) {
    let worst: BreakLate | null = null;
    for (let i = 0; i < s.length - 1; i++) {
      const off = s[i].checkOut;
      const back = s[i + 1].checkIn;
      if (!off || !back) continue;
      const offM = istMinutes(off);
      const backM = istMinutes(back);
      if (backM < offM) continue; // not the same day
      if (offM < br.start - EARLY_LEAVE_WINDOW || offM > br.end) continue;
      const late = backM - br.end;
      if (late > 0 && (!worst || late > worst.minutes)) worst = { name: br.name, minutes: late, backAt: back };
    }
    if (worst) out.push(worst);
  }
  return out;
}

export const sumLate = (list: BreakLate[]) => list.reduce((a, b) => a + b.minutes, 0);

/** 4 → "4 min", 75 → "1 h 15 min" */
export function fmtMinutes(m: number): string {
  if (!m) return '0 min';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
}
