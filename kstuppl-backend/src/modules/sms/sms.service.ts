import type { Prisma, SmsKind, SmsStatus } from '@prisma/client';
import { db } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { audit } from '../../common/audit.js';
import { branchScope, type AuthUser } from '../../common/auth.js';
import { addDays, startOfOfficeDay } from '../../common/dates.js';
import { AppError, badRequest, invalidState, notFound, unavailable } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { canReceiveSms, normalizePhone } from '../../common/phone.js';
import { deliverSms, geezCredit, smsEnabled } from '../../integrations/sms.js';
import { env } from '../../config/env.js';
import { publish } from '../realtime/bus.js';
import { getSetting } from '../settings/settings.service.js';
import { studentWhere, type StudentFilters } from '../students/student-query.js';
import { DEFAULT_SMS_TEMPLATES, SMS_PLACEHOLDERS, fillText, unknownPlaceholders, type TemplateKind } from './sms-text.js';

/** Amounts in messages: whole birr unless there are cents. */
export const birr = (minor: number) => (minor / 100).toLocaleString('en-US', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 });

const officeValues = async () => ({ office: await getSetting('office.name'), officePhone: await getSetting('office.phone') });

// ─── Queue ───

const BATCH = 20;
const PARALLEL = 4;
let running: Promise<void> | undefined;
let again = false;

/**
 * Delivers every waiting message. Each message is claimed in the database first, so several API
 * instances never send the same one twice.
 */
export function drainSms(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      while (await deliverBatch());
    } while (again);
  })().finally(() => {
    running = undefined;
  });
  return running;
}

const kick = () => void drainSms().catch((err: unknown) => logger.error({ err }, 'SMS queue failed'));

async function deliverBatch() {
  if (!smsEnabled()) return false;
  // While a message is SENDING, sentAt holds the time it was claimed.
  const claimed = await db.$queryRaw<{ id: string; phone: string; body: string }[]>`
    UPDATE "SmsMessage" SET status = 'SENDING', "sentAt" = now(), attempts = attempts + 1
    WHERE id IN (SELECT id FROM "SmsMessage" WHERE status = 'QUEUED' ORDER BY "createdAt" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
    RETURNING id, phone, body`;
  if (!claimed.length) return false;
  for (let i = 0; i < claimed.length; i += PARALLEL) {
    await Promise.all(
      claimed.slice(i, i + PARALLEL).map(async (m) => {
        const result = await deliverSms(m.phone, m.body);
        await db.smsMessage.update({ where: { id: m.id }, data: result.ok ? { status: 'SENT', sentAt: new Date(), error: null } : { status: 'FAILED', sentAt: null, error: result.error ?? 'Unknown error' } });
      }),
    );
  }
  publish({ topic: 'sms' });
  return true;
}

/** Messages interrupted by a restart: they may have been delivered, so they are never resent automatically. */
export async function closeInterrupted() {
  await db.smsMessage.updateMany({ where: { status: 'SENDING', sentAt: { lt: new Date(Date.now() - 10 * 60_000) } }, data: { status: 'FAILED', sentAt: null, error: 'Interrupted by a restart; the message may have been delivered' } });
}

// ─── Automatic messages ───

/**
 * Queues an automatic message when its template is on and the student can receive it. Never throws:
 * a text message must not undo the registration or payment that caused it.
 */
export async function autoSms(kind: TemplateKind, studentId: string, dedupeKey: string, values: Record<string, string> = {}, paymentId?: string) {
  try {
    if (!smsEnabled()) return false;
    const [template, student] = await Promise.all([
      db.smsTemplate.findUnique({ where: { kind } }),
      db.student.findUnique({ where: { id: studentId }, select: { fullName: true, studentNo: true, phone: true, branch: { select: { name: true } } } }),
    ]);
    if (!template?.enabled || !student || !canReceiveSms(student.phone)) return false;
    const body = fillText(template.body, { name: student.fullName, studentNo: student.studentNo, branch: student.branch.name, ...(await officeValues()), ...values });
    const created = await db.smsMessage.createMany({ data: [{ kind, phone: student.phone, body, studentId, paymentId, dedupeKey }], skipDuplicates: true });
    if (created.count) kick();
    return created.count > 0;
  } catch (err) {
    logger.error({ err, kind, studentId }, 'Automatic SMS could not be queued');
    return false;
  }
}

