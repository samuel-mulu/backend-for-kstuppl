import type { PaymentPurpose, Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { badRequest, conflict, invalidState, notFound } from '../../common/errors.js';
import { uniqueSlug } from '../../common/text.js';
import { openCourse } from '../students/student-records.js';

// ─── Choices for forms and filters ───

/** Branches and programmes a visitor can choose when creating an account or requesting a programme. */
export async function publicOffice() {
  const [branches, programs, levels] = await Promise.all([
    db.branch.findMany({ where: { isActive: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } }),
    db.trainingProgram.findMany({
      where: { isActive: true, selfRegistration: true },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, description: true, registrationFeeMinor: true, feeMinor: true, monthlyFeeMinor: true, durationMonths: true },
    }),
    db.educationLevel.findMany({ where: { categoryId: null, isActive: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } }),
  ]);
  return { branches, programs, levels };
}

/** Everything the office forms and filters need, including inactive entries still used by old records. */
export async function officeOptions() {
  const order = [{ position: 'asc' as const }, { name: 'asc' as const }];
  const [branches, programs, paymentTypes, paymentMethods, levels] = await Promise.all([
    db.branch.findMany({ orderBy: order, select: { id: true, name: true, code: true, isActive: true } }),
    db.trainingProgram.findMany({ orderBy: order, select: { id: true, name: true, registrationFeeMinor: true, feeMinor: true, monthlyFeeMinor: true, durationMonths: true, isActive: true, courseId: true } }),
    db.paymentType.findMany({ orderBy: order, select: { id: true, name: true, purpose: true, isActive: true } }),
    db.paymentMethod.findMany({ orderBy: order, select: { id: true, name: true, isActive: true } }),
    // General levels (not tied to a course category) describe a student's own education.
    db.educationLevel.findMany({ where: { categoryId: null }, orderBy: order, select: { id: true, name: true, isActive: true } }),
  ]);
  return { branches, programs, paymentTypes, paymentMethods, levels };
}

// ─── Branches ───

export interface BranchInput {
  name?: string;
  code?: string;
  phone?: string | null;
  address?: string | null;
  position?: number;
  isActive?: boolean;
  nextStudentNumber?: number;
  /** Staff time clock: working days (1 = Monday), office hours and grace minutes. */
  workDays?: number[];
  workStart?: string;
  workEnd?: string;
  graceMinutes?: number;
}

export async function listBranches() {
  const rows = await db.branch.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], include: { _count: { select: { students: true, staff: true } } } });
  return rows.map(({ lastStudentNumber, _count, ...b }) => ({ ...b, nextStudentNumber: lastStudentNumber + 1, students: _count.students, staff: _count.staff }));
}

export async function createBranch(actorId: string, { nextStudentNumber, ...input }: BranchInput & { name: string; code: string }) {
  const created = await db.branch.create({ data: { ...input, lastStudentNumber: (nextStudentNumber ?? 1) - 1 } });
  await audit({ actorId, action: 'branch.create', entityType: 'Branch', entityId: created.id, metadata: { name: created.name, code: created.code } });
  return created;
}

export async function updateBranch(actorId: string, id: string, { nextStudentNumber, ...input }: BranchInput) {
  const updated = await db.$transaction(async (tx) => {
    if (nextStudentNumber !== undefined) {
      // Only ever forwards, in one statement, so a student saved at the same moment keeps a unique number.
      const moved = await tx.branch.updateMany({ where: { id, lastStudentNumber: { lte: nextStudentNumber - 1 } }, data: { lastStudentNumber: nextStudentNumber - 1 } });
      if (!moved.count) {
        if (!(await tx.branch.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Branch');
        throw badRequest('The next student number cannot be lower than numbers already used');
      }
    }
    const row = await tx.branch.update({ where: { id }, data: input });
    // A change to only one end of the day is checked against the other end already saved.
    if (row.workEnd <= row.workStart) throw badRequest('The work day must end after it starts');
    await audit({ actorId, action: 'branch.update', entityType: 'Branch', entityId: id, metadata: { ...input, ...(nextStudentNumber === undefined ? {} : { nextStudentNumber }) } }, tx);
    return row;
  });
  return updated;
}

// ─── Programmes ───

export interface ProgramInput {
  name: string;
  description?: string;
  registrationFeeMinor: number;
  feeMinor: number;
  monthlyFeeMinor: number;
  durationMonths: number;
  courseId?: string | null;
  selfRegistration?: boolean;
  isActive?: boolean;
  position?: number;
}

async function assertCourse(courseId: string | null | undefined) {
  if (!courseId) return;
  const course = await db.course.findUnique({ where: { id: courseId }, select: { status: true } });
  if (!course) throw notFound('Course');
  if (course.status !== 'PUBLISHED') throw invalidState('Only a published course can be linked to a program');
}

export async function listPrograms() {
  const [rows, counts] = await Promise.all([
    db.trainingProgram.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], include: { course: { select: { id: true, title: true, status: true } } } }),
    db.programRegistration.groupBy({ by: ['programId', 'status'], _count: { _all: true } }),
  ]);
  const count = (id: string, ...statuses: string[]) => counts.filter((c) => c.programId === id && (!statuses.length || statuses.includes(c.status))).reduce((n, c) => n + c._count._all, 0);
  return rows.map((p) => ({ ...p, activeStudents: count(p.id, 'ACTIVE', 'ON_BREAK'), registrations: count(p.id) }));
}

export async function createProgram(actorId: string, input: ProgramInput) {
  await assertCourse(input.courseId);
  const created = await db.trainingProgram.create({ data: input });
  await audit({ actorId, action: 'program.create', entityType: 'TrainingProgram', entityId: created.id, metadata: { name: created.name } });
  return created;
}

