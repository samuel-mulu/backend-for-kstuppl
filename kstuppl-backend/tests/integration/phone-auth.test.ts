import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { memoryOutbox } from '../../src/integrations/email.js';
import { smsOutbox } from '../../src/integrations/sms.js';
import { initializeTransaction } from '../../src/integrations/chapa.js';
import { OWNER, api, bearer, contact, lastCode, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
const intl = (local: string) => `251${local.slice(1)}`;
/** Lets a test ask for another code at once instead of waiting a minute. */
const skipWait = (phone: string) => db.otpCode.updateMany({ where: { phone: intl(phone) }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } });
const codesTo = (phone: string) => smsOutbox.filter((m) => m.to === intl(phone)).length;

let owner: Session;
let branchId: string;

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branchId = (await contact()).branchId;
});

afterAll(async () => {
  await db.$disconnect();
});

describe('signing up and in with a phone number', () => {
  it('creates an account with a phone code and no email, and signs in with the number written any way', async () => {
    const phone = nextPhone();
    const s = await register('Phone Only Learner', null, 'Phone-Learner-2026', { phone });
    expect(s.user).toMatchObject({ email: null, phone: intl(phone), phoneVerified: true, emailVerified: false, verified: true });
    const record = await api.get(`${v1}/me/student`).set(bearer(s)).expect(200);
    expect(record.body.data).toMatchObject({ phone: intl(phone) });

    for (const written of [phone, `+251 ${phone.slice(1, 4)} ${phone.slice(4)}`, intl(phone)]) {
      const res = await api.post(`${v1}/auth/login`).send({ login: written, password: 'Phone-Learner-2026' });
      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(s.user.id);
    }
    const wrong = await api.post(`${v1}/auth/login`).send({ login: phone, password: 'not-the-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.message).toBe('Phone number or password is incorrect');
    // Email accounts sign in through the same field, and older clients may still send `email`.
    expect((await api.post(`${v1}/auth/login`).send({ login: OWNER.email, password: OWNER.password })).status).toBe(200);
    expect((await api.post(`${v1}/auth/login`).send({ email: OWNER.email, password: OWNER.password })).status).toBe(200);
  });

  it('refuses a wrong, old, expired or over-tried code and limits how often codes are sent', async () => {
    const phone = nextPhone();
    const base = { name: 'Code Checker', password: 'Code-Checker-2026', ageConfirmed: true, phone, branchId };
    await api.post(`${v1}/auth/register/code`).send({ phone }).expect(200);
    const first = lastCode(phone);
    const again = await api.post(`${v1}/auth/register/code`).send({ phone });
    expect(again.status).toBe(429);
    expect(again.body.error.details.retryAfterSeconds).toBeGreaterThan(50);

    const wrongCode = first === '000000' ? '111111' : '000000';
    const wrong = await api.post(`${v1}/auth/register`).send({ ...base, code: wrongCode });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0].path).toBe('code');
    expect((await api.post(`${v1}/auth/register`).send(base)).status).toBe(400); // no code at all

    // A new code replaces the old one.
    await skipWait(phone);
    await api.post(`${v1}/auth/register/code`).send({ phone }).expect(200);
    const second = lastCode(phone);
    if (second !== first) expect((await api.post(`${v1}/auth/register`).send({ ...base, code: first })).status).toBe(400);

    // Five tries in all, even when the fifth is right.
    const tries = await db.otpCode.findFirstOrThrow({ where: { phone: intl(phone), usedAt: null } });
    await db.otpCode.update({ where: { id: tries.id }, data: { attempts: 5 } });
    const spent = await api.post(`${v1}/auth/register`).send({ ...base, code: second });
    expect(spent.status).toBe(400);
    expect(spent.body.error.message).toMatch(/Too many wrong tries/);

    // An expired code is refused.
    await skipWait(phone);
    await api.post(`${v1}/auth/register/code`).send({ phone }).expect(200);
    await db.otpCode.updateMany({ where: { phone: intl(phone), usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await api.post(`${v1}/auth/register`).send({ ...base, code: lastCode(phone) })).status).toBe(400);

    // No more than 5 codes an hour for one number.
    await skipWait(phone);
    await api.post(`${v1}/auth/register/code`).send({ phone }).expect(200);
    await skipWait(phone);
    await api.post(`${v1}/auth/register/code`).send({ phone }).expect(200);
    await db.otpCode.updateMany({ where: { phone: intl(phone) }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } });
    const capped = await api.post(`${v1}/auth/register/code`).send({ phone });
    expect(capped.status).toBe(429);
    expect(capped.body.error.message).toMatch(/Too many codes/);

    // Only the keyed hash is stored, never the code.
    const stored = await db.otpCode.findMany({ where: { phone: intl(phone) } });
    expect(stored.every((c) => /^[0-9a-f]{64}$/.test(c.codeHash))).toBe(true);
  });

  it('says early when the phone or email already has an account, and only texts Ethiopian mobiles', async () => {
    const phone = nextPhone();
    await register('Taken Phone', 'taken-phone@kstuppl.test', 'Taken-Phone-2026', { phone });
    const byPhone = await api.post(`${v1}/auth/register/code`).send({ phone });
    expect(byPhone.status).toBe(409);
    expect(byPhone.body.error.details[0].path).toBe('phone');
    const byEmail = await api.post(`${v1}/auth/register/code`).send({ phone: nextPhone(), email: 'TAKEN-PHONE@kstuppl.test' });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.error.details[0].path).toBe('email');
    const landline = await api.post(`${v1}/auth/register/code`).send({ phone: '0111234567' });
    expect(landline.status).toBe(400);
    expect(landline.body.error.details[0].path).toBe('phone');
  });

  it('connects the office record with the same phone and name, and keeps a different name apart', async () => {
    const phone = nextPhone();
    const office = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: 'Hanna Office Record', phone, branchId }).expect(201);
    const sibling = await register('Dawit Same Phone', null, 'Sibling-Pass-2026', { phone });
    const siblingRecord = await api.get(`${v1}/me/student`).set(bearer(sibling)).expect(200);
    expect(siblingRecord.body.data.id).not.toBe(office.body.data.id);

    const phone2 = nextPhone();
    const office2 = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: 'Selam Office Record', phone: phone2, branchId }).expect(201);
    const owner2 = await register('selam office record', null, 'Selam-Pass-2026', { phone: phone2 });
    const linked = await api.get(`${v1}/me/student`).set(bearer(owner2)).expect(200);
    expect(linked.body.data.id).toBe(office2.body.data.id);
  });
});

