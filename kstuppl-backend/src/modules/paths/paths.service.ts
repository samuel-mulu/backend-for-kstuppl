import type { PathStatus, Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { type AuthUser } from '../../common/auth.js';
import { badRequest, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { uniqueSlug } from '../../common/text.js';
import { logger } from '../../config/logger.js';
import { courseThumbnail } from '../courses/courses.service.js';
import { enrollFree } from '../learning/enrollments.service.js';
import { notify } from '../engagement/notifications.service.js';

const pathCourseSelect = {
  position: true,
  isRequired: true,
  course: {
    select: {
      id: true,
      slug: true,
      title: true,
      subtitle: true,
      status: true,
      priceMinor: true,
      difficulty: true,
      thumbnailAssetId: true,
      introVideoId: true,
      instructor: { select: { name: true } },
      _count: { select: { lessons: true } },
    },
  },
} satisfies Prisma.LearningPathCourseSelect;

type PathCourseRow = Prisma.LearningPathCourseGetPayload<{ select: typeof pathCourseSelect }>;
const shapeCourse = (pc: PathCourseRow) => {
  const { thumbnailAssetId, introVideoId, _count, ...course } = pc.course;
  return { position: pc.position, isRequired: pc.isRequired, ...course, lessonCount: _count.lessons, thumbnailUrl: courseThumbnail({ thumbnailAssetId, introVideoId }) };
};

export async function publishedPaths(q: { page: number; limit: number; category?: string }) {
  const where: Prisma.LearningPathWhereInput = { status: 'PUBLISHED', ...(q.category ? { category: { slug: q.category } } : {}) };
  const [items, total] = await Promise.all([
    db.learningPath.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      include: {
        category: { select: { name: true, slug: true } },
        educationLevel: { select: { name: true } },
        courses: { where: { course: { status: 'PUBLISHED' } }, orderBy: { position: 'asc' }, select: pathCourseSelect },
      },
      ...paging(q),
    }),
    db.learningPath.count({ where }),
  ]);
  return new Page(
    items.map(({ courses, ...p }) => ({ ...p, courses: courses.map(shapeCourse), courseCount: courses.length, totalPriceMinor: courses.reduce((s, c) => s + c.course.priceMinor, 0) })),
    total,
    q.page,
    q.limit,
  );
}

export async function pathDetail(slug: string, viewer: AuthUser | null) {
  const path = await db.learningPath.findUnique({
    where: { slug },
    include: {
      category: { select: { name: true, slug: true } },
      educationLevel: { select: { name: true } },
      courses: { where: { course: { status: 'PUBLISHED' } }, orderBy: { position: 'asc' }, select: pathCourseSelect },
    },
  });
  if (!path || path.status !== 'PUBLISHED') throw notFound('Learning path');
  const courseIds = path.courses.map((c) => c.course.id);
  const [enrollment, courseEnrollments] = viewer
    ? await Promise.all([
        db.learningPathEnrollment.findUnique({ where: { userId_pathId: { userId: viewer.id, pathId: path.id } } }),
        db.enrollment.findMany({ where: { userId: viewer.id, courseId: { in: courseIds }, status: 'ACTIVE' }, select: { courseId: true, progressPercent: true, completedAt: true } }),
      ])
    : [null, []];
  const byCourse = new Map(courseEnrollments.map((e) => [e.courseId, e]));
  const courses = path.courses.map((pc) => ({ ...shapeCourse(pc), viewer: byCourse.get(pc.course.id) ?? null }));
  return {
    ...path,
    courses,
    totalPriceMinor: courses.reduce((s, c) => s + c.priceMinor, 0),
    viewer: viewer ? { enrolled: Boolean(enrollment), completedAt: enrollment?.completedAt ?? null, ...progressOf(courses.map((c) => ({ isRequired: c.isRequired, done: Boolean(c.viewer?.completedAt) }))) } : null,
  };
}

function progressOf(items: { isRequired: boolean; done: boolean }[]) {
  const required = items.filter((i) => i.isRequired);
  const done = required.filter((i) => i.done).length;
  return { requiredCourses: required.length, completedCourses: done, progressPercent: required.length ? Math.floor((done / required.length) * 100) : 0 };
}

/** Joins a path and enrolls the learner in its free courses. Paid courses are purchased individually. */
export async function joinPath(user: AuthUser, pathId: string) {
  const path = await db.learningPath.findUnique({ where: { id: pathId }, include: { courses: { orderBy: { position: 'asc' }, include: { course: { select: { id: true, status: true, priceMinor: true } } } } } });
  if (!path || path.status !== 'PUBLISHED') throw notFound('Learning path');
  await db.learningPathEnrollment.upsert({ where: { userId_pathId: { userId: user.id, pathId } }, create: { userId: user.id, pathId }, update: {} });
  const enrolledIn: string[] = [];
  for (const pc of path.courses) {
    if (pc.course.status !== 'PUBLISHED' || pc.course.priceMinor > 0) continue;
    try {
      await enrollFree(user, pc.course.id);
      enrolledIn.push(pc.course.id);
    } catch (err) {
      logger.debug({ err, courseId: pc.course.id }, 'Path course not auto-enrolled');
    }
  }
  await audit({ actorId: user.id, action: 'path.join', entityType: 'LearningPath', entityId: pathId });
  return { pathId, enrolledCourseIds: enrolledIn };
}

