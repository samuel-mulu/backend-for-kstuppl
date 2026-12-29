import type { EnrollmentSource, Prisma } from '@prisma/client';
import { db, lockKey, type Tx } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { type AuthUser, can } from '../../common/auth.js';
import { AppError, conflict, forbidden, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { notify } from '../engagement/notifications.service.js';
import { courseThumbnail } from '../courses/courses.service.js';

/** Learners must have completed every prerequisite course before enrolling. */
async function assertPrerequisites(userId: string, courseId: string) {
  const prerequisites = await db.coursePrerequisite.findMany({ where: { courseId }, include: { prerequisite: { select: { id: true, title: true } } } });
  if (!prerequisites.length) return;
  const completed = await db.enrollment.findMany({ where: { userId, courseId: { in: prerequisites.map((p) => p.prerequisiteId) }, completedAt: { not: null } }, select: { courseId: true } });
  const done = new Set(completed.map((c) => c.courseId));
  const missing = prerequisites.filter((p) => !done.has(p.prerequisiteId)).map((p) => p.prerequisite);
  if (missing.length) throw new AppError(409, 'INVALID_STATE', `Complete ${missing.map((m) => `“${m.title}”`).join(', ')} before enrolling in this course`, missing);
}

/**
 * Creates or reactivates an enrollment inside a transaction. Serialised per user and course so
 * duplicate requests (double clicks, webhook + return URL) produce exactly one active enrollment.
 */
export async function grantEnrollment(tx: Tx, input: { userId: string; courseId: string; source: EnrollmentSource; orderId?: string; grantedById?: string }) {
  await lockKey(tx, 'enrollment', input.userId, input.courseId);
  const existing = await tx.enrollment.findUnique({ where: { userId_courseId: { userId: input.userId, courseId: input.courseId } } });
  if (existing?.status === 'ACTIVE') return { enrollment: existing, created: false };
  const data = { source: input.source, status: 'ACTIVE' as const, orderId: input.orderId ?? null, grantedById: input.grantedById ?? null, revokedReason: null };
  const enrollment = existing
    ? await tx.enrollment.update({ where: { id: existing.id }, data })
    : await tx.enrollment.create({ data: { userId: input.userId, courseId: input.courseId, ...data } });
  return { enrollment, created: true };
}

export async function enrollFree(user: AuthUser, courseId: string) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course || course.status !== 'PUBLISHED') throw notFound('Course');
  if (course.priceMinor > 0) throw new AppError(402, 'PAYMENT_REQUIRED', 'This course must be purchased before you can enroll');
  if (course.instructorId === user.id) throw invalidState('You cannot enroll in your own course');
  await assertPrerequisites(user.id, courseId);
  const result = await db.$transaction(async (tx) => {
    const granted = await grantEnrollment(tx, { userId: user.id, courseId, source: 'FREE' });
    if (granted.created) await audit({ actorId: user.id, action: 'enrollment.free', entityType: 'Enrollment', entityId: granted.enrollment.id }, tx);
    return granted;
  });
  if (result.created) await notify(user.id, { type: 'ENROLLED', title: `You are enrolled in “${course.title}”`, link: `/learn/${course.slug}` });
  return result.enrollment;
}

export { assertPrerequisites };

