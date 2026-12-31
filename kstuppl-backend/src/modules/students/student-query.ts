import type { Prisma, StudyStatus } from '@prisma/client';
import { z } from 'zod';
import { scopedBranch, type AuthUser } from '../../common/auth.js';
import { addDays, dateSchema, startOfOfficeDay, toDate, today } from '../../common/dates.js';
import { searchText, uuid } from '../../common/http.js';
import { DUE_SOON_DAYS, type PaymentState } from './billing.js';

/** Filters of the students table. The list, its counters, the CSV file and group SMS all share them. */
export const studentFilterSchema = z.object({
  search: searchText,
  branchId: uuid.optional(),
  programId: uuid.optional(),
  educationLevelId: uuid.optional(),
  status: z.enum(['PENDING', 'ACTIVE', 'ON_BREAK', 'COMPLETED', 'CANCELLED', 'NONE']).optional(),
  payment: z.enum(['OVERDUE', 'DUE_SOON', 'ON_SCHEDULE', 'PAID', 'FEE_NOT_SET', 'NONE']).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
export type StudentFilters = z.infer<typeof studentFilterSchema>;

/** Finds a student by name, ID number (also the old long one), email or any usual way of writing the phone number. */
export function studentSearch(search: string): Prisma.StudentWhereInput {
  const text = { contains: search, mode: 'insensitive' as const };
  const or: Prisma.StudentWhereInput[] = [{ fullName: text }, { studentNo: text }, { previousStudentNo: text }, { email: text }];
  const digits = /^[\d\s()+.\-/]+$/.test(search) ? search.replace(/\D/g, '').replace(/^(00251|251|0)/, '') : '';
  if (digits.length >= 3) or.push({ phone: { contains: digits } });
  return { OR: or };
}

const open: Prisma.ProgramRegistrationWhereInput = { status: { not: 'CANCELLED' } };

/** The same decision as `paymentState` in billing.ts, written for the database. Keep both in step. */
export function paymentStateWhere(state: PaymentState, now = today()): Prisma.StudentWhereInput {
  const overdue = { ...open, nextDueOn: { lt: toDate(now) } };
  const dueOrSoon = { ...open, nextDueOn: { lte: toDate(addDays(now, DUE_SOON_DAYS)) } };
  const noFee = { ...open, totalFeeMinor: null };
  const owing = { ...open, balanceMinor: { gt: 0 } };
  switch (state) {
    case 'OVERDUE':
      return { registrations: { some: overdue } };
    case 'DUE_SOON':
      return { AND: [{ registrations: { none: overdue } }, { registrations: { some: dueOrSoon } }] };
    case 'FEE_NOT_SET':
      return { AND: [{ registrations: { none: dueOrSoon } }, { registrations: { some: noFee } }] };
    case 'ON_SCHEDULE':
      return { AND: [{ registrations: { none: dueOrSoon } }, { registrations: { none: noFee } }, { registrations: { some: owing } }] };
    case 'PAID':
      return { AND: [{ registrations: { some: open } }, { registrations: { none: noFee } }, { registrations: { none: owing } }] };
    case 'NONE':
      return { registrations: { none: open } };
  }
}

export function studentWhere(user: Pick<AuthUser, 'roles' | 'staffBranchId'>, f: StudentFilters): Prisma.StudentWhereInput {
  const and: Prisma.StudentWhereInput[] = [];
  const branchId = scopedBranch(user, f.branchId);
  if (branchId) and.push({ branchId });
  if (f.search) and.push(studentSearch(f.search));
  if (f.educationLevelId) and.push({ educationLevelId: f.educationLevelId });
  const program = f.programId ? { programId: f.programId } : {};
  if (f.status === 'NONE') and.push({ registrations: { none: program } });
  else if (f.programId || f.status) and.push({ registrations: { some: { ...program, ...(f.status ? { status: f.status as StudyStatus } : {}) } } });
  if (f.payment) and.push(paymentStateWhere(f.payment));
  if (f.from) and.push({ registeredAt: { gte: startOfOfficeDay(f.from) } });
  if (f.to) and.push({ registeredAt: { lt: startOfOfficeDay(addDays(f.to, 1)) } });
  return { AND: and };
}
