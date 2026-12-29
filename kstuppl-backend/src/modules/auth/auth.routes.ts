import type { Request } from 'express';
import { z } from 'zod';
import { ApiRouter } from '../../common/http.js';
import { authLimiter, codeLimiter } from '../../common/rate-limit.js';
import * as auth from './auth.service.js';
import { addEmailSchema, changePasswordSchema, forgotSchema, loginSchema, phoneChangeSchema, phoneCodeSchema, refreshSchema, registerCodeSchema, registerSchema, resetByCodeSchema, resetSchema, tokenSchema } from './auth.schemas.js';

const client = (req: Request): auth.ClientInfo => ({ ip: req.ip, userAgent: req.get('user-agent') });
const limited = { middleware: [authLimiter] };
/** Routes that send a text message also pass the per-client SMS ceiling. */
const texting = { middleware: [authLimiter, codeLimiter] };

export const authRoutes = new ApiRouter('Authentication')
  .post('/auth/register/code', { summary: 'Text a sign-up code to a phone number', auth: 'public', body: registerCodeSchema, status: 200, ...texting }, ({ req, body }) => auth.registerCode(body, client(req)))
  .post('/auth/register', { summary: 'Register a learner account', auth: 'public', body: registerSchema, ...limited }, ({ req, body }) => auth.register(body, client(req)))
  .post('/auth/login', { summary: 'Sign in with a phone number or email and a password', auth: 'public', body: loginSchema, status: 200, ...limited }, ({ req, body }) => auth.login(body, client(req)))
  .post('/auth/refresh', { summary: 'Rotate a refresh token', auth: 'public', body: refreshSchema, status: 200, ...limited }, ({ req, body }) => auth.refresh(body.refreshToken, client(req)))
  .post('/auth/logout', { summary: 'End the current session family', auth: 'public', body: refreshSchema, status: 204 }, async ({ body }) => {
    await auth.logout(body.refreshToken);
  })
  .post('/auth/verify-email', { summary: 'Confirm an email address', auth: 'public', body: tokenSchema, status: 204, ...limited }, async ({ body }) => {
    await auth.verifyEmail(body.token);
  })
  .post('/auth/verify-email/resend', { summary: 'Send a new email confirmation link', auth: 'user', status: 204, ...limited }, async ({ user }) => {
    await auth.resendVerification(user.id);
  })
  .post('/auth/forgot-password', { summary: 'Send a reset link by email or a reset code by SMS', auth: 'public', body: forgotSchema, status: 202, ...texting }, async ({ req, body }) => ({
    accepted: true,
    ...(await auth.forgotPassword(body.login, client(req))),
  }))
  .post('/auth/reset-password', { summary: 'Set a new password with a reset link', auth: 'public', body: resetSchema, status: 204, ...limited }, async ({ req, body }) => {
    await auth.resetPassword(body.token, body.password, client(req));
  })
  .post('/auth/reset-password/code', { summary: 'Set a new password with an SMS code', auth: 'public', body: resetByCodeSchema, status: 204, ...limited }, async ({ req, body }) => {
    await auth.resetPasswordWithCode(body, client(req));
  })
  .post('/auth/phone/code', { summary: 'Text a code to confirm a new phone number', auth: 'user', body: phoneCodeSchema, status: 200, ...texting }, ({ req, user, body }) => auth.requestPhoneCode(user.id, body, client(req)))
  .post('/auth/phone', { summary: 'Save a phone number with its SMS code', auth: 'user', body: phoneChangeSchema, status: 200, ...limited }, ({ req, user, body }) => auth.confirmPhone(user.id, body, client(req)))
  .post('/auth/email', { summary: 'Add an email address and send the confirmation link', auth: 'user', body: addEmailSchema, status: 200, ...limited }, ({ user, body }) => auth.addEmail(user.id, body))
  .post('/auth/accept-invite', { summary: 'Activate an invited account', auth: 'public', body: resetSchema, status: 200, ...limited }, ({ req, body }) => auth.acceptInvite(body.token, body.password, client(req)))
  .post('/auth/change-password', { summary: 'Change password and sign out other devices', auth: 'user', body: changePasswordSchema, status: 204 }, async ({ req, user, body }) => {
    await auth.changePassword(user.id, user.sessionFamilyId, body.currentPassword, body.newPassword, client(req));
  })
  .get('/auth/sessions', { summary: 'List signed-in devices', auth: 'user' }, ({ user }) => auth.listSessions(user.id, user.sessionFamilyId))
  .delete('/auth/sessions/:id', { summary: 'Sign out a device', auth: 'user', params: z.object({ id: z.string().uuid() }) }, async ({ user, params }) => {
    await auth.revokeSession(user.id, params.id);
  }).router;
