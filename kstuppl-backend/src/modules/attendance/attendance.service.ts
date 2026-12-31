import type { AttendanceStatus, Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, can, type AuthUser } from '../../common/auth.js';
import { badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { addDays, daysBetween, toDate, toIso, today } from '../../common/dates.js';
import { publish, type LiveEvent } from '../realtime/bus.js';
import { LISTED } from '../classes/classes.service.js';

/**
 * Student attendance. The teacher (or attendance staff of the branch) marks each student of a
 * session once; the list can be corrected later, and every change goes to the audit log. A
 * session with attendance counts as held (status DONE).
 */

type Who = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;

/** Teachers may correct a list for this many days after the session; staff at any time. */
export const TEACHER_EDIT_DAYS = 7;

export interface Summary {
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Present or late, out of the sessions that count (excused ones do not); null before any. */
  rate: number | null;
}

export function summarize(statuses: AttendanceStatus[]): Summary {
  const count = (s: AttendanceStatus) => statuses.filter((x) => x === s).length;
  const present = count('PRESENT');
  const late = count('LATE');
  const absent = count('ABSENT');
  const counted = present + late + absent;
  return { present, late, absent, excused: count('EXCUSED'), rate: counted ? Math.round(((present + late) / counted) * 100) : null };
}

/** Attendance staff of this branch (or every branch). */
async function isAttendanceStaff(user: Who, branchId: string) {
  if (!(await can(user as AuthUser, 'attendance.manage'))) return false;
  const limit = branchScope(user);
  return !limit || limit === branchId;
}

async function classViewer(user: Who, cls: { branchId: string; teacherId: string }) {
  if (cls.teacherId === user.id || (await isAttendanceStaff(user, cls.branchId))) return true;
  if (!(await can(user as AuthUser, 'classes.manage'))) return false;
  const limit = branchScope(user);
  return !limit || limit === cls.branchId;
}

// ─── Taking attendance ───

async function sessionFor(user: Who, sessionId: string) {
  const session = await db.classSession.findUnique({
    where: { id: sessionId },
    select: { id: true, classId: true, date: true, startTime: true, endTime: true, status: true, topic: true, class: { select: { id: true, name: true, branchId: true, teacherId: true } } },
  });
  if (!session) throw notFound('Session');
  const asStaff = await isAttendanceStaff(user, session.class.branchId);
  const asTeacher = session.class.teacherId === user.id;
  if (!asStaff && !asTeacher && !(await classViewer(user, session.class))) throw notFound('Session');
  return { session, asStaff, asTeacher };
}

/** Why this person cannot save the list now, or null when they can. */
function editBlock(session: { date: Date; status: string }, who: { asStaff: boolean; asTeacher: boolean }) {
  const date = toIso(session.date);
  if (!who.asStaff && !who.asTeacher) return forbidden('Only the teacher and attendance staff take attendance');
  if (session.status === 'CANCELLED') return invalidState('This session was cancelled. Bring it back first to take attendance.');
  if (date > today()) return invalidState('Attendance can be taken on the day of the session or later');
  if (!who.asStaff && daysBetween(date, today()) > TEACHER_EDIT_DAYS) return forbidden(`Teachers can change attendance for ${TEACHER_EDIT_DAYS} days. Ask the office to correct older lists.`);
  return null;
}

/** Students of the session: the class's current students, plus anyone already marked who has since left. */
async function roster(classId: string, sessionId: string) {
  const [members, marks] = await Promise.all([
    db.classMember.findMany({ where: { classId, registration: { status: { in: LISTED } } }, select: { registrationId: true } }),
    db.attendanceMark.findMany({ where: { sessionId }, select: { registrationId: true, status: true, note: true, markedAt: true, markedBy: { select: { name: true } } } }),
  ]);
  const current = new Set(members.map((m) => m.registrationId));
  const ids = [...new Set([...current, ...marks.map((m) => m.registrationId)])];
  const registrations = await db.programRegistration.findMany({ where: { id: { in: ids } }, select: { id: true, student: { select: { studentNo: true, fullName: true, userId: true } } } });
  const byId = new Map(marks.map((m) => [m.registrationId, m]));
  return registrations
    .map((r) => {
      const mark = byId.get(r.id);
      return { registrationId: r.id, studentNo: r.student.studentNo, fullName: r.student.fullName, userId: r.student.userId, inClass: current.has(r.id), status: mark?.status ?? null, note: mark?.note ?? null, markedAt: mark?.markedAt ?? null, markedBy: mark?.markedBy?.name ?? null };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function sessionAttendance(user: Who, sessionId: string) {
  const { session, asStaff, asTeacher } = await sessionFor(user, sessionId);
  const students = await roster(session.classId, sessionId);
  const date = toIso(session.date);
  const block = editBlock(session, { asStaff, asTeacher });
  return {
    session: { id: session.id, classId: session.classId, className: session.class.name, date, startTime: session.startTime, endTime: session.endTime, status: session.status, topic: session.topic },
    canEdit: !block,
    reason: block?.message ?? null,
    editableUntil: asStaff ? null : addDays(date, TEACHER_EDIT_DAYS),
    taken: students.some((s) => s.status),
    students: students.map(({ userId: _, ...s }) => s),
  };
}

export interface MarkInput {
  registrationId: string;
  status: AttendanceStatus;
  note?: string | null;
}

export async function saveAttendance(user: Who, sessionId: string, marks: MarkInput[]) {
  const { session, asStaff, asTeacher } = await sessionFor(user, sessionId);
  const block = editBlock(session, { asStaff, asTeacher });
  if (block) throw block;
  const students = await roster(session.classId, sessionId);
  const known = new Map(students.map((s) => [s.registrationId, s]));
  if (new Set(marks.map((m) => m.registrationId)).size !== marks.length) throw badRequest('Each student can be marked only once');
  const strangers = marks.filter((m) => !known.has(m.registrationId));
  if (strangers.length) throw badRequest('Only students of this class can be marked');

  const changes = marks
    .map((m) => ({ ...m, note: m.note?.trim() || null, before: known.get(m.registrationId)! }))
    .filter((m) => m.before.status !== m.status || (m.before.note ?? null) !== m.note);
  await db.$transaction(async (tx) => {
    for (const m of changes)
      await tx.attendanceMark.upsert({
        where: { sessionId_registrationId: { sessionId, registrationId: m.registrationId } },
        create: { sessionId, registrationId: m.registrationId, status: m.status, note: m.note, markedById: user.id },
        update: { status: m.status, note: m.note, markedById: user.id, markedAt: new Date() },
      });
    if (session.status !== 'DONE') await tx.classSession.update({ where: { id: sessionId }, data: { status: 'DONE' } });
    if (changes.length || session.status !== 'DONE')
      await audit(
        {
          actorId: user.id,
          action: students.some((s) => s.status) ? 'attendance.correct' : 'attendance.take',
          entityType: 'ClassSession',
          entityId: sessionId,
          metadata: { classId: session.classId, date: toIso(session.date), changes: changes.map((c) => ({ registrationId: c.registrationId, from: c.before.status, to: c.status })) },
        },
        tx,
      );
  });

  const told = changes.map((c) => c.before.userId).filter((id): id is string => Boolean(id));
  const events: LiveEvent[] = [{ topic: 'attendance', branchId: session.class.branchId }, { topic: 'attendance', userId: session.class.teacherId }, ...[...new Set(told)].map((userId) => ({ topic: 'attendance' as const, userId }))];
  publish(...events, { topic: 'classes', branchId: session.class.branchId }, { topic: 'classes', userId: session.class.teacherId });
  return { saved: changes.length, ...(await sessionAttendance(user, sessionId)) };
}

// ─── Reports ───

/** Students × held sessions of one class, with each student's totals. */
export async function classAttendance(user: Who, classId: string, from?: string, to?: string) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { id: true, branchId: true, teacherId: true, startsOn: true } });
  if (!cls || !(await classViewer(user, cls))) throw notFound('Class');
  const end = to ?? today();
  const start = from ?? (toIso(cls.startsOn) > addDays(end, -90) ? toIso(cls.startsOn) : addDays(end, -90));
  if (end < start || daysBetween(start, end) > 366) throw badRequest('Choose at most one year');

  const sessions = await db.classSession.findMany({
    where: { classId, date: { gte: toDate(start), lte: toDate(end) }, OR: [{ status: 'DONE' }, { attendance: { some: {} } }] },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    select: { id: true, date: true, startTime: true, topic: true, attendance: { select: { registrationId: true, status: true } } },
  });
  const members = await db.classMember.findMany({ where: { classId, registration: { status: { in: LISTED } } }, select: { registrationId: true } });
  const ids = [...new Set([...members.map((m) => m.registrationId), ...sessions.flatMap((s) => s.attendance.map((a) => a.registrationId))])];
  const registrations = await db.programRegistration.findMany({ where: { id: { in: ids } }, select: { id: true, student: { select: { id: true, studentNo: true, fullName: true } } } });
  const current = new Set(members.map((m) => m.registrationId));

  const students = registrations
    .map((r) => {
      const marks = Object.fromEntries(sessions.flatMap((s) => s.attendance.filter((a) => a.registrationId === r.id).map((a) => [s.id, a.status] as const)));
      return { registrationId: r.id, studentId: r.student.id, studentNo: r.student.studentNo, fullName: r.student.fullName, inClass: current.has(r.id), marks, summary: summarize(Object.values(marks)) };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  return {
    from: start,
    to: end,
    sessions: sessions.map((s) => ({ id: s.id, date: toIso(s.date), startTime: s.startTime, topic: s.topic })),
    students,
    summary: summarize(students.flatMap((s) => Object.values(s.marks))),
  };
}

/** Every class a student attended, with totals and the latest marks. */
async function attendanceOfStudent(studentId: string) {
  const marks = await db.attendanceMark.findMany({
    where: { registration: { studentId } },
    orderBy: [{ session: { date: 'desc' } }, { session: { startTime: 'desc' } }],
    take: 1000,
    select: { status: true, note: true, session: { select: { date: true, startTime: true, topic: true, class: { select: { id: true, name: true, program: { select: { name: true } } } } } } },
  });
  const classes = new Map<string, { classId: string; className: string; program: string; statuses: AttendanceStatus[] }>();
  for (const m of marks) {
    const c = m.session.class;
    const entry = classes.get(c.id) ?? { classId: c.id, className: c.name, program: c.program.name, statuses: [] };
    entry.statuses.push(m.status);
    classes.set(c.id, entry);
  }
  return {
    summary: summarize(marks.map((m) => m.status)),
    classes: [...classes.values()].map(({ statuses, ...c }) => ({ ...c, summary: summarize(statuses) })),
    recent: marks.slice(0, 30).map((m) => ({ date: toIso(m.session.date), startTime: m.session.startTime, className: m.session.class.name, topic: m.session.topic, status: m.status, note: m.note })),
  };
}

export async function studentAttendance(user: Who, studentId: string) {
  if (!(await can(user as AuthUser, 'students.manage')) && !(await can(user as AuthUser, 'attendance.manage'))) throw forbidden();
  const limit = branchScope(user);
  const student = await db.student.findFirst({ where: { id: studentId, ...(limit ? { branchId: limit } : {}) }, select: { id: true } });
  if (!student) throw notFound('Student');
  return attendanceOfStudent(student.id);
}

export async function myAttendance(user: Who) {
  const student = await db.student.findUnique({ where: { userId: user.id }, select: { id: true } });
  return student ? attendanceOfStudent(student.id) : null;
}

export interface ReportFilters {
  from: string;
  to: string;
  branchId?: string;
  classId?: string;
}

/** One row per student and class over a date range, for the branch report and its CSV. */
export async function attendanceReport(user: Who, f: ReportFilters) {
  if (!(await can(user as AuthUser, 'attendance.manage'))) throw forbidden();
  const limit = branchScope(user);
  if (limit && f.branchId && f.branchId !== limit) throw forbidden('You can only work with your own branch');
  if (f.to < f.from || daysBetween(f.from, f.to) > 366) throw badRequest('Choose at most one year');
  const where: Prisma.AttendanceMarkWhereInput = {
    session: { date: { gte: toDate(f.from), lte: toDate(f.to) }, classId: f.classId, class: { branchId: limit ?? f.branchId } },
  };
  const marks = await db.attendanceMark.findMany({
    where,
    select: {
      status: true,
      registrationId: true,
      registration: { select: { student: { select: { id: true, studentNo: true, fullName: true, phone: true } } } },
      session: { select: { class: { select: { id: true, name: true, branch: { select: { name: true } }, program: { select: { name: true } }, teacher: { select: { name: true } } } } } },
    },
  });
  const rows = new Map<string, { key: string; studentId: string; studentNo: string; fullName: string; phone: string | null; classId: string; className: string; program: string; branch: string; teacher: string; statuses: AttendanceStatus[] }>();
  for (const m of marks) {
    const c = m.session.class;
    const key = `${m.registrationId}:${c.id}`;
    const row = rows.get(key) ?? { key, studentId: m.registration.student.id, studentNo: m.registration.student.studentNo, fullName: m.registration.student.fullName, phone: m.registration.student.phone, classId: c.id, className: c.name, program: c.program.name, branch: c.branch.name, teacher: c.teacher.name, statuses: [] };
    row.statuses.push(m.status);
    rows.set(key, row);
  }
  const list = [...rows.values()].map(({ statuses, ...r }) => ({ ...r, ...summarize(statuses) })).sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName));
  return { from: f.from, to: f.to, rows: list, summary: summarize(marks.map((m) => m.status)) };
}

export async function exportReport(user: Who, f: ReportFilters) {
  const { rows } = await attendanceReport(user, f);
  return rows.map((r) => ({
    'Student ID': r.studentNo,
    Name: r.fullName,
    Phone: r.phone ?? '',
    Class: r.className,
    Program: r.program,
    Branch: r.branch,
    Teacher: r.teacher,
    Present: r.present,
    Late: r.late,
    Absent: r.absent,
    Excused: r.excused,
    'Attendance %': r.rate ?? '',
  }));
}
