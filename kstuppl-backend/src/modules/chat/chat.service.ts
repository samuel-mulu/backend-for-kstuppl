import type { ConversationKind, Prisma, Role } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, can, type AuthUser } from '../../common/auth.js';
import { AppError, badRequest, forbidden, notFound } from '../../common/errors.js';
import { storage } from '../../integrations/storage.js';
import { publish } from '../realtime/bus.js';
import { LISTED, studentUserIds } from '../classes/classes.service.js';

/**
 * Chat for classes, branch staff and two people. Membership is never stored: it is worked out from
 * the data each time, so it can never get out of step when a student joins or leaves a class.
 *
 * - Class chat: the teacher and the class's students who have an account. Staff who manage classes
 *   or attendance at that branch can open it to keep an eye on it and remove messages.
 * - Branch chat: office staff of the branch (and of every branch), and teachers with a class there.
 * - Direct chat: two people. Students start one only with their own teachers; staff and teachers can
 *   write to each other and to students they teach or serve.
 *
 * Live events name nothing but the topic; browsers fetch the new messages through these checks.
 */

type Who = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;

export const MAX_BODY = 4000;
/** Messages one person may send in a minute, over all chats. */
export const RATE_LIMIT = 30;
const PAGE = 30;
const OFFICE_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR'];
const STAFF_ROLES: Role[] = [...OFFICE_ROLES, 'INSTRUCTOR'];

const isOffice = (roles: Role[]) => roles.some((r) => OFFICE_ROLES.includes(r));
const isStaffOrTeacher = (roles: Role[]) => roles.some((r) => STAFF_ROLES.includes(r));
/** The one branch an office account works for, or null for every branch. */
const officeBranch = (user: Who) => branchScope(user);
/** OFFICE, TEACHER or STUDENT: pages show it in the reader's language. */
const roleLabel = (roles: Role[]) => (isOffice(roles) ? 'OFFICE' : roles.includes('INSTRUCTOR') ? 'TEACHER' : 'STUDENT');

const activeClass = { isActive: true } satisfies Prisma.ClassGroupWhereInput;
const studentOf = (userId: string): Prisma.ClassGroupWhereInput => ({ members: { some: { registration: { status: { in: LISTED }, student: { userId } } } } });

// ─── Who belongs ───

/** Staff who may watch over a class chat: they manage classes or attendance at its branch. */
async function classModerator(user: Who, branchId: string) {
  if (!(await can(user as AuthUser, 'classes.manage')) && !(await can(user as AuthUser, 'attendance.manage'))) return false;
  const limit = branchScope(user);
  return !limit || limit === branchId;
}

function inBranchAsOffice(user: Who, branchId: string) {
  if (!isOffice(user.roles)) return false;
  const limit = officeBranch(user);
  return !limit || limit === branchId;
}

async function teachesAt(userId: string, branchId: string) {
  return Boolean(await db.classGroup.findFirst({ where: { ...activeClass, teacherId: userId, branchId }, select: { id: true } }));
}

/** Whether one of the people teaches the other (a current student of one of their classes). */
async function teaches(teacherId: string, studentUserId: string) {
  return Boolean(await db.classGroup.findFirst({ where: { ...activeClass, teacherId, ...studentOf(studentUserId) }, select: { id: true } }));
}

type Access = { conversation: ConversationRow; moderator: boolean; member: boolean };
const conversationSelect = {
  id: true,
  kind: true,
  classId: true,
  branchId: true,
  userAId: true,
  userBId: true,
  lastMessageAt: true,
  class: { select: { id: true, name: true, branchId: true, teacherId: true, isActive: true, program: { select: { name: true } }, branch: { select: { name: true } } } },
  branch: { select: { id: true, name: true } },
  userA: { select: { id: true, name: true, roles: { select: { role: true } } } },
  userB: { select: { id: true, name: true, roles: { select: { role: true } } } },
} satisfies Prisma.ConversationSelect;
type ConversationRow = Prisma.ConversationGetPayload<{ select: typeof conversationSelect }>;

