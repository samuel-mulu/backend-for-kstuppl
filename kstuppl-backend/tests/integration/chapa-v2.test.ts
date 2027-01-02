/**
 * Chapa API v2: checkout, verification, webhooks and refunds against a local stand-in for Chapa that
 * follows the v2 documentation (docs.chapa.global). No request leaves this machine.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { db } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { keyMode, verifyWebhookSignature } from '../../src/integrations/chapa.js';
import { reconcilePending } from '../../src/modules/commerce/commerce.service.js';
import { OWNER, api, bearer, login, register, type Session } from '../helpers.js';

const v1 = '/api/v1';
const KEY = 'CHAPA_TEST_v2-integration-tests';
const WEBHOOK_SECRET = 'test-webhook-secret';
const BASE = 'https://api.chapa.global/v2';

// ─── The stand-in for Chapa ───

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}
interface FakePayment {
  status: string;
  amount: number;
  currency: string;
  chapaRef: string;
  /** What verification reports instead of the real values (to test mismatches). */
  report?: Partial<{ amount: number; currency: string; merchant_reference: string }>;
}
interface FakeRefund {
  chapaRef: string;
  paymentRef: string;
  amount: number;
  status: string;
}

const calls: Call[] = [];
const payments = new Map<string, FakePayment>();
const refunds = new Map<string, FakeRefund>(); // by refund reference
const replies = new Map<string, () => Response>(); // by Idempotency-Key: the same key replays the first answer
/** Lets a test break Chapa: return a Response to answer instead, or throw to simulate no answer. */
let interfere: ((call: Call) => Response | undefined) | null = null;

const success = (data: unknown, message = 'OK') => Response.json({ status: 'success', message, data });
const error = (status: number, code: string, message: string) => Response.json({ status: 'error', message, error: { code, details: null } }, { status });
const ref = (prefix: string) => `${prefix}${randomBytes(5).toString('hex').toUpperCase()}`;

function chapa(call: Call): Response {
  const key = call.headers['idempotency-key'];
  if (call.headers.authorization !== `Bearer ${KEY}`) return error(401, 'UNAUTHORIZED', 'Invalid API key or User does not exist');
  if (call.method === 'POST' && call.path === '/payments/hosted') {
    if (!key) return error(400, 'MISSING_REQUIRED_FIELD', 'Idempotency-Key header is required for payment operations');
    if (!replies.has(key)) {
      const body = call.body!;
      const merchantRef = String(body.merchant_reference);
      if (payments.has(merchantRef)) return error(409, 'INVALID_STATE', 'Merchant reference has been used before');
      const chapaRef = ref('CH');
      payments.set(merchantRef, { status: 'PENDING', amount: Number(body.amount), currency: String(body.currency), chapaRef });
      replies.set(key, () => success({ checkout_url: `https://checkout.chapa.global/${chapaRef}`, created_at: new Date().toISOString() }, 'Payment initiated successfully'));
    }
    return replies.get(key)!();
  }
  let m = /^\/payments\/([^/]+)\/verify$/.exec(call.path);
  if (call.method === 'GET' && m) {
    const merchantRef = decodeURIComponent(m[1]);
    const p = payments.get(merchantRef);
    if (!p) return error(404, 'NOT_FOUND', 'Payment not found');
    return success({ chapa_reference: p.chapaRef, merchant_reference: merchantRef, amount: p.amount, currency: p.currency, status: p.status, payment_method: 'telebirr', customer: { first_name: 'Private', phone_number: '+251911000000' }, ...p.report });
  }
  m = /^\/payments\/([^/]+)\/cancel$/.exec(call.path);
  if (call.method === 'PUT' && m) {
    const p = payments.get(decodeURIComponent(m[1]));
    if (!p) return error(404, 'NOT_FOUND', 'Payment not found');
    if (p.status !== 'PENDING') return error(409, 'INVALID_STATE', 'Payment can no longer be cancelled');
    p.status = 'CANCELLED';
    return success({ status: 'CANCELLED' }, 'Checkout link cancelled successfully');
  }
  if (call.method === 'POST' && call.path === '/refunds') {
    if (!key) return error(400, 'MISSING_REQUIRED_FIELD', 'Idempotency-Key header is required');
    if (!replies.has(key)) {
      const body = call.body!;
      const refund: FakeRefund = { chapaRef: ref('REF'), paymentRef: String(body.payment_reference), amount: Number(body.amount), status: 'PENDING' };
      refunds.set(refund.chapaRef, refund);
      replies.set(key, () => success({ chapa_reference: refund.chapaRef, payment_reference: refund.paymentRef, amount: refund.amount, currency: 'ETB', status: 'PENDING' }, 'Refund created successfully'));
    }
    return replies.get(key)!();
  }
  m = /^\/refunds\/([^/]+)\/verify$/.exec(call.path);
  if (call.method === 'GET' && m) {
    const r = refunds.get(decodeURIComponent(m[1]));
    if (!r) return error(404, 'NOT_FOUND', 'Refund not found');
    return success({ chapa_reference: r.chapaRef, payment_reference: r.paymentRef, amount: r.amount, currency: 'ETB', status: r.status });
  }
  return error(404, 'NOT_FOUND', `No such route ${call.method} ${call.path}`);
}

