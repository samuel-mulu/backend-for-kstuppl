import type { Gender, LearningMode, Prisma } from '@prisma/client';
import { db, lockKey, type Tx } from '../../config/db.js';
import { env } from '../../config/env.js';
import { audit } from '../../common/audit.js';
import { branchScope, type AuthUser } from '../../common/auth.js';
import { toDate, toIso, today } from '../../common/dates.js';
import { AppError, badRequest, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { sendEmail, templates } from '../../integrations/email.js';
import { createToken } from '../auth/auth.service.js';
import { notifyMany } from '../engagement/notifications.service.js';
import { publish } from '../realtime/bus.js';
import { getSetting } from '../settings/settings.service.js';
import { canReceiveSms } from '../../common/phone.js';
import { smsEnabled } from '../../integrations/sms.js';
import { sendAccountLink, welcomeSms } from '../sms/sms.service.js';
import { studentPayments } from '../student-payments/student-payments.service.js';
import { amountDue, paymentState, scheduleOf } from './billing.js';
import { addRegistration, planTerms, type RegistrationInput } from './registrations.service.js';
import { createStudentRecord, linkStudent } from './student-records.js';
import { studentWhere, type StudentFilters } from './student-query.js';

// ─── Table ───

const rowSelect = {
  id: true,
  studentNo: true,
  fullName: true,
  phone: true,
  email: true,
  gender: true,
  registeredAt: true,
  userId: true,
  branch: { select: { id: true, name: true } },
  educationLevel: { select: { id: true, name: true } },
  registrations: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, totalFeeMinor: true, paidMinor: true, balanceMinor: true, nextDueOn: true, program: { select: { id: true, name: true } } } },
} satisfies Prisma.StudentSelect;

function row({ userId, registrations, ...s }: Prisma.StudentGetPayload<{ select: typeof rowSelect }>, now: string) {
  const counted = registrations.filter((r) => r.status !== 'CANCELLED');
  const due = counted.flatMap((r) => (r.nextDueOn ? [toIso(r.nextDueOn)] : [])).sort();
  return {
    ...s,
    hasLogin: Boolean(userId),
    programs: registrations.map((r) => ({ registrationId: r.id, id: r.program.id, name: r.program.name, status: r.status })),
    paidMinor: counted.reduce((sum, r) => sum + r.paidMinor, 0),
    balanceMinor: counted.reduce((sum, r) => sum + (r.balanceMinor ?? 0), 0),
    nextDueOn: due[0] ?? null,
    payment: paymentState(registrations, now),
  };
}

export async function listStudents(user: AuthUser, q: StudentFilters & { page: number; limit: number }) {
  const where = studentWhere(user, q);
  const now = today();
  const [items, total] = await Promise.all([db.student.findMany({ where, select: rowSelect, orderBy: [{ registeredAt: 'desc' }, { id: 'asc' }], ...paging(q) }), db.student.count({ where })]);
  return new Page(items.map((s) => row(s, now)), total, q.page, q.limit);
}

/** The counters above the table. They follow the other filters but not status or payment, which they stand for. */
export async function studentCounters(user: AuthUser, { status: _s, payment: _p, ...filters }: StudentFilters) {
  const count = (extra: StudentFilters) => db.student.count({ where: studentWhere(user, { ...filters, ...extra }) });
  const [total, active, pending, dueSoon, overdue] = await Promise.all([count({}), count({ status: 'ACTIVE' }), count({ status: 'PENDING' }), count({ payment: 'DUE_SOON' }), count({ payment: 'OVERDUE' })]);
  return { total, active, pending, dueSoon, overdue };
}

export async function exportStudents(user: AuthUser, filters: StudentFilters) {
  const now = today();
  const rows = await db.student.findMany({
    where: studentWhere(user, filters),
    orderBy: { registeredAt: 'desc' },
    take: 20_000,
    select: { ...rowSelect, dateOfBirth: true, address: true, emergencyName: true, emergencyRelation: true, emergencyPhone: true },
  });
  return rows.map((s) => {
    const r = row(s, now);
    return {
      'Student ID': s.studentNo,
      Name: s.fullName,
      Phone: s.phone,
      Email: s.email,
      Gender: s.gender,
      'Date of birth': s.dateOfBirth ? toIso(s.dateOfBirth) : null,
      'Level of education': s.educationLevel?.name,
      Branch: s.branch.name,
      Address: s.address,
      Programs: r.programs.map((p) => `${p.name} (${p.status.toLowerCase().replace('_', ' ')})`).join('; '),
      'Paid (ETB)': (r.paidMinor / 100).toFixed(2),
      'Balance (ETB)': (r.balanceMinor / 100).toFixed(2),
      'Next payment': r.nextDueOn,
      'Payment status': r.payment.toLowerCase().replace(/_/g, ' '),
      'Emergency contact': [s.emergencyName, s.emergencyRelation, s.emergencyPhone].filter(Boolean).join(', '),
      Registered: today(s.registeredAt),
    };
  });
}

