import type { Enrollment } from '@prisma/client';
import { db } from '../../config/db.js';
import { type AuthUser, can } from '../../common/auth.js';
import { badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { storage } from '../../integrations/storage.js';
import { completionStatus, recordLessonCompletion } from './progress.service.js';

interface Access {
  courseId: string;
  enrollment: Enrollment | null;
  /** Instructors and reviewers can open the player in preview mode without an enrollment. */
  preview: boolean;
}

export async function courseAccess(user: AuthUser, courseId: string, instructorId: string): Promise<Access> {
  const enrollment = await db.enrollment.findUnique({ where: { userId_courseId: { userId: user.id, courseId } } });
  if (enrollment?.status === 'ACTIVE') return { courseId, enrollment, preview: false };
  if (instructorId === user.id || (await can(user, 'courses.review'))) return { courseId, enrollment: null, preview: true };
  throw forbidden(enrollment?.status === 'REVOKED' ? 'Your access to this course has ended' : 'Enroll in this course to access its lessons');
}

async function orderedLessons(courseId: string) {
  const sections = await db.section.findMany({
    where: { courseId },
    orderBy: { position: 'asc' },
    select: { id: true, title: true, description: true, lessons: { orderBy: { position: 'asc' }, select: { id: true, title: true, type: true, durationMinutes: true, isRequired: true, isFreePreview: true } } },
  });
  return { sections, lessons: sections.flatMap((s) => s.lessons) };
}

/** In sequential courses a lesson unlocks once every earlier required lesson is complete. */
function lockedSet(lessons: { id: string; isRequired: boolean }[], completed: Set<string>, sequential: boolean) {
  const locked = new Set<string>();
  if (!sequential) return locked;
  let blocked = false;
  for (const l of lessons) {
    if (blocked) locked.add(l.id);
    if (l.isRequired && !completed.has(l.id)) blocked = true;
  }
  return locked;
}

export async function player(user: AuthUser, slug: string) {
  const course = await db.course.findUnique({
    where: { slug },
    select: { id: true, slug: true, title: true, status: true, progression: true, certificateEnabled: true, instructorId: true, instructor: { select: { name: true } } },
  });
  if (!course) throw notFound('Course');
  const access = await courseAccess(user, course.id, course.instructorId);
  const { sections, lessons } = await orderedLessons(course.id);
  const progress = access.enrollment ? await db.lessonProgress.findMany({ where: { enrollmentId: access.enrollment.id }, select: { lessonId: true, completedAt: true } }) : [];
  const completed = new Set(progress.filter((p) => p.completedAt).map((p) => p.lessonId));
  const locked = access.preview ? new Set<string>() : lockedSet(lessons, completed, course.progression === 'SEQUENTIAL');
  const e = access.enrollment;
  const certificate = e ? await db.certificate.findUnique({ where: { enrollmentId: e.id }, select: { id: true, verificationCode: true, revokedAt: true } }) : null;
  const firstOpen = lessons.find((l) => !completed.has(l.id) && !locked.has(l.id)) ?? lessons[0];
  return {
    mode: access.preview ? ('preview' as const) : ('learner' as const),
    course: { id: course.id, slug: course.slug, title: course.title, status: course.status, progression: course.progression, certificateEnabled: course.certificateEnabled, instructorName: course.instructor.name },
    enrollment: e ? { id: e.id, progressPercent: e.progressPercent, completedAt: e.completedAt, resumeLessonId: e.resumeLessonId, resumePositionSeconds: e.resumePositionSeconds } : null,
    resumeLessonId: e?.resumeLessonId && lessons.some((l) => l.id === e.resumeLessonId) ? e.resumeLessonId : (firstOpen?.id ?? null),
    sections: sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => ({ ...l, completed: completed.has(l.id), locked: locked.has(l.id) })) })),
    completion: e ? await completionStatus(e.id) : null,
    certificate,
  };
}

async function loadLesson(user: AuthUser, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { course: { select: { id: true, slug: true, instructorId: true, progression: true } } } });
  if (!lesson) throw notFound('Lesson');
  const access = await courseAccess(user, lesson.courseId, lesson.course.instructorId);
  return { lesson, access };
}

async function assertUnlocked(access: Access, lessonId: string, progression: string) {
  if (access.preview || progression !== 'SEQUENTIAL' || !access.enrollment) return;
  const { lessons } = await orderedLessons(access.courseId);
  const progress = await db.lessonProgress.findMany({ where: { enrollmentId: access.enrollment.id, completedAt: { not: null } }, select: { lessonId: true } });
  if (lockedSet(lessons, new Set(progress.map((p) => p.lessonId)), true).has(lessonId)) throw invalidState('Complete the earlier required lessons first');
}

