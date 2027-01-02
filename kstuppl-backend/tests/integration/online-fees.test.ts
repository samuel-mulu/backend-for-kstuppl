/**
 * Training fees paid online and the SMS connection tools. Chapa and Geez SMS cannot be reached from
 * tests, so Chapa's checkout start is answered locally and verifications are passed in directly.
 */
import { createHmac } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { readCredit, smsOutbox } from '../../src/integrations/sms.js';
import { applyVerification } from '../../src/modules/commerce/commerce.service.js';
import { drainSms } from '../../src/modules/sms/sms.service.js';
import { OWNER, api, bearer, login, register, type Session } from '../helpers.js';

const v1 = '/api/v1';
const SECRET = 'CHAPA_TEST_online-fee-tests';
let owner: Session;
let learner: Session;
let registrationId: string;
let initialize: MockInstance<typeof fetch>;
const saved = { key: env.CHAPA_SECRET_KEY, configured: env.paymentsConfigured };

const payOnline = (as: Session, amountMinor: number, id = registrationId) => api.post(`${v1}/me/student/programs/${id}/pay`).set(bearer(as)).send({ amountMinor });
const balance = async () => (await db.programRegistration.findUniqueOrThrow({ where: { id: registrationId } })).balanceMinor;
const verified = (payment: { txRef: string; amountMinor: number }, amountMinor = payment.amountMinor) => ({ status: 'success' as const, txRef: payment.txRef, reference: `CH-${payment.txRef.slice(-6)}`, amountMinor, currency: 'ETB', method: 'telebirr', raw: {} });
const paymentOf = (orderId: string) => db.payment.findFirstOrThrow({ where: { orderId } });
const report = async () => {
  const month = today().slice(0, 7);
  return (await api.get(`${v1}/admin/finance/report?from=${month}&to=${month}`).set(bearer(owner)).expect(200)).body.data.totals as { studentPaymentsMinor: number; onlineMinor: number; incomeMinor: number };
};

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  const program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: 'Accounting Basics', registrationFeeMinor: 0, feeMinor: 300_000, monthlyFeeMinor: 100_000, durationMonths: 3 }).expect(201)).body.data;
  learner = await register('Fee Learner', 'fee@kstuppl.test');
  const asked = (await api.post(`${v1}/me/student/programs`).set(bearer(learner)).send({ programId: program.id, plan: 'MONTHLY', agreed: true }).expect(201)).body.data;
  registrationId = asked.registrations[0].id;

  Object.assign(env, { CHAPA_SECRET_KEY: SECRET, paymentsConfigured: true });
  await api.put(`${v1}/admin/settings`).set(bearer(owner)).send({ values: { 'commerce.paymentsEnabled': true } }).expect(200);
  const realFetch = globalThis.fetch;
  initialize = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === `${env.CHAPA_BASE_URL}/payments/hosted`) return Response.json({ status: 'success', data: { checkout_url: `https://checkout.chapa.global/${randomUUID()}` } });
    // Nothing else may reach Chapa from these tests.
    if (url.startsWith(env.CHAPA_BASE_URL)) return Response.json({ status: 'error', message: 'Not available in tests', error: { code: 'NOT_FOUND' } }, { status: 404 });
    return realFetch(input, init);
  });
});
beforeEach(async () => {
  await drainSms();
  smsOutbox.length = 0;
});
afterAll(async () => {
  initialize.mockRestore();
  Object.assign(env, { CHAPA_SECRET_KEY: saved.key, paymentsConfigured: saved.configured });
  await drainSms();
  await db.$disconnect();
});

