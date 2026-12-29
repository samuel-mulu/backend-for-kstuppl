import type { OrderStatus, Payment, Prisma, RefundStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { db, lockKey } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { audit } from '../../common/audit.js';
import { type AuthUser } from '../../common/auth.js';
import { AppError, badRequest, conflict, invalidState, notFound, unavailable } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { sha256 } from '../../common/security.js';
import * as chapa from '../../integrations/chapa.js';
import { getSetting } from '../settings/settings.service.js';
import { assertPrerequisites, grantEnrollment, revokeEnrollment } from '../learning/enrollments.service.js';
import { notify } from '../engagement/notifications.service.js';
import { afterPayment, receiptNo, writeOnlineFee } from '../student-payments/student-payments.service.js';
import { birr } from '../sms/sms.service.js';

const PROVIDER = 'CHAPA';
const REUSE_CHECKOUT_MS = 50 * 60_000;
/** Smallest online part payment of a training fee (unless less than that is owed). */
export const MIN_FEE_PAYMENT_MINOR = 10_00;
const FEE_REFUND = 'Training fees are refunded by the office: void the receipt on Student payments, then refund it in the Chapa dashboard.';

async function assertPaymentsAvailable() {
  if (!env.paymentsConfigured) throw unavailable('Online payments are not configured yet. Please check back soon.');
  if (!(await getSetting('commerce.paymentsEnabled'))) throw unavailable('Online payments are temporarily unavailable.');
}

const orderInclude = {
  items: { include: { course: { select: { id: true, slug: true, title: true } } } },
  registration: { select: { id: true, balanceMinor: true, program: { select: { name: true } } } },
  studentPayment: { select: { id: true, receiptSeq: true } },
  payments: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      txRef: true,
      status: true,
      amountMinor: true,
      currency: true,
      method: true,
      failureReason: true,
      verifiedAt: true,
      createdAt: true,
      checkoutUrl: true,
      refunds: { select: { id: true, status: true, amountMinor: true, reason: true, decisionNote: true, createdAt: true, processedAt: true } },
    },
  },
} satisfies Prisma.OrderInclude;

/** Starts checkout for a paid course and returns the provider's hosted checkout URL. */
export async function checkout(user: AuthUser, courseId: string) {
  await assertPaymentsAvailable();
  if (!user.verified) throw new AppError(403, 'FORBIDDEN', 'Confirm your email address or phone number before making a purchase');
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course || course.status !== 'PUBLISHED') throw notFound('Course');
  if (course.priceMinor <= 0) throw invalidState('This course is free. Enroll directly.');
  if (course.instructorId === user.id) throw invalidState('You cannot purchase your own course');
  await assertPrerequisites(user.id, courseId);

  const prepared = await db.$transaction(async (tx) => {
    await lockKey(tx, 'checkout', user.id, courseId);
    const enrolled = await tx.enrollment.findUnique({ where: { userId_courseId: { userId: user.id, courseId } } });
    if (enrolled?.status === 'ACTIVE') throw conflict('You are already enrolled in this course');
    const pending = await tx.order.findFirst({
      where: { userId: user.id, status: 'PENDING', items: { some: { courseId } } },
      include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { createdAt: 'desc' },
    });
    const payment = pending?.payments[0];
    if (pending && payment?.status === 'PENDING' && payment.checkoutUrl && Date.now() - payment.createdAt.getTime() < REUSE_CHECKOUT_MS && pending.totalMinor === course.priceMinor) {
      return { order: pending, payment, reused: true };
    }
    if (pending) await tx.order.update({ where: { id: pending.id }, data: { status: 'CANCELLED' } });
    const order = await tx.order.create({ data: { userId: user.id, totalMinor: course.priceMinor, items: { create: { courseId, title: course.title, priceMinor: course.priceMinor } } } });
    const txRef = `KST-${order.id.slice(0, 8)}-${randomBytes(6).toString('hex')}`;
    const created = await tx.payment.create({ data: { orderId: order.id, provider: PROVIDER, txRef, amountMinor: course.priceMinor, currency: 'ETB' } });
    await audit({ actorId: user.id, action: 'order.create', entityType: 'Order', entityId: order.id, metadata: { courseId, amountMinor: course.priceMinor } }, tx);
    return { order, payment: created, reused: false };
  });
  if (prepared.reused) return { orderId: prepared.order.id, checkoutUrl: prepared.payment.checkoutUrl! };
  return openCheckout(user, prepared, 'KSTUPPL course', course.title);
}

