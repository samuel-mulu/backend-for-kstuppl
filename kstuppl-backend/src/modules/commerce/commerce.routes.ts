import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import { formLimiter } from '../../common/rate-limit.js';
import { logger } from '../../config/logger.js';
import * as commerce from './commerce.service.js';

const finance = { auth: 'user', permission: 'finance.view' } as const;

export const commerceRoutes = new ApiRouter('Commerce')
  .post('/checkout', { summary: 'Start checkout for a paid course (Chapa hosted checkout)', auth: 'user', body: z.object({ courseId: uuid }), status: 200, middleware: [formLimiter] }, ({ user, body }) => commerce.checkout(user, body.courseId))
  .post('/me/student/programs/:id/pay', { summary: 'Pay part or all of my training fee online (Chapa hosted checkout)', auth: 'user', params: idParams, body: z.object({ amountMinor: z.number().int().positive().max(100_000_000) }), status: 200, middleware: [formLimiter] }, ({ user, params, body }) => commerce.payProgramFee(user, params.id, body.amountMinor))
  .get('/me/orders', { summary: 'My orders, payments and refunds', auth: 'user' }, ({ user }) => commerce.myOrders(user.id))
  .get('/me/orders/:id', { summary: 'One of my orders', auth: 'user', params: idParams }, ({ user, params }) => commerce.myOrder(user, params.id))
  .post('/me/orders/:id/verify', { summary: 'Confirm payment status with the provider after returning from checkout', auth: 'user', params: idParams, status: 200 }, ({ user, params }) => commerce.verifyMyOrder(user, params.id))
  .post('/me/orders/:id/cancel', { summary: 'Cancel an unpaid order', auth: 'user', params: idParams, status: 200 }, ({ user, params }) => commerce.cancelMyOrder(user, params.id))
  .post('/me/orders/:id/refund-request', { summary: 'Request a refund within the refund window', auth: 'user', params: idParams, body: z.object({ reason: z.string().trim().min(10, 'Tell us briefly why you are requesting a refund').max(1000) }) }, ({ user, params, body }) => commerce.requestRefund(user, params.id, body.reason))
  // Provider callbacks (public; outcomes always come from server-side verification)
  .get('/payments/chapa/callback', { summary: 'Chapa callback URL', auth: 'public', query: z.object({ trx_ref: z.string().max(100).optional(), tx_ref: z.string().max(100).optional() }).passthrough() }, async ({ query }) => {
    const txRef = query.trx_ref ?? query.tx_ref;
    if (txRef) await commerce.verifyByTxRef(txRef, 'callback').catch((err: unknown) => logger.warn({ err }, 'Callback verification failed'));
    return { received: true };
  })
  .post('/payments/chapa/webhook', { summary: 'Chapa webhook (HMAC-signed)', auth: 'public', status: 200, raw: true }, async ({ req, res }) => {
    const result = await commerce.handleWebhook(req.body as Buffer, req.headers);
    res.status(200).json({ data: result });
  })
  // Administration
  .get('/admin/orders', { summary: 'Orders', ...finance, query: pageQuery.extend({ status: z.enum(['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED']).optional(), search: searchText }) }, ({ query }) => commerce.adminOrders(query))
  .get('/admin/orders/:id', { summary: 'Order with payments, provider events and refunds', ...finance, params: idParams }, ({ params }) => commerce.adminOrder(params.id))
  .post('/admin/payments/:id/reconcile', { summary: 'Re-verify a payment with the provider', ...finance, params: idParams, status: 200 }, ({ user, params }) => commerce.reconcilePayment(user, params.id))
  .get('/admin/refunds', { summary: 'Refund requests', ...finance, query: pageQuery.extend({ status: z.enum(['REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REJECTED']).optional() }) }, ({ query }) => commerce.adminRefunds(query))
  .post('/admin/refunds/:id/decision', { summary: 'Approve (refund through the provider) or reject', auth: 'user', permission: 'finance.refund', params: idParams, status: 200, body: z.object({ decision: z.enum(['APPROVE', 'REJECT']), note: z.string().trim().max(1000).optional() }) }, ({ user, params, body }) => commerce.decideRefund(user, params.id, body.decision, body.note))
  .post('/admin/orders/:id/refund', { summary: 'Refund a paid order', auth: 'user', permission: 'finance.refund', params: idParams, status: 200, body: z.object({ reason: z.string().trim().min(5).max(1000) }) }, ({ user, params, body }) => commerce.staffRefund(user, params.id, body.reason)).router;