export async function myEnrollments(userId: string, filter: 'active' | 'completed' | 'all') {
  const enrollments = await db.enrollment.findMany({
    where: { userId, status: 'ACTIVE', ...(filter === 'completed' ? { completedAt: { not: null } } : filter === 'active' ? { completedAt: null } : {}) },
    orderBy: [{ lastAccessedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    take: 200,
    select: {
      id: true,
      progressPercent: true,
      completedLessons: true,
      completedAt: true,
      lastAccessedAt: true,
      createdAt: true,
      resumeLessonId: true,
      source: true,
      certificate: { select: { verificationCode: true, revokedAt: true } },
      course: {
        select: {
          id: true,
          slug: true,
          title: true,
          subtitle: true,
          status: true,
          thumbnailAssetId: true,
          introVideoId: true,
          instructor: { select: { name: true } },
          primaryCategory: { select: { name: true } },
          _count: { select: { lessons: { where: { isRequired: true } } } },
        },
      },
    },
  });
  const resumeIds = enrollments.map((e) => e.resumeLessonId).filter((id): id is string => Boolean(id));
  const resumeLessons = new Map((await db.lesson.findMany({ where: { id: { in: resumeIds } }, select: { id: true, title: true } })).map((l) => [l.id, l.title]));
  return enrollments.map(({ course, ...e }) => ({
    ...e,
    resumeLessonTitle: e.resumeLessonId ? (resumeLessons.get(e.resumeLessonId) ?? null) : null,
    course: { ...course, thumbnailUrl: courseThumbnail(course), requiredLessons: course._count.lessons, _count: undefined, thumbnailAssetId: undefined },
  }));
}

/** Learners enrolled in a course, for its instructor or staff. */
export async function courseLearners(user: AuthUser, courseId: string, q: { page: number; limit: number; search?: string }) {
  const course = await db.course.findUnique({ where: { id: courseId }, select: { instructorId: true } });
  if (!course) throw notFound('Course');
  if (course.instructorId !== user.id && !(await can(user, 'enrollments.manage'))) throw forbidden();
  const where: Prisma.EnrollmentWhereInput = {
    courseId,
    ...(q.search ? { user: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } } : {}),
  };
  const [items, total] = await Promise.all([
    db.enrollment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, source: true, progressPercent: true, completedAt: true, lastAccessedAt: true, createdAt: true, user: { select: { id: true, name: true, email: true, phone: true } }, certificate: { select: { verificationCode: true } } },
      ...paging(q),
    }),
    db.enrollment.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

// ─── Administration ───

export async function adminEnrollments(q: { page: number; limit: number; search?: string; courseId?: string; status?: 'ACTIVE' | 'REVOKED' }) {
  const where: Prisma.EnrollmentWhereInput = {
    ...(q.courseId ? { courseId: q.courseId } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.search ? { OR: [{ user: { name: { contains: q.search, mode: 'insensitive' } } }, { user: { email: { contains: q.search, mode: 'insensitive' } } }, { course: { title: { contains: q.search, mode: 'insensitive' } } }] } : {}),
  };
  const [items, total] = await Promise.all([
    db.enrollment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, source: true, progressPercent: true, completedAt: true, createdAt: true, revokedReason: true, user: { select: { id: true, name: true, email: true, phone: true } }, course: { select: { id: true, title: true } }, grantedBy: { select: { name: true } } },
      ...paging(q),
    }),
    db.enrollment.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function adminGrant(actor: AuthUser, input: { userId: string; courseId: string; reason: string }) {
  const [user, course] = await Promise.all([db.user.findUnique({ where: { id: input.userId } }), db.course.findUnique({ where: { id: input.courseId } })]);
  if (!user) throw notFound('Learner');
  if (!course || course.status !== 'PUBLISHED') throw invalidState('Learners can only be enrolled in published courses');
  const result = await db.$transaction(async (tx) => {
    const granted = await grantEnrollment(tx, { userId: user.id, courseId: course.id, source: 'ADMIN_GRANT', grantedById: actor.id });
    if (!granted.created) throw conflict('This learner is already enrolled');
    await audit({ actorId: actor.id, action: 'enrollment.grant', entityType: 'Enrollment', entityId: granted.enrollment.id, metadata: { reason: input.reason, userId: user.id, courseId: course.id } }, tx);
    return granted.enrollment;
  });
  await notify(user.id, { type: 'ENROLLED', title: `You were enrolled in “${course.title}”`, link: `/learn/${course.slug}`, email: true });
  return result;
}

export async function revokeEnrollment(actor: AuthUser | null, enrollmentId: string, reason: string, tx?: Tx) {
  const run = async (client: Tx) => {
    const enrollment = await client.enrollment.findUnique({ where: { id: enrollmentId } });
    if (!enrollment) throw notFound('Enrollment');
    if (enrollment.status === 'REVOKED') return enrollment;
    const updated = await client.enrollment.update({ where: { id: enrollmentId }, data: { status: 'REVOKED', revokedReason: reason } });
    await audit({ actorId: actor?.id ?? null, action: 'enrollment.revoke', entityType: 'Enrollment', entityId: enrollmentId, metadata: { reason } }, client);
    return updated;
  };
  return tx ? run(tx) : db.$transaction(run);
}