/** Asks Chapa for the hosted checkout page of a prepared order; a refused start fails the order. */
async function openCheckout(user: AuthUser, prepared: { order: { id: string }; payment: Payment }, title: string, description: string) {
  const [firstName, ...rest] = user.name.trim().split(/\s+/);
  try {
    const { checkoutUrl } = await chapa.initializeTransaction({
      txRef: prepared.payment.txRef,
      amountMinor: prepared.payment.amountMinor,
      currency: 'ETB',
      email: user.email,
      phone: user.phone,
      firstName,
      lastName: rest.join(' ') || firstName,
      title,
      description,
      callbackUrl: `${env.API_PUBLIC_URL}/api/v1/payments/chapa/callback`,
      returnUrl: `${env.APP_ORIGIN}/checkout/return?order=${prepared.order.id}`,
    });
    await db.payment.update({ where: { id: prepared.payment.id }, data: { checkoutUrl } });
    return { orderId: prepared.order.id, checkoutUrl };
  } catch (err) {
    await db.$transaction([
      db.payment.update({ where: { id: prepared.payment.id }, data: { status: 'FAILED', failureReason: err instanceof Error ? err.message.slice(0, 300) : 'Initialization failed' } }),
      db.order.update({ where: { id: prepared.order.id }, data: { status: 'FAILED' } }),
    ]);
    throw err;
  }
}

/**
 * Starts an online payment of the student's own training fee. The confirmed payment becomes an
 * ordinary office receipt (see applyVerification), so balances, SMS and reports work as at the desk.
 */
export async function payProgramFee(user: AuthUser, registrationId: string, amountMinor: number) {
  await assertPaymentsAvailable();
  const registration = await db.programRegistration.findUnique({ where: { id: registrationId }, include: { student: { select: { userId: true } }, program: { select: { name: true } } } });
  if (!registration || registration.student.userId !== user.id) throw notFound('Program');
  if (registration.status !== 'ACTIVE' && registration.status !== 'ON_BREAK') throw invalidState('Online payment opens once the office has accepted this program');
  const balance = registration.balanceMinor;
  if (balance === null) throw invalidState('The office has not set the fee for this program yet');
  if (balance <= 0) throw invalidState('This program is already fully paid');
  const min = Math.min(MIN_FEE_PAYMENT_MINOR, balance);
  if (amountMinor < min || amountMinor > balance) {
    throw badRequest(`Enter an amount from ${birr(min)} to ${birr(balance)} ETB`, [{ path: 'amountMinor', message: `From ${birr(min)} to ${birr(balance)} ETB` }]);
  }

  const prepared = await db.$transaction(async (tx) => {
    await lockKey(tx, 'fee-checkout', user.id, registrationId);
    const pending = await tx.order.findFirst({ where: { userId: user.id, status: 'PENDING', registrationId }, include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: { createdAt: 'desc' } });
    const payment = pending?.payments[0];
    if (pending && payment?.status === 'PENDING' && payment.checkoutUrl && Date.now() - payment.createdAt.getTime() < REUSE_CHECKOUT_MS && pending.totalMinor === amountMinor) {
      return { order: pending, payment, reused: true };
    }
    if (pending) await tx.order.update({ where: { id: pending.id }, data: { status: 'CANCELLED' } });
    const order = await tx.order.create({ data: { userId: user.id, totalMinor: amountMinor, registrationId } });
    const txRef = `KSF-${order.id.slice(0, 8)}-${randomBytes(6).toString('hex')}`;
    const created = await tx.payment.create({ data: { orderId: order.id, provider: PROVIDER, txRef, amountMinor, currency: 'ETB' } });
    await audit({ actorId: user.id, action: 'order.create', entityType: 'Order', entityId: order.id, metadata: { registrationId, amountMinor } }, tx);
    return { order, payment: created, reused: false };
  });
  if (prepared.reused) return { orderId: prepared.order.id, checkoutUrl: prepared.payment.checkoutUrl! };
  return openCheckout(user, prepared, 'Training fee', registration.program.name);
}

