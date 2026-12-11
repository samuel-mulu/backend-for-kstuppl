import type { CourseDifficulty, CourseStatus, Prisma, Progression, ReviewAction } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { type AuthUser, can } from '../../common/auth.js';
import { AppError, badRequest, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { uniqueSlug } from '../../common/text.js';
import { getSetting } from '../settings/settings.service.js';
import { notify, notifyMany } from '../engagement/notifications.service.js';
import { publicMediaUrl } from '../media/media.service.js';
import { editableCourse, managedCourse } from './course-access.js';

// ─── Shared projections ───

export function courseThumbnail(course: { thumbnailAssetId: string | null; introVideoId: string | null }) {
  if (course.thumbnailAssetId) return publicMediaUrl(course.thumbnailAssetId);
  if (course.introVideoId) return `https://i.ytimg.com/vi/${course.introVideoId}/hqdefault.jpg`;
  return null;
}

const cardSelect = {
  id: true,
  slug: true,
  title: true,
  subtitle: true,
  priceMinor: true,
  currency: true,
  difficulty: true,
  thumbnailAssetId: true,
  introVideoId: true,
  publishedAt: true,
  instructor: { select: { id: true, name: true } },
  primaryCategory: { select: { id: true, name: true, slug: true } },
  educationLevel: { select: { id: true, name: true, slug: true } },
  subject: { select: { id: true, name: true, slug: true } },
  language: { select: { code: true, name: true } },
  _count: { select: { lessons: true, enrollments: true } },
} satisfies Prisma.CourseSelect;

type CardRow = Prisma.CourseGetPayload<{ select: typeof cardSelect }>;

async function ratingsFor(courseIds: string[]) {
  if (!courseIds.length) return new Map<string, { average: number; count: number }>();
  const rows = await db.review.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, status: 'PUBLISHED' }, _avg: { rating: true }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.courseId, { average: Math.round((r._avg.rating ?? 0) * 10) / 10, count: r._count._all }]));
}

async function durationsFor(courseIds: string[]) {
  if (!courseIds.length) return new Map<string, number>();
  const rows = await db.lesson.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds } }, _sum: { durationMinutes: true } });
  return new Map(rows.map((r) => [r.courseId, r._sum.durationMinutes ?? 0]));
}

async function toCards(rows: CardRow[]) {
  const ids = rows.map((r) => r.id);
  const [ratings, durations] = await Promise.all([ratingsFor(ids), durationsFor(ids)]);
  return rows.map(({ _count, thumbnailAssetId, introVideoId, ...c }) => ({
    ...c,
    thumbnailUrl: courseThumbnail({ thumbnailAssetId, introVideoId }),
    lessonCount: _count.lessons,
    enrollmentCount: _count.enrollments,
    durationMinutes: durations.get(c.id) ?? 0,
    rating: ratings.get(c.id) ?? { average: 0, count: 0 },
  }));
}

// ─── Public catalog ───

export interface CatalogQuery {
  page: number;
  limit: number;
  search?: string;
  category?: string;
  level?: string;
  subject?: string;
  language?: string;
  difficulty?: CourseDifficulty;
  price?: 'free' | 'paid';
  featured?: boolean;
  sort: 'newest' | 'popular' | 'price_asc' | 'price_desc' | 'title';
}

