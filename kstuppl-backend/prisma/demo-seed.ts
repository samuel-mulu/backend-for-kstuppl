/**
 * Production-like demo data for a development machine: 8 instructors, 18 published courses (exactly
 * two in every education category), one course in review, one draft, about 40 learners at every
 * stage, paid orders, reviews, certificates and learning paths, spread over the last six months.
 *
 * Instructors, courses, review and the three story learners (Hana, Liya, Abel) go through the same
 * service functions the API uses, so a broken business rule makes this script fail. The bulk learner
 * history is written directly, with backdated timestamps, so the dashboards and reports look lived in.
 * A fixed random seed makes every run produce the same data.
 *
 *   npm run seed:demo              create the demo (skipped when it already exists)
 *   npm run seed:demo -- --reset   remove the demo and create it again
 *   npm run seed:demo -- --remove  remove the demo only
 *
 * Every demo account uses the @demo.kstuppl.test domain and the password printed at the end.
 * Refuses to run in production. Requires `npm run seed` first (administrator and taxonomy).
 */
import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import PDFDocument from 'pdfkit';
import type { Role } from '@prisma/client';
import { db } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import type { AuthUser } from '../src/common/auth.js';
import { storage } from '../src/integrations/storage.js';
import { checkVideo } from '../src/integrations/youtube.js';
import { applyAsInstructor, decideInstructorApplication } from '../src/modules/users/users.service.js';
import { createCourse, updateCourse, submitForReview, reviewDecision } from '../src/modules/courses/courses.service.js';
import { createSection, createLesson, updateLesson, addResource } from '../src/modules/curriculum/curriculum.service.js';
import { updateQuizSettings, addQuestion, startAttempt, submitAttempt } from '../src/modules/assessments/assessments.service.js';
import { updateAssignment, submit as submitAssignment, grade } from '../src/modules/assignments/assignments.service.js';
import { createUpload, completeUpload } from '../src/modules/media/media.service.js';
import { enrollFree, grantEnrollment } from '../src/modules/learning/enrollments.service.js';
import { evaluateCompletion, recordLessonCompletion, refreshCourseProgress } from '../src/modules/learning/progress.service.js';
import { upsertReview, createCourseAnnouncement } from '../src/modules/engagement/engagement.service.js';
import { createPath, setPathCourses, setPathStatus } from '../src/modules/paths/paths.service.js';
import { COURSES, PATHS, type CourseSpec, type InstructorKey, type LessonSpec, type Pdf } from './demo/catalog.js';
import { CITIES, CONTACT_MESSAGES, FIRST_NAMES, GOALS, INSTRUCTORS, LAST_NAMES, REVIEWS } from './demo/people.js';

const DOMAIN = '@demo.kstuppl.test';
const PASSWORD = 'Demo-Learner-2026';
const args = new Set(process.argv.slice(2));

if (env.isProduction) throw new Error('The demo seed never runs in production');
logger.level = 'warn'; // development emails would otherwise flood the output

// ─── Deterministic randomness and dates ────────────────────────────────────

