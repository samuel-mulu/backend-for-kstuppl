import { z } from 'zod';
import { requireAnyPermission } from '../../common/auth.js';
import { dateSchema } from '../../common/dates.js';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import { phoneSchema } from '../../common/phone.js';
import { studentFilterSchema } from '../students/student-query.js';
import * as sms from './sms.service.js';

const text = z.string().trim().min(3, 'Write a message').max(600, 'Use at most 600 characters');
const manual = z
  .object({ body: text, studentIds: z.array(uuid).min(1).max(2000).optional(), filters: studentFilterSchema.optional(), phone: phoneSchema.optional() })
  .refine((v) => [v.studentIds, v.filters, v.phone].filter((x) => x !== undefined).length === 1, { message: 'Choose students, a filtered group or one phone number' });
const send = { auth: 'user', permission: 'sms.send' } as const;
const manage = { auth: 'user', permission: 'sms.manage' } as const;

export const smsRoutes = new ApiRouter('SMS')
  .get('/admin/sms', { summary: 'SMS history', ...send, query: pageQuery.extend({ search: searchText, kind: z.enum(['WELCOME', 'PAYMENT', 'DUE_SOON', 'OVERDUE', 'ACCOUNT_LINK', 'MANUAL']).optional(), status: z.enum(['QUEUED', 'SENDING', 'SENT', 'FAILED']).optional(), from: dateSchema.optional(), to: dateSchema.optional() }) }, ({ user, query }) => sms.listSms(user, query))
  .get('/admin/sms/status', { summary: 'SMS set-up and counters', auth: 'user' }, async ({ user }) => {
    await requireAnyPermission(user, 'sms.send', 'sms.manage');
    return sms.smsStatus(user);
  })
  .post('/admin/sms/preview', { summary: 'Count the recipients of a message without sending it', ...send, body: manual, status: 200 }, ({ user, body }) => sms.previewManual(user, body))
  .post('/admin/sms', { summary: 'Send a message to one student, a group or a phone number', ...send, body: manual, status: 202 }, ({ user, body }) => sms.sendManual(user, body))
  .post('/admin/sms/:id/retry', { summary: 'Send a failed message again', ...send, params: idParams, status: 204 }, async ({ user, params }) => {
    await sms.retrySms(user, params.id);
  })
  .get('/admin/sms/connection', { summary: 'SMS set-up and credit left at Geez SMS', ...manage, query: z.object({ fresh: z.enum(['1']).optional() }) }, ({ query }) => sms.smsConnection(query.fresh === '1'))
  .post('/admin/sms/test', { summary: 'Send one test message to any phone', ...manage, body: z.object({ phone: z.string().trim().min(6).max(30) }), status: 200 }, ({ user, body }) => sms.sendTestSms(user, body.phone))
  .get('/admin/sms/templates', { summary: 'Texts of the automatic messages', ...manage }, () => sms.listTemplates())
  .put('/admin/sms/templates/:kind', { summary: 'Edit or switch an automatic message', ...manage, params: z.object({ kind: z.enum(['WELCOME', 'PAYMENT', 'DUE_SOON', 'OVERDUE', 'ACCOUNT_LINK']) }), body: z.object({ body: text, enabled: z.boolean() }) }, ({ user, params, body }) => sms.updateTemplate(user, params.kind, body)).router;
