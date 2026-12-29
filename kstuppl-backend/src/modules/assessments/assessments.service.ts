import type { Prisma, QuestionType } from '@prisma/client';
import { db, lockKey } from '../../config/db.js';
import { type AuthUser, can } from '../../common/auth.js';
import { badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { editableLesson, managedCourse } from '../courses/course-access.js';
import { courseAccess } from '../learning/learning.service.js';
import { recordLessonCompletion } from '../learning/progress.service.js';

const SUBMIT_GRACE_MS = 2 * 60_000;

// ─── Authoring ───

export interface QuestionInput {
  type: QuestionType;
  prompt: string;
  explanation?: string;
  points?: number;
  options?: { text: string; isCorrect: boolean }[];
  acceptedAnswers?: string[];
}

export function validateQuestion(q: QuestionInput) {
  const options = q.options ?? [];
  const correct = options.filter((o) => o.isCorrect).length;
  switch (q.type) {
    case 'SINGLE_CHOICE':
      if (options.length < 2 || correct !== 1) throw badRequest('Single-choice questions need at least two options and exactly one correct answer');
      break;
    case 'TRUE_FALSE':
      if (options.length !== 2 || correct !== 1) throw badRequest('True/false questions need exactly two options with one correct answer');
      break;
    case 'MULTIPLE_CHOICE':
      if (options.length < 2 || correct < 1) throw badRequest('Multiple-choice questions need at least two options and one or more correct answers');
      break;
    case 'SHORT_ANSWER':
      if (!q.acceptedAnswers?.length) throw badRequest('Short-answer questions need at least one accepted answer');
      break;
  }
}

async function quizForEdit(user: AuthUser, quizId: string) {
  const quiz = await db.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) throw notFound('Quiz');
  await editableLesson(user, quiz.lessonId);
  return quiz;
}

export async function quizForAuthoring(user: AuthUser, lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, select: { courseId: true } });
  if (!lesson) throw notFound('Lesson');
  await managedCourse(user, lesson.courseId);
  const quiz = await db.quiz.findUnique({ where: { lessonId }, include: { questions: { orderBy: { position: 'asc' }, include: { options: { orderBy: { position: 'asc' } } } }, _count: { select: { attempts: true } } } });
  if (!quiz) throw notFound('Quiz');
  return quiz;
}

export async function updateQuizSettings(user: AuthUser, quizId: string, input: { instructions?: string; passPercent?: number; maxAttempts?: number | null; timeLimitMinutes?: number | null; revealAnswers?: boolean }) {
  await quizForEdit(user, quizId);
  return db.quiz.update({ where: { id: quizId }, data: input });
}

function questionData(q: QuestionInput) {
  const isShort = q.type === 'SHORT_ANSWER';
  return {
    type: q.type,
    prompt: q.prompt,
    explanation: q.explanation ?? '',
    points: q.points ?? 1,
    acceptedAnswers: isShort ? (q.acceptedAnswers ?? []).map((a) => a.trim()).filter(Boolean) : [],
  };
}

export async function addQuestion(user: AuthUser, quizId: string, input: QuestionInput) {
  await quizForEdit(user, quizId);
  validateQuestion(input);
  const last = await db.question.findFirst({ where: { quizId }, orderBy: { position: 'desc' }, select: { position: true } });
  return db.question.create({
    data: {
      quizId,
      position: (last?.position ?? -1) + 1,
      ...questionData(input),
      options: input.type === 'SHORT_ANSWER' ? undefined : { create: (input.options ?? []).map((o, position) => ({ text: o.text, isCorrect: o.isCorrect, position })) },
    },
    include: { options: { orderBy: { position: 'asc' } } },
  });
}

export async function updateQuestion(user: AuthUser, questionId: string, input: QuestionInput) {
  const question = await db.question.findUnique({ where: { id: questionId } });
  if (!question) throw notFound('Question');
  await quizForEdit(user, question.quizId);
  validateQuestion(input);
  if (await db.quizAnswer.count({ where: { questionId } })) throw invalidState('Learners have answered this question. Add a new question instead of changing it.');
  return db.$transaction(async (tx) => {
    await tx.questionOption.deleteMany({ where: { questionId } });
    return tx.question.update({
      where: { id: questionId },
      data: { ...questionData(input), options: input.type === 'SHORT_ANSWER' ? undefined : { create: (input.options ?? []).map((o, position) => ({ text: o.text, isCorrect: o.isCorrect, position })) } },
      include: { options: { orderBy: { position: 'asc' } } },
    });
  });
}

export async function deleteQuestion(user: AuthUser, questionId: string) {
  const question = await db.question.findUnique({ where: { id: questionId } });
  if (!question) throw notFound('Question');
  await quizForEdit(user, question.quizId);
  if (await db.quizAnswer.count({ where: { questionId } })) throw invalidState('Learners have answered this question, so it cannot be deleted');
  await db.question.delete({ where: { id: questionId } });
}