/**
 * Applies a provider verification to a payment. Only a successful server-side verification with the
 * exact amount and currency marks the order paid; enrollment is granted in the same transaction.
 */
export async function applyVerification(payment: Payment, verified: chapa.VerifiedTransaction, source: string) {
  if (verified.status === 'pending') return { status: payment.status };
  if (verified.status === 'success') {
    const mismatch = verified.amountMinor !== payment.amountMinor || verified.currency.toUpperCase() !== payment.currency || verified.txRef !== payment.txRef;
    if (mismatch) {
      await db.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Verified amount or currency did not match the order' } });
      await audit({ action: 'payment.mismatch', entityType: 'Payment', entityId: payment.id, metadata: { expected: payment.amountMinor, received: verified.amountMinor, currency: verified.currency, source } });
      logger.error({ paymentId: payment.id }, 'Payment verification mismatch');
      return { status: 'FAILED' as const };
    }
    const result = await db.$transaction(async (tx) => {
      await lockKey(tx, 'payment', payment.id);
      const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { order: { include: { items: true } } } });
      if (current.status === 'SUCCEEDED' || current.status === 'REFUNDED') return { changed: false, order: current.order, receipt: null };
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'SUCCEEDED', providerReference: verified.reference, method: verified.method, verifiedAt: new Date(), failureReason: null } });
      let order = await tx.order.update({ where: { id: current.orderId }, data: { status: 'PAID', paidAt: new Date() }, include: { items: true } });
      let receipt: Awaited<ReturnType<typeof writeOnlineFee>> | null = null;
      if (order.registrationId) {
        // A training fee: the money becomes an office receipt in the same transaction.
        receipt = await writeOnlineFee(tx, { registrationId: order.registrationId, amountMinor: payment.amountMinor, requestKey: payment.id, reference: verified.reference ?? payment.txRef });
        const studentPaymentId = 'repeated' in receipt ? receipt.repeated : receipt.created.id;
        order = await tx.order.update({ where: { id: order.id }, data: { studentPaymentId }, include: { items: true } });
      }
      for (const item of order.items) await grantEnrollment(tx, { userId: order.userId, courseId: item.courseId, source: 'PURCHASE', orderId: order.id });
      await audit({ actorId: order.userId, action: 'payment.succeeded', entityType: 'Payment', entityId: payment.id, metadata: { orderId: order.id, amountMinor: payment.amountMinor, source } }, tx);
      return { changed: true, order, receipt };
    });
    if (result.changed && result.receipt) {
      if (!('repeated' in result.receipt)) await afterPayment(result.receipt);
    } else if (result.changed && result.order.items.length) {
      const course = await db.course.findUnique({ where: { id: result.order.items[0].courseId }, select: { title: true, slug: true } });
      await notify(result.order.userId, {
        type: 'PAYMENT_RECEIVED',
        title: 'Payment received — you are enrolled',
        body: `We received ${(payment.amountMinor / 100).toFixed(2)} ETB for “${course?.title}”. Order ${result.order.id.slice(0, 8).toUpperCase()}.`,
        link: course ? `/learn/${course.slug}` : '/learning',
        email: true,
      });
    }
    return { status: 'SUCCEEDED' as const };
  }
  await db.$transaction(async (tx) => {
    const updated = await tx.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'The payment was declined or cancelled', verifiedAt: new Date() } });
    if (updated.count) {
      await tx.order.updateMany({ where: { id: payment.orderId, status: 'PENDING' }, data: { status: 'FAILED' } });
      await audit({ action: 'payment.failed', entityType: 'Payment', entityId: payment.id, metadata: { source } }, tx);
    }
  });
  return { status: 'FAILED' as const };
}

