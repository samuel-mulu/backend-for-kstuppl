import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, officeClock, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { OWNER, api, bearer, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

/**
 * Students check in and out of today's class meetings from their phone. Meeting times are set
 * around the current time, so the file is skipped close to midnight (Addis Ababa time).
 */
const v1 = '/api/v1';
const nowMinutes = (() => {
  const [h, m] = officeClock(new Date()).split(':').map(Number);
  return h * 60 + m;
})();
const at = (offset: number) => {
  const total = nowMinutes + offset;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
const weekday = ((new Date(`${today()}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const tooLate = nowMinutes < 110 || nowMinutes > 22 * 60 + 50;

let owner: Session;
let teacher: Session;
let liya: Session;
let abel: Session;
let sara: Session;
let branches: { id: string; code: string }[];
let morning: { id: string };
let evening: { id: string };
const branch = (code: string) => branches.find((b) => b.code === code)!.id;

interface Meeting {
  sessionId: string | null;
  slotId: string | null;
  classId: string;
  title: string | null;
  mark: { status: string; checkInAt: string | null; checkOutAt: string | null; byTeacher: boolean } | null;
  canCheckIn: boolean;
  canCheckOut: boolean;
  opensAt: string;
}

async function invite(email: string) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Check ${email.split('@')[0]}`, email, role: 'INSTRUCTOR' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Check-In-Pass-2026' });
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

async function student(name: string, programId: string) {
  const phone = nextPhone();
  const res = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: name, phone, branchId: branch('SH'), program: { programId, plan: 'MONTHLY' } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const detail = (await api.get(`${v1}/admin/students/${res.body.data.id}`).set(bearer(owner)).expect(200)).body.data;
  const session = await register(name, null, 'Learner-Pass-2026', { phone, branchId: branch('SH') });
  return { session, registrationId: detail.registrations[0].id as string };
}

const mine = async (as: Session) => (await api.get(`${v1}/me/check-in`).set(bearer(as)).expect(200)).body.data.items as Meeting[];
const find = (items: Meeting[], title: string) => items.find((i) => i.title === title)!;
const checkIn = (as: Session, m: Meeting) => api.post(`${v1}/me/check-in`).set(bearer(as)).send({ classId: m.classId, sessionId: m.sessionId, slotId: m.slotId });

beforeAll(async () => {
  if (tooLate) return;
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  teacher = await invite('checkin-teacher@kstuppl.test');
  const other = await invite('checkin-other@kstuppl.test');
  const program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: `Check-in Program ${Date.now()}`, registrationFeeMinor: 0, feeMinor: 100_000, monthlyFeeMinor: 50_000, durationMonths: 2, selfRegistration: false }).expect(201)).body.data;
  const startsOn = addDays(today(), -7);
  morning = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Check-in class', programId: program.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn, mode: 'ONLINE' }).expect(201)).body.data;
  evening = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Second check-in class', programId: program.id, branchId: branch('SH'), teacherId: other.user.id, startsOn, mode: 'ONLINE' }).expect(201)).body.data;
  const slot = (title: string, from: number, to: number) => ({ weekday, startTime: at(from), endTime: at(to), title });
  await api.put(`${v1}/admin/classes/${morning.id}/slots`).set(bearer(owner)).send({ slots: [slot('Ended', -100, -60), slot('Started', -20, 10), slot('Soon', 30, 60)] }).expect(200);
  await api.put(`${v1}/admin/classes/${evening.id}/slots`).set(bearer(owner)).send({ slots: [slot('Starting', 5, 65)] }).expect(200);

  const l = await student('Liya Check', program.id);
  const a = await student('Abel Check', program.id);
  const s = await student('Sara Check', program.id);
  [liya, abel, sara] = [l.session, a.session, s.session];
  await api.post(`${v1}/admin/classes/${morning.id}/members`).set(bearer(owner)).send({ registrationIds: [l.registrationId, a.registrationId] }).expect(201);
  await api.post(`${v1}/admin/classes/${evening.id}/members`).set(bearer(owner)).send({ registrationIds: [l.registrationId] }).expect(201);
});
afterAll(async () => {
  await db.$disconnect();
});

describe.skipIf(tooLate)('students checking in from their phone', () => {
  let started: Meeting;

  it('lists today’s meetings with what the student may do now', async () => {
    const items = await mine(liya);
    expect(items.map((i) => i.title).sort()).toEqual(['Ended', 'Soon', 'Started', 'Starting']);
    expect(find(items, 'Ended')).toMatchObject({ canCheckIn: false, mark: null });
    expect(find(items, 'Started')).toMatchObject({ canCheckIn: true, canCheckOut: false });
    expect(find(items, 'Soon')).toMatchObject({ canCheckIn: false, opensAt: at(15) });
    expect(find(items, 'Starting')).toMatchObject({ canCheckIn: true });
    expect(await mine(sara)).toEqual([]);
  });

  it('marks Present before the start and Late after it, once', async () => {
    const items = await mine(liya);
    const after = (await checkIn(liya, find(items, 'Starting')).expect(200)).body.data.items as Meeting[];
    expect(find(after, 'Starting')).toMatchObject({ mark: { status: 'PRESENT', byTeacher: false, checkOutAt: null }, canCheckIn: false, canCheckOut: true });
    expect(find(after, 'Starting').sessionId).toBeTruthy();
    expect((await checkIn(liya, find(after, 'Starting'))).status).toBe(409);

    started = find(await mine(abel), 'Started');
    const late = find((await checkIn(abel, started).expect(200)).body.data.items, 'Started');
    expect(late.mark).toMatchObject({ status: 'LATE' });
    started = late;

    expect((await checkIn(liya, find(items, 'Soon'))).body.error.message).toBe(`Check-in opens at ${at(15)}`);
    expect((await checkIn(liya, find(items, 'Ended'))).status).toBe(409);
    // Only students of the class can check in.
    expect((await checkIn(sara, started)).status).toBe(404);
  });

  it('shows check-ins on the teacher’s list, which the teacher still saves', async () => {
    const list = (await api.get(`${v1}/class-sessions/${started.sessionId}/attendance`).set(bearer(teacher)).expect(200)).body.data;
    expect(list).toMatchObject({ taken: false, checkedIn: 1 });
    expect(list.students.find((s: { fullName: string }) => s.fullName === 'Abel Check')).toMatchObject({ status: 'LATE', self: true });
    expect(list.students.find((s: { fullName: string }) => s.fullName === 'Liya Check')).toMatchObject({ status: null, checkInAt: null });
    // A meeting students checked in to cannot be cancelled any more.
    expect((await api.patch(`${v1}/class-sessions/${started.sessionId}`).set(bearer(teacher)).send({ status: 'CANCELLED' })).status).toBe(409);

    const out = find((await api.post(`${v1}/me/check-out`).set(bearer(abel)).send({ sessionId: started.sessionId }).expect(200)).body.data.items, 'Started');
    expect(out).toMatchObject({ canCheckOut: false });
    expect(out.mark?.checkOutAt).toBeTruthy();
    expect((await api.post(`${v1}/me/check-out`).set(bearer(abel)).send({ sessionId: started.sessionId })).status).toBe(409);
    expect((await api.post(`${v1}/me/check-out`).set(bearer(liya)).send({ sessionId: started.sessionId })).status).toBe(404);

    const marks = list.students.map((s: { registrationId: string; fullName: string }) => ({ registrationId: s.registrationId, status: s.fullName === 'Abel Check' ? 'PRESENT' : 'ABSENT' }));
    const saved = (await api.put(`${v1}/class-sessions/${started.sessionId}/attendance`).set(bearer(teacher)).send({ marks }).expect(200)).body.data;
    expect(saved).toMatchObject({ taken: true });
    const abelRow = saved.students.find((s: { fullName: string }) => s.fullName === 'Abel Check');
    expect(abelRow).toMatchObject({ status: 'PRESENT', self: false });
    expect(abelRow.checkInAt).toBeTruthy();
    expect(abelRow.checkOutAt).toBeTruthy();

    // The teacher's mark stands: Liya can no longer check in to that meeting.
    const liyaView = find(await mine(liya), 'Started');
    expect(liyaView).toMatchObject({ canCheckIn: false, mark: { status: 'ABSENT', byTeacher: true, checkInAt: null } });
    expect((await checkIn(liya, liyaView)).status).toBe(409);
  });
});
