import { randomUUID } from 'node:crypto';
import type { Role, TokenPurpose } from '@prisma/client';
import { db, type Tx } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { audit } from '../../common/audit.js';
import { AppError, badRequest, conflict, invalidState, unavailable } from '../../common/errors.js';
import { normalizePhone } from '../../common/phone.js';
import { burnPasswordCheck, hashPassword, randomToken, sha256, signAccessToken, verifyPassword } from '../../common/security.js';
import { permissionsFor } from '../../common/permissions.js';
import { sendEmail, templates } from '../../integrations/email.js';
import { publish } from '../realtime/bus.js';
import { welcomeSms } from '../sms/sms.service.js';
import { createStudentRecord, linkStudentByEmail, linkStudentByPhone } from '../students/student-records.js';
import { assertSmsPhone, checkCode, phoneCodesAvailable, sendCode, useCode } from './otp.js';

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

const TOKEN_TTL: Record<TokenPurpose, number> = {
  EMAIL_VERIFICATION: 48 * 3600_000,
  PASSWORD_RESET: 3600_000,
  ACCOUNT_INVITE: 7 * 24 * 3600_000,
};
/** Concurrent refreshes with the same token inside this window are treated as a benign race. */
const REFRESH_RACE_WINDOW_MS = 30_000;

/** The signed-in user's account summary used by every client. */
export async function getMe(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { roles: { select: { role: true } }, learnerProfile: { select: { onboardedAt: true } }, instructorProfile: { select: { status: true } }, staffBranch: { select: { id: true, name: true } } },
  });
  const roles = user.roles.map((r) => r.role);
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    name: user.name,
    locale: user.locale,
    roles,
    permissions: await permissionsFor(roles),
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    /** A confirmed email or phone number: needed before buying. */
    verified: Boolean(user.emailVerifiedAt || user.phoneVerifiedAt),
    onboarded: Boolean(user.learnerProfile?.onboardedAt),
    instructorStatus: user.instructorProfile?.status ?? null,
    /** The branch office work is limited to; null means every branch. */
    staffBranch: roles.includes('SUPER_ADMIN') ? null : user.staffBranch,
    createdAt: user.createdAt,
  };
}

async function issueSession(userId: string, client: ClientInfo, familyId: string = randomUUID(), tx: Tx | typeof db = db) {
  const refreshToken = randomToken(48);
  await tx.session.create({
    data: {
      userId,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000),
      ipAddress: client.ip?.slice(0, 64),
      userAgent: client.userAgent?.slice(0, 300),
    },
  });
  return { accessToken: signAccessToken(userId, familyId), refreshToken, accessTokenExpiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
}

export async function createToken(userId: string, purpose: TokenPurpose, tx: Tx | typeof db = db) {
  const token = randomToken(32);
  await tx.verificationToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
  await tx.verificationToken.create({ data: { userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]) } });
  return token;
}

async function consumeToken(token: string, purpose: TokenPurpose, tx: Tx) {
  const record = await tx.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.purpose !== purpose || record.usedAt || record.expiresAt < new Date()) {
    throw badRequest('This link is invalid or has expired. Please request a new one.');
  }
  const used = await tx.verificationToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) throw badRequest('This link has already been used.');
  return record;
}

export async function sendVerificationEmail(user: { id: string; name: string; email: string | null }) {
  if (!user.email) return false;
  const token = await createToken(user.id, 'EMAIL_VERIFICATION');
  const message = templates.verifyEmail(user.name, `${env.APP_ORIGIN}/verify-email?token=${token}`);
  return sendEmail({ to: user.email, ...message });
}

const taken = (field: 'email' | 'phone') =>
  new AppError(409, 'CONFLICT', `An account with this ${field === 'email' ? 'email' : 'phone number'} already exists. Sign in or reset your password.`, [{ path: field, message: 'Already used by an account' }]);

