import { z } from 'zod';
import { ApiRouter, idParams, uuid } from '../../common/http.js';
import { slugSchema } from '../../common/text.js';
import * as taxonomy from './taxonomy.service.js';

const name = z.string().trim().min(2).max(120);
const category = z.object({
  name,
  description: z.string().trim().max(1000).optional(),
  audience: z.string().trim().max(200).optional(),
  parentId: uuid.nullable().optional(),
  position: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});
const level = z.object({ name, categoryId: uuid.nullable().optional(), position: z.number().int().min(0).max(1000).optional(), isActive: z.boolean().optional() });
const subject = z.object({ name, categoryId: uuid.nullable().optional(), isActive: z.boolean().optional() });
const language = z.object({ code: z.string().trim().toLowerCase().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/, 'Use an ISO language code such as en or am'), name, nativeName: z.string().trim().min(1).max(120), isActive: z.boolean().optional() });
const kind = z.enum(['category', 'level', 'subject', 'language']);
const manage = { auth: 'user', permission: 'taxonomy.manage' } as const;

export const taxonomyRoutes = new ApiRouter('Education taxonomy')
  .get('/taxonomy', { summary: 'Active categories, education levels, subjects and languages', auth: 'public' }, ({ res }) => {
    res.set('Cache-Control', 'public, max-age=300');
    return taxonomy.getTaxonomy();
  })
  .get('/categories/:slug', { summary: 'Category with its levels, subjects and subcategories', auth: 'public', params: z.object({ slug: slugSchema }) }, ({ params }) => taxonomy.getCategory(params.slug))
  .get('/admin/taxonomy', { summary: 'All taxonomy entries including inactive ones', ...manage }, () => taxonomy.getTaxonomy(true))
  .post('/admin/categories', { summary: 'Create a category', ...manage, body: category }, ({ user, body }) => taxonomy.createCategory(user.id, body))
  .patch('/admin/categories/:id', { summary: 'Update a category', ...manage, params: idParams, body: category.partial() }, ({ user, params, body }) => taxonomy.updateCategory(user.id, params.id, body))
  .post('/admin/levels', { summary: 'Create an education level', ...manage, body: level }, ({ user, body }) => taxonomy.createLevel(user.id, body))
  .patch('/admin/levels/:id', { summary: 'Update an education level', ...manage, params: idParams, body: level.partial() }, ({ user, params, body }) => taxonomy.updateLevel(user.id, params.id, body))
  .post('/admin/subjects', { summary: 'Create a subject', ...manage, body: subject }, ({ user, body }) => taxonomy.createSubject(user.id, body))
  .patch('/admin/subjects/:id', { summary: 'Update a subject', ...manage, params: idParams, body: subject.partial() }, ({ user, params, body }) => taxonomy.updateSubject(user.id, params.id, body))
  .post('/admin/languages', { summary: 'Add a language', ...manage, body: language }, ({ user, body }) => taxonomy.createLanguage(user.id, body))
  .patch('/admin/languages/:id', { summary: 'Update a language', ...manage, params: idParams, body: language.partial() }, ({ user, params, body }) => taxonomy.updateLanguage(user.id, params.id, body))
  .delete('/admin/taxonomy/:kind/:id', { summary: 'Delete an unused taxonomy entry', ...manage, params: z.object({ kind, id: uuid }) }, async ({ user, params }) => {
    await taxonomy.removeEntry(user.id, params.kind, params.id);
  }).router;