export async function reorderQuestions(user: AuthUser, quizId: string, questionIds: string[]) {
  await quizForEdit(user, quizId);
  const current = await db.question.findMany({ where: { quizId }, select: { id: true } });
  if (current.length !== questionIds.length || !current.every((q) => questionIds.includes(q.id))) throw badRequest('The new order must contain every question exactly once');
  await db.$transaction(questionIds.map((id, position) => db.question.update({ where: { id }, data: { position } })));
}

// ─── Taking quizzes ───

async function loadQuizForLearner(user: AuthUser, quizId: string) {
  const quiz = await db.quiz.findUnique({ where: { id: quizId }, include: { lesson: { include: { course: { select: { id: true, instructorId: true } } } } } });
  if (!quiz) throw notFound('Quiz');
  const access = await courseAccess(user, quiz.lesson.courseId, quiz.lesson.course.instructorId);
  if (!access.enrollment) throw invalidState('Quizzes can be taken by enrolled learners. Use the authoring view to review questions.');
  return { quiz, enrollment: access.enrollment };
}

/** Questions as shown to a learner: correct answers and accepted answers are never included. */
async function learnerQuestions(quizId: string) {
  const questions = await db.question.findMany({
    where: { quizId },
    orderBy: { position: 'asc' },
    select: { id: true, type: true, prompt: true, points: true, options: { orderBy: { position: 'asc' }, select: { id: true, text: true } } },
  });
  return questions;
}

export async function startAttempt(user: AuthUser, quizId: string) {
  const { quiz, enrollment } = await loadQuizForLearner(user, quizId);
  const questionCount = await db.question.count({ where: { quizId } });
  if (!questionCount) throw invalidState('This quiz has no questions yet');
  const attempt = await db.$transaction(async (tx) => {
    await lockKey(tx, 'attempt', quizId, enrollment.id);
    const open = await tx.quizAttempt.findFirst({ where: { quizId, enrollmentId: enrollment.id, status: 'IN_PROGRESS' } });
    if (open && (!open.expiresAt || open.expiresAt.getTime() + SUBMIT_GRACE_MS > Date.now())) return open;
    if (open) await gradeAttempt(tx, open.id, []); // an expired attempt is closed with the answers it has (none)
    const used = await tx.quizAttempt.count({ where: { quizId, enrollmentId: enrollment.id } });
    if (quiz.maxAttempts && used >= quiz.maxAttempts) throw invalidState(`You have used all ${quiz.maxAttempts} attempts for this quiz`);
    return tx.quizAttempt.create({
      data: { quizId, enrollmentId: enrollment.id, attemptNumber: used + 1, expiresAt: quiz.timeLimitMinutes ? new Date(Date.now() + quiz.timeLimitMinutes * 60_000) : null },
    });
  });
  return { attempt, questions: await learnerQuestions(quizId) };
}

const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export interface AnswerInput {
  questionId: string;
  optionIds?: string[];
  text?: string;
}

async function gradeAttempt(tx: Prisma.TransactionClient, attemptId: string, answers: AnswerInput[]) {
  const attempt = await tx.quizAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { quiz: { include: { questions: { include: { options: true } } } } } });
  const byQuestion = new Map(answers.map((a) => [a.questionId, a]));
  let score = 0;
  let max = 0;
  const rows: Prisma.QuizAnswerCreateManyInput[] = [];
  for (const q of attempt.quiz.questions) {
    max += q.points;
    const a = byQuestion.get(q.id);
    let isCorrect: boolean;
    if (q.type === 'SHORT_ANSWER') {
      isCorrect = Boolean(a?.text && q.acceptedAnswers.some((acc) => normalise(acc) === normalise(a.text!)));
    } else {
      const valid = new Set(q.options.map((o) => o.id));
      const selected = [...new Set((a?.optionIds ?? []).filter((id) => valid.has(id)))];
      const correct = q.options.filter((o) => o.isCorrect).map((o) => o.id);
      isCorrect = selected.length === correct.length && correct.every((id) => selected.includes(id));
      if (a) a.optionIds = selected;
    }
    if (isCorrect) score += q.points;
    rows.push({ attemptId, questionId: q.id, selectedOptionIds: a?.optionIds ?? [], textAnswer: a?.text?.slice(0, 1000) ?? null, isCorrect, pointsAwarded: isCorrect ? q.points : 0 });
  }
  const percent = max ? Math.floor((score / max) * 100) : 0;
  await tx.quizAnswer.createMany({ data: rows });
  return tx.quizAttempt.update({
    where: { id: attemptId },
    data: { status: 'SUBMITTED', submittedAt: new Date(), scorePoints: score, maxPoints: max, scorePercent: percent, passed: percent >= attempt.quiz.passPercent },
  });
}

