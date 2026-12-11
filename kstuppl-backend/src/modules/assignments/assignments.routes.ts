import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import * as assignments from './assignments.service.js';

const teach = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] } as const;

export const assignmentRoutes = new ApiRouter('Assignments')
  .get('/instructor/lessons/:id/assignment', { summary: 'Assignment for authoring', ...teach, params: idParams }, ({ user, params }) => assignments.assignmentForAuthoring(user, params.id))
  .patch('/instructor/assignments/:id', { summary: 'Assignment brief, rubric and scoring', ...teach, params: idParams, body: z.object({ kind: z.enum(['ASSIGNMENT', 'PROJECT']), instructions: z.string().trim().min(20, 'Write clear instructions of at least 20 characters').max(20_000), rubric: z.string().trim().max(10_000), maxPoints: z.number().int().min(1).max(1000), passPoints: z.number().int().min(0).max(1000), allowText: z.boolean(), allowFiles: z.boolean() }).partial() }, ({ user, params, body }) => assignments.updateAssignment(user, params.id, body))
  .get('/instructor/submissions', { summary: 'Submissions to review', ...teach, query: pageQuery.extend({ status: z.enum(['SUBMITTED', 'REVISION_REQUESTED', 'GRADED']).optional(), courseId: uuid.optional() }) }, ({ user, query }) => assignments.reviewQueue(user, query))
  .get('/instructor/submissions/:id', { summary: 'Submission detail', ...teach, params: idParams }, ({ user, params }) => assignments.getSubmission(user, params.id))
  .post('/instructor/submissions/:id/grade', { summary: 'Grade or request a revision', ...teach, params: idParams, status: 200, body: z.object({ decision: z.enum(['GRADE', 'REQUEST_REVISION']), points: z.number().int().min(0).max(1000).optional(), feedback: z.string().trim().min(3, 'Give the learner some feedback').max(10_000) }) }, ({ user, params, body }) => assignments.grade(user, params.id, body))
  .put('/assignments/:id/submission', { summary: 'Submit or update my work', auth: 'user', params: idParams, body: z.object({ body: z.string().max(50_000).default(''), fileAssetIds: z.array(uuid).max(5).default([]) }) }, ({ user, params, body }) => assignments.submit(user, params.id, body))
  .get('/me/submissions', { summary: 'My assignment submissions and feedback', auth: 'user' }, ({ user }) => assignments.mySubmissions(user.id))
  .get('/submission-files/:id/download', { summary: 'Download a submission attachment', auth: 'user', params: idParams }, ({ user, params }) => assignments.attachmentDownload(user, params.id)).router;
