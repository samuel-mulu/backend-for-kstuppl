import { z } from 'zod';
import { ApiRouter, idParams, uuid } from '../../common/http.js';
import { requireAnyPermission } from '../../common/auth.js';
import { OFFICE_PERMISSIONS } from '../../common/permissions.js';
import { phoneSchema } from '../../common/phone.js';
import { clockTime } from '../../common/dates.js';
import * as office from './office.service.js';

const name = z.string().trim().min(2).max(120);
const money = z.number().int().min(0).max(1_000_000_000);
const position = z.number().int().min(0).max(1000).optional();
const isActive = z.boolean().optional();
const branchFields = z.object({
  name,
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, 'Use 2 to 6 letters or digits, for example SH'),
  phone: phoneSchema.nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  position,
  isActive,
  nextStudentNumber: z.number().int().min(1).max(999_999_999).optional(),
  workDays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .transform((days) => [...new Set(days)].sort())
    .optional(),
  workStart: clockTime.optional(),
  workEnd: clockTime.optional(),
  graceMinutes: z.number().int().min(0).max(120).optional(),
});
const hoursInOrder = (b: { workStart?: string; workEnd?: string }) => !b.workStart || !b.workEnd || b.workEnd > b.workStart;
const hoursMessage = { message: 'The work day must end after it starts', path: ['workEnd'] };
const branch = branchFields.refine(hoursInOrder, hoursMessage);
const branchPatch = branchFields.partial().refine(hoursInOrder, hoursMessage);
const program = z.object({
  name,
  description: z.string().trim().max(2000).optional(),
  registrationFeeMinor: money,
  feeMinor: money,
  monthlyFeeMinor: money,
  durationMonths: z.number().int().min(1).max(60),
  courseId: uuid.nullable().optional(),
  selfRegistration: z.boolean().optional(),
  isActive,
  position,
});
const paymentType = z.object({ name, purpose: z.enum(['PROGRAM_FEE', 'REGISTRATION_FEE', 'OTHER']), position, isActive });
/** A list entry that only has a name. */
const listEntry = z.object({ name, position, isActive });
const manage = { auth: 'user', permission: 'office.manage' } as const;

export const officeRoutes = new ApiRouter('Office setup')
  .get('/office', { summary: 'Branches and programs open for registration', auth: 'public' }, () => office.publicOffice())
  .get('/admin/office/options', { summary: 'Choices for office forms and filters', auth: 'user' }, async ({ user }) => {
    await requireAnyPermission(user, ...OFFICE_PERMISSIONS);
    return office.officeOptions();
  })
  .get('/admin/branches', { summary: 'Branches', ...manage }, () => office.listBranches())
  .post('/admin/branches', { summary: 'Create a branch', ...manage, body: branch }, ({ user, body }) => office.createBranch(user.id, body))
  .patch('/admin/branches/:id', { summary: 'Update a branch', ...manage, params: idParams, body: branchPatch }, ({ user, params, body }) => office.updateBranch(user.id, params.id, body))
  .get('/admin/programs', { summary: 'Training programs with student counts', ...manage }, () => office.listPrograms())
  .post('/admin/programs', { summary: 'Create a training program', ...manage, body: program }, ({ user, body }) => office.createProgram(user.id, body))
  .patch('/admin/programs/:id', { summary: 'Update a training program', ...manage, params: idParams, body: program.partial() }, ({ user, params, body }) => office.updateProgram(user.id, params.id, body))
  .get('/admin/payment-types', { summary: 'Payment types', ...manage }, () => office.listPaymentTypes())
  .post('/admin/payment-types', { summary: 'Create a payment type', ...manage, body: paymentType }, ({ user, body }) => office.createPaymentType(user.id, body))
  .patch('/admin/payment-types/:id', { summary: 'Update a payment type', ...manage, params: idParams, body: paymentType.partial() }, ({ user, params, body }) => office.updatePaymentType(user.id, params.id, body))
  .get('/admin/payment-methods', { summary: 'Payment methods', ...manage }, () => office.listPaymentMethods())
  .post('/admin/payment-methods', { summary: 'Create a payment method', ...manage, body: listEntry }, ({ user, body }) => office.createPaymentMethod(user.id, body))
  .patch('/admin/payment-methods/:id', { summary: 'Update a payment method', ...manage, params: idParams, body: listEntry.partial() }, ({ user, params, body }) => office.updatePaymentMethod(user.id, params.id, body))
  .get('/admin/levels', { summary: 'Levels of education of students', ...manage }, () => office.listLevels())
  .post('/admin/levels', { summary: 'Create a level of education', ...manage, body: listEntry }, ({ user, body }) => office.createLevel(user.id, body))
  .patch('/admin/levels/:id', { summary: 'Update a level of education', ...manage, params: idParams, body: listEntry.partial() }, ({ user, params, body }) => office.updateLevel(user.id, params.id, body))
  .delete('/admin/office/:kind/:id', { summary: 'Delete an unused entry', ...manage, params: z.object({ kind: z.enum(['branch', 'program', 'payment-type', 'payment-method', 'level']), id: uuid }) }, async ({ user, params }) => {
    await office.removeEntry(user.id, params.kind, params.id);
  }).router;
