import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { invalidatePermissionCache } from '../../src/common/permissions.js';
import { weekdayOf } from '../../src/modules/classes/classes.service.js';
import { OWNER, api, bearer, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
let owner: Session;
let shire: Session;
let mekelle: Session;
let teacher: Session;
let stranger: Session;
let learner: Session;
let branches: { id: string; code: string }[];
let program: { id: string };
let cls: { id: string };
let slotId: string;
let selam: { studentId: string; registrationId: string };
let liya: { studentId: string; registrationId: string; phone: string };
const branch = (code: string) => branches.find((b) => b.code === code)!.id;
const now = today();
const twoWeeksAgo = addDays(now, -14);

async function invite(role: 'REGISTRAR' | 'INSTRUCTOR', email: string, branchId: string | null = null) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Staff ${email}`, email, role, branchId });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Attendance-Pass-2026' });
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

async function student(fullName: string, phone = nextPhone()) {
  const res = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName, phone, branchId: branch('SH'), program: { programId: program.id, plan: 'MONTHLY' } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const detail = (await api.get(`${v1}/admin/students/${res.body.data.id}`).set(bearer(owner)).expect(200)).body.data;
  return { studentId: res.body.data.id as string, registrationId: detail.registrations[0].id as string, phone };
}

const open = async (as: Session, date: string) => (await api.post(`${v1}/classes/${cls.id}/sessions/ensure`).set(bearer(as)).send({ slotId, date }).expect(200)).body.data.id as string;
const list = (as: Session, sessionId: string) => api.get(`${v1}/class-sessions/${sessionId}/attendance`).set(bearer(as));
const save = (as: Session, sessionId: string, marks: object[]) => api.put(`${v1}/class-sessions/${sessionId}/attendance`).set(bearer(as)).send({ marks });

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: `Attendance Program ${Date.now()}`, registrationFeeMinor: 0, feeMinor: 300_000, monthlyFeeMinor: 100_000, durationMonths: 3, selfRegistration: false }).expect(201)).body.data;
  // Attendance without class management, whatever other test files gave the role before.
  const current = (await db.rolePermission.findMany({ where: { role: 'REGISTRAR' } })).map((p) => p.permission).filter((p) => p !== 'classes.manage');
  await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...new Set([...current, 'attendance.manage'])] }).expect(200);
  invalidatePermissionCache();
  shire = await invite('REGISTRAR', 'attendance-shire@kstuppl.test', branch('SH'));
  mekelle = await invite('REGISTRAR', 'attendance-mekelle@kstuppl.test', branch('MK'));
  teacher = await invite('INSTRUCTOR', 'attendance-teacher@kstuppl.test');
  stranger = await invite('INSTRUCTOR', 'attendance-stranger@kstuppl.test');

  // The class started a month ago and meets on today's weekday, so today and two weeks ago are both meetings.
  cls = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Attendance class', programId: program.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn: addDays(now, -30) }).expect(201)).body.data;
  const slots = (await api.put(`${v1}/admin/classes/${cls.id}/slots`).set(bearer(owner)).send({ slots: [{ weekday: weekdayOf(now), startTime: '06:00', endTime: '07:00' }] }).expect(200)).body.data;
  slotId = slots[0].id;
  selam = await student('Selam Attendance');
  liya = await student('Liya Attendance');
  await api.post(`${v1}/admin/classes/${cls.id}/members`).set(bearer(owner)).send({ registrationIds: [selam.registrationId, liya.registrationId] }).expect(201);
  learner = await register('Liya Attendance', null, 'Learner-Pass-2026', { phone: liya.phone, branchId: branch('SH') });
});
afterAll(async () => {
  await db.$disconnect();
});

describe('taking attendance', () => {
  let todays: string;

  it('lets the teacher mark today’s list and counts the session as held', async () => {
    todays = await open(teacher, now);
    const before = (await list(teacher, todays).expect(200)).body.data;
    expect(before).toMatchObject({ canEdit: true, taken: false, editableUntil: addDays(now, 7) });
    expect(before.students.map((s: { fullName: string; status: null }) => [s.fullName, s.status])).toEqual([
      ['Liya Attendance', null],
      ['Selam Attendance', null],
    ]);

    const saved = await save(teacher, todays, [
      { registrationId: selam.registrationId, status: 'PRESENT' },
      { registrationId: liya.registrationId, status: 'ABSENT', note: 'Sick' },
    ]).expect(200);
    expect(saved.body.data).toMatchObject({ saved: 2, taken: true });
    expect(saved.body.data.session.status).toBe('DONE');

    // Held sessions keep their time, but their topic can still be written down.
    expect((await api.patch(`${v1}/class-sessions/${todays}`).set(bearer(teacher)).send({ status: 'CANCELLED' })).status).toBe(409);
    await api.patch(`${v1}/class-sessions/${todays}`).set(bearer(teacher)).send({ topic: 'Loops' }).expect(200);
    const week = (await api.get(`${v1}/me/teaching/week?from=${now}`).set(bearer(teacher)).expect(200)).body.data.items;
    expect(week.find((i: { sessionId: string }) => i.sessionId === todays)).toMatchObject({ status: 'DONE', title: 'Loops' });
  });

  it('refuses strangers, duplicates, future and cancelled sessions', async () => {
    const outsider = await student('Not In Class');
    expect((await save(teacher, todays, [{ registrationId: outsider.registrationId, status: 'PRESENT' }])).status).toBe(400);
    expect((await save(teacher, todays, [{ registrationId: selam.registrationId, status: 'PRESENT' }, { registrationId: selam.registrationId, status: 'LATE' }])).status).toBe(400);

    const nextWeek = await open(teacher, addDays(now, 7));
    expect((await save(teacher, nextWeek, [{ registrationId: selam.registrationId, status: 'PRESENT' }])).status).toBe(409);
    await api.patch(`${v1}/class-sessions/${nextWeek}`).set(bearer(teacher)).send({ status: 'CANCELLED' }).expect(200);
    expect((await list(teacher, nextWeek).expect(200)).body.data.canEdit).toBe(false);
  });

  it('keeps the list to the teacher and attendance staff of the branch', async () => {
    expect((await list(stranger, todays)).status).toBe(404);
    expect((await list(learner, todays)).status).toBe(403);
    expect((await list(mekelle, todays)).status).toBe(404);
    expect((await save(stranger, todays, [{ registrationId: selam.registrationId, status: 'LATE' }])).status).toBe(404);
    // Attendance staff can open the class and its timetable without managing classes.
    expect((await api.get(`${v1}/classes/${cls.id}`).set(bearer(shire)).expect(200)).body.data.canManage).toBe(false);
    await api.get(`${v1}/admin/timetable`).set(bearer(shire)).expect(200);
    expect((await api.post(`${v1}/admin/classes/${cls.id}/members`).set(bearer(shire)).send({ registrationIds: [selam.registrationId] })).status).toBe(403);
  });

  it('gives teachers seven days to correct a list and staff any time, keeping every change', async () => {
    const old = await open(shire, twoWeeksAgo);
    expect((await list(teacher, old).expect(200)).body.data).toMatchObject({ canEdit: false });
    expect((await save(teacher, old, [{ registrationId: selam.registrationId, status: 'PRESENT' }])).status).toBe(403);
    await save(shire, old, [
      { registrationId: selam.registrationId, status: 'LATE' },
      { registrationId: liya.registrationId, status: 'PRESENT' },
    ]).expect(200);

    await save(teacher, todays, [
      { registrationId: selam.registrationId, status: 'PRESENT' },
      { registrationId: liya.registrationId, status: 'EXCUSED', note: 'Sick' },
    ]).expect(200);
    const entries = await db.auditLog.findMany({ where: { entityType: 'ClassSession', entityId: todays, action: { startsWith: 'attendance.' } }, orderBy: { createdAt: 'asc' } });
    expect(entries.map((e) => e.action)).toEqual(['attendance.take', 'attendance.correct']);
    expect((entries[1].metadata as { changes: unknown[] }).changes).toEqual([{ registrationId: liya.registrationId, from: 'ABSENT', to: 'EXCUSED' }]);
  });
});

describe('attendance reports', () => {
  it('shows a class grid with each student’s rate', async () => {
    const grid = (await api.get(`${v1}/classes/${cls.id}/attendance`).set(bearer(teacher)).expect(200)).body.data;
    expect(grid.sessions.map((s: { date: string }) => s.date)).toEqual([twoWeeksAgo, now]);
    const bySelam = grid.students.find((s: { fullName: string }) => s.fullName === 'Selam Attendance');
    expect(bySelam.summary).toEqual({ present: 1, late: 1, absent: 0, excused: 0, rate: 100 });
    const byLiya = grid.students.find((s: { fullName: string }) => s.fullName === 'Liya Attendance');
    // Excused sessions do not count against the student.
    expect(byLiya.summary).toEqual({ present: 1, late: 0, absent: 0, excused: 1, rate: 100 });
    expect((await api.get(`${v1}/classes/${cls.id}/attendance`).set(bearer(stranger))).status).toBe(404);
  });

  it('keeps marks of a student who left the class', async () => {
    await api.delete(`${v1}/admin/classes/${cls.id}/members/${selam.registrationId}`).set(bearer(owner)).expect(204);
    const grid = (await api.get(`${v1}/classes/${cls.id}/attendance`).set(bearer(owner)).expect(200)).body.data;
    expect(grid.students.find((s: { fullName: string }) => s.fullName === 'Selam Attendance')).toMatchObject({ inClass: false });
    await api.post(`${v1}/admin/classes/${cls.id}/members`).set(bearer(owner)).send({ registrationIds: [selam.registrationId] }).expect(201);
  });

  it('shows a student their own attendance and the office the same in the student record', async () => {
    const mine = (await api.get(`${v1}/me/attendance`).set(bearer(learner)).expect(200)).body.data;
    expect(mine.summary).toEqual({ present: 1, late: 0, absent: 0, excused: 1, rate: 100 });
    expect(mine.classes).toEqual([{ classId: cls.id, className: 'Attendance class', program: expect.any(String), summary: mine.summary }]);
    expect(mine.recent[0]).toMatchObject({ date: now, status: 'EXCUSED', note: 'Sick', topic: 'Loops' });

    const office = (await api.get(`${v1}/admin/students/${liya.studentId}/attendance`).set(bearer(shire)).expect(200)).body.data;
    expect(office.summary).toEqual(mine.summary);
    expect((await api.get(`${v1}/admin/students/${liya.studentId}/attendance`).set(bearer(mekelle))).status).toBe(404);
  });

  it('reports a branch over dates, also as a CSV file', async () => {
    const q = `from=${addDays(now, -30)}&to=${now}&classId=${cls.id}`;
    const report = (await api.get(`${v1}/admin/attendance/report?${q}`).set(bearer(shire)).expect(200)).body.data;
    expect(report.rows.map((r: { fullName: string; rate: number }) => [r.fullName, r.rate])).toEqual([
      ['Liya Attendance', 100],
      ['Selam Attendance', 100],
    ]);
    const csv = await api.get(`${v1}/admin/attendance/report/export?${q}`).set(bearer(shire)).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Attendance %');
    expect(csv.text).toContain('Selam Attendance');
    expect((await api.get(`${v1}/admin/attendance/report?${q}&branchId=${branch('MK')}`).set(bearer(shire))).status).toBe(403);
    expect((await api.get(`${v1}/admin/attendance/report?${q}`).set(bearer(teacher))).status).toBe(403);
  });
});
