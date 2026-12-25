import { Prisma, type FinanceKind } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, scopedBranch, type AuthUser } from '../../common/auth.js';
import { OFFICE_TIME_ZONE, addMonths, dateSchema, monthSchema, startOfOfficeDay, toDate, toIso } from '../../common/dates.js';
import { badRequest, conflict, invalidState, notFound } from '../../common/errors.js';
import { Page, paging, searchText, uuid } from '../../common/http.js';
import { publish } from '../realtime/bus.js';

// ─── Categories ───

export async function listCategories() {
  const rows = await db.financeCategory.findMany({ orderBy: [{ kind: 'asc' }, { position: 'asc' }, { name: 'asc' }], include: { _count: { select: { entries: true } } } });
  return rows.map(({ _count, ...c }) => ({ ...c, used: _count.entries }));
}

export async function createCategory(actorId: string, input: { kind: FinanceKind; name: string; position?: number; isActive?: boolean }) {
  const created = await db.financeCategory.create({ data: input });
  await audit({ actorId, action: 'finance_category.create', entityType: 'FinanceCategory', entityId: created.id, metadata: { ...input } });
  return created;
}

export async function updateCategory(actorId: string, id: string, input: { name?: string; position?: number; isActive?: boolean }) {
  const updated = await db.financeCategory.update({ where: { id }, data: input });
  await audit({ actorId, action: 'finance_category.update', entityType: 'FinanceCategory', entityId: id, metadata: { ...input } });
  return updated;
}

export async function deleteCategory(actorId: string, id: string) {
  if (await db.financeEntry.count({ where: { categoryId: id } })) throw conflict('This category is already used. Deactivate it instead.');
  const removed = await db.financeCategory.delete({ where: { id } });
  await audit({ actorId, action: 'finance_category.delete', entityType: 'FinanceCategory', entityId: id, metadata: { name: removed.name, kind: removed.kind } });
}

// ─── Entries ───

export interface EntryInput {
  kind: FinanceKind;
  categoryId: string;
  branchId?: string | null;
  methodId?: string | null;
  amountMinor: number;
  occurredOn: string;
  description: string;
  reference?: string | null;
  handledBy?: string | null;
}

export const entryFilterSchema = z.object({
  search: searchText,
  kind: z.enum(['INCOME', 'EXPENSE']).optional(),
  categoryId: uuid.optional(),
  branchId: uuid.optional(),
  methodId: uuid.optional(),
  state: z.enum(['VALID', 'VOIDED']).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
export type EntryFilters = z.infer<typeof entryFilterSchema>;

const entrySelect = {
  id: true,
  kind: true,
  amountMinor: true,
  occurredOn: true,
  description: true,
  reference: true,
  handledBy: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  category: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
  method: { select: { id: true, name: true } },
  recordedBy: { select: { name: true } },
} satisfies Prisma.FinanceEntrySelect;
const shape = (e: Prisma.FinanceEntryGetPayload<{ select: typeof entrySelect }>) => ({ ...e, occurredOn: toIso(e.occurredOn) });

export async function createEntry(user: AuthUser, input: EntryInput) {
  const limit = branchScope(user);
  if (limit && input.branchId && input.branchId !== limit) throw badRequest('You can only record entries for your own branch', [{ path: 'branchId', message: 'Choose your own branch' }]);
  const category = await db.financeCategory.findUnique({ where: { id: input.categoryId } });
  if (!category?.isActive || category.kind !== input.kind) throw badRequest('Choose a category from the list', [{ path: 'categoryId', message: 'Choose a category' }]);
  const created = await db.$transaction(async (tx) => {
    const entry = await tx.financeEntry.create({ data: { ...input, branchId: limit ?? input.branchId ?? null, occurredOn: toDate(input.occurredOn), recordedById: user.id }, select: entrySelect });
    await audit({ actorId: user.id, action: 'finance.entry_create', entityType: 'FinanceEntry', entityId: entry.id, metadata: { kind: input.kind, category: category.name, amountMinor: input.amountMinor } }, tx);
    return entry;
  });
  publish({ topic: 'finance', branchId: created.branch?.id });
  return shape(created);
}

export async function voidEntry(user: AuthUser, id: string, reason: string) {
  const limit = branchScope(user);
  const entry = await db.financeEntry.findFirst({ where: { id, ...(limit ? { branchId: limit } : {}) } });
  if (!entry) throw notFound('Entry');
  await db.$transaction(async (tx) => {
    const voided = await tx.financeEntry.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason, voidedById: user.id } });
    if (!voided.count) throw invalidState('This entry is already voided');
    await audit({ actorId: user.id, action: 'finance.entry_void', entityType: 'FinanceEntry', entityId: id, metadata: { reason, amountMinor: entry.amountMinor, kind: entry.kind } }, tx);
  });
  publish({ topic: 'finance', branchId: entry.branchId });
  return shape(await db.financeEntry.findUniqueOrThrow({ where: { id }, select: entrySelect }));
}

