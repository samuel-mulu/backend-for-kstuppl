import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, atOffice, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { invalidatePermissionCache } from '../../src/common/permissions.js';
import { weekdayOf } from '../../src/modules/classes/classes.service.js';
import { summarizeDay, walk, type Expected } from '../../src/modules/timeclock/timeclock.service.js';
import { OWNER, api, bearer, login, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
let owner: Session;
let boss: Session;
let clerk: Session;
let mekelle: Session;
let teacher: Session;
let learner: Session;
let branches: { id: string; code: string }[];
const branch = (code: string) => branches.find((b) => b.code === code)!.id;
const now = today();
const lastWeek = addDays(now, -7);
const sixDaysAgo = addDays(now, -6);

async function invite(role: 'REGISTRAR' | 'INSTRUCTOR', email: string, branchId: string | null = null) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Clock ${email.split('@')[0]}`, email, role, branchId });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Clock-Test-Pass-2026' });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

const punch = (as: Session, kind: string, branchId?: string) => api.post(`${v1}/me/time-clock`).set(bearer(as)).set('User-Agent', 'clock-test-browser').send({ kind, branchId });
const report = (as: Session, from: string, to: string, extra = '') => api.get(`${v1}/admin/time-clock/report?from=${from}&to=${to}${extra}`).set(bearer(as));
type Row = { user: { id: string }; date: string; status: string; lateMinutes: number; workedMinutes: number; noCheckOut: boolean; manual: boolean; expected: { start: string; end: string; source: string } | null; branch: { id: string } | null };
const rowOf = (rows: Row[], who: Session, date: string) => rows.find((r) => r.user.id === who.user.id && r.date === date);

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  // Every day is a working day here, so the test does not depend on the weekday it runs on.
  for (const code of ['SH', 'MK']) {
    await api.patch(`${v1}/admin/branches/${branch(code)}`).set(bearer(owner)).send({ workDays: [1, 2, 3, 4, 5, 6, 7], workStart: '08:30', workEnd: '17:30', graceMinutes: 10 }).expect(200);
  }
  const current = (await db.rolePermission.findMany({ where: { role: 'REGISTRAR' } })).map((p) => p.permission);
  await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...new Set([...current, 'attendance.manage'])] }).expect(200);
  invalidatePermissionCache();
  boss = await invite('REGISTRAR', 'clock-boss@kstuppl.test', branch('SH'));
  clerk = await invite('REGISTRAR', 'clock-clerk@kstuppl.test', branch('SH'));
  mekelle = await invite('REGISTRAR', 'clock-mekelle@kstuppl.test', branch('MK'));
  teacher = await invite('INSTRUCTOR', 'clock-teacher@kstuppl.test');
  learner = await register('Clock Learner', 'clock-learner@kstuppl.test');
  // Nobody is expected before their account existed: these two have worked here for two months.
  await db.user.updateMany({ where: { id: { in: [clerk.user.id, teacher.user.id] } }, data: { createdAt: new Date(Date.now() - 60 * 86400_000) } });

  // The teacher has an in-person class on today's weekday (so also a week ago), 09:00–11:00.
  const program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: `Clock Program ${Date.now()}`, registrationFeeMinor: 0, feeMinor: 100_000, monthlyFeeMinor: 50_000, durationMonths: 2, selfRegistration: false }).expect(201)).body.data;
  const cls = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Clock class', programId: program.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn: addDays(now, -30) }).expect(201)).body.data;
  await api.put(`${v1}/admin/classes/${cls.id}/slots`).set(bearer(owner)).send({ slots: [{ weekday: weekdayOf(now), startTime: '09:00', endTime: '11:00' }] }).expect(200);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('branch working hours', () => {
  it('are saved with the branch and must end after they start', async () => {
    const shire = (await api.get(`${v1}/admin/branches`).set(bearer(owner)).expect(200)).body.data.find((b: { id: string }) => b.id === branch('SH'));
    expect(shire).toMatchObject({ workDays: [1, 2, 3, 4, 5, 6, 7], workStart: '08:30', workEnd: '17:30', graceMinutes: 10 });
    expect((await api.patch(`${v1}/admin/branches/${branch('SH')}`).set(bearer(owner)).send({ workStart: '18:00', workEnd: '09:00' })).status).toBe(400);
    // Only one end is sent: it is checked against the other end already saved.
    expect((await api.patch(`${v1}/admin/branches/${branch('SH')}`).set(bearer(owner)).send({ workEnd: '08:00' })).status).toBe(400);
    expect((await api.patch(`${v1}/admin/branches/${branch('SH')}`).set(bearer(owner)).send({ workStart: '8:30' })).status).toBe(400);
  });
});

describe('working out a day', () => {
  const day = '2026-06-01';
  const hours: Expected = { start: '08:30', end: '17:30', branchId: 'b', source: 'BRANCH', grace: 10 };
  const p = (kind: 'CHECK_IN' | 'BREAK_START' | 'BREAK_END' | 'CHECK_OUT', time: string) => ({ kind, at: atOffice(day, time) });

  it('counts breaks, worked time, late arrival and early leave', () => {
    const s = summarizeDay(day, [p('CHECK_IN', '08:50'), p('BREAK_START', '12:00'), p('BREAK_END', '12:45'), p('CHECK_OUT', '17:00')], hours);
    expect(s).toMatchObject({ status: 'OUT', breakMinutes: 45, workedMinutes: 445, lateMinutes: 20, earlyMinutes: 30, noCheckOut: false });
    expect(s.firstIn).toBe(atOffice(day, '08:50').toISOString());
    // Within the grace minutes nobody is late or early.
    expect(summarizeDay(day, [p('CHECK_IN', '08:38'), p('CHECK_OUT', '17:25')], hours)).toMatchObject({ lateMinutes: 0, earlyMinutes: 0, workedMinutes: 527 });
  });

  it('uses the first check-in and the last check-out when someone leaves and comes back', () => {
    const s = summarizeDay(day, [p('CHECK_IN', '08:30'), p('CHECK_OUT', '10:00'), p('CHECK_IN', '14:00'), p('CHECK_OUT', '17:30')], hours);
    expect(s).toMatchObject({ workedMinutes: 300, lateMinutes: 0, earlyMinutes: 0, lastOut: atOffice(day, '17:30').toISOString() });
  });

  it('flags a missing check-out, absence and days nobody was expected', () => {
    expect(summarizeDay(day, [p('CHECK_IN', '09:00'), p('BREAK_START', '12:00')], hours)).toMatchObject({ status: 'OUT', workedMinutes: 180, noCheckOut: true, lastOut: null });
    expect(summarizeDay(day, [], hours).status).toBe('ABSENT');
    expect(summarizeDay(day, [], null).status).toBe('OFF');
  });

  it('runs the clock for today', () => {
    expect(summarizeDay(day, [], hours, atOffice(day, '09:00'))).toMatchObject({ status: 'NOT_IN', lateMinutes: 30 });
    expect(summarizeDay(day, [], hours, atOffice(day, '08:35'))).toMatchObject({ status: 'NOT_IN', lateMinutes: 0 });
    expect(summarizeDay(day, [], hours, atOffice(day, '18:00')).status).toBe('ABSENT');
    expect(summarizeDay(day, [p('CHECK_IN', '08:00')], hours, atOffice(day, '10:00'))).toMatchObject({ status: 'IN', workedMinutes: 120, noCheckOut: false });
    expect(summarizeDay(day, [p('CHECK_IN', '08:00'), p('BREAK_START', '10:00')], hours, atOffice(day, '10:20'))).toMatchObject({ status: 'BREAK', breakMinutes: 20 });
  });

  it('knows the order of the steps', () => {
    expect(walk(['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT', 'CHECK_IN'])).toEqual({ state: 'IN', bad: null });
    expect(walk(['CHECK_IN', 'CHECK_OUT', 'BREAK_START']).bad).toBe(2);
    expect(walk(['CHECK_IN', 'BREAK_START', 'CHECK_OUT'])).toEqual({ state: 'OUT', bad: null });
  });
});

describe('my time clock', () => {
  it('lets staff check in, take a break and check out, in that order', async () => {
    const start = (await api.get(`${v1}/me/time-clock`).set(bearer(clerk)).expect(200)).body.data;
    expect(start).toMatchObject({ date: now, state: 'OUT', next: ['CHECK_IN'], branchFixed: true, suggestedBranchId: branch('SH') });

    expect((await punch(clerk, 'BREAK_START')).status).toBe(409);
    expect((await punch(clerk, 'CHECK_IN', branch('MK'))).status).toBe(403);
    expect((await punch(clerk, 'CHECK_IN').expect(200)).body.data).toMatchObject({ state: 'IN', next: ['BREAK_START', 'CHECK_OUT'] });
    const twice = await punch(clerk, 'CHECK_IN');
    expect(twice.status).toBe(409);
    expect(twice.body.error.message).toBe('You are already checked in');
    expect((await punch(clerk, 'BREAK_START').expect(200)).body.data.state).toBe('BREAK');
    expect((await punch(clerk, 'BREAK_START')).status).toBe(409);
    await punch(clerk, 'BREAK_END').expect(200);
    await punch(clerk, 'CHECK_OUT').expect(200);
    expect((await punch(clerk, 'CHECK_OUT')).status).toBe(409);
    // Coming back later the same day is a new check-in.
    await punch(clerk, 'CHECK_IN').expect(200);
    const done = (await punch(clerk, 'CHECK_OUT').expect(200)).body.data;
    expect(done.entries.map((e: { kind: string }) => e.kind)).toEqual(['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT', 'CHECK_IN', 'CHECK_OUT']);
    expect(done.today).toMatchObject({ status: 'OUT', expected: { start: '08:30', end: '17:30', source: 'BRANCH' } });

    const saved = await db.timeEntry.findFirst({ where: { userId: clerk.user.id }, orderBy: { at: 'asc' } });
    expect(saved).toMatchObject({ source: 'SELF', userAgent: 'clock-test-browser', branchId: branch('SH') });
    expect(saved!.ipAddress).toBeTruthy();
  });

  it('suggests the branch of today’s class to a teacher and keeps students out', async () => {
    expect((await api.get(`${v1}/me/time-clock`).set(bearer(teacher)).expect(200)).body.data).toMatchObject({ branchFixed: false, suggestedBranchId: branch('SH') });
    expect((await punch(learner, 'CHECK_IN')).status).toBe(403);
    expect((await api.get(`${v1}/me/time-clock`).set(bearer(learner))).status).toBe(403);
  });
});

describe('staff attendance for managers', () => {
  it('marks office staff absent on working days and teachers on days they teach', async () => {
    const rows: Row[] = (await report(owner, lastWeek, sixDaysAgo).expect(200)).body.data.days;
    expect(rowOf(rows, clerk, lastWeek)).toMatchObject({ status: 'ABSENT', expected: { start: '08:30', end: '17:30', source: 'BRANCH' }, branch: { id: branch('SH') } });
    expect(rowOf(rows, clerk, sixDaysAgo)?.status).toBe('ABSENT');
    expect(rowOf(rows, teacher, lastWeek)).toMatchObject({ status: 'ABSENT', expected: { start: '09:00', end: '11:00', source: 'CLASSES' } });
    expect(rowOf(rows, teacher, sixDaysAgo)).toBeUndefined();
    // The boss joined today, so earlier days do not count against them.
    expect(rows.some((r) => r.user.id === boss.user.id)).toBe(false);
    const totals = (await report(owner, lastWeek, sixDaysAgo, `&userId=${clerk.user.id}`).expect(200)).body.data.people;
    expect(totals).toEqual([expect.objectContaining({ absentDays: 2, expectedDays: 2, daysWorked: 0 })]);
  });

  it('shows today’s board and keeps each manager to their branch', async () => {
    const shire = (await api.get(`${v1}/admin/time-clock/board`).set(bearer(boss)).expect(200)).body.data;
    expect(rowOf(shire.rows, clerk, now)).toMatchObject({ status: 'OUT' });
    expect(['NOT_IN', 'ABSENT']).toContain(rowOf(shire.rows, teacher, now)?.status);

    const other = (await api.get(`${v1}/admin/time-clock/board`).set(bearer(mekelle)).expect(200)).body.data;
    expect(rowOf(other.rows, clerk, now)).toBeUndefined();
    expect((await api.get(`${v1}/admin/time-clock/board?branchId=${branch('SH')}`).set(bearer(mekelle))).status).toBe(403);
    expect((await api.get(`${v1}/admin/time-clock/board`).set(bearer(teacher))).status).toBe(403);
    expect((await report(mekelle, lastWeek, now, `&branchId=${branch('SH')}`)).status).toBe(403);
    expect((await report(owner, now, lastWeek)).status).toBe(400);

    const file = await api.get(`${v1}/admin/time-clock/report/export?from=${lastWeek}&to=${now}&userId=${clerk.user.id}`).set(bearer(owner)).expect(200);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.text).toContain('Clock clock-clerk');
    expect(file.text).toContain('Absent');
  });

  it('corrects mistakes with a reason, keeps the old times and tells the person', async () => {
    const add = (as: Session, body: object) => api.post(`${v1}/admin/time-clock/entries`).set(bearer(as)).send({ userId: clerk.user.id, date: lastWeek, reason: 'Phone was flat', ...body });

    expect((await add(boss, { kind: 'CHECK_IN', time: '08:45', reason: '' })).status).toBe(400);
    let day = (await add(boss, { kind: 'CHECK_IN', time: '08:45' }).expect(200)).body.data;
    expect(day.summary).toMatchObject({ lateMinutes: 15, noCheckOut: true, manual: true });

    const wrong = await add(boss, { kind: 'CHECK_OUT', time: '08:00' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toContain('Check out at 08:00 cannot come after the start of the day');

    day = (await add(boss, { kind: 'CHECK_OUT', time: '17:30' }).expect(200)).body.data;
    expect(day.summary).toMatchObject({ status: 'OUT', workedMinutes: 525, noCheckOut: false });

    const checkIn = day.entries.find((e: { kind: string }) => e.kind === 'CHECK_IN');
    day = (await api.patch(`${v1}/admin/time-clock/entries/${checkIn.id}`).set(bearer(boss)).send({ time: '08:35', reason: 'Was at the door on time' }).expect(200)).body.data;
    expect(day.summary.lateMinutes).toBe(0);
    expect(day.entries).toHaveLength(3);
    expect(day.entries.find((e: { id: string }) => e.id === checkIn.id)).toMatchObject({ voidReason: 'Was at the door on time', voidedBy: 'Clock clock-boss' });

    // Removing the check-in would leave a check-out on its own.
    const current = day.entries.find((e: { kind: string; voidedAt: string | null }) => e.kind === 'CHECK_IN' && !e.voidedAt);
    expect((await api.post(`${v1}/admin/time-clock/entries/${current.id}/void`).set(bearer(boss)).send({ reason: 'Wrong person' })).status).toBe(400);
    const checkOut = day.entries.find((e: { kind: string }) => e.kind === 'CHECK_OUT');
    day = (await api.post(`${v1}/admin/time-clock/entries/${checkOut.id}/void`).set(bearer(boss)).send({ reason: 'Left at lunch, not evening' }).expect(200)).body.data;
    expect(day.summary.noCheckOut).toBe(true);
    expect((await api.post(`${v1}/admin/time-clock/entries/${checkOut.id}/void`).set(bearer(boss)).send({ reason: 'Again' })).status).toBe(409);

    const log = await db.auditLog.findMany({ where: { actorId: boss.user.id, action: { startsWith: 'timeclock.' } } });
    expect(log.map((l) => l.action).sort()).toEqual(['timeclock.add', 'timeclock.add', 'timeclock.change', 'timeclock.void']);
    expect(await db.notification.count({ where: { userId: clerk.user.id, type: 'TIME_CORRECTED' } })).toBe(4);
  });

  it('lets nobody correct their own times or another branch’s', async () => {
    const own = await api.post(`${v1}/admin/time-clock/entries`).set(bearer(boss)).send({ userId: boss.user.id, date: now, time: '00:00', kind: 'CHECK_IN', reason: 'Forgot' });
    expect(own.status).toBe(403);
    const clerkEntry = await db.timeEntry.findFirst({ where: { userId: clerk.user.id, voidedAt: null } });
    expect((await api.post(`${v1}/admin/time-clock/entries`).set(bearer(mekelle)).send({ userId: clerk.user.id, date: lastWeek, time: '12:00', kind: 'BREAK_START', reason: 'Lunch' })).status).toBe(404);
    expect((await api.patch(`${v1}/admin/time-clock/entries/${clerkEntry!.id}`).set(bearer(mekelle)).send({ time: '09:00', reason: 'Not mine' })).status).toBe(404);
    expect((await api.get(`${v1}/admin/time-clock/day?userId=${clerk.user.id}&date=${lastWeek}`).set(bearer(mekelle))).status).toBe(404);
    expect((await api.post(`${v1}/admin/time-clock/entries`).set(bearer(teacher)).send({ userId: clerk.user.id, date: lastWeek, time: '12:00', kind: 'BREAK_START', reason: 'Lunch' })).status).toBe(403);
    expect((await api.post(`${v1}/admin/time-clock/entries`).set(bearer(boss)).send({ userId: learner.user.id, date: lastWeek, time: '12:00', kind: 'CHECK_IN', reason: 'Not staff' })).status).toBe(404);
    const staff = (await api.get(`${v1}/admin/time-clock/staff`).set(bearer(boss)).expect(200)).body.data.map((s: { id: string }) => s.id);
    expect(staff).toEqual(expect.arrayContaining([clerk.user.id, teacher.user.id]));
    expect(staff).not.toContain(mekelle.user.id);
  });
});
