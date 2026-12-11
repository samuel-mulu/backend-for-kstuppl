import { z } from 'zod';
import { ApiRouter, idParams, uuid } from '../../common/http.js';
import { checkVideo, parseYouTubeId } from '../../integrations/youtube.js';
import { badRequest } from '../../common/errors.js';
import * as curriculum from './curriculum.service.js';

const teach = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] } as const;
const title = z.string().trim().min(1).max(200);

const lessonUpdate = z
  .object({
    title,
    content: z.string().max(100_000),
    youtubeUrl: z.string().trim().max(500).nullable(),
    durationMinutes: z.number().int().min(0).max(1440),
    isFreePreview: z.boolean(),
    isRequired: z.boolean(),
  })
  .partial()
  .transform(({ youtubeUrl, ...rest }, ctx) => {
    if (youtubeUrl === undefined) return rest;
    if (youtubeUrl === null || youtubeUrl === '') return { ...rest, youtubeVideoId: null };
    const id = parseYouTubeId(youtubeUrl);
    if (!id) ctx.addIssue({ code: 'custom', path: ['youtubeUrl'], message: 'Enter a valid YouTube video link' });
    return { ...rest, youtubeVideoId: id };
  });

const resource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('LINK'), title, url: z.string().trim().url().max(1000).refine((u) => u.startsWith('https://'), 'Links must use HTTPS') }),
  z.object({ kind: z.literal('FILE'), title, assetId: uuid }),
]);

export const curriculumRoutes = new ApiRouter('Curriculum')
  .post('/instructor/courses/:id/sections', { summary: 'Add a section', ...teach, params: idParams, body: z.object({ title, description: z.string().trim().max(2000).optional() }) }, ({ user, params, body }) => curriculum.createSection(user, params.id, body))
  .put('/instructor/courses/:id/sections/order', { summary: 'Reorder sections', ...teach, params: idParams, body: z.object({ sectionIds: z.array(uuid).min(1).max(200) }) }, async ({ user, params, body }) => {
    await curriculum.reorderSections(user, params.id, body.sectionIds);
  })
  .patch('/instructor/sections/:id', { summary: 'Rename a section', ...teach, params: idParams, body: z.object({ title, description: z.string().trim().max(2000) }).partial() }, ({ user, params, body }) => curriculum.updateSection(user, params.id, body))
  .delete('/instructor/sections/:id', { summary: 'Delete a section and its lessons', ...teach, params: idParams }, async ({ user, params }) => {
    await curriculum.deleteSection(user, params.id);
  })
  .post('/instructor/sections/:id/lessons', { summary: 'Add a lesson', ...teach, params: idParams, body: z.object({ title, type: z.enum(['VIDEO', 'ARTICLE', 'QUIZ', 'ASSIGNMENT']) }) }, ({ user, params, body }) => curriculum.createLesson(user, params.id, body))
  .put('/instructor/sections/:id/lessons/order', { summary: 'Reorder lessons in a section', ...teach, params: idParams, body: z.object({ lessonIds: z.array(uuid).min(1).max(500) }) }, async ({ user, params, body }) => {
    await curriculum.reorderLessons(user, params.id, body.lessonIds);
  })
  .patch('/instructor/lessons/:id', { summary: 'Update lesson content, video and flags', ...teach, params: idParams, body: lessonUpdate }, ({ user, params, body }) => curriculum.updateLesson(user, params.id, body))
  .post('/instructor/lessons/:id/move', { summary: 'Move a lesson to another section or position', ...teach, params: idParams, status: 204, body: z.object({ sectionId: uuid, position: z.number().int().min(0) }) }, async ({ user, params, body }) => {
    await curriculum.moveLesson(user, params.id, body.sectionId, body.position);
  })
  .delete('/instructor/lessons/:id', { summary: 'Delete a lesson', ...teach, params: idParams }, async ({ user, params }) => {
    await curriculum.deleteLesson(user, params.id);
  })
  .post('/instructor/lessons/:id/resources', { summary: 'Attach a link or uploaded file', ...teach, params: idParams, body: resource }, ({ user, params, body }) => curriculum.addResource(user, params.id, body))
  .delete('/instructor/resources/:id', { summary: 'Remove a resource', ...teach, params: idParams }, async ({ user, params }) => {
    await curriculum.deleteResource(user, params.id);
  })
  .post('/instructor/youtube/check', { summary: 'Check a YouTube link before using it', ...teach, status: 200, body: z.object({ url: z.string().trim().max(500) }) }, async ({ body }) => {
    const id = parseYouTubeId(body.url);
    if (!id) throw badRequest('Enter a valid YouTube video link');
    return checkVideo(id);
  }).router;
