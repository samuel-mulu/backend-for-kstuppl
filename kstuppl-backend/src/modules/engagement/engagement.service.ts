import type { ContactStatus, Prisma, ReviewStatus, Role } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { type AuthUser, can } from '../../common/auth.js';
import { forbidden, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { notifyMany } from './notifications.service.js';

// ─── Reviews ───

export async function upsertReview(user: AuthUser, courseId: string, input: { rating: number; body: string }) {
  const enrollment = await db.enrollment.findUnique({ where: { userId_courseId: { userId: user.id, courseId } } });
  if (!enrollment || enrollment.status !== 'ACTIVE') throw forbidden('Only enrolled learners can review this course');
  if (enrollment.completedLessons < 1) throw invalidState('Complete at least one lesson before leaving a review');
  return db.review.upsert({
    where: { enrollmentId: enrollment.id },
    create: { enrollmentId: enrollment.id, courseId, userId: user.id, ...input },
    update: input,
  });
}

export async function myReview(user: AuthUser, courseId: string) {
  return db.review.findFirst({ where: { courseId, userId: user.id } });
}

export async function deleteMyReview(user: AuthUser, reviewId: string) {
  const deleted = await db.review.deleteMany({ where: { id: reviewId, userId: user.id } });
  if (!deleted.count) throw notFound('Review');
}

export async function courseReviews(courseId: string, q: { page: number; limit: number }) {
  const where: Prisma.ReviewWhereInput = { courseId, status: 'PUBLISHED', course: { status: 'PUBLISHED' } };
  const [items, total] = await Promise.all([
    db.review.findMany({ where, orderBy: { createdAt: 'desc' }, select: { id: true, rating: true, body: true, createdAt: true, user: { select: { name: true } } }, ...paging(q) }),
    db.review.count({ where }),
  ]);
  return new Page(items.map((r) => ({ ...r, user: { name: r.user.name.split(' ')[0] } })), total, q.page, q.limit);
}

export async function adminReviews(q: { page: number; limit: number; status?: ReviewStatus }) {
  const where: Prisma.ReviewWhereInput = q.status ? { status: q.status } : {};
  const [items, total] = await Promise.all([
    db.review.findMany({ where, orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true, email: true, phone: true } }, course: { select: { title: true, slug: true } } }, ...paging(q) }),
    db.review.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function moderateReview(actor: AuthUser, id: string, status: ReviewStatus) {
  const review = await db.review.update({ where: { id }, data: { status } });
  await audit({ actorId: actor.id, action: `review.${status.toLowerCase()}`, entityType: 'Review', entityId: id });
  return review;
}

// ─── Announcements ───

export async function createCourseAnnouncement(user: AuthUser, courseId: string, input: { title: string; body: string }) {
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) throw notFound('Course');
  if (course.instructorId !== user.id && !(await can(user, 'communication.manage'))) throw forbidden();
  const announcement = await db.announcement.create({ data: { courseId, authorId: user.id, ...input } });
  const learners = await db.enrollment.findMany({ where: { courseId, status: 'ACTIVE' }, select: { userId: true } });
  await notifyMany(learners.map((l) => l.userId), { type: 'ANNOUNCEMENT', title: `${course.title}: ${input.title}`, body: input.body.slice(0, 280), link: `/learn/${course.slug}` });
  return announcement;
}

export async function courseAnnouncements(user: AuthUser, courseId: string) {
  const course = await db.course.findUnique({ where: { id: courseId }, select: { instructorId: true } });
  if (!course) throw notFound('Course');
  const enrolled = await db.enrollment.count({ where: { courseId, userId: user.id, status: 'ACTIVE' } });
  if (!enrolled && course.instructorId !== user.id && !(await can(user, 'communication.manage'))) throw forbidden();
  return db.announcement.findMany({ where: { courseId }, orderBy: { createdAt: 'desc' }, take: 50, include: { author: { select: { name: true } } } });
}

export async function createPlatformAnnouncement(actor: AuthUser, input: { title: string; body: string; audience: 'ALL' | 'STUDENT' | 'INSTRUCTOR' }) {
  const announcement = await db.announcement.create({ data: { authorId: actor.id, title: input.title, body: input.body } });
  const roles: Role[] = input.audience === 'ALL' ? ['STUDENT', 'INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] : [input.audience];
  const recipients = await db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: { in: roles } } } }, select: { id: true } });
  await notifyMany(recipients.map((r) => r.id), { type: 'ANNOUNCEMENT', title: input.title, body: input.body.slice(0, 280), link: '/notifications' });
  await audit({ actorId: actor.id, action: 'announcement.platform', entityType: 'Announcement', entityId: announcement.id, metadata: { audience: input.audience, recipients: recipients.length } });
  return { ...announcement, recipients: recipients.length };
}

export async function myAnnouncements(userId: string) {
  return db.announcement.findMany({
    where: { OR: [{ courseId: null }, { course: { enrollments: { some: { userId, status: 'ACTIVE' } } } }] },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { author: { select: { name: true } }, course: { select: { title: true, slug: true } } },
  });
}

export async function platformAnnouncements(q: { page: number; limit: number }) {
  const where = { courseId: null };
  const [items, total] = await Promise.all([db.announcement.findMany({ where, orderBy: { createdAt: 'desc' }, include: { author: { select: { name: true } } }, ...paging(q) }), db.announcement.count({ where })]);
  return new Page(items, total, q.page, q.limit);
}

export async function deleteAnnouncement(user: AuthUser, id: string) {
  const a = await db.announcement.findUnique({ where: { id } });
  if (!a) throw notFound('Announcement');
  if (a.authorId !== user.id && !(await can(user, 'communication.manage'))) throw forbidden();
  await db.announcement.delete({ where: { id } });
}

// ─── Contact ───

export async function submitContact(input: { name: string; email: string; topic: string; message: string }) {
  const message = await db.contactMessage.create({ data: input, select: { id: true, createdAt: true } });
  const staff = await db.userRole.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, user: { status: 'ACTIVE' } }, select: { userId: true } });
  await notifyMany([...new Set(staff.map((s) => s.userId))], { type: 'CONTACT_MESSAGE', title: `New contact message: ${input.topic}`, link: '/admin/messages' });
  return message;
}

export async function contactMessages(q: { page: number; limit: number; status?: ContactStatus }) {
  const where = q.status ? { status: q.status } : {};
  const [items, total] = await Promise.all([db.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(q) }), db.contactMessage.count({ where })]);
  return new Page(items, total, q.page, q.limit);
}

export async function resolveContact(actor: AuthUser, id: string, status: ContactStatus) {
  const updated = await db.contactMessage.update({ where: { id }, data: { status, resolvedAt: status === 'RESOLVED' ? new Date() : null } });
  await audit({ actorId: actor.id, action: `contact.${status.toLowerCase()}`, entityType: 'ContactMessage', entityId: id });
  return updated;
}
