import type { LibraryAudience, Prisma, ResourceKind, Role } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, can, type AuthUser } from '../../common/auth.js';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { storage } from '../../integrations/storage.js';
import { notifyMany } from '../engagement/notifications.service.js';
import { LISTED, studentUserIds } from '../classes/classes.service.js';

/**
 * The digital library: books, documents and links for signed-in users. Each item is for everyone,
 * for staff, for one training programme or for one class. Who may open it is worked out from the
 * registrations and class lists at the time, so a student who leaves a programme loses access.
 *
 * Holders of library.manage manage everything. A teacher adds materials for their own classes.
 */

type Who = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;

const OFFICE_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR'];
const isOffice = (roles: Role[]) => roles.some((r) => OFFICE_ROLES.includes(r));
const isStaffRole = (roles: Role[]) => isOffice(roles) || roles.includes('INSTRUCTOR');
const isManager = (user: Who) => can(user as AuthUser, 'library.manage');

/** A student of the class (registration still running) or its teacher. */
const inClass = (userId: string): Prisma.ClassGroupWhereInput => ({
  OR: [{ teacherId: userId }, { members: { some: { registration: { status: { in: LISTED }, student: { userId } } } } }],
});

/** The items one person may see. Drafts are seen only by managers and by whoever added them. */
async function visible(user: Who): Promise<Prisma.LibraryItemWhereInput> {
  if (await isManager(user)) return {};
  const audiences: Prisma.LibraryItemWhereInput[] = [{ audience: 'ALL' }];
  if (isStaffRole(user.roles)) audiences.push({ audience: 'STAFF' });
  // Office staff serve every programme; others need a registration or a class to teach in it.
  if (isOffice(user.roles)) audiences.push({ audience: 'PROGRAM' });
  else
    audiences.push({
      audience: 'PROGRAM',
      program: { OR: [{ registrations: { some: { status: { not: 'CANCELLED' }, student: { userId: user.id } } } }, { classes: { some: { teacherId: user.id } } }] },
    });
  // Staff who look after classes (and may open the class page) see its materials too.
  const classes: Prisma.ClassGroupWhereInput[] = [inClass(user.id)];
  if ((await can(user as AuthUser, 'classes.manage')) || (await can(user as AuthUser, 'attendance.manage'))) {
    const branchId = branchScope(user);
    classes.push(branchId ? { branchId } : {});
  }
  audiences.push({ audience: 'CLASS', class: { OR: classes } });
  return { AND: [{ OR: [{ isPublished: true }, { createdById: user.id }] }, { OR: audiences }] };
}