export async function myPaths(userId: string) {
  const enrollments = await db.learningPathEnrollment.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: { path: { include: { courses: { where: { course: { status: 'PUBLISHED' } }, orderBy: { position: 'asc' }, select: pathCourseSelect } } } },
  });
  const allCourseIds = enrollments.flatMap((e) => e.path.courses.map((c) => c.course.id));
  const completed = new Set((await db.enrollment.findMany({ where: { userId, courseId: { in: allCourseIds }, completedAt: { not: null }, status: 'ACTIVE' }, select: { courseId: true } })).map((e) => e.courseId));
  const result = [];
  for (const e of enrollments) {
    const progress = progressOf(e.path.courses.map((c) => ({ isRequired: c.isRequired, done: completed.has(c.course.id) })));
    if (!e.completedAt && progress.requiredCourses > 0 && progress.completedCourses === progress.requiredCourses) {
      await db.learningPathEnrollment.update({ where: { id: e.id }, data: { completedAt: new Date() } });
      await notify(userId, { type: 'PATH_COMPLETED', title: `You completed the “${e.path.title}” learning path`, link: `/paths/${e.path.slug}` });
      e.completedAt = new Date();
    }
    const next = e.path.courses.find((c) => !completed.has(c.course.id));
    result.push({ id: e.id, joinedAt: e.createdAt, completedAt: e.completedAt, path: { id: e.path.id, slug: e.path.slug, title: e.path.title, summary: e.path.summary }, ...progress, nextCourse: next ? shapeCourse(next) : null });
  }
  return result;
}

// ─── Administration ───

export async function adminPaths(q: { page: number; limit: number; status?: PathStatus }) {
  const where: Prisma.LearningPathWhereInput = q.status ? { status: q.status } : {};
  const [items, total] = await Promise.all([
    db.learningPath.findMany({ where, orderBy: { updatedAt: 'desc' }, include: { category: { select: { name: true } }, _count: { select: { courses: true, enrollments: true } } }, ...paging(q) }),
    db.learningPath.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function adminPath(id: string) {
  const path = await db.learningPath.findUnique({ where: { id }, include: { courses: { orderBy: { position: 'asc' }, select: pathCourseSelect }, _count: { select: { enrollments: true } } } });
  if (!path) throw notFound('Learning path');
  return { ...path, courses: path.courses.map(shapeCourse) };
}

export interface PathInput {
  title: string;
  summary?: string;
  description?: string;
  outcomes?: string[];
  categoryId?: string | null;
  educationLevelId?: string | null;
}

export async function createPath(actor: AuthUser, input: PathInput) {
  const slug = await uniqueSlug(input.title, async (s) => Boolean(await db.learningPath.findUnique({ where: { slug: s } })));
  const path = await db.learningPath.create({ data: { ...input, slug, createdById: actor.id } });
  await audit({ actorId: actor.id, action: 'path.create', entityType: 'LearningPath', entityId: path.id });
  return path;
}

export async function updatePath(actor: AuthUser, id: string, input: Partial<PathInput>) {
  const path = await db.learningPath.update({ where: { id }, data: input });
  await audit({ actorId: actor.id, action: 'path.update', entityType: 'LearningPath', entityId: id });
  return path;
}

export async function setPathCourses(actor: AuthUser, id: string, courses: { courseId: string; isRequired: boolean }[]) {
  const ids = courses.map((c) => c.courseId);
  if (new Set(ids).size !== ids.length) throw badRequest('A course can appear only once in a path');
  const found = await db.course.count({ where: { id: { in: ids }, status: { in: ['PUBLISHED', 'DRAFT', 'CHANGES_REQUIRED', 'PENDING_REVIEW'] } } });
  if (found !== ids.length) throw badRequest('Paths can only include active courses');
  await db.$transaction(async (tx) => {
    await tx.learningPathCourse.deleteMany({ where: { pathId: id } });
    await tx.learningPathCourse.createMany({ data: courses.map((c, position) => ({ pathId: id, courseId: c.courseId, isRequired: c.isRequired, position })) });
    await audit({ actorId: actor.id, action: 'path.courses', entityType: 'LearningPath', entityId: id, metadata: { courseIds: ids } }, tx);
  });
  return adminPath(id);
}

export async function setPathStatus(actor: AuthUser, id: string, status: PathStatus) {
  const path = await db.learningPath.findUnique({ where: { id }, include: { courses: { include: { course: { select: { status: true } } } } } });
  if (!path) throw notFound('Learning path');
  if (status === 'PUBLISHED') {
    if (path.summary.trim().length < 20) throw invalidState('Write a summary of at least 20 characters before publishing');
    if (path.courses.filter((c) => c.course.status === 'PUBLISHED').length < 2) throw invalidState('A learning path needs at least two published courses');
  }
  const updated = await db.learningPath.update({ where: { id }, data: { status, ...(status === 'PUBLISHED' && !path.publishedAt ? { publishedAt: new Date() } : {}) } });
  await audit({ actorId: actor.id, action: `path.${status.toLowerCase()}`, entityType: 'LearningPath', entityId: id });
  return updated;
}