// ─── One student ───

const detailInclude = {
  branch: { select: { id: true, name: true } },
  educationLevel: { select: { id: true, name: true } },
  registeredBy: { select: { name: true } },
  user: { select: { id: true, email: true, phone: true, status: true, passwordHash: true, emailVerifiedAt: true, phoneVerifiedAt: true, lastLoginAt: true } },
  registrations: { orderBy: { createdAt: 'desc' }, include: { breaks: { orderBy: { startedOn: 'asc' } }, program: { select: { id: true, name: true, course: { select: { id: true, title: true } } } }, enrollment: { select: { status: true, progressPercent: true, completedAt: true } } } },
} satisfies Prisma.StudentInclude;

type Detail = Prisma.StudentGetPayload<{ include: typeof detailInclude }>;

/** One programme of a student, as staff and the student see it. */
function registrationView(r: Detail['registrations'][number]) {
  const online = r.enrollment?.status === 'ACTIVE' ? r.enrollment : null;
  return {
    id: r.id,
    program: r.program,
    status: r.status,
    plan: r.plan,
    totalFeeMinor: r.totalFeeMinor,
    installmentCount: r.installmentCount,
    paidMinor: r.paidMinor,
    balanceMinor: r.balanceMinor,
    startDate: toIso(r.startDate),
    nextDueOn: r.nextDueOn ? toIso(r.nextDueOn) : null,
    schedule: r.status === 'CANCELLED' ? [] : scheduleOf(r),
    breaks: r.breaks.map((b) => ({ startedOn: toIso(b.startedOn), endedOn: b.endedOn ? toIso(b.endedOn) : null })),
    progressPercent: online ? online.progressPercent : r.progressPercent,
    /** The linked online course reports progress by itself. */
    automaticProgress: Boolean(online),
    progressNote: r.progressNote,
    source: r.source,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
  };
}

const balances = (registrations: Detail['registrations']) => {
  const counted = registrations.filter((r) => r.status !== 'CANCELLED');
  return { paidMinor: counted.reduce((s, r) => s + r.paidMinor, 0), balanceMinor: counted.reduce((s, r) => s + (r.balanceMinor ?? 0), 0), payment: paymentState(registrations, today()) };
};

/** Finds a student inside the staff member's branch. Students of other branches look like they do not exist. */
async function visibleStudent(user: AuthUser, id: string) {
  const limit = branchScope(user);
  const student = await db.student.findFirst({ where: { id, ...(limit ? { branchId: limit } : {}) }, include: detailInclude });
  if (!student) throw notFound('Student');
  return student;
}

export async function getStudent(user: AuthUser, id: string) {
  const { user: account, registrations, legacyId: _, ...s } = await visibleStudent(user, id);
  const [payments, enrollments, orders, certificates, sms] = await Promise.all([
    studentPayments(id),
    account ? db.enrollment.findMany({ where: { userId: account.id }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, status: true, source: true, progressPercent: true, completedAt: true, createdAt: true, course: { select: { id: true, title: true } } } }) : [],
    account ? db.order.findMany({ where: { userId: account.id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, status: true, totalMinor: true, paidAt: true, createdAt: true, items: { select: { title: true } } } }) : [],
    account ? db.certificate.findMany({ where: { enrollment: { userId: account.id } }, select: { id: true, verificationCode: true, issuedAt: true, revokedAt: true, enrollment: { select: { course: { select: { title: true } } } } } }) : [],
    db.smsMessage.findMany({ where: { studentId: id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, kind: true, body: true, status: true, error: true, createdAt: true } }),
  ]);
  return {
    ...s,
    dateOfBirth: s.dateOfBirth ? toIso(s.dateOfBirth) : null,
    ...balances(registrations),
    account: account ? { id: account.id, email: account.email, phone: account.phone, status: account.status, ready: Boolean(account.passwordHash), emailVerified: Boolean(account.emailVerifiedAt), phoneVerified: Boolean(account.phoneVerifiedAt), lastLoginAt: account.lastLoginAt } : null,
    registrations: registrations.map(registrationView),
    payments,
    enrollments,
    orders: orders.map(({ items, ...o }) => ({ ...o, title: items.map((i) => i.title).join(', ') })),
    certificates: certificates.map(({ enrollment, ...c }) => ({ ...c, course: enrollment.course.title })),
    sms,
  };
}

