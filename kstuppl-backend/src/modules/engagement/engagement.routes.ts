import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import { formLimiter } from '../../common/rate-limit.js';
import { email } from '../auth/auth.schemas.js';
import * as engagement from './engagement.service.js';
import * as notifications from './notifications.service.js';

const comms = { auth: 'user', permission: 'communication.manage' } as const;
const announcement = z.object({ title: z.string().trim().min(3).max(160), body: z.string().trim().min(5).max(10_000) });

export const engagementRoutes = new ApiRouter('Engagement')
  .get('/courses/:id/reviews', { summary: 'Published reviews for a course', auth: 'public', params: idParams, query: pageQuery }, ({ params, query }) => engagement.courseReviews(params.id, query))
  .get('/courses/:id/my-review', { summary: 'My review of a course', auth: 'user', params: idParams }, ({ user, params }) => engagement.myReview(user, params.id))
  .put('/courses/:id/review', { summary: 'Write or update my review', auth: 'user', params: idParams, body: z.object({ rating: z.number().int().min(1).max(5), body: z.string().trim().max(3000).default('') }) }, ({ user, params, body }) => engagement.upsertReview(user, params.id, body))
  .delete('/me/reviews/:id', { summary: 'Delete my review', auth: 'user', params: idParams }, async ({ user, params }) => {
    await engagement.deleteMyReview(user, params.id);
  })
  .get('/courses/:id/announcements', { summary: 'Course announcements', auth: 'user', params: idParams }, ({ user, params }) => engagement.courseAnnouncements(user, params.id))
  .post('/instructor/courses/:id/announcements', { summary: 'Announce to enrolled learners', auth: 'user', params: idParams, body: announcement }, ({ user, params, body }) => engagement.createCourseAnnouncement(user, params.id, body))
  .delete('/announcements/:id', { summary: 'Delete an announcement', auth: 'user', params: idParams }, async ({ user, params }) => {
    await engagement.deleteAnnouncement(user, params.id);
  })
  .get('/me/announcements', { summary: 'Announcements from my courses and the platform', auth: 'user' }, ({ user }) => engagement.myAnnouncements(user.id))
  .get('/me/notifications', { summary: 'My notifications', auth: 'user', query: pageQuery.extend({ unread: z.enum(['true', 'false']).optional().transform((v) => v === 'true') }) }, ({ user, query }) => notifications.listNotifications(user.id, query))
  .get('/me/notifications/unread-count', { summary: 'Unread notification count', auth: 'user' }, async ({ user }) => ({ count: await notifications.unreadCount(user.id) }))
  .post('/me/notifications/read', { summary: 'Mark notifications read', auth: 'user', status: 204, body: z.object({ ids: z.array(uuid).max(100).optional() }) }, async ({ user, body }) => {
    await notifications.markRead(user.id, body.ids);
  })
  .post('/contact', { summary: 'Send a message to the PERFECT KSTUPPL team', auth: 'public', middleware: [formLimiter], body: z.object({ name: z.string().trim().min(2).max(100), email, topic: z.enum(['General', 'Learning support', 'Teaching', 'Payments', 'Partnerships', 'Privacy']), message: z.string().trim().min(20, 'Please write at least 20 characters').max(5000) }) }, ({ body }) => engagement.submitContact(body))
  .get('/admin/reviews', { summary: 'Reviews for moderation', ...comms, query: pageQuery.extend({ status: z.enum(['PUBLISHED', 'HIDDEN']).optional() }) }, ({ query }) => engagement.adminReviews(query))
  .patch('/admin/reviews/:id', { summary: 'Hide or publish a review', ...comms, params: idParams, body: z.object({ status: z.enum(['PUBLISHED', 'HIDDEN']) }) }, ({ user, params, body }) => engagement.moderateReview(user, params.id, body.status))
  .get('/admin/announcements', { summary: 'Platform announcements', ...comms, query: pageQuery }, ({ query }) => engagement.platformAnnouncements(query))
  .post('/admin/announcements', { summary: 'Publish a platform announcement', ...comms, body: announcement.extend({ audience: z.enum(['ALL', 'STUDENT', 'INSTRUCTOR']) }) }, ({ user, body }) => engagement.createPlatformAnnouncement(user, body))
  .get('/admin/contact-messages', { summary: 'Contact messages', ...comms, query: pageQuery.extend({ status: z.enum(['NEW', 'RESOLVED']).optional() }) }, ({ query }) => engagement.contactMessages(query))
  .patch('/admin/contact-messages/:id', { summary: 'Mark a contact message resolved', ...comms, params: idParams, body: z.object({ status: z.enum(['NEW', 'RESOLVED']) }) }, ({ user, params, body }) => engagement.resolveContact(user, params.id, body.status)).router;