export async function catalog(q: CatalogQuery) {
  const where: Prisma.CourseWhereInput = {
    status: 'PUBLISHED',
    ...(q.search
      ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { subtitle: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }, { instructor: { name: { contains: q.search, mode: 'insensitive' } } }] }
      : {}),
    ...(q.category ? { categories: { some: { category: { OR: [{ slug: q.category }, { parent: { slug: q.category } }] } } } } : {}),
    ...(q.level ? { educationLevel: { slug: q.level } } : {}),
    ...(q.subject ? { subject: { slug: q.subject } } : {}),
    ...(q.language ? { language: { code: q.language } } : {}),
    ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    ...(q.price === 'free' ? { priceMinor: 0 } : q.price === 'paid' ? { priceMinor: { gt: 0 } } : {}),
    ...(q.featured ? { isFeatured: true } : {}),
  };
  const orderBy: Prisma.CourseOrderByWithRelationInput[] =
    q.sort === 'popular'
      ? [{ enrollments: { _count: 'desc' } }, { publishedAt: 'desc' }]
      : q.sort === 'price_asc'
        ? [{ priceMinor: 'asc' }, { title: 'asc' }]
        : q.sort === 'price_desc'
          ? [{ priceMinor: 'desc' }, { title: 'asc' }]
          : q.sort === 'title'
            ? [{ title: 'asc' }]
            : [{ publishedAt: 'desc' }, { id: 'asc' }];
  const [rows, total] = await Promise.all([db.course.findMany({ where, select: cardSelect, orderBy, ...paging(q) }), db.course.count({ where })]);
  return new Page(await toCards(rows), total, q.page, q.limit);
}

/** Public course page. Lesson content and non-preview videos are never included. */
export async function publicCourse(slug: string, viewer: AuthUser | null) {
  const course = await db.course.findUnique({
    where: { slug },
    include: {
      instructor: { select: { id: true, name: true, instructorProfile: { select: { headline: true, bio: true, expertise: true, website: true } } } },
      primaryCategory: { select: { id: true, name: true, slug: true } },
      categories: { select: { category: { select: { id: true, name: true, slug: true } } } },
      educationLevel: { select: { id: true, name: true, slug: true } },
      subject: { select: { id: true, name: true, slug: true } },
      language: { select: { code: true, name: true, nativeName: true } },
      prerequisites: { select: { prerequisite: { select: { id: true, title: true, slug: true } } } },
      sections: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          title: true,
          description: true,
          lessons: { orderBy: { position: 'asc' }, select: { id: true, title: true, type: true, durationMinutes: true, isFreePreview: true, isRequired: true } },
        },
      },
      _count: { select: { enrollments: true } },
    },
  });
  if (!course) throw notFound('Course');
  const isManager = viewer ? course.instructorId === viewer.id || (await can(viewer, 'courses.review')) : false;
  const enrollment = viewer ? await db.enrollment.findUnique({ where: { userId_courseId: { userId: viewer.id, courseId: course.id } } }) : null;
  if (course.status !== 'PUBLISHED' && !isManager && enrollment?.status !== 'ACTIVE') throw notFound('Course');

  const [ratings, reviews, pendingOrder] = await Promise.all([
    ratingsFor([course.id]),
    db.review.findMany({ where: { courseId: course.id, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, rating: true, body: true, createdAt: true, user: { select: { name: true } } } }),
    viewer ? db.order.findFirst({ where: { userId: viewer.id, status: 'PENDING', items: { some: { courseId: course.id } } }, select: { id: true } }) : null,
  ]);
  const lessons = course.sections.flatMap((s) => s.lessons);
  const { thumbnailAssetId, introVideoId, instructor, categories, prerequisites, _count, reviewNote: _note, ...rest } = course;
  return {
    ...rest,
    introVideoId,
    thumbnailUrl: courseThumbnail({ thumbnailAssetId, introVideoId }),
    instructor: { id: instructor.id, name: instructor.name, ...(instructor.instructorProfile ?? {}) },
    categories: categories.map((c) => c.category),
    prerequisites: prerequisites.map((p) => p.prerequisite),
    lessonCount: lessons.length,
    durationMinutes: lessons.reduce((sum, l) => sum + l.durationMinutes, 0),
    enrollmentCount: _count.enrollments,
    rating: ratings.get(course.id) ?? { average: 0, count: 0 },
    reviews: reviews.map((r) => ({ ...r, user: { name: r.user.name.split(' ')[0] } })),
    viewer: viewer
      ? {
          enrolled: enrollment?.status === 'ACTIVE',
          progressPercent: enrollment?.progressPercent ?? 0,
          completedAt: enrollment?.completedAt ?? null,
          pendingOrderId: pendingOrder?.id ?? null,
          canManage: isManager,
        }
      : null,
  };
}

