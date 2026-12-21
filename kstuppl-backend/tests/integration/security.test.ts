import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/config/db.js';
import { memoryOutbox } from '../../src/integrations/email.js';
import { OWNER, api, bearer, contact, login, register, tokenFrom } from '../helpers.js';

afterAll(async () => {
  await db.$disconnect();
});

describe('authentication and sessions', () => {
  it('rejects weak passwords, missing age confirmation and duplicate accounts', async () => {
    const details = await contact();
    const send = (body: object) => api.post('/api/v1/auth/register').send({ name: 'A Person', password: 'Long-enough-2026', ageConfirmed: true, ...details, ...body });
    const rejected = async (body: object, field: string) => {
      const res = await send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual([field]);
    };
    await rejected({ email: 'weak@kstuppl.test', password: 'short' }, 'password');
    await rejected({ email: 'age@kstuppl.test', ageConfirmed: undefined }, 'ageConfirmed');
    await rejected({ email: 'phone@kstuppl.test', phone: '12345' }, 'phone');
    await rejected({ email: 'branch@kstuppl.test', branchId: undefined }, 'branchId');
    await register('Dup Person', 'dup@kstuppl.test');
    const dup = await send({ email: 'DUP@kstuppl.test' });
    expect(dup.status).toBe(409);
  });

  it('returns the same error for unknown emails and wrong passwords', async () => {
    const unknown = await api.post('/api/v1/auth/login').send({ email: 'nobody@kstuppl.test', password: 'whatever-123' });
    const wrong = await api.post('/api/v1/auth/login').send({ email: OWNER.email, password: 'whatever-123' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('never returns password hashes', async () => {
    const s = await login(OWNER.email, OWNER.password);
    const me = await api.get('/api/v1/me').set(bearer(s));
    expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|argon2/);
    const users = await api.get('/api/v1/admin/users').set(bearer(s));
    expect(JSON.stringify(users.body)).not.toMatch(/passwordHash|argon2/);
  });

  it('rotates refresh tokens and treats late reuse as theft', async () => {
    const s = await register('Rotation Learner', 'rotate@kstuppl.test');
    const first = await api.post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(first.status).toBe(200);
    expect(first.body.data.refreshToken).not.toBe(s.refreshToken);
    // A concurrent duplicate within the race window is rejected without ending the session.
    const race = await api.post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(race.status).toBe(401);
    const stillValid = await api.post('/api/v1/auth/refresh').send({ refreshToken: first.body.data.refreshToken });
    expect(stillValid.status).toBe(200);
    // Reuse long after rotation revokes the entire family.
    await db.session.updateMany({ where: { userId: s.user.id, replacedAt: { not: null } }, data: { replacedAt: new Date(Date.now() - 5 * 60_000) } });
    const theft = await api.post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(theft.status).toBe(401);
    const afterTheft = await api.post('/api/v1/auth/refresh').send({ refreshToken: stillValid.body.data.refreshToken });
    expect(afterTheft.status).toBe(401);
    const me = await api.get('/api/v1/me').set({ Authorization: `Bearer ${stillValid.body.data.accessToken}` });
    expect(me.status).toBe(401);
  });

  it('logout ends the session immediately, including the access token', async () => {
    const s = await register('Logout Learner', 'logout@kstuppl.test');
    await api.post('/api/v1/auth/logout').send({ refreshToken: s.refreshToken }).expect(204);
    expect((await api.get('/api/v1/me').set(bearer(s))).status).toBe(401);
  });

  it('verifies email and resets passwords with single-use tokens', async () => {
    const s = await register('Verify Learner', 'verify@kstuppl.test');
    const mail = memoryOutbox.filter((m) => m.to === 'verify@kstuppl.test').at(-1)!;
    const token = tokenFrom(/https?:\/\/\S+/.exec(mail.text)![0]);
    await api.post('/api/v1/auth/verify-email').send({ token }).expect(204);
    expect((await api.post('/api/v1/auth/verify-email').send({ token })).status).toBe(400);
    expect((await api.get('/api/v1/me').set(bearer(s))).body.data.emailVerified).toBe(true);

    const accepted = await api.post('/api/v1/auth/forgot-password').send({ email: 'verify@kstuppl.test' });
    expect(accepted.status).toBe(202);
    const unknown = await api.post('/api/v1/auth/forgot-password').send({ email: 'missing@kstuppl.test' });
    expect(unknown.status).toBe(202);
    const reset = memoryOutbox.filter((m) => m.to === 'verify@kstuppl.test' && m.subject.includes('Reset')).at(-1)!;
    const resetToken = tokenFrom(/https?:\/\/\S+/.exec(reset.text)![0]);
    await api.post('/api/v1/auth/reset-password').send({ token: resetToken, password: 'Brand-New-Pass-2026' }).expect(204);
    expect((await api.get('/api/v1/me').set(bearer(s))).status).toBe(401);
    await login('verify@kstuppl.test', 'Brand-New-Pass-2026');
  });

  it('rejects tampered and missing access tokens', async () => {
    expect((await api.get('/api/v1/me')).status).toBe(401);
    expect((await api.get('/api/v1/me').set({ Authorization: 'Bearer not.a.jwt' })).status).toBe(401);
  });
});

describe('authorization', () => {
  it('keeps students out of administrative and instructor APIs', async () => {
    const s = await register('Curious Learner', 'curious@kstuppl.test');
    for (const path of ['/api/v1/admin/users', '/api/v1/admin/overview', '/api/v1/admin/orders', '/api/v1/admin/audit-logs', '/api/v1/admin/settings']) {
      expect((await api.get(path).set(bearer(s))).status, path).toBe(403);
    }
    expect((await api.post('/api/v1/instructor/courses').set(bearer(s)).send({ title: 'Sneaky course' })).status).toBe(403);
    const target = await db.user.findUniqueOrThrow({ where: { email: 'curious@kstuppl.test' } });
    expect((await api.post(`/api/v1/admin/users/${target.id}/roles`).set(bearer(s)).send({ role: 'SUPER_ADMIN' })).status).toBe(403);
  });

  it('lets the super admin manage administrator permissions and enforces them', async () => {
    const owner = await login(OWNER.email, OWNER.password);
    const invite = await api.post('/api/v1/admin/invitations').set(bearer(owner)).send({ name: 'Finance Admin', email: 'finance@kstuppl.test', role: 'ADMIN' });
    await api.post('/api/v1/auth/accept-invite').send({ token: tokenFrom(invite.body.data.inviteUrl), password: 'Finance-Pass-2026' }).expect(200);
    const admin = await login('finance@kstuppl.test', 'Finance-Pass-2026');
    expect((await api.get('/api/v1/admin/orders').set(bearer(admin))).status).toBe(200);
    expect((await api.get('/api/v1/admin/audit-logs').set(bearer(admin))).status).toBe(403);
    const current = (await api.get('/api/v1/admin/permissions').set(bearer(owner))).body.data.admin as string[];
    await api.put('/api/v1/admin/permissions').set(bearer(owner)).send({ permissions: current.filter((p) => p !== 'finance.view') }).expect(200);
    expect((await api.get('/api/v1/admin/orders').set(bearer(admin))).status).toBe(403);
    await api.put('/api/v1/admin/permissions').set(bearer(owner)).send({ permissions: current }).expect(200);
  });

  it('protects the last super administrator', async () => {
    const owner = await login(OWNER.email, OWNER.password);
    const res = await api.delete(`/api/v1/admin/users/${owner.user.id}/roles/SUPER_ADMIN`).set(bearer(owner));
    expect(res.status).toBe(403);
  });

  it('suspension ends sessions immediately', async () => {
    const owner = await login(OWNER.email, OWNER.password);
    const s = await register('Suspended Learner', 'suspended@kstuppl.test');
    await api.patch(`/api/v1/admin/users/${s.user.id}/status`).set(bearer(owner)).send({ status: 'SUSPENDED', reason: 'Policy violation' }).expect(200);
    expect((await api.get('/api/v1/me').set(bearer(s))).status).toBe(401);
    expect((await api.post('/api/v1/auth/login').send({ email: 'suspended@kstuppl.test', password: 'Learner-Pass-2026' })).status).toBe(403);
  });
});

describe('input handling', () => {
  it('returns structured validation errors with a request id', async () => {
    const res = await api.get('/api/v1/courses').query({ limit: 5000 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.requestId).toBeTruthy();
    const badId = await api.get('/api/v1/learn/lessons/not-a-uuid').set(bearer(await register('Id Learner', 'ids@kstuppl.test')));
    expect(badId.status).toBe(400);
    const malformed = await api.post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(malformed.status).toBe(400);
  });

  it('accepts and stores Ethiopic text', async () => {
    const s = await register('ሐና ተስፋዬ', 'ethiopic@kstuppl.test');
    const me = await api.get('/api/v1/me').set(bearer(s));
    expect(me.body.data.name).toBe('ሐና ተስፋዬ');
  });

  it('accepts contact messages from visitors', async () => {
    const res = await api.post('/api/v1/contact').send({ name: 'Visitor', email: 'visitor@kstuppl.test', topic: 'General', message: 'I would like to know more about TVET courses.' });
    expect(res.status).toBe(201);
  });
});

describe('web gateway client IP', () => {
  const GATEWAY = 'test-gateway-secret-that-is-long-enough-123';
  const sessionIp = async (headers: Record<string, string>) => {
    const res = await api.post('/api/v1/auth/login').set(headers).send({ email: OWNER.email, password: OWNER.password });
    expect(res.status).toBe(200);
    const session = await db.session.findFirst({ where: { user: { email: OWNER.email } }, orderBy: { createdAt: 'desc' } });
    return session?.ipAddress;
  };

  it('uses the visitor IP reported by the gateway only when the secret matches', async () => {
    expect(await sessionIp({ 'x-gateway-secret': GATEWAY, 'x-client-ip': '203.0.113.7' })).toBe('203.0.113.7');
    expect(await sessionIp({ 'x-gateway-secret': 'wrong-secret-of-the-same-length-000000000', 'x-client-ip': '203.0.113.8' })).not.toBe('203.0.113.8');
    expect(await sessionIp({ 'x-client-ip': '203.0.113.9' })).not.toBe('203.0.113.9');
    expect(await sessionIp({ 'x-gateway-secret': GATEWAY, 'x-client-ip': 'not-an-ip' })).not.toBe('not-an-ip');
  });
});