const callsTo = (method: string, path: string | RegExp) => calls.filter((c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)));
const sign = (body: string, secret = WEBHOOK_SECRET) => createHmac('sha256', secret).update(body).digest('hex');
const webhook = (body: string, signature?: string) => {
  const req = api.post(`${v1}/payments/chapa/webhook`).set('Content-Type', 'application/json');
  return (signature === undefined ? req : req.set('x-chapa-signature', signature)).send(body);
};

// ─── Test data ───

let fetchMock: MockInstance<typeof fetch>;
let owner: Session;
let learner: Session;
let ownerId: string;
let categoryId: string;
const saved = { key: env.CHAPA_SECRET_KEY, configured: env.paymentsConfigured, base: env.CHAPA_BASE_URL };

async function newCourse(priceMinor = 49_900) {
  const slug = `v2-course-${randomBytes(4).toString('hex')}`;
  return db.course.create({ data: { title: `Chapa v2 course ${slug}`, slug, description: 'Paid course used by the Chapa v2 tests.', status: 'PUBLISHED', publishedAt: new Date(), priceMinor, instructorId: ownerId, primaryCategoryId: categoryId } });
}
async function startCheckout(as: Session, courseId: string) {
  const res = await api.post(`${v1}/checkout`).set(bearer(as)).send({ courseId }).expect(200);
  const payment = await db.payment.findFirstOrThrow({ where: { orderId: res.body.data.orderId } });
  return { orderId: res.body.data.orderId as string, checkoutUrl: res.body.data.checkoutUrl as string, payment };
}
const verifyOrder = (as: Session, orderId: string) => api.post(`${v1}/me/orders/${orderId}/verify`).set(bearer(as));
const enrollments = (courseId: string, userId = learner.user.id) => db.enrollment.findMany({ where: { userId, courseId } });
async function paidOrder() {
  const course = await newCourse();
  const started = await startCheckout(learner, course.id);
  payments.get(started.payment.txRef)!.status = 'SUCCESS';
  await verifyOrder(learner, started.orderId).expect(200);
  return { course, ...started, payment: await db.payment.findUniqueOrThrow({ where: { id: started.payment.id } }) };
}

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  ownerId = owner.user.id;
  categoryId = (await db.category.findFirstOrThrow()).id;
  learner = await register('Chapa Learner', 'chapa-v2@kstuppl.test');
  Object.assign(env, { CHAPA_SECRET_KEY: KEY, paymentsConfigured: true, CHAPA_BASE_URL: BASE });
  await api.put(`${v1}/admin/settings`).set(bearer(owner)).send({ values: { 'commerce.paymentsEnabled': true } }).expect(200);
  const realFetch = globalThis.fetch;
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(BASE)) return realFetch(input, init);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const call: Call = { method: init?.method ?? 'GET', path: url.slice(BASE.length), headers, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null };
    calls.push(call);
    const answer = chapa(call); // Chapa acts first, so "no answer" can also mean "done, but the reply was lost"
    const replaced = interfere?.(call);
    return replaced ?? answer;
  });
});
beforeEach(() => {
  calls.length = 0;
  interfere = null;
});
afterAll(async () => {
  fetchMock.mockRestore();
  Object.assign(env, { CHAPA_SECRET_KEY: saved.key, paymentsConfigured: saved.configured, CHAPA_BASE_URL: saved.base });
  await db.$disconnect();
});

