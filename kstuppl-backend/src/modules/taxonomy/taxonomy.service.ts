import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { invalidState, notFound } from '../../common/errors.js';
import { uniqueSlug } from '../../common/text.js';

export type TaxonomyKind = 'category' | 'level' | 'subject' | 'language';

async function publishedCountsByCategory() {
  const rows = await db.courseCategory.groupBy({ by: ['categoryId'], where: { course: { status: 'PUBLISHED' } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.categoryId, r._count._all]));
}

/** Everything a selector or the discovery pages need, in one request. */
export async function getTaxonomy(includeInactive = false) {
  const active = includeInactive ? {} : { isActive: true };
  const [categories, levels, subjects, languages, counts] = await Promise.all([
    db.category.findMany({ where: active, orderBy: [{ position: 'asc' }, { name: 'asc' }] }),
    // Levels without a category describe a student's own education (office forms), not courses.
    db.educationLevel.findMany({ where: { ...active, categoryId: { not: null } }, orderBy: [{ position: 'asc' }, { name: 'asc' }] }),
    db.subject.findMany({ where: active, orderBy: { name: 'asc' } }),
    db.language.findMany({ where: active, orderBy: { name: 'asc' } }),
    publishedCountsByCategory(),
  ]);
  return {
    categories: categories.map((c) => ({ ...c, publishedCourses: counts.get(c.id) ?? 0 })),
    levels,
    subjects,
    languages,
  };
}

export async function getCategory(slug: string) {
  const category = await db.category.findUnique({
    where: { slug },
    include: {
      parent: { select: { id: true, name: true, slug: true } },
      children: { where: { isActive: true }, orderBy: { position: 'asc' } },
      levels: { where: { isActive: true }, orderBy: { position: 'asc' } },
      subjects: { where: { isActive: true }, orderBy: { name: 'asc' } },
    },
  });
  if (!category || !category.isActive) throw notFound('Category');
  const counts = await publishedCountsByCategory();
  return { ...category, publishedCourses: counts.get(category.id) ?? 0 };
}

interface CategoryInput {
  name: string;
  description?: string;
  audience?: string;
  parentId?: string | null;
  position?: number;
  isActive?: boolean;
}

export async function createCategory(actorId: string, input: CategoryInput) {
  const slug = await uniqueSlug(input.name, async (s) => Boolean(await db.category.findUnique({ where: { slug: s } })));
  const created = await db.category.create({ data: { ...input, slug } });
  await audit({ actorId, action: 'taxonomy.create', entityType: 'Category', entityId: created.id, metadata: { name: input.name } });
  return created;
}

export async function updateCategory(actorId: string, id: string, input: Partial<CategoryInput>) {
  if (input.parentId) {
    // Prevent cycles: the new parent may not be this category or one of its descendants.
    let cursor: string | null = input.parentId;
    while (cursor) {
      if (cursor === id) throw invalidState('A category cannot be placed inside itself');
      cursor = (await db.category.findUnique({ where: { id: cursor }, select: { parentId: true } }))?.parentId ?? null;
    }
  }
  const updated = await db.category.update({ where: { id }, data: input });
  await audit({ actorId, action: 'taxonomy.update', entityType: 'Category', entityId: id, metadata: { ...input } });
  return updated;
}

interface LevelInput {
  name: string;
  categoryId?: string | null;
  position?: number;
  isActive?: boolean;
}

export async function createLevel(actorId: string, input: LevelInput) {
  const slug = await uniqueSlug(input.name, async (s) => Boolean(await db.educationLevel.findUnique({ where: { slug: s } })));
  const created = await db.educationLevel.create({ data: { ...input, slug } });
  await audit({ actorId, action: 'taxonomy.create', entityType: 'EducationLevel', entityId: created.id, metadata: { name: input.name } });
  return created;
}

export async function updateLevel(actorId: string, id: string, input: Partial<LevelInput>) {
  const updated = await db.educationLevel.update({ where: { id }, data: input });
  await audit({ actorId, action: 'taxonomy.update', entityType: 'EducationLevel', entityId: id, metadata: { ...input } });
  return updated;
}

interface SubjectInput {
  name: string;
  categoryId?: string | null;
  isActive?: boolean;
}

export async function createSubject(actorId: string, input: SubjectInput) {
  const slug = await uniqueSlug(input.name, async (s) => Boolean(await db.subject.findUnique({ where: { slug: s } })));
  const created = await db.subject.create({ data: { ...input, slug } });
  await audit({ actorId, action: 'taxonomy.create', entityType: 'Subject', entityId: created.id, metadata: { name: input.name } });
  return created;
}

export async function updateSubject(actorId: string, id: string, input: Partial<SubjectInput>) {
  const updated = await db.subject.update({ where: { id }, data: input });
  await audit({ actorId, action: 'taxonomy.update', entityType: 'Subject', entityId: id, metadata: { ...input } });
  return updated;
}

interface LanguageInput {
  code: string;
  name: string;
  nativeName: string;
  isActive?: boolean;
}

export async function createLanguage(actorId: string, input: LanguageInput) {
  const created = await db.language.create({ data: input });
  await audit({ actorId, action: 'taxonomy.create', entityType: 'Language', entityId: created.id, metadata: { code: input.code } });
  return created;
}

export async function updateLanguage(actorId: string, id: string, input: Partial<LanguageInput>) {
  const updated = await db.language.update({ where: { id }, data: input });
  await audit({ actorId, action: 'taxonomy.update', entityType: 'Language', entityId: id, metadata: { ...input } });
  return updated;
}

/** Deletes an unused taxonomy entry. Entries already referenced by courses or learners must be deactivated instead. */
export async function removeEntry(actorId: string, kind: TaxonomyKind, id: string) {
  const inUse =
    kind === 'category'
      ? (await db.courseCategory.count({ where: { categoryId: id } })) + (await db.category.count({ where: { parentId: id } })) + (await db.course.count({ where: { primaryCategoryId: id } })) + (await db.educationLevel.count({ where: { categoryId: id } })) + (await db.subject.count({ where: { categoryId: id } }))
      : kind === 'level'
        ? await db.course.count({ where: { educationLevelId: id } })
        : kind === 'subject'
          ? await db.course.count({ where: { subjectId: id } })
          : await db.course.count({ where: { languageId: id } });
  if (inUse) throw invalidState('This entry is in use. Deactivate it instead so existing courses keep their classification.');
  if (kind === 'category') await db.category.delete({ where: { id } });
  else if (kind === 'level') await db.educationLevel.delete({ where: { id } });
  else if (kind === 'subject') await db.subject.delete({ where: { id } });
  else await db.language.delete({ where: { id } });
  await audit({ actorId, action: 'taxonomy.delete', entityType: kind, entityId: id });
}