/** One welcome per student; a phone number gets at most one a day, so sign-up cannot be used to flood someone. */
export async function welcomeSms(student: { id: string; phone: string | null }) {
  if (!student.phone || !smsEnabled()) return;
  const recent = await db.smsMessage.count({ where: { kind: 'WELCOME', phone: student.phone, createdAt: { gt: new Date(Date.now() - 86400_000) } } });
  if (!recent) await autoSms('WELCOME', student.id, `welcome:${student.id}`);
}

/** Sends the password link straight away. The stored copy hides the link because it gives access to the account. */
export async function sendAccountLink(actorId: string, studentId: string, link: string) {
  try {
    if (!smsEnabled()) return false;
    const [template, student] = await Promise.all([
      db.smsTemplate.findUnique({ where: { kind: 'ACCOUNT_LINK' } }),
      db.student.findUniqueOrThrow({ where: { id: studentId }, select: { fullName: true, studentNo: true, phone: true } }),
    ]);
    if (!template?.enabled || !canReceiveSms(student.phone)) return false;
    const values = { name: student.fullName, studentNo: student.studentNo, ...(await officeValues()) };
    const result = await deliverSms(student.phone, fillText(template.body, { ...values, link }));
    await db.smsMessage.create({
      data: { kind: 'ACCOUNT_LINK', phone: student.phone, body: fillText(template.body, { ...values, link: '[private link]' }), studentId, sentById: actorId, attempts: 1, status: result.ok ? 'SENT' : 'FAILED', error: result.error, sentAt: result.ok ? new Date() : null },
    });
    return result.ok;
  } catch (err) {
    logger.error({ err, studentId }, 'Account link SMS failed');
    return false;
  }
}

// ─── Messages written by staff ───

const MAX_RECIPIENTS = 2000;

export interface ManualInput {
  body: string;
  studentIds?: string[];
  filters?: StudentFilters;
  phone?: string;
}

async function recipients(user: AuthUser, input: ManualInput) {
  if (!input.studentIds && !input.filters) return [];
  const where: Prisma.StudentWhereInput = { AND: [studentWhere(user, input.filters ?? {}), ...(input.studentIds ? [{ id: { in: input.studentIds } }] : [])] };
  const found = await db.student.findMany({
    where,
    take: MAX_RECIPIENTS + 1,
    orderBy: { registeredAt: 'desc' },
    select: { id: true, fullName: true, studentNo: true, phone: true, branchId: true, branch: { select: { name: true } }, registrations: { where: { status: { not: 'CANCELLED' } }, select: { balanceMinor: true } } },
  });
  if (found.length > MAX_RECIPIENTS) throw badRequest(`Choose at most ${MAX_RECIPIENTS} students at a time`);
  return found;
}

/** Shows how many students will get the message, and what the first one reads, before anything is sent. */
export async function previewManual(user: AuthUser, input: ManualInput) {
  const { messages, skipped } = await compose(user, input);
  return { recipients: messages.length, skipped, sample: messages[0]?.body ?? '', enabled: smsEnabled() };
}

