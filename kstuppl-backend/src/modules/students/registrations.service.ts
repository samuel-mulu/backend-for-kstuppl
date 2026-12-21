import type { PaymentPlan, Prisma, ProgramRegistration, RecordSource, StudyStatus, TrainingProgram } from '@prisma/client';
import { db, type Tx } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, type AuthUser } from '../../common/auth.js';
import { toDate, toIso, today } from '../../common/dates.js';
import { badRequest, conflict, invalidState, notFound } from '../../common/errors.js';
import { notify } from '../engagement/notifications.service.js';
import { publish } from '../realtime/bus.js';
import { lockRegistration, refreshBilling } from './billing.js';
import { closeCourse, openCourse } from './student-records.js';

export interface RegistrationInput {
  programId: string;
  plan: PaymentPlan;
  startDate?: string;
  /** Overrides the programme price, for example for a discount. */
  totalFeeMinor?: number | null;
  installmentCount?: number;
  /** Staff registrations normally start at once; false keeps them waiting for the first payment. */
  activate?: boolean;
}

/** The price and number of installments of a plan, from the programme's current fees. */
export function planTerms(program: Pick<TrainingProgram, 'feeMinor' | 'monthlyFeeMinor' | 'durationMonths' | 'name'>, plan: PaymentPlan, installments?: number) {
  if (plan === 'MONTHLY') {
    const installmentCount = installments ?? program.durationMonths;
    return { offered: program.monthlyFeeMinor > 0, totalFeeMinor: program.monthlyFeeMinor * installmentCount, installmentCount };
  }
  // A programme without any fee is free and can still be registered for.
  const offered = program.feeMinor > 0 || program.monthlyFeeMinor === 0;
  if (plan === 'FULL') return { offered, totalFeeMinor: program.feeMinor, installmentCount: 1 };
  return { offered: offered && program.feeMinor > 0, totalFeeMinor: program.feeMinor, installmentCount: installments ?? Math.min(Math.max(program.durationMonths, 2), 3) };
}

export async function addRegistration(tx: Tx, input: RegistrationInput & { studentId: string; source: RecordSource; actorId: string }) {
  const program = await tx.trainingProgram.findUnique({ where: { id: input.programId } });
  if (!program) throw notFound('Program');
  if (!program.isActive) throw invalidState(`“${program.name}” is closed for new students`);
  const existing = await tx.programRegistration.findFirst({ where: { studentId: input.studentId, programId: program.id, status: { in: ['PENDING', 'ACTIVE', 'ON_BREAK'] } }, select: { id: true } });
  if (existing) throw conflict(`This student is already registered for “${program.name}”`);
  const terms = planTerms(program, input.plan, input.installmentCount);
  if (!terms.offered && input.totalFeeMinor === undefined) throw badRequest(`“${program.name}” has no price for this payment plan. Choose another plan or enter the agreed fee.`);
  const created = await tx.programRegistration.create({
    data: {
      studentId: input.studentId,
      programId: program.id,
      plan: input.plan,
      status: 'PENDING',
      totalFeeMinor: input.totalFeeMinor === undefined ? terms.totalFeeMinor : input.totalFeeMinor,
      installmentCount: terms.installmentCount,
      startDate: toDate(input.startDate ?? today()),
      source: input.source,
      registeredById: input.actorId,
    },
  });
  await audit({ actorId: input.actorId, action: 'student.program_add', entityType: 'Student', entityId: input.studentId, metadata: { program: program.name, plan: input.plan, totalFeeMinor: created.totalFeeMinor, installments: created.installmentCount } }, tx);
  if (input.activate) return activate(tx, created, input.actorId);
  return refreshBilling(tx, created.id);
}

/** Starts a waiting registration: after staff approval or the first payment. Opens the linked online course. */
export async function activate(tx: Tx, registration: ProgramRegistration, actorId: string | null) {
  // A student's own request may have waited for weeks; the first payment is not due before the office accepts it.
  const start = toIso(registration.startDate);
  const startDate = registration.source === 'SELF' && start < today() ? toDate(today()) : registration.startDate;
  await tx.programRegistration.update({ where: { id: registration.id }, data: { status: 'ACTIVE', startDate } });
  await openCourse(tx, registration.id, actorId);
  return refreshBilling(tx, registration.id);
}

const TRANSITIONS: Record<StudyStatus, StudyStatus[]> = {
  PENDING: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['ON_BREAK', 'COMPLETED', 'CANCELLED'],
  ON_BREAK: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: [],
};

const withStudent = { student: { select: { id: true, branchId: true, userId: true } }, program: { select: { name: true } } } satisfies Prisma.ProgramRegistrationInclude;

