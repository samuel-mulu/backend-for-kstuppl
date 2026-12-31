import { z } from 'zod';
import { ApiRouter, idParams, uuid } from '../../common/http.js';
import { dateSchema } from '../../common/dates.js';
import { sendCsv } from '../../common/files.js';
import * as attendance from './attendance.service.js';

const mark = z.object({
  registrationId: uuid,
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']),
  note: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(300).nullable().optional()),
});
const range = z.object({ from: dateSchema.optional(), to: dateSchema.optional() });
const report = z.object({ from: dateSchema, to: dateSchema, branchId: uuid.optional(), classId: uuid.optional() });
/** The teacher, class staff and attendance staff; each service checks the class and branch. */
const people = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN', 'REGISTRAR'] } as const;

export const attendanceRoutes = new ApiRouter('Attendance')
  .get('/class-sessions/:id/attendance', { summary: 'The attendance list of a session', ...people, params: idParams }, ({ user, params }) => attendance.sessionAttendance(user, params.id))
  .put('/class-sessions/:id/attendance', { summary: 'Save the attendance of a session', ...people, params: idParams, body: z.object({ marks: z.array(mark).min(1).max(500) }) }, ({ user, params, body }) =>
    attendance.saveAttendance(user, params.id, body.marks),
  )
  .get('/classes/:id/attendance', { summary: 'Attendance of a class: students by sessions', ...people, params: idParams, query: range }, ({ user, params, query }) => attendance.classAttendance(user, params.id, query.from, query.to))
  .get('/admin/students/:id/attendance', { summary: 'Attendance of one student', auth: 'user', params: idParams }, ({ user, params }) => attendance.studentAttendance(user, params.id))
  .get('/admin/attendance/report', { summary: 'Attendance per student and class over dates', auth: 'user', query: report }, ({ user, query }) => attendance.attendanceReport(user, query))
  .get('/admin/attendance/report/export', { summary: 'Attendance report as a CSV file', auth: 'user', query: report, raw: true }, async ({ user, query, res }) => {
    sendCsv(res, 'attendance', await attendance.exportReport(user, query));
  })
  .get('/me/attendance', { summary: 'My attendance', auth: 'user' }, ({ user }) => attendance.myAttendance(user))
  .get('/me/check-in', { summary: 'Today’s class meetings I can check in and out of', auth: 'user' }, ({ user }) => attendance.myCheckIns(user))
  .post('/me/check-in', { summary: 'Check in to a class meeting today', auth: 'user', status: 200, body: z.object({ classId: uuid, sessionId: uuid.nullable().optional(), slotId: uuid.nullable().optional() }) }, ({ user, body }) => attendance.checkIn(user, body))
  .post('/me/check-out', { summary: 'Check out of a class meeting today', auth: 'user', status: 200, body: z.object({ sessionId: uuid }) }, ({ user, body }) => attendance.checkOut(user, body.sessionId)).router;