describe('training fees paid online', () => {
  it('opens only after the office accepts the program, and suggests what is due', async () => {
    expect((await payOnline(learner, 100_000)).body.error.code).toBe('INVALID_STATE');
    await api.post(`${v1}/admin/registrations/${registrationId}/status`).set(bearer(owner)).send({ status: 'ACTIVE' }).expect(204);
    const mine = (await api.get(`${v1}/me/student`).set(bearer(learner)).expect(200)).body.data;
    expect(mine.registrations[0]).toMatchObject({ status: 'ACTIVE', balanceMinor: 300_000, dueMinor: 100_000 });
  });

  it('checks the amount and whose program it is', async () => {
    expect((await payOnline(learner, 500)).status).toBe(400); // below 10 ETB
    expect((await payOnline(learner, 300_001)).status).toBe(400); // more than is owed
    const other = await register('Other Learner', 'other-fee@kstuppl.test');
    expect((await payOnline(other, 100_000)).status).toBe(404);
    expect(await db.order.count({ where: { registrationId } })).toBe(0);
  });

  it('turns a confirmed payment into exactly one office receipt, counted once in finance', async () => {
    const before = await report();
    const started = await payOnline(learner, 150_000).expect(200);
    expect(started.body.data.checkoutUrl).toMatch(/^https:\/\/checkout\.chapa\.global\//);
    // Pressing the button again reuses the open checkout instead of starting a second one.
    const calls = initialize.mock.calls.length;
    expect((await payOnline(learner, 150_000).expect(200)).body.data.orderId).toBe(started.body.data.orderId);
    expect(initialize.mock.calls.length).toBe(calls);

    const payment = await paymentOf(started.body.data.orderId);
    await Promise.all([applyVerification(payment, verified(payment), 'webhook'), applyVerification(payment, verified(payment), 'return')]);
    await applyVerification(payment, verified(payment), 'scheduled');

    const receipts = await db.studentPayment.findMany({ where: { registrationId }, include: { method: true, type: true } });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ amountMinor: 150_000, receivedById: null, requestKey: payment.id, reference: 'CH-' + payment.txRef.slice(-6), method: { name: 'Chapa' }, type: { purpose: 'PROGRAM_FEE' } });
    expect(await balance()).toBe(150_000);

    const order = (await api.get(`${v1}/me/orders/${started.body.data.orderId}`).set(bearer(learner)).expect(200)).body.data;
    expect(order).toMatchObject({ status: 'PAID', items: [], registration: { balanceMinor: 150_000, program: { name: 'Accounting Basics' } }, receipt: { id: receipts[0].id, receiptNo: expect.stringMatching(/^RCP-\d{6}$/) } });
    await api.get(`${v1}/me/student/payments/${receipts[0].id}/receipt`).set(bearer(learner)).expect(200);

    await drainSms();
    expect(smsOutbox.map((m) => m.text)).toEqual([expect.stringMatching(/received 1,500 ETB .*Remaining balance: 1,500 ETB/)]);
    expect(await db.notification.count({ where: { userId: learner.user.id, type: 'PAYMENT' } })).toBe(1);
    expect(await db.notification.count({ where: { userId: learner.user.id, type: 'PAYMENT_RECEIVED' } })).toBe(0);

    const after = await report();
    expect(after.studentPaymentsMinor - before.studentPaymentsMinor).toBe(150_000);
    expect(after.onlineMinor).toBe(before.onlineMinor);
    expect(after.incomeMinor - before.incomeMinor).toBe(150_000);
  });

  it('gives no receipt when Chapa reports a different amount', async () => {
    const started = await payOnline(learner, 50_000).expect(200);
    const payment = await paymentOf(started.body.data.orderId);
    expect((await applyVerification(payment, verified(payment, 5_000), 'webhook')).status).toBe('FAILED');
    expect(await db.studentPayment.count({ where: { registrationId } })).toBe(1);
    expect(await balance()).toBe(150_000);
  });

  it('still records money that arrives after the office took the rest in cash', async () => {
    const started = await payOnline(learner, 150_000).expect(200);
    const options = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data;
    const studentId = (await db.programRegistration.findUniqueOrThrow({ where: { id: registrationId } })).studentId;
    await api
      .post(`${v1}/admin/student-payments`)
      .set(bearer(owner))
      .send({ studentId, registrationId, typeId: options.paymentTypes.find((t: { name: string }) => t.name === 'Monthly').id, methodId: options.paymentMethods.find((m: { name: string }) => m.name === 'Cash').id, amountMinor: 150_000, paidOn: today(), requestKey: randomUUID() })
      .expect(201);
    expect(await balance()).toBe(0);
    const payment = await paymentOf(started.body.data.orderId);
    expect((await applyVerification(payment, verified(payment), 'return')).status).toBe('SUCCEEDED');
    expect(await db.studentPayment.count({ where: { registrationId, voidedAt: null } })).toBe(3);
    expect(await balance()).toBe(0);
    expect((await payOnline(learner, 100_000)).body.error.message).toBe('This program is already fully paid');
  });

  it('leaves refunds of training fees to the office', async () => {
    const paid = await db.order.findFirstOrThrow({ where: { registrationId, status: 'PAID' } });
    const asked = await api.post(`${v1}/me/orders/${paid.id}/refund-request`).set(bearer(learner)).send({ reason: 'I paid this fee twice by mistake.' });
    expect(asked.status).toBe(409);
    expect(asked.body.error.message).toMatch(/void the receipt/);
    expect((await api.post(`${v1}/admin/orders/${paid.id}/refund`).set(bearer(owner)).send({ reason: 'Paid twice.' })).status).toBe(409);
    const orders = (await api.get(`${v1}/admin/orders?search=Accounting`).set(bearer(owner)).expect(200)).body.data;
    expect(orders.length).toBeGreaterThan(0);
    expect(orders[0].registration.program.name).toBe('Accounting Basics');
  });

  it('accepts only webhooks signed with the webhook secret', async () => {
    const body = JSON.stringify({ webhook_type: 'payment', event: 'payment.success', merchant_reference: 'KSF-NOT-A-PAYMENT', status: 'success' });
    const send = (headers: Record<string, string>) => api.post(`${v1}/payments/chapa/webhook`).set('Content-Type', 'application/json').set(headers).send(body);
    expect((await send({ 'x-chapa-signature': createHmac('sha256', 'test-webhook-secret').update(body).digest('hex') })).status).toBe(200);
    expect((await send({ 'x-chapa-signature': createHmac('sha256', SECRET).update(body).digest('hex') })).status).toBe(401);
    expect((await send({ 'x-chapa-signature': createHmac('sha256', 'someone-else').update(body).digest('hex') })).status).toBe(401);
  });
});

