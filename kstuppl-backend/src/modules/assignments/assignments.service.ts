import type { AssignmentKind, Prisma, SubmissionStatus } from '@prisma/client';
import { db, lockKey } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { type AuthUser, can } from '../../common/auth.js';
import { badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { storage } from '../../integrations/storage.js';
import { editableLesson, managedCourse } from '../courses/course-access.js';
import { courseAccess } from '../learning/learning.service.js';
import { evaluateCompletion, recordLessonCompletion } from '../learning/progress.service.js';
import { notify } from '../engagement/notifications.service.js';

// ─── Authoring ───

export async function assignmentForAuthoring(user: AuthUser, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, select: { courseId: true } });
  if (!lesson) throw notFound('Lesson');
  await managedCourse(user, lesson.courseId);
  const assignment = await db.assignment.findUnique({ where: { lessonId }, include: { _count: { select: { submissions: true } } } });
  if (!assignment) throw notFound('Assignment');
  return assignment;
}

export async function updateAssignment(user: AuthUser, assignmentId: string, input: { kind?: AssignmentKind; instructions?: string; rubric?: string; maxPoints?: number; passPoints?: number; allowText?: boolean; allowFiles?: boolean }) {
  const assignment = await db.assignment.findUnique({ where: { id: assignmentId } });
  if (!assignment) throw notFound('Assignment');
  await editableLesson(user, assignment.lessonId);
  const next = { ...assignment, ...input };
  if (next.passPoints > next.maxPoints) throw badRequest('The passing score cannot exceed the maximum score');
  if (!next.allowText && !next.allowFiles) throw badRequest('Allow a written answer, file uploads, or both');
  return db.assignment.update({ where: { id: assignmentId }, data: input });
}

// ─── Learner submissions ───

export async function submit(user: AuthUser, assignmentId: string, input: { body: string; fileAssetIds: string[] }) {
  const assignment = await db.assignment.findUnique({ where: { id: assignmentId }, include: { lesson: { include: { course: { select: { id: true, title: true, instructorId: true } } } } } });
  if (!assignment) throw notFound('Assignment');
  const access = await courseAccess(user, assignment.lesson.courseId, assignment.lesson.course.instructorId);
  if (!access.enrollment) throw invalidState('Only enrolled learners can submit work');
  const body = input.body.trim();
  if (!assignment.allowText && body) throw badRequest('This assignment accepts file uploads only');
  if (!assignment.allowFiles && input.fileAssetIds.length) throw badRequest('This assignment accepts a written answer only');
  if (!body && !input.fileAssetIds.length) throw badRequest('Write an answer or attach at least one file');
  if (input.fileAssetIds.length) {
    const assets = await db.mediaAsset.findMany({ where: { id: { in: input.fileAssetIds } }, include: { submissionFile: true } });
    const valid = assets.filter((a) => a.ownerId === user.id && a.purpose === 'SUBMISSION_ATTACHMENT' && a.status === 'READY');
    if (valid.length !== new Set(input.fileAssetIds).size) throw badRequest('One or more attachments are missing. Upload them again.');
  }
  const enrollmentId = access.enrollment.id;
  const submission = await db.$transaction(async (tx) => {
    await lockKey(tx, 'submission', assignmentId, enrollmentId);
    const existing = await tx.submission.findUnique({ where: { assignmentId_enrollmentId: { assignmentId, enrollmentId } }, include: { files: true } });
    if (existing?.status === 'GRADED' && existing.passed) throw invalidState('This work has been graded and passed. It can no longer be changed.');
    const otherOwner = input.fileAssetIds.length
      ? await tx.submissionFile.findFirst({ where: { assetId: { in: input.fileAssetIds }, ...(existing ? { submissionId: { not: existing.id } } : {}) } })
      : null;
    if (otherOwner) throw badRequest('An attachment is already used in another submission');
    const resubmission = existing && existing.status !== 'SUBMITTED';
    const record = existing
      ? await tx.submission.update({
          where: { id: existing.id },
          data: { body, status: 'SUBMITTED', submittedAt: new Date(), ...(resubmission ? { revision: existing.revision + 1, points: null, passed: null, gradedAt: null, gradedById: null } : {}) },
        })
      : await tx.submission.create({ data: { assignmentId, enrollmentId, body } });
    await tx.submissionFile.deleteMany({ where: { submissionId: record.id } });
    if (input.fileAssetIds.length) await tx.submissionFile.createMany({ data: [...new Set(input.fileAssetIds)].map((assetId) => ({ submissionId: record.id, assetId })) });
    return record;
  });
  await recordLessonCompletion(enrollmentId, assignment.lessonId, assignment.lesson.courseId);
  await notify(assignment.lesson.course.instructorId, { type: 'SUBMISSION_RECEIVED', title: `New submission: ${assignment.lesson.title}`, body: `${user.name} submitted work in “${assignment.lesson.course.title}”.`, link: `/instructor/submissions/${submission.id}` });
  return submission;
}