/** Free-preview lesson content for visitors who are not enrolled. */
export async function previewLesson(slug: string, lessonId: string) {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, isFreePreview: true, course: { slug, status: 'PUBLISHED' } },
    select: { id: true, title: true, type: true, content: true, youtubeVideoId: true, durationMinutes: true },
  });
  if (!lesson || (lesson.type !== 'VIDEO' && lesson.type !== 'ARTICLE')) throw notFound('Preview lesson');
  return lesson;
}

// ─── Instructor authoring ───

const managementInclude = {
  instructor: { select: { id: true, name: true, email: true } },
  categories: { select: { categoryId: true } },
  prerequisites: { select: { prerequisite: { select: { id: true, title: true, slug: true } } } },
  thumbnail: { select: { id: true, fileName: true } },
  decisions: { orderBy: { createdAt: 'desc' }, take: 20, include: { actor: { select: { name: true } } } },
  sections: {
    orderBy: { position: 'asc' },
    include: {
      lessons: {
        orderBy: { position: 'asc' },
        include: {
          resources: { orderBy: { position: 'asc' }, include: { asset: { select: { id: true, fileName: true, sizeBytes: true, contentType: true } } } },
          quiz: { include: { _count: { select: { questions: true } } } },
          assignment: { select: { id: true, kind: true, maxPoints: true, passPoints: true, instructions: true } },
        },
      },
    },
  },
  _count: { select: { enrollments: true } },
} satisfies Prisma.CourseInclude;

export async function managedCourseDetail(user: AuthUser, courseId: string) {
  await managedCourse(user, courseId);
  const course = await db.course.findUniqueOrThrow({ where: { id: courseId }, include: managementInclude });
  return {
    ...course,
    categoryIds: course.categories.map((c) => c.categoryId),
    prerequisites: course.prerequisites.map((p) => p.prerequisite),
    thumbnailUrl: courseThumbnail(course),
    readiness: readinessIssues(course),
  };
}

export async function instructorCourses(user: AuthUser, q: { page: number; limit: number; status?: CourseStatus; search?: string }) {
  const where: Prisma.CourseWhereInput = {
    instructorId: user.id,
    ...(q.status ? { status: q.status } : {}),
    ...(q.search ? { title: { contains: q.search, mode: 'insensitive' } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.course.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      select: { id: true, slug: true, title: true, status: true, priceMinor: true, updatedAt: true, publishedAt: true, reviewNote: true, thumbnailAssetId: true, introVideoId: true, _count: { select: { enrollments: true, lessons: true, sections: true } } },
      ...paging(q),
    }),
    db.course.count({ where }),
  ]);
  return new Page(rows.map(({ thumbnailAssetId, introVideoId, ...c }) => ({ ...c, thumbnailUrl: courseThumbnail({ thumbnailAssetId, introVideoId }) })), total, q.page, q.limit);
}

export async function createCourse(user: AuthUser, input: { title: string }) {
  const slug = await uniqueSlug(input.title, async (s) => Boolean(await db.course.findUnique({ where: { slug: s } })));
  const course = await db.course.create({ data: { title: input.title, slug, description: '', instructorId: user.id } });
  await audit({ actorId: user.id, action: 'course.create', entityType: 'Course', entityId: course.id });
  return course;
}

export interface CourseUpdate {
  title?: string;
  subtitle?: string;
  description?: string;
  outcomes?: string[];
  requirements?: string[];
  audience?: string;
  difficulty?: CourseDifficulty;
  progression?: Progression;
  languageId?: string | null;
  primaryCategoryId?: string | null;
  categoryIds?: string[];
  subjectId?: string | null;
  educationLevelId?: string | null;
  priceMinor?: number;
  introVideoId?: string | null;
  certificateEnabled?: boolean;
  prerequisiteIds?: string[];
  thumbnailAssetId?: string | null;
}

export async function assertValidPrice(priceMinor: number) {
  if (priceMinor === 0) return;
  const [min, max] = await Promise.all([getSetting('commerce.minCoursePriceMinor'), getSetting('commerce.maxCoursePriceMinor')]);
  if (priceMinor < min || priceMinor > max) throw badRequest(`Paid courses must cost between ${min / 100} and ${max / 100} ETB`);
}

