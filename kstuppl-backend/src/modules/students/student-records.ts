import type { Prisma } from '@prisma/client';
import type { Tx } from '../../config/db.js';
import { invalidState, notFound } from '../../common/errors.js';
import { grantEnrollment, revokeEnrollment } from '../learning/enrollments.service.js';
import type { AuthUser } from '../../common/auth.js';

/** Building blocks shared by staff registration, self-registration, account linking and the import. */

/** A student ID: the branch code and a plain number, short enough to remember, for example SH-125. */
export const studentNumber = (branchCode: string, n: number) => `${branchCode}-${n}`;

/** The short form of an older ID such as PTIH-SH-000125 (SH-125), or null when it has another shape. */
export function shortStudentNumber(old: string) {
  const m = /^(?:[A-Z0-9]+-)?([A-Z0-9]{2,6})-0*(\d{1,9})$/.exec(old.trim().toUpperCase());
  return m ? studentNumber(m[1], Number(m[2])) : null;
}

/**
 * Takes the next student number of a branch. The branch row stays locked until the transaction ends,
 * so two students saved at the same moment never share a number and a failed save uses none.
 */
export async function nextStudentNumber(tx: Tx, branchId: string) {
  for (;;) {
    const branch = await tx.branch.update({ where: { id: branchId }, data: { lastStudentNumber: { increment: 1 } }, select: { code: true, lastStudentNumber: true } });
    const studentNo = studentNumber(branch.code, branch.lastStudentNumber);
    // Numbers brought from the previous system may already occupy the next one.
    if (!(await tx.student.findUnique({ where: { studentNo }, select: { id: true } }))) return studentNo;
  }
}

export async function createStudentRecord(tx: Tx, data: Omit<Prisma.StudentUncheckedCreateInput, 'studentNo'>) {
  const branch = await tx.branch.findUnique({ where: { id: data.branchId }, select: { isActive: true } });
  if (!branch) throw notFound('Branch');
  if (!branch.isActive) throw invalidState('This branch is closed for new students');
  return tx.student.create({ data: { ...data, studentNo: await nextStudentNumber(tx, data.branchId) } });
}

/**
 * Connects an account to the office record with the same email. Only call this once the owner has
 * proved the address is theirs; otherwise anyone could claim another student's record.
 */
export async function linkStudentByEmail(tx: Tx, user: { id: string; email: string | null }) {
  if (!user.email) return null;
  if (await tx.student.findUnique({ where: { userId: user.id }, select: { id: true } })) return null;
  const matches = await tx.student.findMany({ where: { userId: null, email: { equals: user.email, mode: 'insensitive' } }, select: { id: true }, take: 2 });
  if (matches.length !== 1) return null; // none, or ambiguous: staff decide
  return linkStudent(tx, matches[0].id, user.id);
}

/**
 * Connects an account whose phone was just proven by SMS code to the office record with that phone and
 * the same name. A phone alone may be shared by a family, so the name must match as well, and only a
 * single match is connected; anything else is left to the office.
 */
export async function linkStudentByPhone(tx: Tx, user: { id: string; name: string; phone: string }) {
  if (await tx.student.findUnique({ where: { userId: user.id }, select: { id: true } })) return null;
  const matches = await tx.student.findMany({ where: { userId: null, phone: user.phone, fullName: { equals: user.name.trim(), mode: 'insensitive' } }, select: { id: true }, take: 2 });
  if (matches.length !== 1) return null;
  return linkStudent(tx, matches[0].id, user.id);
}

export async function linkStudent(tx: Tx, studentId: string, userId: string) {
  const student = await tx.student.update({ where: { id: studentId }, data: { userId } });
  const running = await tx.programRegistration.findMany({ where: { studentId, status: { in: ['ACTIVE', 'ON_BREAK', 'COMPLETED'] } }, select: { id: true } });
  for (const r of running) await openCourse(tx, r.id, null);
  return student;
}

/** Gives a student with a login access to the online course behind their programme. */
export async function openCourse(tx: Tx, registrationId: string, actorId: string | null) {
  const r = await tx.programRegistration.findUniqueOrThrow({ where: { id: registrationId }, include: { student: { select: { userId: true } }, program: { select: { course: { select: { id: true, status: true, instructorId: true } } } } } });
  const course = r.program.course;
  if (!r.student.userId || !course || course.status !== 'PUBLISHED' || course.instructorId === r.student.userId) return;
  const { enrollment, created } = await grantEnrollment(tx, { userId: r.student.userId, courseId: course.id, source: 'ADMIN_GRANT', grantedById: actorId ?? undefined });
  await tx.programRegistration.update({ where: { id: registrationId }, data: { enrollmentId: enrollment.id, openedEnrollment: created || r.openedEnrollment } });
}

/** Closes the online course again, unless the student bought it or another running programme includes it. */
export async function closeCourse(tx: Tx, registrationId: string, actor: AuthUser | null) {
  const r = await tx.programRegistration.findUniqueOrThrow({ where: { id: registrationId } });
  if (!r.enrollmentId || !r.openedEnrollment) return;
  const other = await tx.programRegistration.findFirst({ where: { enrollmentId: r.enrollmentId, id: { not: r.id }, status: { in: ['ACTIVE', 'ON_BREAK', 'COMPLETED'] } }, select: { id: true } });
  if (other) await tx.programRegistration.update({ where: { id: other.id }, data: { openedEnrollment: true } });
  else await revokeEnrollment(actor, r.enrollmentId, 'Program registration cancelled', tx);
  await tx.programRegistration.update({ where: { id: r.id }, data: { openedEnrollment: false } });
}