// Work runs in parallel (the database may be far away), so each course and learner draws from its own
// random stream, seeded from its name: the data is identical on every run, whatever the timing.
const streams = new AsyncLocalStorage<{ s: number }>();
const rootStream = { s: 20261211 };
const seedOf = (key: string) => [...key].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) | 0;
const withRng = <T>(key: string, fn: () => Promise<T>) => streams.run({ s: seedOf(key) }, fn);
function rand() {
  const st = streams.getStore() ?? rootStream;
  st.s = (st.s + 0x6d2b79f5) | 0;
  let t = Math.imul(st.s ^ (st.s >>> 15), 1 | st.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Runs fn over items with at most `size` in flight; results keep the input order. */
async function pool<T, U>(items: readonly T[], size: number, fn: (item: T) => Promise<U>): Promise<U[]> {
  const out = new Array<U>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
const PARALLEL = 8;
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const DAY = 86_400_000;
const daysAgo = (d: number) => new Date(Date.now() - d * DAY - between(0, 10 * 3600) * 1000);
const after = (from: Date, maxDays: number) => new Date(Math.min(Date.now() - 3600_000, from.getTime() + rand() * maxDays * DAY));

// ─── Helpers ───────────────────────────────────────────────────────────────

function renderPdf(pdf: Pdf, courseTitle: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: pdf.title, Author: 'PERFECT KSTUPPL' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.rect(0, 0, doc.page.width, 8).fill('#103D35');
    doc.moveDown(0.5).fillColor('#0B7165').fontSize(10).text(courseTitle.toUpperCase(), { characterSpacing: 1 });
    doc.moveDown(0.4).fillColor('#17251F').fontSize(24).font('Helvetica-Bold').text(pdf.title);
    doc.moveDown(0.4).font('Helvetica').fontSize(12).fillColor('#53635B').text(pdf.heading);
    doc.moveDown(1.2);
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    for (const [a, b] of pdf.rows) {
      const y = doc.y;
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#103D35')
        .text(a, left, y, { width: width * 0.42 });
      const h1 = doc.y - y;
      doc
        .font('Helvetica')
        .fontSize(12)
        .fillColor('#17251F')
        .text(b, left + width * 0.46, y, { width: width * 0.54 });
      doc.y = y + Math.max(h1, doc.y - y) + 10;
      doc
        .moveTo(left, doc.y - 5)
        .lineTo(left + width, doc.y - 5)
        .strokeColor('#DDE5DF')
        .lineWidth(1)
        .stroke();
    }
    doc.moveDown(2).font('Helvetica').fontSize(9).fillColor('#53635B').text(`PERFECT KSTUPPL · ${courseTitle}`, left);
    doc.end();
  });
}

/** Uploads a file through the same request → store → validate path the browser uses. */
async function uploadPdf(owner: AuthUser, pdf: Pdf, courseTitle: string) {
  const bytes = await renderPdf(pdf, courseTitle);
  const { asset } = await createUpload(owner, { purpose: 'LESSON_RESOURCE', fileName: pdf.fileName, contentType: 'application/pdf', sizeBytes: bytes.length });
  const { storageKey } = await db.mediaAsset.findUniqueOrThrow({ where: { id: asset.id }, select: { storageKey: true } });
  await storage.put(storageKey, bytes, 'application/pdf');
  await completeUpload(owner, asset.id);
  return asset.id;
}

let passwordHash = '';
async function account(name: string, local: string, opts: { roles?: Role[]; createdAt?: Date; bio?: string; goal?: string; levelId?: string | null; interests?: string[] } = {}): Promise<AuthUser> {
  passwordHash ||= await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const roles = opts.roles ?? ['STUDENT'];
  const email = `${local}${DOMAIN}`;
  const createdAt = opts.createdAt ?? daysAgo(between(150, 200));
  const user = await db.user.create({
    data: {
      email,
      name,
      passwordHash,
      emailVerifiedAt: createdAt,
      ageConfirmedAt: createdAt,
      createdAt,
      lastLoginAt: after(createdAt, 200),
      learnerProfile: {
        create: {
          onboardedAt: createdAt,
          country: 'Ethiopia',
          bio: opts.bio ?? null,
          learningGoal: opts.goal ?? null,
          educationLevelId: opts.levelId ?? null,
          interests: opts.interests?.length ? { create: opts.interests.map((categoryId) => ({ categoryId })) } : undefined,
        },
      },
      roles: { create: roles.map((role) => ({ role })) },
    },
  });
  return { id: user.id, email, name, roles, emailVerified: true, sessionFamilyId: 'demo-seed' };
}

async function asAuth(userId: string): Promise<AuthUser> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } });
  return { id: u.id, email: u.email, name: u.name, roles: u.roles.map((r) => r.role), emailVerified: true, sessionFamilyId: 'demo-seed' };
}

// ─── Removal ───────────────────────────────────────────────────────────────

async function removeDemo() {
  const users = await db.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  if (!userIds.length) return false;
  const courseIds = (await db.course.findMany({ where: { instructorId: { in: userIds } }, select: { id: true } })).map((c) => c.id);

  const foreignOrders = await db.order.count({ where: { userId: { notIn: userIds }, items: { some: { courseId: { in: courseIds } } } } });
  if (foreignOrders) throw new Error(`${foreignOrders} order(s) from non-demo accounts include demo courses. Refund or remove them before resetting the demo.`);

  const enrollmentIds = (await db.enrollment.findMany({ where: { OR: [{ userId: { in: userIds } }, { courseId: { in: courseIds } }] }, select: { id: true } })).map((e) => e.id);
  const assets = await db.mediaAsset.findMany({
    where: { OR: [{ ownerId: { in: userIds } }, { certificate: { enrollmentId: { in: enrollmentIds } } }, { submissionFile: { submission: { enrollmentId: { in: enrollmentIds } } } }] },
    select: { id: true, storageKey: true },
  });
  const pathIds = (await db.learningPath.findMany({ where: { title: { in: PATHS.map((p) => p.title) } }, select: { id: true } })).map((p) => p.id);
  const orderWhere = { order: { userId: { in: userIds } } };

  await db.$transaction(
    async (tx) => {
      await tx.certificate.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await tx.review.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await tx.submission.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await tx.quizAttempt.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await tx.lessonProgress.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await tx.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
      await tx.refund.deleteMany({ where: { payment: orderWhere } });
      await tx.paymentEvent.deleteMany({ where: { payment: orderWhere } });
      await tx.payment.deleteMany({ where: orderWhere });
      await tx.orderItem.deleteMany({ where: orderWhere });
      await tx.order.deleteMany({ where: { userId: { in: userIds } } });
      await tx.learningPathEnrollment.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { pathId: { in: pathIds } }] } });
      await tx.learningPath.deleteMany({ where: { id: { in: pathIds } } });
      await tx.learningPathCourse.deleteMany({ where: { courseId: { in: courseIds } } });
      await tx.coursePrerequisite.deleteMany({ where: { OR: [{ courseId: { in: courseIds } }, { prerequisiteId: { in: courseIds } }] } });
      await tx.lessonResource.deleteMany({ where: { lesson: { courseId: { in: courseIds } } } });
      await tx.course.deleteMany({ where: { id: { in: courseIds } } });
      await tx.mediaAsset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
      await tx.courseReviewDecision.deleteMany({ where: { actorId: { in: userIds } } });
      await tx.announcement.deleteMany({ where: { authorId: { in: userIds } } });
      await tx.contactMessage.deleteMany({ where: { email: { endsWith: DOMAIN } } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    },
    { timeout: 120_000 },
  );
  for (const a of assets) await storage.remove(a.storageKey).catch(() => undefined);
  console.log(`Removed the demo: ${userIds.length} accounts, ${courseIds.length} courses, ${enrollmentIds.length} enrollments, ${assets.length} files`);
  return true;
}

