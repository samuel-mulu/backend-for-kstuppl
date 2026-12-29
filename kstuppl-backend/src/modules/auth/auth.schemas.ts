import { z } from 'zod';
import { uuid } from '../../common/http.js';
import { phoneSchema } from '../../common/phone.js';

const COMMON = new Set(['password1234', '1234567890', 'qwertyuiop', 'password123', 'iloveyou12', '12345678910', 'abcdefghij']);

export const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const password = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .refine((p) => !COMMON.has(p.toLowerCase()), 'This password is too common')
  .refine((p) => new Set(p).size >= 4, 'Use a less repetitive password');

/** Empty text from a form means "not given". */
const optionalEmail = z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), email.optional());
export const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(100),
  email: optionalEmail,
  password,
  phone: phoneSchema,
  branchId: uuid,
  ageConfirmed: z.literal(true, { errorMap: () => ({ message: 'You must confirm the age requirement' }) }),
  /** The SMS code that proves the phone number. Required whenever text messages are available. */
  code: code.optional(),
});
export const registerCodeSchema = z.object({ phone: phoneSchema, email: optionalEmail });

/** A phone number or an email address. `email` is still accepted from older clients. */
const loginName = z.string().trim().min(3, 'Enter your phone number or email').max(254);
const withLogin = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({ login: loginName.optional(), email: loginName.optional(), ...shape })
    .refine((v) => Boolean(v.login ?? v.email), { message: 'Enter your phone number or email', path: ['login'] })
    .transform(({ email: legacy, login, ...rest }) => ({ ...rest, login: (login ?? legacy)! }));

export const loginSchema = withLogin({ password: z.string().min(1).max(128) });
export const forgotSchema = withLogin({});
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password });
export const resetByCodeSchema = z.object({ phone: phoneSchema, code, password });
/** Adding a phone or an email needs the current password, so a borrowed session cannot take the account over. */
export const phoneCodeSchema = z.object({ phone: phoneSchema, password: z.string().min(1).max(128) });
export const phoneChangeSchema = z.object({ phone: phoneSchema, code });
export const addEmailSchema = z.object({ email, password: z.string().min(1).max(128) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password });
