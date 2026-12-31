import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, today } from '../../src/common/dates.js';
import { db } from '../../src/config/db.js';
import { invalidatePermissionCache } from '../../src/common/permissions.js';
import { OWNER, api, bearer, login, nextPhone, register, tokenFrom, type Session } from '../helpers.js';

const v1 = '/api/v1';
let owner: Session;
let teacher: Session;
let otherTeacher: Session;
let shire: Session;
let mekelle: Session;
let liya: Session; // in the class (program A, Shire)
let sara: Session; // program A at Mekelle, not in the class
let ben: Session; // program B only
let plain: Session; // signed up, no program
let branches: { id: string; code: string }[];
let programA: { id: string };
let programB: { id: string };
let cls: { id: string };
let otherCls: { id: string };
let saraRegistration: string;
const branch = (code: string) => branches.find((b) => b.code === code)!.id;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

async function invite(role: 'REGISTRAR' | 'INSTRUCTOR', email: string, branchId: string | null = null) {
  const res = await api.post(`${v1}/admin/invitations`).set(bearer(owner)).send({ name: `Lib ${email.split('@')[0]}`, email, role, branchId });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const accepted = await api.post(`${v1}/auth/accept-invite`).send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Library-Test-Pass-2026' });
  return { token: accepted.body.data.accessToken, refreshToken: accepted.body.data.refreshToken, user: accepted.body.data.user } as Session;
}

