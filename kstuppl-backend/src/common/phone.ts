import { z } from 'zod';

/**
 * Normalises a phone number to international digits without "+". Ethiopian numbers may be written
 * 0911…, 911…, 251911… or +251 911…; other countries need the + or 00 prefix. Returns null when invalid.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (/[^\d\s()+.\-/]/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  const international = trimmed.startsWith('+') || digits.startsWith('00');
  digits = digits.replace(/^00/, '');
  if (!international) {
    if (/^0\d{9}$/.test(digits)) digits = `251${digits.slice(1)}`;
    else if (/^[1-9]\d{8}$/.test(digits)) digits = `251${digits}`;
    else if (!digits.startsWith('251')) return null;
  }
  if (digits.startsWith('251')) return /^251[1-9]\d{8}$/.test(digits) ? digits : null;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** Ethiopian mobile numbers (Ethio telecom 9…, Safaricom 7…) can receive our text messages. */
export const canReceiveSms = (phone: string | null | undefined): phone is string => Boolean(phone && /^251[79]\d{8}$/.test(phone));

export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (phone) return phone;
    ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number, for example 0911 223 344' });
    return z.NEVER;
  });
