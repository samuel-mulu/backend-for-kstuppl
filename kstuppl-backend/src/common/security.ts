import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import argon2 from 'argon2';
import { env } from '../config/env.js';

const ARGON_OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string) => argon2.hash(password, ARGON_OPTIONS);
export async function verifyPassword(hash: string | null, password: string) {
  if (!hash) return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** A dummy hash so login timing does not reveal whether an email exists. */
let dummyHash: string | undefined;
export async function burnPasswordCheck(password: string) {
  dummyHash ??= await hashPassword('timing-equaliser-password');
  await verifyPassword(dummyHash, password);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const hmac = (secret: string, value: string | Buffer) => createHmac('sha256', secret).update(value).digest('hex');

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface AccessClaims {
  sub: string;
  sid: string;
}

export function signAccessToken(userId: string, familyId: string) {
  return jwt.sign({ sid: familyId }, env.accessSecret, {
    subject: userId,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    algorithm: 'HS256',
    issuer: 'kstuppl-api',
  });
}

export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    const payload = jwt.verify(token, env.accessSecret, { algorithms: ['HS256'], issuer: 'kstuppl-api' });
    if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}

/** Short human-friendly code without ambiguous characters, e.g. for certificate verification. */
export function humanCode(groups = 3, size = 4) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(groups * size);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return Array.from({ length: groups }, (_, i) => chars.slice(i * size, (i + 1) * size).join('')).join('-');
}

export const LIVE_TICKET_SECONDS = 60;
/** Another issuer than access tokens, so neither can ever be used in place of the other. */
const LIVE_ISSUER = 'kstuppl-live';

export const signLiveTicket = (userId: string, familyId: string) => jwt.sign({ sid: familyId }, env.accessSecret, { subject: userId, expiresIn: LIVE_TICKET_SECONDS, algorithm: 'HS256', issuer: LIVE_ISSUER });

export function verifyLiveTicket(ticket: string): AccessClaims | null {
  try {
    const payload = jwt.verify(ticket, env.accessSecret, { algorithms: ['HS256'], issuer: LIVE_ISSUER });
    if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}
