import type { LessonType } from '@prisma/client';
import { db, type Tx } from '../../config/db.js';
import { type AuthUser } from '../../common/auth.js';
import { badRequest, invalidState, notFound } from '../../common/errors.js';
import { checkVideo } from '../../integrations/youtube.js';
import { editableCourse, editableLesson, editableSection } from '../courses/course-access.js';
import { refreshCourseProgress } from '../learning/progress.service.js';

/** Rewrites positions in two phases so the (parent, position) unique constraint never collides. */
async function applyOrder(tx: Tx, table: 'section' | 'lesson', ids: string[]) {
  for (const [i, id] of ids.entries()) {
    if (table === 'section') await tx.section.update({ where: { id }, data: { position: -(i + 1) } });
    else await tx.lesson.update({ where: { id }, data: { position: -(i + 1) } });
  }
  for (const [i, id] of ids.entries()) {
    if (table === 'section') await tx.section.update({ where: { id }, data: { position: i } });
    else await tx.lesson.update({ where: { id }, data: { position: i } });
  }
}

function assertSamePermutation(current: string[], requested: string[]) {
  if (current.length !== requested.length || new Set(requested).size !== requested.length || !requested.every((id) => current.includes(id))) {
    throw badRequest('The new order must contain every item exactly once');
  }
}

// ─── Sections ───

export async function createSection(user: AuthUser, courseId: string, input: { title: string; description?: string }) {
  await editableCourse(user, courseId);
  return db.$transaction(async (tx) => {
    const last = await tx.section.findFirst({ where: { courseId }, orderBy: { position: 'desc' }, select: { position: true } });
    return tx.section.create({ data: { courseId, title: input.title, description: input.description ?? '', position: (last?.position ?? -1) + 1 } });
  });
}

export async function updateSection(user: AuthUser, sectionId: string, input: { title?: string; description?: string }) {
  await editableSection(user, sectionId);
  return db.section.update({ where: { id: sectionId }, data: input });
}

export async function deleteSection(user: AuthUser, sectionId: string) {
  const { section } = await editableSection(user, sectionId);
  await assertNoLearnerWork({ sectionId });
  await db.$transaction(async (tx) => {
    await tx.section.delete({ where: { id: sectionId } });
    const rest = await tx.section.findMany({ where: { courseId: section.courseId }, orderBy: { position: 'asc' }, select: { id: true } });
    await applyOrder(tx, 'section', rest.map((s) => s.id));
  });
  await refreshCourseProgress(section.courseId);
}

export async function reorderSections(user: AuthUser, courseId: string, sectionIds: string[]) {
  await editableCourse(user, courseId);
  await db.$transaction(async (tx) => {
    const current = await tx.section.findMany({ where: { courseId }, select: { id: true } });
    assertSamePermutation(current.map((s) => s.id), sectionIds);
    await applyOrder(tx, 'section', sectionIds);
  });
}

// ─── Lessons ───

export async function createLesson(user: AuthUser, sectionId: string, input: { title: string; type: LessonType }) {
  const { section } = await editableSection(user, sectionId);
  const lesson = await db.$transaction(async (tx) => {
    const last = await tx.lesson.findFirst({ where: { sectionId }, orderBy: { position: 'desc' }, select: { position: true } });
    const created = await tx.lesson.create({ data: { courseId: section.courseId, sectionId, title: input.title, type: input.type, position: (last?.position ?? -1) + 1 } });
    if (input.type === 'QUIZ') await tx.quiz.create({ data: { lessonId: created.id } });
    if (input.type === 'ASSIGNMENT') await tx.assignment.create({ data: { lessonId: created.id, instructions: '' } });
    return created;
  });
  await refreshCourseProgress(section.courseId);
  return lesson;
}

export interface LessonUpdate {
  title?: string;
  content?: string;
  youtubeVideoId?: string | null;
  durationMinutes?: number;
  isFreePreview?: boolean;
  isRequired?: boolean;
}

export async function updateLesson(user: AuthUser, lessonId: string, input: LessonUpdate) {
  const { lesson } = await editableLesson(user, lessonId);
  let videoTitle: string | null | undefined;
  let durationMinutes = input.durationMinutes;
  if (input.youtubeVideoId !== undefined) {
    if (lesson.type !== 'VIDEO' && input.youtubeVideoId) throw badRequest('Only video lessons can have a video');
    if (input.youtubeVideoId) {
      const check = await checkVideo(input.youtubeVideoId);
      if (check.status === 'unavailable') throw badRequest(check.reason);
      videoTitle = check.status === 'available' ? check.title : null;
      if (check.status === 'available' && check.durationSeconds && durationMinutes === undefined) durationMinutes = Math.max(1, Math.round(check.durationSeconds / 60));
    } else videoTitle = null;
  }
  if (input.isFreePreview && lesson.type !== 'VIDEO' && lesson.type !== 'ARTICLE') throw badRequest('Only video and article lessons can be free previews');
  const updated = await db.lesson.update({ where: { id: lessonId }, data: { ...input, durationMinutes, ...(videoTitle !== undefined ? { videoTitle } : {}) } });
  if (input.isRequired !== undefined) await refreshCourseProgress(lesson.courseId);
  return updated;
}