// ─── Courses ───────────────────────────────────────────────────────────────

interface BuiltLesson {
  id: string;
  spec: LessonSpec;
  quizId?: string;
  questions?: number;
  assignmentId?: string;
}
interface BuiltCourse {
  id: string;
  slug: string;
  spec: CourseSpec;
  instructorId: string;
  publishedAt: Date;
  lessons: BuiltLesson[];
}

async function buildCourse(instructor: AuthUser, admin: AuthUser, spec: CourseSpec): Promise<BuiltCourse> {
  const category = await db.category.findUniqueOrThrow({ where: { slug: spec.category } });
  const [subject, level, language] = await Promise.all([
    db.subject.findFirst({ where: { categoryId: category.id, name: spec.subject } }),
    spec.level ? db.educationLevel.findFirst({ where: { categoryId: category.id, name: spec.level } }) : null,
    db.language.findUniqueOrThrow({ where: { code: 'en' } }),
  ]);

  const course = await createCourse(instructor, { title: spec.title });
  await updateCourse(instructor, course.id, {
    subtitle: spec.subtitle,
    description: spec.description,
    outcomes: spec.outcomes,
    requirements: spec.requirements,
    audience: spec.audience,
    difficulty: spec.difficulty,
    progression: spec.progression ?? 'FLEXIBLE',
    primaryCategoryId: category.id,
    categoryIds: [category.id],
    subjectId: subject?.id ?? null,
    educationLevelId: level?.id ?? null,
    languageId: language.id,
    priceMinor: spec.priceMinor,
    introVideoId: spec.introVideoId,
    certificateEnabled: true,
  });

  const lessons: BuiltLesson[] = [];
  for (const s of spec.sections) {
    const section = await createSection(instructor, course.id, { title: s.title });
    for (const l of s.lessons) {
      const lesson = await createLesson(instructor, section.id, { title: l.title, type: l.type });
      const built: BuiltLesson = { id: lesson.id, spec: l };
      if (l.type === 'VIDEO' || l.type === 'ARTICLE') {
        await updateLesson(instructor, lesson.id, { youtubeVideoId: l.type === 'VIDEO' ? l.video : null, content: l.type === 'ARTICLE' ? l.content : '', durationMinutes: l.minutes, isFreePreview: l.preview ?? false });
        if (l.pdf) await addResource(instructor, lesson.id, { title: l.pdf.title, kind: 'FILE', assetId: await uploadPdf(instructor, l.pdf, spec.title) });
        if (l.link) await addResource(instructor, lesson.id, { title: l.link.title, kind: 'LINK', url: l.link.url });
      } else if (l.type === 'QUIZ') {
        const quiz = await db.quiz.findUniqueOrThrow({ where: { lessonId: lesson.id } });
        await updateQuizSettings(instructor, quiz.id, {
          passPercent: l.passPercent,
          maxAttempts: l.maxAttempts,
          revealAnswers: true,
          instructions: 'Answer every question. You can see the correct answers once you pass.',
        });
        for (const q of l.questions) await addQuestion(instructor, quiz.id, q);
        Object.assign(built, { quizId: quiz.id, questions: l.questions.length });
      } else {
        const assignment = await db.assignment.findUniqueOrThrow({ where: { lessonId: lesson.id } });
        await updateAssignment(instructor, assignment.id, { instructions: l.instructions, rubric: l.rubric, maxPoints: l.maxPoints, passPoints: l.passPoints, allowText: true, allowFiles: true });
        built.assignmentId = assignment.id;
      }
      lessons.push(built);
    }
  }

  const publishedAt = daysAgo(spec.publishedDaysAgo);
  if (spec.state !== 'DRAFT') await submitForReview(instructor, course.id, 'Ready for review.');
  if (spec.state === 'PUBLISHED') {
    await reviewDecision(admin, course.id, 'APPROVE', 'Clear structure and good practice tasks. Published.');
    const submittedAt = new Date(publishedAt.getTime() - between(1, 3) * DAY);
    const createdAt = new Date(submittedAt.getTime() - between(5, 20) * DAY);
    const updatedAt = after(publishedAt, Math.max(1, spec.publishedDaysAgo - 1));
    await db.$executeRaw`UPDATE "Course" SET "publishedAt" = ${publishedAt}, "submittedAt" = ${submittedAt}, "createdAt" = ${createdAt}, "updatedAt" = ${updatedAt}, "isFeatured" = ${spec.featured ?? false} WHERE id = ${course.id}::uuid`;
    await db.courseReviewDecision.updateMany({ where: { courseId: course.id, action: 'SUBMITTED' }, data: { createdAt: submittedAt } });
    await db.courseReviewDecision.updateMany({ where: { courseId: course.id, action: 'APPROVED' }, data: { createdAt: publishedAt } });
  }
  return { id: course.id, slug: course.slug, spec, instructorId: instructor.id, publishedAt, lessons };
}