export async function mySubmissions(userId: string) {
  return db.submission.findMany({
    where: { enrollment: { userId } },
    orderBy: { submittedAt: 'desc' },
    take: 100,
    select: { id: true, status: true, revision: true, points: true, passed: true, feedback: true, submittedAt: true, gradedAt: true, assignment: { select: { maxPoints: true, passPoints: true, kind: true, lesson: { select: { id: true, title: true, course: { select: { title: true, slug: true } } } } } } },
  });
}

// ─── Review and grading ───

async function submissionForReviewer(user: AuthUser, submissionId: string) {
  const submission = await db.submission.findUnique({
    where: { id: submissionId },
    include: {
      assignment: { include: { lesson: { select: { id: true, title: true, course: { select: { id: true, title: true, instructorId: true } } } } } },
      enrollment: { select: { id: true, user: { select: { id: true, name: true, email: true, phone: true } } } },
      files: { include: { asset: { select: { id: true, fileName: true, sizeBytes: true, contentType: true } } } },
      gradedBy: { select: { name: true } },
    },
  });
  if (!submission) throw notFound('Submission');
  if (submission.assignment.lesson.course.instructorId !== user.id && !(await can(user, 'courses.review'))) throw forbidden();
  return submission;
}

export const getSubmission = submissionForReviewer;

export async function reviewQueue(user: AuthUser, q: { page: number; limit: number; status?: SubmissionStatus; courseId?: string }) {
  const reviewer = await can(user, 'courses.review');
  const where: Prisma.SubmissionWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    assignment: { lesson: { course: { ...(reviewer ? {} : { instructorId: user.id }), ...(q.courseId ? { id: q.courseId } : {}) } } },
  };
  const [items, total] = await Promise.all([
    db.submission.findMany({
      where,
      orderBy: { submittedAt: q.status === 'SUBMITTED' ? 'asc' : 'desc' },
      select: { id: true, status: true, revision: true, points: true, passed: true, submittedAt: true, gradedAt: true, enrollment: { select: { user: { select: { name: true, email: true, phone: true } } } }, assignment: { select: { maxPoints: true, kind: true, lesson: { select: { title: true, course: { select: { id: true, title: true } } } } } } },
      ...paging(q),
    }),
    db.submission.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function grade(user: AuthUser, submissionId: string, input: { decision: 'GRADE' | 'REQUEST_REVISION'; points?: number; feedback: string }) {
  const submission = await submissionForReviewer(user, submissionId);
  if (submission.status !== 'SUBMITTED') throw invalidState('Only submissions awaiting review can be graded');
  const { assignment } = submission;
  if (input.decision === 'GRADE') {
    if (input.points === undefined) throw badRequest('Enter a score');
    if (input.points > assignment.maxPoints) throw badRequest(`The score cannot exceed ${assignment.maxPoints}`);
  }
  const data: Prisma.SubmissionUncheckedUpdateManyInput =
    input.decision === 'GRADE'
      ? { status: 'GRADED', points: input.points, passed: input.points! >= assignment.passPoints, feedback: input.feedback, gradedAt: new Date(), gradedById: user.id }
      : { status: 'REVISION_REQUESTED', points: null, passed: null, feedback: input.feedback, gradedAt: new Date(), gradedById: user.id };
  const updated = await db.submission.updateMany({ where: { id: submissionId, status: 'SUBMITTED' }, data });
  if (updated.count !== 1) throw invalidState('This submission changed while you were reviewing it. Reload and try again.');
  await audit({ actorId: user.id, action: `submission.${input.decision.toLowerCase()}`, entityType: 'Submission', entityId: submissionId, metadata: { points: input.points ?? null } });
  const passed = input.decision === 'GRADE' && (input.points ?? 0) >= assignment.passPoints;
  await notify(submission.enrollment.user.id, {
    type: 'SUBMISSION_REVIEWED',
    title: input.decision === 'GRADE' ? `Your work on “${assignment.lesson.title}” was graded` : `Revision requested: ${assignment.lesson.title}`,
    body: input.decision === 'GRADE' ? `Score ${input.points}/${assignment.maxPoints} — ${passed ? 'passed' : 'not yet passed; you may resubmit'}.` : input.feedback,
    link: `/learning/assignments`,
    email: true,
  });
  if (passed) await evaluateCompletion(submission.enrollment.id);
  return submissionForReviewer(user, submissionId);
}

/** Download link for an attachment: available to the submitting learner, the course instructor and reviewers. */
export async function attachmentDownload(user: AuthUser, assetId: string) {
  const file = await db.submissionFile.findUnique({
    where: { assetId },
    include: { asset: true, submission: { select: { enrollment: { select: { userId: true } }, assignment: { select: { lesson: { select: { course: { select: { instructorId: true } } } } } } } } },
  });
  if (!file) throw notFound('File');
  const allowed = file.submission.enrollment.userId === user.id || file.submission.assignment.lesson.course.instructorId === user.id || (await can(user, 'courses.review'));
  if (!allowed) throw forbidden();
  return { url: await storage.downloadUrl(file.asset.storageKey, file.asset.fileName, file.asset.contentType) };
}
