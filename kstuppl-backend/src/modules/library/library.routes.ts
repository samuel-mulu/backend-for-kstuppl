import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import * as library from './library.service.js';

const user = { auth: 'user' } as const;
const optionalId = uuid.nullable().optional();
const text = (max: number) => z.string().trim().max(max);

const itemBody = z.object({
  title: text(200).min(1),
  author: text(160).nullable().optional(),
  description: text(4000).optional(),
  kind: z.enum(['FILE', 'LINK']),
  assetId: optionalId,
  url: text(2000).url().nullable().optional(),
  categoryId: optionalId,
  subjectId: optionalId,
  languageId: optionalId,
  audience: z.enum(['ALL', 'STAFF', 'PROGRAM', 'CLASS']).optional(),
  programId: optionalId,
  classId: optionalId,
  isPublished: z.boolean().optional(),
});

const filters = pageQuery.extend({
  q: searchText,
  kind: z.enum(['FILE', 'LINK']).optional(),
  categoryId: uuid.optional(),
  subjectId: uuid.optional(),
  languageId: uuid.optional(),
  audience: z.enum(['ALL', 'STAFF', 'PROGRAM', 'CLASS']).optional(),
  programId: uuid.optional(),
  classId: uuid.optional(),
  status: z.enum(['published', 'draft']).optional(),
});

export const libraryRoutes = new ApiRouter('Library')
  .get('/library', { summary: 'Library items I may open, with filters', ...user, query: filters }, ({ user, query }) => library.listItems(user, query))
  .get('/library/options', { summary: 'What I may add to the library: audiences, programs and classes', ...user }, ({ user }) => library.libraryOptions(user))
  .post('/library/items', { summary: 'Add a book, document or link', ...user, body: itemBody }, ({ user, body }) => library.createItem(user, body))
  .patch('/library/items/:id', { summary: 'Change a library item', ...user, params: idParams, body: itemBody.partial() }, ({ user, params, body }) => library.updateItem(user, params.id, body))
  .delete('/library/items/:id', { summary: 'Remove a library item and its file', ...user, params: idParams }, ({ user, params }) => library.deleteItem(user, params.id))
  .post('/library/items/:id/open', { summary: 'A short-lived link to open the item (counted)', ...user, params: idParams, status: 200 }, ({ user, params }) => library.openItem(user, params.id)).router;
