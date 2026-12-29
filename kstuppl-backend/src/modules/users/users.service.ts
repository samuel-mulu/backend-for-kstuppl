import type { Prisma, Role, UserStatus } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { normalizePhone } from '../../common/phone.js';
import { badRequest, conflict, forbidden, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { can, type AuthUser } from '../../common/auth.js';
import { getSetting } from '../settings/settings.service.js';
import { notify } from '../engagement/notifications.service.js';

export async function getProfile(userId: string) {
  const profile = await db.learnerProfile.upsert({
    where: { userId },
    create: { userId },
    update: {},
    include: { interests: { include: { category: { select: { id: true, name: true, slug: true } } } }, language: true, educationLevel: true },
  });
  return { ...profile, interests: profile.interests.map((i) => i.category) };
}

export interface ProfileInput {
  name?: string;
  locale?: string;
  headline?: string | null;
  bio?: string | null;
  country?: string | null;
  learningGoal?: string | null;
  languageId?: string | null;
  educationLevelId?: string | null;
  interestIds?: string[];
  completeOnboarding?: boolean;
}

export async function updateProfile(userId: string, input: ProfileInput) {
  if (input.interestIds?.length) {
    const found = await db.category.count({ where: { id: { in: input.interestIds }, isActive: true } });
    if (found !== new Set(input.interestIds).size) throw badRequest('One or more selected interests are not available');
  }
  await db.$transaction(async (tx) => {
    if (input.name !== undefined || input.locale !== undefined) await tx.user.update({ where: { id: userId }, data: { name: input.name, locale: input.locale } });
    await tx.learnerProfile.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    await tx.learnerProfile.update({
      where: { userId },
      data: {
        headline: input.headline,
        bio: input.bio,
        country: input.country,
        learningGoal: input.learningGoal,
        languageId: input.languageId,
        educationLevelId: input.educationLevelId,
        ...(input.completeOnboarding ? { onboardedAt: new Date() } : {}),
      },
    });
    if (input.interestIds) {
      await tx.learnerInterest.deleteMany({ where: { userId } });
      if (input.interestIds.length) await tx.learnerInterest.createMany({ data: [...new Set(input.interestIds)].map((categoryId) => ({ userId, categoryId })) });
    }
  });
  return getProfile(userId);
}

export async function getInstructorApplication(userId: string) {
  return db.instructorProfile.findUnique({ where: { userId } });
}

export async function applyAsInstructor(user: AuthUser, input: { headline: string; bio: string; expertise: string; website?: string | null }) {
  if (!(await getSetting('registration.instructorApplicationsOpen'))) throw invalidState('Instructor applications are currently closed');
  if (user.roles.includes('INSTRUCTOR')) throw invalidState('You are already an instructor');
  const existing = await db.instructorProfile.findUnique({ where: { userId: user.id } });
  if (existing?.status === 'PENDING') throw conflict('Your application is already under review');
  const data = { headline: input.headline, bio: input.bio, expertise: input.expertise, website: input.website ?? null, status: 'PENDING' as const, reviewNote: null, reviewedAt: null, reviewedById: null };
  const profile = await db.instructorProfile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  await audit({ actorId: user.id, action: 'instructor.apply', entityType: 'InstructorProfile', entityId: user.id });
  return profile;
}

export async function updateInstructorProfile(userId: string, input: { headline: string; bio: string; expertise: string; website?: string | null }) {
  const profile = await db.instructorProfile.findUnique({ where: { userId } });
  if (!profile || profile.status !== 'APPROVED') throw invalidState('Only approved instructors can edit an instructor profile');
  return db.instructorProfile.update({ where: { userId }, data: { ...input, website: input.website ?? null } });
}

// ─── Administration of people ───

const userSummary = {
  id: true,
  name: true,
  email: true,
  phone: true,
  status: true,
  emailVerifiedAt: true,
  phoneVerifiedAt: true,
  lastLoginAt: true,
  createdAt: true,
  roles: { select: { role: true } },
  instructorProfile: { select: { status: true } },
  staffBranch: { select: { id: true, name: true } },
  student: { select: { id: true, studentNo: true } },
  _count: { select: { enrollments: true, courses: true } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSummary }>;
const flatten = (u: UserRow) => ({ ...u, roles: u.roles.map((r) => r.role), instructorStatus: u.instructorProfile?.status ?? null, instructorProfile: undefined });

/** Lets "0911 22 33 44" find the account saved as 251911223344. */
function searchPhone(text: string): Prisma.UserWhereInput[] {
  const phone = normalizePhone(text);
  return phone ? [{ phone }] : [];
}

export async function listUsers(q: { page: number; limit: number; search?: string; role?: Role; status?: UserStatus }) {
  const where: Prisma.UserWhereInput = {
    ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }, ...searchPhone(q.search)] } : {}),
    ...(q.role ? { roles: { some: { role: q.role } } } : {}),
    ...(q.status ? { status: q.status } : {}),
  };
  const [items, total] = await Promise.all([db.user.findMany({ where, select: userSummary, orderBy: { createdAt: 'desc' }, ...paging(q) }), db.user.count({ where })]);
  return new Page(items.map(flatten), total, q.page, q.limit);
}