const itemInclude = {
  asset: { select: { fileName: true, contentType: true, sizeBytes: true } },
  category: { select: { id: true, name: true } },
  subject: { select: { id: true, name: true } },
  language: { select: { id: true, name: true } },
  program: { select: { id: true, name: true } },
  class: { select: { id: true, name: true, teacherId: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.LibraryItemInclude;
type ItemRow = Prisma.LibraryItemGetPayload<{ include: typeof itemInclude }>;

/** Managers change every item; a teacher changes the materials of the classes they teach. */
const mayEdit = (user: Who, manager: boolean, item: Pick<ItemRow, 'audience' | 'class'>) => manager || (item.audience === 'CLASS' && item.class?.teacherId === user.id);

function itemView(user: Who, manager: boolean, i: ItemRow) {
  const canEdit = mayEdit(user, manager, i);
  return {
    id: i.id,
    title: i.title,
    author: i.author,
    description: i.description,
    kind: i.kind,
    file: i.asset ? { name: i.asset.fileName, type: i.asset.contentType, size: i.asset.sizeBytes } : null,
    url: i.kind === 'LINK' ? i.url : null,
    category: i.category,
    subject: i.subject,
    language: i.language,
    audience: i.audience,
    program: i.program,
    class: i.class ? { id: i.class.id, name: i.class.name } : null,
    isPublished: i.isPublished,
    createdAt: i.createdAt,
    createdBy: i.createdBy.name,
    // How often it was opened: only for the people who look after the item.
    downloads: canEdit ? i.downloads : null,
    canEdit,
  };
}

// ─── Reading ───

export interface LibraryFilters {
  q?: string;
  kind?: ResourceKind;
  categoryId?: string;
  subjectId?: string;
  languageId?: string;
  audience?: LibraryAudience;
  programId?: string;
  classId?: string;
  status?: 'published' | 'draft';
  page: number;
  limit: number;
}

export async function listItems(user: Who, f: LibraryFilters) {
  const manager = await isManager(user);
  const and: Prisma.LibraryItemWhereInput[] = [await visible(user)];
  if (f.q) {
    const contains = { contains: f.q, mode: 'insensitive' as const };
    and.push({ OR: [{ title: contains }, { author: contains }, { description: contains }] });
  }
  for (const key of ['kind', 'categoryId', 'subjectId', 'languageId', 'audience', 'programId', 'classId'] as const) if (f[key]) and.push({ [key]: f[key] });
  if (f.status) and.push({ isPublished: f.status === 'published' });
  const where = { AND: and };
  const [rows, total] = await Promise.all([db.libraryItem.findMany({ where, include: itemInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...paging(f) }), db.libraryItem.count({ where })]);
  return new Page(
    rows.map((r) => itemView(user, manager, r)),
    total,
    f.page,
    f.limit,
  );
}

/** What the add / edit form may offer this person. */
export async function libraryOptions(user: Who) {
  const manager = await isManager(user);
  const classSelect = { id: true, name: true, program: { select: { name: true } }, branch: { select: { name: true } } } satisfies Prisma.ClassGroupSelect;
  const [programs, classes] = await Promise.all([
    manager ? db.trainingProgram.findMany({ where: { isActive: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } }) : [],
    db.classGroup.findMany({ where: manager ? { isActive: true } : { isActive: true, teacherId: user.id }, orderBy: { name: 'asc' }, select: classSelect }),
  ]);
  const audiences: LibraryAudience[] = manager ? ['ALL', 'STAFF', 'PROGRAM', 'CLASS'] : classes.length ? ['CLASS'] : [];
  return {
    canManage: manager,
    canAdd: audiences.length > 0,
    audiences,
    programs,
    classes: classes.map((c) => ({ id: c.id, name: c.name, program: c.program.name, branch: c.branch.name })),
  };
}

/** Opens an item: a short-lived link to the file (PDFs and photos show in the browser) or the web link. */
export async function openItem(user: Who, id: string) {
  const item = await db.libraryItem.findFirst({ where: { AND: [{ id }, await visible(user)] }, include: { asset: true } });
  if (!item) throw notFound('Library item');
  await db.libraryItem.update({ where: { id }, data: { downloads: { increment: 1 } } });
  if (item.kind === 'LINK' || !item.asset) return { url: item.url! };
  return { url: await storage.downloadUrl(item.asset.storageKey, item.asset.fileName, item.asset.contentType, true) };
}

// ─── Changing ───

export interface ItemInput {
  title?: string;
  author?: string | null;
  description?: string;
  kind?: ResourceKind;
  assetId?: string | null;
  url?: string | null;
  categoryId?: string | null;
  subjectId?: string | null;
  languageId?: string | null;
  audience?: LibraryAudience;
  programId?: string | null;
  classId?: string | null;
  isPublished?: boolean;
}
type Resolved = Required<Omit<ItemInput, 'author'>> & { author: string | null };

/** Checks a complete item (new, or old values with the changes) and who may put it there. */
async function check(user: Who, manager: boolean, next: Resolved, keepAssetId: string | null) {
  if (!next.title) throw badRequest('Give the item a title');
  // Teachers add materials only for active classes they teach.
  if (!manager) {
    if (next.audience !== 'CLASS' || !next.classId) throw forbidden('Teachers add library items for their own classes');
    const own = await db.classGroup.findFirst({ where: { id: next.classId, teacherId: user.id, isActive: true }, select: { id: true } });
    if (!own) throw forbidden('You can add materials only to your own active classes');
  }
  if (next.audience === 'PROGRAM') {
    if (!next.programId || !(await db.trainingProgram.findUnique({ where: { id: next.programId }, select: { id: true } }))) throw badRequest('Choose the training program');
  } else next.programId = null;
  if (next.audience === 'CLASS') {
    if (!next.classId || !(await db.classGroup.findUnique({ where: { id: next.classId }, select: { id: true } }))) throw badRequest('Choose the class');
  } else next.classId = null;

  if (next.kind === 'LINK') {
    if (!next.url || !/^https?:\/\//i.test(next.url)) throw badRequest('Give a web link that starts with https://');
    next.assetId = null;
  } else {
    if (!next.assetId) throw badRequest('Upload the file');
    next.url = null;
    if (next.assetId !== keepAssetId) {
      const asset = await db.mediaAsset.findUnique({ where: { id: next.assetId }, include: { libraryItem: { select: { id: true } } } });
      if (!asset || asset.ownerId !== user.id || asset.purpose !== 'LIBRARY_FILE') throw badRequest('Upload the file again');
      if (asset.status !== 'READY') throw badRequest('The file has not finished uploading');
      if (asset.libraryItem) throw badRequest('This file is already in the library');
    }
  }

  const [category, subject, language] = await Promise.all([
    next.categoryId ? db.category.findUnique({ where: { id: next.categoryId }, select: { id: true } }) : true,
    next.subjectId ? db.subject.findUnique({ where: { id: next.subjectId }, select: { id: true } }) : true,
    next.languageId ? db.language.findUnique({ where: { id: next.languageId }, select: { id: true } }) : true,
  ]);
  if (!category || !subject || !language) throw badRequest('Choose a category, subject and language from the lists');
}

const data = (next: Resolved) => ({
  title: next.title,
  author: next.author || null,
  description: next.description,
  kind: next.kind,
  assetId: next.assetId,
  url: next.url,
  categoryId: next.categoryId,
  subjectId: next.subjectId,
  languageId: next.languageId,
  audience: next.audience,
  programId: next.programId,
  classId: next.classId,
  isPublished: next.isPublished,
});

/** Students of a class hear about new materials with a bell notification. */
async function tellClass(item: { title: string; classId: string | null; audience: LibraryAudience; isPublished: boolean }) {
  if (item.audience !== 'CLASS' || !item.classId || !item.isPublished) return;
  const cls = await db.classGroup.findUnique({ where: { id: item.classId }, select: { name: true } });
  await notifyMany(await studentUserIds(item.classId), { type: 'library.item', title: `New material in ${cls?.name ?? 'your class'}: ${item.title}`, link: '/learning/library' });
}

async function removeAsset(assetId: string | null) {
  if (!assetId) return;
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset) return;
  await db.mediaAsset.delete({ where: { id: assetId } });
  await storage.remove(asset.storageKey).catch(() => undefined);
}

export async function createItem(user: Who, input: ItemInput & { title: string; kind: ResourceKind }) {
  const manager = await isManager(user);
  const next: Resolved = {
    title: input.title,
    author: input.author ?? null,
    description: input.description ?? '',
    kind: input.kind,
    assetId: input.assetId ?? null,
    url: input.url ?? null,
    categoryId: input.categoryId ?? null,
    subjectId: input.subjectId ?? null,
    languageId: input.languageId ?? null,
    audience: input.audience ?? (manager ? 'ALL' : 'CLASS'),
    programId: input.programId ?? null,
    classId: input.classId ?? null,
    isPublished: input.isPublished ?? true,
  };
  await check(user, manager, next, null);
  const item = await db.libraryItem.create({ data: { ...data(next), createdById: user.id }, include: itemInclude });
  await audit({ actorId: user.id, action: 'library.create', entityType: 'LibraryItem', entityId: item.id, metadata: { title: item.title, audience: item.audience } });
  await tellClass(item);
  return itemView(user, manager, item);
}

async function editable(user: Who, id: string) {
  const manager = await isManager(user);
  const item = await db.libraryItem.findUnique({ where: { id }, include: itemInclude });
  // Items a person may not change look the same as items that do not exist.
  if (!item || !mayEdit(user, manager, item)) throw notFound('Library item');
  return { item, manager };
}

export async function updateItem(user: Who, id: string, input: ItemInput) {
  const { item, manager } = await editable(user, id);
  const next: Resolved = {
    title: input.title ?? item.title,
    author: input.author !== undefined ? input.author : item.author,
    description: input.description ?? item.description,
    kind: input.kind ?? item.kind,
    assetId: input.assetId !== undefined ? input.assetId : item.assetId,
    url: input.url !== undefined ? input.url : item.url,
    categoryId: input.categoryId !== undefined ? input.categoryId : item.categoryId,
    subjectId: input.subjectId !== undefined ? input.subjectId : item.subjectId,
    languageId: input.languageId !== undefined ? input.languageId : item.languageId,
    audience: input.audience ?? item.audience,
    programId: input.programId !== undefined ? input.programId : item.programId,
    classId: input.classId !== undefined ? input.classId : item.classId,
    isPublished: input.isPublished ?? item.isPublished,
  };
  await check(user, manager, next, item.assetId);
  const updated = await db.libraryItem.update({ where: { id }, data: data(next), include: itemInclude });
  // A replaced or dropped file is deleted from storage.
  if (item.assetId && item.assetId !== updated.assetId) await removeAsset(item.assetId);
  await audit({ actorId: user.id, action: 'library.update', entityType: 'LibraryItem', entityId: id, metadata: { title: updated.title, audience: updated.audience, isPublished: updated.isPublished } });
  const nowVisibleToClass = updated.isPublished && (!item.isPublished || item.classId !== updated.classId);
  if (nowVisibleToClass) await tellClass(updated);
  return itemView(user, manager, updated);
}

export async function deleteItem(user: Who, id: string) {
  const { item } = await editable(user, id);
  await db.libraryItem.delete({ where: { id } });
  await removeAsset(item.assetId);
  await audit({ actorId: user.id, action: 'library.remove', entityType: 'LibraryItem', entityId: id, metadata: { title: item.title, addedBy: item.createdBy.name } });
}