export async function updateCourse(user: AuthUser, courseId: string, input: CourseUpdate) {
  const course = await editableCourse(user, courseId);
  if (input.priceMinor !== undefined) await assertValidPrice(input.priceMinor);
  if (input.prerequisiteIds?.includes(courseId)) throw badRequest('A course cannot be its own prerequisite');
  if (input.prerequisiteIds?.length) {
    const found = await db.course.count({ where: { id: { in: input.prerequisiteIds }, status: 'PUBLISHED' } });
    if (found !== new Set(input.prerequisiteIds).size) throw badRequest('Prerequisites must be published courses');
  }
  if (input.thumbnailAssetId) {
    const asset = await db.mediaAsset.findUnique({ where: { id: input.thumbnailAssetId } });
    if (!asset || asset.status !== 'READY' || asset.purpose !== 'COURSE_THUMBNAIL' || asset.ownerId !== user.id) throw badRequest('Upload the cover image again');
  }
  const { categoryIds, prerequisiteIds, ...fields } = input;
  const primary = fields.primaryCategoryId === undefined ? course.primaryCategoryId : fields.primaryCategoryId;
  await db.$transaction(async (tx) => {
    if (input.title && input.title !== course.title && course.status === 'DRAFT' && !course.publishedAt) {
      const slug = await uniqueSlug(input.title, async (s) => s !== course.slug && Boolean(await tx.course.findUnique({ where: { slug: s } })));
      await tx.course.update({ where: { id: courseId }, data: { slug } });
    }
    await tx.course.update({ where: { id: courseId }, data: fields });
    if (categoryIds || fields.primaryCategoryId !== undefined) {
      const ids = new Set(categoryIds ?? (await tx.courseCategory.findMany({ where: { courseId } })).map((c) => c.categoryId));
      if (primary) ids.add(primary);
      await tx.courseCategory.deleteMany({ where: { courseId } });
      if (ids.size) await tx.courseCategory.createMany({ data: [...ids].map((categoryId) => ({ courseId, categoryId })) });
    }
    if (prerequisiteIds) {
      await tx.coursePrerequisite.deleteMany({ where: { courseId } });
      if (prerequisiteIds.length) await tx.coursePrerequisite.createMany({ data: [...new Set(prerequisiteIds)].map((prerequisiteId) => ({ courseId, prerequisiteId })) });
    }
  });
  return managedCourseDetail(user, courseId);
}

export async function deleteCourse(user: AuthUser, courseId: string) {
  const course = await editableCourse(user, courseId);
  if (course.publishedAt) throw invalidState('Courses that were published cannot be deleted. Ask an administrator to archive it.');
  const [enrollments, orders] = await Promise.all([db.enrollment.count({ where: { courseId } }), db.orderItem.count({ where: { courseId } })]);
  if (enrollments || orders) throw invalidState('This course has learners or orders and cannot be deleted');
  await db.course.delete({ where: { id: courseId } });
  await audit({ actorId: user.id, action: 'course.delete', entityType: 'Course', entityId: courseId, metadata: { title: course.title } });
}

type ManagedCourse = Prisma.CourseGetPayload<{ include: typeof managementInclude }>;

/** Requirements a course must satisfy before it can be submitted for review. */
export function readinessIssues(course: ManagedCourse) {
  const issues: { field: string; message: string }[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });
  if (course.title.trim().length < 5) add('title', 'Add a descriptive title');
  if (course.description.trim().length < 100) add('description', 'Write a course description of at least 100 characters');
  if (course.outcomes.length < 2) add('outcomes', 'List at least two learning outcomes');
  if (!course.primaryCategoryId) add('classification', 'Choose an education category');
  if (!course.languageId) add('classification', 'Choose the teaching language');
  if (!course.sections.length) add('curriculum', 'Add at least one section');
  const lessons = course.sections.flatMap((s) => s.lessons);
  if (!lessons.length) add('curriculum', 'Add at least one lesson');
  for (const s of course.sections) if (!s.lessons.length) add('curriculum', `Section "${s.title}" has no lessons`);
  for (const l of lessons) {
    if (l.type === 'VIDEO' && !l.youtubeVideoId) add('curriculum', `Lesson "${l.title}" needs a YouTube video`);
    if (l.type === 'ARTICLE' && l.content.trim().length < 50) add('curriculum', `Lesson "${l.title}" needs written content`);
    if (l.type === 'QUIZ' && !l.quiz?._count.questions) add('assessments', `Quiz "${l.title}" needs questions`);
    if (l.type === 'ASSIGNMENT' && (!l.assignment || l.assignment.instructions.trim().length < 20)) add('assessments', `Assignment "${l.title}" needs instructions`);
  }
  return issues;
}