export async function getUser(id: string) {
  const user = await db.user.findUnique({
    where: { id },
    select: {
      ...userSummary,
      instructorProfile: true,
      learnerProfile: { include: { interests: { include: { category: { select: { name: true } } } } } },
      enrollments: { take: 20, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, source: true, progressPercent: true, createdAt: true, course: { select: { id: true, title: true } } } },
      orders: { take: 10, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, totalMinor: true, createdAt: true } },
    },
  });
  if (!user) throw notFound('User');
  return { ...user, roles: user.roles.map((r) => r.role), instructorStatus: user.instructorProfile?.status ?? null };
}

async function superAdminCount() {
  return db.userRole.count({ where: { role: 'SUPER_ADMIN', user: { status: 'ACTIVE' } } });
}

export async function setStatus(actor: AuthUser, id: string, status: UserStatus, reason: string) {
  if (actor.id === id) throw forbidden('You cannot change the status of your own account');
  const target = await getUser(id);
  const privileged = target.roles.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN');
  if (privileged && !(await can(actor, 'admins.manage'))) throw forbidden('Only a super administrator can change an administrator account');
  if (target.roles.includes('SUPER_ADMIN') && status === 'SUSPENDED' && (await superAdminCount()) <= 1) throw invalidState('The last super administrator cannot be suspended');
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { status } });
    if (status === 'SUSPENDED') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: actor.id, action: status === 'SUSPENDED' ? 'user.suspend' : 'user.reactivate', entityType: 'User', entityId: id, metadata: { reason } }, tx);
  });
  return getUser(id);
}

/** Roles only a super administrator may give: the registrar handles money and personal records. */
const PRIVILEGED: Role[] = ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR'];

export async function grantRole(actor: AuthUser, id: string, role: Role, branchId?: string | null) {
  await assertRoleAuthority(actor, role);
  const target = await getUser(id);
  if (target.roles.includes(role)) return target;
  await db.$transaction(async (tx) => {
    await tx.userRole.create({ data: { userId: id, role, grantedById: actor.id } });
    if (role === 'REGISTRAR') await tx.user.update({ where: { id }, data: { staffBranchId: branchId ?? null } });
    if (role === 'INSTRUCTOR') {
      await tx.instructorProfile.upsert({
        where: { userId: id },
        create: { userId: id, headline: '', bio: '', expertise: '', status: 'APPROVED', reviewedById: actor.id, reviewedAt: new Date() },
        update: { status: 'APPROVED', reviewedById: actor.id, reviewedAt: new Date() },
      });
    }
    await audit({ actorId: actor.id, action: 'role.grant', entityType: 'User', entityId: id, metadata: { role, ...(branchId ? { branchId } : {}) } }, tx);
  });
  await notify(id, { type: 'ROLE_GRANTED', title: `You now have the ${role.toLowerCase().replace('_', ' ')} role`, body: 'Sign out and back in if new areas do not appear immediately.', link: '/account' });
  return getUser(id);
}