async function recordEvent(source: string, payload: Prisma.InputJsonValue, signatureValid: boolean, paymentId: string | null) {
  const payloadHash = sha256(`${source}:${JSON.stringify(payload)}`);
  try {
    await db.paymentEvent.create({ data: { provider: PROVIDER, source, payloadHash, signatureValid, payload, paymentId } });
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') return false; // duplicate delivery
    throw err;
  }
}

/** Verifies a payment with the provider by tx_ref (return URL, callback, webhook and reconciliation all use this). */
export async function verifyByTxRef(txRef: string, source: string) {
  const payment = await db.payment.findUnique({ where: { txRef } });
  if (!payment) throw notFound('Payment');
  if (payment.status !== 'PENDING') return { status: payment.status, orderId: payment.orderId };
  const verified = await chapa.verifyTransaction(txRef);
  await recordEvent(`verify:${source}`, { ...verified.raw, verifiedAt: new Date().toISOString() } as Prisma.InputJsonValue, true, payment.id);
  const outcome = await applyVerification(payment, verified, source);
  return { status: outcome.status, orderId: payment.orderId };
}

export async function handleWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
  const signatureValid = chapa.verifyWebhookSignature(rawBody, headers);
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid webhook body');
  }
  const txRef = typeof payload.tx_ref === 'string' ? payload.tx_ref : typeof payload.trx_ref === 'string' ? payload.trx_ref : null;
  const payment = txRef ? await db.payment.findUnique({ where: { txRef } }) : null;
  const fresh = await recordEvent('webhook', payload as Prisma.InputJsonValue, signatureValid, payment?.id ?? null);
  if (!signatureValid) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Invalid webhook signature');
  if (!fresh || !payment) return { received: true };
  // The webhook body is only a hint: the outcome is always taken from server-side verification.
  await verifyByTxRef(payment.txRef, 'webhook');
  return { received: true };
}

export async function verifyMyOrder(user: AuthUser, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } } });
  if (!order || order.userId !== user.id) throw notFound('Order');
  const payment = order.payments[0];
  if (payment?.status === 'PENDING' && env.paymentsConfigured) await verifyByTxRef(payment.txRef, 'return');
  return myOrder(user, orderId);
}

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

/** Fee orders carry the office receipt they created. */
const withReceipt = ({ studentPayment, ...order }: OrderRow) => ({ ...order, receipt: studentPayment ? { id: studentPayment.id, receiptNo: receiptNo(studentPayment.receiptSeq) } : null });

export async function myOrders(userId: string) {
  const orders = await db.order.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100, include: orderInclude });
  return orders.map(withReceipt);
}

export async function myOrder(user: AuthUser, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!order || order.userId !== user.id) throw notFound('Order');
  return withReceipt(order);
}

export async function cancelMyOrder(user: AuthUser, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } } });
  if (!order || order.userId !== user.id) throw notFound('Order');
  if (order.status !== 'PENDING') throw invalidState('Only pending orders can be cancelled');
  const payment = order.payments[0];
  if (payment?.status === 'PENDING' && env.paymentsConfigured) {
    const result = await verifyByTxRef(payment.txRef, 'cancel');
    if (result.status === 'SUCCEEDED') throw invalidState('This order has already been paid');
  }
  await db.$transaction([
    db.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'CANCELLED' } }),
    db.payment.updateMany({ where: { orderId, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Cancelled by the learner' } }),
  ]);
  return myOrder(user, orderId);
}

// ─── Refunds ───

export async function requestRefund(user: AuthUser, orderId: string, reason: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: { where: { status: 'SUCCEEDED' }, include: { refunds: true } } } });
  if (!order || order.userId !== user.id) throw notFound('Order');
  if (order.registrationId) throw invalidState(FEE_REFUND);
  if (order.status !== 'PAID' || !order.paidAt) throw invalidState('Only paid orders can be refunded');
  const windowDays = await getSetting('commerce.refundWindowDays');
  if (Date.now() - order.paidAt.getTime() > windowDays * 86400_000) throw invalidState(`Refunds can be requested within ${windowDays} days of purchase`);
  const payment = order.payments[0];
  if (!payment) throw invalidState('No completed payment was found for this order');
  if (payment.refunds.some((r) => ['REQUESTED', 'PROCESSING', 'SUCCEEDED'].includes(r.status))) throw conflict('A refund has already been requested for this order');
  const refund = await db.refund.create({ data: { paymentId: payment.id, amountMinor: payment.amountMinor, reason, requestedById: user.id } });
  await audit({ actorId: user.id, action: 'refund.request', entityType: 'Refund', entityId: refund.id, metadata: { orderId } });
  return refund;
}