// ─── Tests ───

describe('Chapa v2 checkout', () => {
  it('starts a hosted checkout in whole santim, with a short merchant reference and the payment id as idempotency key', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id);
    expect(started.checkoutUrl).toMatch(/^https:\/\/checkout\.chapa\.global\/CH/);
    expect(started.payment.txRef).toMatch(/^KST-[0-9a-f]{16}$/);
    expect(started.payment.txRef.length).toBeLessThanOrEqual(20);

    const [call] = callsTo('POST', '/payments/hosted');
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call.headers['idempotency-key']).toBe(started.payment.id);
    expect(call.body).toMatchObject({ amount: 49_900, currency: 'ETB', merchant_reference: started.payment.txRef, meta: { order_id: started.orderId } });
    expect(call.body!.return_url).toBe(`${env.APP_ORIGIN}/checkout/return?order=${started.orderId}`);
    expect(call.body!.customer).toMatchObject({ first_name: 'Chapa', last_name: 'Learner', email: 'chapa-v2@kstuppl.test', phone_number: expect.stringMatching(/^\+2519\d{8}$/) });
    expect(call.body).not.toHaveProperty('callback_url');

    // Pressing the button again reuses the open checkout.
    const again = await api.post(`${v1}/checkout`).set(bearer(learner)).send({ courseId: course.id }).expect(200);
    expect(again.body.data).toEqual({ orderId: started.orderId, checkoutUrl: started.checkoutUrl });
    expect(callsTo('POST', '/payments/hosted')).toHaveLength(1);
  });

  it('shows learners a plain message when Chapa refuses the API key, and keeps Chapa’s words for staff', async () => {
    const course = await newCourse();
    interfere = () => error(401, 'UNAUTHORIZED', 'Invalid API key or User does not exist');
    const res = await api.post(`${v1}/checkout`).set(bearer(learner)).send({ courseId: course.id });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('INTEGRATION_FAILED');
    expect(res.body.error.message).toBe('Online payments are temporarily unavailable. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain(KEY);
    expect(callsTo('POST', '/payments/hosted')).toHaveLength(1); // a refusal is not retried
    const order = await db.order.findFirstOrThrow({ where: { userId: learner.user.id, items: { some: { courseId: course.id } } }, include: { payments: true } });
    expect(order.status).toBe('FAILED');
    expect(order.payments[0]).toMatchObject({ status: 'FAILED', failureReason: expect.stringMatching(/401 UNAUTHORIZED: Invalid API key/) });
    expect(await enrollments(course.id)).toHaveLength(0);
  });

  it('asks again with the same idempotency key after no answer, and Chapa opens only one checkout', async () => {
    const course = await newCourse();
    let silent = 1;
    interfere = (call) => {
      if (call.path === '/payments/hosted' && silent-- > 0) throw new TypeError('fetch failed');
      return undefined;
    };
    const started = await startCheckout(learner, course.id);
    const attempts = callsTo('POST', '/payments/hosted');
    expect(attempts).toHaveLength(2);
    expect(new Set(attempts.map((c) => c.headers['idempotency-key']))).toEqual(new Set([started.payment.id]));
    expect([...payments.keys()].filter((k) => k === started.payment.txRef)).toHaveLength(1);
    expect(started.checkoutUrl).toMatch(/^https:\/\/checkout\.chapa\.global\//);
  });

  it('keeps the payment pending when Chapa stays silent; the next press reuses the same payment and key', async () => {
    const course = await newCourse();
    interfere = (call) => {
      if (call.path === '/payments/hosted') throw new TypeError('fetch failed');
      return undefined;
    };
    const res = await api.post(`${v1}/checkout`).set(bearer(learner)).send({ courseId: course.id });
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe('The payment provider could not be reached. Please try again.');
    const pending = await db.payment.findFirstOrThrow({ where: { order: { userId: learner.user.id, items: { some: { courseId: course.id } } } }, include: { order: true } });
    expect(pending).toMatchObject({ status: 'PENDING', checkoutUrl: null, order: { status: 'PENDING' } });

    interfere = null;
    calls.length = 0;
    const started = await startCheckout(learner, course.id);
    expect(started.orderId).toBe(pending.orderId);
    expect(callsTo('POST', '/payments/hosted')[0].headers['idempotency-key']).toBe(pending.id);
    expect((await db.payment.findUniqueOrThrow({ where: { id: pending.id } })).checkoutUrl).toBe(started.checkoutUrl);
  });

  it('closes a checkout that never opened and that Chapa does not know', async () => {
    const course = await newCourse();
    const order = await db.order.create({ data: { userId: learner.user.id, totalMinor: 49_900, items: { create: { courseId: course.id, title: course.title, priceMinor: 49_900 } } } });
    const payment = await db.payment.create({ data: { orderId: order.id, provider: 'CHAPA', txRef: `KST-${randomBytes(8).toString('hex')}`, amountMinor: 49_900, currency: 'ETB', createdAt: new Date(Date.now() - 2 * 3600_000) } });
    await reconcilePending(10);
    expect(await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'FAILED', failureReason: 'The checkout was never opened' });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('FAILED');
  });

  it('closes the old checkout at Chapa when the learner starts again later, so it cannot be paid twice', async () => {
    const course = await newCourse();
    const first = await startCheckout(learner, course.id);
    await db.payment.update({ where: { id: first.payment.id }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    calls.length = 0;
    const second = await startCheckout(learner, course.id);
    expect(second.orderId).not.toBe(first.orderId);
    expect(callsTo('PUT', `/payments/${first.payment.txRef}/cancel`)).toHaveLength(1);
    expect(payments.get(first.payment.txRef)!.status).toBe('CANCELLED');
    expect((await db.order.findUniqueOrThrow({ where: { id: first.orderId } })).status).toBe('CANCELLED');
  });
});

describe('Chapa v2 verification', () => {
  it('enrolls only after Chapa confirms the payment on the server', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id);
    expect(await enrollments(course.id)).toHaveLength(0); // starting a checkout grants nothing
    payments.get(started.payment.txRef)!.status = 'SUCCESS';
    const res = await verifyOrder(learner, started.orderId).expect(200);
    expect(res.body.data.status).toBe('PAID');
    expect(callsTo('GET', `/payments/${started.payment.txRef}/verify`)).toHaveLength(1);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: started.payment.id } });
    expect(payment).toMatchObject({ status: 'SUCCEEDED', providerReference: payments.get(started.payment.txRef)!.chapaRef, method: 'telebirr' });
    expect(await enrollments(course.id)).toHaveLength(1);
    const event = await db.paymentEvent.findFirstOrThrow({ where: { paymentId: payment.id, source: 'verify:return' } });
    expect(JSON.stringify(event.payload)).not.toContain('Private'); // customer details are not stored
  });

  it('leaves a pending payment pending', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id);
    for (const status of ['PENDING', 'INCOMPLETE', 'AUTH_NEEDED']) {
      payments.get(started.payment.txRef)!.status = status;
      expect((await verifyOrder(learner, started.orderId).expect(200)).body.data.status).toBe('PENDING');
    }
    expect(await enrollments(course.id)).toHaveLength(0);
  });

  it('fails payments Chapa reports as failed or cancelled', async () => {
    for (const status of ['FAILED', 'CANCELLED']) {
      const course = await newCourse();
      const started = await startCheckout(learner, course.id);
      payments.get(started.payment.txRef)!.status = status;
      expect((await verifyOrder(learner, started.orderId).expect(200)).body.data.status).toBe('FAILED');
      expect(await db.payment.findUniqueOrThrow({ where: { id: started.payment.id } })).toMatchObject({ status: 'FAILED', failureReason: `Chapa reported the payment as ${status}` });
      expect(await enrollments(course.id)).toHaveLength(0);
    }
  });

  it('refuses a success with the wrong amount, currency or merchant reference', async () => {
    const wrong = [{ amount: 100 }, { currency: 'USD' }, { merchant_reference: 'KST-0000000000000000' }];
    for (const report of wrong) {
      const course = await newCourse();
      const started = await startCheckout(learner, course.id);
      Object.assign(payments.get(started.payment.txRef)!, { status: 'SUCCESS', report });
      expect((await verifyOrder(learner, started.orderId).expect(200)).body.data.status).toBe('FAILED');
      expect(await db.payment.findUniqueOrThrow({ where: { id: started.payment.id } })).toMatchObject({ status: 'FAILED', failureReason: 'Verified amount, currency or reference did not match the order' });
      expect(await enrollments(course.id)).toHaveLength(0);
      expect(await db.auditLog.count({ where: { action: 'payment.mismatch', entityId: started.payment.id } })).toBe(1);
    }
  });

  it('settles concurrent verifications once', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id);
    payments.get(started.payment.txRef)!.status = 'SUCCESS';
    await Promise.all([verifyOrder(learner, started.orderId), verifyOrder(learner, started.orderId), api.post(`${v1}/admin/payments/${started.payment.id}/reconcile`).set(bearer(owner)), reconcilePending(0)]);
    expect((await db.order.findUniqueOrThrow({ where: { id: started.orderId } })).status).toBe('PAID');
    expect(await enrollments(course.id)).toHaveLength(1);
    expect(await db.auditLog.count({ where: { action: 'payment.succeeded', entityId: started.payment.id } })).toBe(1);
  });

  it('never enrolls twice: a second checkout is refused and a second paid order changes nothing', async () => {
    const { course } = await paidOrder();
    const again = await api.post(`${v1}/checkout`).set(bearer(learner)).send({ courseId: course.id });
    expect(again.status).toBe(409);
    // A second order paid outside the normal flow still gives one enrollment.
    const order = await db.order.create({ data: { userId: learner.user.id, totalMinor: 49_900, items: { create: { courseId: course.id, title: course.title, priceMinor: 49_900 } } } });
    const txRef = `KST-${randomBytes(8).toString('hex')}`;
    await db.payment.create({ data: { orderId: order.id, provider: 'CHAPA', txRef, amountMinor: 49_900, currency: 'ETB' } });
    payments.set(txRef, { status: 'SUCCESS', amount: 49_900, currency: 'ETB', chapaRef: ref('CH') });
    await verifyOrder(learner, order.id).expect(200);
    expect(await enrollments(course.id)).toHaveLength(1);
  });
});

