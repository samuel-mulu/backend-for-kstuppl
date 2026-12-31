import type { PunchSource, Role, TimePunch } from '@prisma/client';
import { db, lockKey } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, can, type AuthUser } from '../../common/auth.js';
import { badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { addDays, atOffice, daysBetween, officeClock, toDate, toIso, today } from '../../common/dates.js';
import { publish } from '../realtime/bus.js';
import { notify } from '../engagement/notifications.service.js';
import { occurrences, weekdayOf } from '../classes/classes.service.js';

/**
 * Staff time clock. Staff punch in, take breaks and punch out from their own device; the server
 * records the time, IP address and browser. The day's summary (first in, last out, breaks, worked
 * time, late arrival, early leave, absence) is always worked out from the punches, never stored.
 *
 * What a person is expected to work comes from data that already exists: office staff with a home
 * branch follow its working days and hours; teachers are expected for their in-person classes.
 * Mistakes are fixed by attendance staff, who void a punch or add one with a reason; nothing is
 * overwritten, every correction is audited, and nobody corrects their own times.
 */

type Who = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;

/** Roles that use the time clock. */
export const CLOCK_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR', 'INSTRUCTOR'];
/** Roles that follow their branch's office hours (when they have a home branch). */
const OFFICE_ROLES: Role[] = ['ADMIN', 'REGISTRAR'];
/** How many days one report or history may cover. */
const MAX_DAYS = 366;

// ─── Punch order ───

export type ClockState = 'OUT' | 'IN' | 'BREAK';
const ALLOWED: Record<ClockState, TimePunch[]> = { OUT: ['CHECK_IN'], IN: ['BREAK_START', 'CHECK_OUT'], BREAK: ['BREAK_END', 'CHECK_OUT'] };
const AFTER: Record<TimePunch, ClockState> = { CHECK_IN: 'IN', BREAK_START: 'BREAK', BREAK_END: 'IN', CHECK_OUT: 'OUT' };
export const PUNCH_LABEL: Record<TimePunch, string> = { CHECK_IN: 'Check in', BREAK_START: 'Break start', BREAK_END: 'Break end', CHECK_OUT: 'Check out' };

/** The state after these punches, and the index of the first punch that breaks the order. */
export function walk(kinds: TimePunch[]): { state: ClockState; bad: number | null } {
  let state: ClockState = 'OUT';
  for (let i = 0; i < kinds.length; i++) {
    if (!ALLOWED[state].includes(kinds[i])) return { state, bad: i };
    state = AFTER[kinds[i]];
  }
  return { state, bad: null };
}

export const nextSteps = (state: ClockState) => ALLOWED[state];

function refusal(state: ClockState, kind: TimePunch) {
  if (state === 'OUT') return 'Check in first';
  if (kind === 'CHECK_IN') return 'You are already checked in';
  if (kind === 'BREAK_START') return 'You are already on a break';
  if (kind === 'BREAK_END') return 'You are not on a break';
  return 'This step is not allowed now';
}

interface Punch {
  kind: TimePunch;
  at: Date;
  source?: PunchSource;
}

const byTime = <T extends { at: Date }>(a: T, b: T) => a.at.getTime() - b.at.getTime();

/** Refuses a corrected day whose punches would be out of order, naming the punch that is wrong. */
function assertOrder(punches: Punch[]) {
  const sorted = [...punches].sort(byTime);
  const { bad } = walk(sorted.map((p) => p.kind));
  if (bad === null) return;
  const p = sorted[bad];
  const before = sorted[bad - 1];
  throw badRequest(`${PUNCH_LABEL[p.kind]} at ${officeClock(p.at)} cannot come after ${before ? `${PUNCH_LABEL[before.kind].toLowerCase()} at ${officeClock(before.at)}` : 'the start of the day'}. The order is: check in, breaks, check out.`);
}

// ─── Daily summary ───

/** The hours someone is expected to work on one day. */
export interface Expected {
  start: string;
  end: string;
  branchId: string;
  /** Office staff follow their branch's hours; teachers their in-person classes. */
  source: 'BRANCH' | 'CLASSES';
  grace: number;
}

export type DayStatus = 'IN' | 'BREAK' | 'OUT' | 'NOT_IN' | 'ABSENT' | 'OFF';

export interface DaySummary {
  date: string;
  status: DayStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  /** A past day that ended checked in or on a break; its last open stretch is not counted. */
  noCheckOut: boolean;
  /** Some punch was added or changed by the office. */
  manual: boolean;
  expected: { start: string; end: string; source: Expected['source'] } | null;
}

const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000));