describe('forgotten passwords by SMS code', () => {
  it('answers the same for unknown numbers, texts real ones and resets with the code', async () => {
    const phone = nextPhone();
    const s = await register('Reset By Phone', null, 'Before-Reset-2026', { phone });
    const unknownPhone = nextPhone();
    const before = codesTo(phone);
    const unknown = await api.post(`${v1}/auth/forgot-password`).send({ login: unknownPhone });
    const known = await api.post(`${v1}/auth/forgot-password`).send({ login: phone });
    expect(unknown.status).toBe(202);
    expect(known.status).toBe(202);
    expect(Object.keys(unknown.body.data).sort()).toEqual(Object.keys(known.body.data).sort());
    expect(known.body.data.channel).toBe('sms');
    await vi.waitFor(() => expect(codesTo(phone)).toBe(before + 1)); // texted in the background
    expect(codesTo(unknownPhone)).toBe(0);

    const code = /\b(\d{6})\b/.exec(smsOutbox.filter((m) => m.to === intl(phone)).at(-1)!.text)![1];
    expect((await api.post(`${v1}/auth/reset-password/code`).send({ phone, code: code === '000000' ? '111111' : '000000', password: 'After-Reset-2026' })).status).toBe(400);
    await api.post(`${v1}/auth/reset-password/code`).send({ phone, code, password: 'After-Reset-2026' }).expect(204);
    expect((await api.post(`${v1}/auth/reset-password/code`).send({ phone, code, password: 'Third-Reset-2026' })).status).toBe(400);
    expect((await api.get(`${v1}/me`).set(bearer(s))).status).toBe(401); // other sessions end
    expect((await api.post(`${v1}/auth/login`).send({ login: phone, password: 'Before-Reset-2026' })).status).toBe(401);
    expect((await api.post(`${v1}/auth/login`).send({ login: phone, password: 'After-Reset-2026' })).status).toBe(200);
  });

  it('still sends email reset links, without telling whether the account exists', async () => {
    await register('Reset By Email', 'reset-email@kstuppl.test');
    const res = await api.post(`${v1}/auth/forgot-password`).send({ login: 'reset-email@kstuppl.test' });
    expect(res.status).toBe(202);
    expect(res.body.data.channel).toBe('email');
    const mail = memoryOutbox.filter((m) => m.to === 'reset-email@kstuppl.test').at(-1)!;
    expect(mail.subject).toBe('Reset your password');
    await api.post(`${v1}/auth/reset-password`).send({ token: tokenFrom(/https?:\/\/\S+/.exec(mail.text)![0]), password: 'Email-Reset-2026' }).expect(204);
    expect((await api.post(`${v1}/auth/forgot-password`).send({ login: 'not a phone' })).status).toBe(400);
  });
});

