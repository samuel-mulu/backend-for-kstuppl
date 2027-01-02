import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError, invalidState, unavailable } from '../common/errors.js';
import { hmac, safeEqual } from '../common/security.js';

/**
 * Chapa payment gateway, API v2 (https://docs.chapa.global/docs/v2). Keys start with CHAPA_TEST_ (sandbox)
 * or CHAPA_LIVE_ (real money); both use the same address. Amounts are whole santim (cents), the same unit
 * this system stores, so nothing is converted. A payment counts only after server-side verification.
 */

/** Longest merchant reference Chapa accepts. */
export const MERCHANT_REFERENCE_MAX = 20;
/** Smallest amount Chapa accepts: 1 ETB. */
export const MIN_AMOUNT_MINOR = 100;

const TIMEOUT_MS = 15_000;
const ATTEMPTS = 2;
const RETRY_PAUSE_MS = 500;

/**
 * A request Chapa refused, or one whose outcome is unknown (`uncertain`: no answer, a timeout or a 5xx).
 * `message` is safe to show to people; `providerMessage` is Chapa's own wording, for staff and logs.
 */
export class ChapaError extends AppError {
  constructor(
    message: string,
    readonly providerMessage: string,
    readonly uncertain: boolean,
    readonly providerStatus: number | null,
  ) {
    super(502, 'INTEGRATION_FAILED', message);
  }
}

interface Envelope<T> {
  status?: string;
  message?: unknown;
  data?: T | null;
  error?: { code?: unknown } | null;
}
interface Reply<T> {
  ok: boolean;
  status: number;
  body: Envelope<T>;
}

export interface InitializeInput {
  /** Our merchant reference (Payment.txRef), at most 20 characters. */
  txRef: string;
  /** Sent as Idempotency-Key; the same key on a retry makes Chapa replay its first answer. */
  idempotencyKey: string;
  amountMinor: number;
  currency: 'ETB';
  /** Either may be missing: students can sign up with a phone number only. */
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
  title: string;
  description: string;
  returnUrl: string;
  orderId: string;
}

export interface VerifiedTransaction {
  status: 'success' | 'failed' | 'pending';
  /** Chapa's own status word (SUCCESS, PENDING, CANCELLED, …), or NOT_FOUND. */
  providerStatus?: string;
  /** The merchant reference Chapa reports for this payment. */
  txRef: string;
  /** Chapa's reference (chapa_reference). */
  reference: string | null;
  /** Whole santim; -1 when Chapa's answer holds no valid amount (which then never matches). */
  amountMinor: number;
  currency: string;
  method: string | null;
  raw: Record<string, unknown>;
}

export interface RefundOutcome {
  status: 'success' | 'failed' | 'pending';
  reference: string | null;
  raw: Record<string, unknown>;
}