async function assertContactsFree(input: { email?: string | null; phone?: string | null }, exceptUserId?: string) {
  const [byEmail, byPhone] = await Promise.all([
    input.email ? db.user.findUnique({ where: { email: input.email }, select: { id: true } }) : null,
    input.phone ? db.user.findUnique({ where: { phone: input.phone }, select: { id: true } }) : null,
  ]);
  if (byEmail && byEmail.id !== exceptUserId) throw taken('email');
  if (byPhone && byPhone.id !== exceptUserId) throw taken('phone');
}

/** Reads a sign-in name: an email address or a phone number written any usual way. */
function parseLogin(login: string): { email: string } | { phone: string } | null {
  if (login.includes('@')) return { email: login.trim().toLowerCase() };
  const phone = normalizePhone(login);
  return phone ? { phone } : null;
}

/** Step 1 of signing up: checks the phone and email are free, then texts a code to the phone. */
export async function registerCode(input: { phone: string; email?: string }, client: ClientInfo) {
  assertSmsPhone(input.phone);
  await assertContactsFree(input);
  return sendCode(input.phone, 'REGISTER', client.ip);
}

/**
 * Creates a learner account. The phone number is proven with an SMS code whenever text messages are
 * available; then email is optional. Without SMS the account is confirmed by email as before.
 */
export async function register(input: { name: string; email?: string; password: string; phone: string; branchId: string; code?: string }, client: ClientInfo) {
  const byPhone = phoneCodesAvailable();
  if (byPhone) assertSmsPhone(input.phone);
  else if (!input.email) throw badRequest('Enter your email address', [{ path: 'email', message: 'Needed to confirm your account' }]);
  await assertContactsFree({ email: input.email, phone: byPhone ? input.phone : null });
  if (byPhone && !input.code) throw badRequest('Enter the 6-digit code we sent to your phone', [{ path: 'code', message: 'Enter the code' }]);
  const codeId = byPhone ? await checkCode(input.phone, 'REGISTER', input.code!) : null;
  const passwordHash = await hashPassword(input.password);
  const { user, student, linked } = await db.$transaction(async (tx) => {
    if (codeId) await useCode(tx, codeId);
    const created = await tx.user.create({
      data: {
        name: input.name,
        email: input.email ?? null,
        phone: codeId ? input.phone : null,
        phoneVerifiedAt: codeId ? new Date() : null,
        passwordHash,
        ageConfirmedAt: new Date(),
        roles: { create: { role: 'STUDENT' } },
        learnerProfile: { create: {} },
      },
    });
    await audit({ actorId: created.id, action: 'auth.register', entityType: 'User', entityId: created.id, ipAddress: client.ip, metadata: { phoneVerified: Boolean(codeId) } }, tx);
    // A proven phone connects the office record with the same phone and name straight away. An office
    // record with the same email is connected once the email is confirmed (see verifyEmail), so nobody
    // can claim another student's record.
    const linked = codeId ? await linkStudentByPhone(tx, { id: created.id, name: created.name, phone: input.phone }) : null;
    if (linked) await audit({ actorId: created.id, action: 'student.account_linked', entityType: 'Student', entityId: linked.id }, tx);
    const waiting = !linked && input.email ? await tx.student.findFirst({ where: { userId: null, email: { equals: input.email, mode: 'insensitive' } }, select: { id: true } }) : null;
    const student = linked || waiting ? null : await createStudentRecord(tx, { userId: created.id, fullName: input.name, email: input.email ?? null, phone: input.phone, branchId: input.branchId, source: 'SELF' });
    if (student) await audit({ actorId: created.id, action: 'student.self_register', entityType: 'Student', entityId: student.id, metadata: { studentNo: student.studentNo } }, tx);
    return { user: created, student, linked };
  });
  if (user.email) await sendVerificationEmail(user).catch((err: unknown) => logger.error({ err }, 'Verification email failed'));
  if (linked) publish({ topic: 'students', branchId: linked.branchId });
  if (student) {
    publish({ topic: 'students', branchId: student.branchId });
    await welcomeSms(student);
  }
  const tokens = await issueSession(user.id, client);
  return { ...tokens, user: await getMe(user.id) };
}

