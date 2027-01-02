/**
 * Payment rules. Chapa credentials are not available in automated tests, so the provider's
 * verification response is stubbed here; production code never fabricates a verification.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { db } from '../../src/config/db.js';
import { applyVerification } from '../../src/modules/commerce/commerce.service.js';
import { OWNER, api, bearer, login, register } from '../helpers.js';

let courseId: string;
let learnerId: string;

beforeAll(async () => {
  const owner = await login(OWNER.email, OWNER.password);
  const category = await db.category.findFirstOrThrow();
  const course = await db.course.create({
    data: { title: 'Bookkeeping for Small Businesses', slug: 'bookkeeping-for-small-businesses', description: 'Paid course used by commerce tests.', status: 'PUBLISHED', publishedAt: new Date(), priceMinor: 49_900, instructorId: owner.user.id, primaryCategoryId: category.id },
  });
  courseId = course.id;
  const learner = await register('Paying Learner', 'payer@kstuppl.test');
  learnerId = learner.user.id;
});
afterAll(async () => {
  await db.$disconnect();
});

async function pendingPayment(amountMinor = 49_900) {
  const order = await db.order.create({ data: { userId: learnerId, totalMinor: amountMinor, items: { create: { courseId, title: 'Bookkeeping', priceMinor: amountMinor } } } });
  return db.payment.create({ data: { orderId: order.id, provider: 'CHAPA', txRef: `KST-TEST-${order.id.slice(0, 8)}`, amountMinor, currency: 'ETB' } });
}

describe('checkout guards', () => {
  it('requires payment for paid courses', async () => {
    const s = await login('payer@kstuppl.test', 'Learner-Pass-2026');
    const res = await api.post(`/api/v1/courses/${courseId}/enroll`).set(bearer(s));
    expect(res.status).toBe(402);
  });

  it('reports unavailable payments honestly when the provider is not configured', async () => {
    const s = await login('payer@kstuppl.test', 'Learner-Pass-2026');
    const res = await api.post('/api/v1/checkout').set(bearer(s)).send({ courseId });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTEGRATION_UNAVAILABLE');
    expect(await db.enrollment.count({ where: { userId: learnerId, courseId } })).toBe(0);
  });
});

describe('payment verification', () => {
  it('rejects an amount mismatch without enrolling', async () => {
    const payment = await pendingPayment();
    const result = await applyVerification(payment, { status: 'success', txRef: payment.txRef, reference: 'APX1', amountMinor: 100, currency: 'ETB', method: 'telebirr', raw: {} }, 'test');
    expect(result.status).toBe('FAILED');
    expect(await db.enrollment.count({ where: { userId: learnerId, courseId } })).toBe(0);
  });

  it('marks the order paid and enrolls exactly once, even when verified repeatedly', async () => {
    const payment = await pendingPayment();
    const verified = { status: 'success' as const, txRef: payment.txRef, reference: 'APX2', amountMinor: 49_900, currency: 'ETB', method: 'telebirr', raw: {} };
    await Promise.all([applyVerification(payment, verified, 'webhook'), applyVerification(payment, verified, 'return')]);
    await applyVerification(payment, verified, 'callback');
    const order = await db.order.findUniqueOrThrow({ where: { id: payment.orderId } });
    expect(order.status).toBe('PAID');
    const enrollments = await db.enrollment.findMany({ where: { userId: learnerId, courseId } });
    expect(enrollments).toHaveLength(1);
    expect(enrollments[0].source).toBe('PURCHASE');
    expect(await db.notification.count({ where: { userId: learnerId, type: 'PAYMENT_RECEIVED' } })).toBe(1);
  });

  it('marks declined payments failed', async () => {
    const payment = await pendingPayment();
    const result = await applyVerification(payment, { status: 'failed', txRef: payment.txRef, reference: null, amountMinor: 0, currency: 'ETB', method: null, raw: {} }, 'test');
    expect(result.status).toBe('FAILED');
    expect((await db.order.findUniqueOrThrow({ where: { id: payment.orderId } })).status).toBe('FAILED');
  });
});

describe('webhooks', () => {
  it('rejects unsigned or wrongly signed webhooks but records them', async () => {
    const body = JSON.stringify({ webhook_type: 'payment', merchant_reference: 'KST-UNKNOWN', status: 'success' });
    const res = await api.post('/api/v1/payments/chapa/webhook').set('Content-Type', 'application/json').set('x-chapa-signature', 'deadbeef').send(body);
    expect(res.status).toBe(401);
    expect(await db.paymentEvent.count({ where: { signatureValid: false } })).toBeGreaterThan(0);
  });

  it('accepts a correctly signed webhook but takes no action without server verification', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const body = JSON.stringify({ webhook_type: 'payment', event: 'payment.success', merchant_reference: 'KST-NOT-A-PAYMENT', status: 'success', amount: '49900' });
    const signature = createHmac('sha256', 'test-webhook-secret').update(body).digest('hex');
    const res = await api.post('/api/v1/payments/chapa/webhook').set('Content-Type', 'application/json').set('x-chapa-signature', signature).send(body);
    expect(res.status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('refund requests', () => {
  it('lets a learner request a refund for a paid order within the window', async () => {
    const s = await login('payer@kstuppl.test', 'Learner-Pass-2026');
    const order = await db.order.findFirstOrThrow({ where: { userId: learnerId, status: 'PAID' } });
    const res = await api.post(`/api/v1/me/orders/${order.id}/refund-request`).set(bearer(s)).send({ reason: 'I purchased the wrong course by mistake.' });
    expect(res.status).toBe(201);
    const dup = await api.post(`/api/v1/me/orders/${order.id}/refund-request`).set(bearer(s)).send({ reason: 'I purchased the wrong course by mistake.' });
    expect(dup.status).toBe(409);
    const owner = await login(OWNER.email, OWNER.password);
    const approve = await api.post(`/api/v1/admin/refunds/${res.body.data.id}/decision`).set(bearer(owner)).send({ decision: 'APPROVE' });
    expect(approve.status).toBe(503);
  });

  it('refuses a staff refund without provider credentials and leaves no refund record behind', async () => {
    const owner = await login(OWNER.email, OWNER.password);
    const order = await db.order.findFirstOrThrow({ where: { userId: learnerId, status: 'PAID' } });
    const before = await db.refund.count();
    const res = await api.post(`/api/v1/admin/orders/${order.id}/refund`).set(bearer(owner)).send({ reason: 'Duplicate purchase confirmed by support.' });
    expect(res.status).toBe(503);
    expect(await db.refund.count()).toBe(before);
  });
});