export async function studentHistory(user: AuthUser, id: string) {
  await visibleStudent(user, id);
  return db.auditLog.findMany({ where: { entityType: 'Student', entityId: id }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, action: true, metadata: true, createdAt: true, actor: { select: { name: true } } } });
}

// ─── Create and edit ───

export interface StudentInput {
  fullName: string;
  phone: string | null;
  email?: string | null;
  gender?: Gender | null;
  dateOfBirth?: string | null;
  nationality?: string | null;
  nationalId?: string | null;
  address?: string | null;
  branchId: string;
  educationLevelId?: string | null;
  educationNote?: string | null;
  emergencyName?: string | null;
  emergencyRelation?: string | null;
  emergencyPhone?: string | null;
  learningMode?: LearningMode | null;
  hasExperience?: boolean | null;
  experienceDetails?: string | null;
  motivation?: string | null;
  notes?: string | null;
}

async function assertLevel(tx: Tx, id: string | null | undefined) {
  if (id && !(await tx.educationLevel.count({ where: { id, categoryId: null } }))) throw badRequest('Choose a level of education from the list', [{ path: 'educationLevelId', message: 'Choose from the list' }]);
}

/**
 * Stops the same person being registered twice: the same email, or the same phone and name. A phone
 * alone may be shared, for example by brothers and sisters.
 */
async function assertNotRegistered(tx: Tx, user: AuthUser, input: { fullName: string; phone: string | null; email?: string | null }, except?: string) {
  const or: Prisma.StudentWhereInput[] = [];
  if (input.email) or.push({ email: { equals: input.email, mode: 'insensitive' } });
  if (input.phone) or.push({ phone: input.phone, fullName: { equals: input.fullName, mode: 'insensitive' } });
  if (!or.length) return;
  // Two desks entering the same person at the same moment wait for each other here.
  for (const key of [input.email?.toLowerCase(), input.phone]) if (key) await lockKey(tx, 'student-identity', key);
  const found = await tx.student.findFirst({ where: { OR: or, ...(except ? { id: { not: except } } : {}) }, select: { studentNo: true, email: true, branchId: true } });
  if (!found) return;
  const limit = branchScope(user);
  const sameEmail = Boolean(input.email && found.email?.toLowerCase() === input.email.toLowerCase());
  const who = limit && found.branchId !== limit ? 'in another branch' : `as ${found.studentNo}`;
  throw new AppError(409, 'CONFLICT', `${sameEmail ? 'A student with this email' : 'A student with this name and phone number'} is already registered ${who}`, [{ path: sameEmail ? 'email' : 'phone', message: `Already registered ${who}` }]);
}

const toData = ({ dateOfBirth, ...input }: Partial<StudentInput>) => ({ ...input, ...(dateOfBirth === undefined ? {} : { dateOfBirth: dateOfBirth ? toDate(dateOfBirth) : null }) });

export async function createStudent(user: AuthUser, input: StudentInput & { agreed?: boolean; program?: RegistrationInput; createLogin?: boolean }) {
  const { agreed, program, createLogin: withLogin, ...data } = input;
  const limit = branchScope(user);
  if (limit && data.branchId !== limit) throw badRequest('You can only register students in your own branch', [{ path: 'branchId', message: 'Choose your own branch' }]);
  if (withLogin) await assertLoginAllowed({ email: data.email ?? null, phone: data.phone, dateOfBirth: data.dateOfBirth ? toDate(data.dateOfBirth) : null });
  const student = await db.$transaction(async (tx) => {
    await assertLevel(tx, data.educationLevelId);
    await assertNotRegistered(tx, user, data);
    const created = await createStudentRecord(tx, { ...toData(data), fullName: data.fullName, branchId: data.branchId, source: 'STAFF', registeredById: user.id, agreedAt: agreed ? new Date() : null });
    await audit({ actorId: user.id, action: 'student.create', entityType: 'Student', entityId: created.id, metadata: { studentNo: created.studentNo } }, tx);
    if (program) await addRegistration(tx, { ...program, studentId: created.id, source: 'STAFF', actorId: user.id });
    return created;
  });
  publish({ topic: 'students', branchId: student.branchId });
  await welcomeSms(student);
  // The student is saved by now: a problem with the login is reported next to the success, not instead of it.
  const login = withLogin ? await createLogin(user, student.id).catch((err: unknown) => ({ error: err instanceof AppError ? err.message : 'The login could not be created' })) : null;
  return { id: student.id, studentNo: student.studentNo, login };
}

