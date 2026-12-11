import type { Course } from '@prisma/client';
import { db } from '../../config/db.js';
import { can, type AuthUser } from '../../common/auth.js';
import { forbidden, invalidState, notFound } from '../../common/errors.js';

export const EDITABLE_STATUSES = ['DRAFT', 'CHANGES_REQUIRED'] as const;

/** Owner or a reviewer may manage a course. */
export async function assertCourseManager(user: AuthUser, course: Pick<Course, 'instructorId'>) {
  if (course.instructorId === user.id) return;
  if (await can(user, 'courses.review')) return;
  throw forbidden('Only the course instructor or a reviewer can manage this course');
}

export async function managedCourse(user: AuthUser, courseId: string) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound('Course');
  await assertCourseManager(user, course);
  return course;
}

/** A course whose content may be changed: owned or reviewable, and in an editable state. */
export async function editableCourse(user: AuthUser, courseId: string) {
  const course = await managedCourse(user, courseId);
  if (!(EDITABLE_STATUSES as readonly string[]).includes(course.status)) {
    throw invalidState(
      course.status === 'PENDING_REVIEW'
        ? 'This course is under review. Withdraw the submission to make changes.'
        : course.status === 'PUBLISHED'
          ? 'This course is published. Start a revision to make changes.'
          : 'This course is archived and cannot be changed.',
    );
  }
  return course;
}

export async function editableSection(user: AuthUser, sectionId: string) {
  const section = await db.section.findUnique({ where: { id: sectionId } });
  if (!section) throw notFound('Section');
  const course = await editableCourse(user, section.courseId);
  return { section, course };
}

export async function editableLesson(user: AuthUser, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson) throw notFound('Lesson');
  const course = await editableCourse(user, lesson.courseId);
  return { lesson, course };
}