async function student(name: string, code: string, programId: string) {
  const phone = nextPhone();
  const res = await api.post(`${v1}/admin/students`).set(bearer(owner)).send({ fullName: name, phone, branchId: branch(code), program: { programId, plan: 'MONTHLY' } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const detail = (await api.get(`${v1}/admin/students/${res.body.data.id}`).set(bearer(owner)).expect(200)).body.data;
  const session = await register(name, null, 'Learner-Pass-2026', { phone, branchId: branch(code) });
  return { session, registrationId: detail.registrations[0].id as string };
}

async function uploadPdf(as: Session, fileName = 'book.pdf') {
  const upload = (await api.post(`${v1}/media/uploads`).set(bearer(as)).send({ purpose: 'LIBRARY_FILE', fileName, contentType: 'application/pdf', sizeBytes: PDF.length }).expect(201)).body.data;
  await api.put(`${v1}/${upload.upload.url}`).set('Content-Type', 'application/pdf').send(PDF).expect(200);
  return (await api.post(`${v1}/media/${upload.asset.id}/complete`).set(bearer(as)).expect(200)).body.data.id as string;
}

const add = (as: Session, body: object) => api.post(`${v1}/library/items`).set(bearer(as)).send(body);
const titles = async (as: Session, query: Record<string, string> = {}) =>
  ((await api.get(`${v1}/library`).set(bearer(as)).query({ limit: 100, ...query }).expect(200)).body.data as { title: string }[]).map((i) => i.title).filter((t) => t.startsWith('Lib ')).sort();

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
  branches = (await api.get(`${v1}/admin/office/options`).set(bearer(owner)).expect(200)).body.data.branches;
  // Registrars here look after attendance (so they may see class materials of their branch).
  const current = (await db.rolePermission.findMany({ where: { role: 'REGISTRAR' } })).map((p) => p.permission);
  await api.put(`${v1}/admin/permissions`).set(bearer(owner)).send({ role: 'REGISTRAR', permissions: [...new Set([...current.filter((p) => p !== 'classes.manage'), 'attendance.manage'])] }).expect(200);
  invalidatePermissionCache();
  teacher = await invite('INSTRUCTOR', 'lib-teacher@kstuppl.test');
  otherTeacher = await invite('INSTRUCTOR', 'lib-other-teacher@kstuppl.test');
  shire = await invite('REGISTRAR', 'lib-shire@kstuppl.test', branch('SH'));
  mekelle = await invite('REGISTRAR', 'lib-mekelle@kstuppl.test', branch('MK'));

  const program = (name: string) => api.post(`${v1}/admin/programs`).set(bearer(owner)).send({ name: `${name} ${Date.now()}`, registrationFeeMinor: 0, feeMinor: 100_000, monthlyFeeMinor: 50_000, durationMonths: 2, selfRegistration: false });
  programA = (await program('Library A').expect(201)).body.data;
  programB = (await program('Library B').expect(201)).body.data;
  const startsOn = addDays(today(), -7);
  cls = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Library class', programId: programA.id, branchId: branch('SH'), teacherId: teacher.user.id, startsOn }).expect(201)).body.data;
  otherCls = (await api.post(`${v1}/admin/classes`).set(bearer(owner)).send({ name: 'Other library class', programId: programB.id, branchId: branch('MK'), teacherId: otherTeacher.user.id, startsOn }).expect(201)).body.data;
  const l = await student('Liya Library', 'SH', programA.id);
  const s = await student('Sara Library', 'MK', programA.id);
  const b = await student('Ben Library', 'MK', programB.id);
  [liya, sara, ben] = [l.session, s.session, b.session];
  saraRegistration = s.registrationId;
  plain = await register('Plain Library', null, 'Learner-Pass-2026', { phone: nextPhone(), branchId: branch('SH') });
  await api.post(`${v1}/admin/classes/${cls.id}/members`).set(bearer(owner)).send({ registrationIds: [l.registrationId] }).expect(201);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('who sees what', () => {
  let classItem: string;
  let link: string;

  it('shows each item only to its audience', async () => {
    const asset = await uploadPdf(owner, 'Ethiopian history.pdf');
    await add(owner, { title: 'Lib Everyone', kind: 'FILE', assetId: asset, audience: 'ALL', author: 'Bahru Zewde' }).expect(201);
    await add(owner, { title: 'Lib Staff', kind: 'LINK', url: 'https://example.org/staff-handbook', audience: 'STAFF' }).expect(201);
    await add(owner, { title: 'Lib Program A', kind: 'LINK', url: 'https://example.org/a', audience: 'PROGRAM', programId: programA.id }).expect(201);
    link = (await add(owner, { title: 'Lib Program B', kind: 'LINK', url: 'https://example.org/b', audience: 'PROGRAM', programId: programB.id }).expect(201)).body.data.id;
    classItem = (await add(owner, { title: 'Lib Class', kind: 'LINK', url: 'https://example.org/class', audience: 'CLASS', classId: cls.id }).expect(201)).body.data.id;

    const all = ['Lib Class', 'Lib Everyone', 'Lib Program A', 'Lib Program B', 'Lib Staff'];
    expect(await titles(owner)).toEqual(all);
    expect(await titles(liya)).toEqual(['Lib Class', 'Lib Everyone', 'Lib Program A']);
    expect(await titles(sara)).toEqual(['Lib Everyone', 'Lib Program A']);
    expect(await titles(ben)).toEqual(['Lib Everyone', 'Lib Program B']);
    expect(await titles(plain)).toEqual(['Lib Everyone']);
    // Teachers see staff items, and programme and class items where they teach.
    expect(await titles(teacher)).toEqual(['Lib Class', 'Lib Everyone', 'Lib Program A', 'Lib Staff']);
    expect(await titles(otherTeacher)).toEqual(['Lib Everyone', 'Lib Program B', 'Lib Staff']);
    // Office staff see every programme; class materials only of their own branch's classes.
    expect(await titles(shire)).toEqual(all);
    expect(await titles(mekelle)).toEqual(['Lib Everyone', 'Lib Program A', 'Lib Program B', 'Lib Staff']);
  });

  it('opens files in the browser, counts openings and refuses others', async () => {
    const [book] = (await api.get(`${v1}/library`).set(bearer(liya)).query({ q: 'bahru' }).expect(200)).body.data;
    expect(book).toMatchObject({ title: 'Lib Everyone', file: { name: 'Ethiopian history.pdf', type: 'application/pdf' }, canEdit: false, downloads: null });
    const { url } = (await api.post(`${v1}/library/items/${book.id}/open`).set(bearer(liya)).expect(200)).body.data;
    const file = await api.get(url.replace('/api/backend', v1)).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^inline/);
    expect(Buffer.from(file.body).subarray(0, 5).toString()).toBe('%PDF-');

    expect((await api.post(`${v1}/library/items/${link}/open`).set(bearer(ben)).expect(200)).body.data.url).toBe('https://example.org/b');
    expect((await api.post(`${v1}/library/items/${classItem}/open`).set(bearer(sara))).status).toBe(404);
    expect((await api.post(`${v1}/library/items/${link}/open`).set(bearer(liya))).status).toBe(404);
    const seen = (await api.get(`${v1}/library`).set(bearer(owner)).query({ q: 'Lib Everyone' }).expect(200)).body.data[0];
    expect(seen).toMatchObject({ downloads: 1, canEdit: true });
  });

  it('follows registrations: a cancelled program closes its items', async () => {
    await db.programRegistration.update({ where: { id: saraRegistration }, data: { status: 'CANCELLED' } });
    expect(await titles(sara)).toEqual(['Lib Everyone']);
  });

  it('keeps drafts for the people who manage them', async () => {
    const draft = (await add(owner, { title: 'Lib Draft', kind: 'LINK', url: 'https://example.org/draft', isPublished: false }).expect(201)).body.data;
    expect(await titles(liya)).not.toContain('Lib Draft');
    expect(await titles(owner, { status: 'draft' })).toEqual(['Lib Draft']);
    expect((await api.post(`${v1}/library/items/${draft.id}/open`).set(bearer(liya))).status).toBe(404);
    await api.patch(`${v1}/library/items/${draft.id}`).set(bearer(owner)).send({ isPublished: true }).expect(200);
    expect(await titles(liya)).toContain('Lib Draft');
  });
});

describe('class materials from teachers', () => {
  it('lets a teacher add, change and remove materials of their own classes only', async () => {
    const options = (await api.get(`${v1}/library/options`).set(bearer(teacher)).expect(200)).body.data;
    expect(options).toMatchObject({ canManage: false, canAdd: true, audiences: ['CLASS'], programs: [] });
    expect(options.classes.map((c: { id: string }) => c.id)).toEqual([cls.id]);
    expect((await api.get(`${v1}/library/options`).set(bearer(liya)).expect(200)).body.data).toMatchObject({ canAdd: false, audiences: [] });

    const asset = await uploadPdf(teacher, 'week-1-notes.pdf');
    const item = (await add(teacher, { title: 'Lib Week 1 notes', kind: 'FILE', assetId: asset, audience: 'CLASS', classId: cls.id }).expect(201)).body.data;
    expect(item).toMatchObject({ canEdit: true, class: { id: cls.id, name: 'Library class' }, downloads: 0 });
    // The class's students hear about it.
    expect(await db.notification.count({ where: { userId: liya.user.id, type: 'library.item', title: { contains: 'Lib Week 1 notes' } } })).toBe(1);

    expect((await add(teacher, { title: 'Lib For all', kind: 'LINK', url: 'https://example.org/x', audience: 'ALL' })).status).toBe(403);
    expect((await add(teacher, { title: 'Lib Not mine', kind: 'LINK', url: 'https://example.org/x', audience: 'CLASS', classId: otherCls.id })).status).toBe(403);
    expect((await api.patch(`${v1}/library/items/${item.id}`).set(bearer(teacher)).send({ audience: 'ALL' })).status).toBe(403);
    expect((await api.patch(`${v1}/library/items/${item.id}`).set(bearer(otherTeacher)).send({ title: 'Mine now' })).status).toBe(404);
    expect((await api.delete(`${v1}/library/items/${item.id}`).set(bearer(liya))).status).toBe(404);
    // Students cannot upload library files.
    expect((await api.post(`${v1}/media/uploads`).set(bearer(liya)).send({ purpose: 'LIBRARY_FILE', fileName: 'x.pdf', contentType: 'application/pdf', sizeBytes: 100 })).status).toBe(403);

    // Replacing the file deletes the old one.
    const second = await uploadPdf(teacher, 'week-1-notes-v2.pdf');
    const changed = (await api.patch(`${v1}/library/items/${item.id}`).set(bearer(teacher)).send({ title: 'Lib Week 1 notes (new)', assetId: second }).expect(200)).body.data;
    expect(changed).toMatchObject({ title: 'Lib Week 1 notes (new)', file: { name: 'week-1-notes-v2.pdf' } });
    expect(await db.mediaAsset.count({ where: { id: asset } })).toBe(0);
    expect(await titles(liya, { classId: cls.id })).toEqual(['Lib Class', 'Lib Week 1 notes (new)']);

    // A class with materials cannot be deleted.
    expect((await api.delete(`${v1}/admin/classes/${cls.id}`).set(bearer(owner))).status).toBe(409);

    await api.delete(`${v1}/library/items/${item.id}`).set(bearer(teacher)).expect(204);
    expect(await db.mediaAsset.count({ where: { id: second } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: 'library.remove', entityId: item.id } })).toBe(1);
  });

  it('refuses incomplete or unsafe items', async () => {
    expect((await add(owner, { title: 'Lib Bad link', kind: 'LINK', url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await add(owner, { title: 'Lib No file', kind: 'FILE' })).status).toBe(400);
    expect((await add(owner, { title: 'Lib No program', kind: 'LINK', url: 'https://example.org/p', audience: 'PROGRAM' })).status).toBe(400);
    const teachersFile = await uploadPdf(teacher, 'private.pdf');
    expect((await add(owner, { title: 'Lib Someone else’s file', kind: 'FILE', assetId: teachersFile })).status).toBe(400);
    expect((await api.post(`${v1}/media/uploads`).set(bearer(owner)).send({ purpose: 'LIBRARY_FILE', fileName: 'huge.pdf', contentType: 'application/pdf', sizeBytes: 51 * 1024 * 1024 })).status).toBe(413);
    // E-books are accepted.
    expect((await api.post(`${v1}/media/uploads`).set(bearer(owner)).send({ purpose: 'LIBRARY_FILE', fileName: 'novel.epub', contentType: 'application/epub+zip', sizeBytes: 2048 })).status).toBe(201);
  });
});