async function recordDecision(courseId: string, actorId: string, action: ReviewAction, note?: string | null) {
  await db.courseReviewDecision.create({ data: { courseId, actorId, action, note: note ?? null } });
  await audit({ actorId, action: `course.${action.toLowerCase()}`, entityType: 'Course', entityId: courseId, metadata: { note: note ?? null } });
}

/** Moves a course between states only if it is still in the expected state (safe under concurrency). */
async function transition(courseId: string, from: CourseStatus[], data: Prisma.CourseUpdateManyMutationInput, message: string) {
  const result = await db.course.updateMany({ where: { id: courseId, status: { in: from } }, data });
  if (result.count !== 1) throw invalidState(message);
}

export async function submitForReview(user: AuthUser, courseId: string, note?: string) {
  await editableCourse(user, courseId);
  const detail = await managedCourseDetail(user, courseId);
  if (detail.readiness.length) throw new AppError(409, 'INVALID_STATE', 'The course is not ready for review yet', detail.readiness);
  if (detail.priceMinor > 0) await assertValidPrice(detail.priceMinor);
  await transition(courseId, ['DRAFT', 'CHANGES_REQUIRED'], { status: 'PENDING_REVIEW', submittedAt: new Date() }, 'The course status changed. Refresh and try again.');
  await recordDecision(courseId, user.id, 'SUBMITTED', note);
  const reviewers = await db.userRole.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, user: { status: 'ACTIVE' } }, select: { userId: true } });
  await notifyMany([...new Set(reviewers.map((r) => r.userId))], { type: 'COURSE_SUBMITTED', title: `Course submitted for review: ${detail.title}`, link: `/admin/courses/${courseId}` });
  return { status: 'PENDING_REVIEW' as const };
}

export async function withdrawSubmission(user: AuthUser, courseId: string) {
  await managedCourse(user, courseId);
  await transition(courseId, ['PENDING_REVIEW'], { status: 'DRAFT' }, 'Only courses awaiting review can be withdrawn');
  await recordDecision(courseId, user.id, 'WITHDRAWN');
  return { status: 'DRAFT' as const };
}

export async function startRevision(user: AuthUser, courseId: string) {
  await managedCourse(user, courseId);
  await transition(courseId, ['PUBLISHED'], { status: 'DRAFT' }, 'Only published courses can be revised');
  await recordDecision(courseId, user.id, 'REVISION_STARTED', 'Course hidden from the catalogue while it is revised. Enrolled learners keep access.');
  return { status: 'DRAFT' as const };
}

// ─── Review & publishing (administration) ───