/** Whether this person may read and write in the chat, and remove other people's messages. Strangers get a 404. */
async function access(user: Who, conversationId: string): Promise<Access> {
  const conversation = await db.conversation.findUnique({ where: { id: conversationId }, select: conversationSelect });
  if (!conversation) throw notFound('Chat');
  if (conversation.kind === 'DIRECT') {
    if (conversation.userAId !== user.id && conversation.userBId !== user.id) throw notFound('Chat');
    return { conversation, moderator: false, member: true };
  }
  if (conversation.kind === 'CLASS') {
    const cls = conversation.class!;
    const teacher = cls.teacherId === user.id;
    const student = !teacher && Boolean(await db.classGroup.findFirst({ where: { id: cls.id, ...studentOf(user.id) }, select: { id: true } }));
    const moderator = teacher || (await classModerator(user, cls.branchId));
    if (!teacher && !student && !moderator) throw notFound('Chat');
    return { conversation, moderator, member: teacher || student };
  }
  const branchId = conversation.branchId!;
  const office = inBranchAsOffice(user, branchId);
  if (!office && !(user.roles.includes('INSTRUCTOR') && (await teachesAt(user.id, branchId)))) throw notFound('Chat');
  // Administrators keep the branch chats tidy; everyone removes their own messages.
  return { conversation, moderator: user.roles.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN'), member: true };
}

/** Accounts to tell about a new message: every member, and staff who opened the chat before. */
async function audience(c: ConversationRow): Promise<string[]> {
  const ids = new Set<string>();
  if (c.kind === 'DIRECT') [c.userAId, c.userBId].forEach((id) => id && ids.add(id));
  if (c.kind === 'CLASS') {
    ids.add(c.class!.teacherId);
    for (const id of await studentUserIds(c.class!.id)) ids.add(id);
  }
  if (c.kind === 'BRANCH') {
    const branchId = c.branchId!;
    const [office, teachers] = await Promise.all([
      db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: { in: OFFICE_ROLES } } }, OR: [{ staffBranchId: null }, { staffBranchId: branchId }, { roles: { some: { role: 'SUPER_ADMIN' } } }] }, select: { id: true } }),
      db.classGroup.findMany({ where: { ...activeClass, branchId }, select: { teacherId: true } }),
    ]);
    office.forEach((u) => ids.add(u.id));
    teachers.forEach((t) => ids.add(t.teacherId));
  }
  for (const r of await db.conversationRead.findMany({ where: { conversationId: c.id }, select: { userId: true } })) ids.add(r.userId);
  return [...ids];
}

// ─── Opening chats ───

/** The chat of a class, created the first time it is opened. */
export async function classChat(user: Who, classId: string) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { id: true } });
  if (!cls) throw notFound('Class');
  const c = await db.conversation.upsert({ where: { classId }, create: { kind: 'CLASS', classId }, update: {}, select: { id: true } });
  await access(user, c.id);
  return c;
}

/** The staff chat of a branch. */
export async function branchChat(user: Who, branchId: string) {
  const branch = await db.branch.findUnique({ where: { id: branchId }, select: { id: true } });
  if (!branch) throw notFound('Branch');
  const c = await db.conversation.upsert({ where: { branchId }, create: { kind: 'BRANCH', branchId }, update: {}, select: { id: true } });
  await access(user, c.id);
  return c;
}

/** Whether this person may start a chat with the other. */
async function mayStart(me: Who, other: { id: string; roles: Role[]; branchId: string | null }) {
  if (me.id === other.id) return false;
  const meStaff = isStaffOrTeacher(me.roles);
  const otherStaff = isStaffOrTeacher(other.roles);
  if (meStaff && otherStaff) return true;
  if (!meStaff) return otherStaff && (await teaches(other.id, me.id));
  // Staff writing to a student: their teacher, or the office of the student's branch.
  if (await teaches(me.id, other.id)) return true;
  if (!isOffice(me.roles)) return false;
  const limit = officeBranch(me);
  return !limit || other.branchId === limit;
}

async function person(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, status: true, roles: { select: { role: true } }, student: { select: { branchId: true } } } });
  if (!u || u.status !== 'ACTIVE') return null;
  return { id: u.id, name: u.name, roles: u.roles.map((r) => r.role), branchId: u.student?.branchId ?? null };
}

