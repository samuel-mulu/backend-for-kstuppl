import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SmsDelivery {
  ok: boolean;
  error?: string;
}

/** Messages captured by the `memory` transport (automated tests only). */
export const smsOutbox: { to: string; text: string }[] = [];
/** Lets a test make the next deliveries fail. */
export const smsTestControl = { fail: false };

export const smsEnabled = () => env.SMS_TRANSPORT !== 'disabled';

/**
 * Delivers one text message. Never throws: a failed message must not undo the registration or payment
 * that caused it. The token travels in the request body and is never logged.
 */
export async function deliverSms(to: string, text: string): Promise<SmsDelivery> {
  switch (env.SMS_TRANSPORT) {
    case 'disabled':
      return { ok: false, error: 'SMS is not configured on the server' };
    case 'memory':
      if (smsTestControl.fail) return { ok: false, error: 'Simulated failure' };
      smsOutbox.push({ to, text });
      return { ok: true };
    case 'log':
      logger.info({ to, text }, 'DEVELOPMENT SMS (not delivered)');
      return { ok: true };
    case 'geez':
      return sendWithGeez(to, text);
  }
}

async function sendWithGeez(to: string, text: string): Promise<SmsDelivery> {
  const form = new FormData();
  form.set('token', env.GEEZSMS_TOKEN!);
  form.set('phone', to);
  form.set('msg', text);
  if (env.GEEZSMS_SHORTCODE_ID) form.set('shortcode_id', env.GEEZSMS_SHORTCODE_ID);
  try {
    const res = await fetch(env.GEEZSMS_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) });
    const raw = await res.text();
    let body: { error?: unknown; msg?: unknown; message?: unknown } = {};
    try {
      body = JSON.parse(raw) as typeof body;
    } catch {
      // Plain-text answers are judged by the HTTP status alone.
    }
    // The provider may answer 200 with { error: true }.
    if (res.ok && (body.error === undefined || body.error === false || body.error === null)) return { ok: true };
    const reason = [body.msg, body.message, body.error].find((v) => typeof v === 'string') ?? `The SMS provider answered ${res.status}`;
    logger.warn({ status: res.status, reason }, 'SMS rejected by the provider');
    return { ok: false, error: String(reason).slice(0, 300) };
  } catch (err) {
    logger.error({ err }, 'SMS provider could not be reached');
    return { ok: false, error: err instanceof Error && err.name === 'TimeoutError' ? 'The SMS provider did not answer in time; the message may still arrive' : 'The SMS provider could not be reached' };
  }
}

/**
 * Finds the credit in Geez SMS's balance answer. Its format is not documented, so this looks for the
 * first number under a key such as "balance", "credit" or "remaining", at any depth.
 */
export function readCredit(body: unknown, depth = 0): number | null {
  if (!body || typeof body !== 'object' || depth > 4) return null;
  const entries = Object.entries(body as Record<string, unknown>);
  for (const [key, value] of entries) {
    if (!/balance|credit|remaining|sms_?count|units/i.test(key)) continue;
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value.replace(/,/g, '')) : NaN;
    if (Number.isFinite(n)) return n;
  }
  for (const [, value] of entries) {
    const found = readCredit(value, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

/** Credit left on the Geez SMS account, or why it could not be read. */
export async function geezCredit(): Promise<{ credit: number | null; error?: string }> {
  if (env.SMS_TRANSPORT !== 'geez') return { credit: null };
  const url = new URL('/api/v1/balance', env.GEEZSMS_URL);
  url.searchParams.set('token', env.GEEZSMS_TOKEN!);
  try {
    const res = await fetch(url, { headers: { 'X-GeezSMS-Key': env.GEEZSMS_TOKEN!, Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    const body: unknown = await res.json().catch(() => null);
    const credit = res.ok ? readCredit(body) : null;
    if (credit === null) {
      logger.warn({ status: res.status }, 'SMS credit could not be read');
      return { credit: null, error: res.ok ? 'Geez SMS answered, but the credit was not in the answer' : `Geez SMS answered ${res.status}` };
    }
    return { credit };
  } catch {
    return { credit: null, error: 'Geez SMS could not be reached' };
  }
}