export async function revokeRole(actor: AuthUser, id: string, role: Role) {
  await assertRoleAuthority(actor, role);
  if (actor.id === id && PRIVILEGED.includes(role)) throw forbidden('You cannot remove your own administrative role');
  if (role === 'SUPER_ADMIN' && (await superAdminCount()) <= 1) throw invalidState('The last super administrator role cannot be removed');
  const target = await getUser(id);
  if (!target.roles.includes(role)) return target;
  if (target.roles.length === 1) throw invalidState('An account must keep at least one role');
  await db.$transaction(async (tx) => {
    await tx.userRole.delete({ where: { userId_role: { userId: id, role } } });
    if (role === 'REGISTRAR') await tx.user.update({ where: { id }, data: { staffBranchId: null } });
    await audit({ actorId: actor.id, action: 'role.revoke', entityType: 'User', entityId: id, metadata: { role } }, tx);
  });
  return getUser(id);
}

/** Limits a registrar to one branch, or lifts the limit with null. Applies from their next request. */
export async function setStaffBranch(actor: AuthUser, id: string, branchId: string | null) {
  await assertRoleAuthority(actor, 'REGISTRAR');
  const target = await getUser(id);
  if (!target.roles.includes('REGISTRAR')) throw invalidState('Only a registrar can be limited to a branch');
  if (branchId && !(await db.branch.findUnique({ where: { id: branchId }, select: { id: true } }))) throw notFound('Branch');
  await db.user.update({ where: { id }, data: { staffBranchId: branchId } });
  await audit({ actorId: actor.id, action: 'user.branch', entityType: 'User', entityId: id, metadata: { branchId } });
  return getUser(id);
}

async function assertRoleAuthority(actor: AuthUser, role: Role) {
  if (PRIVILEGED.includes(role)) {
    if (!(await can(actor, 'admins.manage'))) throw forbidden('Only a super administrator can change administrative roles');
  } else if (!(await can(actor, 'users.manage'))) throw forbidden();
}

export async function listInstructorApplications(q: { page: number; limit: number; status?: 'PENDING' | 'APPROVED' | 'REJECTED' }) {
  const where: Prisma.InstructorProfileWhereInput = { status: q.status ?? 'PENDING', headline: { not: '' } };
  const [items, total] = await Promise.all([
    db.instructorProfile.findMany({ where, include: { user: { select: { id: true, name: true, email: true, createdAt: true } } }, orderBy: { createdAt: 'asc' }, ...paging(q) }),
    db.instructorProfile.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function decideInstructorApplication(actor: AuthUser, userId: string, decision: 'APPROVED' | 'REJECTED', note?: string) {
  const profile = await db.instructorProfile.findUnique({ where: { userId } });
  if (!profile) throw notFound('Application');
  if (profile.status !== 'PENDING') throw invalidState('This application has already been decided');
  await db.$transaction(async (tx) => {
    await tx.instructorProfile.update({ where: { userId }, data: { status: decision, reviewNote: note ?? null, reviewedById: actor.id, reviewedAt: new Date() } });
    if (decision === 'APPROVED') await tx.userRole.upsert({ where: { userId_role: { userId, role: 'INSTRUCTOR' } }, create: { userId, role: 'INSTRUCTOR', grantedById: actor.id }, update: {} });
    await audit({ actorId: actor.id, action: `instructor.${decision.toLowerCase()}`, entityType: 'InstructorProfile', entityId: userId, metadata: { note: note ?? null } }, tx);
  });
  await notify(userId, {
    type: 'INSTRUCTOR_APPLICATION',
    title: decision === 'APPROVED' ? 'Your instructor application was approved' : 'Your instructor application was not approved',
    body: decision === 'APPROVED' ? 'You can now create courses from the instructor workspace.' : (note ?? 'You may update your details and apply again.'),
    link: decision === 'APPROVED' ? '/instructor' : '/account/teach',
    email: true,
  });
  return db.instructorProfile.findUnique({ where: { userId } });
}