export async function updateStudent(user: AuthUser, id: string, input: Partial<StudentInput>) {
  const current = await visibleStudent(user, id);
  const limit = branchScope(user);
  if (limit && input.branchId && input.branchId !== limit) throw badRequest('Only staff of every branch can move a student to another branch', [{ path: 'branchId', message: 'Choose your own branch' }]);
  const account = current.user;
  // Only an account that signs in with email follows the record's email; a phone account keeps none.
  const newEmail = account?.email != null && input.email !== undefined && (input.email ?? '') !== account.email;
  if (newEmail && (account.passwordHash || !input.email)) throw invalidState('This student signs in with this email, so it cannot be changed here');
  await db.$transaction(async (tx) => {
    await assertLevel(tx, input.educationLevelId);
    if (input.branchId && input.branchId !== current.branchId && !(await tx.branch.count({ where: { id: input.branchId, isActive: true } }))) throw badRequest('Choose an open branch', [{ path: 'branchId', message: 'Choose an open branch' }]);
    if (input.email !== undefined || input.phone !== undefined || input.fullName !== undefined) await assertNotRegistered(tx, user, { fullName: input.fullName ?? current.fullName, phone: input.phone === undefined ? current.phone : input.phone, email: input.email === undefined ? current.email : input.email }, id);
    const updated = await tx.student.update({ where: { id }, data: toData(input) });
    if (newEmail && input.email) {
      // The login was never activated. Links already sent to the wrong address stop working.
      await tx.user.update({ where: { id: account.id }, data: { email: input.email } });
      await tx.verificationToken.updateMany({ where: { userId: account.id, usedAt: null }, data: { usedAt: new Date() } });
    }
    const changed = (Object.keys(input) as (keyof StudentInput)[]).filter((k) => String(current[k] ?? '') !== String(updated[k] ?? ''));
    if (changed.length) await audit({ actorId: user.id, action: 'student.update', entityType: 'Student', entityId: id, metadata: { fields: changed } }, tx);
  });
  publish({ topic: 'students', branchId: current.branchId }, ...(input.branchId && input.branchId !== current.branchId ? [{ topic: 'students' as const, branchId: input.branchId }] : []));
  return getStudent(user, id);
}

export async function addProgram(user: AuthUser, studentId: string, input: RegistrationInput) {
  const student = await visibleStudent(user, studentId);
  await db.$transaction((tx) => addRegistration(tx, { ...input, studentId, source: 'STAFF', actorId: user.id }));
  publish({ topic: 'students', branchId: student.branchId });
  return getStudent(user, studentId);
}

// ─── Online account of a student registered at the office ───

function ageOn(birth: Date, now = new Date()) {
  const years = now.getUTCFullYear() - birth.getUTCFullYear();
  const before = now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate());
  return before ? years - 1 : years;
}

/** An online account needs an email address, or an Ethiopian mobile number when text messages work. */
async function assertLoginAllowed(student: { email: string | null; phone: string | null; dateOfBirth: Date | null }) {
  if (!student.email && !(smsEnabled() && canReceiveSms(student.phone))) {
    throw badRequest('Add the student’s email address or Ethiopian mobile number first', [{ path: 'email', message: 'Needed for an online account' }]);
  }
  const minimum = await getSetting('registration.minimumAge');
  if (!student.dateOfBirth) throw badRequest('Add the student’s date of birth first', [{ path: 'dateOfBirth', message: `Online accounts are for people aged ${minimum} or older` }]);
  if (ageOn(student.dateOfBirth) < minimum) throw badRequest(`Online accounts are for people aged ${minimum} or older`, [{ path: 'dateOfBirth', message: `Younger than ${minimum}` }]);
}

/**
 * Gives a student an online account and a link to choose their password, sent by email and SMS. A
 * student without email gets an account that signs in with the phone number; the link comes by SMS.
 * An existing account with the same address or number is connected only when its owner confirmed it.
 */