export async function submitAttempt(user: AuthUser, attemptId: string, answers: AnswerInput[]) {
  const attempt = await db.quizAttempt.findUnique({ where: { id: attemptId }, include: { enrollment: true, quiz: { include: { lesson: true } } } });
  if (!attempt || attempt.enrollment.userId !== user.id) throw notFound('Attempt');
  if (attempt.enrollment.status !== 'ACTIVE') throw forbidden('Your access to this course has ended');
  const expired = attempt.expiresAt && attempt.expiresAt.getTime() + SUBMIT_GRACE_MS < Date.now();
  const graded = await db.$transaction(async (tx) => {
    await lockKey(tx, 'attempt-submit', attemptId);
    const current = await tx.quizAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    if (current.status === 'SUBMITTED') return current; // idempotent resubmission
    return gradeAttempt(tx, attemptId, expired ? [] : answers);
  });
  if (graded.passed) await recordLessonCompletion(attempt.enrollmentId, attempt.quiz.lessonId, attempt.quiz.lesson.courseId);
  return attemptResult(user, attemptId);
}

/** A submitted attempt with feedback. Correct answers are revealed only when the quiz allows it. */
export async function attemptResult(user: AuthUser, attemptId: string) {
  const attempt = await db.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      enrollment: { select: { userId: true } },
      quiz: { select: { id: true, passPercent: true, revealAnswers: true, maxAttempts: true, lessonId: true, timeLimitMinutes: true } },
      answers: true,
    },
  });
  if (!attempt || attempt.enrollment.userId !== user.id) throw notFound('Attempt');
  if (attempt.status === 'IN_PROGRESS') return { attempt, questions: await learnerQuestions(attempt.quizId), review: null };
  const questions = await db.question.findMany({ where: { quizId: attempt.quizId }, orderBy: { position: 'asc' }, include: { options: { orderBy: { position: 'asc' } } } });
  const answers = new Map(attempt.answers.map((a) => [a.questionId, a]));
  // Correct answers are shown only once the quiz is behind the learner (passed or out of attempts),
  // so they cannot fail once, read the key and pass on the retake.
  const outOfAttempts = attempt.quiz.maxAttempts !== null && attempt.attemptNumber >= attempt.quiz.maxAttempts;
  const finished = attempt.passed || outOfAttempts || (await db.quizAttempt.count({ where: { quizId: attempt.quizId, enrollmentId: attempt.enrollmentId, passed: true } })) > 0;
  const reveal = attempt.quiz.revealAnswers && finished;
  return {
    attempt: { ...attempt, answers: undefined },
    /** shown: answer key included · after-finish: shown once the quiz is passed or attempts run out · never: the instructor keeps it private. */
    answerKey: reveal ? ('shown' as const) : attempt.quiz.revealAnswers ? ('after-finish' as const) : ('never' as const),
    questions: null,
    review: questions.map((q) => {
      const a = answers.get(q.id);
      return {
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        points: q.points,
        pointsAwarded: a?.pointsAwarded ?? 0,
        isCorrect: a?.isCorrect ?? false,
        selectedOptionIds: a?.selectedOptionIds ?? [],
        textAnswer: a?.textAnswer ?? null,
        explanation: reveal ? q.explanation : '',
        acceptedAnswers: reveal ? q.acceptedAnswers : [],
        options: q.options.map((o) => ({ id: o.id, text: o.text, ...(reveal ? { isCorrect: o.isCorrect } : {}) })),
      };
    }),
  };
}

export async function myAssessmentHistory(userId: string) {
  return db.quizAttempt.findMany({
    where: { enrollment: { userId }, status: 'SUBMITTED' },
    orderBy: { submittedAt: 'desc' },
    take: 100,
    select: { id: true, attemptNumber: true, scorePercent: true, passed: true, submittedAt: true, quiz: { select: { passPercent: true, lesson: { select: { id: true, title: true, course: { select: { title: true, slug: true } } } } } } },
  });
}

export async function quizAttemptsForInstructor(user: AuthUser, q: { page: number; limit: number; courseId?: string }) {
  const reviewer = await can(user, 'courses.review');
  const where: Prisma.QuizAttemptWhereInput = {
    status: 'SUBMITTED',
    enrollment: { course: { ...(reviewer ? {} : { instructorId: user.id }), ...(q.courseId ? { id: q.courseId } : {}) } },
  };
  const [items, total] = await Promise.all([
    db.quizAttempt.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      select: { id: true, attemptNumber: true, scorePercent: true, passed: true, submittedAt: true, enrollment: { select: { user: { select: { name: true, email: true, phone: true } }, course: { select: { id: true, title: true } } } }, quiz: { select: { lesson: { select: { title: true } } } } },
      ...paging(q),
    }),
    db.quizAttempt.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}
