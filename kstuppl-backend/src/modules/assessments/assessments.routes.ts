import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import * as assessments from './assessments.service.js';

const teach = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] } as const;
const question = z.object({
  type: z.enum(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER']),
  prompt: z.string().trim().min(3).max(4000),
  explanation: z.string().trim().max(4000).optional(),
  points: z.number().int().min(1).max(100).optional(),
  options: z.array(z.object({ text: z.string().trim().min(1).max(1000), isCorrect: z.boolean() })).max(10).optional(),
  acceptedAnswers: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
});

export const assessmentRoutes = new ApiRouter('Assessments')
  .get('/instructor/lessons/:id/quiz', { summary: 'Quiz with questions and answer keys for authoring', ...teach, params: idParams }, ({ user, params }) => assessments.quizForAuthoring(user, params.id))
  .patch('/instructor/quizzes/:id', { summary: 'Quiz rules', ...teach, params: idParams, body: z.object({ instructions: z.string().trim().max(4000), passPercent: z.number().int().min(1).max(100), maxAttempts: z.number().int().min(1).max(50).nullable(), timeLimitMinutes: z.number().int().min(1).max(600).nullable(), revealAnswers: z.boolean() }).partial() }, ({ user, params, body }) => assessments.updateQuizSettings(user, params.id, body))
  .post('/instructor/quizzes/:id/questions', { summary: 'Add a question', ...teach, params: idParams, body: question }, ({ user, params, body }) => assessments.addQuestion(user, params.id, body))
  .put('/instructor/quizzes/:id/questions/order', { summary: 'Reorder questions', ...teach, params: idParams, body: z.object({ questionIds: z.array(uuid).min(1).max(200) }) }, async ({ user, params, body }) => {
    await assessments.reorderQuestions(user, params.id, body.questionIds);
  })
  .put('/instructor/questions/:id', { summary: 'Replace a question', ...teach, params: idParams, body: question }, ({ user, params, body }) => assessments.updateQuestion(user, params.id, body))
  .delete('/instructor/questions/:id', { summary: 'Delete a question', ...teach, params: idParams }, async ({ user, params }) => {
    await assessments.deleteQuestion(user, params.id);
  })
  .get('/instructor/quiz-attempts', { summary: 'Quiz results across my courses', ...teach, query: pageQuery.extend({ courseId: uuid.optional() }) }, ({ user, query }) => assessments.quizAttemptsForInstructor(user, query))
  .post('/quizzes/:id/attempts', { summary: 'Start or resume a quiz attempt', auth: 'user', params: idParams }, ({ user, params }) => assessments.startAttempt(user, params.id))
  .get('/attempts/:id', { summary: 'Attempt questions or graded review', auth: 'user', params: idParams }, ({ user, params }) => assessments.attemptResult(user, params.id))
  .post('/attempts/:id/submit', { summary: 'Submit answers for grading (idempotent)', auth: 'user', params: idParams, status: 200, body: z.object({ answers: z.array(z.object({ questionId: uuid, optionIds: z.array(uuid).max(10).optional(), text: z.string().max(1000).optional() })).max(200) }) }, ({ user, params, body }) => assessments.submitAttempt(user, params.id, body.answers))
  .get('/me/assessments', { summary: 'My quiz results', auth: 'user' }, ({ user }) => assessments.myAssessmentHistory(user.id)).router;
