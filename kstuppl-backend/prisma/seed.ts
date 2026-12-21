/**
 * Idempotent reference-data seed. Safe to run repeatedly: existing records (including anything an
 * administrator has edited) are never overwritten. Creates the initial super administrator from
 * ADMIN_EMAIL / ADMIN_PASSWORD, the education taxonomy, languages, default role permissions and the
 * office lists (branches, payment types and methods, finance categories, SMS texts).
 */
import 'dotenv/config';
import { PrismaClient, type SmsKind } from '@prisma/client';
import argon2 from 'argon2';
import { z } from 'zod';
import { DEFAULT_ADMIN_PERMISSIONS, DEFAULT_REGISTRAR_PERMISSIONS } from '../src/common/permission-catalog.js';
import { DEFAULT_SMS_TEMPLATES } from '../src/modules/sms/sms-text.js';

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
  for (const [role, permissions] of [['ADMIN', DEFAULT_ADMIN_PERMISSIONS], ['REGISTRAR', DEFAULT_REGISTRAR_PERMISSIONS]] as const) {
    // "No permissions at all" is a choice an administrator can make, so it is told apart from a new database.
    const key = `seed.permissions.${role}`;
    if (await db.platformSetting.findUnique({ where: { key } })) continue;
    if (!(await db.rolePermission.count({ where: { role } }))) {
      await db.rolePermission.createMany({ data: permissions.map((permission) => ({ role, permission })) });
      console.log(`Default permissions created: ${role}`);
    }
    await db.platformSetting.create({ data: { key, value: true } });
  }
}

const BRANCHES = [['SH', 'Shire'], ['MK', 'Mekelle'], ['AA', 'Addis Ababa'], ['AD', 'Adwa'], ['HQ', 'Headquarters'], ['ON', 'Online']];
const PAYMENT_TYPES = [['Monthly', 'PROGRAM_FEE'], ['Premium', 'PROGRAM_FEE'], ['Registration', 'REGISTRATION_FEE'], ['Certificate', 'OTHER']] as const;
const PAYMENT_METHODS = ['Cash', 'Telebirr', 'Bank Transfer', 'Other'];
const EDUCATION = ['Primary school', 'Secondary school', 'Preparatory school', 'Certificate', 'Diploma', "Bachelor's degree", "Master's degree", 'PhD', 'Other'];
const FINANCE = {
  INCOME: ['Software Development', 'IT Support', 'Grant', 'Donation', 'Other Income'],
  EXPENSE: ['Rent', 'Utilities', 'Internet', 'Equipment', 'Office Supplies', 'Transport', 'Marketing', 'Maintenance', 'Tax', 'Other Expense'],
} as const;

/** Office lists are only filled when empty, so entries an administrator removed or renamed stay that way. */
async function seedOffice() {
  if (!(await db.branch.count())) await db.branch.createMany({ data: BRANCHES.map(([code, name], position) => ({ code, name, position })) });
  if (!(await db.paymentType.count())) await db.paymentType.createMany({ data: PAYMENT_TYPES.map(([name, purpose], position) => ({ name, purpose, position })) });
  if (!(await db.paymentMethod.count())) await db.paymentMethod.createMany({ data: PAYMENT_METHODS.map((name, position) => ({ name, position })) });
  for (const kind of ['INCOME', 'EXPENSE'] as const) {
    if (!(await db.financeCategory.count({ where: { kind } }))) await db.financeCategory.createMany({ data: FINANCE[kind].map((name, position) => ({ kind, name, position })) });
  }
  if (!(await db.educationLevel.count({ where: { categoryId: null } }))) await db.educationLevel.createMany({ data: EDUCATION.map((name, position) => ({ name, slug: `general-${slug(name)}`, position })), skipDuplicates: true });
  await db.smsTemplate.createMany({ data: Object.entries(DEFAULT_SMS_TEMPLATES).map(([kind, body]) => ({ kind: kind as SmsKind, body })), skipDuplicates: true });
  console.log(`Office lists ready: ${await db.branch.count()} branches, ${await db.paymentType.count()} payment types, ${await db.paymentMethod.count()} payment methods`);
}

/** Learners who signed up before the office features get a student record in the Online branch, once. */
async function seedStudentRecords() {
  const key = 'seed.studentRecords';
  if (await db.platformSetting.findUnique({ where: { key } })) return;
  const branch = (await db.branch.findUnique({ where: { code: 'ON' } })) ?? (await db.branch.findFirst({ orderBy: { position: 'asc' } }));
  if (!branch) return;
  const stored = (await db.platformSetting.findUnique({ where: { key: 'office.studentNumberPrefix' } }))?.value;
  const prefix = typeof stored === 'string' ? stored : 'PTIH';
  const learners = await db.user.findMany({ where: { student: null, roles: { some: { role: 'STUDENT' }, every: { role: 'STUDENT' } } }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, createdAt: true } });
  for (const u of learners) {
    await db.$transaction(async (tx) => {
      const { code, lastStudentNumber } = await tx.branch.update({ where: { id: branch.id }, data: { lastStudentNumber: { increment: 1 } } });
      await tx.student.create({ data: { studentNo: `${prefix}-${code}-${String(lastStudentNumber).padStart(6, '0')}`, userId: u.id, fullName: u.name, email: u.email, branchId: branch.id, source: 'SELF', registeredAt: u.createdAt } });
    });
  }
  await db.platformSetting.create({ data: { key, value: true } });
  if (learners.length) console.log(`Student records created for ${learners.length} existing learners`);
}

async function main() {
  await seedSuperAdmin();
  await seedTaxonomy();
  await seedPermissions();
  await seedOffice();
  await seedStudentRecords();
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
