import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import { slugSchema } from '../../common/text.js';
import * as enrollments from './enrollments.service.js';
import * as learning from './learning.service.js';

export const learningRoutes = new ApiRouter('Learning')
  .post('/courses/:id/enroll', { summary: 'Enroll in a free course', auth: 'user', params: idParams }, ({ user, params }) => enrollments.enrollFree(user, params.id))
  .get('/me/enrollments', { summary: 'My courses with progress', auth: 'user', query: z.object({ filter: z.enum(['active', 'completed', 'all']).default('all') }) }, ({ user, query }) => enrollments.myEnrollments(user.id, query.filter))
  .get('/learn/:slug', { summary: 'Course player outline, progress and completion requirements', auth: 'user', params: z.object({ slug: slugSchema }) }, ({ user, params }) => learning.player(user, params.slug))
  .get('/learn/lessons/:id', { summary: 'Lesson content for an enrolled learner', auth: 'user', params: idParams }, ({ user, params }) => learning.lessonContent(user, params.id))
  .post(
    '/learn/lessons/:id/complete',
    {
      summary: 'Mark a video or article lesson complete (idempotent)',
      description: 'Videos with a known length complete only after most of the video has been watched; pass the playback position and the video length.',
      auth: 'user',
      params: idParams,
      body: z.object({ positionSeconds: z.number().int().min(0).max(86_400).optional(), durationSeconds: z.number().int().min(1).max(86_400).optional() }),
      status: 200,
    },
    ({ user, params, body }) => learning.completeLesson(user, params.id, body),
  )
  .put('/learn/lessons/:id/position', { summary: 'Save the resume position', auth: 'user', params: idParams, body: z.object({ positionSeconds: z.number().int().min(0).max(86_400) }) }, async ({ user, params, body }) => {
    await learning.savePosition(user, params.id, body.positionSeconds);
  })
  .get('/learn/resources/:id/download', { summary: 'Short-lived link to a lesson resource', auth: 'user', params: idParams }, ({ user, params }) => learning.resourceDownload(user, params.id))
  .get('/instructor/courses/:id/learners', { summary: 'Learners enrolled in a course', auth: 'user', params: idParams, query: pageQuery.extend({ search: searchText }) }, ({ user, params, query }) => enrollments.courseLearners(user, params.id, query))
  .get('/admin/enrollments', { summary: 'Search enrollments', auth: 'user', permission: 'enrollments.manage', query: pageQuery.extend({ search: searchText, courseId: uuid.optional(), status: z.enum(['ACTIVE', 'REVOKED']).optional() }) }, ({ query }) => enrollments.adminEnrollments(query))
  .post('/admin/enrollments', { summary: 'Grant course access (scholarship, correction)', auth: 'user', permission: 'enrollments.manage', body: z.object({ userId: uuid, courseId: uuid, reason: z.string().trim().min(3).max(500) }) }, ({ user, body }) => enrollments.adminGrant(user, body))
  .post('/admin/enrollments/:id/revoke', { summary: 'Revoke course access', auth: 'user', permission: 'enrollments.manage', params: idParams, status: 200, body: z.object({ reason: z.string().trim().min(3).max(500) }) }, ({ user, params, body }) => enrollments.revokeEnrollment(user, params.id, body.reason)).router;
