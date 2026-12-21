import { z } from 'zod';
import { requireAnyPermission } from '../../common/auth.js';
import { pastOrToday } from '../../common/dates.js';
import { optionalText, sendCsv } from '../../common/files.js';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import * as accounting from './accounting.service.js';

const kind = z.enum(['INCOME', 'EXPENSE']);
const name = z.string().trim().min(2).max(80);
const position = z.number().int().min(0).max(1000).optional();
const entry = z.object({
  kind,
  categoryId: uuid,
  branchId: uuid.nullable().optional(),
  methodId: uuid.nullable().optional(),
  amountMinor: z.number().int().min(1, 'Enter an amount').max(2_000_000_000),
  occurredOn: pastOrToday,
  description: z.string().trim().min(2, 'Describe this entry').max(300),
  reference: optionalText(100),
  handledBy: optionalText(120),
});
const manage = { auth: 'user', permission: 'accounting.manage' } as const;

export const accountingRoutes = new ApiRouter('Income and expenses')
  .get('/admin/finance/categories', { summary: 'Income and expense categories', ...manage }, () => accounting.listCategories())
  .post('/admin/finance/categories', { summary: 'Create a category', ...manage, body: z.object({ kind, name, position, isActive: z.boolean().optional() }) }, ({ user, body }) => accounting.createCategory(user.id, body))
  .patch('/admin/finance/categories/:id', { summary: 'Rename, reorder or deactivate a category', ...manage, params: idParams, body: z.object({ name: name.optional(), position, isActive: z.boolean().optional() }) }, ({ user, params, body }) => accounting.updateCategory(user.id, params.id, body))
  .delete('/admin/finance/categories/:id', { summary: 'Delete an unused category', ...manage, params: idParams }, async ({ user, params }) => {
    await accounting.deleteCategory(user.id, params.id);
  })
  .get('/admin/finance/entries', { summary: 'Other income and expenses', ...manage, query: pageQuery.merge(accounting.entryFilterSchema) }, ({ user, query }) => accounting.listEntries(user, query))
  .get('/admin/finance/entries/totals', { summary: 'Totals for the same filters as the table', ...manage, query: accounting.entryFilterSchema }, ({ user, query }) => accounting.entryTotals(user, query))
  .get('/admin/finance/entries/export', { summary: 'Entries as a CSV file', ...manage, query: accounting.entryFilterSchema, raw: true }, async ({ user, query, res }) => {
    sendCsv(res, 'income-and-expenses', await accounting.exportEntries(user, query));
  })
  .post('/admin/finance/entries', { summary: 'Record other income or an expense', ...manage, body: entry }, ({ user, body }) => accounting.createEntry(user, body))
  .post('/admin/finance/entries/:id/void', { summary: 'Void an entry made by mistake', ...manage, params: idParams, body: z.object({ reason: z.string().trim().min(3, 'Explain why').max(500) }), status: 200 }, ({ user, params, body }) => accounting.voidEntry(user, params.id, body.reason))
  .get('/admin/finance/report', { summary: 'Income, expenses and net by month, branch and category', auth: 'user', query: accounting.reportSchema }, async ({ user, query }) => {
    await requireAnyPermission(user, 'accounting.manage', 'finance.view');
    return accounting.financeReport(user, query);
  }).router;
