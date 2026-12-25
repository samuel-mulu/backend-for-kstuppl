import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db, lockKey, type Tx } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, scopedBranch, type AuthUser } from '../../common/auth.js';
import { addDays, dateSchema, daysBetween, monthSchema, toDate, toIso, today } from '../../common/dates.js';
import { badRequest, conflict, invalidState, notFound } from '../../common/errors.js';
import { Page, paging, searchText, uuid } from '../../common/http.js';
import { notify } from '../engagement/notifications.service.js';
import { publish } from '../realtime/bus.js';
import { getSetting } from '../settings/settings.service.js';
import { DUE_SOON_DAYS, amountDue, lockRegistration, refreshBilling } from '../students/billing.js';
import { activate } from '../students/registrations.service.js';
import { studentSearch } from '../students/student-query.js';
import { autoSms, birr } from '../sms/sms.service.js';
import { renderReceiptPdf } from './receipt-pdf.js';

export const receiptNo = (seq: number) => `RCP-${String(seq).padStart(6, '0')}`;

// ─── Recording ───

export interface PaymentInput {
  studentId: string;
  registrationId?: string | null;
  typeId: string;
  methodId: string;
  amountMinor: number;
  paidOn: string;
  forMonth?: string | null;
  reference?: string | null;
  notes?: string | null;
  /** Chosen by the form, so pressing the button twice or a lost connection never records two payments. */
  requestKey: string;
}

export async function recordPayment(user: AuthUser, input: PaymentInput) {
  const result = await db.$transaction((tx) => writePayment(tx, user, input));
  if ('repeated' in result) return getPayment(user, result.repeated);
  await afterPayment(result);
  return getPayment(user, result.created.id);
}

type Written = Awaited<ReturnType<typeof insertPayment>>;

/**
 * Records one payment inside the caller's transaction. `receiver` is the staff member at the desk, or
 * null for money that already arrived online: that money is recorded even when the balance changed
 * in the meantime or the type or method was switched off, because it was really received.
 */
export async function writePayment(tx: Tx, receiver: AuthUser | null, input: PaymentInput): Promise<Written | { repeated: string }> {
  // The same form sent twice waits here and is answered with the payment it already made.
  await lockKey(tx, 'payment-form', input.requestKey);
  const before = await tx.studentPayment.findUnique({ where: { requestKey: input.requestKey }, select: { id: true, studentId: true, receivedById: true } });
  if (before) {
    if (before.studentId !== input.studentId || before.receivedById !== (receiver?.id ?? null)) throw conflict('This payment form was already used. Open it again.');
    return { repeated: before.id };
  }
  return insertPayment(tx, receiver, input);
}