export function summarizeDay(date: string, entries: Punch[], expected: Expected | null, now = new Date()): DaySummary {
  const punches = [...entries].sort(byTime);
  const isToday = date === today(now);
  let state: ClockState = 'OUT';
  let since = 0;
  let worked = 0;
  let breaks = 0;
  let firstIn: Date | null = null;
  let lastOut: Date | null = null;
  for (const p of punches) {
    const t = p.at.getTime();
    if (!ALLOWED[state].includes(p.kind)) continue;
    if (state === 'IN') worked += t - since;
    if (state === 'BREAK') breaks += t - since;
    if (p.kind === 'CHECK_IN') firstIn ??= p.at;
    if (p.kind === 'CHECK_OUT') lastOut = p.at;
    state = AFTER[p.kind];
    since = t;
  }
  const open = state !== 'OUT';
  if (open && isToday) {
    if (state === 'IN') worked += now.getTime() - since;
    else breaks += now.getTime() - since;
  }

  let status: DayStatus;
  let late = 0;
  let early = 0;
  if (firstIn) {
    status = isToday ? state : 'OUT';
    if (expected) {
      const after = minutes(firstIn.getTime() - atOffice(date, expected.start).getTime());
      late = after > expected.grace ? after : 0;
      if (!open && lastOut) {
        const before = minutes(atOffice(date, expected.end).getTime() - lastOut.getTime());
        early = before > expected.grace ? before : 0;
      }
    }
  } else if (!expected || date > today(now)) {
    status = 'OFF';
  } else if (isToday && now < atOffice(date, expected.end)) {
    // Not in yet: late once the grace minutes have passed.
    status = 'NOT_IN';
    const after = minutes(now.getTime() - atOffice(date, expected.start).getTime());
    late = after > expected.grace ? after : 0;
  } else {
    status = 'ABSENT';
  }

  return {
    date,
    status,
    firstIn: firstIn?.toISOString() ?? null,
    lastOut: open ? null : (lastOut?.toISOString() ?? null),
    workedMinutes: minutes(worked),
    breakMinutes: minutes(breaks),
    lateMinutes: late,
    earlyMinutes: early,
    noCheckOut: open && !isToday && Boolean(firstIn),
    manual: punches.some((p) => p.source === 'MANUAL'),
    expected: expected ? { start: expected.start, end: expected.end, source: expected.source } : null,
  };
}

// ─── Who is expected when ───

interface Person {
  id: string;
  name: string;
  roles: Role[];
  staffBranchId: string | null;
  createdAt: Date;
  status: string;
}

const personSelect = { id: true, name: true, staffBranchId: true, createdAt: true, status: true, roles: { select: { role: true } } } as const;
const toPerson = (u: { id: string; name: string; staffBranchId: string | null; createdAt: Date; status: string; roles: { role: Role }[] }): Person => ({ ...u, roles: u.roles.map((r) => r.role) });

const isClockUser = (roles: Role[]) => roles.some((r) => CLOCK_ROLES.includes(r));
const followsBranchHours = (p: Person) => Boolean(p.staffBranchId) && p.roles.some((r) => OFFICE_ROLES.includes(r));

/** Active accounts that use the time clock. */
async function clockPeople() {
  const users = await db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: { in: CLOCK_ROLES } } } }, select: personSelect, orderBy: { name: 'asc' } });
  return users.map(toPerson);
}

function dates(from: string, to: string) {
  const list: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
  return list;
}

