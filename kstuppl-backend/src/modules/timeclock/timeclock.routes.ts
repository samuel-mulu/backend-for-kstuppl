import { z } from 'zod';
import type { Request } from 'express';
import { ApiRouter, idParams, uuid } from '../../common/http.js';
import { clockTime, dateSchema, pastOrToday } from '../../common/dates.js';
import { sendCsv } from '../../common/files.js';
import * as clock from './timeclock.service.js';

const kind = z.enum(['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT']);
const reason = z.string().trim().min(3, 'Say why, in a few words').max(300);
const range = z.object({ from: dateSchema.optional(), to: dateSchema.optional() });
const report = z.object({ from: dateSchema, to: dateSchema, branchId: uuid.optional(), userId: uuid.optional() });
const staff = { auth: clock.CLOCK_ROLES } as const;
const client = (req: Request): clock.ClientInfo => ({ ip: req.ip, userAgent: req.get('user-agent') });

export const timeClockRoutes = new ApiRouter('Staff time clock')
  .get('/me/time-clock', { summary: 'My time clock: today and my recent days', ...staff, query: range }, ({ user, query }) => clock.myClock(user, query))
  .post('/me/time-clock', { summary: 'Check in, start or end a break, or check out', ...staff, status: 200, body: z.object({ kind, branchId: uuid.optional() }) }, ({ user, body, req }) =>
    clock.punch(user, body.kind, body.branchId, client(req)),
  )
  .get('/admin/time-clock/board', { summary: 'Who is in, on a break, out or missing today', auth: 'user', query: z.object({ branchId: uuid.optional() }) }, ({ user, query }) => clock.board(user, query.branchId))
  .get('/admin/time-clock/report', { summary: 'Staff working days over dates', auth: 'user', query: report }, ({ user, query }) => clock.report(user, query))
  .get('/admin/time-clock/report/export', { summary: 'Staff working days as a CSV file', auth: 'user', query: report, raw: true }, async ({ user, query, res }) => {
    sendCsv(res, 'staff-attendance', await clock.exportReport(user, query));
  })
  .get('/admin/time-clock/staff', { summary: 'Staff whose times can be corrected', auth: 'user' }, ({ user }) => clock.staffList(user))
  .get('/admin/time-clock/day', { summary: 'One person’s times on one day, removed ones included', auth: 'user', query: z.object({ userId: uuid, date: dateSchema }) }, ({ user, query }) => clock.dayDetail(user, query.userId, query.date))
  .post('/admin/time-clock/entries', { summary: 'Add a missing time', auth: 'user', status: 200, body: z.object({ userId: uuid, date: pastOrToday, time: clockTime, kind, reason, branchId: uuid.optional() }) }, ({ user, body }) =>
    clock.addEntry(user, body),
  )
  .patch('/admin/time-clock/entries/:id', { summary: 'Change the time of a punch', auth: 'user', params: idParams, body: z.object({ time: clockTime, reason }) }, ({ user, params, body }) => clock.changeEntry(user, params.id, body))
  .post('/admin/time-clock/entries/:id/void', { summary: 'Remove a wrong punch', auth: 'user', status: 200, params: idParams, body: z.object({ reason }) }, ({ user, params, body }) => clock.voidEntry(user, params.id, body.reason)).router;