async function insertPayment(tx: Tx, receiver: AuthUser | null, input: PaymentInput) {
  const online = !receiver;
  const limit = receiver ? branchScope(receiver) : null;
  const [student, type, method] = await Promise.all([
    tx.student.findUnique({ where: { id: input.studentId }, select: { id: true, branchId: true, userId: true } }),
    tx.paymentType.findUnique({ where: { id: input.typeId } }),
    tx.paymentMethod.findUnique({ where: { id: input.methodId } }),
  ]);
  if (!student || (limit && student.branchId !== limit)) throw notFound('Student');
  if (!type || (!type.isActive && !online)) throw badRequest('Choose a payment type from the list', [{ path: 'typeId', message: 'Choose a payment type' }]);
  if (!method || (!method.isActive && !online)) throw badRequest('Choose a payment method from the list', [{ path: 'methodId', message: 'Choose a payment method' }]);

  if (type.purpose === 'PROGRAM_FEE' && !input.registrationId) throw badRequest('Choose the program this payment is for', [{ path: 'registrationId', message: 'Choose a program' }]);
  if (input.registrationId) {
    await lockRegistration(tx, input.registrationId);
    const registration = await tx.programRegistration.findUnique({ where: { id: input.registrationId } });
    if (!registration || registration.studentId !== student.id) throw notFound('Registration');
    if (registration.status === 'CANCELLED' && !online) throw invalidState('This registration is cancelled and cannot receive payments');
    if (type.purpose === 'PROGRAM_FEE' && !online && registration.balanceMinor !== null && input.amountMinor > registration.balanceMinor) {
      throw badRequest(registration.balanceMinor === 0 ? 'This program is already fully paid' : `Only ${birr(registration.balanceMinor)} ETB is still owed for this program`, [{ path: 'amountMinor', message: 'More than the remaining balance' }]);
    }
  }
  const created = await tx.studentPayment.create({
    data: {
      studentId: student.id,
      registrationId: input.registrationId ?? null,
      branchId: student.branchId,
      typeId: type.id,
      methodId: method.id,
      amountMinor: input.amountMinor,
      paidOn: toDate(input.paidOn),
      forMonth: input.forMonth ?? null,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      receivedById: receiver?.id ?? null,
      requestKey: input.requestKey,
    },
  });
  let activated = false;
  let program: string | undefined;
  let balance: number | null = null;
  if (created.registrationId) {
    const registration = await tx.programRegistration.findUniqueOrThrow({ where: { id: created.registrationId }, include: { program: { select: { name: true } } } });
    program = registration.program.name;
    // The first payment approves a waiting registration.
    activated = registration.status === 'PENDING' && type.purpose !== 'OTHER';
    balance = (activated ? await activate(tx, registration, receiver?.id ?? null) : await refreshBilling(tx, registration.id)).balanceMinor;
  }
  await audit({ actorId: receiver?.id ?? null, action: 'student.payment', entityType: 'Student', entityId: student.id, metadata: { receipt: receiptNo(created.receiptSeq), amountMinor: created.amountMinor, type: type.name, method: method.name, ...(program ? { program } : {}), ...(activated ? { activated } : {}), ...(online ? { online } : {}) } }, tx);
  return { created, student, type, program, balance };
}

/** Live updates, the student's notification and the receipt SMS. Run after the payment's transaction committed. */
export async function afterPayment({ created, student, type, program, balance }: Written) {
  const receipt = receiptNo(created.receiptSeq);
  publish({ topic: 'payments', branchId: created.branchId }, { topic: 'students', branchId: created.branchId }, { topic: 'finance', branchId: created.branchId });
  if (student.userId) await notify(student.userId, { type: 'PAYMENT', title: `We received your payment of ${birr(created.amountMinor)} ETB`, body: `Receipt ${receipt}${program ? ` for ${program}` : ''}.`, link: '/learning/programs' });
  await autoSms('PAYMENT', student.id, `payment:${created.id}`, { amount: birr(created.amountMinor), type: type.name, program: program ?? '', receipt, date: toIso(created.paidOn), balance: birr(balance ?? (await openBalance(student.id))) }, created.id);
}

/** Money paid online for a programme: recorded as a receipt of the student's branch, method "Chapa". */
export async function writeOnlineFee(tx: Tx, input: { registrationId: string; amountMinor: number; requestKey: string; reference: string }) {
  const registration = await tx.programRegistration.findUniqueOrThrow({ where: { id: input.registrationId }, select: { studentId: true } });
  const type =
    (await tx.paymentType.findFirst({ where: { purpose: 'PROGRAM_FEE' }, orderBy: [{ isActive: 'desc' }, { position: 'asc' }] })) ??
    (await tx.paymentType.create({ data: { name: 'Program fee', purpose: 'PROGRAM_FEE' } }));
  const method = await tx.paymentMethod.upsert({ where: { name: ONLINE_METHOD }, update: {}, create: { name: ONLINE_METHOD, position: 90 } });
  return writePayment(tx, null, { studentId: registration.studentId, registrationId: input.registrationId, typeId: type.id, methodId: method.id, amountMinor: input.amountMinor, paidOn: today(), reference: input.reference, requestKey: input.requestKey });
}

export const ONLINE_METHOD = 'Chapa';

async function openBalance(studentId: string) {
  const sum = await db.programRegistration.aggregate({ where: { studentId, status: { not: 'CANCELLED' } }, _sum: { balanceMinor: true } });
  return sum._sum.balanceMinor ?? 0;
}

