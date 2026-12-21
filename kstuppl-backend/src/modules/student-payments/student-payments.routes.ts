import { z } from 'zod';
import { requireAnyPermission, type AuthUser } from '../../common/auth.js';
import { monthSchema, pastOrToday } from '../../common/dates.js';
import { optionalText, sendCsv, sendPdf } from '../../common/files.js';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import * as payments from './student-payments.service.js';

const record = z.object({
  studentId: uuid,
  registrationId: uuid.nullable().optional(),
  typeId: uuid,
  methodId: uuid,
  amountMinor: z.number().int().min(100, 'Enter at least 1 ETB').max(1_000_000_000),
  paidOn: pastOrToday,
  forMonth: monthSchema.nullable().optional(),
  reference: optionalText(100),
  notes: optionalText(500),
  requestKey: uuid,
});
const mayList = (user: AuthUser) => requireAnyPermission(user, 'payments.record', 'payments.void', 'accounting.manage');
/** One payment also appears inside the student record. */
const mayOpen = (user: AuthUser) => requireAnyPermission(user, 'payments.record', 'payments.void', 'accounting.manage', 'students.manage');

export const studentPaymentRoutes = new ApiRouter('Student payments')
  .get('/admin/student-payments', { summary: 'Payments received at the office', auth: 'user', query: pageQuery.merge(payments.paymentFilterSchema) }, async ({ user, query }) => {
    await mayList(user);
    return payments.listPayments(user, query);
  })
  .get('/admin/student-payments/totals', { summary: 'Totals for the same filters as the payment table', auth: 'user', query: payments.paymentFilterSchema }, async ({ user, query }) => {
    await mayList(user);
    return payments.paymentTotals(user, query);
  })
  .get('/admin/student-payments/export', { summary: 'Payments as a CSV file', auth: 'user', query: payments.paymentFilterSchema, raw: true }, async ({ user, query, res }) => {
    await mayList(user);
    sendCsv(res, 'student-payments', await payments.exportPayments(user, query));
  })
  .get('/admin/student-payments/due', { summary: 'Students whose payment is due soon or overdue', auth: 'user', query: pageQuery.merge(payments.dueFilterSchema) }, async ({ user, query }) => {
    await mayOpen(user);
    return payments.listDue(user, query);
  })
  .post('/admin/student-payments', { summary: 'Record a payment', auth: 'user', permission: 'payments.record', body: record }, ({ user, body }) => payments.recordPayment(user, body))
  .get('/admin/student-payments/:id', { summary: 'One payment', auth: 'user', params: idParams }, async ({ user, params }) => {
    await mayOpen(user);
    return payments.getPayment(user, params.id);
  })
  .get('/admin/student-payments/:id/receipt', { summary: 'Receipt as a PDF file', auth: 'user', params: idParams, raw: true }, async ({ user, params, res }) => {
    await mayOpen(user);
    sendPdf(res, await payments.staffReceipt(user, params.id));
  })
  .post('/admin/student-payments/:id/void', { summary: 'Void a payment entered by mistake', auth: 'user', permission: 'payments.void', params: idParams, body: z.object({ reason: z.string().trim().min(3, 'Explain why').max(500) }), status: 200 }, ({ user, params, body }) => payments.voidPayment(user, params.id, body.reason))
  .get('/me/student/payments/:id/receipt', { summary: 'My receipt as a PDF file', auth: 'user', params: idParams, raw: true }, async ({ user, params, res }) => {
    sendPdf(res, await payments.ownReceipt(user, params.id));
  }).router;
