import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError, unavailable } from '../common/errors.js';
import { hmac, safeEqual } from '../common/security.js';
import { decimalToMinor, minorToDecimal } from '../common/text.js';

/**
 * Chapa payment gateway (https://developer.chapa.co). Test-mode keys (CHASECK_TEST-…) use Chapa's
 * sandbox; live keys charge real money. Success is only ever established by server-side verification.
 */

export interface InitializeInput {
  txRef: string;
  amountMinor: number;
  currency: 'ETB';
  /** Either may be missing: students can sign up with a phone number only. */
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
  title: string;
  description: string;
  callbackUrl: string;
  returnUrl: string;
}

export interface VerifiedTransaction {
  status: 'success' | 'failed' | 'pending';
  txRef: string;
  reference: string | null;
  amountMinor: number;
  currency: string;
  method: string | null;
  raw: Record<string, unknown>;
}

function secret() {
  if (!env.CHAPA_SECRET_KEY) throw unavailable('Online payments are not configured. Set CHAPA_SECRET_KEY to enable checkout.');
  return env.CHAPA_SECRET_KEY;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(`${env.CHAPA_BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  }).catch((err: unknown) => {
    logger.error({ err, path }, 'Chapa request failed');
    throw new AppError(502, 'INTEGRATION_FAILED', 'The payment provider could not be reached. Please try again.');
  });
  const body = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, body };
}

/** Chapa limits titles to 16 characters and descriptions to letters, numbers, spaces and - _ . */
const clean = (value: string, max: number) => value.replace(/[^A-Za-z0-9 ._-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || 'Course';

export async function initializeTransaction(input: InitializeInput): Promise<{ checkoutUrl: string }> {
  const { ok, body } = await call<{ status?: string; message?: unknown; data?: { checkout_url?: string } }>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      amount: minorToDecimal(input.amountMinor),
      currency: input.currency,
      ...(input.email ? { email: input.email } : {}),
      // Chapa wants the 10-digit local form, 09… or 07….
      ...(input.phone && /^251[79]\d{8}$/.test(input.phone) ? { phone_number: `0${input.phone.slice(3)}` } : {}),
      first_name: input.firstName,
      last_name: input.lastName,
      tx_ref: input.txRef,
      callback_url: input.callbackUrl,
      return_url: input.returnUrl,
      customization: { title: clean(input.title, 16), description: clean(input.description, 50) },
    }),
  });
  const checkoutUrl = body.data?.checkout_url;
  if (!ok || body.status !== 'success' || !checkoutUrl) {
    logger.warn({ message: body.message, txRef: input.txRef }, 'Chapa initialize rejected');
    throw new AppError(502, 'INTEGRATION_FAILED', typeof body.message === 'string' ? `Payment could not be started: ${body.message}` : 'Payment could not be started.');
  }
  return { checkoutUrl };
}

export async function verifyTransaction(txRef: string): Promise<VerifiedTransaction> {
  const { ok, status, body } = await call<{ status?: string; message?: string; data?: Record<string, unknown> | null }>(`/transaction/verify/${encodeURIComponent(txRef)}`);
  const data = body.data ?? {};
  if (!ok || !body.data) {
    // Chapa answers 404/400 for unknown or abandoned transactions.
    if (status >= 500) throw new AppError(502, 'INTEGRATION_FAILED', 'The payment provider is temporarily unavailable.');
    return { status: 'pending', txRef, reference: null, amountMinor: 0, currency: 'ETB', method: null, raw: { message: body.message ?? null } };
  }
  const providerStatus = String(data.status ?? '').toLowerCase();
  return {
    status: providerStatus === 'success' ? 'success' : providerStatus === 'failed' ? 'failed' : 'pending',
    txRef: String(data.tx_ref ?? txRef),
    reference: data.reference ? String(data.reference) : null,
    amountMinor: decimalToMinor(String(data.amount ?? '0')),
    currency: String(data.currency ?? ''),
    method: data.method ? String(data.method) : null,
    raw: { status: data.status, amount: data.amount, currency: data.currency, reference: data.reference, tx_ref: data.tx_ref, mode: data.mode, method: data.method, created_at: data.created_at },
  };
}

export async function refundTransaction(txRef: string, amountMinor: number, reason: string): Promise<{ reference: string | null }> {
  const { ok, body } = await call<{ status?: string; message?: string; data?: { refund_reference?: string; reference?: string } | null }>(`/refund/${encodeURIComponent(txRef)}`, {
    method: 'POST',
    body: JSON.stringify({ amount: minorToDecimal(amountMinor), reason: clean(reason, 100) }),
  });
  if (!ok || body.status !== 'success') {
    throw new AppError(502, 'INTEGRATION_FAILED', body.message ? `Refund was rejected by the provider: ${body.message}` : 'Refund was rejected by the provider.');
  }
  return { reference: body.data?.refund_reference ?? body.data?.reference ?? null };
}

/**
 * Validates a webhook. Chapa sends `x-chapa-signature` (HMAC-SHA256 of the payload) and
 * `chapa-signature` (HMAC-SHA256 of the key itself). Its documentation names the webhook secret
 * in one place and the secret key in another, so a signature made with either is accepted. The
 * webhook only prompts a verification with Chapa; it never marks anything paid by itself.
 */
export function verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
  const keys = [env.CHAPA_WEBHOOK_SECRET, env.CHAPA_SECRET_KEY].filter((k): k is string => Boolean(k));
  const payloadSig = headers['x-chapa-signature'];
  const secretSig = headers['chapa-signature'];
  const bodies: (string | Buffer)[] = [rawBody];
  try {
    // Chapa's own example signs JSON.stringify(body), which can differ from the bytes sent.
    bodies.push(JSON.stringify(JSON.parse(rawBody.toString('utf8'))));
  } catch {
    // Not JSON: only the raw bytes can match.
  }
  return keys.some(
    (key) => (typeof payloadSig === 'string' && bodies.some((body) => safeEqual(payloadSig, hmac(key, body)))) || (typeof secretSig === 'string' && safeEqual(secretSig, hmac(key, key))),
  );
}
