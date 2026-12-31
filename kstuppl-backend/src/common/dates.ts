import { z } from 'zod';

/**
 * Calendar dates (due dates, payment dates) without a time. They are written YYYY-MM-DD, stored in
 * PostgreSQL `date` columns and compared as text; "today" is always today in Ethiopia.
 */
export const OFFICE_TIME_ZONE = 'Africa/Addis_Ababa';

const isoInOffice = new Intl.DateTimeFormat('en-CA', { timeZone: OFFICE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = (now = new Date()) => isoInOffice.format(now);
export const officeHour = (now = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: OFFICE_TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(now));

export const toDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(iso: string, days: number) {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86400_000);

/** Same day `months` later; the 31st becomes the last day of shorter months. */
export function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return toIso(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))));
}

/** The moment an office day starts, for filtering timestamps by calendar date (Ethiopia is UTC+3 all year). */
export const startOfOfficeDay = (iso: string) => new Date(`${iso}T00:00:00.000+03:00`);

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date such as 2026-01-31')
  .refine((v) => !Number.isNaN(toDate(v).getTime()) && toIso(toDate(v)) === v && v >= '1900-01-01' && v < '2200-01-01', 'This date does not exist');
export const pastOrToday = dateSchema.refine((v) => v <= today(), 'This date is in the future');
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month such as 2026-01');

/** A clock time such as 08:30, as used by timetables and office hours. */
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 08:30');
/** The moment a clock time is reached on an office day (Ethiopia is UTC+3 all year). */
export const atOffice = (iso: string, time: string) => new Date(`${iso}T${time}:00.000+03:00`);
const clockInOffice = new Intl.DateTimeFormat('en-GB', { timeZone: OFFICE_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The office clock time of a moment, such as 08:30. */
export const officeClock = (at: Date) => clockInOffice.format(at);