export async function createLogin(user: AuthUser, studentId: string) {
  const student = await visibleStudent(user, studentId);
  if (student.user?.passwordHash) throw invalidState('This student already has a login. They can reset the password from the sign-in page.');
  await assertLoginAllowed(student);
  const email = student.user ? student.user.email : (student.email?.toLowerCase() ?? null);
  const phone = student.user || email ? null : student.phone;
  const result = await db.$transaction(async (tx) => {
    let accountId = student.user?.id;
    if (!accountId) {
      const existing = await tx.user.findUnique({ where: email ? { email } : { phone: phone! }, include: { student: { select: { id: true } } } });
      if (existing) {
        if (existing.student) throw invalidState(`The account with this ${email ? 'email' : 'phone number'} belongs to another student`);
        if (email && !existing.emailVerifiedAt) throw invalidState('An account with this email exists but the address is not confirmed. Ask the student to confirm it; the account is then connected automatically.');
        if (!email && !existing.phoneVerifiedAt) throw invalidState('An account with this phone number exists but the number is not confirmed. Ask the student to reset the password with the phone number.');
        await linkStudent(tx, studentId, existing.id);
        await audit({ actorId: user.id, action: 'student.account_linked', entityType: 'Student', entityId: studentId }, tx);
        return { linked: true as const };
      }
      const account = await tx.user.create({ data: { name: student.fullName, email, phone, ageConfirmedAt: new Date(), roles: { create: { role: 'STUDENT', grantedById: user.id } }, learnerProfile: { create: {} } } });
      accountId = account.id;
      await linkStudent(tx, studentId, accountId);
    }
    await audit({ actorId: user.id, action: 'student.login_created', entityType: 'Student', entityId: studentId }, tx);
    return { linked: false as const, token: await createToken(accountId, 'ACCOUNT_INVITE', tx) };
  });
  publish({ topic: 'students', branchId: student.branchId });
  if (result.linked) return { linked: true, inviteUrl: null, emailSent: false, smsSent: false };
  const inviteUrl = `${env.APP_ORIGIN}/accept-invite?token=${result.token}`;
  const [emailSent, smsSent] = await Promise.all([email ? sendEmail({ to: email, ...templates.invite(student.fullName, 'STUDENT', inviteUrl) }) : false, sendAccountLink(user.id, studentId, inviteUrl)]);
  return { linked: false, inviteUrl, emailSent, smsSent };
}

// ─── The student's own record ───

export async function myRecord(user: AuthUser) {
  const student = await db.student.findUnique({ where: { userId: user.id }, include: detailInclude });
  if (!student) return null;
  const payments = await studentPayments(student.id);
  const now = today();
  return {
    id: student.id,
    studentNo: student.studentNo,
    fullName: student.fullName,
    phone: student.phone,
    email: student.email,
    gender: student.gender,
    dateOfBirth: student.dateOfBirth ? toIso(student.dateOfBirth) : null,
    nationality: student.nationality,
    address: student.address,
    branch: student.branch,
    educationLevel: student.educationLevel,
    educationNote: student.educationNote,
    emergencyName: student.emergencyName,
    emergencyRelation: student.emergencyRelation,
    emergencyPhone: student.emergencyPhone,
    learningMode: student.learningMode,
    hasExperience: student.hasExperience,
    experienceDetails: student.experienceDetails,
    motivation: student.motivation,
    ...balances(student.registrations),
    registrations: student.registrations.map(({ progressNote: _, source: __, ...r }) => ({
      ...registrationView({ ...r, progressNote: null, source: 'SELF' }),
      source: undefined,
      /** Suggested amount for an online payment: what is due now, or the next part. */
      dueMinor: (r.status === 'ACTIVE' || r.status === 'ON_BREAK') && r.balanceMinor ? Math.min(amountDue(r, now), r.balanceMinor) : 0,
    })),
    payments: payments.map((p) => ({ id: p.id, receiptNo: p.receiptNo, amountMinor: p.amountMinor, paidOn: p.paidOn, forMonth: p.forMonth, type: p.type.name, method: p.method.name, program: p.program, voided: Boolean(p.voidedAt) })),
  };
}

export type OwnInput = Partial<Omit<StudentInput, 'fullName' | 'email' | 'notes' | 'nationalId'>>;

