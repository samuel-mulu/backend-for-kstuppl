import { randomInt } from 'node:crypto';
import type { OtpPurpose } from '@prisma/client';
import { db, lockKey, type Tx } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError, badRequest, unavailable } from '../../common/errors.js';
import { canReceiveSms } from '../../common/phone.js';
import { hmac, safeEqual } from '../../common/security.js';
import { deliverSms, smsEnabled } from '../../integrations/sms.js';

/**
 * One-time codes sent by SMS (Geez SMS in production). A code is 6 digits, lives 10 minutes, dies
 * after 5 tries and is stored only as a keyed hash. Sending is limited per number so nobody can
 * spend the SMS credit: one code a minute, 5 an hour, 10 a day, whatever the purpose.
 */
export const CODE_TTL_MS = 10 * 60_000;
export const RESEND_AFTER_SECONDS = 60;
const MAX_TRIES = 5;
const PER_HOUR = 5;
const PER_DAY = 10;

const hashCode = (phone: string, purpose: OtpPurpose, code: string) => hmac(env.accessSecret, `otp:${purpose}:${phone}:${code}`);
const wrongCode = () => badRequest('This code is wrong or has expired. Ask for a new code.', [{ path: 'code', message: 'Wrong or expired code' }]);

/** Phone sign-in needs a way to send text messages. */
export const phoneCodesAvailable = () => smsEnabled();

export function assertSmsPhone(phone: string) {
  if (!canReceiveSms(phone)) throw badRequest('Use an Ethiopian mobile number, for example 0911 223 344', [{ path: 'phone', message: 'Use an Ethiopian mobile number (09… or 07…)' }]);
}

/** Creates and texts a new code. Earlier codes for the same number and purpose stop working. */
export async function sendCode(phone: string, purpose: OtpPurpose, ip?: string) {
  if (!phoneCodesAvailable()) throw unavailable('Text messages are not available right now. Please use your email address instead.');
  assertSmsPhone(phone);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.$transaction(async (tx) => {
    await lockKey(tx, 'otp', phone);
    const now = Date.now();
    const recent = await tx.otpCode.findMany({ where: { phone, createdAt: { gt: new Date(now - 86400_000) } }, select: { purpose: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
    const last = recent.find((r) => r.purpose === purpose);
    const wait = last ? Math.ceil((last.createdAt.getTime() + RESEND_AFTER_SECONDS * 1000 - now) / 1000) : 0;
    if (wait > 0) throw new AppError(429, 'RATE_LIMITED', `Please wait ${wait} seconds before asking for a new code.`, { retryAfterSeconds: wait });
    if (recent.length >= PER_DAY || recent.filter((r) => r.createdAt.getTime() > now - 3600_000).length >= PER_HOUR) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many codes were sent to this number. Please try again later.');
    }
    await tx.otpCode.updateMany({ where: { phone, purpose, usedAt: null }, data: { usedAt: new Date() } });
    await tx.otpCode.create({ data: { phone, purpose, codeHash: hashCode(phone, purpose, code), expiresAt: new Date(now + CODE_TTL_MS), ipAddress: ip?.slice(0, 64) } });
  });
  const sent = await deliverSms(phone, `${code} is your PERFECT KSTUPPL code. It expires in 10 minutes. Never share it with anyone.`);
  if (!sent.ok) {
    logger.warn({ purpose, reason: sent.error }, 'Code SMS was not delivered');
    throw new AppError(502, 'INTEGRATION_FAILED', 'The code could not be sent. Please try again in a minute.');
  }
  return { sentTo: phone, retryAfterSeconds: RESEND_AFTER_SECONDS, expiresInSeconds: CODE_TTL_MS / 1000 };
}

/**
 * Checks a code and returns its id. Every try is counted at once (outside the caller's transaction),
 * so a failed request cannot undo the count. The caller marks the code used with `useCode` inside its
 * own transaction: if that work fails, the code can be tried again.
 */
export async function checkCode(phone: string, purpose: OtpPurpose, code: string) {
  const record = await db.otpCode.findFirst({ where: { phone, purpose, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
  if (!record) throw wrongCode();
  const counted = await db.otpCode.updateMany({ where: { id: record.id, attempts: { lt: MAX_TRIES } }, data: { attempts: { increment: 1 } } });
  if (counted.count !== 1) throw badRequest('Too many wrong tries. Ask for a new code.', [{ path: 'code', message: 'Ask for a new code' }]);
  if (!safeEqual(record.codeHash, hashCode(phone, purpose, code))) throw wrongCode();
  return record.id;
}

export async function useCode(tx: Tx, id: string) {
  const used = await tx.otpCode.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) throw wrongCode();
}
