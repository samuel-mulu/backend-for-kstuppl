export type Punch = 'CHECK_IN' | 'BREAK_START' | 'BREAK_END' | 'CHECK_OUT';
export type ClockState = 'OUT' | 'IN' | 'BREAK';
export type DayStatus = 'IN' | 'BREAK' | 'OUT' | 'NOT_IN' | 'ABSENT' | 'OFF';

export const PUNCHES: Punch[] = ['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT'];
export const PUNCH_LABEL: Record<Punch, string> = { CHECK_IN: 'Check in', BREAK_START: 'Start break', BREAK_END: 'End break', CHECK_OUT: 'Check out' };
/** The same punch as a past event, for timelines. */
export const PUNCH_DONE: Record<Punch, string> = { CHECK_IN: 'Checked in', BREAK_START: 'Break started', BREAK_END: 'Break ended', CHECK_OUT: 'Checked out' };
export const STATE_LABEL: Record<ClockState, string> = { OUT: 'Not checked in', IN: 'Checked in', BREAK: 'On a break' };
export const DAY_LABEL: Record<DayStatus, string> = { IN: 'In', BREAK: 'On break', OUT: 'Out', NOT_IN: 'Not in yet', ABSENT: 'Absent', OFF: 'Not expected' };
export const DAY_TONE = { IN: 'success', BREAK: 'gold', OUT: 'neutral', NOT_IN: 'warning', ABSENT: 'danger', OFF: 'neutral' } as const;

export interface DaySummary {
  date: string;
  status: DayStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  noCheckOut: boolean;
  manual: boolean;
  expected: { start: string; end: string; source: 'BRANCH' | 'CLASSES' } | null;
}

export interface DayRow extends DaySummary {
  user: { id: string; name: string };
  branch: { id: string; name: string } | null;
}

export interface MyClock {
  date: string;
  state: ClockState;
  next: Punch[];
  entries: { id: string; kind: Punch; at: string; source: 'SELF' | 'MANUAL'; branch: { id: string; name: string } }[];
  today: DaySummary | null;
  branch: { id: string; name: string } | null;
  branches: { id: string; name: string }[];
  suggestedBranchId: string | null;
  branchFixed: boolean;
  days: DayRow[];
  from: string;
  to: string;
}

export interface Board {
  date: string;
  rows: DayRow[];
  counts: { in: number; onBreak: number; out: number; notIn: number; absent: number; late: number };
}

export interface PersonTotal {
  user: { id: string; name: string };
  daysWorked: number;
  expectedDays: number;
  workedMinutes: number;
  lateDays: number;
  lateMinutes: number;
  earlyDays: number;
  absentDays: number;
  noCheckOutDays: number;
}

export interface Report {
  from: string;
  to: string;
  days: DayRow[];
  people: PersonTotal[];
}

export interface Entry {
  id: string;
  userId: string;
  branchId: string;
  kind: Punch;
  at: string;
  source: 'SELF' | 'MANUAL';
  ipAddress: string | null;
  userAgent: string | null;
  reason: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  branch: { id: string; name: string };
  recordedBy: string | null;
  voidedBy: string | null;
}

export interface DayDetail {
  user: { id: string; name: string };
  date: string;
  canCorrect: boolean;
  summary: DayRow | null;
  entries: Entry[];
}

/** Cached data that shows staff times, refreshed after any change. */
export const TIMECLOCK_KEYS = ['my-time-clock', 'staff-board', 'staff-report', 'staff-day'];

const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Office clock time of a moment, such as 08:30. */
export const clock = (iso: string | null | undefined) => (iso ? clockFormat.format(new Date(iso)) : '—');
/** 7 h 05 min, or 45 min. */
export function duration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const m = minutes % 60;
  return `${Math.floor(minutes / 60)} h${m ? ` ${String(m).padStart(2, '0')} min` : ''}`;
}

/** Short notes about a day: late, left early, no check-out, corrected. */
export function dayNotes(d: DaySummary) {
  return [d.lateMinutes > 0 && (d.firstIn ? `${duration(d.lateMinutes)} late` : `${duration(d.lateMinutes)} overdue`), d.earlyMinutes > 0 && `left ${duration(d.earlyMinutes)} early`, d.noCheckOut && 'no check-out', d.manual && 'corrected'].filter(Boolean) as string[];
}

export const expectedText = (d: DaySummary) => (d.expected ? `${d.expected.start}–${d.expected.end}${d.expected.source === 'CLASSES' ? ' (classes)' : ''}` : 'Not expected');
