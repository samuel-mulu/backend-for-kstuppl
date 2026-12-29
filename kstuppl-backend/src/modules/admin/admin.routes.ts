import { z } from 'zod';
import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { audit } from '../../common/audit.js';
import { AppError, badRequest } from '../../common/errors.js';
import { ApiRouter, Page, pageQuery, paging, searchText, uuid } from '../../common/http.js';
import { ADMIN_ASSIGNABLE, PERMISSIONS, REGISTRAR_ASSIGNABLE, SUPER_ADMIN_ONLY, invalidatePermissionCache, rolePermissions } from '../../common/permissions.js';
import { lastEmailError, sendEmail } from '../../integrations/email.js';
import { storage } from '../../integrations/storage.js';
import { email as emailField } from '../auth/auth.schemas.js';
import { allSettings, publicSettings, updateSettings } from '../settings/settings.service.js';
import * as analytics from './analytics.service.js';

const permissionList = z.array(z.enum(ADMIN_ASSIGNABLE as [string, ...string[]])).max(ADMIN_ASSIGNABLE.length);

export const adminRoutes = new ApiRouter('Administration')
  .get('/settings/public', { summary: 'Public platform settings (minimum age, refund window, payment availability)', auth: 'public' }, () => publicSettings())
  .get('/admin/overview', { summary: 'Platform metrics, queues and 30-day trends', auth: 'user', permission: 'reports.view' }, () => analytics.platformOverview())
  .get('/admin/reports/courses', { summary: 'Course performance report', auth: 'user', permission: 'reports.view', query: z.object({ format: z.enum(['json', 'csv']).default('json') }), raw: true }, async ({ query, res }) => {
    const rows = await analytics.courseReport();
    if (query.format === 'csv') {
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="course-report-${new Date().toISOString().slice(0, 10)}.csv"` });
      res.send(analytics.toCsv(rows));
      return;
    }
    res.json({ data: rows });
  })
  .get('/admin/reports/revenue', { summary: 'Monthly gross, refunded and net revenue', auth: 'user', permission: 'finance.view', query: z.object({ months: z.coerce.number().int().min(1).max(36).default(12) }) }, ({ query }) => analytics.revenueByMonth(query.months))
  .get('/instructor/analytics', { summary: 'Performance of my courses', auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] }, ({ user }) => analytics.instructorAnalytics(user))
  .get('/admin/settings', { summary: 'Platform settings', auth: 'user', permission: 'settings.manage' }, () => allSettings())
  .put('/admin/settings', { summary: 'Update platform settings', auth: 'user', permission: 'settings.manage', body: z.object({ values: z.record(z.unknown()) }) }, ({ user, body }) => updateSettings(user.id, body.values))
  .get('/admin/permissions', { summary: 'Administrator permission matrix', auth: 'user', permission: 'permissions.manage' }, async () => ({
    assignable: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })),
    superAdminOnly: Object.entries(SUPER_ADMIN_ONLY).map(([key, description]) => ({ key, description })),
    registrarAssignable: REGISTRAR_ASSIGNABLE,
    admin: [...(await rolePermissions('ADMIN'))],
    registrar: [...(await rolePermissions('REGISTRAR'))],
  }))
  .put('/admin/permissions', { summary: 'Set the permissions of administrators or registrars', auth: 'user', permission: 'permissions.manage', body: z.object({ role: z.enum(['ADMIN', 'REGISTRAR']).default('ADMIN'), permissions: permissionList }) }, async ({ user, body }) => {
    if (body.role === 'REGISTRAR' && body.permissions.some((p) => !(REGISTRAR_ASSIGNABLE as string[]).includes(p))) throw badRequest('The registrar role can only hold office permissions');
    await db.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { role: body.role } });
      await tx.rolePermission.createMany({ data: [...new Set(body.permissions)].map((permission) => ({ role: body.role, permission })) });
      await audit({ actorId: user.id, action: 'permissions.update', entityType: 'RolePermission', entityId: body.role, metadata: { permissions: body.permissions } }, tx);
    });
    invalidatePermissionCache();
    return { admin: [...(await rolePermissions('ADMIN'))], registrar: [...(await rolePermissions('REGISTRAR'))] };
  })
  .get('/admin/audit-logs', { summary: 'Audit log', auth: 'user', permission: 'audit.view', query: pageQuery.extend({ action: searchText, entityType: searchText, actorId: uuid.optional() }) }, async ({ query }) => {
    const where = {
      ...(query.action ? { action: { contains: query.action } } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
    };
    const [items, total] = await Promise.all([db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, include: { actor: { select: { name: true, email: true, phone: true } } }, ...paging(query) }), db.auditLog.count({ where })]);
    return new Page(items, total, query.page, query.limit);
  })
  .get('/admin/system', { summary: 'Integration and security status (no secrets)', auth: 'user', permission: 'settings.manage' }, async () => {
    const started = Date.now();
    await db.$queryRaw`SELECT 1`;
    return {
      environment: env.NODE_ENV,
      database: { status: 'ok', latencyMs: Date.now() - started },
      email: { transport: env.EMAIL_TRANSPORT, configured: env.EMAIL_TRANSPORT === 'smtp' },
      storage: { driver: storage.name, configured: storage.name === 'r2' },
      payments: { provider: 'Chapa', configured: env.paymentsConfigured, webhookSecretConfigured: Boolean(env.CHAPA_WEBHOOK_SECRET), mode: env.CHAPA_SECRET_KEY?.startsWith('CHASECK_TEST') ? 'test' : env.CHAPA_SECRET_KEY ? 'live' : 'not configured' },
      sms: { transport: env.SMS_TRANSPORT, configured: env.SMS_TRANSPORT === 'geez' },
      youtube: { metadataApiConfigured: Boolean(env.YOUTUBE_API_KEY) },
      sessions: { active: await db.session.count({ where: { revokedAt: null, replacedAt: null, expiresAt: { gt: new Date() } } }) },
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    };
  })
  .post('/admin/email/test', { summary: 'Send a test email to check the mail settings', auth: 'user', permission: 'settings.manage', body: z.object({ to: emailField }), status: 200 }, async ({ user, body }) => {
    if (env.EMAIL_TRANSPORT === 'disabled') throw new AppError(503, 'INTEGRATION_UNAVAILABLE', 'Email is switched off on the server. Set EMAIL_TRANSPORT to smtp and add the SMTP settings.');
    const sent = await sendEmail({ to: body.to, subject: 'Test email from PERFECT KSTUPPL', text: `Hello,\n\nThis is a test email sent by ${user.name}. Email is working.\n\n—\nPERFECT KSTUPPL` });
    await audit({ actorId: user.id, action: 'email.test', entityType: 'User', entityId: user.id, metadata: { sent } });
    if (!sent) throw new AppError(502, 'INTEGRATION_FAILED', `The test email was not sent: ${lastEmailError ?? 'the mail server refused it'}`);
    return { sent: true, to: body.to, transport: env.EMAIL_TRANSPORT };
  }).router;