describe('Chapa v2 webhooks', () => {
  it('confirms with Chapa before acting, and handles a repeated delivery once', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id);
    payments.get(started.payment.txRef)!.status = 'SUCCESS';
    const body = JSON.stringify({ webhook_type: 'payment', event: 'payment.success', status: 'success', mode: 'test', amount: '49900', currency: 'ETB', merchant_reference: started.payment.txRef, chapa_reference: 'CHX', customer: { first_name: 'Private', email: 'private@example.com' } });
    await webhook(body, sign(body)).expect(200);
    await webhook(body, sign(body)).expect(200);
    expect(callsTo('GET', `/payments/${started.payment.txRef}/verify`)).toHaveLength(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: started.orderId } })).status).toBe('PAID');
    expect(await enrollments(course.id)).toHaveLength(1);
    expect(await db.notification.count({ where: { userId: learner.user.id, type: 'PAYMENT_RECEIVED', body: { contains: course.title } } })).toBe(1);
    const events = await db.paymentEvent.findMany({ where: { paymentId: started.payment.id, source: 'webhook' } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0].payload)).not.toContain('private@example.com');
  });

  it('takes no action on a webhook body alone', async () => {
    const course = await newCourse();
    const started = await startCheckout(learner, course.id); // Chapa still says PENDING
    const body = JSON.stringify({ webhook_type: 'payment', event: 'payment.success', status: 'success', amount: '49900', currency: 'ETB', merchant_reference: started.payment.txRef });
    await webhook(body, sign(body)).expect(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: started.orderId } })).status).toBe('PENDING');
    expect(await enrollments(course.id)).toHaveLength(0);
  });

  it('accepts only the webhook secret’s signature of the exact raw body', async () => {
    const raw = '{ "webhook_type": "payment",  "merchant_reference": "KST-unknown" }';
    expect((await webhook(raw, sign(raw))).status).toBe(200);
    expect((await webhook(raw, sign(raw).toUpperCase())).status).toBe(200);
    expect((await webhook(raw, sign(JSON.stringify(JSON.parse(raw))))).status).toBe(401); // re-formatted JSON
    expect((await webhook(raw, sign(raw, KEY))).status).toBe(401); // signed with the API key
    expect((await webhook(raw, 'deadbeef')).status).toBe(401);
    expect((await webhook(raw)).status).toBe(401);
    const onlyOld = await api.post(`${v1}/payments/chapa/webhook`).set('Content-Type', 'application/json').set('chapa-signature', sign(WEBHOOK_SECRET)).send(raw);
    expect(onlyOld.status).toBe(401);
    expect(verifyWebhookSignature(Buffer.from(raw), { 'x-chapa-signature': sign(raw) })).toBe(true);
  });
});