function entryWhere(user: AuthUser, f: EntryFilters): Prisma.FinanceEntryWhereInput {
  const branchId = scopedBranch(user, f.branchId);
  const text = f.search ? { contains: f.search, mode: 'insensitive' as const } : null;
  return {
    ...(branchId ? { branchId } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    ...(f.methodId ? { methodId: f.methodId } : {}),
    ...(f.state ? { voidedAt: f.state === 'VOIDED' ? { not: null } : null } : {}),
    occurredOn: { gte: f.from ? toDate(f.from) : undefined, lte: f.to ? toDate(f.to) : undefined },
    ...(text ? { OR: [{ description: text }, { reference: text }, { handledBy: text }] } : {}),
  };
}

export async function listEntries(user: AuthUser, q: EntryFilters & { page: number; limit: number }) {
  const where = entryWhere(user, q);
  const [items, total] = await Promise.all([db.financeEntry.findMany({ where, select: entrySelect, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }], ...paging(q) }), db.financeEntry.count({ where })]);
  return new Page(items.map(shape), total, q.page, q.limit);
}

export async function entryTotals(user: AuthUser, f: EntryFilters) {
  const groups = await db.financeEntry.groupBy({ by: ['kind'], where: { AND: [entryWhere(user, f), { voidedAt: null }] }, _sum: { amountMinor: true }, _count: { _all: true } });
  const of = (kind: FinanceKind) => groups.find((g) => g.kind === kind);
  const incomeMinor = of('INCOME')?._sum.amountMinor ?? 0;
  const expenseMinor = of('EXPENSE')?._sum.amountMinor ?? 0;
  return { incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor, count: groups.reduce((n, g) => n + g._count._all, 0) };
}

export async function exportEntries(user: AuthUser, f: EntryFilters) {
  const rows = await db.financeEntry.findMany({ where: entryWhere(user, f), select: entrySelect, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }], take: 20_000 });
  return rows.map(shape).map((e) => ({
    Date: e.occurredOn,
    Kind: e.kind === 'INCOME' ? 'Income' : 'Expense',
    Category: e.category.name,
    Description: e.description,
    'Amount (ETB)': (e.amountMinor / 100).toFixed(2),
    Branch: e.branch?.name,
    Method: e.method?.name,
    Reference: e.reference,
    'Handled by': e.handledBy,
    'Recorded by': e.recordedBy?.name,
    Status: e.voidedAt ? 'Voided' : 'Valid',
    'Void reason': e.voidReason,
  }));
}

// ─── Report ───

export const reportSchema = z.object({ from: monthSchema, to: monthSchema, branchId: uuid.optional() });

interface MonthRow {
  month: string;
  total: number;
}

/**
 * Income, expenses and net for a range of months. Every birr is counted once: office payments come
 * from StudentPayment (training fees paid online included), online course orders from Order less Refund,
 * and everything else from FinanceEntry.
 * Online orders belong to no branch, so they only appear in the report of all branches.
 */
