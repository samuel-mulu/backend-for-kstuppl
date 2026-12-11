import type { Request } from 'express';
import { z } from 'zod';
import { ApiRouter } from '../../common/http.js';
import { authLimiter } from '../../common/rate-limit.js';
import * as auth from './auth.service.js';
import { changePasswordSchema, forgotSchema, loginSchema, refreshSchema, registerSchema, resetSchema, tokenSchema } from './auth.schemas.js';

const client = (req: Request): auth.ClientInfo => ({ ip: req.ip, userAgent: req.get('user-agent') });
const limited = { middleware: [authLimiter] };

export const authRoutes = new ApiRouter('Authentication')
  .post('/auth/register', { summary: 'Register a learner account', auth: 'public', body: registerSchema, ...limited }, ({ req, body }) => auth.register(body, client(req)))
  .post('/auth/login', { summary: 'Sign in with email and password', auth: 'public', body: loginSchema, status: 200, ...limited }, ({ req, body }) => auth.login(body, client(req)))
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
  .post('/auth/forgot-password', { summary: 'Request a password reset link', auth: 'public', body: forgotSchema, status: 202, ...limited }, async ({ body }) => {
    await auth.forgotPassword(body.email);
    return { accepted: true };
  })
  .post('/auth/reset-password', { summary: 'Set a new password with a reset link', auth: 'public', body: resetSchema, status: 204, ...limited }, async ({ req, body }) => {
    await auth.resetPassword(body.token, body.password, client(req));
  })
  .post('/auth/accept-invite', { summary: 'Activate an invited account', auth: 'public', body: resetSchema, status: 200, ...limited }, ({ req, body }) => auth.acceptInvite(body.token, body.password, client(req)))
  .post('/auth/change-password', { summary: 'Change password and sign out other devices', auth: 'user', body: changePasswordSchema, status: 204 }, async ({ req, user, body }) => {
    await auth.changePassword(user.id, user.sessionFamilyId, body.currentPassword, body.newPassword, client(req));
  })
  .get('/auth/sessions', { summary: 'List signed-in devices', auth: 'user' }, ({ user }) => auth.listSessions(user.id, user.sessionFamilyId))
  .delete('/auth/sessions/:id', { summary: 'Sign out a device', auth: 'user', params: z.object({ id: z.string().uuid() }) }, async ({ user, params }) => {
    await auth.revokeSession(user.id, params.id);
  }).router;