export async function login(input: { login: string; password: string }, client: ClientInfo) {
  const name = parseLogin(input.login);
  const viaPhone = Boolean(name && 'phone' in name);
  const wrong = () => new AppError(401, 'INVALID_CREDENTIALS', viaPhone ? 'Phone number or password is incorrect' : 'Email or password is incorrect');
  const user = !name ? null : 'email' in name ? await db.user.findUnique({ where: { email: name.email } }) : await db.user.findFirst({ where: { phone: name.phone, phoneVerifiedAt: { not: null } } });
  if (!user) {
    await burnPasswordCheck(input.password);
    throw wrong();
  }
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await audit({ actorId: user.id, action: 'auth.login_failed', entityType: 'User', entityId: user.id, ipAddress: client.ip });
    throw wrong();
  }
  if (user.status !== 'ACTIVE') throw new AppError(403, 'FORBIDDEN', 'This account is suspended. Contact support for help.');
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const tokens = await issueSession(user.id, client);
  return { ...tokens, user: await getMe(user.id) };
}

/**
 * Rotates a refresh token. Presenting a token that was already rotated (outside the short race
 * window used by concurrent tabs) is treated as theft and revokes the whole session family.
 */
export async function refresh(refreshToken: string, client: ClientInfo) {
  const now = new Date();
  const ended = () => new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
  const session = await db.session.findUnique({ where: { tokenHash: sha256(refreshToken) }, include: { user: { select: { status: true } } } });
  if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'ACTIVE') throw ended();
  if (session.replacedAt) {
    if (now.getTime() - session.replacedAt.getTime() > REFRESH_RACE_WINDOW_MS) {
      await db.$transaction(async (tx) => {
        await tx.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: now } });
        await audit({ actorId: session.userId, action: 'auth.refresh_reuse_detected', entityType: 'Session', entityId: session.familyId, ipAddress: client.ip }, tx);
      });
    }
    throw ended();
  }
  const tokens = await db.$transaction(async (tx) => {
    const marked = await tx.session.updateMany({ where: { id: session.id, replacedAt: null, revokedAt: null }, data: { replacedAt: now } });
    return marked.count === 1 ? issueSession(session.userId, client, session.familyId, tx) : null;
  });
  if (!tokens) throw ended();
  return tokens;
}

export async function logout(refreshToken: string) {
  const session = await db.session.findUnique({ where: { tokenHash: sha256(refreshToken) }, select: { familyId: true } });
  if (session) await db.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function verifyEmail(token: string) {
  await db.$transaction(async (tx) => {
    const record = await consumeToken(token, 'EMAIL_VERIFICATION', tx);
    await confirmEmail(tx, record.userId);
  });
}

/**
 * Marks the address a link was sent to as proven and connects the office record registered with it,
 * if there is one. Accounts without email got their link by SMS, so their phone is proven instead.
 */
async function confirmEmail(tx: Tx, userId: string, data: { passwordHash?: string } = {}) {
  const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, phone: true, phoneVerifiedAt: true } });
  const proven = current.email ? { emailVerifiedAt: new Date() } : current.phone && !current.phoneVerifiedAt ? { phoneVerifiedAt: new Date() } : {};
  const user = await tx.user.update({ where: { id: userId }, data: { ...data, ...proven } });
  const student = await linkStudentByEmail(tx, user);
  if (student) await audit({ actorId: userId, action: 'student.account_linked', entityType: 'Student', entityId: student.id }, tx);
}

export async function resendVerification(userId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.email) throw invalidState('Add an email address first');
  if (user.emailVerifiedAt) throw invalidState('Your email address is already confirmed');
  const sent = await sendVerificationEmail(user);
  if (!sent) throw new AppError(503, 'INTEGRATION_UNAVAILABLE', 'Email delivery is not available right now. Please try again later.');
}

/**
 * Starts a password reset by email link or SMS code. The answer is the same whether or not an account
 * exists, and the message is sent in the background so timing does not tell either.
 */