describe('Chapa v2 refunds', () => {
  it('keeps a refund processing until Chapa confirms it, then ends access once', async () => {
    const paid = await paidOrder();
    const res = await api.post(`${v1}/admin/orders/${paid.orderId}/refund`).set(bearer(owner)).send({ reason: 'Bought by mistake, confirmed by support.' }).expect(200);
    expect(res.body.data.status).toBe('PROCESSING');
    const refund = await db.refund.findUniqueOrThrow({ where: { id: res.body.data.id } });
    const [call] = callsTo('POST', '/refunds');
    expect(call.headers['idempotency-key']).toBe(refund.idempotencyKey);
    expect(call.body).toMatchObject({ payment_reference: paid.payment.providerReference, amount: 49_900 });
    expect(refund.providerReference).toMatch(/^REF/);
    expect((await enrollments(paid.course.id))[0].status).toBe('ACTIVE');
    expect((await db.order.findUniqueOrThrow({ where: { id: paid.orderId } })).status).toBe('PAID');

    // Still pending at Chapa: nothing changes.
    await reconcilePending(10);
    expect((await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe('PROCESSING');

    refunds.get(refund.providerReference!)!.status = 'SUCCESS';
    const body = JSON.stringify({ webhook_type: 'refund', event: 'payment.fully_refunded', status: 'fully_refunded', amount: '49900', refunded_amount: '49900', currency: 'ETB', merchant_reference: paid.payment.txRef });
    await webhook(body, sign(body)).expect(200);
    await webhook(body, sign(body)).expect(200);
    await reconcilePending(10);
    expect(await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).toMatchObject({ status: 'SUCCEEDED', processedAt: expect.any(Date) });
    expect((await db.payment.findUniqueOrThrow({ where: { id: paid.payment.id } })).status).toBe('REFUNDED');
    expect((await db.order.findUniqueOrThrow({ where: { id: paid.orderId } })).status).toBe('REFUNDED');
    expect((await enrollments(paid.course.id))[0].status).toBe('REVOKED');
    expect(await db.notification.count({ where: { userId: learner.user.id, type: 'REFUND_COMPLETED' } })).toBe(1);
  });

  it('marks a refund Chapa could not complete as failed; approving it again is a new request', async () => {
    const paid = await paidOrder();
    const res = await api.post(`${v1}/admin/orders/${paid.orderId}/refund`).set(bearer(owner)).send({ reason: 'Duplicate purchase confirmed by support.' }).expect(200);
    const first = await db.refund.findUniqueOrThrow({ where: { id: res.body.data.id } });
    refunds.get(first.providerReference!)!.status = 'FAILED';
    await reconcilePending(10);
    expect(await db.refund.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ status: 'FAILED', idempotencyKey: null });
    expect((await enrollments(paid.course.id))[0].status).toBe('ACTIVE');
    expect((await db.order.findUniqueOrThrow({ where: { id: paid.orderId } })).status).toBe('PAID');

    calls.length = 0;
    await api.post(`${v1}/admin/refunds/${first.id}/decision`).set(bearer(owner)).send({ decision: 'APPROVE' }).expect(200);
    const retried = await db.refund.findUniqueOrThrow({ where: { id: first.id } });
    expect(retried.status).toBe('PROCESSING');
    expect(retried.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(callsTo('POST', '/refunds')[0].headers['idempotency-key']).toBe(retried.idempotencyKey);
  });

  it('after no answer, sends the refund again with the same key, and the customer is refunded once', async () => {
    const paid = await paidOrder();
    // Chapa creates the refund but the answer is lost, twice (the first try and its immediate repeat).
    interfere = (call) => {
      if (call.path === '/refunds') throw new TypeError('fetch failed');
      return undefined;
    };
    const res = await api.post(`${v1}/admin/orders/${paid.orderId}/refund`).set(bearer(owner)).send({ reason: 'Bought by mistake, confirmed by support.' });
    expect(res.status).toBe(502);
    const refund = await db.refund.findFirstOrThrow({ where: { paymentId: paid.payment.id } });
    expect(refund).toMatchObject({ status: 'PROCESSING', providerReference: null, idempotencyKey: expect.any(String) });
    expect(callsTo('POST', '/refunds')).toHaveLength(2);

    interfere = null;
    await reconcilePending(10); // too soon: not sent again yet
    expect(callsTo('POST', '/refunds')).toHaveLength(2);
    await db.refund.update({ where: { id: refund.id }, data: { submittedAt: new Date(Date.now() - 11 * 60_000) } });
    await reconcilePending(10);
    const sent = callsTo('POST', '/refunds');
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((c) => c.headers['idempotency-key']))).toEqual(new Set([refund.idempotencyKey]));
    expect([...refunds.values()].filter((r) => r.paymentRef === paid.payment.providerReference)).toHaveLength(1);
    expect(await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).toMatchObject({ status: 'PROCESSING', providerReference: expect.stringMatching(/^REF/) });
  });
});

describe('Chapa key kinds', () => {
  it('tells test, live and old keys apart without showing them', () => {
    expect(keyMode(undefined)).toBe('not configured');
    expect(keyMode('CHAPA_TEST_abc')).toBe('test');
    expect(keyMode('CHAPA_LIVE_PRIV_abc')).toBe('live');
    expect(keyMode('CHASECK-abc')).toMatch(/old v1 key/);
    expect(keyMode('something')).toBe('unrecognised key');
  });
});