async function compose(user: AuthUser, input: ManualInput) {
  const wrong = unknownPlaceholders('MANUAL', input.body);
  if (wrong.length) throw badRequest(`Unknown word in braces: {${wrong[0]}}`, [{ path: 'body', message: `Use only ${SMS_PLACEHOLDERS.MANUAL.map((p) => `{${p}}`).join(', ')}` }]);
  const office = await officeValues();
  const students = await recipients(user, input);
  const seen = new Set<string>();
  const messages: { phone: string; body: string; studentId: string | null; branchId: string | null }[] = [];
  let skipped = 0;
  for (const s of students) {
    if (!canReceiveSms(s.phone)) {
      skipped++;
      continue;
    }
    const balance = s.registrations.reduce((sum, r) => sum + (r.balanceMinor ?? 0), 0);
    const body = fillText(input.body, { name: s.fullName, studentNo: s.studentNo, branch: s.branch.name, balance: birr(balance), ...office });
    // Brothers and sisters often share a phone: the same text is sent to it once.
    const key = `${s.phone}|${body}`;
    if (seen.has(key)) continue;
    seen.add(key);
    messages.push({ phone: s.phone, body, studentId: s.id, branchId: s.branchId });
  }
  if (input.phone) {
    if (!canReceiveSms(input.phone)) throw badRequest('This number cannot receive SMS', [{ path: 'phone', message: 'Enter an Ethiopian mobile number' }]);
    if (/\{\w+\}/.test(input.body.replace(/\{(office|officePhone)\}/g, ''))) throw badRequest('Words in braces such as {name} only work for registered students', [{ path: 'body', message: 'Remove the words in braces' }]);
    messages.push({ phone: input.phone, body: fillText(input.body, office), studentId: null, branchId: null });
  }
  return { messages, skipped };
}

export async function sendManual(user: AuthUser, input: ManualInput) {
  if (!smsEnabled()) throw unavailable('SMS is not set up on the server yet');
  const { messages, skipped } = await compose(user, input);
  if (!messages.length) throw badRequest(skipped ? 'None of these students has a phone number that can receive SMS' : 'No student matches this selection');
  await db.$transaction(async (tx) => {
    await tx.smsMessage.createMany({ data: messages.map((m) => ({ kind: 'MANUAL' as const, phone: m.phone, body: m.body, studentId: m.studentId, sentById: user.id })) });
    await audit({ actorId: user.id, action: 'sms.send', entityType: messages.length === 1 && messages[0].studentId ? 'Student' : 'SmsMessage', entityId: messages.length === 1 ? messages[0].studentId : null, metadata: { recipients: messages.length, text: input.body } }, tx);
  });
  kick();
  return { queued: messages.length, skipped };
}

// ─── History ───

export interface SmsFilters {
  search?: string;
  kind?: SmsKind;
  status?: SmsStatus;
  studentId?: string;
  from?: string;
  to?: string;
}

function smsWhere(user: AuthUser, f: SmsFilters): Prisma.SmsMessageWhereInput {
  const and: Prisma.SmsMessageWhereInput[] = [];
  const limit = branchScope(user);
  if (limit) and.push({ OR: [{ student: { branchId: limit } }, { studentId: null, sentById: user.id }] });
  if (f.kind) and.push({ kind: f.kind });
  if (f.status) and.push({ status: f.status });
  if (f.studentId) and.push({ studentId: f.studentId });
  if (f.from) and.push({ createdAt: { gte: startOfOfficeDay(f.from) } });
  if (f.to) and.push({ createdAt: { lt: startOfOfficeDay(addDays(f.to, 1)) } });
  if (f.search) {
    const text = { contains: f.search, mode: 'insensitive' as const };
    const digits = /^[\d\s()+.\-/]+$/.test(f.search) ? f.search.replace(/\D/g, '').replace(/^(00251|251|0)/, '') : '';
    and.push({ OR: [{ student: { fullName: text } }, { student: { studentNo: text } }, { student: { previousStudentNo: text } }, { body: text }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] });
  }
  return { AND: and };
}

export async function listSms(user: AuthUser, q: SmsFilters & { page: number; limit: number }) {
  const where = smsWhere(user, q);
  const [items, total] = await Promise.all([
    db.smsMessage.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(q), include: { student: { select: { id: true, fullName: true, studentNo: true } }, sentBy: { select: { name: true } } } }),
    db.smsMessage.count({ where }),
  ]);
  return new Page(items.map(({ dedupeKey: _, ...m }) => ({ ...m, sentAt: m.status === 'SENT' ? m.sentAt : null })), total, q.page, q.limit);
}

export async function smsStatus(user: AuthUser) {
  const groups = await db.smsMessage.groupBy({ by: ['status'], where: smsWhere(user, {}), _count: { _all: true } });
  const count = (...s: SmsStatus[]) => groups.filter((g) => s.includes(g.status)).reduce((n, g) => n + g._count._all, 0);
  return { enabled: smsEnabled(), autoReminders: await getSetting('sms.autoReminders'), sent: count('SENT'), waiting: count('QUEUED', 'SENDING'), failed: count('FAILED'), placeholders: SMS_PLACEHOLDERS.MANUAL };
}