/** The direct chat with another person, created when first needed. */
export async function directChat(user: Who, otherId: string) {
  const other = await person(otherId);
  const [userAId, userBId] = [user.id, otherId].sort();
  const existing = await db.conversation.findUnique({ where: { userAId_userBId: { userAId, userBId } }, select: { id: true } });
  if (existing) return existing;
  if (!other || !(await mayStart(user, other))) throw forbidden('You cannot start a chat with this person');
  return db.conversation.upsert({ where: { userAId_userBId: { userAId, userBId } }, create: { kind: 'DIRECT', userAId, userBId }, update: {}, select: { id: true } });
}

/** People this person may start a chat with, matching a name. */
export async function contacts(user: Who, q?: string) {
  const name = q?.trim() ? { contains: q.trim(), mode: 'insensitive' as const } : undefined;
  const select = { id: true, name: true, roles: { select: { role: true } } } as const;
  const map = (rows: { id: string; name: string; roles: { role: Role }[] }[]) => rows.filter((u) => u.id !== user.id).map((u) => ({ id: u.id, name: u.name, role: roleLabel(u.roles.map((r) => r.role)) }));
  const active = { status: 'ACTIVE' as const, ...(name ? { name } : {}) };

  if (!isStaffOrTeacher(user.roles)) {
    const teachers = await db.user.findMany({ where: { ...active, classesTaught: { some: { ...activeClass, ...studentOf(user.id) } } }, select, orderBy: { name: 'asc' }, take: 20 });
    return map(teachers);
  }
  const limit = officeBranch(user);
  const studentWhere: Prisma.UserWhereInput[] = [{ student: { registrations: { some: { status: { in: LISTED }, classes: { some: { class: { ...activeClass, teacherId: user.id } } } } } } }];
  if (isOffice(user.roles)) studentWhere.push(limit ? { student: { branchId: limit } } : { student: { isNot: null } });
  const [staff, students] = await Promise.all([
    db.user.findMany({ where: { ...active, roles: { some: { role: { in: STAFF_ROLES } } } }, select, orderBy: { name: 'asc' }, take: 20 }),
    db.user.findMany({ where: { ...active, roles: { none: { role: { in: STAFF_ROLES } } }, OR: studentWhere }, select, orderBy: { name: 'asc' }, take: 20 }),
  ]);
  return [...map(staff), ...map(students)].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 20);
}

// ─── My chats ───

/** The chat's name: the class, the branch, or the other person (with their role). */
function title(c: ConversationRow, me: string) {
  if (c.kind === 'CLASS') return { title: c.class!.name, subtitle: `${c.class!.program.name} · ${c.class!.branch.name}`, role: null };
  if (c.kind === 'BRANCH') return { title: c.branch!.name, subtitle: null, role: null };
  const other = c.userAId === me ? c.userB : c.userA;
  return { title: other?.name ?? '—', subtitle: null, role: other ? roleLabel(other.roles.map((r) => r.role)) : null };
}

/** Makes sure the class and branch chats this person belongs to exist, so they can be listed. */
async function ensureMine(user: Who) {
  const classes = await db.classGroup.findMany({ where: { ...activeClass, OR: [{ teacherId: user.id }, studentOf(user.id)] }, select: { id: true } });
  let branches: { id: string }[] = [];
  if (isOffice(user.roles)) {
    const limit = officeBranch(user);
    branches = await db.branch.findMany({ where: { isActive: true, ...(limit ? { id: limit } : {}) }, select: { id: true } });
  }
  if (user.roles.includes('INSTRUCTOR')) {
    const taught = await db.classGroup.findMany({ where: { ...activeClass, teacherId: user.id }, select: { branchId: true }, distinct: ['branchId'] });
    branches = [...branches, ...taught.map((t) => ({ id: t.branchId }))];
  }
  await db.conversation.createMany({
    data: [...classes.map((c) => ({ kind: 'CLASS' as ConversationKind, classId: c.id })), ...[...new Set(branches.map((b) => b.id))].map((id) => ({ kind: 'BRANCH' as ConversationKind, branchId: id }))],
    skipDuplicates: true,
  });
  return { classIds: classes.map((c) => c.id), branchIds: [...new Set(branches.map((b) => b.id))] };
}

