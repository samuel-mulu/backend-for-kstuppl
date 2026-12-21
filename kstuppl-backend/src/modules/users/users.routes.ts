import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import { can } from '../../common/auth.js';
import { forbidden } from '../../common/errors.js';
import { getMe, inviteAccount } from '../auth/auth.service.js';
import { email } from '../auth/auth.schemas.js';
import * as users from './users.service.js';

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const profileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  locale: z.enum(['en', 'am', 'ti']).optional(),
  headline: nullableText(160),
  bio: nullableText(2000),
  country: nullableText(80),
  learningGoal: nullableText(500),
  languageId: uuid.nullable().optional(),
  educationLevelId: uuid.nullable().optional(),
  interestIds: z.array(uuid).max(20).optional(),
  completeOnboarding: z.boolean().optional(),
});
const instructorSchema = z.object({
  headline: z.string().trim().min(5).max(160),
  bio: z.string().trim().min(50, 'Tell learners about your background in at least 50 characters').max(4000),
  expertise: z.string().trim().min(3).max(500),
  website: z.string().trim().url().max(300).nullable().optional(),
});
const role = z.enum(['SUPER_ADMIN', 'ADMIN', 'REGISTRAR', 'INSTRUCTOR', 'STUDENT']);

export const userRoutes = new ApiRouter('Account')
  .get('/me', { summary: 'Current account', auth: 'user' }, ({ user }) => getMe(user.id))
  .get('/me/profile', { summary: 'Learner profile', auth: 'user' }, ({ user }) => users.getProfile(user.id))
  .put('/me/profile', { summary: 'Update profile or complete onboarding', auth: 'user', body: profileSchema }, ({ user, body }) => users.updateProfile(user.id, body))
  .get('/me/instructor-application', { summary: 'Instructor application status', auth: 'user' }, ({ user }) => users.getInstructorApplication(user.id))
  .post('/me/instructor-application', { summary: 'Apply to teach', auth: 'user', body: instructorSchema }, ({ user, body }) => users.applyAsInstructor(user, body))
  .put('/me/instructor-profile', { summary: 'Update public instructor profile', auth: ['INSTRUCTOR'], body: instructorSchema }, ({ user, body }) => users.updateInstructorProfile(user.id, body)).router;

export const peopleRoutes = new ApiRouter('Administration: people')
  .get('/admin/users', { summary: 'Search accounts', auth: 'user', permission: 'users.manage', query: pageQuery.extend({ search: searchText, role: role.optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }) }, ({ query }) => users.listUsers(query))
  .get('/admin/users/:id', { summary: 'Account details', auth: 'user', permission: 'users.manage', params: idParams }, ({ params }) => users.getUser(params.id))
  .patch('/admin/users/:id/status', { summary: 'Suspend or reactivate an account', auth: 'user', permission: 'users.manage', params: idParams, body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(3).max(500) }) }, ({ user, params, body }) => users.setStatus(user, params.id, body.status, body.reason))
  .post('/admin/users/:id/roles', { summary: 'Grant a role', auth: 'user', params: idParams, body: z.object({ role, branchId: uuid.nullable().optional() }), status: 200 }, ({ user, params, body }) => users.grantRole(user, params.id, body.role, body.branchId))
  .put('/admin/users/:id/branch', { summary: 'Limit a registrar to one branch', auth: 'user', params: idParams, body: z.object({ branchId: uuid.nullable() }) }, ({ user, params, body }) => users.setStaffBranch(user, params.id, body.branchId))
  .delete('/admin/users/:id/roles/:role', { summary: 'Remove a role', auth: 'user', params: z.object({ id: uuid, role }), status: 200 }, ({ user, params }) => users.revokeRole(user, params.id, params.role))
  .post('/admin/invitations', { summary: 'Create an administrator, registrar or instructor account with a setup link', auth: 'user', body: z.object({ name: z.string().trim().min(2).max(100), email, role: z.enum(['ADMIN', 'REGISTRAR', 'INSTRUCTOR']), branchId: uuid.nullable().optional() }) }, async ({ user, body }) => {
    if (!(await can(user, body.role === 'INSTRUCTOR' ? 'users.manage' : 'admins.manage'))) throw forbidden();
    return inviteAccount(user.id, body);
  })
  .get('/admin/instructor-applications', { summary: 'Instructor applications', auth: 'user', permission: 'users.manage', query: pageQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }) }, ({ query }) => users.listInstructorApplications(query))
  .post('/admin/instructor-applications/:id/decision', { summary: 'Approve or reject an instructor application', auth: 'user', permission: 'users.manage', params: idParams, status: 200, body: z.object({ decision: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(1000).optional() }) }, ({ user, params, body }) => users.decideInstructorApplication(user, params.id, body.decision, body.note)).router;
