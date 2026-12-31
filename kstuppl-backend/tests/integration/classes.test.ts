import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { invalidatePermissionCache } from '../../src/common/permissions.js';
import { weekStart } from '../../src/modules/classes/classes.service.js';
import { OWNER, api, bearer, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
let owner: Session;
let shire: Session;
let teacher: Session;
let otherTeacher: Session;
let learner: Session;
let branches: { id: string; code: string }[];
let program: { id: string };
let otherProgram: { id: string };
const branch = (code: string) => branches.find((b) => b.code === code)!.id;

/** Next week, so every date is in the future whatever day the tests run. */
const monday = addDays(weekStart(today()), 7);
const wednesday = addDays(monday, 2);
const thursday = addDays(monday, 3);
const friday = addDays(monday, 4);

async function invite(role: 'REGISTRAR' | 'INSTRUCTOR', email: string, branchId: string | null = null) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Staff ${email}`, email, role, branchId });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Class-Test-Pass-2026' });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

/** An office student registered for a programme, returning the registration id. */
async function student(fullName: string, branchCode: string, programId: string, phone = nextPhone()) {
  const res = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName, phone, branchId: branch(branchCode), program: { programId, plan: 'MONTHLY' } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const detail = (await api.get(`${v1}/admin/students/${res.body.data.id}`).set(bearer(owner)).expect(200)).body.data;
  return { studentId: res.body.data.id as string, registrationId: detail.registrations[0].id as string, phone };
}

const createClass = (as: Session, body: Record<string, unknown>) => api.post(`${v1}/admin/classes`).set(bearer(as)).send({ programId: program.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn: today(), ...body });
const slots = (as: Session, classId: string, list: object[]) => api.put(`${v1}/admin/classes/${classId}/slots`).set(bearer(as)).send({ slots: list });
const room = async (name: string, code = 'SH') => (await api.post(`${v1}/admin/rooms`).set(bearer(owner)).send({ branchId: branch(code), name, capacity: 30 }).expect(201)).body.data as { id: string };
const week = async (as: Session, path: string) => (await api.get(`${v1}${path}${path.includes('?') ? '&' : '?'}from=${monday}`).set(bearer(as)).expect(200)).body.data as { from: string; items: { classId: string; date: string; startTime: string; status: string; sessionId: string | null; slotId: string; moved: boolean; extra: boolean; room: { id: string } | null }[] };

let roomA: { id: string };
let roomB: { id: string };
let morning: { id: string };

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  const make = (name: string) => api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name, registrationFeeMinor: 0, feeMinor: 300_000, monthlyFeeMinor: 100_000, durationMonths: 3, selfRegistration: false }).expect(201);
  program = (await make(`Class Test Program ${Date.now()}`)).body.data;
  otherProgram = (await make(`Other Class Program ${Date.now()}`)).body.data;
  // Registrars get the new permission only when an administrator gives it, so this test gives it.
  const current = (await db.rolePermission.findMany({ where: { role: 'REGISTRAR' } })).map((p) => p.permission);
  await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...new Set([...current, 'classes.manage'])] }).expect(200);
  invalidatePermissionCache();
  shire = await invite('REGISTRAR', 'classes-shire@kstuppl.test', branch('SH'));
  teacher = await invite('INSTRUCTOR', 'teacher-one@kstuppl.test');
  otherTeacher = await invite('INSTRUCTOR', 'teacher-two@kstuppl.test');
});
afterAll(async () => {
  await db.$disconnect();
});

describe('rooms', () => {
  it('keeps room names unique per branch and limits registrars to their branch', async () => {
    roomA = await room('Lab 1');
    roomB = await room('Lab 2');
    await room('Lab 1', 'MK');
    expect((await api.post(`${v1}/admin/rooms`).set(bearer(owner)).send({ branchId: branch('SH'), name: 'Lab 1' })).status).toBe(409);
    const listed = (await api.get(`${v1}/admin/rooms`).set(bearer(shire)).expect(200)).body.data as { branchId: string }[];
    expect(listed.length).toBeGreaterThanOrEqual(2);
    expect(listed.every((r) => r.branchId === branch('SH'))).toBe(true);
    expect((await api.post(`${v1}/admin/rooms`).set(bearer(shire)).send({ branchId: branch('MK'), name: 'Hall' })).status).toBe(403);
    expect((await api.get(`${v1}/admin/rooms`).set(bearer(teacher))).status).toBe(403);
  });
});

describe('classes and the weekly timetable', () => {
  it('checks the teacher, room and dates of a class', async () => {
    const notTeacher = await createClass(owner, { name: 'Bad teacher', teacherId: shire.user.id });
    expect(notTeacher.status).toBe(400);
    const otherBranchRoom = (await api.get(`${v1}/admin/rooms?branchId=${branch('MK')}`).set(bearer(owner)).expect(200)).body.data[0].id;
    expect((await createClass(owner, { name: 'Bad room', roomId: otherBranchRoom })).status).toBe(400);
    expect((await createClass(owner, { name: 'Bad dates', endsOn: addDays(today(), -1) })).status).toBe(400);
    expect((await createClass(shire, { name: 'Other branch', branchId: branch('MK') })).status).toBe(403);
  });

  it('refuses times that put a teacher or a room in two places', async () => {
    morning = (await createClass(owner, { name: 'Web: morning', roomId: roomA.id }).expect(201)).body.data;
    expect((await slots(owner, morning.id, [{ weekday: 1, startTime: '08:00', endTime: '10:00' }, { weekday: 1, startTime: '09:00', endTime: '11:00' }])).status).toBe(409);
    expect((await slots(owner, morning.id, [{ weekday: 1, startTime: '10:00', endTime: '08:00' }])).status).toBe(400);
    await slots(owner, morning.id, [
      { weekday: 1, startTime: '08:00', endTime: '10:00', title: 'HTML basics' },
      { weekday: 3, startTime: '08:00', endTime: '10:00' },
    ]).expect(200);

    const evening = (await createClass(shire, { name: 'Web: second group', teacherId: otherTeacher.user.id, roomId: roomA.id }).expect(201)).body.data;
    const roomClash = await slots(shire, evening.id, [{ weekday: 1, startTime: '09:00', endTime: '11:00' }]);
    expect(roomClash.status).toBe(409);
    expect(roomClash.body.error.message).toContain('Lab 1');
    // Back to back is fine, and so is another room at the same time.
    await slots(shire, evening.id, [{ weekday: 1, startTime: '10:00', endTime: '12:00' }, { weekday: 3, startTime: '08:00', endTime: '10:00', roomId: roomB.id }]).expect(200);

    // The same teacher cannot teach online elsewhere at the same time either.
    const online = (await createClass(owner, { name: 'Web: online', branchId: branch('MK'), mode: 'ONLINE', meetingUrl: 'https://meet.example.com/web', roomId: null }).expect(201)).body.data;
    const teacherClash = await slots(owner, online.id, [{ weekday: 3, startTime: '09:30', endTime: '10:30' }]);
    expect(teacherClash.status).toBe(409);
    expect(teacherClash.body.error.message).toContain('Web: morning');
    // A class that has ended does not block anyone.
    await api.patch(`${v1}/admin/classes/${online.id}`).set(bearer(owner)).send({ isActive: false }).expect(200);
    await slots(owner, online.id, [{ weekday: 3, startTime: '09:30', endTime: '10:30' }]).expect(200);
    expect((await api.patch(`${v1}/admin/classes/${online.id}`).set(bearer(owner)).send({ isActive: true })).status).toBe(409);
  });

  it('adds only students of the same program and branch', async () => {
    const ok = await student('Selam Tesfaye', 'SH', program.id);
    const elsewhere = await student('Hagos Berhe', 'MK', program.id);
    const otherCourse = await student('Mulu Gebre', 'SH', otherProgram.id);
    const candidates = (await api.get(`${v1}/admin/classes/${morning.id}/candidates`).set(bearer(shire)).expect(200)).body.data as { registrationId: string }[];
    const ids = candidates.map((c) => c.registrationId);
    expect(ids).toContain(ok.registrationId);
    expect(ids).not.toContain(elsewhere.registrationId);
    expect(ids).not.toContain(otherCourse.registrationId);
    expect((await api.post(`${v1}/admin/classes/${morning.id}/members`).set(bearer(owner)).send({ registrationIds: [elsewhere.registrationId] })).status).toBe(400);
    expect((await api.post(`${v1}/admin/classes/${morning.id}/members`).set(bearer(owner)).send({ registrationIds: [otherCourse.registrationId] })).status).toBe(400);
    await api.post(`${v1}/admin/classes/${morning.id}/members`).set(bearer(shire)).send({ registrationIds: [ok.registrationId] }).expect(201);

    // The student signs up with the same phone and name, so the office record is linked to the account.
    const linked = await student('Liya Hailu', 'SH', program.id);
    await api.post(`${v1}/admin/classes/${morning.id}/members`).set(bearer(shire)).send({ registrationIds: [linked.registrationId] }).expect(201);
    learner = await register('Liya Hailu', null, 'Learner-Pass-2026', { phone: linked.phone, branchId: branch('SH') });

    const detail = (await api.get(`${v1}/classes/${morning.id}`).set(bearer(teacher)).expect(200)).body.data;
    expect(detail.students).toBe(2);
    expect(detail.canManage).toBe(false);
    expect(detail.members.find((m: { fullName: string }) => m.fullName === 'Liya Hailu').hasAccount).toBe(true);

    // A cancelled registration drops out of the class list on its own.
    await db.programRegistration.update({ where: { id: ok.registrationId }, data: { status: 'CANCELLED' } });
    expect((await api.get(`${v1}/classes/${morning.id}`).set(bearer(owner)).expect(200)).body.data.students).toBe(1);
  });

  it('shows the week to staff, the teacher and the class’s students only', async () => {
    const staffWeek = await week(shire, '/admin/timetable');
    expect(staffWeek.from).toBe(monday);
    const mine = staffWeek.items.filter((i) => i.classId === morning.id);
    expect(mine.map((i) => i.date)).toEqual([monday, wednesday]);
    expect(mine[0]).toMatchObject({ startTime: '08:00', status: 'SCHEDULED', sessionId: null, room: { id: roomA.id } });
    expect((await week(shire, `/admin/timetable?roomId=${roomB.id}`)).items.every((i) => i.room?.id === roomB.id)).toBe(true);

    expect((await week(teacher, '/me/teaching/week')).items.filter((i) => i.classId === morning.id)).toHaveLength(2);
    expect((await week(otherTeacher, '/me/teaching/week')).items.some((i) => i.classId === morning.id)).toBe(false);
    const studentWeek = await week(learner, '/me/timetable');
    expect(studentWeek.items.map((i) => i.date)).toEqual([monday, wednesday]);

    expect((await api.get(`${v1}/classes/${morning.id}`).set(bearer(otherTeacher))).status).toBe(404);
    expect((await api.get(`${v1}/classes/${morning.id}`).set(bearer(learner))).status).toBe(403);
    expect((await api.get(`${v1}/admin/timetable`).set(bearer(teacher))).status).toBe(403);
  });

  it('lets the teacher cancel, move and add sessions and tells the students', async () => {
    const items = (await week(teacher, '/me/teaching/week')).items.filter((i) => i.classId === morning.id);
    const opened = (await api.post(`${v1}/classes/${morning.id}/sessions/ensure`).set(bearer(teacher)).send({ slotId: items[0].slotId, date: monday }).expect(200)).body.data;
    const again = (await api.post(`${v1}/classes/${morning.id}/sessions/ensure`).set(bearer(teacher)).send({ slotId: items[0].slotId, date: monday }).expect(200)).body.data;
    expect(again.id).toBe(opened.id);
    expect((await api.post(`${v1}/classes/${morning.id}/sessions/ensure`).set(bearer(teacher)).send({ slotId: items[0].slotId, date: wednesday })).status).toBe(400);
    expect((await api.post(`${v1}/classes/${morning.id}/sessions/ensure`).set(bearer(otherTeacher)).send({ slotId: items[0].slotId, date: monday })).status).toBe(404);

    await api.patch(`${v1}/class-sessions/${opened.id}`).set(bearer(teacher)).send({ status: 'CANCELLED' }).expect(200);
    const note = await db.notification.findFirst({ where: { userId: learner.user.id, type: 'class.session' }, orderBy: { createdAt: 'desc' } });
    expect(note?.title).toContain('cancelled');

    // Moving Wednesday's class into the room another class uses at that time is refused.
    const wed = (await api.post(`${v1}/classes/${morning.id}/sessions/ensure`).set(bearer(teacher)).send({ slotId: items[1].slotId, date: wednesday }).expect(200)).body.data;
    const clash = await api.patch(`${v1}/class-sessions/${wed.id}`).set(bearer(teacher)).send({ date: monday, startTime: '10:30', endTime: '11:30' });
    expect(clash.status).toBe(409);
    await api.patch(`${v1}/class-sessions/${wed.id}`).set(bearer(teacher)).send({ date: thursday, startTime: '14:00', endTime: '16:00', topic: 'CSS layout' }).expect(200);
    await api.post(`${v1}/classes/${morning.id}/sessions`).set(bearer(teacher)).send({ date: friday, startTime: '08:00', endTime: '09:00', topic: 'Revision' }).expect(201);

    const after = (await week(learner, '/me/timetable')).items;
    expect(after.map((i) => [i.date, i.status, i.moved, i.extra])).toEqual([
      [monday, 'CANCELLED', false, false],
      [thursday, 'SCHEDULED', true, false],
      [friday, 'SCHEDULED', false, true],
    ]);
    expect(await db.notification.count({ where: { userId: learner.user.id, type: 'class.session' } })).toBe(3);

    // Bringing the cancelled class back works while its time is still free.
    await api.patch(`${v1}/class-sessions/${opened.id}`).set(bearer(teacher)).send({ status: 'SCHEDULED' }).expect(200);
    expect((await api.patch(`${v1}/class-sessions/${opened.id}`).set(bearer(learner)).send({ status: 'CANCELLED' })).status).toBe(403);
  });

  it('keeps sessions linked when unchanged times are saved again, and deletes a class that never met', async () => {
    const before = await db.classSlot.findMany({ where: { classId: morning.id }, orderBy: { weekday: 'asc' } });
    await slots(owner, morning.id, [
      { weekday: 1, startTime: '08:00', endTime: '10:00', title: 'HTML and CSS' },
      { weekday: 3, startTime: '08:00', endTime: '10:00' },
    ]).expect(200);
    const after = await db.classSlot.findMany({ where: { classId: morning.id }, orderBy: { weekday: 'asc' } });
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    expect(after[0].title).toBe('HTML and CSS');

    const spare = (await createClass(owner, { name: 'Spare class' }).expect(201)).body.data;
    await api.delete(`${v1}/admin/classes/${spare.id}`).set(bearer(owner)).expect(204);
    expect((await api.delete(`${v1}/admin/rooms/${roomA.id}`).set(bearer(owner))).status).toBe(409);
  });
});