/** Expected hours, keyed by `userId:date`. Nobody is expected before their account existed. */
async function expectedHours(people: Person[], from: string, to: string) {
  const branches = new Map((await db.branch.findMany({ select: { id: true, isActive: true, workDays: true, workStart: true, workEnd: true, graceMinutes: true } })).map((b) => [b.id, b]));
  const map = new Map<string, Expected>();
  const days = dates(from, to);
  const active = people.filter((p) => p.status === 'ACTIVE');

  for (const p of active.filter(followsBranchHours)) {
    const b = branches.get(p.staffBranchId!);
    if (!b?.isActive) continue;
    const joined = toIso(p.createdAt);
    for (const d of days) if (d >= joined && b.workDays.includes(weekdayOf(d))) map.set(`${p.id}:${d}`, { start: b.workStart, end: b.workEnd, branchId: b.id, source: 'BRANCH', grace: b.graceMinutes });
  }

  const teachers = active.filter((p) => !followsBranchHours(p) && p.roles.includes('INSTRUCTOR'));
  if (teachers.length) {
    const joined = new Map(teachers.map((t) => [t.id, toIso(t.createdAt)]));
    const meetings = await occurrences({ teacherId: { in: teachers.map((t) => t.id) } }, from, to);
    for (const m of meetings) {
      if (m.status === 'CANCELLED' || m.mode === 'ONLINE' || m.date < joined.get(m.teacher.id)!) continue;
      const key = `${m.teacher.id}:${m.date}`;
      const had = map.get(key);
      if (!had) map.set(key, { start: m.startTime, end: m.endTime, branchId: m.branch.id, source: 'CLASSES', grace: branches.get(m.branch.id)?.graceMinutes ?? 10 });
      else map.set(key, { ...had, start: m.startTime < had.start ? m.startTime : had.start, end: m.endTime > had.end ? m.endTime : had.end });
    }
  }
  return map;
}

// ─── Days of many people ───

export interface DayRow extends DaySummary {
  user: { id: string; name: string };
  branch: { id: string; name: string } | null;
}

interface DayQuery {
  from: string;
  to: string;
  /** Only days at this branch. */
  branchId?: string | null;
  userId?: string;
}

function checkRange(from: string, to: string) {
  if (to < from) throw badRequest('The end date is before the start date');
  if (daysBetween(from, to) >= MAX_DAYS) throw badRequest(`Choose at most ${MAX_DAYS} days`);
}

const entrySelect = { id: true, userId: true, branchId: true, workDate: true, kind: true, at: true, source: true } as const;

/** Every day someone worked or was expected to, with its summary. */
async function workDays(q: DayQuery, now = new Date()): Promise<DayRow[]> {
  checkRange(q.from, q.to);
  const entries = await db.timeEntry.findMany({
    where: { workDate: { gte: toDate(q.from), lte: toDate(q.to) }, voidedAt: null, ...(q.userId ? { userId: q.userId } : {}) },
    select: entrySelect,
    orderBy: [{ at: 'asc' }, { createdAt: 'asc' }],
  });
  const everyone = await clockPeople();
  const known = new Set(everyone.map((p) => p.id));
  const missing = [...new Set(entries.map((e) => e.userId))].filter((id) => !known.has(id));
  const people = [...everyone, ...(missing.length ? (await db.user.findMany({ where: { id: { in: missing } }, select: personSelect })).map(toPerson) : [])].filter((p) => !q.userId || p.id === q.userId);
  const expected = await expectedHours(people, q.from, q.to);
  const branchNames = new Map((await db.branch.findMany({ select: { id: true, name: true } })).map((b) => [b.id, b.name]));

  const byDay = new Map<string, typeof entries>();
  for (const e of entries) {
    const key = `${e.userId}:${toIso(e.workDate)}`;
    byDay.set(key, [...(byDay.get(key) ?? []), e]);
  }
  const rows: DayRow[] = [];
  for (const p of people) {
    for (const date of dates(q.from, q.to)) {
      const key = `${p.id}:${date}`;
      const day = byDay.get(key) ?? [];
      const exp = expected.get(key) ?? null;
      if (!day.length && !exp) continue;
      // A day belongs to the branch of its first check-in, or else where the person was expected.
      const branchId = (day.find((e) => e.kind === 'CHECK_IN') ?? day[0])?.branchId ?? exp?.branchId ?? null;
      if (q.branchId && branchId !== q.branchId) continue;
      rows.push({ ...summarizeDay(date, day, exp, now), user: { id: p.id, name: p.name }, branch: branchId ? { id: branchId, name: branchNames.get(branchId) ?? '' } : null });
    }
  }
  return rows;
}