// ─── Learner activity ──────────────────────────────────────────────────────

const METHODS = ['telebirr', 'telebirr', 'telebirr', 'cbebirr', 'cbebirr', 'mpesa', 'card'];
const FEEDBACK = [
  'Well done. Clear and complete.',
  'Good work: every step is shown. Keep practising the last part.',
  'Very good. Your explanation is clear and well organised.',
  'Solid answer. Add one more example next time.',
];
let orderCount = 0;

/** A completed Chapa purchase: order, item, verified payment and the enrollment it granted. */
async function enrollPaid(userId: string, course: BuiltCourse, at: Date) {
  orderCount += 1;
  return db.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: { userId, status: 'PAID', totalMinor: course.spec.priceMinor, paidAt: at, createdAt: at, items: { create: { courseId: course.id, title: course.spec.title, priceMinor: course.spec.priceMinor } } },
    });
    await tx.payment.create({
      data: {
        orderId: order.id,
        provider: 'chapa',
        txRef: `DEMO-${randomUUID()}`,
        providerReference: `APdemo${randomUUID().slice(0, 8)}`,
        status: 'SUCCEEDED',
        amountMinor: course.spec.priceMinor,
        currency: 'ETB',
        method: pick(METHODS),
        verifiedAt: at,
        createdAt: at,
      },
    });
    const { enrollment } = await grantEnrollment(tx, { userId, courseId: course.id, source: 'PURCHASE', orderId: order.id });
    return enrollment;
  });
}

/** A checkout the learner started but did not finish. */
async function abandonedCheckout(userId: string, course: BuiltCourse, at: Date) {
  await db.order.create({
    data: {
      userId,
      status: 'FAILED',
      totalMinor: course.spec.priceMinor,
      createdAt: at,
      items: { create: { courseId: course.id, title: course.spec.title, priceMinor: course.spec.priceMinor } },
      payments: {
        create: {
          provider: 'chapa',
          txRef: `DEMO-${randomUUID()}`,
          status: 'FAILED',
          amountMinor: course.spec.priceMinor,
          currency: 'ETB',
          failureReason: 'The payment was cancelled on the checkout page',
          createdAt: at,
        },
      },
    },
  });
}

interface Outcome {
  key: string;
  userId: string;
  enrollmentId: string;
  course: BuiltCourse;
  completedAt: Date | null;
  reviewable: boolean;
  enrolledAt: Date;
}