async function processRefund(actor: AuthUser, refundId: string, note?: string) {
  const claimed = await db.refund.updateMany({ where: { id: refundId, status: { in: ['REQUESTED', 'FAILED'] } }, data: { status: 'PROCESSING', processedById: actor.id, decisionNote: note ?? null } });
  if (claimed.count !== 1) throw invalidState('This refund is not awaiting a decision');
  const refund = await db.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: { include: { order: { include: { enrollments: true } } } } } });
  let reference: string | null;
  try {
    ({ reference } = await chapa.refundTransaction(refund.payment.txRef, refund.amountMinor, refund.reason));
  } catch (err) {
    // Only a refund the provider itself rejected is marked FAILED, which allows a retry.
    const message = err instanceof Error ? err.message : 'Refund failed';
    await db.refund.update({ where: { id: refundId }, data: { status: 'FAILED', failureReason: message.slice(0, 500) } });
    await audit({ actorId: actor.id, action: 'refund.failed', entityType: 'Refund', entityId: refundId, metadata: { message } });
    throw err;
  }
  // The money has been returned. If recording it fails, the refund stays PROCESSING (which blocks a
  // second refund) and is logged for manual follow-up rather than being marked FAILED.
  try {
    await db.$transaction(async (tx) => {
      await tx.refund.update({ where: { id: refundId }, data: { status: 'SUCCEEDED', providerReference: reference, processedAt: new Date(), failureReason: null } });
      await tx.payment.update({ where: { id: refund.paymentId }, data: { status: 'REFUNDED' } });
      await tx.order.update({ where: { id: refund.payment.orderId }, data: { status: 'REFUNDED' } });
      for (const e of refund.payment.order.enrollments) await revokeEnrollment(actor, e.id, 'Refunded', tx);
      await audit({ actorId: actor.id, action: 'refund.succeeded', entityType: 'Refund', entityId: refundId, metadata: { amountMinor: refund.amountMinor } }, tx);
    });
  } catch (err) {
    logger.error({ err, refundId, providerReference: reference }, 'Refund completed by the provider but not recorded; left PROCESSING for manual follow-up');
    throw err;
  }
  await notify(refund.payment.order.userId, { type: 'REFUND_COMPLETED', title: 'Your refund was processed', body: `${(refund.amountMinor / 100).toFixed(2)} ETB will be returned to your original payment method.`, link: '/learning/payments', email: true });
  return db.refund.findUniqueOrThrow({ where: { id: refundId } });
}

export async function decideRefund(actor: AuthUser, refundId: string, decision: 'APPROVE' | 'REJECT', note?: string) {
  if (decision === 'APPROVE') {
    if (!env.paymentsConfigured) throw unavailable('Refunds require the payment provider credentials');
    return processRefund(actor, refundId, note);
  }
  const rejected = await db.refund.updateMany({ where: { id: refundId, status: { in: ['REQUESTED', 'FAILED'] } }, data: { status: 'REJECTED', processedById: actor.id, decisionNote: note ?? null, processedAt: new Date() } });
  if (rejected.count !== 1) throw invalidState('This refund is not awaiting a decision');
  const refund = await db.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: { select: { order: { select: { userId: true } } } } } });
  await audit({ actorId: actor.id, action: 'refund.rejected', entityType: 'Refund', entityId: refundId, metadata: { note: note ?? null } });
  await notify(refund.payment.order.userId, { type: 'REFUND_REJECTED', title: 'Your refund request was declined', body: note ?? '', link: '/learning/payments', email: true });
  return refund;
}

