import { db } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { notify } from '../engagement/notifications.service.js';
import { issueCertificate } from '../certificates/certificates.service.js';

/** Recalculates stored progress for every enrollment in a course (after curriculum changes) in one statement. */
export async function refreshCourseProgress(courseId: string) {
  const total = await db.lesson.count({ where: { courseId, isRequired: true } });
  await db.$executeRaw`
    UPDATE "Enrollment" e
    SET "completedLessons" = d.done,
        "progressPercent" = CASE WHEN ${total}::int = 0 THEN 0 ELSE LEAST(100, FLOOR(d.done * 100.0 / ${total}::int))::int END
    FROM (
      SELECT en.id,
             (SELECT count(*)::int FROM "LessonProgress" lp JOIN "Lesson" l ON l.id = lp."lessonId"
              WHERE lp."enrollmentId" = en.id AND l."isRequired" AND lp."completedAt" IS NOT NULL) AS done
      FROM "Enrollment" en WHERE en."courseId" = ${courseId}::uuid
    ) d
    WHERE e.id = d.id`;
}

async function refreshEnrollmentProgress(enrollmentId: string, courseId: string) {
  const [total, done] = await Promise.all([
    db.lesson.count({ where: { courseId, isRequired: true } }),
    db.lessonProgress.count({ where: { enrollmentId, completedAt: { not: null }, lesson: { isRequired: true } } }),
  ]);
  return db.enrollment.update({ where: { id: enrollmentId }, data: { completedLessons: done, progressPercent: total ? Math.min(100, Math.floor((done / total) * 100)) : 0 } });
}

/** What a learner still has to do to complete a course. Used for progress display and certificate eligibility. */
export async function completionStatus(enrollmentId: string) {
  const enrollment = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { courseId: true } });
  const lessons = await db.lesson.findMany({
    where: { courseId: enrollment.courseId, isRequired: true },
    select: { id: true, title: true, type: true, quiz: { select: { id: true } }, assignment: { select: { id: true } } },
  });
  const [progress, passedAttempts, submissions] = await Promise.all([
    db.lessonProgress.findMany({ where: { enrollmentId, completedAt: { not: null } }, select: { lessonId: true } }),
    db.quizAttempt.findMany({ where: { enrollmentId, passed: true }, select: { quizId: true }, distinct: ['quizId'] }),
    db.submission.findMany({ where: { enrollmentId }, select: { assignmentId: true, status: true, passed: true } }),
  ]);
  const completed = new Set(progress.map((p) => p.lessonId));
  const passedQuizzes = new Set(passedAttempts.map((a) => a.quizId));
  const bySubmission = new Map(submissions.map((s) => [s.assignmentId, s]));
  const quizzes = lessons.filter((l) => l.quiz);
  const assignments = lessons.filter((l) => l.assignment);
  const remainingLessons = lessons.filter((l) => !completed.has(l.id) && l.type !== 'QUIZ' && l.type !== 'ASSIGNMENT');
  const pendingQuizzes = quizzes.filter((l) => !passedQuizzes.has(l.quiz!.id));
  const pendingAssignments = assignments.filter((l) => {
    const s = bySubmission.get(l.assignment!.id);
    return !(s?.status === 'GRADED' && s.passed);
  });
  const awaitingGrade = assignments.filter((l) => bySubmission.get(l.assignment!.id)?.status === 'SUBMITTED').length;
  return {
    lessons: { required: lessons.length, completed: lessons.filter((l) => completed.has(l.id)).length, remaining: remainingLessons.map((l) => ({ id: l.id, title: l.title })) },
    quizzes: { required: quizzes.length, passed: quizzes.length - pendingQuizzes.length, pending: pendingQuizzes.map((l) => ({ lessonId: l.id, title: l.title })) },
    assignments: { required: assignments.length, passed: assignments.length - pendingAssignments.length, awaitingGrade, pending: pendingAssignments.map((l) => ({ lessonId: l.id, title: l.title })) },
    complete: lessons.length > 0 && remainingLessons.length === 0 && pendingQuizzes.length === 0 && pendingAssignments.length === 0,
  };
}

/** Marks the course complete (once) when every requirement is met and issues the certificate if enabled. */
export async function evaluateCompletion(enrollmentId: string) {
  const status = await completionStatus(enrollmentId);
  if (!status.complete) return status;
  const marked = await db.enrollment.updateMany({ where: { id: enrollmentId, completedAt: null }, data: { completedAt: new Date(), progressPercent: 100 } });
  if (marked.count === 1) {
    const e = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId }, include: { course: { select: { title: true, slug: true, certificateEnabled: true } } } });
    await notify(e.userId, { type: 'COURSE_COMPLETED', title: `You completed “${e.course.title}”`, body: e.course.certificateEnabled ? 'Your certificate is ready to download.' : 'Congratulations on finishing the course.', link: e.course.certificateEnabled ? '/learning/certificates' : `/learn/${e.course.slug}`, email: true });
    if (e.course.certificateEnabled) {
      await issueCertificate(enrollmentId).catch((err: unknown) => logger.error({ err, enrollmentId }, 'Automatic certificate issuance failed'));
    }
  }
  return status;
}

/** Idempotently records a completed lesson and updates the learner's course progress. */
export async function recordLessonCompletion(enrollmentId: string, lessonId: string, courseId: string) {
  await db.lessonProgress.upsert({
    where: { enrollmentId_lessonId: { enrollmentId, lessonId } },
    create: { enrollmentId, lessonId, completedAt: new Date() },
    update: {},
  });
  await db.lessonProgress.updateMany({ where: { enrollmentId, lessonId, completedAt: null }, data: { completedAt: new Date() } });
  const enrollment = await refreshEnrollmentProgress(enrollmentId, courseId);
  await evaluateCompletion(enrollmentId);
  return enrollment;
}
