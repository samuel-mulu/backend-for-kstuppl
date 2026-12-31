import { z } from 'zod';
import { ApiRouter, idParams, params, uuid } from '../../common/http.js';
import { clockTime as time, dateSchema } from '../../common/dates.js';
import * as classes from './classes.service.js';

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.preprocess((v) => (v === '' ? null : v), text(max).nullable().optional());
const mode = z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']);
const later = (a: { startTime?: string; endTime?: string }) => !a.startTime || !a.endTime || a.endTime > a.startTime;
const endAfterStart = { message: 'The end time must be after the start time', path: ['endTime'] };

const room = z.object({ branchId: uuid, name: text(80).min(1), capacity: z.number().int().min(1).max(10_000).nullable().optional(), isActive: z.boolean().optional() });
const classBody = z.object({
  name: text(120).min(2),
  programId: uuid,
  branchId: uuid,
  teacherId: uuid,
  mode: mode.optional(),
  roomId: uuid.nullable().optional(),
  meetingUrl: z.preprocess((v) => (v === '' ? null : v), z.string().trim().url('Use a full link, for example https://meet.google.com/abc').max(500).refine((u) => /^https?:\/\//i.test(u), 'Use an http or https link').nullable().optional()),
  startsOn: dateSchema,
  endsOn: dateSchema.nullable().optional(),
  isActive: z.boolean().optional(),
  notes: optionalText(2000),
});
const slot = z.object({ weekday: z.number().int().min(1).max(7), startTime: time, endTime: time, title: optionalText(120), roomId: uuid.nullable().optional() }).refine(later, endAfterStart);
const session = z.object({ date: dateSchema, startTime: time, endTime: time, roomId: uuid.nullable().optional(), topic: optionalText(200), note: optionalText(1000) }).refine(later, endAfterStart);
const sessionChange = z
  .object({ date: dateSchema, startTime: time, endTime: time, roomId: uuid.nullable(), topic: optionalText(200), note: optionalText(1000), status: z.enum(['SCHEDULED', 'CANCELLED']) })
  .partial()
  .refine(later, endAfterStart);
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
const weekQuery = z.object({ from: dateSchema.optional() });

const manage = { auth: 'user', permission: 'classes.manage' } as const;
/** Also open to attendance staff; the service checks the permission and branch. */
const view = { auth: 'user' } as const;
const teach = { auth: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN', 'REGISTRAR'] } as const;

export const classRoutes = new ApiRouter('Classes and timetable')
  .get('/admin/classes/options', { summary: 'Teachers and rooms for class forms', ...view }, ({ user }) => classes.classOptions(user))
  .get('/admin/rooms', { summary: 'Rooms', ...view, query: z.object({ branchId: uuid.optional() }) }, ({ user, query }) => classes.listRooms(user, query.branchId))
  .post('/admin/rooms', { summary: 'Create a room', ...manage, body: room }, ({ user, body }) => classes.createRoom(user, body))
  .patch('/admin/rooms/:id', { summary: 'Update a room', ...manage, params: idParams, body: room.omit({ branchId: true }).partial() }, ({ user, params, body }) => classes.updateRoom(user, params.id, body))
  .delete('/admin/rooms/:id', { summary: 'Delete an unused room', ...manage, params: idParams }, async ({ user, params }) => {
    await classes.deleteRoom(user, params.id);
  })
  .get('/admin/classes', { summary: 'Classes with filters', ...view, query: z.object({ branchId: uuid.optional(), programId: uuid.optional(), teacherId: uuid.optional(), mode: mode.optional(), active: flag.optional(), search: text(100).optional() }) }, ({ user, query }) =>
    classes.listClasses(user, query),
  )
  .post('/admin/classes', { summary: 'Create a class', ...manage, body: classBody }, ({ user, body }) => classes.createClass(user, body))
  .patch('/admin/classes/:id', { summary: 'Update a class', ...manage, params: idParams, body: classBody.partial() }, ({ user, params, body }) => classes.updateClass(user, params.id, body))
  .delete('/admin/classes/:id', { summary: 'Delete a class that never met', ...manage, params: idParams }, async ({ user, params }) => {
    await classes.deleteClass(user, params.id);
  })
  .get('/admin/classes/:id/candidates', { summary: 'Students who can join a class', ...manage, params: idParams, query: z.object({ search: text(100).optional() }) }, ({ user, params, query }) => classes.memberCandidates(user, params.id, query.search))
  .post('/admin/classes/:id/members', { summary: 'Add students to a class', ...manage, params: idParams, body: z.object({ registrationIds: z.array(uuid).min(1).max(200) }) }, ({ user, params, body }) =>
    classes.addMembers(user, params.id, body.registrationIds),
  )
  .delete('/admin/classes/:id/members/:registrationId', { summary: 'Remove a student from a class', ...manage, params: params('id', 'registrationId') }, async ({ user, params }) => {
    await classes.removeMember(user, params.id, params.registrationId);
  })
  .put('/admin/classes/:id/slots', { summary: 'Replace the weekly timetable of a class', ...manage, params: idParams, body: z.object({ slots: z.array(slot).max(40) }) }, ({ user, params, body }) => classes.saveSlots(user, params.id, body.slots))
  .get('/admin/timetable', { summary: 'Week timetable of a branch', ...view, query: weekQuery.extend({ branchId: uuid.optional(), roomId: uuid.optional(), teacherId: uuid.optional() }) }, ({ user, query }) => classes.branchTimetable(user, query))

  // Shared by the class's teacher and managing staff.
  .get('/classes/:id', { summary: 'A class with its students', ...teach, params: idParams }, ({ user, params }) => classes.getClass(user, params.id))
  .get('/classes/:id/sessions', { summary: 'Meetings of a class between two dates', ...teach, params: idParams, query: z.object({ from: dateSchema.optional(), to: dateSchema.optional() }) }, ({ user, params, query }) =>
    classes.classSessions(user, params.id, query.from, query.to),
  )
  .post('/classes/:id/sessions/ensure', { summary: 'Open one meeting of the weekly timetable as a session', ...teach, params: idParams, body: z.object({ slotId: uuid, date: dateSchema }), status: 200 }, ({ user, params, body }) =>
    classes.ensureSession(user, params.id, body.slotId, body.date),
  )
  .post('/classes/:id/sessions', { summary: 'Add an extra session', ...teach, params: idParams, body: session }, ({ user, params, body }) => classes.addSession(user, params.id, body))
  .patch('/class-sessions/:id', { summary: 'Move, cancel or describe a session', ...teach, params: idParams, body: sessionChange }, ({ user, params, body }) => classes.updateSession(user, params.id, body))

  .get('/me/teaching/classes', { summary: 'Classes I teach', auth: ['INSTRUCTOR'] }, ({ user }) => classes.teachingClasses(user))
  .get('/me/teaching/week', { summary: 'My teaching week', auth: ['INSTRUCTOR'], query: weekQuery }, ({ user, query }) => classes.teachingWeek(user, query.from))
  .get('/me/timetable', { summary: 'My classes and this week’s meetings', auth: 'user', query: weekQuery }, ({ user, query }) => classes.myTimetable(user, query.from)).router;