/** Staff-initiated refund (for example a duplicate purchase). */
export async function staffRefund(actor: AuthUser, orderId: string, reason: string) {
  if (!env.paymentsConfigured) throw unavailable('Refunds require the payment provider credentials');
  const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: { where: { status: 'SUCCEEDED' }, include: { refunds: true } } } });
  if (!order || order.status !== 'PAID') throw invalidState('Only paid orders can be refunded');
  if (order.registrationId) throw invalidState(FEE_REFUND);
  const payment = order.payments[0];
  if (!payment) throw invalidState('No completed payment was found');
  if (payment.refunds.some((r) => ['REQUESTED', 'PROCESSING', 'SUCCEEDED'].includes(r.status))) throw conflict('A refund already exists for this order');
  const refund = await db.refund.create({ data: { paymentId: payment.id, amountMinor: payment.amountMinor, reason, requestedById: actor.id } });
  return decideRefund(actor, refund.id, 'APPROVE', reason);
}

// ─── Administration ───

export async function adminOrders(q: { page: number; limit: number; status?: OrderStatus; search?: string }) {
  const where: Prisma.OrderWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.search
      ? { OR: [{ user: { email: { contains: q.search, mode: 'insensitive' } } }, { user: { name: { contains: q.search, mode: 'insensitive' } } }, { payments: { some: { txRef: { contains: q.search } } } }, { items: { some: { title: { contains: q.search, mode: 'insensitive' } } } }, { registration: { program: { name: { contains: q.search, mode: 'insensitive' } } } }] }
      : {}),
  };
  const [items, total] = await Promise.all([
    db.order.findMany({ where, orderBy: { createdAt: 'desc' }, include: { user: { select: { id: true, name: true, email: true, phone: true } }, items: { select: { title: true, courseId: true } }, registration: { select: { program: { select: { name: true } }, student: { select: { id: true, studentNo: true } } } }, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, txRef: true, method: true } } }, ...paging(q) }),
    db.order.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function adminOrder(orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      items: { include: { course: { select: { id: true, title: true, slug: true } } } },
      registration: { select: { program: { select: { name: true } }, student: { select: { id: true, studentNo: true } } } },
      studentPayment: { select: { id: true, receiptSeq: true } },
      enrollments: { select: { id: true, status: true, revokedReason: true } },
      payments: { orderBy: { createdAt: 'desc' }, include: { events: { orderBy: { createdAt: 'desc' }, select: { id: true, source: true, signatureValid: true, createdAt: true } }, refunds: { include: { requestedBy: { select: { name: true } }, processedBy: { select: { name: true } } } } } },
    },
  });
  if (!order) throw notFound('Order');
  const { studentPayment, ...rest } = order;
  return { ...rest, receipt: studentPayment ? { id: studentPayment.id, receiptNo: receiptNo(studentPayment.receiptSeq) } : null };
}

export async function reconcilePayment(actor: AuthUser, paymentId: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw notFound('Payment');
  await audit({ actorId: actor.id, action: 'payment.reconcile', entityType: 'Payment', entityId: paymentId });
  return verifyByTxRef(payment.txRef, 'reconcile');
}

/** Re-verifies payments left pending (for example when a learner closed the browser). Run on a schedule. */
export async function reconcilePending(olderThanMinutes = 10) {
  if (!env.paymentsConfigured) return { checked: 0 };
  const stale = await db.payment.findMany({ where: { status: 'PENDING', createdAt: { lt: new Date(Date.now() - olderThanMinutes * 60_000), gt: new Date(Date.now() - 7 * 86400_000) } }, take: 200 });
  for (const p of stale) {
    try {
      await verifyByTxRef(p.txRef, 'scheduled');
    } catch (err) {
      logger.warn({ err, paymentId: p.id }, 'Reconciliation failed');
    }
  }
  return { checked: stale.length };
}

export async function adminRefunds(q: { page: number; limit: number; status?: RefundStatus }) {
  const where: Prisma.RefundWhereInput = q.status ? { status: q.status } : {};
  const [items, total] = await Promise.all([
    db.refund.findMany({ where, orderBy: { createdAt: 'desc' }, include: { requestedBy: { select: { name: true, email: true, phone: true } }, processedBy: { select: { name: true } }, payment: { select: { txRef: true, orderId: true, order: { select: { paidAt: true, items: { select: { title: true } } } } } } }, ...paging(q) }),
    db.refund.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}