// ─── Attendance staff ───

async function requireManager(user: Who) {
  if (!(await can(user as AuthUser, 'attendance.manage'))) throw forbidden('You need the attendance permission to see staff times');
}

/** The branch filter for a manager: their own branch when they are limited to one. */
function managerBranch(user: Who, requested?: string) {
  const limit = branchScope(user);
  if (limit && requested && requested !== limit) throw forbidden('You can only see your own branch');
  return limit ?? requested ?? null;
}

const STATUS_ORDER: Record<DayStatus, number> = { IN: 0, BREAK: 1, NOT_IN: 2, OUT: 3, ABSENT: 4, OFF: 5 };

/** Who is in, on a break, out, late or missing at a branch today. */
export async function board(user: Who, branchId?: string) {
  await requireManager(user);
  const date = today();
  const rows = await workDays({ from: date, to: date, branchId: managerBranch(user, branchId) });
  rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.lateMinutes - a.lateMinutes || a.user.name.localeCompare(b.user.name));
  const count = (s: DayStatus) => rows.filter((r) => r.status === s).length;
  return {
    date,
    rows,
    counts: { in: count('IN'), onBreak: count('BREAK'), out: count('OUT'), notIn: count('NOT_IN'), absent: count('ABSENT'), late: rows.filter((r) => r.lateMinutes > 0).length },
  };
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

export async function report(user: Who, q: { from: string; to: string; branchId?: string; userId?: string }) {
  await requireManager(user);
  const days = await workDays({ from: q.from, to: q.to, branchId: managerBranch(user, q.branchId), userId: q.userId });
  const totals = new Map<string, PersonTotal>();
  for (const d of days) {
    const t = totals.get(d.user.id) ?? { user: d.user, daysWorked: 0, expectedDays: 0, workedMinutes: 0, lateDays: 0, lateMinutes: 0, earlyDays: 0, absentDays: 0, noCheckOutDays: 0 };
    if (d.firstIn) t.daysWorked++;
    if (d.expected) t.expectedDays++;
    t.workedMinutes += d.workedMinutes;
    if (d.firstIn && d.lateMinutes) {
      t.lateDays++;
      t.lateMinutes += d.lateMinutes;
    }
    if (d.earlyMinutes) t.earlyDays++;
    if (d.status === 'ABSENT') t.absentDays++;
    if (d.noCheckOut) t.noCheckOutDays++;
    totals.set(d.user.id, t);
  }
  days.sort((a, b) => b.date.localeCompare(a.date) || a.user.name.localeCompare(b.user.name));
  return { from: q.from, to: q.to, days, people: [...totals.values()].sort((a, b) => a.user.name.localeCompare(b.user.name)) };
}

const STATUS_TEXT: Record<DayStatus, string> = { IN: 'In', BREAK: 'On break', OUT: 'Out', NOT_IN: 'Not in yet', ABSENT: 'Absent', OFF: 'Not expected' };
const clock = (iso: string | null) => (iso ? officeClock(new Date(iso)) : '');
const hours = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

export async function exportReport(user: Who, q: { from: string; to: string; branchId?: string; userId?: string }) {
  const { days } = await report(user, q);
  return days.map((d) => ({
    Date: d.date,
    Name: d.user.name,
    Branch: d.branch?.name ?? '',
    Expected: d.expected ? `${d.expected.start}-${d.expected.end}` : '',
    'First in': clock(d.firstIn),
    'Last out': clock(d.lastOut),
    'Break (min)': d.breakMinutes,
    'Worked (h:mm)': hours(d.workedMinutes),
    'Late (min)': d.lateMinutes,
    'Left early (min)': d.earlyMinutes,
    Status: STATUS_TEXT[d.status],
    Notes: [d.noCheckOut && 'No check-out', d.manual && 'Corrected by the office'].filter(Boolean).join('; '),
  }));
}