function secret() {
  if (!env.CHAPA_SECRET_KEY) throw unavailable('Online payments are not configured. Set CHAPA_SECRET_KEY to enable checkout.');
  return env.CHAPA_SECRET_KEY;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

async function send<T>(method: 'GET' | 'POST' | 'PUT', path: string, options: { body?: unknown; idempotencyKey?: string } = {}): Promise<Reply<T>> {
  const key = secret();
  let res: Response;
  try {
    res = await fetch(`${env.CHAPA_BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn({ err, method, path }, 'Chapa request got no answer');
    throw new ChapaError('The payment provider could not be reached. Please try again.', 'No answer from Chapa (network error or timeout)', true, null);
  }
  const body = (await res.json().catch(() => ({}))) as Envelope<T>;
  return { ok: res.ok, status: res.status, body };
}

const retryable = (status: number) => status >= 500 || status === 429 || status === 408;

/**
 * Sends once more after no answer or a temporary error. Only for reads and for creations that carry an
 * Idempotency-Key, so a repeat can never create a second payment or refund.
 */
async function sendSafely<T>(method: 'GET' | 'POST' | 'PUT', path: string, options: { body?: unknown; idempotencyKey?: string } = {}): Promise<Reply<T>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const reply = await send<T>(method, path, options);
      if (attempt < ATTEMPTS && retryable(reply.status)) {
        await pause(RETRY_PAUSE_MS);
        continue;
      }
      return reply;
    } catch (err) {
      if (attempt < ATTEMPTS && err instanceof ChapaError && err.uncertain) {
        await pause(RETRY_PAUSE_MS);
        continue;
      }
      throw err;
    }
  }
}

/** Turns a refusal into a ChapaError; a refused key is logged loudly and never shown to learners. */
function refused(what: string, reply: Reply<unknown>): ChapaError {
  const said = text(reply.body.message) ?? 'no message';
  const code = text(reply.body.error?.code);
  const providerMessage = `Chapa answered ${reply.status}${code ? ` ${code}` : ''}: ${said}`.slice(0, 500);
  if (retryable(reply.status)) return new ChapaError('The payment provider is temporarily unavailable. Please try again.', providerMessage, true, reply.status);
  if (reply.status === 401 || reply.status === 403) {
    logger.error({ status: reply.status, code, message: said }, 'Chapa refused the API key: check CHAPA_SECRET_KEY (a v2 key, CHAPA_LIVE_… or CHAPA_TEST_…)');
    return new ChapaError('Online payments are temporarily unavailable. Please try again later.', providerMessage, false, reply.status);
  }
  return new ChapaError(`${what}: ${said}`, providerMessage, false, reply.status);
}

/** Chapa limits titles and descriptions; letters, numbers, spaces and - _ . are always accepted. */
const clean = (value: string, max: number) => value.replace(/[^A-Za-z0-9 ._-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || 'Course';

/** Chapa amounts are whole santim; webhook bodies send them as strings of digits. */
function santim(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value === 'string' && /^\d{1,15}$/.test(value)) return Number(value);
  return -1;
}

const PAID = new Set(['SUCCESS']);
const CLOSED = new Set(['FAILED', 'CANCELLED', 'BLOCKED']);
const outcome = (status: string) => (PAID.has(status) ? 'success' : CLOSED.has(status) ? 'failed' : 'pending');
const notFound = (reply: Reply<unknown>) => reply.status === 404 || text(reply.body.error?.code) === 'NOT_FOUND';

/** Learners are only ever sent to an https page (plain http is allowed outside production, for test stand-ins). */
function acceptableCheckoutUrl(value: string) {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || (!env.isProduction && protocol === 'http:');
  } catch {
    return false;
  }
}

export async function initializeTransaction(input: InitializeInput): Promise<{ checkoutUrl: string }> {
  if (input.txRef.length > MERCHANT_REFERENCE_MAX) throw new Error(`Merchant reference longer than ${MERCHANT_REFERENCE_MAX} characters`);
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < MIN_AMOUNT_MINOR) throw invalidState('Online payments start at 1 ETB. Please pay this amount at the office.');
  const phone = input.phone && /^251[79]\d{8}$/.test(input.phone) ? `+${input.phone}` : null;
  const reply = await sendSafely<{ checkout_url?: unknown }>('POST', '/payments/hosted', {
    idempotencyKey: input.idempotencyKey,
    body: {
      amount: input.amountMinor,
      currency: input.currency,
      merchant_reference: input.txRef,
      return_url: input.returnUrl,
      customer: {
        first_name: input.firstName,
        last_name: input.lastName,
        ...(input.email ? { email: input.email } : {}),
        ...(phone ? { phone_number: phone } : {}),
      },
      customization: { title: clean(input.title, 16), description: clean(input.description, 50) },
      meta: { order_id: input.orderId },
    },
  });
  const checkoutUrl = text(reply.body.data?.checkout_url);
  if (!reply.ok || reply.body.status !== 'success' || !checkoutUrl || !acceptableCheckoutUrl(checkoutUrl)) {
    const err = refused('Payment could not be started', reply);
    logger.warn({ txRef: input.txRef, detail: err.providerMessage }, 'Chapa initialize rejected');
    throw err;
  }
  return { checkoutUrl };
}

/** Asks Chapa for the payment's real state. The path takes our merchant reference. */
export async function verifyTransaction(txRef: string): Promise<VerifiedTransaction> {
  const reply = await sendSafely<Record<string, unknown>>('GET', `/payments/${encodeURIComponent(txRef)}/verify`);
  if (notFound(reply)) {
    // Never created, or abandoned before Chapa stored it.
    return { status: 'pending', providerStatus: 'NOT_FOUND', txRef, reference: null, amountMinor: -1, currency: '', method: null, raw: { status: 'NOT_FOUND', message: text(reply.body.message) } };
  }
  const data = reply.body.data;
  if (!reply.ok || reply.body.status !== 'success' || !data) throw refused('Payment could not be verified', reply);
  const providerStatus = String(data.status ?? '').toUpperCase();
  return {
    status: outcome(providerStatus),
    providerStatus,
    txRef: String(data.merchant_reference ?? ''),
    reference: text(data.chapa_reference),
    amountMinor: santim(data.amount),
    currency: String(data.currency ?? ''),
    method: text(data.payment_method),
    // Kept for the audit trail; customer details are left out on purpose.
    raw: { status: data.status, amount: data.amount, currency: data.currency, chapa_reference: data.chapa_reference, merchant_reference: data.merchant_reference, payment_method: data.payment_method, created_at: data.created_at, updated_at: data.updated_at },
  };
}

/** Closes an unpaid checkout so it can no longer be paid. Chapa refuses when it was paid or expired. */
export async function cancelTransaction(txRef: string): Promise<void> {
  const reply = await sendSafely<Record<string, unknown>>('PUT', `/payments/${encodeURIComponent(txRef)}/cancel`);
  if (!reply.ok || reply.body.status !== 'success') throw refused('Checkout could not be cancelled', reply);
}

function refundOutcome(data: Record<string, unknown>): RefundOutcome {
  const status = String(data.status ?? '').toUpperCase();
  return {
    status: status === 'SUCCESS' ? 'success' : status === 'FAILED' ? 'failed' : 'pending',
    reference: text(data.chapa_reference),
    raw: { status: data.status, amount: data.amount, currency: data.currency, chapa_reference: data.chapa_reference, payment_reference: data.payment_reference, created_at: data.created_at, processed_at: data.processed_at },
  };
}

/** Starts a refund. Chapa usually answers PENDING; the result arrives later (see verifyRefund). */
export async function createRefund(input: { paymentReference: string; amountMinor: number; reason: string; idempotencyKey: string }): Promise<RefundOutcome> {
  const reply = await sendSafely<Record<string, unknown>>('POST', '/refunds', {
    idempotencyKey: input.idempotencyKey,
    body: { payment_reference: input.paymentReference, amount: input.amountMinor, reason: input.reason.replace(/\s+/g, ' ').trim().slice(0, 400) },
  });
  const data = reply.body.data;
  if (!reply.ok || reply.body.status !== 'success' || !data) throw refused('Refund was rejected by the provider', reply);
  return refundOutcome(data);
}

/** The refund's real state, by Chapa's refund reference. */
export async function verifyRefund(refundReference: string): Promise<RefundOutcome> {
  const reply = await sendSafely<Record<string, unknown>>('GET', `/refunds/${encodeURIComponent(refundReference)}/verify`);
  if (notFound(reply)) return { status: 'pending', reference: refundReference, raw: { status: 'NOT_FOUND' } };
  const data = reply.body.data;
  if (!reply.ok || reply.body.status !== 'success' || !data) throw refused('Refund could not be verified', reply);
  return refundOutcome(data);
}

/**
 * Validates a webhook: `x-chapa-signature` must be the hex HMAC-SHA256 of the exact raw body, keyed with
 * CHAPA_WEBHOOK_SECRET. Without that secret every webhook is refused (payments are still confirmed by the
 * return page and the scheduled check). A webhook only prompts a verification; it never marks anything paid.
 */
export function verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
  const key = env.CHAPA_WEBHOOK_SECRET;
  const signature = headers['x-chapa-signature'];
  if (!key || typeof signature !== 'string') return false;
  return safeEqual(signature.trim().toLowerCase(), hmac(key, rawBody));
}

/** What kind of key is configured, for the administration's System page (never the key itself). */
export function keyMode(key: string | undefined) {
  if (!key) return 'not configured';
  if (key.startsWith('CHAPA_TEST_')) return 'test';
  if (key.startsWith('CHAPA_LIVE_')) return 'live';
  if (key.startsWith('CHASECK')) return 'old v1 key (replace it with a v2 key)';
  return 'unrecognised key';
}
