/**
 * Idempotent reference-data seed. Safe to run repeatedly: existing records (including anything an
 * administrator has edited) are never overwritten. Creates the initial super administrator from
 * ADMIN_EMAIL / ADMIN_PASSWORD, the education taxonomy, languages and default admin permissions.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { z } from 'zod';
import { DEFAULT_ADMIN_PERMISSIONS } from '../src/common/permission-catalog.js';

const db = new PrismaClient();
const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const CATEGORIES = [
  { slug: 'kids-and-kindergarten', name: 'Kids & Kindergarten', audience: 'Early childhood, with a parent or guardian', description: 'Guardian-supervised early learning: early literacy, numeracy, languages and play-based discovery. Accounts are held by parents, guardians or teachers.', levels: ['Early years (ages 3–6)'], subjects: ['Early literacy', 'Early numeracy', 'Languages for children'] },
  { slug: 'primary-and-middle-school', name: 'Primary & Middle School', audience: 'Grades 1–8', description: 'Curriculum-aligned support for primary and middle school subjects, from reading and mathematics to environmental science.', levels: ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8'], subjects: ['Mathematics', 'English', 'Amharic', 'Environmental Science', 'General Science', 'Social Studies'] },
  { slug: 'secondary-education', name: 'Secondary Education', audience: 'Grades 9–12', description: 'Structured courses for secondary students preparing for national examinations and the move to higher education.', levels: ['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'], subjects: ['Mathematics', 'English', 'Physics', 'Chemistry', 'Biology', 'Geography', 'History', 'Economics', 'Information Technology'] },
  { slug: 'technical-and-vocational', name: 'Technical & Vocational Education', audience: 'TVET learners and practical skills', description: 'Hands-on technical and vocational training organised by occupational level, with practical projects.', levels: ['Level I', 'Level II', 'Level III', 'Level IV', 'Level V'], subjects: ['Electrical Installation', 'Construction', 'Automotive', 'Information Technology Support', 'Hospitality', 'Garment Production'] },
  { slug: 'university', name: 'University Education', audience: 'Undergraduate students', description: 'Undergraduate course support across disciplines: foundations, core modules and exam preparation.', levels: ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5 and above'], subjects: ['Computer Science', 'Engineering', 'Economics', 'Accounting', 'Medicine and Health Sciences', 'Law', 'Natural Sciences'] },
  { slug: 'graduate-and-postgraduate', name: 'Graduate & Postgraduate', audience: 'Masters, doctoral and research students', description: 'Research methods, academic writing, statistics and advanced subject study for postgraduate learners.', levels: ["Postgraduate diploma", "Master's", 'Doctoral'], subjects: ['Research Methods', 'Academic Writing', 'Statistics', 'Public Health', 'Development Studies'] },
  { slug: 'professional-and-career-skills', name: 'Professional & Career Skills', audience: 'Graduates, job seekers and professionals', description: 'Job-ready skills and professional development, from software and data to communication and project management.', levels: ['Entry level', 'Mid-career', 'Senior and leadership'], subjects: ['Software Development', 'Data Analysis', 'Project Management', 'Digital Marketing', 'Communication', 'Office Productivity'] },
  { slug: 'business-and-entrepreneurship', name: 'Business & Entrepreneurship', audience: 'Entrepreneurs and business owners', description: 'Practical knowledge for starting, financing, running and growing a business.', levels: ['Idea stage', 'Early-stage business', 'Growing business'], subjects: ['Entrepreneurship', 'Financial Management', 'Marketing and Sales', 'Operations', 'Business Law'] },
  { slug: 'lifelong-learning', name: 'Lifelong Learning', audience: 'Independent learners of every age', description: 'Learning for its own sake: languages, personal finance, health, culture, faith and everyday skills.', levels: [], subjects: ['Languages', 'Personal Finance', 'Health and Wellbeing', 'Arts and Culture'] },
];

const LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'am', name: 'Amharic', nativeName: 'አማርኛ' },
  { code: 'ti', name: 'Tigrinya', nativeName: 'ትግርኛ' },
  { code: 'om', name: 'Afaan Oromoo', nativeName: 'Afaan Oromoo' },
];

async function seedSuperAdmin() {
  const email = z.string().email().parse(process.env.ADMIN_EMAIL).toLowerCase();
  const existing = await db.user.findUnique({ where: { email } });
  // The password is only needed to create the account; later seeds (every deploy) never touch it,
  // so ADMIN_PASSWORD can be removed from the environment after the first sign-in.
  const newPassword = () => {
    const password = z.string().min(16, 'ADMIN_PASSWORD must be at least 16 characters').parse(process.env.ADMIN_PASSWORD);
    if (/^replace|^change|password/i.test(password)) throw new Error('Set a real ADMIN_PASSWORD before seeding');
    return password;
  };
  const user =
    existing ??
    (await db.user.create({
      data: {
        email,
        name: 'Platform Owner',
        passwordHash: await argon2.hash(newPassword(), { type: argon2.argon2id }),
        emailVerifiedAt: new Date(),
        ageConfirmedAt: new Date(),
        learnerProfile: { create: {} },
      },
    }));
  for (const role of ['SUPER_ADMIN', 'STUDENT'] as const) {
    await db.userRole.upsert({ where: { userId_role: { userId: user.id, role } }, create: { userId: user.id, role }, update: {} });
  }
  if (!user.emailVerifiedAt) await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  console.log(existing ? `Super administrator exists: ${email}` : `Super administrator created: ${email}`);
}

async function seedTaxonomy() {
  for (const [position, c] of CATEGORIES.entries()) {
    const existing = await db.category.findUnique({ where: { slug: c.slug } });
    const category = existing
      ? existing.description
        ? existing
        : await db.category.update({ where: { id: existing.id }, data: { name: c.name, description: c.description, audience: c.audience, position } })
      : await db.category.create({ data: { slug: c.slug, name: c.name, description: c.description, audience: c.audience, position } });
    for (const [i, name] of c.levels.entries()) {
      await db.educationLevel.upsert({ where: { categoryId_name: { categoryId: category.id, name } }, create: { categoryId: category.id, name, slug: slug(`${c.slug}-${name}`), position: i }, update: {} });
    }
    for (const name of c.subjects) {
      await db.subject.upsert({ where: { categoryId_name: { categoryId: category.id, name } }, create: { categoryId: category.id, name, slug: slug(`${c.slug}-${name}`) }, update: {} });
    }
  }
  for (const l of LANGUAGES) await db.language.upsert({ where: { code: l.code }, create: l, update: {} });
  console.log(`Taxonomy ready: ${await db.category.count()} categories, ${await db.educationLevel.count()} levels, ${await db.subject.count()} subjects, ${await db.language.count()} languages`);
}

async function seedPermissions() {
  if (await db.rolePermission.count({ where: { role: 'ADMIN' } })) return;
  await db.rolePermission.createMany({ data: DEFAULT_ADMIN_PERMISSIONS.map((permission) => ({ role: 'ADMIN' as const, permission })) });
  console.log('Default administrator permissions created');
}

async function main() {
  await seedSuperAdmin();
  await seedTaxonomy();
  await seedPermissions();
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
