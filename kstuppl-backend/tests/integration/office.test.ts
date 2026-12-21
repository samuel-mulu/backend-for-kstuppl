import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, addMonths, toDate, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { memoryOutbox } from '../../src/integrations/email.js';
import { smsOutbox, smsTestControl } from '../../src/integrations/sms.js';
import { attachRealtime } from '../../src/modules/realtime/realtime.service.js';
import { runReminders } from '../../src/modules/sms/reminders.js';
import { drainSms } from '../../src/modules/sms/sms.service.js';
import { studentWhere } from '../../src/modules/students/student-query.js';
import { OWNER, api, app, bearer, contact, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
const everyBranch = { roles: ['SUPER_ADMIN' as const], staffBranchId: null };
let owner: Session;
let shire: Session;
let options: { branches: { id: string; code: string }[]; paymentTypes: { id: string; name: string }[]; paymentMethods: { id: string; name: string }[]; levels: { id: string; name: string }[] };
let web: { id: string };

const branch = (code: string) => options.branches.find((b) => b.code === code)!.id;
const type = (name: string) => options.paymentTypes.find((t) => t.name === name)!.id;
const cash = () => options.paymentMethods.find((m) => m.name === 'Cash')!.id;

async function staff(role: 'REGISTRAR' | 'ADMIN', email: string, branchId: string | null = null) {
  const invite = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Staff ${email}`, email, role, branchId });
  expect(invite.status, JSON.stringify(invite.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(invite.body.data.inviteUrl), password: 'Registrar-Pass-2026' });
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

async function newStudent(as: Session, body: Record<string, unknown> = {}) {
  const res = await api.post(`${v1}/admin/students`).set(bearer(as)).send({ fullName: 'Abebe Kebede', phone: nextPhone(), branchId: branch('SH'), ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; studentNo: string; login: { inviteUrl: string; emailSent: boolean; smsSent: boolean; linked: boolean; error?: string } | null };
}
const detail = async (as: Session, id: string) => (await api.get(`${v1}/admin/students/${id}`).set(bearer(as)).expect(200)).body.data;
const monthly = (extra: object = {}) => ({ programId: web.id, plan: 'MONTHLY', ...extra });
const pay = (as: Session, body: Record<string, unknown>) => api.post(`${v1}/admin/student-payments`).set(bearer(as)).send({ typeId: type('Monthly'), methodId: cash(), paidOn: today(), requestKey: randomUUID(), ...body });
/** A student with a 3 x 1,000 ETB monthly registration. */
async function enrolled(as: Session, extra: object = {}, body: object = {}) {
  const s = await newStudent(as, { ...body, program: monthly(extra) });
  return { ...s, registrationId: (await detail(as, s.id)).registrations[0].id as string };
}

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  options = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data;
  web = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: 'Web Development', registrationFeeMinor: 50_000, feeMinor: 250_000, monthlyFeeMinor: 100_000, durationMonths: 3 }).expect(201)).body.data;
  shire = await staff('REGISTRAR', 'shire@kstuppl.test', branch('SH'));
});
beforeEach(async () => {
  await drainSms();
  smsOutbox.length = 0;
  smsTestControl.fail = false;
});
afterAll(async () => {
  await drainSms();
  await db.$disconnect();
});

describe('office set-up', () => {
  it('lets the administrator manage branches, programs and payment types', async () => {
    const created = await api.post(`${v1}/admin/branches`).set(bearer(owner)).send({ name: 'Axum', code: 'ax', phone: '0344751234', nextStudentNumber: 501 }).expect(201);
    expect(created.body.data).toMatchObject({ code: 'AX', phone: '251344751234', lastStudentNumber: 500 });
    expect((await newStudent(owner, { branchId: created.body.data.id })).studentNo).toBe('PTIH-AX-000501');
    // Numbers that were already given out can never be issued again.
    expect((await api.patch(`${v1}/admin/branches/${created.body.data.id}`).set(bearer(owner)).send({ nextStudentNumber: 10 })).status).toBe(400);
    expect((await api.delete(`${v1}/admin/office/branch/${created.body.data.id}`).set(bearer(owner))).status).toBe(409);
    await api.patch(`${v1}/admin/branches/${created.body.data.id}`).set(bearer(owner)).send({ isActive: false }).expect(200);
    expect((await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: 'Late Person', phone: nextPhone(), branchId: created.body.data.id })).status).toBe(409);

    const lab = await api.post(`${v1}/admin/payment-types`).set(bearer(owner)).send({ name: 'Lab fee', purpose: 'OTHER' }).expect(201);
    await api.delete(`${v1}/admin/office/payment-type/${lab.body.data.id}`).set(bearer(owner)).expect(204);
    const open = (await api.get(`${v1}/office`)).body.data;
    expect(open.programs.map((p: { name: string }) => p.name)).toEqual(['Web Development']);
    expect(open.branches.map((b: { name: string }) => b.name)).not.toContain('Axum');
  });

  it('keeps office work away from learners, and set-up and voids away from registrars', async () => {
    const learner = await register('Plain Learner', 'plain@kstuppl.test');
    for (const path of ['students', 'student-payments', 'office/options', 'branches', 'sms', 'finance/entries', 'finance/report?from=2026-01&to=2026-01', 'student-payments/export', 'students/export']) {
      expect((await api.get(`${v1}/admin/${path}`).set(bearer(learner))).status, path).toBe(403);
    }
    for (const path of ['branches', 'finance/entries', 'sms/templates', 'users', 'orders']) expect((await api.get(`${v1}/admin/${path}`).set(bearer(shire))).status, path).toBe(403);
    expect(shire.user).toMatchObject({ roles: expect.arrayContaining(['REGISTRAR']), staffBranch: { name: 'Shire' } });
  });

  it('only lets a super administrator give the registrar role', async () => {
    const admin = await staff('ADMIN', 'office-admin@kstuppl.test');
    expect((await api.post(`${v1}/admin/invitations`).set(bearer(admin)).send({ name: 'Some Body', email: 'x1@kstuppl.test', role: 'REGISTRAR' })).status).toBe(403);
    expect((await api.post(`${v1}/admin/users/${admin.user.id}/roles`).set(bearer(admin)).send({ role: 'REGISTRAR' })).status).toBe(403);
    expect((await api.put(`${v1}/admin/users/${shire.user.id}/branch`).set(bearer(shire)).send({ branchId: null })).status).toBe(403);
    // The registrar role can never be given rights outside the office.
    expect((await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: ['users.manage'] })).status).toBe(400);
    const granted = await api.post(`${v1}/admin/users/${admin.user.id}/roles`).set(bearer(owner)).send({ role: 'REGISTRAR', branchId: branch('MK') }).expect(200);
    expect(granted.body.data.staffBranch.name).toBe('Mekelle');
    expect((await api.delete(`${v1}/admin/users/${admin.user.id}/roles/REGISTRAR`).set(bearer(owner)).expect(200)).body.data.staffBranch).toBeNull();
  });
});

describe('registration', () => {
  it('gives every student saved at the same moment a different number', async () => {
    const students = await Promise.all(Array.from({ length: 8 }, (_, i) => newStudent(owner, { fullName: `Parallel ${i}`, branchId: branch('AD') })));
    expect(students.map((s) => s.studentNo).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `PTIH-AD-00000${i + 1}`));
  });

  it('refuses the same person twice, also at the same moment, but allows a shared phone', async () => {
    const phone = nextPhone();
    const body = { fullName: 'Twice Person', phone, branchId: branch('SH') };
    const both = await Promise.all([1, 2].map(() => api.post(`${v1}/admin/students`).set(bearer(shire)).send(body)));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await newStudent(shire, { fullName: 'Sister Person', phone });
    await newStudent(shire, { fullName: 'Mail One', email: 'mail@kstuppl.test' });
    expect((await api.post(`${v1}/admin/students`).set(bearer(shire)).send({ fullName: 'Mail Two', phone: nextPhone(), branchId: branch('SH'), email: 'MAIL@kstuppl.test' })).status).toBe(409);
  });

  it('saves every field and shows it again, with the history', async () => {
    const level = options.levels.find((l) => l.name === 'Diploma')!.id;
    const body = { email: 'full@kstuppl.test', gender: 'FEMALE', dateOfBirth: '2001-02-03', nationality: 'Ethiopian', nationalId: 'ID-9', address: 'Shire, kebele 2', educationLevelId: level, emergencyName: 'Almaz', emergencyRelation: 'Mother', emergencyPhone: '0914000000', learningMode: 'IN_PERSON', hasExperience: true, experienceDetails: 'Some HTML', motivation: 'Work', notes: 'Prefers mornings' };
    const s = await newStudent(shire, { fullName: 'Full Details', ...body, agreed: true, program: monthly() });
    const d = await detail(shire, s.id);
    expect(d).toMatchObject({ ...body, emergencyPhone: '251914000000', educationLevelId: level, educationLevel: { name: 'Diploma' }, branch: { name: 'Shire' }, balanceMinor: 300_000, payment: 'DUE_SOON' });
    await api.patch(`${v1}/admin/students/${s.id}`).set(bearer(shire)).send({ address: '', gender: null }).expect(200);
    expect(await detail(shire, s.id)).toMatchObject({ address: null, gender: null, nationalId: 'ID-9' });
    const history = (await api.get(`${v1}/admin/students/${s.id}/history`).set(bearer(shire)).expect(200)).body.data;
    expect(history.map((h: { action: string }) => h.action)).toEqual(['student.update', 'student.program_add', 'student.create']);
    expect(history[0].metadata.fields.sort()).toEqual(['address', 'gender']);
  });

  it('lets a student sign up, choose a program and wait for the office', async () => {
    const learner = await register('Self Student', 'self@kstuppl.test', undefined, { branchId: branch('SH') });
    const mine = (await api.get(`${v1}/me/student`).set(bearer(learner)).expect(200)).body.data;
    expect(mine).toMatchObject({ fullName: 'Self Student', branch: { name: 'Shire' }, registrations: [] });
    await api.put(`${v1}/me/student`).set(bearer(learner)).send({ address: 'Shire', emergencyName: 'Father' }).expect(200);
    expect((await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: web.id, plan: 'FULL' })).status).toBe(400); // agreement missing
    const asked = await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: web.id, plan: 'FULL', agreed: true }).expect(201);
    expect(asked.body.data.registrations[0]).toMatchObject({ status: 'PENDING', totalFeeMinor: 250_000, nextDueOn: null });
    expect((await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: web.id, plan: 'FULL', agreed: true })).status).toBe(409);
    // The registrar of the branch is told, approves it, and the student sees it.
    expect((await api.get(`${v1}/me/notifications`).set(bearer(shire))).body.data.some((n: { title: string }) => n.title.startsWith('Self Student asked'))).toBe(true);
    const pending = (await api.get(`${v1}/admin/students?status=PENDING&search=Self`).set(bearer(shire)).expect(200)).body.data;
    expect(pending).toHaveLength(1);
    await api.post(`${v1}/admin/registrations/${asked.body.data.registrations[0].id}/status`).set(bearer(shire)).send({ status: 'ACTIVE' }).expect(204);
    expect((await api.get(`${v1}/me/student`).set(bearer(learner))).body.data.registrations[0]).toMatchObject({ status: 'ACTIVE', nextDueOn: today() });
    expect((await api.post(`${v1}/me/student/programs/${asked.body.data.registrations[0].id}/cancel`).set(bearer(learner))).status).toBe(409);
  });

  it('connects an office record only after the email address is confirmed', async () => {
    const s = await newStudent(shire, { fullName: 'Office Record', email: 'claim@kstuppl.test' });
    memoryOutbox.length = 0;
    const learner = await register('Somebody Else', 'claim@kstuppl.test');
    expect((await api.get(`${v1}/me/student`).set(bearer(learner))).body.data).toBeNull();
    expect((await api.put(`${v1}/me/student`).set(bearer(learner)).send(await contact())).status).toBe(409);
    const link = /https?:\S+verify-email\S+/.exec(memoryOutbox.find((m) => m.to === 'claim@kstuppl.test')!.text)![0];
    await api.post(`${v1}/auth/verify-email`).send({ token: tokenFrom(link) }).expect(204);
    expect((await api.get(`${v1}/me/student`).set(bearer(learner))).body.data).toMatchObject({ id: s.id, studentNo: s.studentNo, fullName: 'Office Record' });
  });

  it('creates a login with a private link and respects the minimum age', async () => {
    const child = await newStudent(shire, { fullName: 'Young Student', email: 'young@kstuppl.test', dateOfBirth: addMonths(today(), -12 * 12) });
    expect((await api.post(`${v1}/admin/students/${child.id}/login`).set(bearer(shire))).status).toBe(400);
    const s = await newStudent(shire, { fullName: 'Login Student', email: 'login@kstuppl.test', dateOfBirth: '2000-01-01', createLogin: true });
    expect(s.login).toMatchObject({ linked: false, emailSent: true, smsSent: true });
    const token = tokenFrom(s.login!.inviteUrl);
    expect(smsOutbox.some((m) => m.text.includes(token))).toBe(true);
    const stored = await db.smsMessage.findFirstOrThrow({ where: { studentId: s.id, kind: 'ACCOUNT_LINK' } });
    expect(stored.body).not.toContain(token);
    // Correcting a wrong address before activation cancels the link that went to it.
    await api.patch(`${v1}/admin/students/${s.id}`).set(bearer(shire)).send({ email: 'login-right@kstuppl.test' }).expect(200);
    expect((await api.post(`${v1}/auth/accept-invite`).send({ token, password: 'Student-Pass-2026' })).status).toBe(400);
    const again = await api.post(`${v1}/admin/students/${s.id}/login`).set(bearer(shire)).expect(201);
    const session = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(again.body.data.inviteUrl), password: 'Student-Pass-2026' }).expect(200);
    expect(session.body.data.user.email).toBe('login-right@kstuppl.test');
    expect((await api.post(`${v1}/admin/students/${s.id}/login`).set(bearer(shire))).status).toBe(409);
  });
});

describe('payments and balances', () => {
  it('approves with the first payment, keeps the balance right and restores it after a void', async () => {
    const s = await enrolled(shire, { activate: false });
    expect((await detail(shire, s.id)).registrations[0]).toMatchObject({ status: 'PENDING', nextDueOn: null });
    const partial = await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 40_000 });
    expect(partial.status, JSON.stringify(partial.body)).toBe(201);
    expect(partial.body.data.receiptNo).toMatch(/^RCP-\d{6}$/);
    expect((await detail(shire, s.id)).registrations[0]).toMatchObject({ status: 'ACTIVE', paidMinor: 40_000, balanceMinor: 260_000, nextDueOn: today() });
    const second = await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 60_000 });
    expect((await detail(shire, s.id)).registrations[0]).toMatchObject({ balanceMinor: 200_000, nextDueOn: addMonths(today(), 1) });
    // Registration and certificate money never reduces the program balance.
    await pay(shire, { studentId: s.id, registrationId: s.registrationId, typeId: type('Registration'), amountMinor: 50_000 }).expect(201);
    await pay(shire, { studentId: s.id, typeId: type('Certificate'), amountMinor: 10_000 }).expect(201);
    expect((await detail(shire, s.id)).balanceMinor).toBe(200_000);

    expect((await api.post(`${v1}/admin/student-payments/${second.body.data.id}/void`).set(bearer(shire)).send({ reason: 'Wrong amount' })).status).toBe(403);
    await api.post(`${v1}/admin/student-payments/${second.body.data.id}/void`).set(bearer(owner)).send({ reason: 'Wrong amount' }).expect(200);
    expect((await api.post(`${v1}/admin/student-payments/${second.body.data.id}/void`).set(bearer(owner)).send({ reason: 'Wrong amount' })).status).toBe(409);
    const after = await detail(shire, s.id);
    expect(after.registrations[0]).toMatchObject({ balanceMinor: 260_000, nextDueOn: today() });
    expect(after.payments.find((p: { id: string }) => p.id === second.body.data.id)).toMatchObject({ voidReason: 'Wrong amount' });
    const totals = (await api.get(`${v1}/admin/student-payments/totals?search=${s.studentNo}`).set(bearer(shire)).expect(200)).body.data;
    expect(totals).toMatchObject({ count: 3, totalMinor: 100_000, voidedCount: 1, voidedMinor: 60_000 });
  });

  it('rejects too much money, future dates and missing programs', async () => {
    const s = await enrolled(shire);
    const body = { studentId: s.id, registrationId: s.registrationId };
    expect((await pay(shire, { ...body, amountMinor: 300_100 })).body.error.message).toContain('3,000 ETB');
    expect((await pay(shire, { ...body, amountMinor: 10_000, paidOn: addDays(today(), 1) })).status).toBe(400);
    expect((await pay(shire, { studentId: s.id, amountMinor: 10_000 })).status).toBe(400);
    expect((await pay(shire, { ...body, amountMinor: 0 })).status).toBe(400);
    await pay(shire, { ...body, amountMinor: 300_000 }).expect(201);
    expect((await detail(shire, s.id)).payment).toBe('PAID');
    expect((await pay(shire, { ...body, amountMinor: 100 })).body.error.message).toBe('This program is already fully paid');
  });

  it('records a double click once and never takes more than is owed from two desks', async () => {
    const s = await enrolled(shire);
    const body = { studentId: s.id, registrationId: s.registrationId, amountMinor: 200_000 };
    const requestKey = randomUUID();
    const clicks = await Promise.all([1, 2, 3].map(() => pay(shire, { ...body, requestKey })));
    expect(clicks.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(clicks.map((r) => r.body.data.id)).size).toBe(1);
    const t = await enrolled(shire);
    const desks = await Promise.all([shire, owner].map((as) => pay(as, { ...body, studentId: t.id, registrationId: t.registrationId })));
    expect(desks.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await detail(shire, t.id)).balanceMinor).toBe(100_000);
  });

  it('follows breaks, fee changes and cancellations', async () => {
    const s = await enrolled(shire, { startDate: addDays(today(), 10) });
    const setStatus = (status: string) => api.post(`${v1}/admin/registrations/${s.registrationId}/status`).set(bearer(shire)).send({ status });
    const current = async () => (await detail(shire, s.id)).registrations[0];
    expect(await current()).toMatchObject({ nextDueOn: addDays(today(), 10) });
    await setStatus('ON_BREAK').expect(204);
    expect(await current()).toMatchObject({ status: 'ON_BREAK', nextDueOn: null });
    // Pretend the break started a week ago; coming back today moves the due date by seven days.
    await db.registrationBreak.updateMany({ where: { registrationId: s.registrationId }, data: { startedOn: toDate(addDays(today(), -7)) } });
    await setStatus('ACTIVE').expect(204);
    expect(await current()).toMatchObject({ nextDueOn: addDays(today(), 17) });
    await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100_000 }).expect(201);
    expect((await api.patch(`${v1}/admin/registrations/${s.registrationId}`).set(bearer(shire)).send({ totalFeeMinor: 50_000 })).status).toBe(400);
    await api.patch(`${v1}/admin/registrations/${s.registrationId}`).set(bearer(shire)).send({ totalFeeMinor: 150_000, installmentCount: 1 }).expect(204);
    expect(await current()).toMatchObject({ balanceMinor: 50_000 });
    await api.put(`${v1}/admin/registrations/${s.registrationId}/progress`).set(bearer(shire)).send({ progressPercent: 40, progressNote: 'Finished HTML' }).expect(204);
    expect(await current()).toMatchObject({ progressPercent: 40, progressNote: 'Finished HTML', automaticProgress: false });
    await setStatus('CANCELLED').expect(204);
    expect(await detail(shire, s.id)).toMatchObject({ balanceMinor: 0, payment: 'NONE' });
    expect((await setStatus('ACTIVE')).status).toBe(409);
    expect((await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100 })).status).toBe(409);
  });

  it('makes receipts as PDF and tables as CSV', async () => {
    const s = await enrolled(shire, {}, { fullName: 'ኣበበ =SUM(1)' });
    const p = (await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100_000, forMonth: '2026-01', reference: 'TX-1' }).expect(201)).body.data;
    const pdf = await api.get(`${v1}/admin/student-payments/${p.id}/receipt`).set(bearer(shire)).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    const csv = (await api.get(`${v1}/admin/student-payments/export?search=${p.receiptNo}`).set(bearer(shire)).expect(200)).text;
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain(`${p.receiptNo},ኣበበ =SUM(1),${s.studentNo}`);
    expect((await api.get(`${v1}/admin/students/export?search=${s.studentNo}`).set(bearer(shire)).expect(200)).text).toContain('Web Development (active)');
  });

  it('filters by payment status exactly as the table shows it', async () => {
    const overdue = await enrolled(shire, { startDate: addDays(today(), -3) });
    const later = await enrolled(shire, { startDate: addDays(today(), 20) });
    const noFee = await enrolled(shire, { totalFeeMinor: null });
    const rows: { id: string; payment: string }[] = [];
    for (let page = 1; ; page++) {
      const res = (await api.get(`${v1}/admin/students?limit=100&page=${page}`).set(bearer(owner)).expect(200)).body;
      rows.push(...res.data);
      if (page >= res.meta.totalPages) break;
    }
    expect(rows.find((r) => r.id === overdue.id)?.payment).toBe('OVERDUE');
    expect(rows.find((r) => r.id === later.id)?.payment).toBe('ON_SCHEDULE');
    expect(rows.find((r) => r.id === noFee.id)?.payment).toBe('FEE_NOT_SET');
    for (const payment of ['OVERDUE', 'DUE_SOON', 'ON_SCHEDULE', 'PAID', 'FEE_NOT_SET', 'NONE'] as const) {
      const ids = (await db.student.findMany({ where: studentWhere(everyBranch, { payment }), select: { id: true } })).map((s) => s.id).sort();
      expect(ids, payment).toEqual(rows.filter((r) => r.payment === payment).map((r) => r.id).sort());
    }
    const due = (await api.get(`${v1}/admin/student-payments/due?state=OVERDUE&limit=100`).set(bearer(shire)).expect(200)).body.data;
    expect(due.find((d: { registrationId: string }) => d.registrationId === overdue.registrationId)).toMatchObject({ daysLate: 3, dueMinor: 100_000, balanceMinor: 300_000 });
  });
});

describe('branch limit', () => {
  it('hides Mekelle from the Shire registrar everywhere', async () => {
    const other = await enrolled(owner, {}, { fullName: 'Mekelle Person', branchId: branch('MK') });
    const payment = (await pay(owner, { studentId: other.id, registrationId: other.registrationId, amountMinor: 100_000 }).expect(201)).body.data;
    const get = (path: string) => api.get(`${v1}/admin/${path}`).set(bearer(shire));
    const post = (path: string, body: object = {}) => api.post(`${v1}/admin/${path}`).set(bearer(shire)).send(body);

    expect((await get(`students?search=${other.studentNo}`)).body.data).toEqual([]);
    expect((await get(`students?branchId=${branch('MK')}`)).status).toBe(403);
    expect((await get(`students/${other.id}`)).status).toBe(404);
    expect((await get(`students/${other.id}/history`)).status).toBe(404);
    expect((await api.patch(`${v1}/admin/students/${other.id}`).set(bearer(shire)).send({ notes: 'x' })).status).toBe(404);
    expect((await post(`students/${other.id}/login`)).status).toBe(404);
    expect((await post(`students/${other.id}/programs`, monthly())).status).toBe(404);
    expect((await post(`registrations/${other.registrationId}/status`, { status: 'CANCELLED' })).status).toBe(404);
    expect((await api.put(`${v1}/admin/registrations/${other.registrationId}/progress`).set(bearer(shire)).send({ progressPercent: 1 })).status).toBe(404);
    expect((await pay(shire, { studentId: other.id, registrationId: other.registrationId, amountMinor: 100 })).status).toBe(404);
    expect((await post('students', { fullName: 'Wrong Branch', phone: nextPhone(), branchId: branch('MK') })).status).toBe(400);
    expect((await get(`student-payments?search=${payment.receiptNo}`)).body.data).toEqual([]);
    expect((await get(`student-payments?branchId=${branch('MK')}`)).status).toBe(403);
    expect((await get(`student-payments/${payment.id}`)).status).toBe(404);
    expect((await get(`student-payments/${payment.id}/receipt`)).status).toBe(404);
    expect((await get('student-payments/export')).text).not.toContain('Mekelle');
    expect((await get('students/export')).text).not.toContain('Mekelle');
    expect((await get('student-payments/due?limit=100')).body.data.some((d: { student: { id: string } }) => d.student.id === other.id)).toBe(false);
    expect((await post('sms', { body: 'Hello there', studentIds: [other.id] })).status).toBe(400);
    await drainSms();
    expect((await get(`sms?search=${other.studentNo}`)).body.data).toEqual([]);
    const totals = async (as: Session) => (await api.get(`${v1}/admin/student-payments/totals`).set(bearer(as))).body.data.totalMinor;
    expect(await totals(owner)).toBeGreaterThan(await totals(shire));
    // A void right does not reach into another branch either.
    const both = (await api.get(`${v1}/admin/permissions`).set(bearer(owner))).body.data.registrar as string[];
    await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...both, 'payments.void'] }).expect(200);
    expect((await post(`student-payments/${payment.id}/void`, { reason: 'Not mine' })).status).toBe(404);
    await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: both }).expect(200);
  });
});

describe('online access', () => {
  it('opens with an active registration, follows its progress and closes when cancelled', async () => {
    const learner = await register('Online Student', 'online@kstuppl.test', undefined, { branchId: branch('SH') });
    const category = await db.category.findFirstOrThrow();
    const course = await db.course.create({ data: { title: 'Linked Course', slug: 'linked-course', description: '', status: 'PUBLISHED', priceMinor: 100_000, publishedAt: new Date(), instructorId: owner.user.id, primaryCategoryId: category.id } });
    const program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: 'Blended', registrationFeeMinor: 0, feeMinor: 100_000, monthlyFeeMinor: 0, durationMonths: 1, courseId: course.id }).expect(201)).body.data;
    const asked = (await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: program.id, plan: 'FULL', agreed: true }).expect(201)).body.data;
    const enrollment = () => db.enrollment.findUnique({ where: { userId_courseId: { userId: learner.user.id, courseId: course.id } } });
    expect(await enrollment()).toBeNull();
    const registrationId = asked.registrations[0].id;
    await pay(shire, { studentId: asked.id, registrationId, amountMinor: 50_000 }).expect(201);
    expect(await enrollment()).toMatchObject({ status: 'ACTIVE', source: 'ADMIN_GRANT' });
    await db.enrollment.updateMany({ where: { courseId: course.id }, data: { progressPercent: 70 } });
    expect((await detail(shire, asked.id)).registrations[0]).toMatchObject({ progressPercent: 70, automaticProgress: true });
    expect((await api.put(`${v1}/admin/registrations/${registrationId}/progress`).set(bearer(shire)).send({ progressPercent: 10 })).status).toBe(409);
    await api.post(`${v1}/admin/registrations/${registrationId}/status`).set(bearer(shire)).send({ status: 'CANCELLED' }).expect(204);
    expect(await enrollment()).toMatchObject({ status: 'REVOKED' });
  });

  it('never takes away a course the student bought', async () => {
    const learner = await register('Buyer Student', 'buyer-student@kstuppl.test', undefined, { branchId: branch('SH') });
    const course = await db.course.findUniqueOrThrow({ where: { slug: 'linked-course' } });
    const program = await db.trainingProgram.findUniqueOrThrow({ where: { name: 'Blended' } });
    await db.enrollment.create({ data: { userId: learner.user.id, courseId: course.id, source: 'PURCHASE' } });
    const asked = (await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: program.id, plan: 'FULL', agreed: true }).expect(201)).body.data;
    for (const status of ['ACTIVE', 'CANCELLED']) await api.post(`${v1}/admin/registrations/${asked.registrations[0].id}/status`).set(bearer(shire)).send({ status }).expect(204);
    expect(await db.enrollment.findFirstOrThrow({ where: { userId: learner.user.id } })).toMatchObject({ status: 'ACTIVE', source: 'PURCHASE' });
  });
});

describe('SMS', () => {
  it('welcomes a student and confirms a payment', async () => {
    const s = await enrolled(shire, {}, { fullName: 'Sms Student' });
    await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100_000 }).expect(201);
    await drainSms();
    expect(smsOutbox.map((m) => m.text)).toEqual([expect.stringContaining(s.studentNo), expect.stringMatching(/received 1,000 ETB for Monthly.*Remaining balance: 2,000 ETB/)]);
    expect((await api.get(`${v1}/admin/sms?search=${s.studentNo}`).set(bearer(shire)).expect(200)).body.data.map((m: { status: string }) => m.status)).toEqual(['SENT', 'SENT']);
  });

  it('never blocks a payment when SMS fails, and can send it again', async () => {
    const s = await enrolled(shire);
    await drainSms();
    smsTestControl.fail = true;
    const p = (await pay(shire, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100_000 }).expect(201)).body.data;
    await drainSms();
    const failed = await db.smsMessage.findFirstOrThrow({ where: { paymentId: p.id } });
    expect(failed).toMatchObject({ status: 'FAILED', error: 'Simulated failure' });
    smsTestControl.fail = false;
    await api.post(`${v1}/admin/sms/${failed.id}/retry`).set(bearer(shire)).expect(204);
    await drainSms();
    expect(await db.smsMessage.findUniqueOrThrow({ where: { id: failed.id } })).toMatchObject({ status: 'SENT', attempts: 2 });
    expect((await api.post(`${v1}/admin/sms/${failed.id}/retry`).set(bearer(shire))).status).toBe(409);
  });

  it('sends a message to a filtered group, one student or a number', async () => {
    const phone = nextPhone();
    const level = options.levels.find((l) => l.name === 'PhD')!.id;
    const a = await newStudent(shire, { fullName: 'Group One', phone, educationLevelId: level });
    await newStudent(shire, { fullName: 'Group Two', phone, educationLevelId: level });
    await newStudent(shire, { fullName: 'Group Landline', phone: '0344401234', educationLevelId: level });
    await drainSms();
    smsOutbox.length = 0;
    const send = (path: string, body: object) => api.post(`${v1}/admin/sms${path}`).set(bearer(shire)).send(body);
    const filters = { educationLevelId: level };
    expect((await send('/preview', { body: 'Hi {name}', filters }).expect(200)).body.data).toMatchObject({ recipients: 2, skipped: 1 });
    expect(smsOutbox).toEqual([]);
    expect((await send('/preview', { body: 'Office is closed', filters }).expect(200)).body.data.recipients).toBe(1); // shared phone, same text
    await send('', { body: 'Hi {name}', filters }).expect(202);
    await drainSms();
    expect(smsOutbox.map((m) => m.text).sort()).toEqual(['Hi Group One', 'Hi Group Two']);
    await send('', { body: 'Call us, {name}', studentIds: [a.id] }).expect(202);
    await send('', { body: 'Hello visitor', phone: '0922000111' }).expect(202);
    expect((await send('', { body: 'Hello {name}', phone: '0922000111' })).status).toBe(400);
    expect((await send('', { body: 'Hello {secret}', studentIds: [a.id] })).status).toBe(400);
    expect((await send('', { body: 'Nobody chosen' })).status).toBe(400);
    await drainSms();
    expect(smsOutbox).toHaveLength(4);
  });

  it('sends each reminder once, stays quiet while switched off and follows the template switch', async () => {
    await db.programRegistration.updateMany({ data: { nextDueOn: null } });
    const late = await enrolled(shire, { startDate: addDays(today(), -2) }, { fullName: 'Late Student' });
    await enrolled(shire, { startDate: addDays(today(), 4) }, { fullName: 'Soon Student' });
    await enrolled(shire, { startDate: addDays(today(), -60) }, { fullName: 'Old Debt' });
    await drainSms();
    smsOutbox.length = 0;
    expect(await runReminders({ force: true })).toMatchObject({ queued: 0, skipped: 'Automatic reminders are switched off' });
    await api.put(`${v1}/admin/settings`).set(bearer(owner)).send({ values: { 'sms.autoReminders': true } }).expect(200);
    await Promise.all([runReminders({ force: true }), runReminders({ force: true })]);
    await runReminders({ force: true });
    expect(smsOutbox.map((m) => m.text).sort()).toEqual([expect.stringContaining('Late Student, your payment of 1,000 ETB for Web Development was due'), expect.stringContaining('Soon Student, your payment of 1,000 ETB')]);
    // A week later the second reminder is due; after it is paid there is none.
    await runReminders({ force: true, now: addDays(today(), 7) });
    expect(smsOutbox.filter((m) => m.text.includes('Late Student'))).toHaveLength(2);
    await pay(shire, { studentId: late.id, registrationId: late.registrationId, amountMinor: 100_000 }).expect(201);
    await drainSms();
    smsOutbox.length = 0;
    await runReminders({ force: true, now: addDays(today(), 14) });
    expect(smsOutbox.filter((m) => m.text.includes('Late Student'))).toEqual([]);

    const template = (body: object) => api.put(`${v1}/admin/sms/templates/WELCOME`).set(bearer(owner)).send(body);
    expect((await template({ body: 'Hi {password}', enabled: true })).status).toBe(400);
    await template({ body: 'Hi {name}', enabled: false }).expect(200);
    await drainSms();
    smsOutbox.length = 0;
    await newStudent(shire, { fullName: 'Quiet Student' });
    await drainSms();
    expect(smsOutbox).toEqual([]);
    await template({ body: 'Hi {name}', enabled: true }).expect(200);
  });
});

describe('income and expenses', () => {
  it('counts every birr once in the report', async () => {
    const month = '2024-03';
    const report = async (as: Session, branchId?: string) => (await api.get(`${v1}/admin/finance/report?from=2024-02&to=2024-04${branchId ? `&branchId=${branchId}` : ''}`).set(bearer(as)).expect(200)).body.data;
    const s = await enrolled(owner);
    await pay(owner, { studentId: s.id, registrationId: s.registrationId, amountMinor: 100_000, paidOn: '2024-03-31' }).expect(201);
    const wrong = await pay(owner, { studentId: s.id, registrationId: s.registrationId, amountMinor: 70_000, paidOn: '2024-03-10' }).expect(201);
    await api.post(`${v1}/admin/student-payments/${wrong.body.data.id}/void`).set(bearer(owner)).send({ reason: 'Mistake' }).expect(200);
    // 23:30 UTC on 31 March is already April in Ethiopia.
    await db.order.create({ data: { userId: owner.user.id, status: 'PAID', totalMinor: 40_000, paidAt: new Date('2024-03-15T10:00:00Z') } });
    await db.order.create({ data: { userId: owner.user.id, status: 'PAID', totalMinor: 5_000, paidAt: new Date('2024-03-31T23:30:00Z') } });
    await db.order.create({ data: { userId: owner.user.id, status: 'PENDING', totalMinor: 99_000 } });

    const categories = (await api.get(`${v1}/admin/finance/categories`).set(bearer(owner)).expect(200)).body.data as { id: string; kind: string; name: string }[];
    const add = (kind: string, name: string, amountMinor: number, extra: object = {}) => api.post(`${v1}/admin/finance/entries`).set(bearer(owner)).send({ kind, categoryId: categories.find((c) => c.kind === kind && c.name === name)!.id, amountMinor, occurredOn: '2024-03-05', description: name, ...extra });
    await add('INCOME', 'Grant', 500_000).expect(201);
    const rent = await add('EXPENSE', 'Rent', 80_000, { branchId: branch('SH') }).expect(201);
    const oops = await add('EXPENSE', 'Tax', 1_000).expect(201);
    await api.post(`${v1}/admin/finance/entries/${oops.body.data.id}/void`).set(bearer(owner)).send({ reason: 'Mistake' }).expect(200);
    expect((await api.post(`${v1}/admin/finance/entries`).set(bearer(owner)).send({ kind: 'INCOME', categoryId: rent.body.data.category.id, amountMinor: 100, occurredOn: '2024-03-05', description: 'Wrong kind' })).status).toBe(400);

    const all = await report(owner);
    expect(all.totals).toEqual({ studentPaymentsMinor: 100_000, onlineMinor: 45_000, refundsMinor: 0, otherIncomeMinor: 500_000, incomeMinor: 645_000, expenseMinor: 80_000, netMinor: 565_000 });
    expect(all.months.map((m: { month: string; netMinor: number }) => [m.month, m.netMinor])).toEqual([['2024-02', 0], [month, 560_000], ['2024-04', 5_000]]);
    expect(all.branches.reduce((t: number, b: { netMinor: number }) => t + b.netMinor, 0)).toBe(565_000);
    expect(all.income.reduce((t: number, c: { totalMinor: number }) => t + c.totalMinor, 0)).toBe(645_000);
    expect(all.expenses).toEqual([{ name: 'Rent', totalMinor: 80_000 }]);
    expect((await report(owner, branch('SH'))).totals).toMatchObject({ studentPaymentsMinor: 100_000, onlineMinor: 0, otherIncomeMinor: 0, expenseMinor: 80_000, netMinor: 20_000 });
    expect((await api.get(`${v1}/admin/finance/entries/totals?from=2024-03-01&to=2024-03-31`).set(bearer(owner)).expect(200)).body.data).toMatchObject({ incomeMinor: 500_000, expenseMinor: 80_000, count: 2 });
  });
});

describe('live updates', () => {
  it('tells only the right people, and only with a valid ticket', async () => {
    const server = createServer(app);
    const live = attachRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const open = (ticket: string) => {
      const heard: string[] = [];
      const socket = io(url, { path: '/live', auth: { ticket }, transports: ['websocket'], reconnection: false });
      socket.on('changed', (topic: string) => heard.push(topic));
      return new Promise<{ heard: string[]; close: () => void }>((resolve, reject) => {
        socket.on('connect', () => resolve({ heard, close: () => socket.close() }));
        socket.on('connect_error', (err) => {
          socket.close();
          reject(err);
        });
      });
    };
    const ticket = async (s: Session) => (await api.post(`${v1}/me/live-ticket`).set(bearer(s)).expect(200)).body.data.ticket as string;
    const learner = await register('Live Learner', 'live@kstuppl.test');
    const shireTicket = await ticket(shire);
    await expect(open('nonsense')).rejects.toThrow('Ticket');
    await expect(open(shire.token)).rejects.toThrow('Ticket'); // an access token is not a ticket
    expect((await api.get(`${v1}/me`).set({ Authorization: `Bearer ${shireTicket}` })).status).toBe(401); // and a ticket is not an access token

    const [a, b, c] = await Promise.all([open(await ticket(owner)), open(shireTicket), open(await ticket(learner))]);
    await newStudent(owner, { fullName: 'Live Mekelle', branchId: branch('MK') });
    await newStudent(shire, { fullName: 'Live Shire' });
    await api.get(`${v1}/me`).set(bearer(learner)).expect(200);
    await new Promise((r) => setTimeout(r, 300));
    expect(a.heard.filter((t) => t === 'students')).toHaveLength(2);
    expect(b.heard.filter((t) => t === 'students')).toHaveLength(1);
    expect(c.heard).toEqual([]);
    for (const s of [a, b, c]) s.close();
    await live.close();
  });
});