/** Writes one learner's history in one course: lessons, quiz attempts, submissions and dates. */
/** `who` is a stable name for the learner, used to seed the review randomness. */
async function simulate(userId: string, who: string, course: BuiltCourse, enrolledAt: Date): Promise<Outcome> {
  const enrollment = course.spec.priceMinor > 0 ? await enrollPaid(userId, course, enrolledAt) : (await db.$transaction((tx) => grantEnrollment(tx, { userId, courseId: course.id, source: 'FREE' }))).enrollment;
  const ageDays = (Date.now() - enrolledAt.getTime()) / DAY;
  const r = rand();
  const stage = ageDays < 2 ? 'started' : r < 0.36 && ageDays > 6 ? 'completed' : r < 0.86 ? 'progress' : 'started';

  const watchable = course.lessons.filter((l) => l.spec.type === 'VIDEO' || l.spec.type === 'ARTICLE');
  const count = stage === 'completed' ? watchable.length : stage === 'progress' ? between(1, Math.max(1, watchable.length - 1)) : 0;
  const finishBy = stage === 'completed' ? after(enrolledAt, Math.min(ageDays, 30)) : after(enrolledAt, ageDays);
  const span = finishBy.getTime() - enrolledAt.getTime();
  const progress: { enrollmentId: string; lessonId: string; positionSeconds: number; completedAt: Date }[] = [];
  watchable.slice(0, count).forEach((l, i) => {
    const seconds = l.spec.type === 'VIDEO' ? l.spec.minutes * 60 : 0;
    progress.push({ enrollmentId: enrollment.id, lessonId: l.id, positionSeconds: seconds, completedAt: new Date(enrolledAt.getTime() + (span * (i + 1)) / (count + 1)) });
  });

  let completedAt: Date | null = null;
  let awaitingGrade = false;
  for (const l of course.lessons) {
    if (l.quizId && l.questions && l.spec.type === 'QUIZ') {
      const reached = stage === 'completed' || (stage === 'progress' && count >= watchable.length - 1 && rand() < 0.5);
      if (!reached) continue;
      let attemptNumber = 1;
      if (rand() < 0.3) {
        const score = between(0, Math.max(0, Math.ceil((l.questions * l.spec.passPercent) / 100) - 1));
        await db.quizAttempt.create({
          data: {
            quizId: l.quizId,
            enrollmentId: enrollment.id,
            attemptNumber: attemptNumber++,
            status: 'SUBMITTED',
            scorePoints: score,
            maxPoints: l.questions,
            scorePercent: Math.round((score / l.questions) * 100),
            passed: false,
            startedAt: finishBy,
            submittedAt: finishBy,
          },
        });
      }
      if (stage === 'completed') {
        const score = between(Math.ceil((l.questions * l.spec.passPercent) / 100), l.questions);
        await db.quizAttempt.create({
          data: {
            quizId: l.quizId,
            enrollmentId: enrollment.id,
            attemptNumber,
            status: 'SUBMITTED',
            scorePoints: score,
            maxPoints: l.questions,
            scorePercent: Math.round((score / l.questions) * 100),
            passed: true,
            startedAt: finishBy,
            submittedAt: finishBy,
          },
        });
        progress.push({ enrollmentId: enrollment.id, lessonId: l.id, positionSeconds: 0, completedAt: finishBy });
      }
    }
    if (l.assignmentId && stage === 'completed' && l.spec.type === 'ASSIGNMENT') {
      awaitingGrade = rand() < 0.2;
      const points = between(65, 98);
      await db.submission.create({
        data: awaitingGrade
          ? { assignmentId: l.assignmentId, enrollmentId: enrollment.id, body: l.spec.sampleAnswer, status: 'SUBMITTED', submittedAt: finishBy }
          : {
              assignmentId: l.assignmentId,
              enrollmentId: enrollment.id,
              body: l.spec.sampleAnswer,
              status: 'GRADED',
              points,
              passed: points >= l.spec.passPoints,
              feedback: pick(FEEDBACK),
              gradedById: course.instructorId,
              submittedAt: finishBy,
              gradedAt: after(finishBy, 2),
            },
      });
      progress.push({ enrollmentId: enrollment.id, lessonId: l.id, positionSeconds: 0, completedAt: finishBy });
    }
  }
  if (progress.length) await db.lessonProgress.createMany({ data: progress });
  if (stage === 'completed' && !awaitingGrade) completedAt = finishBy;

  const next = watchable[count];
  await db.enrollment.update({
    where: { id: enrollment.id },
    data: {
      createdAt: enrolledAt,
      lastAccessedAt: stage === 'started' ? enrolledAt : finishBy,
      resumeLessonId: next?.id ?? null,
      resumePositionSeconds: next?.spec.type === 'VIDEO' && stage === 'progress' ? between(20, next.spec.minutes * 30) : 0,
    },
  });
  return { key: `${who}:${course.spec.key}`, userId, enrollmentId: enrollment.id, course, completedAt, reviewable: count >= 2, enrolledAt };
}

/** Marks a simulated completion through the real rules (which issue the certificate), then backdates it. */
async function finishCompletion(o: Outcome) {
  await evaluateCompletion(o.enrollmentId);
  await db.enrollment.update({ where: { id: o.enrollmentId }, data: { completedAt: o.completedAt } });
  const cert = await db.certificate.findUnique({ where: { enrollmentId: o.enrollmentId }, include: { pdfAsset: true } });
  if (!cert) return false;
  // The stored PDF shows today's date; drop it so it is regenerated with the backdated issue date.
  await db.certificate.update({ where: { id: cert.id }, data: { issuedAt: o.completedAt!, pdfAssetId: null } });
  if (cert.pdfAsset) {
    await db.mediaAsset.delete({ where: { id: cert.pdfAsset.id } });
    await storage.remove(cert.pdfAsset.storageKey).catch(() => undefined);
  }
  await db.notification.updateMany({
    where: { userId: cert.userId, createdAt: { gte: new Date(Date.now() - 600_000) }, type: { in: ['COURSE_COMPLETED', 'CERTIFICATE_ISSUED'] } },
    data: { createdAt: o.completedAt!, readAt: o.completedAt! },
  });
  return true;
}

/** Passes a quiz by answering correctly, through the same attempt flow the player uses. */
async function passQuiz(learner: AuthUser, lessonId: string) {
  const quiz = await db.quiz.findUniqueOrThrow({ where: { lessonId }, include: { questions: { include: { options: true } } } });
  const { attempt } = await startAttempt(learner, quiz.id);
  await submitAttempt(
    learner,
    attempt.id,
    quiz.questions.map((q) => (q.type === 'SHORT_ANSWER' ? { questionId: q.id, text: q.acceptedAnswers[0] } : { questionId: q.id, optionIds: q.options.filter((o) => o.isCorrect).map((o) => o.id) })),
  );
}