/** Mistakes are voided, never deleted: the receipt number, amount and reason stay on record. */
export async function voidPayment(user: AuthUser, id: string, reason: string) {
  const payment = await db.$transaction(async (tx) => {
    const found = await tx.studentPayment.findUnique({ where: { id }, select: { registrationId: true } });
    if (found?.registrationId) await lockRegistration(tx, found.registrationId);
    const current = await tx.studentPayment.findUnique({ where: { id } });
    const limit = branchScope(user);
    if (!current || (limit && current.branchId !== limit)) throw notFound('Payment');
    const voided = await tx.studentPayment.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason, voidedById: user.id } });
    if (!voided.count) throw invalidState('This payment is already voided');
    if (current.registrationId) await refreshBilling(tx, current.registrationId);
    await audit({ actorId: user.id, action: 'student.payment_void', entityType: 'Student', entityId: current.studentId, metadata: { receipt: receiptNo(current.receiptSeq), amountMinor: current.amountMinor, reason } }, tx);
    return current;
  });
  publish({ topic: 'payments', branchId: payment.branchId }, { topic: 'students', branchId: payment.branchId }, { topic: 'finance', branchId: payment.branchId });
  return getPayment(user, id);
}

// ─── Reading ───

export const paymentFilterSchema = z.object({
  search: searchText,
  branchId: uuid.optional(),
  programId: uuid.optional(),
  typeId: uuid.optional(),
  methodId: uuid.optional(),
  educationLevelId: uuid.optional(),
  receivedById: uuid.optional(),
  forMonth: monthSchema.optional(),
  state: z.enum(['VALID', 'VOIDED']).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
export type PaymentFilters = z.infer<typeof paymentFilterSchema>;

const paymentSelect = {
  id: true,
  receiptSeq: true,
  amountMinor: true,
  paidOn: true,
  forMonth: true,
  reference: true,
  notes: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  legacyId: true,
  student: { select: { id: true, studentNo: true, fullName: true, phone: true, educationLevel: { select: { name: true } } } },
  registration: { select: { id: true, program: { select: { name: true } } } },
  branch: { select: { id: true, name: true } },
  type: { select: { id: true, name: true, purpose: true } },
  method: { select: { id: true, name: true } },
  receivedBy: { select: { id: true, name: true } },
  voidedBy: { select: { name: true } },
} satisfies Prisma.StudentPaymentSelect;
type PaymentRow = Prisma.StudentPaymentGetPayload<{ select: typeof paymentSelect }>;

const shape = ({ receiptSeq, registration, legacyId, ...p }: PaymentRow) => ({
  ...p,
  /** Who took the money: a staff member, the online checkout, or the previous system (imported). */
  receivedByLabel: p.receivedBy?.name ?? (legacyId ? 'Old system' : 'Online (Chapa)'),
  receiptNo: receiptNo(receiptSeq),
  paidOn: toIso(p.paidOn),
  program: registration?.program.name ?? null,
  registrationId: registration?.id ?? null,
});

function paymentWhere(user: AuthUser, f: PaymentFilters): Prisma.StudentPaymentWhereInput {
  const and: Prisma.StudentPaymentWhereInput[] = [];
  const branchId = scopedBranch(user, f.branchId);
  if (branchId) and.push({ branchId });
  if (f.programId) and.push({ registration: { programId: f.programId } });
  if (f.typeId) and.push({ typeId: f.typeId });
  if (f.methodId) and.push({ methodId: f.methodId });
  if (f.educationLevelId) and.push({ student: { educationLevelId: f.educationLevelId } });
  if (f.receivedById) and.push({ receivedById: f.receivedById });
  if (f.forMonth) and.push({ forMonth: f.forMonth });
  if (f.state) and.push({ voidedAt: f.state === 'VOIDED' ? { not: null } : null });
  if (f.from) and.push({ paidOn: { gte: toDate(f.from) } });
  if (f.to) and.push({ paidOn: { lte: toDate(f.to) } });
  if (f.search) {
    const receipt = /^(?:rcp-?)?0*(\d{1,9})$/i.exec(f.search)?.[1];
    and.push({ OR: [{ student: studentSearch(f.search) }, { reference: { contains: f.search, mode: 'insensitive' } }, ...(receipt ? [{ receiptSeq: Number(receipt) }] : [])] });
  }
  return { AND: and };
}

const newestFirst = [{ paidOn: 'desc' }, { receiptSeq: 'desc' }] satisfies Prisma.StudentPaymentOrderByWithRelationInput[];

export async function listPayments(user: AuthUser, q: PaymentFilters & { page: number; limit: number }) {
  const where = paymentWhere(user, q);
  const [items, total] = await Promise.all([db.studentPayment.findMany({ where, select: paymentSelect, orderBy: newestFirst, ...paging(q) }), db.studentPayment.count({ where })]);
  return new Page(items.map(shape), total, q.page, q.limit);
}

/** Totals for the same filters as the table. Voided payments never count as money. */
export async function paymentTotals(user: AuthUser, f: PaymentFilters) {
  const all = paymentWhere(user, f);
  const valid: Prisma.StudentPaymentWhereInput = { AND: [all, { voidedAt: null }] };
  const [sum, voided, types, methods, typeNames, methodNames] = await Promise.all([
    db.studentPayment.aggregate({ where: valid, _sum: { amountMinor: true }, _count: { _all: true } }),
    db.studentPayment.aggregate({ where: { AND: [all, { voidedAt: { not: null } }] }, _sum: { amountMinor: true }, _count: { _all: true } }),
    db.studentPayment.groupBy({ by: ['typeId'], where: valid, _sum: { amountMinor: true }, _count: { _all: true } }),
    db.studentPayment.groupBy({ by: ['methodId'], where: valid, _sum: { amountMinor: true }, _count: { _all: true } }),
    db.paymentType.findMany({ select: { id: true, name: true } }),
    db.paymentMethod.findMany({ select: { id: true, name: true } }),
  ]);
  const name = new Map([...typeNames, ...methodNames].map((n) => [n.id, n.name]));
  const group = (id: string, g: { _sum: { amountMinor: number | null }; _count: { _all: number } }) => ({ id, name: name.get(id) ?? '', totalMinor: g._sum.amountMinor ?? 0, count: g._count._all });
  const largest = (a: { totalMinor: number }, b: { totalMinor: number }) => b.totalMinor - a.totalMinor;
  return {
    count: sum._count._all,
    totalMinor: sum._sum.amountMinor ?? 0,
    voidedCount: voided._count._all,
    voidedMinor: voided._sum.amountMinor ?? 0,
    byType: types.map((t) => group(t.typeId, t)).sort(largest),
    byMethod: methods.map((m) => group(m.methodId, m)).sort(largest),
  };
}

export const EXPORT_LIMIT = 20_000;

export async function exportPayments(user: AuthUser, f: PaymentFilters) {
  const rows = await db.studentPayment.findMany({ where: paymentWhere(user, f), select: paymentSelect, orderBy: newestFirst, take: EXPORT_LIMIT });
  return rows.map(shape).map((p) => ({
    Receipt: p.receiptNo,
    Student: p.student.fullName,
    'Student ID': p.student.studentNo,
    Phone: p.student.phone,
    'Level of education': p.student.educationLevel?.name,
    Branch: p.branch.name,
    Program: p.program,
    Type: p.type.name,
    Method: p.method.name,
    Month: p.forMonth,
    'Amount (ETB)': (p.amountMinor / 100).toFixed(2),
    Date: p.paidOn,
    Reference: p.reference,
    'Received by': p.receivedByLabel,
    Status: p.voidedAt ? 'Voided' : 'Valid',
    'Void reason': p.voidReason,
  }));
}

/** A payment is visible to the branch that received it and to the student's current branch. */
async function visiblePayment(user: AuthUser, id: string) {
  const limit = branchScope(user);
  const payment = await db.studentPayment.findFirst({ where: { id, ...(limit ? { OR: [{ branchId: limit }, { student: { branchId: limit } }] } : {}) }, select: paymentSelect });
  if (!payment) throw notFound('Payment');
  return payment;
}

export const getPayment = async (user: AuthUser, id: string) => shape(await visiblePayment(user, id));

export async function studentPayments(studentId: string) {
  const rows = await db.studentPayment.findMany({ where: { studentId }, select: paymentSelect, orderBy: newestFirst, take: 300 });
  return rows.map(shape);
}

// ─── Receipts ───

async function receipt(p: PaymentRow) {
  const s = shape(p);
  const rows: [string, string][] = [['Payment for', s.program ? `${s.type.name} (${s.program})` : s.type.name]];
  if (s.forMonth) rows.push(['Month', toDate(`${s.forMonth}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })]);
  rows.push(['Method', s.reference ? `${s.method.name} (${s.reference})` : s.method.name]);
  const pdf = await renderReceiptPdf({
    officeName: await getSetting('office.name'),
    officePhone: await getSetting('office.phone'),
    branch: s.branch.name,
    receiptNo: s.receiptNo,
    paidOn: p.paidOn.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
    amount: birr(s.amountMinor),
    studentName: s.student.fullName,
    studentNo: s.student.studentNo,
    rows,
    receivedBy: s.receivedByLabel,
    voided: s.voidedAt ? { reason: s.voidReason ?? '' } : null,
  });
  return { pdf, filename: `${s.receiptNo}.pdf` };
}

export const staffReceipt = async (user: AuthUser, id: string) => receipt(await visiblePayment(user, id));

export async function ownReceipt(user: AuthUser, id: string) {
  const payment = await db.studentPayment.findFirst({ where: { id, student: { userId: user.id } }, select: paymentSelect });
  if (!payment) throw notFound('Payment');
  return receipt(payment);
}

// ─── Due & overdue ───

export const dueFilterSchema = z.object({
  search: searchText,
  branchId: uuid.optional(),
  programId: uuid.optional(),
  educationLevelId: uuid.optional(),
  state: z.enum(['OVERDUE', 'DUE_SOON', 'UPCOMING']).optional(),
});

export async function listDue(user: AuthUser, q: z.infer<typeof dueFilterSchema> & { page: number; limit: number }) {
  const now = today();
  const soon = addDays(now, DUE_SOON_DAYS);
  const branchId = scopedBranch(user, q.branchId);
  const ranges = { OVERDUE: { lt: toDate(now) }, DUE_SOON: { gte: toDate(now), lte: toDate(soon) }, UPCOMING: { gt: toDate(soon) } };
  const where: Prisma.ProgramRegistrationWhereInput = {
    status: { not: 'CANCELLED' },
    nextDueOn: q.state ? ranges[q.state] : { lte: toDate(soon) },
    ...(q.programId ? { programId: q.programId } : {}),
    student: { AND: [branchId ? { branchId } : {}, q.educationLevelId ? { educationLevelId: q.educationLevelId } : {}, q.search ? studentSearch(q.search) : {}] },
  };
  const [rows, total] = await Promise.all([
    db.programRegistration.findMany({
      where,
      orderBy: [{ nextDueOn: 'asc' }, { id: 'asc' }],
      ...paging(q),
      include: {
        breaks: true,
        program: { select: { name: true } },
        student: {
          select: {
            id: true,
            studentNo: true,
            fullName: true,
            phone: true,
            branch: { select: { name: true } },
            educationLevel: { select: { name: true } },
            smsMessages: { where: { kind: { in: ['DUE_SOON', 'OVERDUE'] }, status: 'SENT' }, orderBy: { createdAt: 'desc' }, take: 1, select: { sentAt: true } },
          },
        },
      },
    }),
    db.programRegistration.count({ where }),
  ]);
  return new Page(
    rows.map((r) => {
      const { smsMessages, ...student } = r.student;
      const dueOn = toIso(r.nextDueOn!);
      const state = dueOn < now ? 'OVERDUE' : dueOn <= soon ? 'DUE_SOON' : 'UPCOMING';
      return { registrationId: r.id, student, program: r.program.name, plan: r.plan, status: r.status, dueOn, daysLate: daysBetween(dueOn, now), state, dueMinor: amountDue(r, now), paidMinor: r.paidMinor, balanceMinor: r.balanceMinor, lastReminderAt: smsMessages[0]?.sentAt ?? null };
    }),
    total,
    q.page,
    q.limit,
  );
}
