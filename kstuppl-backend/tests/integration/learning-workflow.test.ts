/**
 * The mandatory end-to-end business workflow, exercised through the real HTTP API and PostgreSQL:
 * super admin → administrator and instructor → course authoring → review → publication →
 * learner registration, enrollment, progress, quiz, assignment → grading → certificate → verification.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../../src/config/db.js';
import { memoryOutbox } from '../../src/integrations/email.js';
import { OWNER, api, bearer, login, mockYouTube, register, tokenFrom, type Session } from '../helpers.js';

const VIDEO = 'dQw4w9WgXcQ';
const youtube = mockYouTube([VIDEO]);

let owner: Session;
let admin: Session;
let instructor: Session;
let student: Session;
let outsider: Session;
const ids: Record<string, string> = {};

beforeAll(async () => {
  owner = await login(OWNER.email, OWNER.password);
});
afterAll(async () => {
  youtube.mockRestore();
  await db.$disconnect();
});

describe('1. Super admin creates an administrator and an instructor', () => {
  it('invites an administrator who activates the account', async () => {
    const res = await api.post('/api/v1/admin/invitations').set(bearer(owner)).send({ name: 'Almaz Admin', email: 'admin@kstuppl.test', role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.data.inviteUrl).toContain('/accept-invite?token=');
    expect(memoryOutbox.some((m) => m.to === 'admin@kstuppl.test')).toBe(true);
    const accepted = await api.post('/api/v1/auth/accept-invite').send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Admin-Pass-2026-ok' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.user.roles).toContain('ADMIN');
    admin = await login('admin@kstuppl.test', 'Admin-Pass-2026-ok');
    expect(admin.user.roles).toEqual(expect.arrayContaining(['ADMIN', 'STUDENT']));
  });

  it('refuses to let an administrator create another administrator', async () => {
    const res = await api.post('/api/v1/admin/invitations').set(bearer(admin)).send({ name: 'Other', email: 'other-admin@kstuppl.test', role: 'ADMIN' });
    expect(res.status).toBe(403);
  });

  it('authorizes an instructor who then signs in', async () => {
    const res = await api.post('/api/v1/admin/invitations').set(bearer(owner)).send({ name: 'Tesfaye Instructor', email: 'teacher@kstuppl.test', role: 'INSTRUCTOR' });
    expect(res.status).toBe(201);
    await api.post('/api/v1/auth/accept-invite').send({ token: tokenFrom(res.body.data.inviteUrl), password: 'Teacher-Pass-2026' }).expect(200);
    instructor = await login('teacher@kstuppl.test', 'Teacher-Pass-2026');
    expect(instructor.user.roles).toContain('INSTRUCTOR');
  });

  it('does not reuse an invitation link', async () => {
    const invite = await db.verificationToken.findFirst({ where: { purpose: 'ACCOUNT_INVITE', usedAt: { not: null } } });
    expect(invite).not.toBeNull();
  });
});

describe('2. Instructor builds a course', () => {
  it('creates a draft and fills in information, classification and pricing', async () => {
    const taxonomy = (await api.get('/api/v1/taxonomy')).body.data;
    const category = taxonomy.categories.find((c: { slug: string }) => c.slug === 'professional-and-career-skills');
    const language = taxonomy.languages.find((l: { code: string }) => l.code === 'en');
    const level = taxonomy.levels.find((l: { categoryId: string }) => l.categoryId === category.id);
    const created = await api.post('/api/v1/instructor/courses').set(bearer(instructor)).send({ title: 'Practical Data Analysis' });
    expect(created.status).toBe(201);
    ids.course = created.body.data.id;
    const updated = await api
      .patch(`/api/v1/instructor/courses/${ids.course}`)
      .set(bearer(instructor))
      .send({
        subtitle: 'Clean, analyse and present real data',
        description: 'A hands-on course that takes you from raw spreadsheets to clear, defensible conclusions. You will practise cleaning data, summarising it and communicating findings to decision makers.',
        outcomes: ['Clean messy datasets', 'Summarise data with descriptive statistics', 'Present findings clearly'],
        requirements: ['Basic computer skills'],
        difficulty: 'BEGINNER',
        progression: 'SEQUENTIAL',
        primaryCategoryId: category.id,
        languageId: language.id,
        educationLevelId: level.id,
        priceMinor: 0,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.categoryIds).toContain(category.id);
    expect(updated.body.data.readiness.length).toBeGreaterThan(0);
  });

  it('rejects a price outside the configured range', async () => {
    const res = await api.patch(`/api/v1/instructor/courses/${ids.course}`).set(bearer(instructor)).send({ priceMinor: 50 });
    expect(res.status).toBe(400);
  });

  it('builds the curriculum: sections, video, article, quiz and assignment lessons', async () => {
    const section = await api.post(`/api/v1/instructor/courses/${ids.course}/sections`).set(bearer(instructor)).send({ title: 'Foundations' });
    expect(section.status).toBe(201);
    ids.section = section.body.data.id;
    const lesson = (title: string, type: string) => api.post(`/api/v1/instructor/sections/${ids.section}/lessons`).set(bearer(instructor)).send({ title, type });
    ids.video = (await lesson('Welcome and course map', 'VIDEO')).body.data.id;
    ids.article = (await lesson('What makes data trustworthy', 'ARTICLE')).body.data.id;
    ids.quizLesson = (await lesson('Check your understanding', 'QUIZ')).body.data.id;
    ids.assignmentLesson = (await lesson('Clean a real dataset', 'ASSIGNMENT')).body.data.id;

    const badVideo = await api.patch(`/api/v1/instructor/lessons/${ids.video}`).set(bearer(instructor)).send({ youtubeUrl: 'https://www.youtube.com/watch?v=AAAAAAAAAAA' });
    expect(badVideo.status).toBe(400);
    expect(badVideo.body.error.message).toMatch(/removed|does not exist/);
    const video = await api.patch(`/api/v1/instructor/lessons/${ids.video}`).set(bearer(instructor)).send({ youtubeUrl: `https://youtu.be/${VIDEO}`, durationMinutes: 6, isFreePreview: true });
    expect(video.status).toBe(200);
    expect(video.body.data.youtubeVideoId).toBe(VIDEO);
    await api.patch(`/api/v1/instructor/lessons/${ids.article}`).set(bearer(instructor)).send({ content: 'Trustworthy data is complete, consistent, accurate and timely. In this lesson we look at each property and how to check it in practice.', durationMinutes: 8 }).expect(200);
  });

  it('reorders lessons inside the section', async () => {
    const order = [ids.article, ids.video, ids.quizLesson, ids.assignmentLesson];
    await api.put(`/api/v1/instructor/sections/${ids.section}/lessons/order`).set(bearer(instructor)).send({ lessonIds: order }).expect(204);
    await api.put(`/api/v1/instructor/sections/${ids.section}/lessons/order`).set(bearer(instructor)).send({ lessonIds: [ids.video, ids.article, ids.quizLesson, ids.assignmentLesson] }).expect(204);
    const lessons = await db.lesson.findMany({ where: { sectionId: ids.section }, orderBy: { position: 'asc' } });
    expect(lessons.map((l) => l.id)).toEqual([ids.video, ids.article, ids.quizLesson, ids.assignmentLesson]);
  });

  it('attaches a link and an uploaded PDF resource', async () => {
    await api.post(`/api/v1/instructor/lessons/${ids.article}/resources`).set(bearer(instructor)).send({ kind: 'LINK', title: 'Open data portal', url: 'https://data.worldbank.org' }).expect(201);
    const pdf = Buffer.from('%PDF-1.4\n% test resource\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const upload = await api.post('/api/v1/media/uploads').set(bearer(instructor)).send({ purpose: 'LESSON_RESOURCE', fileName: 'checklist.pdf', contentType: 'application/pdf', sizeBytes: pdf.length });
    expect(upload.status).toBe(201);
    expect(upload.body.data.upload.via).toBe('api');
    await api.put(`/api/v1/${upload.body.data.upload.url}`).set('Content-Type', 'application/pdf').send(pdf).expect(200);
    const done = await api.post(`/api/v1/media/${upload.body.data.asset.id}/complete`).set(bearer(instructor));
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('READY');
    ids.resourceAsset = done.body.data.id;
    await api.post(`/api/v1/instructor/lessons/${ids.article}/resources`).set(bearer(instructor)).send({ kind: 'FILE', title: 'Data quality checklist', assetId: ids.resourceAsset }).expect(201);
  });

  it('rejects an upload whose content does not match its declared type', async () => {
    const fake = Buffer.from('<html><script>alert(1)</script></html>');
    const upload = await api.post('/api/v1/media/uploads').set(bearer(instructor)).send({ purpose: 'LESSON_RESOURCE', fileName: 'notes.pdf', contentType: 'application/pdf', sizeBytes: fake.length });
    await api.put(`/api/v1/${upload.body.data.upload.url}`).set('Content-Type', 'application/pdf').send(fake).expect(200);
    const done = await api.post(`/api/v1/media/${upload.body.data.asset.id}/complete`).set(bearer(instructor));
    expect(done.status).toBe(400);
    const disallowed = await api.post('/api/v1/media/uploads').set(bearer(instructor)).send({ purpose: 'LESSON_RESOURCE', fileName: 'run.exe', contentType: 'application/x-msdownload', sizeBytes: 10 });
    expect(disallowed.status).toBe(400);
  });

  it('creates quiz questions with validated answer keys', async () => {
    const quiz = await api.get(`/api/v1/instructor/lessons/${ids.quizLesson}/quiz`).set(bearer(instructor));
    expect(quiz.status).toBe(200);
    ids.quiz = quiz.body.data.id;
    const invalid = await api.post(`/api/v1/instructor/quizzes/${ids.quiz}/questions`).set(bearer(instructor)).send({ type: 'SINGLE_CHOICE', prompt: 'Which is right?', options: [{ text: 'A', isCorrect: true }, { text: 'B', isCorrect: true }] });
    expect(invalid.status).toBe(400);
    const q1 = await api.post(`/api/v1/instructor/quizzes/${ids.quiz}/questions`).set(bearer(instructor)).send({ type: 'SINGLE_CHOICE', prompt: 'Which property describes data without gaps?', options: [{ text: 'Completeness', isCorrect: true }, { text: 'Timeliness', isCorrect: false }, { text: 'Volume', isCorrect: false }], explanation: 'Complete data has no missing values.' });
    expect(q1.status).toBe(201);
    ids.q1 = q1.body.data.id;
    ids.q1correct = q1.body.data.options.find((o: { isCorrect: boolean }) => o.isCorrect).id;
    ids.q1wrong = q1.body.data.options.find((o: { isCorrect: boolean }) => !o.isCorrect).id;
    const q2 = await api.post(`/api/v1/instructor/quizzes/${ids.quiz}/questions`).set(bearer(instructor)).send({ type: 'SHORT_ANSWER', prompt: 'Name the statistic for the middle value of sorted data.', acceptedAnswers: ['median'] });
    expect(q2.status).toBe(201);
    ids.q2 = q2.body.data.id;
    await api.patch(`/api/v1/instructor/quizzes/${ids.quiz}`).set(bearer(instructor)).send({ passPercent: 100, maxAttempts: 3 }).expect(200);
  });

  it('writes the assignment brief', async () => {
    const before = await api.get(`/api/v1/instructor/courses/${ids.course}`).set(bearer(instructor));
    expect(before.body.data.readiness.map((r: { message: string }) => r.message)).toEqual(expect.arrayContaining([expect.stringMatching(/^Assignment ".+" needs instructions$/)]));
    const a = await api.get(`/api/v1/instructor/lessons/${ids.assignmentLesson}/assignment`).set(bearer(instructor));
    ids.assignment = a.body.data.id;
    const res = await api.patch(`/api/v1/instructor/assignments/${ids.assignment}`).set(bearer(instructor)).send({ kind: 'PROJECT', instructions: 'Download the sample sales file, remove duplicates and fix inconsistent dates. Explain each change you made.', maxPoints: 100, passPoints: 60 });
    expect(res.status).toBe(200);
  });

  it('prevents other instructors and students from editing the course', async () => {
    outsider = await register('Outside Learner', 'outsider@kstuppl.test');
    const res = await api.patch(`/api/v1/instructor/courses/${ids.course}`).set(bearer(outsider)).send({ title: 'Hijacked title' });
    expect(res.status).toBe(403);
  });

  it('submits for review once the readiness checklist is satisfied', async () => {
    const detail = await api.get(`/api/v1/instructor/courses/${ids.course}`).set(bearer(instructor));
    expect(detail.body.data.readiness).toEqual([]);
    const res = await api.post(`/api/v1/instructor/courses/${ids.course}/submit`).set(bearer(instructor)).send({ note: 'Ready for review' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('PENDING_REVIEW');
    const locked = await api.patch(`/api/v1/instructor/courses/${ids.course}`).set(bearer(instructor)).send({ title: 'Changed while in review' });
    expect(locked.status).toBe(409);
  });
});

describe('3. Administrator reviews and publishes', () => {
  it('requires a note to request changes, then approves', async () => {
    const noNote = await api.post(`/api/v1/admin/courses/${ids.course}/decision`).set(bearer(admin)).send({ decision: 'REQUEST_CHANGES' });
    expect(noNote.status).toBe(400);
    const approved = await api.post(`/api/v1/admin/courses/${ids.course}/decision`).set(bearer(admin)).send({ decision: 'APPROVE', note: 'Clear and well structured.' });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('PUBLISHED');
    const again = await api.post(`/api/v1/admin/courses/${ids.course}/decision`).set(bearer(admin)).send({ decision: 'APPROVE' });
    expect(again.status).toBe(409);
    const notes = await db.notification.findMany({ where: { userId: instructor.user.id, type: 'COURSE_PUBLISHED' } });
    expect(notes).toHaveLength(1);
  });
});

describe('4. Learner discovers, enrolls and learns', () => {
  it('registers and finds the course in the catalogue', async () => {
    student = await register('Hanna Learner', 'hanna@kstuppl.test');
    expect(student.user.roles).toEqual(['STUDENT']);
    const search = await api.get('/api/v1/courses').query({ search: 'data analysis', category: 'professional-and-career-skills', price: 'free' });
    expect(search.status).toBe(200);
    expect(search.body.meta.total).toBe(1);
    ids.slug = search.body.data[0].slug;
  });

  it('shows the public course page without exposing protected lesson content', async () => {
    const page = await api.get(`/api/v1/courses/${ids.slug}`).set(bearer(student));
    expect(page.status).toBe(200);
    const lessons = page.body.data.sections.flatMap((s: { lessons: unknown[] }) => s.lessons);
    expect(lessons).toHaveLength(4);
    expect(JSON.stringify(page.body.data)).not.toContain('Trustworthy data is complete');
    expect(page.body.data.viewer.enrolled).toBe(false);
    const preview = await api.get(`/api/v1/courses/${ids.slug}/preview/${ids.video}`);
    expect(preview.body.data.youtubeVideoId).toBe(VIDEO);
    const notPreview = await api.get(`/api/v1/courses/${ids.slug}/preview/${ids.article}`);
    expect(notPreview.status).toBe(404);
  });

  it('blocks lesson access before enrollment', async () => {
    const res = await api.get(`/api/v1/learn/lessons/${ids.article}`).set(bearer(student));
    expect(res.status).toBe(403);
  });

  it('enrolls once, even when the request is repeated', async () => {
    const [a, b] = await Promise.all([
      api.post(`/api/v1/courses/${ids.course}/enroll`).set(bearer(student)),
      api.post(`/api/v1/courses/${ids.course}/enroll`).set(bearer(student)),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.data.id).toBe(b.body.data.id);
    expect(await db.enrollment.count({ where: { userId: student.user.id } })).toBe(1);
  });

  it('enforces sequential progression', async () => {
    const player = await api.get(`/api/v1/learn/${ids.slug}`).set(bearer(student));
    expect(player.status).toBe(200);
    const flat = player.body.data.sections[0].lessons;
    expect(flat[0].locked).toBe(false);
    expect(flat[1].locked).toBe(true);
    const early = await api.post(`/api/v1/learn/lessons/${ids.article}/complete`).set(bearer(student));
    expect(early.status).toBe(409);
  });

  it('records lesson completion idempotently and persists progress', async () => {
    // The 6-minute video counts as watched from 288 s (80%); 95 s is not enough.
    await api.put(`/api/v1/learn/lessons/${ids.video}/position`).set(bearer(student)).send({ positionSeconds: 95 }).expect(204);
    const unwatched = await api.post(`/api/v1/learn/lessons/${ids.video}/complete`).set(bearer(student));
    expect(unwatched.status).toBe(409);
    // The player's real length wins over a longer hand-entered duration (120 s video: 60 s required).
    const shortVideo = await api.post(`/api/v1/learn/lessons/${ids.video}/complete`).set(bearer(student)).send({ positionSeconds: 100, durationSeconds: 120 });
    expect(shortVideo.status).toBe(200);
    await db.lessonProgress.updateMany({ where: { lessonId: ids.video }, data: { completedAt: null } });
    await api.put(`/api/v1/learn/lessons/${ids.video}/position`).set(bearer(student)).send({ positionSeconds: 300 }).expect(204);
    const first = await api.post(`/api/v1/learn/lessons/${ids.video}/complete`).set(bearer(student));
    const repeat = await api.post(`/api/v1/learn/lessons/${ids.video}/complete`).set(bearer(student));
    expect(first.status).toBe(200);
    expect(repeat.body.data.completedLessons).toBe(1);
    await api.post(`/api/v1/learn/lessons/${ids.article}/complete`).set(bearer(student)).expect(200);
    const enrollment = await db.enrollment.findUniqueOrThrow({ where: { userId_courseId: { userId: student.user.id, courseId: ids.course } } });
    expect(enrollment.completedLessons).toBe(2);
    expect(enrollment.progressPercent).toBe(50);
    expect(enrollment.resumeLessonId).toBe(ids.video);
    expect(await db.lessonProgress.count({ where: { enrollmentId: enrollment.id } })).toBe(2);
  });

  it('lets the learner download a resource but not someone who is not enrolled', async () => {
    const resource = await db.lessonResource.findFirstOrThrow({ where: { kind: 'FILE' } });
    const ok = await api.get(`/api/v1/learn/resources/${resource.id}/download`).set(bearer(student));
    expect(ok.status).toBe(200);
    const file = await api.get(ok.body.data.url.replace('/api/backend', '/api/v1'));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
    const denied = await api.get(`/api/v1/learn/resources/${resource.id}/download`).set(bearer(outsider));
    expect(denied.status).toBe(403);
  });
});

describe('5. Assessment and assignment', () => {
  it('never sends answer keys to the learner and grades attempts', async () => {
    const started = await api.post(`/api/v1/quizzes/${ids.quiz}/attempts`).set(bearer(student));
    expect(started.status).toBe(201);
    expect(JSON.stringify(started.body.data)).not.toContain('isCorrect');
    expect(JSON.stringify(started.body.data)).not.toContain('median');
    const resumed = await api.post(`/api/v1/quizzes/${ids.quiz}/attempts`).set(bearer(student));
    expect(resumed.body.data.attempt.id).toBe(started.body.data.attempt.id);
    const failed = await api.post(`/api/v1/attempts/${started.body.data.attempt.id}/submit`).set(bearer(student)).send({ answers: [{ questionId: ids.q1, optionIds: [ids.q1wrong] }, { questionId: ids.q2, text: 'mean' }] });
    expect(failed.status).toBe(200);
    expect(failed.body.data.attempt.passed).toBe(false);
    // Attempts remain, so the answer key stays hidden until the quiz is passed or attempts run out.
    expect(failed.body.data.answerKey).toBe('after-finish');
    expect(JSON.stringify(failed.body.data.review)).not.toContain('isCorrect":true');

    const second = await api.post(`/api/v1/quizzes/${ids.quiz}/attempts`).set(bearer(student));
    expect(second.body.data.attempt.attemptNumber).toBe(2);
    const passed = await api.post(`/api/v1/attempts/${second.body.data.attempt.id}/submit`).set(bearer(student)).send({ answers: [{ questionId: ids.q1, optionIds: [ids.q1correct] }, { questionId: ids.q2, text: '  Median ' }] });
    expect(passed.body.data.attempt.passed).toBe(true);
    expect(passed.body.data.attempt.scorePercent).toBe(100);
    expect(passed.body.data.answerKey).toBe('shown');
    expect(passed.body.data.review[0].options.some((o: { isCorrect?: boolean }) => o.isCorrect)).toBe(true);
    const earlier = await api.get(`/api/v1/attempts/${started.body.data.attempt.id}`).set(bearer(student));
    expect(earlier.body.data.answerKey).toBe('shown');
    const duplicateSubmit = await api.post(`/api/v1/attempts/${second.body.data.attempt.id}/submit`).set(bearer(student)).send({ answers: [] });
    expect(duplicateSubmit.body.data.attempt.scorePercent).toBe(100);
    const otherUser = await api.get(`/api/v1/attempts/${second.body.data.attempt.id}`).set(bearer(outsider));
    expect(otherUser.status).toBe(404);
  });

  it('accepts an assignment submission with an attachment', async () => {
    const empty = await api.put(`/api/v1/assignments/${ids.assignment}/submission`).set(bearer(student)).send({ body: '' });
    expect(empty.status).toBe(400);
    const file = Buffer.from('date,amount\n2026-01-01,10\n');
    const upload = await api.post('/api/v1/media/uploads').set(bearer(student)).send({ purpose: 'SUBMISSION_ATTACHMENT', fileName: 'clean.csv', contentType: 'text/csv', sizeBytes: file.length });
    await api.put(`/api/v1/${upload.body.data.upload.url}`).set('Content-Type', 'text/csv').send(file).expect(200);
    await api.post(`/api/v1/media/${upload.body.data.asset.id}/complete`).set(bearer(student)).expect(200);
    ids.attachment = upload.body.data.asset.id;
    const res = await api.put(`/api/v1/assignments/${ids.assignment}/submission`).set(bearer(student)).send({ body: 'I removed 14 duplicate rows and normalised all dates to ISO 8601.', fileAssetIds: [ids.attachment] });
    expect(res.status).toBe(200);
    ids.submission = res.body.data.id;
    const denied = await api.get(`/api/v1/submission-files/${ids.attachment}/download`).set(bearer(outsider));
    expect(denied.status).toBe(403);
    const instructorView = await api.get(`/api/v1/submission-files/${ids.attachment}/download`).set(bearer(instructor));
    expect(instructorView.status).toBe(200);
  });

  it('does not issue a certificate before the assignment is graded', async () => {
    const res = await api.post('/api/v1/me/certificates').set(bearer(student)).send({ courseId: ids.course });
    expect(res.status).toBe(409);
  });

  it('lets the instructor request a revision and then grade the resubmission', async () => {
    const queue = await api.get('/api/v1/instructor/submissions').query({ status: 'SUBMITTED' }).set(bearer(instructor));
    expect(queue.body.data.map((s: { id: string }) => s.id)).toContain(ids.submission);
    const studentGrading = await api.post(`/api/v1/instructor/submissions/${ids.submission}/grade`).set(bearer(student)).send({ decision: 'GRADE', points: 100, feedback: 'self' });
    expect(studentGrading.status).toBe(403);
    await api.post(`/api/v1/instructor/submissions/${ids.submission}/grade`).set(bearer(instructor)).send({ decision: 'REQUEST_REVISION', feedback: 'Explain how you handled missing amounts.' }).expect(200);
    await api.put(`/api/v1/assignments/${ids.assignment}/submission`).set(bearer(student)).send({ body: 'Removed duplicates, normalised dates and imputed 3 missing amounts with the median.', fileAssetIds: [ids.attachment] }).expect(200);
    const tooMany = await api.post(`/api/v1/instructor/submissions/${ids.submission}/grade`).set(bearer(instructor)).send({ decision: 'GRADE', points: 150, feedback: 'Great' });
    expect(tooMany.status).toBe(400);
    const graded = await api.post(`/api/v1/instructor/submissions/${ids.submission}/grade`).set(bearer(instructor)).send({ decision: 'GRADE', points: 88, feedback: 'Thorough and well explained.' });
    expect(graded.status).toBe(200);
    expect(graded.body.data.passed).toBe(true);
    expect(graded.body.data.revision).toBe(2);
  });
});

describe('6. Completion, certificate and verification', () => {
  it('completes the course and issues exactly one certificate', async () => {
    const enrollment = await db.enrollment.findUniqueOrThrow({ where: { userId_courseId: { userId: student.user.id, courseId: ids.course } } });
    expect(enrollment.completedAt).not.toBeNull();
    expect(enrollment.progressPercent).toBe(100);
    const certs = await api.get('/api/v1/me/certificates').set(bearer(student));
    expect(certs.body.data).toHaveLength(1);
    ids.certificate = certs.body.data[0].id;
    ids.code = certs.body.data[0].verificationCode;
    const claimAgain = await api.post('/api/v1/me/certificates').set(bearer(student)).send({ courseId: ids.course });
    expect(claimAgain.body.data.id).toBe(ids.certificate);
    expect(await db.certificate.count()).toBe(1);
  });

  it('produces a downloadable PDF for the holder only', async () => {
    const pdf = await api.get(`/api/v1/certificates/${ids.certificate}/pdf`).set(bearer(student)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const other = await api.get(`/api/v1/certificates/${ids.certificate}/pdf`).set(bearer(outsider));
    expect(other.status).toBe(404);
  });

  it('verifies publicly and respects the holder name preference', async () => {
    const res = await api.get(`/api/v1/certificates/verify/${ids.code}`);
    expect(res.body.data.valid).toBe(true);
    expect(res.body.data.recipientName).toBe('Hanna Learner');
    expect(res.body.data).not.toHaveProperty('email');
    await api.patch(`/api/v1/me/certificates/${ids.certificate}`).set(bearer(student)).send({ showRecipientName: false }).expect(200);
    const hidden = await api.get(`/api/v1/certificates/verify/${ids.code}`);
    expect(hidden.body.data.recipientName).toBe('H. L.');
    const unknown = await api.get('/api/v1/certificates/verify/KST-AAAA-BBBB-CCCC');
    expect(unknown.body.data.valid).toBe(false);
  });

  it('lets an authorised administrator revoke and reinstate', async () => {
    await api.post(`/api/v1/admin/certificates/${ids.certificate}/revoke`).set(bearer(student)).send({ reason: 'Not allowed' }).expect(403);
    await api.post(`/api/v1/admin/certificates/${ids.certificate}/revoke`).set(bearer(admin)).send({ reason: 'Issued in error during audit' }).expect(200);
    const revoked = await api.get(`/api/v1/certificates/verify/${ids.code}`);
    expect(revoked.body.data.status).toBe('REVOKED');
    await api.post(`/api/v1/admin/certificates/${ids.certificate}/reinstate`).set(bearer(admin)).expect(200);
  });

  it('records the business trail in the audit log', async () => {
    const actions = (await db.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['user.invite', 'course.submitted', 'course.approved', 'enrollment.free', 'submission.grade', 'certificate.issue', 'certificate.revoke']));
  });
});

describe('7. Reviews and analytics', () => {
  it('accepts one review per enrolled learner and reports real metrics', async () => {
    await api.put(`/api/v1/courses/${ids.course}/review`).set(bearer(outsider)).send({ rating: 1, body: 'not enrolled' }).expect(403);
    await api.put(`/api/v1/courses/${ids.course}/review`).set(bearer(student)).send({ rating: 5, body: 'Practical and clear.' }).expect(200);
    await api.put(`/api/v1/courses/${ids.course}/review`).set(bearer(student)).send({ rating: 4, body: 'Practical and clear.' }).expect(200);
    expect(await db.review.count()).toBe(1);
    const overview = await api.get('/api/v1/admin/overview').set(bearer(admin));
    expect(overview.body.data.learning.completions).toBe(1);
    expect(overview.body.data.courses.PUBLISHED).toBe(1);
    const mine = await api.get('/api/v1/instructor/analytics').set(bearer(instructor));
    expect(mine.body.data.totals.learners).toBe(1);
    expect(mine.body.data.courses[0].rating).toBe(4);
  });
});