async function completeLessons(learner: AuthUser, courseId: string, lessonIds: string[]) {
  const enrollment = await db.enrollment.findUniqueOrThrow({ where: { userId_courseId: { userId: learner.id, courseId } } });
  for (const id of lessonIds) await recordLessonCompletion(enrollment.id, id, courseId);
  return enrollment;
}

// ─── Build everything ──────────────────────────────────────────────────────

async function createDemo() {
  const adminRole = await db.userRole.findFirst({ where: { role: 'SUPER_ADMIN' }, select: { userId: true } });
  if (!adminRole) throw new Error('No administrator found. Run `npm run seed` first.');
  const admin = await asAuth(adminRole.userId);

  // Videos must still exist and allow embedding; warn rather than fail if YouTube is unreachable.
  const videoIds = [...new Set(COURSES.flatMap((c) => c.sections.flatMap((s) => s.lessons.flatMap((l) => (l.type === 'VIDEO' ? [l.video] : [])))))];
  process.stdout.write(`Checking ${videoIds.length} YouTube videos… `);
  for (let i = 0; i < videoIds.length; i += 6) {
    const checks = await Promise.all(videoIds.slice(i, i + 6).map((id) => checkVideo(id)));
    for (const c of checks) if (c.status === 'unavailable') console.warn(`\n  Video ${c.videoId} is no longer available: ${c.reason}`);
  }
  console.log('done');

  // Instructors apply and the administrator approves them (the real workflow).
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const instructors = {} as Record<InstructorKey, AuthUser>;
  await pool(Object.entries(INSTRUCTORS) as [InstructorKey, (typeof INSTRUCTORS)[InstructorKey]][], PARALLEL, ([key, p]) =>
    withRng(key, async () => {
      const base = await account(p.name, key === 'selam' ? 'instructor' : key, { createdAt: daysAgo(between(190, 230)), bio: p.headline });
      await applyAsInstructor(base, { headline: p.headline, bio: p.bio, expertise: p.expertise, website: p.website ?? null });
      await decideInstructorApplication(admin, base.id, 'APPROVED', 'Welcome to the teaching team.');
      instructors[key] = await asAuth(base.id);
    }),
  );
  await db.instructorProfile.updateMany({ where: { userId: { in: Object.values(instructors).map((i) => i.id) } }, data: { reviewedAt: daysAgo(185) } });

  // A pending applicant so the admin can practise the approval step.
  const applicant = await account('Yonas Tadesse', 'applicant', { createdAt: daysAgo(3) });
  await applyAsInstructor(applicant, {
    headline: 'Electrical installation trainer (TVET Level III)',
    bio: 'Yonas teaches electrical installation at a technical college and wants to publish practical wiring and safety courses for TVET learners.',
    expertise: 'Electrical installation, workplace safety',
  });

  process.stdout.write(`Building ${COURSES.length} courses`);
  const built = await pool(COURSES, PARALLEL, (spec) =>
    withRng(spec.key, async () => {
      const course = await buildCourse(instructors[spec.instructor], admin, spec);
      process.stdout.write('.');
      return course;
    }),
  );
  const courses = new Map(built.map((c) => [c.spec.key, c]));
  console.log(' done');
  const published = [...courses.values()].filter((c) => c.spec.state === 'PUBLISHED');

  for (const [key, title, body] of [
    ['algebra', 'Welcome to the course', 'Start with the handout in "How this course works". Post your final task by the end of the month and I will grade it within two days.'],
    ['python', 'Office hours this Saturday', 'I will answer questions about the grade calculator task live on Saturday at 10:00. Post your questions in advance by replying to my email.'],
    ['electrical', 'New safety checklist', 'The workshop safety checklist has been updated. Download it again from the first lesson before your next practical session.'],
    ['excel', 'Practice file added', 'I have added a practice link to the VLOOKUP lesson. Try it before the quiz.'],
  ] as const) {
    const course = courses.get(key)!;
    await createCourseAnnouncement(instructors[course.spec.instructor], course.id, { title, body });
  }

  // ── Story learners: acted out through the API services ──
  const algebra = courses.get('algebra')!;
  const watchable = algebra.lessons.filter((l) => l.spec.type === 'VIDEO' || l.spec.type === 'ARTICLE').map((l) => l.id);
  const quizLesson = algebra.lessons.find((l) => l.quizId)!.id;
  const assignmentId = algebra.lessons.find((l) => l.assignmentId)!.assignmentId!;
  const algebraTask = algebra.lessons.find((l) => l.spec.type === 'ASSIGNMENT')!.spec as Extract<LessonSpec, { type: 'ASSIGNMENT' }>;

  const hana = await account('Hana Girma', 'hana', { createdAt: daysAgo(20), goal: 'Pass the national examination' });
  await enrollFree(hana, algebra.id);
  const hanaEnrollment = await completeLessons(hana, algebra.id, watchable.slice(0, 3));
  await db.enrollment.update({ where: { id: hanaEnrollment.id }, data: { resumeLessonId: watchable[3], resumePositionSeconds: 95, lastAccessedAt: new Date() } });
  await db.lessonProgress.create({ data: { enrollmentId: hanaEnrollment.id, lessonId: watchable[3], positionSeconds: 95 } });

  const liya = await account('Liya Haile', 'liya', { createdAt: daysAgo(25), goal: 'Pass the national examination' });
  await enrollFree(liya, algebra.id);
  await completeLessons(liya, algebra.id, watchable);
  await passQuiz(liya, quizLesson);
  await submitAssignment(liya, assignmentId, {
    body: '1. 4x + 3 = 19 → subtract 3 from both sides: 4x = 16 → divide by 4: x = 4.\n2. 7x − 2 = 3x + 14 → subtract 3x: 4x − 2 = 14 → add 2: 4x = 16 → x = 4.\n3. x/3 + 5 = 9 → subtract 5: x/3 = 4 → multiply by 3: x = 12.\nIn each step I did the same thing to both sides so the equation stayed balanced.',
    fileAssetIds: [],
  });

  const abel = await account('Abel Mekonnen', 'abel', { createdAt: daysAgo(40), goal: 'Prepare for university' });
  await enrollFree(abel, algebra.id);
  await completeLessons(abel, algebra.id, watchable);
  await passQuiz(abel, quizLesson);
  const abelSubmission = await submitAssignment(abel, assignmentId, { body: algebraTask.sampleAnswer, fileAssetIds: [] });
  await grade(instructors.selam, abelSubmission.id, { decision: 'GRADE', points: 92, feedback: 'Excellent, every step is clear. Watch the sign when you move terms across in question 2.' });
  await upsertReview(abel, algebra.id, { rating: 5, body: 'Short videos and the handout made it easy. I finally understand why we do the same thing to both sides.' });
  const abelExcel = await simulate(abel.id, 'abel', courses.get('excel')!, daysAgo(12)); // Abel also bought the Excel course

  // ── Learners with history ──
  const categories = await db.category.findMany({ select: { id: true, slug: true, levels: { select: { id: true } } } });
  const outcomes: Outcome[] = [abelExcel];
  const learnerIds: string[] = [];
  process.stdout.write(`Simulating ${FIRST_NAMES.length} learners`);
  await pool(FIRST_NAMES, PARALLEL, (first) =>
    withRng(first, async () => {
      const last = pick(LAST_NAMES);
      const ageDays = between(4, 175);
      const createdAt = daysAgo(ageDays);
      const interestCats = [...new Set([pick(categories), pick(categories)])];
      const levelPool = interestCats[0].levels;
      const learner = await account(`${first} ${last}`, `${first}.${last}`.toLowerCase(), {
        createdAt,
        bio: `Learner from ${pick(CITIES)}.`,
        goal: pick(GOALS),
        levelId: levelPool.length ? pick(levelPool).id : null,
        interests: interestCats.map((c) => c.id),
      });
      learnerIds.push(learner.id);

      const chosen = published.filter((c) => rand() < c.spec.popularity * (interestCats.some((i) => i.slug === c.spec.category) ? 2.2 : 1)).slice(0, 5);
      if (!chosen.length) chosen.push(pick(published.filter((c) => c.spec.priceMinor === 0)));
      for (const course of chosen) {
        const window = Math.min(ageDays, course.spec.publishedDaysAgo);
        outcomes.push(await simulate(learner.id, first, course, daysAgo(between(0, Math.max(0, window - 1)))));
      }
      if (rand() < 0.1) {
        const paid = published.filter((c) => c.spec.priceMinor > 0 && !chosen.includes(c));
        if (paid.length) await abandonedCheckout(learner.id, pick(paid), daysAgo(between(1, Math.min(ageDays, 30))));
      }
      process.stdout.write('.');
    }),
  );
  console.log(' done');
  outcomes.sort((a, b) => a.key.localeCompare(b.key));

  // Stored progress, then completions through the real rules (certificates are issued here).
  await pool(published, PARALLEL, (c) => refreshCourseProgress(c.id));
  process.stdout.write('Issuing certificates');
  const issued = await pool(
    outcomes.filter((x) => x.completedAt),
    PARALLEL,
    async (o) => {
      const ok = await finishCompletion(o);
      process.stdout.write('.');
      return ok;
    },
  );
  const certificates = 1 + issued.filter(Boolean).length; // + Abel's
  console.log(' done');

  // Reviews from learners who got far enough to judge the course.
  const reviewRows = (
    await Promise.all(
      outcomes.map((o) =>
        withRng(`${o.key}:review`, async () => {
          if (!(o.completedAt ? rand() < 0.8 : o.reviewable && rand() < 0.35)) return null;
          const roll = rand();
          const rating = (roll < 0.58 ? 5 : roll < 0.9 ? 4 : 3) as 3 | 4 | 5;
          return { enrollmentId: o.enrollmentId, courseId: o.course.id, userId: o.userId, rating, body: pick(REVIEWS[rating]), createdAt: after(o.completedAt ?? o.enrolledAt, 10) };
        }),
      ),
    )
  ).filter((r) => r !== null);
  await db.review.createMany({ data: reviewRows });
  const reviews = reviewRows.length + 1; // + Abel's

  // A recent purchase with a refund request, for the finance queue.
  const recent = await db.payment.findFirst({ where: { status: 'SUCCEEDED', order: { userId: { in: learnerIds } } }, orderBy: { createdAt: 'desc' }, include: { order: true } });
  if (recent)
    await db.refund.create({
      data: { paymentId: recent.id, amountMinor: recent.amountMinor, reason: 'I bought this course by mistake. I meant to buy the Biology course for my brother.', requestedById: recent.order.userId },
    });

  // Learning paths, created and published by the administrator.
  for (const p of PATHS) {
    const category = categories.find((c) => c.slug === p.category)!;
    const level = await db.educationLevel.findFirst({ where: { categoryId: category.id, name: p.level } });
    const path = await createPath(admin, { title: p.title, summary: p.summary, description: p.summary, categoryId: category.id, educationLevelId: level?.id ?? null, outcomes: [] });
    const ids = p.courses.map((k) => courses.get(k)!.id);
    await setPathCourses(
      admin,
      path.id,
      ids.map((courseId) => ({ courseId, isRequired: true })),
    );
    await setPathStatus(admin, path.id, 'PUBLISHED');
    const joined = await db.enrollment.groupBy({ by: ['userId'], where: { courseId: { in: ids }, userId: { in: learnerIds } }, _count: { userId: true } });
    const members = joined.filter((j) => j._count.userId >= 2);
    if (members.length) await db.learningPathEnrollment.createMany({ data: members.map((j) => ({ userId: j.userId, pathId: path.id })) });
  }

  for (const m of CONTACT_MESSAGES) {
    await db.contactMessage.create({ data: { name: m.name, email: `${m.name.split(' ')[0].toLowerCase()}${DOMAIN}`, topic: m.topic, message: m.message, createdAt: daysAgo(between(0, 6)) } });
  }

  const certificate = await db.certificate.findFirst({ where: { userId: abel.id }, select: { verificationCode: true } });
  const revenue = await db.order.aggregate({ where: { status: 'PAID', userId: { in: [...learnerIds, abel.id] } }, _sum: { totalMinor: true } });
  return {
    admin,
    certificate,
    algebra,
    excel: courses.get('excel')!,
    stats: { courses: published.length, learners: learnerIds.length + 3, enrollments: outcomes.length + 3, certificates, reviews, orders: orderCount, revenue: (revenue._sum.totalMinor ?? 0) / 100 },
  };
}