// ─── Connection ───

let creditCache: { at: number; value: Awaited<ReturnType<typeof geezCredit>> } | undefined;

/** How SMS is set up on the server and the credit left (asked from Geez SMS at most every 5 minutes). */
export async function smsConnection(fresh = false) {
  if (!creditCache || fresh || Date.now() - creditCache.at > 5 * 60_000) creditCache = { at: Date.now(), value: await geezCredit() };
  return { transport: env.SMS_TRANSPORT, enabled: smsEnabled(), shortcode: Boolean(env.GEEZSMS_SHORTCODE_ID), ...creditCache.value, checkedAt: new Date(creditCache.at) };
}

/** Sends one message to any phone to check the set-up. It is not kept in any student's history. */
export async function sendTestSms(user: AuthUser, phoneInput: string) {
  const phone = normalizePhone(phoneInput);
  if (!phone) throw badRequest('Enter a valid phone number', [{ path: 'phone', message: 'For example 0911 234 567' }]);
  if (!smsEnabled()) throw unavailable('SMS is switched off on the server. Set SMS_TRANSPORT to geez and add GEEZSMS_TOKEN.');
  const { office } = await officeValues();
  const result = await deliverSms(phone, `Test message from ${office}. SMS is working.`);
  await audit({ actorId: user.id, action: 'sms.test', entityType: 'Sms', metadata: { phone, ok: result.ok, ...(result.error ? { error: result.error } : {}) } });
  if (!result.ok) throw new AppError(502, 'INTEGRATION_FAILED', `The test SMS was not sent: ${result.error ?? 'unknown reason'}`);
  creditCache = undefined;
  return { sent: true, phone, transport: env.SMS_TRANSPORT };
}

export async function retrySms(user: AuthUser, id: string) {
  if (!smsEnabled()) throw unavailable('SMS is not set up on the server yet');
  const message = await db.smsMessage.findFirst({ where: { AND: [{ id }, smsWhere(user, {})] } });
  if (!message) throw notFound('Message');
  if (message.kind === 'ACCOUNT_LINK') throw invalidState('Create the login link again from the student record instead');
  const retried = await db.smsMessage.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'QUEUED', error: null } });
  if (!retried.count) throw invalidState('Only a failed message can be sent again');
  await audit({ actorId: user.id, action: 'sms.retry', entityType: 'SmsMessage', entityId: id });
  kick();
}

// ─── Templates ───

export async function listTemplates() {
  const rows = await db.smsTemplate.findMany();
  return (Object.keys(DEFAULT_SMS_TEMPLATES) as TemplateKind[]).map((kind) => {
    const row = rows.find((r) => r.kind === kind);
    return { kind, body: row?.body ?? DEFAULT_SMS_TEMPLATES[kind], enabled: row?.enabled ?? false, defaultBody: DEFAULT_SMS_TEMPLATES[kind], placeholders: SMS_PLACEHOLDERS[kind], updatedAt: row?.updatedAt ?? null };
  });
}

export async function updateTemplate(user: AuthUser, kind: TemplateKind, input: { body: string; enabled: boolean }) {
  const wrong = unknownPlaceholders(kind, input.body);
  if (wrong.length) throw badRequest(`Unknown word in braces: {${wrong[0]}}`, [{ path: 'body', message: `Use only ${SMS_PLACEHOLDERS[kind].map((p) => `{${p}}`).join(', ')}` }]);
  if (kind === 'ACCOUNT_LINK' && input.enabled && !input.body.includes('{link}')) throw badRequest('This text must contain {link}', [{ path: 'body', message: 'Add {link} where the password link should appear' }]);
  await db.smsTemplate.upsert({ where: { kind }, create: { kind, ...input, updatedById: user.id }, update: { ...input, updatedById: user.id } });
  await audit({ actorId: user.id, action: 'sms.template', entityType: 'SmsTemplate', entityId: kind, metadata: { ...input } });
  return listTemplates();
}