/** Lessons with quiz attempts or assignment submissions are part of learner records and cannot be deleted. */
async function assertNoLearnerWork(where: { lessonId?: string; sectionId?: string }) {
  const lessonFilter = where.lessonId ? { lessonId: where.lessonId } : { lesson: { sectionId: where.sectionId } };
  const [attempts, submissions] = await Promise.all([db.quizAttempt.count({ where: { quiz: lessonFilter } }), db.submission.count({ where: { assignment: lessonFilter } })]);
  if (attempts || submissions) throw invalidState('Learners have already submitted work here. Mark the lesson optional instead of deleting it.');
}

export async function deleteLesson(user: AuthUser, lessonId: string) {
  const { lesson } = await editableLesson(user, lessonId);
  await assertNoLearnerWork({ lessonId });
  await db.$transaction(async (tx) => {
    await tx.enrollment.updateMany({ where: { resumeLessonId: lessonId }, data: { resumeLessonId: null, resumePositionSeconds: 0 } });
    await tx.lesson.delete({ where: { id: lessonId } });
    const rest = await tx.lesson.findMany({ where: { sectionId: lesson.sectionId }, orderBy: { position: 'asc' }, select: { id: true } });
    await applyOrder(tx, 'lesson', rest.map((l) => l.id));
  });
  await refreshCourseProgress(lesson.courseId);
}

export async function reorderLessons(user: AuthUser, sectionId: string, lessonIds: string[]) {
  await editableSection(user, sectionId);
  await db.$transaction(async (tx) => {
    const current = await tx.lesson.findMany({ where: { sectionId }, select: { id: true } });
    assertSamePermutation(current.map((l) => l.id), lessonIds);
    await applyOrder(tx, 'lesson', lessonIds);
  });
}

export async function moveLesson(user: AuthUser, lessonId: string, targetSectionId: string, position: number) {
  const { lesson } = await editableLesson(user, lessonId);
  const target = await db.section.findUnique({ where: { id: targetSectionId } });
  if (!target || target.courseId !== lesson.courseId) throw notFound('Section');
  await db.$transaction(async (tx) => {
    const source = (await tx.lesson.findMany({ where: { sectionId: lesson.sectionId }, orderBy: { position: 'asc' }, select: { id: true } })).map((l) => l.id).filter((id) => id !== lessonId);
    const dest = lesson.sectionId === targetSectionId ? source : (await tx.lesson.findMany({ where: { sectionId: targetSectionId }, orderBy: { position: 'asc' }, select: { id: true } })).map((l) => l.id);
    const index = Math.max(0, Math.min(position, dest.length));
    dest.splice(index, 0, lessonId);
    await tx.lesson.update({ where: { id: lessonId }, data: { sectionId: targetSectionId, position: -1000 } });
    if (lesson.sectionId !== targetSectionId) await applyOrder(tx, 'lesson', source);
    await applyOrder(tx, 'lesson', dest);
  });
}

// ─── Resources ───

export async function addResource(user: AuthUser, lessonId: string, input: { title: string; kind: 'LINK'; url: string } | { title: string; kind: 'FILE'; assetId: string }) {
  await editableLesson(user, lessonId);
  if (input.kind === 'FILE') {
    const asset = await db.mediaAsset.findUnique({ where: { id: input.assetId }, include: { resource: true } });
    if (!asset || asset.ownerId !== user.id || asset.purpose !== 'LESSON_RESOURCE' || asset.status !== 'READY' || asset.resource) throw badRequest('Upload the file again before attaching it');
  }
  const last = await db.lessonResource.findFirst({ where: { lessonId }, orderBy: { position: 'desc' }, select: { position: true } });
  return db.lessonResource.create({
    data: { lessonId, title: input.title, kind: input.kind, url: input.kind === 'LINK' ? input.url : null, assetId: input.kind === 'FILE' ? input.assetId : null, position: (last?.position ?? -1) + 1 },
    include: { asset: { select: { id: true, fileName: true, sizeBytes: true, contentType: true } } },
  });
}

export async function deleteResource(user: AuthUser, resourceId: string) {
  const resource = await db.lessonResource.findUnique({ where: { id: resourceId } });
  if (!resource) throw notFound('Resource');
  await editableLesson(user, resource.lessonId);
  await db.lessonResource.delete({ where: { id: resourceId } });
}
