import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import { slugSchema } from '../../common/text.js';
import * as paths from './paths.service.js';

const manage = { auth: 'user', permission: 'paths.manage' } as const;
const pathBody = z.object({
  title: z.string().trim().min(5).max(160),
  summary: z.string().trim().max(400).optional(),
  description: z.string().trim().max(10_000).optional(),
  outcomes: z.array(z.string().trim().min(2).max(300)).max(15).optional(),
  categoryId: uuid.nullable().optional(),
  educationLevelId: uuid.nullable().optional(),
});

export const pathRoutes = new ApiRouter('Learning paths')
  .get('/learning-paths', { summary: 'Published learning paths', auth: 'public', query: pageQuery.extend({ category: slugSchema.optional() }) }, ({ query }) => paths.publishedPaths(query))
  .get('/learning-paths/:slug', { summary: 'Learning path with ordered courses and my progress', auth: 'optional', params: z.object({ slug: slugSchema }) }, ({ params, user }) => paths.pathDetail(params.slug, user))
  .post('/learning-paths/:id/join', { summary: 'Join a path (enrolls in its free courses)', auth: 'user', params: idParams, status: 200 }, ({ user, params }) => paths.joinPath(user, params.id))
  .get('/me/learning-paths', { summary: 'My learning paths', auth: 'user' }, ({ user }) => paths.myPaths(user.id))
  .get('/admin/learning-paths', { summary: 'All learning paths', ...manage, query: pageQuery.extend({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional() }) }, ({ query }) => paths.adminPaths(query))
  .get('/admin/learning-paths/:id', { summary: 'Learning path for editing', ...manage, params: idParams }, ({ params }) => paths.adminPath(params.id))
  .post('/admin/learning-paths', { summary: 'Create a learning path', ...manage, body: pathBody }, ({ user, body }) => paths.createPath(user, body))
  .patch('/admin/learning-paths/:id', { summary: 'Update a learning path', ...manage, params: idParams, body: pathBody.partial() }, ({ user, params, body }) => paths.updatePath(user, params.id, body))
  .put('/admin/learning-paths/:id/courses', { summary: 'Set the ordered courses of a path', ...manage, params: idParams, body: z.object({ courses: z.array(z.object({ courseId: uuid, isRequired: z.boolean() })).max(30) }) }, ({ user, params, body }) => paths.setPathCourses(user, params.id, body.courses))
  .post('/admin/learning-paths/:id/status', { summary: 'Publish, unpublish or archive a path', ...manage, params: idParams, status: 200, body: z.object({ status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']) }) }, ({ user, params, body }) => paths.setPathStatus(user, params.id, body.status)).router;