/** Whether a manager limited to a branch may see this person's day. */
async function personInScope(user: Who, person: Person, date: string) {
  const limit = branchScope(user);
  if (!limit || person.staffBranchId === limit) return true;
  if (await db.timeEntry.findFirst({ where: { userId: person.id, workDate: toDate(date), branchId: limit }, select: { id: true } })) return true;
  return Boolean(await db.classGroup.findFirst({ where: { teacherId: person.id, branchId: limit }, select: { id: true } }));
}

async function personFor(user: Who, userId: string, date: string) {
  const row = await db.user.findUnique({ where: { id: userId }, select: personSelect });
  const person = row && toPerson(row);
  if (!person || !isClockUser(person.roles) || !(await personInScope(user, person, date))) throw notFound('Staff member');
  return person;
}

/** Staff the manager may correct, for choosing a person who has no times yet. */
export async function staffList(user: Who) {
  await requireManager(user);
  const limit = branchScope(user);
  const people = await clockPeople();
  const teachingHere = limit ? new Set((await db.classGroup.findMany({ where: { branchId: limit }, select: { teacherId: true } })).map((c) => c.teacherId)) : null;
  return people.filter((p) => !teachingHere || p.staffBranchId === limit || teachingHere.has(p.id)).map((p) => ({ id: p.id, name: p.name, roles: p.roles, branchId: p.staffBranchId }));
}

/** One person's punches of one day, voided ones included, for correcting them. */
export async function dayDetail(user: Who, userId: string, date: string) {
  await requireManager(user);
  const person = await personFor(user, userId, date);
  const entries = await db.timeEntry.findMany({
    where: { userId, workDate: toDate(date) },
    select: { ...entrySelect, ipAddress: true, userAgent: true, reason: true, voidedAt: true, voidReason: true, createdAt: true, branch: { select: { id: true, name: true } }, recordedBy: { select: { name: true } }, voidedBy: { select: { name: true } } },
    orderBy: [{ at: 'asc' }, { createdAt: 'asc' }],
  });
  const [summary] = await workDays({ from: date, to: date, userId });
  return {
    user: { id: person.id, name: person.name },
    date,
    canCorrect: canCorrect(user, userId),
    summary: summary ?? null,
    entries: entries.map(({ workDate: _d, recordedBy, voidedBy, ...e }) => ({ ...e, recordedBy: recordedBy?.name ?? null, voidedBy: voidedBy?.name ?? null })),
  };
}

/** Nobody corrects their own times, except the super administrator, who has no one to ask. */
const canCorrect = (user: Who, userId: string) => user.id !== userId || user.roles.includes('SUPER_ADMIN');

function assertCanCorrect(user: Who, userId: string) {
  if (!canCorrect(user, userId)) throw forbidden('You cannot correct your own times. Ask another manager.');
}

function assertPast(at: Date) {
  if (at.getTime() > Date.now()) throw badRequest('This time has not come yet');
}

