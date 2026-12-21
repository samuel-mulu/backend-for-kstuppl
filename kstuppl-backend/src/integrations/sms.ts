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