/** Loads a registration under its lock. Records of other branches look like they do not exist. */
async function lockedRegistration(tx: Tx, user: AuthUser, id: string) {
  await lockRegistration(tx, id);
  const registration = await tx.programRegistration.findUnique({ where: { id }, include: withStudent });
  const limit = branchScope(user);
  if (!registration || (limit && registration.student.branchId !== limit)) throw notFound('Registration');
  return registration;
}

export async function setStatus(user: AuthUser, id: string, status: StudyStatus, note?: string) {
  const result = await db.$transaction(async (tx) => {
    const r = await lockedRegistration(tx, user, id);
    if (r.status === status) return { r, changed: false };
    if (!TRANSITIONS[r.status].includes(status)) throw invalidState(r.status === 'CANCELLED' ? 'A cancelled registration cannot be reopened. Register the student again.' : `This registration cannot change from ${label(r.status)} to ${label(status)}`);
    if (r.status === 'ON_BREAK') await tx.registrationBreak.updateMany({ where: { registrationId: id, endedOn: null }, data: { endedOn: toDate(today()) } });
    if (status === 'ON_BREAK') await tx.registrationBreak.create({ data: { registrationId: id, startedOn: toDate(today()) } });
    if (r.status === 'PENDING' && status === 'ACTIVE') await activate(tx, r, user.id);
    else {
      await tx.programRegistration.update({ where: { id }, data: { status, completedAt: status === 'COMPLETED' ? new Date() : null } });
      if (status === 'ACTIVE') await openCourse(tx, id, user.id);
      if (status === 'CANCELLED') await closeCourse(tx, id, user);
      await refreshBilling(tx, id);
    }
    await audit({ actorId: user.id, action: 'student.program_status', entityType: 'Student', entityId: r.studentId, metadata: { program: r.program.name, from: r.status, to: status, ...(note ? { note } : {}) } }, tx);
    return { r, changed: true };
  });
  const { r, changed } = result;
  if (!changed) return;
  publish({ topic: 'students', branchId: r.student.branchId });
  if (r.student.userId && r.status === 'PENDING') {
    await notify(r.student.userId, {
      type: 'PROGRAM',
      title: status === 'ACTIVE' ? `Your registration for “${r.program.name}” was approved` : `Your registration for “${r.program.name}” was cancelled`,
      body: note ?? '',
      link: '/learning/programs',
    });
  }
}

const label = (s: StudyStatus) => s.toLowerCase().replace('_', ' ');

export interface TermsInput {
  plan?: PaymentPlan;
  totalFeeMinor?: number | null;
  installmentCount?: number;
  startDate?: string;
}

export async function updateTerms(user: AuthUser, id: string, input: TermsInput) {
  const r = await db.$transaction(async (tx) => {
    const current = await lockedRegistration(tx, user, id);
    if (current.status === 'CANCELLED') throw invalidState('A cancelled registration cannot be changed');
    const plan = input.plan ?? current.plan;
    const installmentCount = plan === 'FULL' ? 1 : (input.installmentCount ?? current.installmentCount);
    if (typeof input.totalFeeMinor === 'number' && input.totalFeeMinor < current.paidMinor) throw badRequest('The fee cannot be lower than what the student already paid', [{ path: 'totalFeeMinor', message: 'Lower than the amount already paid' }]);
    await tx.programRegistration.update({ where: { id }, data: { plan, installmentCount, totalFeeMinor: input.totalFeeMinor, startDate: input.startDate ? toDate(input.startDate) : undefined } });
    await audit({ actorId: user.id, action: 'student.program_terms', entityType: 'Student', entityId: current.studentId, metadata: { program: current.program.name, ...input, previousFeeMinor: current.totalFeeMinor } }, tx);
    await refreshBilling(tx, id);
    return current;
  });
  publish({ topic: 'students', branchId: r.student.branchId });
}

export async function updateProgress(user: AuthUser, id: string, input: { progressPercent?: number; progressNote?: string | null }) {
  const r = await db.$transaction(async (tx) => {
    const current = await lockedRegistration(tx, user, id);
    if (current.status === 'CANCELLED') throw invalidState('A cancelled registration cannot be changed');
    if (input.progressPercent !== undefined && current.enrollmentId) throw invalidState('This program follows the progress of its online course');
    await tx.programRegistration.update({ where: { id }, data: input });
    await audit({ actorId: user.id, action: 'student.progress', entityType: 'Student', entityId: current.studentId, metadata: { program: current.program.name, ...input } }, tx);
    return current;
  });
  publish({ topic: 'students', branchId: r.student.branchId });
}