async function tellPerson(userId: string, date: string, text: string) {
  // Office staff keep their clock in the administration area, teachers in the instructor studio.
  const office = await db.userRole.findFirst({ where: { userId, role: { in: ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR'] } }, select: { role: true } });
  await notify(userId, { type: 'TIME_CORRECTED', title: `Your working time on ${date} was corrected`, body: text, link: office ? '/admin/time-clock' : '/instructor/time-clock' });
}

export interface AddEntryInput {
  userId: string;
  date: string;
  time: string;
  kind: TimePunch;
  reason: string;
  branchId?: string;
}

export async function addEntry(user: Who, input: AddEntryInput) {
  await requireManager(user);
  assertCanCorrect(user, input.userId);
  const person = await personFor(user, input.userId, input.date);
  const at = atOffice(input.date, input.time);
  assertPast(at);
  const limit = branchScope(user);

  const created = await db.$transaction(async (tx) => {
    await lockKey(tx, 'timeclock', input.userId);
    const day = await tx.timeEntry.findMany({ where: { userId: input.userId, workDate: toDate(input.date), voidedAt: null }, select: entrySelect, orderBy: { at: 'asc' } });
    const branchId = input.branchId ?? day[0]?.branchId ?? person.staffBranchId ?? limit;
    if (!branchId) throw badRequest('Choose the branch this time belongs to');
    if (limit && branchId !== limit) throw forbidden('You can only add times at your own branch');
    if (!(await tx.branch.findUnique({ where: { id: branchId }, select: { id: true } }))) throw notFound('Branch');
    assertOrder([...day, { kind: input.kind, at }]);
    const entry = await tx.timeEntry.create({ data: { userId: input.userId, branchId, workDate: toDate(input.date), kind: input.kind, at, source: 'MANUAL', recordedById: user.id, reason: input.reason } });
    await audit({ actorId: user.id, action: 'timeclock.add', entityType: 'TimeEntry', entityId: entry.id, metadata: { userId: input.userId, date: input.date, kind: input.kind, time: input.time, reason: input.reason } }, tx);
    return entry;
  });
  publish({ topic: 'timeclock', branchId: created.branchId }, { topic: 'timeclock', userId: input.userId });
  await tellPerson(input.userId, input.date, `${PUNCH_LABEL[input.kind]} at ${input.time} was added. Reason: ${input.reason}`);
  return dayDetail(user, input.userId, input.date);
}

/** A punch a manager may change: not voided, at their branch, and not their own. */
async function entryFor(user: Who, id: string) {
  await requireManager(user);
  const entry = await db.timeEntry.findUnique({ where: { id }, select: { ...entrySelect, voidedAt: true } });
  const limit = branchScope(user);
  if (!entry || (limit && entry.branchId !== limit)) throw notFound('Time entry');
  if (entry.voidedAt) throw invalidState('This time was already removed');
  assertCanCorrect(user, entry.userId);
  return entry;
}

/** Changes the time of a punch: the old punch is voided and a corrected one takes its place. */
export async function changeEntry(user: Who, id: string, input: { time: string; reason: string }) {
  const entry = await entryFor(user, id);
  const date = toIso(entry.workDate);
  const at = atOffice(date, input.time);
  assertPast(at);
  const from = officeClock(entry.at);
  await db.$transaction(async (tx) => {
    await lockKey(tx, 'timeclock', entry.userId);
    const day = await tx.timeEntry.findMany({ where: { userId: entry.userId, workDate: entry.workDate, voidedAt: null, id: { not: id } }, select: entrySelect });
    assertOrder([...day, { kind: entry.kind, at }]);
    const voided = await tx.timeEntry.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedById: user.id, voidReason: input.reason } });
    if (!voided.count) throw invalidState('This time was already removed');
    const created = await tx.timeEntry.create({ data: { userId: entry.userId, branchId: entry.branchId, workDate: entry.workDate, kind: entry.kind, at, source: 'MANUAL', recordedById: user.id, reason: input.reason } });
    await audit({ actorId: user.id, action: 'timeclock.change', entityType: 'TimeEntry', entityId: created.id, metadata: { userId: entry.userId, date, kind: entry.kind, replaces: id, from, to: input.time, reason: input.reason } }, tx);
  });
  publish({ topic: 'timeclock', branchId: entry.branchId }, { topic: 'timeclock', userId: entry.userId });
  await tellPerson(entry.userId, date, `${PUNCH_LABEL[entry.kind]} changed from ${from} to ${input.time}. Reason: ${input.reason}`);
  return dayDetail(user, entry.userId, date);
}

/** Removes a wrong punch. It stays in the log, marked as removed. */
export async function voidEntry(user: Who, id: string, reason: string) {
  const entry = await entryFor(user, id);
  const date = toIso(entry.workDate);
  await db.$transaction(async (tx) => {
    await lockKey(tx, 'timeclock', entry.userId);
    const day = await tx.timeEntry.findMany({ where: { userId: entry.userId, workDate: entry.workDate, voidedAt: null, id: { not: id } }, select: entrySelect });
    assertOrder(day);
    const voided = await tx.timeEntry.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedById: user.id, voidReason: reason } });
    if (!voided.count) throw invalidState('This time was already removed');
    await audit({ actorId: user.id, action: 'timeclock.void', entityType: 'TimeEntry', entityId: id, metadata: { userId: entry.userId, date, kind: entry.kind, time: officeClock(entry.at), reason } }, tx);
  });
  publish({ topic: 'timeclock', branchId: entry.branchId }, { topic: 'timeclock', userId: entry.userId });
  await tellPerson(entry.userId, date, `${PUNCH_LABEL[entry.kind]} at ${officeClock(entry.at)} was removed. Reason: ${reason}`);
  return dayDetail(user, entry.userId, date);
}

