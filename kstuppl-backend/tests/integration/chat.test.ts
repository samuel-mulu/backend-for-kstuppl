import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { invalidatePermissionCache } from '../../src/common/permissions.js';
import { RATE_LIMIT } from '../../src/modules/chat/chat.service.js';
import { OWNER, api, bearer, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
let owner: Session;
let teacher: Session;
let otherTeacher: Session;
let shire: Session;
let mekelle: Session;
let liya: Session;
let abel: Session;
let sara: Session;
let branches: { id: string; code: string }[];
let cls: { id: string };
const branch = (code: string) => branches.find((b) => b.code === code)!.id;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c50000000049454e44ae426082', 'hex');

async function invite(role: 'REGISTRAR' | 'INSTRUCTOR', email: string, branchId: string | null = null) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Chat ${email.split('@')[0]}`, email, role, branchId });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Chat-Test-Pass-2026' });
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

/** An office student with an account, registered for the program at a branch. */
async function student(name: string, code: string, programId: string) {
  const phone = nextPhone();
  const res = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: name, phone, branchId: branch(code), program: { programId, plan: 'MONTHLY' } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const detail = (await api.get(`${v1}/admin/students/${res.body.data.id}`).set(bearer(owner)).expect(200)).body.data;
  const session = await register(name, null, 'Learner-Pass-2026', { phone, branchId: branch(code) });
  return { session, registrationId: detail.registrations[0].id as string };
}

const open = async (as: Session, path: string, body?: object) => (await api.post(`${v1}/chat/${path}`).set(bearer(as)).send(body ?? {}).expect(200)).body.data.id as string;
const send = (as: Session, id: string, body: object) => api.post(`${v1}/chat/conversations/${id}/messages`).set(bearer(as)).send(body);
const read = (as: Session, id: string) => api.get(`${v1}/chat/conversations/${id}/messages`).set(bearer(as));
const list = async (as: Session) => (await api.get(`${v1}/chat/conversations`).set(bearer(as)).expect(200)).body.data as { id: string; kind: string; title: string; unread: number; lastMessage: { text: string; sender: string; mine: boolean } | null }[];

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  const current = (await db.rolePermission.findMany({ where: { role: 'REGISTRAR' } })).map((p) => p.permission);
  await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...new Set([...current, 'attendance.manage'])] }).expect(200);
  invalidatePermissionCache();
  teacher = await invite('INSTRUCTOR', 'chat-teacher@kstuppl.test');
  otherTeacher = await invite('INSTRUCTOR', 'chat-other-teacher@kstuppl.test');
  shire = await invite('REGISTRAR', 'chat-shire@kstuppl.test', branch('SH'));
  mekelle = await invite('REGISTRAR', 'chat-mekelle@kstuppl.test', branch('MK'));

  const program = (await api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: `Chat Program ${Date.now()}`, registrationFeeMinor: 0, feeMinor: 100_000, monthlyFeeMinor: 50_000, durationMonths: 2, selfRegistration: false }).expect(201)).body.data;
  cls = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Chat class', programId: program.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn: addDays(today(), -7) }).expect(201)).body.data;
  const l = await student('Liya Chat', 'SH', program.id);
  const a = await student('Abel Chat', 'SH', program.id);
  const s = await student('Sara Chat', 'MK', program.id);
  [liya, abel, sara] = [l.session, a.session, s.session];
  await api.post(`${v1}/admin/classes/${cls.id}/members`).set(bearer(owner)).send({ registrationIds: [l.registrationId, a.registrationId] }).expect(201);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('class chat', () => {
  let chat: string;

  it('belongs to the teacher and the class’s students, and keeps others out', async () => {
    chat = await open(teacher, `classes/${cls.id}`);
    expect(await open(liya, `classes/${cls.id}`)).toBe(chat);
    expect((await api.post(`${v1}/chat/classes/${cls.id}`).set(bearer(sara))).status).toBe(404);
    expect((await api.post(`${v1}/chat/classes/${cls.id}`).set(bearer(otherTeacher))).status).toBe(404);
    expect((await read(sara, chat)).status).toBe(404);
    expect((await send(mekelle, chat, { body: 'Hello?' })).status).toBe(404);

    const info = (await api.get(`${v1}/chat/conversations/${chat}`).set(bearer(liya)).expect(200)).body.data;
    expect(info).toMatchObject({ kind: 'CLASS', title: 'Chat class', canModerate: false, watching: false });
    expect(info.people.map((p: { name: string }) => p.name)).toEqual(['Abel Chat', 'Chat chat-teacher', 'Liya Chat']);
  });

  it('delivers messages, counts unread ones and marks them read', async () => {
    const sent = await send(teacher, chat, { body: '  Bring your laptops tomorrow  ' }).expect(201);
    expect(sent.body.data).toMatchObject({ body: 'Bring your laptops tomorrow', mine: true, canRemove: true, file: null });
    await send(liya, chat, { body: 'OK, thank you' }).expect(201);
    expect((await send(liya, chat, { body: '   ' })).status).toBe(400);

    const abelChats = await list(abel);
    expect(abelChats.find((c) => c.id === chat)).toMatchObject({ unread: 2, lastMessage: { text: 'OK, thank you', sender: 'Liya Chat' } });
    expect((await api.get(`${v1}/chat/unread`).set(bearer(abel)).expect(200)).body.data.count).toBeGreaterThanOrEqual(2);
    const page = (await read(abel, chat).expect(200)).body.data;
    expect(page.messages.map((m: { body: string }) => m.body)).toEqual(['Bring your laptops tomorrow', 'OK, thank you']);
    expect(page.messages.every((m: { canRemove: boolean }) => !m.canRemove)).toBe(true);
    await api.post(`${v1}/chat/conversations/${chat}/read`).set(bearer(abel)).expect(204);
    expect((await list(abel)).find((c) => c.id === chat)?.unread).toBe(0);
  });

  it('sends photos and files, checking whose upload it is', async () => {
    const upload = (await api.post(`${v1}/media/uploads`).set(bearer(liya)).send({ purpose: 'CHAT_ATTACHMENT', fileName: 'homework.png', contentType: 'image/png', sizeBytes: PNG.length }).expect(201)).body.data;
    await api.put(`${v1}/${upload.upload.url}`).set('Content-Type', 'image/png').send(PNG).expect(200);
    const asset = (await api.post(`${v1}/media/${upload.asset.id}/complete`).set(bearer(liya)).expect(200)).body.data;

    // Someone else's upload cannot be sent.
    expect((await send(abel, chat, { assetId: asset.id })).status).toBe(400);
    const sent = (await send(liya, chat, { assetId: asset.id }).expect(201)).body.data;
    expect(sent.file).toMatchObject({ name: 'homework.png', type: 'image/png', size: PNG.length });
    // The same file cannot be attached twice.
    expect((await send(liya, chat, { assetId: asset.id })).status).toBe(400);

    const seen = (await read(teacher, chat).expect(200)).body.data.messages.at(-1);
    const file = await api.get(seen.file.url.replace('/api/backend', v1)).expect(200);
    expect(Buffer.from(file.body).subarray(0, 8)).toEqual(PNG.subarray(0, 8));
    expect((await api.post(`${v1}/media/uploads`).set(bearer(liya)).send({ purpose: 'CHAT_ATTACHMENT', fileName: 'big.pdf', contentType: 'application/pdf', sizeBytes: 11 * 1024 * 1024 })).status).toBe(413);
  });

  it('lets people remove their own messages and the teacher and branch staff remove any', async () => {
    const mine = (await send(abel, chat, { body: 'Wrong chat, sorry' }).expect(201)).body.data;
    expect((await api.delete(`${v1}/chat/messages/${mine.id}`).set(bearer(liya))).status).toBe(403);
    await api.delete(`${v1}/chat/messages/${mine.id}`).set(bearer(abel)).expect(204);

    const rude = (await send(liya, chat, { body: 'Something rude' }).expect(201)).body.data;
    await api.delete(`${v1}/chat/messages/${rude.id}`).set(bearer(teacher)).expect(204);

    // Attendance staff of the branch can watch over the chat; staff of another branch cannot see it.
    const watched = (await api.get(`${v1}/chat/conversations/${chat}`).set(bearer(shire)).expect(200)).body.data;
    expect(watched).toMatchObject({ canModerate: true, watching: true });
    const photo = (await read(shire, chat).expect(200)).body.data.messages.find((m: { file: unknown }) => m.file);
    await api.delete(`${v1}/chat/messages/${photo.id}`).set(bearer(shire)).expect(204);
    expect((await read(mekelle, chat)).status).toBe(404);

    const after = (await read(liya, chat).expect(200)).body.data.messages;
    const removed = after.filter((m: { removed: boolean }) => m.removed);
    expect(removed).toHaveLength(3);
    expect(removed.every((m: { body: string; file: unknown }) => m.body === '' && m.file === null)).toBe(true);
    expect(await db.mediaAsset.count({ where: { fileName: 'homework.png' } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: 'chat.remove', actorId: { in: [teacher.user.id, shire.user.id] } } })).toBe(2);
  });
});

describe('branch chat and direct messages', () => {
  it('gathers the branch’s office staff and teachers', async () => {
    const chat = await open(shire, `branches/${branch('SH')}`);
    expect(await open(teacher, `branches/${branch('SH')}`)).toBe(chat);
    expect((await api.post(`${v1}/chat/branches/${branch('SH')}`).set(bearer(mekelle))).status).toBe(404);
    expect((await api.post(`${v1}/chat/branches/${branch('SH')}`).set(bearer(liya))).status).toBe(404);
    expect((await api.post(`${v1}/chat/branches/${branch('SH')}`).set(bearer(otherTeacher))).status).toBe(404);
    await send(shire, chat, { body: 'Staff meeting at 5' }).expect(201);
    expect((await list(teacher)).find((c) => c.id === chat)).toMatchObject({ kind: 'BRANCH', title: 'Shire', unread: 1 });
    expect((await list(mekelle)).some((c) => c.id === chat)).toBe(false);
  });

  it('lets students start chats only with their own teachers', async () => {
    const contacts = (await api.get(`${v1}/chat/contacts`).set(bearer(liya)).expect(200)).body.data;
    expect(contacts).toEqual([expect.objectContaining({ id: teacher.user.id, role: 'TEACHER' })]);
    expect((await api.post(`${v1}/chat/direct`).set(bearer(liya)).send({ userId: otherTeacher.user.id })).status).toBe(403);
    expect((await api.post(`${v1}/chat/direct`).set(bearer(liya)).send({ userId: abel.user.id })).status).toBe(403);
    expect((await api.post(`${v1}/chat/direct`).set(bearer(liya)).send({ userId: shire.user.id })).status).toBe(403);

    const dm = await open(liya, 'direct', { userId: teacher.user.id });
    expect(await open(teacher, 'direct', { userId: liya.user.id })).toBe(dm);
    await send(liya, dm, { body: 'Can I come late on Friday?' }).expect(201);
    expect((await list(teacher)).find((c) => c.id === dm)).toMatchObject({ kind: 'DIRECT', title: 'Liya Chat', unread: 1 });
    expect((await read(abel, dm)).status).toBe(404);
  });

  it('lets staff write to each other and to students of their branch', async () => {
    const found = (await api.get(`${v1}/chat/contacts?q=chat`).set(bearer(shire)).expect(200)).body.data.map((c: { name: string }) => c.name);
    expect(found).toEqual(expect.arrayContaining(['Liya Chat', 'Chat chat-teacher', 'Chat chat-mekelle']));
    expect(found).not.toContain('Sara Chat');
    expect((await api.post(`${v1}/chat/direct`).set(bearer(shire)).send({ userId: sara.user.id })).status).toBe(403);
    await open(mekelle, 'direct', { userId: sara.user.id });
    await open(shire, 'direct', { userId: otherTeacher.user.id });
    // An empty direct chat stays out of the list until someone writes.
    expect((await list(otherTeacher)).some((c) => c.kind === 'DIRECT')).toBe(false);
  });

  it('slows down someone who sends too many messages', async () => {
    const dm = await open(otherTeacher, 'direct', { userId: shire.user.id });
    const already = await db.chatMessage.count({ where: { senderId: otherTeacher.user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    for (let i = already; i < RATE_LIMIT; i++) await send(otherTeacher, dm, { body: `Message ${i}` }).expect(201);
    const blocked = await send(otherTeacher, dm, { body: 'One too many' });
    expect(blocked.status).toBe(429);
  });
});