// ─── Main ──────────────────────────────────────────────────────────────────

try {
  if (args.has('--remove') || args.has('--reset')) {
    const removed = await removeDemo();
    if (!removed) console.log('No demo data found.');
    if (args.has('--remove')) process.exit(0);
  } else if (await db.user.findFirst({ where: { email: { endsWith: DOMAIN } } })) {
    console.log('The demo already exists. Use `npm run seed:demo -- --reset` to start it again.');
    process.exit(0);
  }

  const started = Date.now();
  const result = await createDemo();
  const s = result.stats;
  const app = env.APP_ORIGIN;
  console.log(`
Demo ready in ${Math.round((Date.now() - started) / 1000)} s: ${s.courses} published courses, ${s.learners} learners, ${s.enrollments} enrollments,
${s.certificates} certificates, ${s.reviews} reviews, ${s.orders} paid orders (${s.revenue.toLocaleString('en')} ETB).

Every demo account uses the password: ${PASSWORD}

  Role         Email                               What to try
  Instructor   instructor${DOMAIN}         Selam: grade Liya's final task → her certificate is issued
  Instructors  samuel / tewodros / rahel / meron / yared / kebede / mekdes ${DOMAIN}
  Learner      hana${DOMAIN}               Resume the course in the middle of a video
  Learner      liya${DOMAIN}               Waiting for her grade (then check certificates)
  Learner      abel${DOMAIN}               Completed: certificate, review; also bought Excel
  Learners     e.g. bethlehem.<surname>${DOMAIN} (see Admin → Users)
  Applicant    applicant${DOMAIN}          Instructor application waiting for approval
  Admin        ${result.admin.email} (your own password)  Approve Yonas, review "Digital Marketing Basics"

  Free course   ${app}/courses/${result.algebra.slug}
  Paid course   ${app}/courses/${result.excel.slug}   (new checkouts need Chapa test keys)
  Certificate   ${result.certificate ? `${app}/verify/${result.certificate.verificationCode}` : 'not issued (check the API log)'}

Emails are printed in the API log while EMAIL_TRANSPORT=log.
`);
} finally {
  await db.$disconnect();
}
