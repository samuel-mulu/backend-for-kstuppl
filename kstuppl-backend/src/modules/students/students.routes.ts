import { z } from 'zod';
import { requireAnyPermission } from '../../common/auth.js';
import { dateSchema, pastOrToday } from '../../common/dates.js';
import { optionalText, sendCsv } from '../../common/files.js';
import { ApiRouter, idParams, pageQuery, uuid } from '../../common/http.js';
import { phoneSchema } from '../../common/phone.js';
import { email } from '../auth/auth.schemas.js';
import { studentFilterSchema } from './student-query.js';
import * as registrations from './registrations.service.js';
import * as students from './students.service.js';

/** Empty inputs arrive as "" and mean "no value". */
const blankToNull = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === '' ? null : v), schema.nullable().optional());

const personal = {
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
  dateOfBirth: blankToNull(pastOrToday),
  nationality: optionalText(80),
  address: optionalText(300),
  educationLevelId: uuid.nullable().optional(),
  educationNote: optionalText(200),
  emergencyName: optionalText(120),
  emergencyRelation: optionalText(60),
  emergencyPhone: blankToNull(phoneSchema),
  learningMode: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']).nullable().optional(),
  hasExperience: z.boolean().nullable().optional(),
  experienceDetails: optionalText(1000),
  motivation: optionalText(1000),
};
const student = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  phone: phoneSchema,
  email: blankToNull(email),
  branchId: uuid,
  nationalId: optionalText(60),
  notes: optionalText(2000),
  ...personal,
});
const plan = z.enum(['MONTHLY', 'FULL', 'INSTALLMENT']);
const fee = z.number().int().min(0).max(1_000_000_000);
const installments = z.number().int().min(1).max(60);
const program = z.object({ programId: uuid, plan, startDate: dateSchema.optional(), totalFeeMinor: fee.nullable().optional(), installmentCount: installments.optional(), activate: z.boolean().default(true) });
const own = z.object({ phone: phoneSchema.optional(), branchId: uuid.optional(), ...personal });
const manage = { auth: 'user', permission: 'students.manage' } as const;

export const studentRoutes = new ApiRouter('Students')
  .get('/admin/students', { summary: 'Students with filters', auth: 'user', query: pageQuery.merge(studentFilterSchema) }, async ({ user, query }) => {
    // Choosing a student is also needed to record a payment or write a message.
    await requireAnyPermission(user, 'students.manage', 'payments.record', 'sms.send');
    return students.listStudents(user, query);
  })
  .get('/admin/students/counters', { summary: 'Counters above the student table', ...manage, query: studentFilterSchema }, ({ user, query }) => students.studentCounters(user, query))
  .get('/admin/students/export', { summary: 'Students as a CSV file', ...manage, query: studentFilterSchema, raw: true }, async ({ user, query, res }) => {
    sendCsv(res, 'students', await students.exportStudents(user, query));
  })
  .post('/admin/students', { summary: 'Register a student', ...manage, body: student.extend({ agreed: z.boolean().optional(), program: program.optional(), createLogin: z.boolean().optional() }) }, ({ user, body }) => students.createStudent(user, body))
  .get('/admin/students/:id', { summary: 'Everything about one student', auth: 'user', params: idParams }, async ({ user, params }) => {
    await requireAnyPermission(user, 'students.manage', 'payments.record');
    return students.getStudent(user, params.id);
  })
  .patch('/admin/students/:id', { summary: 'Edit a student', ...manage, params: idParams, body: student.partial() }, ({ user, params, body }) => students.updateStudent(user, params.id, body))
  .get('/admin/students/:id/history', { summary: 'Who changed what on this student', ...manage, params: idParams }, ({ user, params }) => students.studentHistory(user, params.id))
  .post('/admin/students/:id/login', { summary: 'Create the online account or send its password link again', ...manage, params: idParams }, ({ user, params }) => students.createLogin(user, params.id))
  .post('/admin/students/:id/programs', { summary: 'Register a student for a program', ...manage, params: idParams, body: program }, ({ user, params, body }) => students.addProgram(user, params.id, body))
  .patch('/admin/registrations/:id', { summary: 'Change fee, payment plan or start date', ...manage, params: idParams, body: z.object({ plan: plan.optional(), totalFeeMinor: fee.nullable().optional(), installmentCount: installments.optional(), startDate: dateSchema.optional() }), status: 204 }, async ({ user, params, body }) => {
    await registrations.updateTerms(user, params.id, body);
  })
  .post('/admin/registrations/:id/status', { summary: 'Approve, pause, complete or cancel a registration', ...manage, params: idParams, body: z.object({ status: z.enum(['ACTIVE', 'ON_BREAK', 'COMPLETED', 'CANCELLED']), note: z.string().trim().max(500).optional() }), status: 204 }, async ({ user, params, body }) => {
    await registrations.setStatus(user, params.id, body.status, body.note);
  })
  .put('/admin/registrations/:id/progress', { summary: 'Enter progress by hand', ...manage, params: idParams, body: z.object({ progressPercent: z.number().int().min(0).max(100).optional(), progressNote: optionalText(1000) }), status: 204 }, async ({ user, params, body }) => {
    await registrations.updateProgress(user, params.id, body);
  })
  .get('/me/student', { summary: 'My student record, programs, balance and receipts', auth: 'user' }, ({ user }) => students.myRecord(user))
  .put('/me/student', { summary: 'Save my student details', auth: 'user', body: own }, ({ user, body }) => students.saveMyRecord(user, body))
  .post('/me/student/programs', { summary: 'Ask to join a training program', auth: 'user', body: z.object({ programId: uuid, plan, agreed: z.literal(true, { errorMap: () => ({ message: 'Accept the training agreement' }) }) }) }, ({ user, body }) => students.requestProgram(user, body))
  .post('/me/student/programs/:id/cancel', { summary: 'Withdraw a request that is still waiting', auth: 'user', params: idParams, status: 200 }, ({ user, params }) => students.cancelRequest(user, params.id)).router;