async function unread(conversationId: string, userId: string, since: Date | null | undefined) {
  return db.chatMessage.count({ where: { conversationId, senderId: { not: userId }, deletedAt: null, ...(since ? { createdAt: { gt: since } } : {}) } });
}

/** My chats, newest first, with the last message and how many I have not read. */
export async function myConversations(user: Who) {
  const { classIds, branchIds } = await ensureMine(user);
  const opened = await db.conversationRead.findMany({ where: { userId: user.id }, select: { conversationId: true, lastReadAt: true } });
  const readAt = new Map(opened.map((r) => [r.conversationId, r.lastReadAt]));
  const rows = await db.conversation.findMany({
    where: { OR: [{ classId: { in: classIds } }, { branchId: { in: branchIds } }, { userAId: user.id }, { userBId: user.id }, { id: { in: opened.map((r) => r.conversationId) } }] },
    select: { ...conversationSelect, messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true, deletedAt: true, createdAt: true, senderId: true, sender: { select: { name: true } }, asset: { select: { fileName: true } } } } },
  });
  // A direct chat shows once someone wrote in it; a chat opened by staff stays while they can still see it.
  const visible = rows.filter((c) => c.kind !== 'DIRECT' || c.messages.length);
  const items = await Promise.all(
    visible.map(async (c) => {
      const last = c.messages[0];
      return {
        id: c.id,
        kind: c.kind,
        ...title(c, user.id),
        classId: c.classId,
        branchId: c.branchId,
        lastMessageAt: c.lastMessageAt,
        lastMessage: last ? { text: last.deletedAt ? '' : last.body, file: last.deletedAt ? null : (last.asset?.fileName ?? null), removed: Boolean(last.deletedAt), mine: last.senderId === user.id, sender: last.sender.name, at: last.createdAt } : null,
        unread: await unread(c.id, user.id, readAt.get(c.id)),
      };
    }),
  );
  return items.sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0) || a.title.localeCompare(b.title));
}

/** Unread messages over all my chats, for the badge in the top bar. */
export async function unreadTotal(user: Who) {
  const list = await myConversations(user);
  return { count: list.reduce((n, c) => n + c.unread, 0), chats: list.filter((c) => c.unread).length };
}

/** A chat's name and the people in it. */
export async function conversation(user: Who, id: string) {
  const { conversation: c, moderator, member } = await access(user, id);
  const people = new Set(await audience(c));
  const users = await db.user.findMany({ where: { id: { in: [...people] }, status: 'ACTIVE' }, select: { id: true, name: true, roles: { select: { role: true } } }, orderBy: { name: 'asc' } });
  return {
    id: c.id,
    kind: c.kind,
    ...title(c, user.id),
    classId: c.classId,
    branchId: c.branchId,
    canModerate: moderator,
    /** Staff watching a class chat they do not belong to. */
    watching: !member,
    people: users.map((u) => ({ id: u.id, name: u.name, role: roleLabel(u.roles.map((r) => r.role)) })),
  };
}

// ─── Messages ───

const messageSelect = {
  id: true,
  body: true,
  createdAt: true,
  deletedAt: true,
  senderId: true,
  sender: { select: { id: true, name: true } },
  deletedBy: { select: { name: true } },
  asset: { select: { id: true, fileName: true, contentType: true, sizeBytes: true, storageKey: true } },
} satisfies Prisma.ChatMessageSelect;
type MessageRow = Prisma.ChatMessageGetPayload<{ select: typeof messageSelect }>;

async function present(m: MessageRow, user: Who, moderator: boolean) {
  const removed = Boolean(m.deletedAt);
  return {
    id: m.id,
    sender: m.sender,
    mine: m.senderId === user.id,
    body: removed ? '' : m.body,
    createdAt: m.createdAt,
    removed,
    removedBy: removed ? (m.deletedBy?.name ?? null) : null,
    // A short-lived link, made after the membership check above.
    file: !removed && m.asset ? { name: m.asset.fileName, type: m.asset.contentType, size: m.asset.sizeBytes, url: await storage.downloadUrl(m.asset.storageKey, m.asset.fileName, m.asset.contentType) } : null,
    canRemove: !removed && (m.senderId === user.id || moderator),
  };
}