export async function adminCourses(q: { page: number; limit: number; status?: CourseStatus; search?: string }) {
  const where: Prisma.CourseWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { instructor: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
  };
  const [items, total] = await Promise.all([
    db.course.findMany({
      where,
      orderBy: q.status === 'PENDING_REVIEW' ? { submittedAt: 'asc' } : { updatedAt: 'desc' },
      select: { id: true, slug: true, title: true, status: true, priceMinor: true, isFeatured: true, submittedAt: true, publishedAt: true, updatedAt: true, instructor: { select: { id: true, name: true } }, primaryCategory: { select: { name: true } }, _count: { select: { enrollments: true, lessons: true } } },
      ...paging(q),
    }),
    db.course.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function reviewDecision(user: AuthUser, courseId: string, decision: 'APPROVE' | 'REQUEST_CHANGES', note?: string) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound('Course');
  if (decision === 'REQUEST_CHANGES' && !note) throw badRequest('Explain what the instructor needs to change');
  if (decision === 'APPROVE') {
    await transition(courseId, ['PENDING_REVIEW'], { status: 'PUBLISHED', publishedAt: course.publishedAt ?? new Date(), reviewNote: note ?? null }, 'Only courses awaiting review can be approved');
    await recordDecision(courseId, user.id, 'APPROVED', note);
    await notify(course.instructorId, { type: 'COURSE_PUBLISHED', title: `“${course.title}” is now published`, body: note ?? 'Learners can now find and enroll in your course.', link: `/instructor/courses/${courseId}`, email: true });
    if (course.publishedAt) {
      const learners = await db.enrollment.findMany({ where: { courseId, status: 'ACTIVE' }, select: { userId: true } });
      await notifyMany(learners.map((l) => l.userId), { type: 'COURSE_UPDATED', title: `“${course.title}” has been updated`, link: `/learn/${course.slug}` });
    }
  } else {
    await transition(courseId, ['PENDING_REVIEW'], { status: 'CHANGES_REQUIRED', reviewNote: note }, 'Only courses awaiting review can be returned');
    await recordDecision(courseId, user.id, 'CHANGES_REQUESTED', note);
    await notify(course.instructorId, { type: 'COURSE_CHANGES_REQUESTED', title: `Changes requested for “${course.title}”`, body: note, link: `/instructor/courses/${courseId}`, email: true });
  }
  return db.course.findUniqueOrThrow({ where: { id: courseId }, select: { id: true, status: true, publishedAt: true } });
}

export async function archiveCourse(user: AuthUser, courseId: string, note: string) {
  await transition(courseId, ['PUBLISHED', 'DRAFT', 'CHANGES_REQUIRED', 'PENDING_REVIEW'], { status: 'ARCHIVED', archivedAt: new Date(), isFeatured: false }, 'This course is already archived');
  await recordDecision(courseId, user.id, 'ARCHIVED', note);
  const course = await db.course.findUniqueOrThrow({ where: { id: courseId } });
  await notify(course.instructorId, { type: 'COURSE_ARCHIVED', title: `“${course.title}” was archived`, body: note, link: `/instructor/courses/${courseId}` });
  return { status: 'ARCHIVED' as const };
}

export async function restoreCourse(user: AuthUser, courseId: string) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound('Course');
  const target: CourseStatus = course.publishedAt ? 'PUBLISHED' : 'DRAFT';
  await transition(courseId, ['ARCHIVED'], { status: target, archivedAt: null }, 'Only archived courses can be restored');
  await recordDecision(courseId, user.id, 'RESTORED');
  return { status: target };
}

export async function overridePrice(user: AuthUser, courseId: string, priceMinor: number, note: string) {
  await assertValidPrice(priceMinor);
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound('Course');
  await db.course.update({ where: { id: courseId }, data: { priceMinor } });
  await audit({ actorId: user.id, action: 'course.price_override', entityType: 'Course', entityId: courseId, metadata: { from: course.priceMinor, to: priceMinor, note } });
  return { id: courseId, priceMinor };
}

export async function setFeatured(user: AuthUser, courseId: string, isFeatured: boolean) {
  const result = await db.course.updateMany({ where: { id: courseId, status: isFeatured ? 'PUBLISHED' : undefined }, data: { isFeatured } });
  if (!result.count) throw invalidState('Only published courses can be featured');
  await audit({ actorId: user.id, action: isFeatured ? 'course.feature' : 'course.unfeature', entityType: 'Course', entityId: courseId });
  return { id: courseId, isFeatured };
}

/** Published courses suitable for selectors (prerequisites, learning paths). */
export async function courseOptions(search?: string) {
  return db.course.findMany({
    where: { status: 'PUBLISHED', ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}) },
    select: { id: true, title: true, slug: true, priceMinor: true, instructor: { select: { name: true } } },
    orderBy: { title: 'asc' },
    take: 25,
  });
}