/** New fees apply to new registrations only; students keep the fee they agreed to. */
export async function updateProgram(actorId: string, id: string, input: Partial<ProgramInput>) {
  const current = await db.trainingProgram.findUnique({ where: { id } });
  if (!current) throw notFound('Program');
  if (input.courseId !== undefined && input.courseId !== current.courseId) {
    await assertCourse(input.courseId);
    if (await db.programRegistration.count({ where: { programId: id, enrollmentId: { not: null } } })) throw invalidState('Students already have online access through this program, so its course cannot be changed. Create a new program instead.');
  }
  const updated = await db.trainingProgram.update({ where: { id }, data: input });
  if (input.courseId && input.courseId !== current.courseId) {
    // Students already studying this programme get the newly linked course too.
    const running = await db.programRegistration.findMany({ where: { programId: id, status: { in: ['ACTIVE', 'ON_BREAK'] }, student: { userId: { not: null } } }, select: { id: true } });
    for (const r of running) await db.$transaction((tx) => openCourse(tx, r.id, actorId));
  }
  await audit({ actorId, action: 'program.update', entityType: 'TrainingProgram', entityId: id, metadata: input as Prisma.InputJsonObject });
  return updated;
}

// ─── Payment types & methods ───

export const listPaymentTypes = async () => (await db.paymentType.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], include: { _count: { select: { payments: true } } } })).map(({ _count, ...t }) => ({ ...t, used: _count.payments }));
export const listPaymentMethods = async () => (await db.paymentMethod.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], include: { _count: { select: { payments: true, financeEntries: true } } } })).map(({ _count, ...m }) => ({ ...m, used: _count.payments + _count.financeEntries }));

export interface TypeInput {
  name: string;
  purpose: PaymentPurpose;
  position?: number;
  isActive?: boolean;
}

export async function createPaymentType(actorId: string, input: TypeInput) {
  const created = await db.paymentType.create({ data: input });
  await audit({ actorId, action: 'payment_type.create', entityType: 'PaymentType', entityId: created.id, metadata: { ...input } });
  return created;
}

export async function updatePaymentType(actorId: string, id: string, input: Partial<TypeInput>) {
  const current = await db.paymentType.findUnique({ where: { id }, include: { _count: { select: { payments: true } } } });
  if (!current) throw notFound('Payment type');
  if (input.purpose && input.purpose !== current.purpose && current._count.payments) throw invalidState('Payments of this type exist, so what it counts towards cannot change. Deactivate it and add a new type.');
  const updated = await db.paymentType.update({ where: { id }, data: input });
  await audit({ actorId, action: 'payment_type.update', entityType: 'PaymentType', entityId: id, metadata: { ...input } });
  return updated;
}

export interface MethodInput {
  name: string;
  position?: number;
  isActive?: boolean;
}

export async function createPaymentMethod(actorId: string, input: MethodInput) {
  const created = await db.paymentMethod.create({ data: input });
  await audit({ actorId, action: 'payment_method.create', entityType: 'PaymentMethod', entityId: created.id, metadata: { ...input } });
  return created;
}

export async function updatePaymentMethod(actorId: string, id: string, input: Partial<MethodInput>) {
  const updated = await db.paymentMethod.update({ where: { id }, data: input });
  await audit({ actorId, action: 'payment_method.update', entityType: 'PaymentMethod', entityId: id, metadata: { ...input } });
  return updated;
}

// ─── Levels of education of students ───

export const listLevels = async () => (await db.educationLevel.findMany({ where: { categoryId: null }, orderBy: [{ position: 'asc' }, { name: 'asc' }], include: { _count: { select: { students: true } } } })).map(({ _count, ...l }) => ({ ...l, used: _count.students }));

export async function createLevel(actorId: string, input: MethodInput) {
  if (await db.educationLevel.count({ where: { categoryId: null, name: { equals: input.name, mode: 'insensitive' } } })) throw conflict('This level already exists');
  const slug = await uniqueSlug(`general ${input.name}`, async (s) => Boolean(await db.educationLevel.findUnique({ where: { slug: s } })));
  const created = await db.educationLevel.create({ data: { ...input, slug } });
  await audit({ actorId, action: 'student_level.create', entityType: 'EducationLevel', entityId: created.id, metadata: { ...input } });
  return created;
}

export async function updateLevel(actorId: string, id: string, input: Partial<MethodInput>) {
  const changed = await db.educationLevel.updateMany({ where: { id, categoryId: null }, data: input });
  if (!changed.count) throw notFound('Level');
  await audit({ actorId, action: 'student_level.update', entityType: 'EducationLevel', entityId: id, metadata: { ...input } });
  return db.educationLevel.findUniqueOrThrow({ where: { id } });
}

/** Deletes an entry nobody uses. Used entries are kept for history and can be deactivated. */
export async function removeEntry(actorId: string, kind: 'branch' | 'program' | 'payment-type' | 'payment-method' | 'level', id: string) {
  const remove = {
    branch: () => db.branch.delete({ where: { id } }),
    program: () => db.trainingProgram.delete({ where: { id } }),
    'payment-type': () => db.paymentType.delete({ where: { id } }),
    'payment-method': () => db.paymentMethod.delete({ where: { id } }),
    level: () => db.educationLevel.delete({ where: { id, categoryId: null } }),
  }[kind];
  try {
    const removed = await remove();
    await audit({ actorId, action: `${kind.replace('-', '_')}.delete`, entityType: kind, entityId: id, metadata: { name: removed.name } });
  } catch (err) {
    // PostgreSQL 18 reports this with a code Prisma does not translate yet, so the text is checked too.
    if (err instanceof Error && ((err as { code?: string }).code === 'P2003' || err.message.includes('foreign key constraint'))) throw conflict('This entry is already used. Deactivate it instead.');
    throw err;
  }
}