export async function lessonContent(user: AuthUser, lessonId: string) {
  const { lesson, access } = await loadLesson(user, lessonId);
  await assertUnlocked(access, lessonId, lesson.course.progression);
  const e = access.enrollment;
  const [resources, progress, quiz, assignment, ordered] = await Promise.all([
    db.lessonResource.findMany({ where: { lessonId }, orderBy: { position: 'asc' }, select: { id: true, title: true, kind: true, url: true, asset: { select: { fileName: true, sizeBytes: true, contentType: true } } } }),
    e ? db.lessonProgress.findUnique({ where: { enrollmentId_lessonId: { enrollmentId: e.id, lessonId } } }) : null,
    lesson.type === 'QUIZ' ? db.quiz.findUnique({ where: { lessonId }, include: { questions: { select: { points: true } } } }) : null,
    lesson.type === 'ASSIGNMENT' ? db.assignment.findUnique({ where: { lessonId } }) : null,
    orderedLessons(lesson.courseId),
  ]);
  const index = ordered.lessons.findIndex((l) => l.id === lessonId);
  if (e) {
    await db.enrollment.update({ where: { id: e.id }, data: { lastAccessedAt: new Date(), ...(e.resumeLessonId !== lessonId ? { resumeLessonId: lessonId, resumePositionSeconds: progress?.positionSeconds ?? 0 } : {}) } });
  }
  const attempts = quiz && e ? await db.quizAttempt.findMany({ where: { quizId: quiz.id, enrollmentId: e.id }, orderBy: { attemptNumber: 'desc' }, select: { id: true, attemptNumber: true, status: true, scorePercent: true, passed: true, startedAt: true, submittedAt: true, expiresAt: true } }) : [];
  const submission = assignment && e
    ? await db.submission.findUnique({ where: { assignmentId_enrollmentId: { assignmentId: assignment.id, enrollmentId: e.id } }, include: { files: { include: { asset: { select: { id: true, fileName: true, sizeBytes: true } } } }, gradedBy: { select: { name: true } } } })
    : null;
  return {
    lesson: { id: lesson.id, title: lesson.title, type: lesson.type, content: lesson.content, youtubeVideoId: lesson.youtubeVideoId, videoTitle: lesson.videoTitle, durationMinutes: lesson.durationMinutes, isRequired: lesson.isRequired },
    resources,
    progress: { positionSeconds: progress?.positionSeconds ?? 0, completedAt: progress?.completedAt ?? null },
    quiz: quiz
      ? { id: quiz.id, instructions: quiz.instructions, passPercent: quiz.passPercent, maxAttempts: quiz.maxAttempts, timeLimitMinutes: quiz.timeLimitMinutes, questionCount: quiz.questions.length, totalPoints: quiz.questions.reduce((s, q) => s + q.points, 0), attempts }
      : null,
    assignment: assignment ? { ...assignment, submission } : null,
    previousLessonId: index > 0 ? ordered.lessons[index - 1].id : null,
    nextLessonId: index >= 0 && index < ordered.lessons.length - 1 ? ordered.lessons[index + 1].id : null,
    mode: access.preview ? 'preview' : 'learner',
  };
}

/**
 * How far into a video a learner must be before it counts as watched: 80% of its length, but never
 * closer than one minute to the end, because stored lengths are whole (rounded) minutes.
 */
export function requiredWatchSeconds(totalSeconds: number) {
  return Math.max(0, Math.min(Math.floor(totalSeconds * 0.8), totalSeconds - 60));
}

/**
 * Manual completion applies to video and article lessons; quizzes and assignments complete through their own workflows.
 * A video with a known length completes only once the learner has watched most of it.
 */
export async function completeLesson(user: AuthUser, lessonId: string, playback: { positionSeconds?: number; durationSeconds?: number } = {}) {
  const { lesson, access } = await loadLesson(user, lessonId);
  if (!access.enrollment) throw invalidState('Progress is not recorded in preview mode');
  if (lesson.type === 'QUIZ' || lesson.type === 'ASSIGNMENT') throw badRequest('This lesson is completed by passing its quiz or submitting its assignment');
  await assertUnlocked(access, lessonId, lesson.course.progression);
  if (lesson.type === 'VIDEO' && lesson.youtubeVideoId && lesson.durationMinutes > 0) {
    const progress = await db.lessonProgress.findUnique({ where: { enrollmentId_lessonId: { enrollmentId: access.enrollment.id, lessonId } } });
    const watched = Math.max(progress?.positionSeconds ?? 0, playback.positionSeconds ?? 0);
    // The player reports the real length; it wins when an instructor entered a longer duration by hand.
    const total = Math.min(lesson.durationMinutes * 60, playback.durationSeconds || Infinity);
    if (!progress?.completedAt && watched < requiredWatchSeconds(total)) {
      throw invalidState('Watch the video to the end to complete this lesson');
    }
  }
  const enrollment = await recordLessonCompletion(access.enrollment.id, lessonId, lesson.courseId);
  return { lessonId, progressPercent: enrollment.progressPercent, completedLessons: enrollment.completedLessons, completion: await completionStatus(access.enrollment.id) };
}

/** Saves the video position for resuming. Clients call this every 30 seconds at most, and on pause or leave. */
export async function savePosition(user: AuthUser, lessonId: string, positionSeconds: number) {
  const { lesson, access } = await loadLesson(user, lessonId);
  if (!access.enrollment) return;
  const enrollmentId = access.enrollment.id;
  await db.$transaction([
    db.lessonProgress.upsert({ where: { enrollmentId_lessonId: { enrollmentId, lessonId } }, create: { enrollmentId, lessonId, positionSeconds }, update: { positionSeconds } }),
    db.enrollment.update({ where: { id: enrollmentId }, data: { resumeLessonId: lesson.id, resumePositionSeconds: positionSeconds, lastAccessedAt: new Date() } }),
  ]);
}

export async function resourceDownload(user: AuthUser, resourceId: string) {
  const resource = await db.lessonResource.findUnique({ where: { id: resourceId }, include: { asset: true, lesson: { include: { course: { select: { instructorId: true, progression: true } } } } } });
  if (!resource) throw notFound('Resource');
  const access = await courseAccess(user, resource.lesson.courseId, resource.lesson.course.instructorId);
  await assertUnlocked(access, resource.lessonId, resource.lesson.course.progression);
  if (resource.kind === 'LINK') return { url: resource.url! };
  const asset = resource.asset!;
  return { url: await storage.downloadUrl(asset.storageKey, asset.fileName, asset.contentType) };
}
