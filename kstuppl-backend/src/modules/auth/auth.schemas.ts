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

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(100),
  email,
  password,
  phone: phoneSchema,
  branchId: uuid,
  ageConfirmed: z.literal(true, { errorMap: () => ({ message: 'You must confirm the age requirement' }) }),
});
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password });