export async function forgotPassword(login: string, client: ClientInfo = {}) {
  const name = parseLogin(login);
  if (!name) throw badRequest('Enter a valid phone number or email address', [{ path: 'login', message: 'Enter your phone number or email' }]);
  if ('email' in name) {
    const user = await db.user.findUnique({ where: { email: name.email } });
    if (user?.email && user.status === 'ACTIVE') {
      const token = await createToken(user.id, 'PASSWORD_RESET');
      void sendEmail({ to: user.email, ...templates.resetPassword(user.name, `${env.APP_ORIGIN}/reset-password?token=${token}`) });
    }
    return { channel: 'email' as const };
  }
  assertSmsPhone(name.phone);
  if (!phoneCodesAvailable()) throw unavailable('Text messages are not available right now. Please use your email address instead.');
  const user = await db.user.findUnique({ where: { phone: name.phone }, select: { status: true } });
  if (user?.status === 'ACTIVE') {
    void sendCode(name.phone, 'PASSWORD_RESET', client.ip).catch((err: unknown) => logger.warn({ err: err instanceof AppError ? err.message : err }, 'Reset code not sent'));
  }
  return { channel: 'sms' as const, phone: name.phone, retryAfterSeconds: 60 };
}

/** Sets a new password with the SMS code. This also proves the phone of an account the office made. */
export async function resetPasswordWithCode(input: { phone: string; code: string; password: string }, client: ClientInfo) {
  const codeId = await checkCode(input.phone, 'PASSWORD_RESET', input.code);
  const passwordHash = await hashPassword(input.password);
  await db.$transaction(async (tx) => {
    await useCode(tx, codeId);
    const user = await tx.user.findUnique({ where: { phone: input.phone } });
    if (!user || user.status !== 'ACTIVE') throw badRequest('This code is wrong or has expired. Ask for a new code.', [{ path: 'code', message: 'Wrong or expired code' }]);
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, phoneVerifiedAt: user.phoneVerifiedAt ?? new Date() } });
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: user.id, action: 'auth.password_reset', entityType: 'User', entityId: user.id, ipAddress: client.ip, metadata: { channel: 'sms' } }, tx);
  });
}

async function assertPassword(userId: string, password: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, password))) throw new AppError(400, 'INVALID_CREDENTIALS', 'Your password is incorrect', [{ path: 'password', message: 'Incorrect password' }]);
  return user;
}

/** Texts a code to a new phone number for the signed-in account. Asks for the password first. */
export async function requestPhoneCode(userId: string, input: { phone: string; password: string }, client: ClientInfo) {
  const user = await assertPassword(userId, input.password);
  assertSmsPhone(input.phone);
  if (user.phone === input.phone && user.phoneVerifiedAt) throw invalidState('This phone number is already confirmed on your account');
  await assertContactsFree({ phone: input.phone }, userId);
  return sendCode(input.phone, 'PHONE_CHANGE', client.ip);
}

/** Saves the phone number once its code is entered. From then on it can be used to sign in. */
export async function confirmPhone(userId: string, input: { phone: string; code: string }, client: ClientInfo) {
  await assertContactsFree({ phone: input.phone }, userId);
  const codeId = await checkCode(input.phone, 'PHONE_CHANGE', input.code);
  await db.$transaction(async (tx) => {
    await useCode(tx, codeId);
    const before = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true } });
    await tx.user.update({ where: { id: userId }, data: { phone: input.phone, phoneVerifiedAt: new Date() } });
    await audit({ actorId: userId, action: 'auth.phone_changed', entityType: 'User', entityId: userId, ipAddress: client.ip, metadata: { added: !before.phone } }, tx);
  });
  return getMe(userId);
}

