import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, params, searchText, uuid } from '../../common/http.js';
import { slugSchema } from '../../common/text.js';
import { parseYouTubeId } from '../../integrations/youtube.js';
import * as courses from './courses.service.js';

const status = z.enum(['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'CHANGES_REQUIRED', 'ARCHIVED']);
const difficulty = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS']);
const listItem = z.string().trim().min(2).max(300);

const catalogQuery = pageQuery.extend({
  limit: z.coerce.number().int().min(1).max(48).default(12),
  search: searchText,
  category: slugSchema.optional(),
  level: slugSchema.optional(),
  subject: slugSchema.optional(),
  language: z.string().trim().max(12).optional(),
  difficulty: difficulty.optional(),
  price: z.enum(['free', 'paid']).optional(),
  featured: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  sort: z.enum(['newest', 'popular', 'price_asc', 'price_desc', 'title']).default('newest'),
});

const updateSchema = z
  .object({
    title: z.string().trim().min(5).max(160),
    subtitle: z.string().trim().max(240),
    description: z.string().trim().max(20_000),
    outcomes: z.array(listItem).max(20),
    requirements: z.array(listItem).max(20),
    audience: z.string().trim().max(1000),
    difficulty,
    progression: z.enum(['FLEXIBLE', 'SEQUENTIAL']),
    languageId: uuid.nullable(),
    primaryCategoryId: uuid.nullable(),
    categoryIds: z.array(uuid).max(5),
    subjectId: uuid.nullable(),
    educationLevelId: uuid.nullable(),
    priceMinor: z.number().int().min(0).max(100_000_000),
    introVideoUrl: z.string().trim().max(500).nullable(),
    certificateEnabled: z.boolean(),
    prerequisiteIds: z.array(uuid).max(10),
    thumbnailAssetId: uuid.nullable(),
  })
  .partial()
  .transform(({ introVideoUrl, ...rest }, ctx) => {
    if (introVideoUrl === undefined) return rest;
    if (introVideoUrl === null || introVideoUrl === '') return { ...rest, introVideoId: null };
    const id = parseYouTubeId(introVideoUrl);
    if (!id) ctx.addIssue({ code: 'custom', path: ['introVideoUrl'], message: 'Enter a valid YouTube video link' });
    return { ...rest, introVideoId: id };
  });

const review = { auth: 'user', permission: 'courses.review' } as const;
const teach = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] } as const;

export const courseRoutes = new ApiRouter('Courses')
  .get('/courses', { summary: 'Search the published course catalogue', auth: 'public', query: catalogQuery }, ({ query, res }) => {
    res.set('Cache-Control', 'public, max-age=60');
    return courses.catalog(query);
  })
  .get('/courses/:slug', { summary: 'Public course page', auth: 'optional', params: z.object({ slug: slugSchema }) }, ({ params, user }) => courses.publicCourse(params.slug, user))
  .get('/courses/:slug/preview/:lessonId', { summary: 'Free preview lesson', auth: 'public', params: z.object({ slug: slugSchema, lessonId: uuid }) }, ({ params }) => courses.previewLesson(params.slug, params.lessonId))
  .get('/course-options', { summary: 'Published courses for selectors', auth: 'user', query: z.object({ search: searchText }) }, ({ query }) => courses.courseOptions(query.search))
  // Instructor workspace
  .get('/instructor/courses', { summary: 'My courses', ...teach, query: pageQuery.extend({ status: status.optional(), search: searchText }) }, ({ user, query }) => courses.instructorCourses(user, query))
  .post('/instructor/courses', { summary: 'Start a new course draft', ...teach, body: z.object({ title: z.string().trim().min(5).max(160) }) }, ({ user, body }) => courses.createCourse(user, body))
  .get('/instructor/courses/:id', { summary: 'Course with full curriculum for editing', ...teach, params: idParams }, ({ user, params }) => courses.managedCourseDetail(user, params.id))
  .patch('/instructor/courses/:id', { summary: 'Update course information, classification and pricing', ...teach, params: idParams, body: updateSchema }, ({ user, params, body }) => courses.updateCourse(user, params.id, body))
  .delete('/instructor/courses/:id', { summary: 'Delete a never-published draft', ...teach, params: idParams }, async ({ user, params }) => {
    await courses.deleteCourse(user, params.id);
  })
  .post('/instructor/courses/:id/submit', { summary: 'Submit for review', ...teach, params: idParams, status: 200, body: z.object({ note: z.string().trim().max(2000).optional() }) }, ({ user, params, body }) => courses.submitForReview(user, params.id, body.note))
  .post('/instructor/courses/:id/withdraw', { summary: 'Withdraw a submission', ...teach, params: idParams, status: 200 }, ({ user, params }) => courses.withdrawSubmission(user, params.id))
  .post('/instructor/courses/:id/revise', { summary: 'Unpublish a course to revise it', ...teach, params: idParams, status: 200 }, ({ user, params }) => courses.startRevision(user, params.id))
  // Administration
  .get('/admin/courses', { summary: 'All courses for review and operations', ...review, query: pageQuery.extend({ status: status.optional(), search: searchText }) }, ({ query }) => courses.adminCourses(query))
  .get('/admin/courses/:id', { summary: 'Course for review', ...review, params: idParams }, ({ user, params }) => courses.managedCourseDetail(user, params.id))
  .post('/admin/courses/:id/decision', { summary: 'Approve or request changes', ...review, params: idParams, status: 200, body: z.object({ decision: z.enum(['APPROVE', 'REQUEST_CHANGES']), note: z.string().trim().max(4000).optional() }) }, ({ user, params, body }) => courses.reviewDecision(user, params.id, body.decision, body.note))
  .post('/admin/courses/:id/archive', { summary: 'Archive a course', ...review, params: idParams, status: 200, body: z.object({ note: z.string().trim().min(3).max(2000) }) }, ({ user, params, body }) => courses.archiveCourse(user, params.id, body.note))
  .post('/admin/courses/:id/restore', { summary: 'Restore an archived course', ...review, params: idParams, status: 200 }, ({ user, params }) => courses.restoreCourse(user, params.id))
  .patch('/admin/courses/:id/price', { summary: 'Override a course price', ...review, params: idParams, body: z.object({ priceMinor: z.number().int().min(0).max(100_000_000), note: z.string().trim().min(3).max(500) }) }, ({ user, params, body }) => courses.overridePrice(user, params.id, body.priceMinor, body.note))
  .patch('/admin/courses/:id/featured', { summary: 'Feature a course on the home page', ...review, params: params('id'), body: z.object({ isFeatured: z.boolean() }) }, ({ user, params, body }) => courses.setFeatured(user, params.id, body.isFeatured)).router;