export async function financeReport(user: AuthUser, q: z.infer<typeof reportSchema>) {
  if (q.from > q.to) throw badRequest('The first month must be before the last month', [{ path: 'from', message: 'Choose an earlier month' }]);
  const branchId = scopedBranch(user, q.branchId) ?? null;
  const start = `${q.from}-01`;
  const end = addMonths(`${q.to}-01`, 1); // exclusive
  const months: string[] = [];
  for (let m = start; m < end; m = addMonths(m, 1)) months.push(m.slice(0, 7));
  if (months.length > 60) throw badRequest('Choose at most 60 months');

  const dates = { gte: toDate(start), lt: toDate(end) };
  const branch = branchId ? { branchId } : {};
  const times = [startOfOfficeDay(start), startOfOfficeDay(end)] as const;
  const inBranch = branchId ? Prisma.sql`AND "branchId" = ${branchId}::uuid` : Prisma.empty;
  const none = Promise.resolve([] as MonthRow[]);

  const [payments, entries, orders, refunds, paymentBranches, entryGroups, paymentTypes, branches, categories, types] = await Promise.all([
    db.$queryRaw<MonthRow[]>`SELECT to_char("paidOn", 'YYYY-MM') AS month, sum("amountMinor")::float8 AS total FROM "StudentPayment" WHERE "voidedAt" IS NULL AND "paidOn" >= ${start}::date AND "paidOn" < ${end}::date ${inBranch} GROUP BY 1`,
    db.$queryRaw<(MonthRow & { kind: FinanceKind })[]>`SELECT to_char("occurredOn", 'YYYY-MM') AS month, kind, sum("amountMinor")::float8 AS total FROM "FinanceEntry" WHERE "voidedAt" IS NULL AND "occurredOn" >= ${start}::date AND "occurredOn" < ${end}::date ${inBranch} GROUP BY 1, 2`,
    branchId ? none : db.$queryRaw<MonthRow[]>`SELECT to_char("paidAt" AT TIME ZONE ${OFFICE_TIME_ZONE}, 'YYYY-MM') AS month, sum("totalMinor")::float8 AS total FROM "Order" WHERE status IN ('PAID', 'REFUNDED') AND "registrationId" IS NULL AND "paidAt" >= ${times[0]} AND "paidAt" < ${times[1]} GROUP BY 1`,
    branchId ? none : db.$queryRaw<MonthRow[]>`SELECT to_char("processedAt" AT TIME ZONE ${OFFICE_TIME_ZONE}, 'YYYY-MM') AS month, sum("amountMinor")::float8 AS total FROM "Refund" WHERE status = 'SUCCEEDED' AND "processedAt" >= ${times[0]} AND "processedAt" < ${times[1]} GROUP BY 1`,
    db.studentPayment.groupBy({ by: ['branchId'], where: { voidedAt: null, paidOn: dates, ...branch }, _sum: { amountMinor: true } }),
    db.financeEntry.groupBy({ by: ['kind', 'branchId', 'categoryId'], where: { voidedAt: null, occurredOn: dates, ...branch }, _sum: { amountMinor: true } }),
    db.studentPayment.groupBy({ by: ['typeId'], where: { voidedAt: null, paidOn: dates, ...branch }, _sum: { amountMinor: true } }),
    db.branch.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } }),
    db.financeCategory.findMany({ select: { id: true, name: true } }),
    db.paymentType.findMany({ select: { id: true, name: true } }),
  ]);

  const pick = (rows: MonthRow[], month: string) => rows.filter((r) => r.month === month).reduce((s, r) => s + r.total, 0);
  const byMonth = months.map((month) => {
    const studentPaymentsMinor = pick(payments, month);
    const onlineMinor = pick(orders, month);
    const refundsMinor = pick(refunds, month);
    const otherIncomeMinor = pick(entries.filter((e) => e.kind === 'INCOME'), month);
    const expenseMinor = pick(entries.filter((e) => e.kind === 'EXPENSE'), month);
    const incomeMinor = studentPaymentsMinor + onlineMinor - refundsMinor + otherIncomeMinor;
    return { month, studentPaymentsMinor, onlineMinor, refundsMinor, otherIncomeMinor, incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor };
  });
  const total = (key: Exclude<keyof (typeof byMonth)[number], 'month'>) => byMonth.reduce((s, m) => s + m[key], 0);
  const onlineNet = total('onlineMinor') - total('refundsMinor');

  const entrySum = (match: (g: (typeof entryGroups)[number]) => boolean) => entryGroups.filter(match).reduce((s, g) => s + (g._sum.amountMinor ?? 0), 0);
  const branchRow = (id: string | null, name: string, extra = 0) => {
    const studentPaymentsMinor = paymentBranches.find((p) => p.branchId === id)?._sum.amountMinor ?? 0;
    const otherIncomeMinor = entrySum((g) => g.branchId === id && g.kind === 'INCOME') + extra;
    const expenseMinor = entrySum((g) => g.branchId === id && g.kind === 'EXPENSE');
    const incomeMinor = studentPaymentsMinor + otherIncomeMinor;
    return { id, name, studentPaymentsMinor, otherIncomeMinor, incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor };
  };
  const byBranch = [...branches.filter((b) => !branchId || b.id === branchId).map((b) => branchRow(b.id, b.name)), ...(branchId ? [] : [branchRow(null, 'No branch and online courses', onlineNet)])].filter((b) => b.incomeMinor || b.expenseMinor);

  const largest = (rows: { name: string; totalMinor: number }[]) => rows.filter((r) => r.totalMinor).sort((a, b) => b.totalMinor - a.totalMinor);
  const byCategory = (kind: FinanceKind) => categories.map((c) => ({ name: c.name, totalMinor: entrySum((g) => g.kind === kind && g.categoryId === c.id) }));
  return {
    totals: { studentPaymentsMinor: total('studentPaymentsMinor'), onlineMinor: total('onlineMinor'), refundsMinor: total('refundsMinor'), otherIncomeMinor: total('otherIncomeMinor'), incomeMinor: total('incomeMinor'), expenseMinor: total('expenseMinor'), netMinor: total('netMinor') },
    months: byMonth,
    branches: byBranch,
    income: largest([...paymentTypes.map((t) => ({ name: `Students: ${types.find((x) => x.id === t.typeId)?.name ?? ''}`, totalMinor: t._sum.amountMinor ?? 0 })), { name: 'Online courses (after refunds)', totalMinor: onlineNet }, ...byCategory('INCOME')]),
    expenses: largest(byCategory('EXPENSE')),
  };
}