/** Adds (or corrects an unconfirmed) email address and sends the confirmation link. */
export async function addEmail(userId: string, input: { email: string; password: string }) {
  const user = await assertPassword(userId, input.password);
  if (user.email && user.emailVerifiedAt) throw invalidState('Your email address is already confirmed');
  await assertContactsFree({ email: input.email }, userId);
  const updated = await db.$transaction(async (tx) => {
    await tx.verificationToken.updateMany({ where: { userId, purpose: 'EMAIL_VERIFICATION', usedAt: null }, data: { usedAt: new Date() } });
    await audit({ actorId: userId, action: 'auth.email_added', entityType: 'User', entityId: userId }, tx);
    return tx.user.update({ where: { id: userId }, data: { email: input.email, emailVerifiedAt: null } });
  });
  const sent = await sendVerificationEmail(updated);
  return { ...(await getMe(userId)), emailSent: sent };
}

async function setPasswordWithToken(token: string, purpose: TokenPurpose, newPassword: string, client: ClientInfo) {
  const passwordHash = await hashPassword(newPassword);
  return db.$transaction(async (tx) => {
    const record = await consumeToken(token, purpose, tx);
    await confirmEmail(tx, record.userId, { passwordHash });
    await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: record.userId, action: purpose === 'ACCOUNT_INVITE' ? 'auth.invite_accepted' : 'auth.password_reset', entityType: 'User', entityId: record.userId, ipAddress: client.ip }, tx);
    return record.userId;
  });
}

export async function resetPassword(token: string, newPassword: string, client: ClientInfo) {
  await setPasswordWithToken(token, 'PASSWORD_RESET', newPassword, client);
}

export async function acceptInvite(token: string, newPassword: string, client: ClientInfo) {
  const userId = await setPasswordWithToken(token, 'ACCOUNT_INVITE', newPassword, client);
  const tokens = await issueSession(userId, client);
  return { ...tokens, user: await getMe(userId) };
}

export async function changePassword(userId: string, familyId: string, current: string, next: string, client: ClientInfo) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, current))) throw new AppError(400, 'INVALID_CREDENTIALS', 'Your current password is incorrect');
  const passwordHash = await hashPassword(next);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.updateMany({ where: { userId, familyId: { not: familyId }, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: userId, action: 'auth.password_changed', entityType: 'User', entityId: userId, ipAddress: client.ip }, tx);
  });
}

export async function listSessions(userId: string, currentFamilyId: string) {
  const sessions = await db.session.findMany({
    where: { userId, revokedAt: null, replacedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return sessions.map((s) => ({ id: s.familyId, lastActiveAt: s.createdAt, userAgent: s.userAgent, ipAddress: s.ipAddress, current: s.familyId === currentFamilyId }));
}

export async function revokeSession(userId: string, familyId: string) {
  await db.session.updateMany({ where: { userId, familyId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Creates a staff account (administrator, registrar or instructor) and returns a one-time password setup link. */
export async function inviteAccount(actorId: string, input: { name: string; email: string; role: Extract<Role, 'ADMIN' | 'REGISTRAR' | 'INSTRUCTOR'>; branchId?: string | null }) {
  const existing = await db.user.findUnique({ where: { email: input.email } });
  if (existing) throw conflict('An account with this email already exists. Grant the role from the user record instead.');
  const { user, token } = await db.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        name: input.name,
        email: input.email,
        roles: { create: [{ role: 'STUDENT' }, { role: input.role, grantedById: actorId }] },
        learnerProfile: { create: {} },
        staffBranchId: input.role === 'REGISTRAR' ? (input.branchId ?? null) : null,
        ...(input.role === 'INSTRUCTOR'
          ? { instructorProfile: { create: { headline: '', bio: '', expertise: '', status: 'APPROVED', reviewedById: actorId, reviewedAt: new Date() } } }
          : {}),
      },
    });
    await audit({ actorId, action: 'user.invite', entityType: 'User', entityId: created.id, metadata: { role: input.role, ...(input.branchId ? { branchId: input.branchId } : {}) } }, tx);
    return { user: created, token: await createToken(created.id, 'ACCOUNT_INVITE', tx) };
  });
  const inviteUrl = `${env.APP_ORIGIN}/accept-invite?token=${token}`;
  const emailSent = await sendEmail({ to: input.email, ...templates.invite(user.name, input.role, inviteUrl) });
  return { user: { id: user.id, name: user.name, email: user.email }, inviteUrl, emailSent };
}