describe('adding a phone or an email to an account', () => {
  it('adds a phone with the password and a code, then signs in with it', async () => {
    const s = await register('Adds Phone', 'adds-phone@kstuppl.test', 'Adds-Phone-2026');
    const phone = nextPhone();
    expect((await api.post(`${v1}/auth/phone/code`).set(bearer(s)).send({ phone, password: 'wrong-password' })).status).toBe(400);
    expect(codesTo(phone)).toBe(0);
    const takenBy = await register('Has That Phone', null, 'Has-Phone-2026');
    expect((await api.post(`${v1}/auth/phone/code`).set(bearer(s)).send({ phone: takenBy.user.phone, password: 'Adds-Phone-2026' })).status).toBe(409);

    await api.post(`${v1}/auth/phone/code`).set(bearer(s)).send({ phone, password: 'Adds-Phone-2026' }).expect(200);
    const saved = await api.post(`${v1}/auth/phone`).set(bearer(s)).send({ phone, code: lastCode(phone) }).expect(200);
    expect(saved.body.data).toMatchObject({ phone: intl(phone), phoneVerified: true });
    expect((await api.post(`${v1}/auth/login`).send({ login: phone, password: 'Adds-Phone-2026' })).status).toBe(200);
  });

  it('lets a phone-only learner add an email and confirm it', async () => {
    const s = await register('Adds Email', null, 'Adds-Email-2026');
    expect((await api.post(`${v1}/auth/email`).set(bearer(s)).send({ email: OWNER.email, password: 'Adds-Email-2026' })).status).toBe(409);
    const added = await api.post(`${v1}/auth/email`).set(bearer(s)).send({ email: 'added-later@kstuppl.test', password: 'Adds-Email-2026' }).expect(200);
    expect(added.body.data).toMatchObject({ email: 'added-later@kstuppl.test', emailVerified: false, emailSent: true });
    const mail = memoryOutbox.filter((m) => m.to === 'added-later@kstuppl.test').at(-1)!;
    await api.post(`${v1}/auth/verify-email`).send({ token: tokenFrom(/https?:\/\/\S+/.exec(mail.text)![0]) }).expect(204);
    expect((await api.get(`${v1}/me`).set(bearer(s))).body.data).toMatchObject({ emailVerified: true, phoneVerified: true });
  });
});