/** Messages of a chat, oldest first, a page at a time going back. */
export async function messages(user: Who, id: string, before?: string) {
  const { moderator } = await access(user, id);
  const rows = await db.chatMessage.findMany({
    where: { conversationId: id, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE + 1,
    select: messageSelect,
  });
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE).reverse();
  return { messages: await Promise.all(page.map((m) => present(m, user, moderator))), hasMore: more };
}

/** Marks a chat as read up to now. */
export async function markRead(user: Who, id: string) {
  await access(user, id);
  const now = new Date();
  await db.conversationRead.upsert({ where: { conversationId_userId: { conversationId: id, userId: user.id } }, create: { conversationId: id, userId: user.id, lastReadAt: now }, update: { lastReadAt: now } });
  publish({ topic: 'chat', userId: user.id });
}

export async function send(user: Who, id: string, input: { body?: string; assetId?: string }) {
  const { conversation: c, moderator } = await access(user, id);
  const body = (input.body ?? '').trim();
  if (!body && !input.assetId) throw badRequest('Write a message or add a file');
  if (body.length > MAX_BODY) throw badRequest(`Messages can be at most ${MAX_BODY} characters`);
  if (c.kind === 'CLASS' && !c.class!.isActive) throw forbidden('This class has ended, so its chat is read-only');
  const recent = await db.chatMessage.count({ where: { senderId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
  if (recent >= RATE_LIMIT) throw new AppError(429, 'RATE_LIMITED', 'You are sending messages too fast. Wait a minute and try again.');
  if (input.assetId) {
    const asset = await db.mediaAsset.findUnique({ where: { id: input.assetId }, select: { ownerId: true, purpose: true, status: true, chatMessage: { select: { id: true } } } });
    if (!asset || asset.ownerId !== user.id || asset.purpose !== 'CHAT_ATTACHMENT' || asset.status !== 'READY' || asset.chatMessage) throw badRequest('This file cannot be sent. Upload it again.');
  }
  const message = await db.$transaction(async (tx) => {
    const created = await tx.chatMessage.create({ data: { conversationId: id, senderId: user.id, body, assetId: input.assetId ?? null }, select: messageSelect });
    await tx.conversation.update({ where: { id }, data: { lastMessageAt: created.createdAt } });
    await tx.conversationRead.upsert({ where: { conversationId_userId: { conversationId: id, userId: user.id } }, create: { conversationId: id, userId: user.id, lastReadAt: created.createdAt }, update: { lastReadAt: created.createdAt } });
    return created;
  });
  publish(...(await audience(c)).map((userId) => ({ topic: 'chat' as const, userId })));
  return present(message, user, moderator);
}

/** Removes a message: its text and file are gone, a "Message removed" line stays. */
export async function remove(user: Who, messageId: string) {
  const message = await db.chatMessage.findUnique({ where: { id: messageId }, select: { id: true, conversationId: true, senderId: true, deletedAt: true, assetId: true, asset: { select: { storageKey: true } } } });
  if (!message) throw notFound('Message');
  const { conversation: c, moderator } = await access(user, message.conversationId);
  if (message.deletedAt) return;
  const own = message.senderId === user.id;
  if (!own && !moderator) throw forbidden('You can only remove your own messages');
  await db.$transaction(async (tx) => {
    await tx.chatMessage.update({ where: { id: messageId }, data: { deletedAt: new Date(), deletedById: user.id, body: '', assetId: null } });
    if (message.assetId) await tx.mediaAsset.delete({ where: { id: message.assetId } });
    if (!own) await audit({ actorId: user.id, action: 'chat.remove', entityType: 'ChatMessage', entityId: messageId, metadata: { conversationId: c.id, senderId: message.senderId } }, tx);
  });
  if (message.asset) await storage.remove(message.asset.storageKey).catch(() => undefined);
  publish(...(await audience(c)).map((userId) => ({ topic: 'chat' as const, userId })));
}