/** Saves the student's own details and creates the record when the account has none yet. */
export async function saveMyRecord(user: AuthUser, input: OwnInput) {
  const current = await db.student.findUnique({ where: { userId: user.id }, include: { _count: { select: { registrations: true, payments: true } } } });
  let branchId = current?.branchId;
  if (current) {
    if (input.branchId && input.branchId !== current.branchId) {
      if (current._count.registrations || current._count.payments) throw invalidState('Ask the office to move you to another branch');
      if (!(await db.branch.count({ where: { id: input.branchId, isActive: true } }))) throw badRequest('Choose a branch from the list', [{ path: 'branchId', message: 'Choose a branch' }]);
      branchId = input.branchId;
    }
    await db.$transaction(async (tx) => {
      await assertLevel(tx, input.educationLevelId);
      await tx.student.update({ where: { id: current.id }, data: toData(input) });
      await audit({ actorId: user.id, action: 'student.self_update', entityType: 'Student', entityId: current.id, metadata: { fields: Object.keys(input) } }, tx);
    });
  } else {
    if (!input.phone || !input.branchId) throw badRequest('Add your phone number and branch', [...(input.phone ? [] : [{ path: 'phone', message: 'Enter your phone number' }]), ...(input.branchId ? [] : [{ path: 'branchId', message: 'Choose a branch' }])]);
    if (!user.emailVerified && user.email && (await db.student.count({ where: { userId: null, email: { equals: user.email, mode: 'insensitive' } } }))) throw invalidState('Confirm your email address first. The office may already have your details.');
    branchId = input.branchId;
    const created = await db.$transaction(async (tx) => {
      await assertLevel(tx, input.educationLevelId);
      const student = await createStudentRecord(tx, { ...toData(input), userId: user.id, fullName: user.name, email: user.email, branchId: input.branchId!, source: 'SELF' });
      await audit({ actorId: user.id, action: 'student.self_register', entityType: 'Student', entityId: student.id, metadata: { studentNo: student.studentNo } }, tx);
      return student;
    });
    await welcomeSms(created);
  }
  publish({ topic: 'students', branchId }, ...(current && current.branchId !== branchId ? [{ topic: 'students' as const, branchId: current.branchId }] : []));
  return myRecord(user);
}

const MAX_OPEN_REQUESTS = 3;

/** A student asks to join a programme. It waits until the office approves it or receives the first payment. */
export async function requestProgram(user: AuthUser, input: { programId: string; plan: RegistrationInput['plan']; agreed: boolean }) {
  const student = await db.student.findUnique({ where: { userId: user.id } });
  if (!student) throw invalidState('Complete your details first');
  const program = await db.trainingProgram.findUnique({ where: { id: input.programId } });
  if (!program || !program.isActive || !program.selfRegistration) throw notFound('Program');
  if (!planTerms(program, input.plan).offered) throw badRequest('This payment plan is not offered for this program', [{ path: 'plan', message: 'Choose another plan' }]);
  await db.$transaction(async (tx) => {
    // Locks the student row so several requests at once cannot pass the limit together.
    await tx.student.update({ where: { id: student.id }, data: { agreedAt: student.agreedAt ?? new Date() } });
    if ((await tx.programRegistration.count({ where: { studentId: student.id, status: 'PENDING' } })) >= MAX_OPEN_REQUESTS) throw invalidState('You already have requests waiting for the office. Please wait for an answer.');
    await addRegistration(tx, { programId: program.id, plan: input.plan, studentId: student.id, source: 'SELF', actorId: user.id });
  });
  publish({ topic: 'students', branchId: student.branchId });
  const staff = await db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: 'REGISTRAR' } }, OR: [{ staffBranchId: null }, { staffBranchId: student.branchId }] }, select: { id: true } });
  await notifyMany(staff.map((s) => s.id), { type: 'PROGRAM', title: `${student.fullName} asked to join “${program.name}”`, body: 'Approve it or record the first payment.', link: '/admin/students?status=PENDING' });
  return myRecord(user);
}

export async function cancelRequest(user: AuthUser, registrationId: string) {
  const student = await db.student.findUnique({ where: { userId: user.id }, select: { id: true, branchId: true } });
  const cancelled = student ? await db.programRegistration.updateMany({ where: { id: registrationId, studentId: student.id, status: 'PENDING' }, data: { status: 'CANCELLED', nextDueOn: null } }) : { count: 0 };
  if (!student || !cancelled.count) throw invalidState('Only a request that is still waiting can be cancelled');
  await audit({ actorId: user.id, action: 'student.program_status', entityType: 'Student', entityId: student.id, metadata: { from: 'PENDING', to: 'CANCELLED' } });
  publish({ topic: 'students', branchId: student.branchId });
  return myRecord(user);
}