describe('office logins for students without email', () => {
  it('creates a phone account, texts the link, and the phone is confirmed when the password is set', async () => {
    const phone = nextPhone();
    const created = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: 'Office Phone Student', phone, branchId, dateOfBirth: '2000-01-01', createLogin: true }).expect(201);
    expect(created.body.data.login).toMatchObject({ emailSent: false, smsSent: true });
    const token = tokenFrom(created.body.data.login.inviteUrl);
    const session = await api.post(`${v1}/auth/accept-invite`).send({ token, password: 'Office-Phone-2026' }).expect(200);
    expect(session.body.data.user).toMatchObject({ email: null, phone: intl(phone), phoneVerified: true });
    expect((await api.post(`${v1}/auth/login`).send({ login: phone, password: 'Office-Phone-2026' })).status).toBe(200);
  });
});

describe('when text messages are switched off', () => {
  it('asks for an email at sign-up and does not save an unproven phone on the account', async () => {
    const before = env.SMS_TRANSPORT;
    env.SMS_TRANSPORT = 'disabled';
    try {
      expect((await api.get(`${v1}/settings/public`)).body.data.phoneSignIn).toBe(false);
      const phone = nextPhone();
      const body = { name: 'No Sms Learner', password: 'No-Sms-Learner-2026', ageConfirmed: true, phone, branchId };
      const missing = await api.post(`${v1}/auth/register`).send(body);
      expect(missing.status).toBe(400);
      expect(missing.body.error.details[0].path).toBe('email');
      const made = await api.post(`${v1}/auth/register`).send({ ...body, email: 'no-sms@kstuppl.test' }).expect(201);
      expect(made.body.data.user).toMatchObject({ phone: null, phoneVerified: false, verified: false });
      expect((await api.post(`${v1}/auth/register/code`).send({ phone: nextPhone() })).status).toBe(503);
    } finally {
      env.SMS_TRANSPORT = before;
    }
    expect((await api.get(`${v1}/settings/public`)).body.data.phoneSignIn).toBe(true);
  });
});

describe('Chapa and email for phone accounts', () => {
  it('starts a Chapa payment with the local phone number when there is no email', async () => {
    const before = env.CHAPA_SECRET_KEY;
    env.CHAPA_SECRET_KEY = 'CHAPA_TEST_unit';
    let sent: Record<string, unknown> = {};
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ status: 'success', data: { checkout_url: 'https://checkout.chapa.global/x' } }), { status: 200 });
    });
    try {
      await initializeTransaction({ txRef: 'KS-T', idempotencyKey: 'k', amountMinor: 1000, currency: 'ETB', email: null, phone: '251911223344', firstName: 'A', lastName: 'B', title: 't', description: 'd', returnUrl: 'https://x/r', orderId: 'o' });
      expect(sent).toMatchObject({ amount: 1000, customer: { phone_number: '+251911223344' } });
      expect(sent.customer).not.toHaveProperty('email');
    } finally {
      spy.mockRestore();
      env.CHAPA_SECRET_KEY = before;
    }
  });

  it('sends the administrator a test email and explains a switched-off mailer', async () => {
    const ok = await api.post(`${v1}/admin/email/test`).set(bearer(owner)).send({ to: 'mail-check@kstuppl.test' }).expect(200);
    expect(ok.body.data.sent).toBe(true);
    expect(memoryOutbox.at(-1)).toMatchObject({ to: 'mail-check@kstuppl.test', subject: 'Test email from PERFECT KSTUPPL' });
    const learner = await register('Not Admin', null);
    expect((await api.post(`${v1}/admin/email/test`).set(bearer(learner)).send({ to: 'x@kstuppl.test' })).status).toBe(403);
    const before = env.EMAIL_TRANSPORT;
    env.EMAIL_TRANSPORT = 'disabled';
    try {
      expect((await api.post(`${v1}/admin/email/test`).set(bearer(owner)).send({ to: 'x@kstuppl.test' })).status).toBe(503);
    } finally {
      env.EMAIL_TRANSPORT = before;
    }
  });
});