// ─── My time clock ───

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

/** Branches this person may check in at, and the one to suggest. */
async function branchChoice(user: Who) {
  const home = branchScope(user);
  const branches = await db.branch.findMany({ where: home ? { id: home } : { isActive: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } });
  if (home) return { branches, suggested: home, fixed: true };
  const date = today();
  const [teaching, last] = await Promise.all([
    user.roles.includes('INSTRUCTOR') ? occurrences({ teacherId: user.id }, date, date) : Promise.resolve([]),
    db.timeEntry.findFirst({ where: { userId: user.id, voidedAt: null }, orderBy: { at: 'desc' }, select: { branchId: true } }),
  ]);
  const ids = new Set(branches.map((b) => b.id));
  const candidates = [user.staffBranchId, teaching.find((m) => m.status !== 'CANCELLED' && m.mode !== 'ONLINE')?.branch.id, last?.branchId, branches.length === 1 ? branches[0].id : null];
  return { branches, suggested: candidates.find((id): id is string => Boolean(id && ids.has(id))) ?? null, fixed: false };
}

/** My clock: today's punches and the next allowed steps, plus my recent days. */
export async function myClock(user: Who, range: { from?: string; to?: string } = {}) {
  const date = today();
  const to = range.to ?? date;
  const from = range.from ?? addDays(to, -13);
  const [entries, days, choice] = await Promise.all([
    db.timeEntry.findMany({ where: { userId: user.id, workDate: toDate(date), voidedAt: null }, select: { id: true, kind: true, at: true, source: true, branch: { select: { id: true, name: true } } }, orderBy: [{ at: 'asc' }, { createdAt: 'asc' }] }),
    workDays({ from, to, userId: user.id }),
    branchChoice(user),
  ]);
  const { state } = walk(entries.map((e) => e.kind));
  const todayRow = days.find((d) => d.date === date) ?? null;
  return {
    date,
    state,
    next: nextSteps(state),
    entries,
    today: todayRow,
    /** Where today's work happens: the branch of the open check-in. */
    branch: entries.length && state !== 'OUT' ? entries[entries.length - 1].branch : null,
    branches: choice.branches,
    suggestedBranchId: choice.suggested,
    branchFixed: choice.fixed,
    days: days.sort((a, b) => b.date.localeCompare(a.date)),
    from,
    to,
  };
}

/** One step on my own clock, timed by the server. */
export async function punch(user: Who, kind: TimePunch, branchId: string | undefined, client: ClientInfo) {
  if (!isClockUser(user.roles)) throw forbidden('The time clock is for staff and teachers');
  const date = today();
  const entry = await db.$transaction(async (tx) => {
    await lockKey(tx, 'timeclock', user.id);
    const day = await tx.timeEntry.findMany({ where: { userId: user.id, workDate: toDate(date), voidedAt: null }, select: { kind: true, branchId: true, at: true }, orderBy: [{ at: 'asc' }, { createdAt: 'asc' }] });
    const { state } = walk(day.map((e) => e.kind));
    if (!ALLOWED[state].includes(kind)) throw invalidState(refusal(state, kind));
    let branch: string | undefined = day[day.length - 1]?.branchId;
    if (kind === 'CHECK_IN') {
      const choice = await branchChoice(user);
      if (choice.fixed && branchId && branchId !== choice.suggested) throw forbidden('You check in at your own branch');
      branch = choice.fixed ? choice.suggested! : (branchId ?? choice.suggested ?? undefined);
      if (!branch) throw badRequest('Choose the branch you are working at');
      if (!choice.branches.some((b) => b.id === branch)) throw badRequest('This branch is not open');
    }
    return tx.timeEntry.create({ data: { userId: user.id, branchId: branch!, workDate: toDate(date), kind, at: new Date(), source: 'SELF', ipAddress: client.ip?.slice(0, 64) ?? null, userAgent: client.userAgent?.slice(0, 300) ?? null } });
  });
  publish({ topic: 'timeclock', branchId: entry.branchId }, { topic: 'timeclock', userId: user.id });
  return myClock(user);
}