describe('SMS connection', () => {
  it('sends a test message to any phone, for administrators only', async () => {
    const res = await api.post(`${v1}/admin/sms/test`).set(bearer(owner)).send({ phone: '0911 000 999' }).expect(200);
    expect(res.body.data).toMatchObject({ sent: true, phone: '251911000999' });
    expect(smsOutbox).toEqual([{ to: '251911000999', text: expect.stringMatching(/^Test message from .+\. SMS is working\.$/) }]);
    expect((await api.post(`${v1}/admin/sms/test`).set(bearer(owner)).send({ phone: '12ab' })).status).toBe(400);
    expect((await api.post(`${v1}/admin/sms/test`).set(bearer(learner)).send({ phone: '0911000999' })).status).toBe(403);
    expect(await db.smsMessage.count({ where: { phone: '251911000999' } })).toBe(0);
  });

  it('shows the set-up, and the credit only for Geez SMS', async () => {
    const res = await api.get(`${v1}/admin/sms/connection`).set(bearer(owner)).expect(200);
    expect(res.body.data).toMatchObject({ transport: 'memory', enabled: true, credit: null });
    expect((await api.get(`${v1}/admin/sms/connection`).set(bearer(learner))).status).toBe(403);
  });

  it('finds the credit in the answers Geez SMS may give', () => {
    expect(readCredit({ error: false, data: { balance: '1,250' } })).toBe(1250);
    expect(readCredit({ sms_count: 30 })).toBe(30);
    expect(readCredit({ error: false, msg: 'ok' })).toBeNull();
    expect(readCredit('nothing')).toBeNull();
  });
});
