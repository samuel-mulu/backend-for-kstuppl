import type { LearningMode, Prisma, SessionStatus, StudyStatus } from '@prisma/client';
import { db, lockKey, type Tx } from '../../config/db.js';
import { audit } from '../../common/audit.js';
import { branchScope, can, type AuthUser } from '../../common/auth.js';
import { badRequest, conflict, forbidden, invalidState, notFound } from '../../common/errors.js';
import { addDays, toDate, toIso, today } from '../../common/dates.js';
import { notifyMany } from '../engagement/notifications.service.js';
import { publish } from '../realtime/bus.js';

/**
 * Classes: a group of students of one training programme, at one branch, with one teacher. A class
 * has a weekly pattern (slots); a real session row exists only once something happens to one meeting
 * (it is cancelled, moved, added or, later, has attendance). Week views merge the two.
 */

/** Registrations in these states belong in class lists; cancelled and finished ones drop out. */
export const LISTED: StudyStatus[] = ['PENDING', 'ACTIVE', 'ON_BREAK'];

type Who = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;

export const weekdayOf = (iso: string) => ((toDate(iso).getUTCDay() + 6) % 7) + 1;
export const weekStart = (iso: string) => addDays(iso, 1 - weekdayOf(iso));
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const overlaps = (a: { startTime: string; endTime: string }, b: { startTime: string; endTime: string }) =>
  minutes(a.startTime) < minutes(b.endTime) && minutes(b.startTime) < minutes(a.endTime);
const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Online classes meet by link only, so their room never clashes with anyone. */
const effectiveRoom = (mode: LearningMode, slotRoom: string | null, classRoom: string | null) => (mode === 'ONLINE' ? null : (slotRoom ?? classRoom));

// ─── Access ───

/**
 * Staff who may work with classes, limited to their branch when they have one. Holders of
 * classes.manage change them; holders of attendance.manage may also look (viewing = true).
 */
async function staffScope(user: Who, viewing = false) {
  const allowed = (await can(user as AuthUser, 'classes.manage')) || (viewing && (await can(user as AuthUser, 'attendance.manage')));
  return allowed ? { allowed: true as const, branchId: branchScope(user) } : { allowed: false as const, branchId: null };
}

async function requireStaff(user: Who, branchId?: string, viewing = false) {
  const scope = await staffScope(user, viewing);
  if (!scope.allowed) throw forbidden();
  if (scope.branchId && branchId && branchId !== scope.branchId) throw forbidden('You can only work with your own branch');
  return scope.branchId;
}

/**
 * Loads a class and says how the caller relates to it: managing staff, its teacher, or (when only
 * viewing) attendance staff of its branch. Teachers may change single sessions of their own classes.
 */
async function classFor(user: Who, classId: string, viewing = false) {
  const row = await db.classGroup.findUnique({ where: { id: classId }, select: { id: true, name: true, branchId: true, teacherId: true, programId: true, mode: true, roomId: true, startsOn: true, endsOn: true, isActive: true } });
  if (!row) throw notFound('Class');
  const inBranch = (scope: { allowed: boolean; branchId: string | null }) => scope.allowed && (!scope.branchId || scope.branchId === row.branchId);
  if (inBranch(await staffScope(user))) return { cls: row, asStaff: true };
  if (row.teacherId === user.id) return { cls: row, asStaff: false };
  if (viewing && inBranch(await staffScope(user, true))) return { cls: row, asStaff: false };
  throw notFound('Class');
}

// ─── Options and rooms ───

export async function classOptions(user: Who) {
  const branchId = await requireStaff(user, undefined, true);
  const [teachers, rooms] = await Promise.all([
    db.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: 'INSTRUCTOR' } } }, orderBy: { name: 'asc' }, select: { id: true, name: true, phone: true, email: true } }),
    db.room.findMany({ where: branchId ? { branchId } : {}, orderBy: [{ name: 'asc' }], select: { id: true, name: true, branchId: true, capacity: true, isActive: true } }),
  ]);
  return { teachers, rooms, branchId };
}

export async function listRooms(user: Who, branchId?: string) {
  const limit = await requireStaff(user, branchId, true);
  const rows = await db.room.findMany({
    where: { branchId: limit ?? branchId },
    orderBy: [{ branch: { name: 'asc' } }, { name: 'asc' }],
    include: { branch: { select: { id: true, name: true } }, _count: { select: { classes: true, slots: true } } },
  });
  return rows.map(({ _count, ...r }) => ({ ...r, used: _count.classes + _count.slots > 0 }));
}

export interface RoomInput {
  branchId?: string;
  name?: string;
  capacity?: number | null;
  isActive?: boolean;
}

export async function createRoom(user: Who, input: RoomInput & { branchId: string; name: string }) {
  await requireStaff(user, input.branchId);
  if (!(await db.branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw badRequest('Choose a branch', [{ path: 'branchId', message: 'Choose a branch' }]);
  await uniqueRoomName(input.branchId, input.name);
  const room = await db.room.create({ data: { branchId: input.branchId, name: input.name, capacity: input.capacity ?? null, isActive: input.isActive ?? true } }).catch(duplicateRoom);
  await audit({ actorId: user.id, action: 'room.create', entityType: 'Room', entityId: room.id, metadata: { name: room.name } });
  publish({ topic: 'classes', branchId: room.branchId });
  return room;
}

export async function updateRoom(user: Who, id: string, { branchId: _ignored, ...input }: RoomInput) {
  const room = await db.room.findUnique({ where: { id }, select: { branchId: true } });
  if (!room) throw notFound('Room');
  await requireStaff(user, room.branchId);
  if (input.name) await uniqueRoomName(room.branchId, input.name, id);
  const updated = await db.room.update({ where: { id }, data: input }).catch(duplicateRoom);
  await audit({ actorId: user.id, action: 'room.update', entityType: 'Room', entityId: id, metadata: { ...input } });
  publish({ topic: 'classes', branchId: room.branchId });
  return updated;
}

export async function deleteRoom(user: Who, id: string) {
  const room = await db.room.findUnique({ where: { id }, include: { _count: { select: { classes: true, slots: true, sessions: true } } } });
  if (!room) throw notFound('Room');
  await requireStaff(user, room.branchId);
  if (room._count.classes + room._count.slots + room._count.sessions) throw invalidState('This room is used by a class. Switch it off instead.');
  await db.room.delete({ where: { id } });
  await audit({ actorId: user.id, action: 'room.delete', entityType: 'Room', entityId: id, metadata: { name: room.name } });
  publish({ topic: 'classes', branchId: room.branchId });
}

async function uniqueRoomName(branchId: string, name: string, exceptId?: string) {
  const taken = await db.room.findFirst({ where: { branchId, name: { equals: name, mode: 'insensitive' }, id: exceptId ? { not: exceptId } : undefined }, select: { id: true } });
  if (taken) throw conflict('This branch already has a room with that name');
}

/** Two people saving the same name at the same moment. */
function duplicateRoom(err: unknown): never {
  if ((err as { code?: string }).code === 'P2002') throw conflict('This branch already has a room with that name');
  throw err;
}

// ─── Classes ───

export interface ClassInput {
  name?: string;
  programId?: string;
  branchId?: string;
  teacherId?: string;
  mode?: LearningMode;
  roomId?: string | null;
  meetingUrl?: string | null;
  startsOn?: string;
  endsOn?: string | null;
  isActive?: boolean;
  notes?: string | null;
}

export interface ClassFilters {
  branchId?: string;
  programId?: string;
  teacherId?: string;
  mode?: LearningMode;
  active?: boolean;
  search?: string;
}

const classSummary = {
  program: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true } },
  teacher: { select: { id: true, name: true } },
  room: { select: { id: true, name: true } },
  slots: { orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }], select: { id: true, weekday: true, startTime: true, endTime: true, title: true, roomId: true } },
} satisfies Prisma.ClassGroupInclude;

const memberCount = (classIds: string[]) =>
  db.classMember
    .groupBy({ by: ['classId'], where: { classId: { in: classIds }, registration: { status: { in: LISTED } } }, _count: { _all: true } })
    .then((rows) => new Map(rows.map((r) => [r.classId, r._count._all])));

function classRow<T extends { startsOn: Date; endsOn: Date | null }>(c: T, students: number) {
  return { ...c, startsOn: toIso(c.startsOn), endsOn: c.endsOn ? toIso(c.endsOn) : null, students };
}

export async function listClasses(user: Who, filters: ClassFilters) {
  const limit = await requireStaff(user, filters.branchId, true);
  const where: Prisma.ClassGroupWhereInput = {
    branchId: limit ?? filters.branchId,
    programId: filters.programId,
    teacherId: filters.teacherId,
    mode: filters.mode,
    isActive: filters.active,
    ...(filters.search ? { name: { contains: filters.search, mode: 'insensitive' } } : {}),
  };
  const rows = await db.classGroup.findMany({ where, orderBy: [{ isActive: 'desc' }, { name: 'asc' }], include: classSummary, take: 500 });
  const counts = await memberCount(rows.map((r) => r.id));
  return rows.map((r) => classRow(r, counts.get(r.id) ?? 0));
}

/** Checks the references of a new or changed class: the branch is allowed, the teacher teaches and the room is in the branch. */
async function checkClass(tx: Tx, user: Who, next: Required<Pick<ClassInput, 'programId' | 'branchId' | 'teacherId' | 'mode' | 'startsOn'>> & ClassInput) {
  await requireStaff(user, next.branchId);
  const [program, branch, teacher, room] = await Promise.all([
    tx.trainingProgram.findUnique({ where: { id: next.programId }, select: { id: true } }),
    tx.branch.findUnique({ where: { id: next.branchId }, select: { id: true } }),
    tx.user.findFirst({ where: { id: next.teacherId, status: 'ACTIVE', roles: { some: { role: 'INSTRUCTOR' } } }, select: { id: true } }),
    next.roomId ? tx.room.findUnique({ where: { id: next.roomId }, select: { branchId: true } }) : null,
  ]);
  const errors: { path: string; message: string }[] = [];
  if (!program) errors.push({ path: 'programId', message: 'Choose a training program' });
  if (!branch) errors.push({ path: 'branchId', message: 'Choose a branch' });
  if (!teacher) errors.push({ path: 'teacherId', message: 'Choose an active teacher (a user with the Instructor role)' });
  if (next.roomId && room?.branchId !== next.branchId) errors.push({ path: 'roomId', message: 'Choose a room of this branch' });
  if (next.endsOn && next.endsOn < next.startsOn) errors.push({ path: 'endsOn', message: 'The end date is before the start date' });
  if (errors.length) throw badRequest(errors[0].message, errors);
}

export async function createClass(user: Who, input: ClassInput & { name: string; programId: string; branchId: string; teacherId: string; startsOn: string }) {
  const mode = input.mode ?? 'IN_PERSON';
  const created = await db.$transaction(async (tx) => {
    await checkClass(tx, user, { ...input, mode });
    return tx.classGroup.create({
      data: {
        name: input.name,
        programId: input.programId,
        branchId: input.branchId,
        teacherId: input.teacherId,
        mode,
        roomId: mode === 'ONLINE' ? null : (input.roomId ?? null),
        meetingUrl: mode === 'IN_PERSON' ? null : (input.meetingUrl ?? null),
        startsOn: toDate(input.startsOn),
        endsOn: input.endsOn ? toDate(input.endsOn) : null,
        isActive: input.isActive ?? true,
        notes: input.notes ?? null,
      },
    });
  });
  await audit({ actorId: user.id, action: 'class.create', entityType: 'ClassGroup', entityId: created.id, metadata: { name: created.name } });
  publish({ topic: 'classes', branchId: created.branchId }, { topic: 'classes', userId: created.teacherId });
  return created;
}

export async function updateClass(user: Who, id: string, input: ClassInput) {
  const { before, updated } = await db.$transaction(async (tx) => {
    const before = await tx.classGroup.findUnique({ where: { id }, include: { slots: true } });
    if (!before) throw notFound('Class');
    await requireStaff(user, before.branchId);
    const next = {
      name: input.name ?? before.name,
      programId: input.programId ?? before.programId,
      branchId: input.branchId ?? before.branchId,
      teacherId: input.teacherId ?? before.teacherId,
      mode: input.mode ?? before.mode,
      roomId: input.roomId !== undefined ? input.roomId : before.roomId,
      meetingUrl: input.meetingUrl !== undefined ? input.meetingUrl : before.meetingUrl,
      startsOn: input.startsOn ?? toIso(before.startsOn),
      endsOn: input.endsOn !== undefined ? input.endsOn : before.endsOn ? toIso(before.endsOn) : null,
      isActive: input.isActive ?? before.isActive,
      notes: input.notes !== undefined ? input.notes : before.notes,
    };
    if (next.mode === 'ONLINE') next.roomId = null;
    if (next.mode === 'IN_PERSON') next.meetingUrl = null;
    await checkClass(tx, user, next);
    if (next.branchId !== before.branchId || next.programId !== before.programId) {
      if (await tx.classMember.count({ where: { classId: id } })) throw invalidState('Remove the students first: they are registered for this branch and program.');
      if (next.branchId !== before.branchId && before.slots.some((s) => s.roomId)) throw invalidState('Clear the rooms of the timetable first: they belong to the old branch.');
    }
    if (next.isActive) await assertNoSlotClash(tx, { id, ...next }, before.slots);
    const updated = await tx.classGroup.update({
      where: { id },
      data: { ...next, startsOn: toDate(next.startsOn), endsOn: next.endsOn ? toDate(next.endsOn) : null },
    });
    return { before, updated };
  });
  await audit({ actorId: user.id, action: 'class.update', entityType: 'ClassGroup', entityId: id, metadata: { ...input } });
  publish(
    { topic: 'classes', branchId: updated.branchId },
    { topic: 'classes', userId: updated.teacherId },
    ...(before.branchId !== updated.branchId ? [{ topic: 'classes' as const, branchId: before.branchId }] : []),
    ...(before.teacherId !== updated.teacherId ? [{ topic: 'classes' as const, userId: before.teacherId }] : []),
  );
  return updated;
}

export async function deleteClass(user: Who, id: string) {
  const cls = await db.classGroup.findUnique({ where: { id }, include: { _count: { select: { sessions: { where: { status: 'DONE' } }, library: true } } } });
  if (!cls) throw notFound('Class');
  await requireStaff(user, cls.branchId);
  if (cls._count.sessions) throw invalidState('This class has held sessions. Switch it off instead.');
  if (cls._count.library) throw invalidState('This class has library materials. Remove them or switch the class off instead.');
  await db.classGroup.delete({ where: { id } });
  await audit({ actorId: user.id, action: 'class.delete', entityType: 'ClassGroup', entityId: id, metadata: { name: cls.name } });
  publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId });
}

/** A class with its students, for its staff and its teacher. */
export async function getClass(user: Who, id: string) {
  const { asStaff } = await classFor(user, id, true);
  const cls = await db.classGroup.findUniqueOrThrow({
    where: { id },
    include: {
      ...classSummary,
      members: {
        where: { registration: { status: { in: LISTED } } },
        orderBy: { registration: { student: { fullName: 'asc' } } },
        select: {
          id: true,
          addedAt: true,
          registration: { select: { id: true, status: true, student: { select: { id: true, studentNo: true, fullName: true, phone: true, userId: true } } } },
        },
      },
    },
  });
  const { members, ...rest } = cls;
  return {
    ...classRow(rest, members.length),
    canManage: asStaff,
    members: members.map((m) => ({
      registrationId: m.registration.id,
      status: m.registration.status,
      studentId: m.registration.student.id,
      studentNo: m.registration.student.studentNo,
      fullName: m.registration.student.fullName,
      phone: m.registration.student.phone,
      hasAccount: Boolean(m.registration.student.userId),
      addedAt: m.addedAt,
    })),
  };
}

// ─── Students ───

/** Registrations that may join: same programme, students of the class's branch, still studying, not yet in. */
export async function memberCandidates(user: Who, classId: string, search?: string) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { branchId: true, programId: true } });
  if (!cls) throw notFound('Class');
  await requireStaff(user, cls.branchId);
  const term = search?.trim();
  const rows = await db.programRegistration.findMany({
    where: {
      programId: cls.programId,
      status: { in: LISTED },
      student: {
        branchId: cls.branchId,
        ...(term ? { OR: [{ fullName: { contains: term, mode: 'insensitive' } }, { studentNo: { contains: term, mode: 'insensitive' } }, { previousStudentNo: { contains: term, mode: 'insensitive' } }, { phone: { contains: term.replace(/\D/g, '') || term } }] } : {}),
      },
      classes: { none: { classId } },
    },
    orderBy: { student: { fullName: 'asc' } },
    take: 100,
    select: { id: true, status: true, startDate: true, student: { select: { studentNo: true, fullName: true, phone: true } }, _count: { select: { classes: true } } },
  });
  return rows.map((r) => ({ registrationId: r.id, status: r.status, startDate: toIso(r.startDate), studentNo: r.student.studentNo, fullName: r.student.fullName, phone: r.student.phone, otherClasses: r._count.classes }));
}

export async function addMembers(user: Who, classId: string, registrationIds: string[]) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { branchId: true, programId: true, teacherId: true } });
  if (!cls) throw notFound('Class');
  await requireStaff(user, cls.branchId);
  const ids = [...new Set(registrationIds)];
  const fitting = await db.programRegistration.findMany({ where: { id: { in: ids }, programId: cls.programId, status: { in: LISTED }, student: { branchId: cls.branchId } }, select: { id: true } });
  if (fitting.length !== ids.length) throw badRequest('Only students registered for this program at this branch, and still studying, can join this class');
  const { count } = await db.classMember.createMany({ data: ids.map((registrationId) => ({ classId, registrationId })), skipDuplicates: true });
  await audit({ actorId: user.id, action: 'class.members.add', entityType: 'ClassGroup', entityId: classId, metadata: { registrationIds: ids } });
  publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId });
  return { added: count };
}

export async function removeMember(user: Who, classId: string, registrationId: string) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { branchId: true, teacherId: true } });
  if (!cls) throw notFound('Class');
  await requireStaff(user, cls.branchId);
  const { count } = await db.classMember.deleteMany({ where: { classId, registrationId } });
  if (!count) throw notFound('Class student');
  await audit({ actorId: user.id, action: 'class.members.remove', entityType: 'ClassGroup', entityId: classId, metadata: { registrationId } });
  publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId });
}

// ─── Weekly timetable ───

export interface SlotInput {
  weekday: number;
  startTime: string;
  endTime: string;
  title?: string | null;
  roomId?: string | null;
}

interface ClassTimes {
  id: string;
  branchId: string;
  teacherId: string;
  mode: LearningMode;
  roomId: string | null;
  startsOn: string;
  endsOn: string | null;
}

/**
 * Refuses a weekly pattern that puts this class's teacher or room in two places at once, against
 * other active classes whose dates overlap. Callers hold the branch and teacher locks.
 */
async function assertNoSlotClash(tx: Tx, cls: ClassTimes, slots: SlotInput[]) {
  for (const [i, a] of slots.entries())
    for (const b of slots.slice(i + 1))
      if (a.weekday === b.weekday && overlaps(a, b)) throw conflict(`Two times of this class overlap on ${WEEKDAYS[a.weekday]}`);
  if (!slots.length) return;

  await lockKey(tx, 'timetable-branch', cls.branchId);
  await lockKey(tx, 'timetable-teacher', cls.teacherId);
  const others = await tx.classGroup.findMany({
    where: {
      id: { not: cls.id },
      isActive: true,
      OR: [{ teacherId: cls.teacherId }, { branchId: cls.branchId }],
      ...(cls.endsOn ? { startsOn: { lte: toDate(cls.endsOn) } } : {}),
      AND: [{ OR: [{ endsOn: null }, { endsOn: { gte: toDate(cls.startsOn) } }] }],
      slots: { some: { weekday: { in: [...new Set(slots.map((s) => s.weekday))] } } },
    },
    select: { name: true, teacherId: true, mode: true, roomId: true, teacher: { select: { name: true } }, slots: { select: { weekday: true, startTime: true, endTime: true, roomId: true, room: { select: { name: true } } } }, room: { select: { name: true } } },
  });
  for (const mine of slots) {
    const myRoom = effectiveRoom(cls.mode, mine.roomId ?? null, cls.roomId);
    for (const other of others)
      for (const theirs of other.slots) {
        if (theirs.weekday !== mine.weekday || !overlaps(mine, theirs)) continue;
        const when = `${WEEKDAYS[mine.weekday]} ${theirs.startTime}–${theirs.endTime}`;
        if (other.teacherId === cls.teacherId) throw conflict(`The teacher already teaches "${other.name}" on ${when}`);
        const theirRoom = effectiveRoom(other.mode, theirs.roomId, other.roomId);
        if (myRoom && theirRoom === myRoom) throw conflict(`The room ${theirs.room?.name ?? other.room?.name} is used by "${other.name}" on ${when}`);
      }
  }
}

export async function saveSlots(user: Who, classId: string, slots: SlotInput[]) {
  const cls = await db.classGroup.findUnique({ where: { id: classId } });
  if (!cls) throw notFound('Class');
  await requireStaff(user, cls.branchId);
  const roomIds = [...new Set(slots.map((s) => s.roomId).filter((r): r is string => Boolean(r)))];
  if (roomIds.length && (await db.room.count({ where: { id: { in: roomIds }, branchId: cls.branchId } })) !== roomIds.length) throw badRequest('Choose rooms of this branch');
  const saved = await db.$transaction(async (tx) => {
    if (cls.isActive) await assertNoSlotClash(tx, { ...cls, startsOn: toIso(cls.startsOn), endsOn: cls.endsOn ? toIso(cls.endsOn) : null }, slots);
    // Unchanged times keep their row, so sessions already linked to them stay linked.
    const existing = await tx.classSlot.findMany({ where: { classId } });
    const sameAs = (a: SlotInput, b: SlotInput) => a.weekday === b.weekday && a.startTime === b.startTime && a.endTime === b.endTime;
    const kept = new Set<string>();
    for (const slot of slots) {
      const match = existing.find((e) => !kept.has(e.id) && sameAs(e, slot));
      const data = { title: slot.title ?? null, roomId: slot.roomId ?? null };
      if (match) await tx.classSlot.update({ where: { id: match.id }, data });
      kept.add(match?.id ?? (await tx.classSlot.create({ data: { classId, weekday: slot.weekday, startTime: slot.startTime, endTime: slot.endTime, ...data } })).id);
    }
    await tx.classSlot.deleteMany({ where: { classId, id: { notIn: [...kept] } } });
    return tx.classSlot.findMany({ where: { classId }, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] });
  });
  await audit({ actorId: user.id, action: 'class.timetable', entityType: 'ClassGroup', entityId: classId, metadata: { slots: slots.map((s) => ({ ...s })) } });
  publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId }, ...(await studentUserIds(classId)).map((userId) => ({ topic: 'classes' as const, userId })));
  return saved;
}

// ─── Week view ───

export interface Occurrence {
  /** The real session, or null while the meeting only exists in the weekly pattern. */
  sessionId: string | null;
  slotId: string | null;
  classId: string;
  className: string;
  program: { id: string; name: string };
  branch: { id: string; name: string };
  teacher: { id: string; name: string };
  mode: LearningMode;
  meetingUrl: string | null;
  room: { id: string; name: string } | null;
  date: string;
  startTime: string;
  endTime: string;
  title: string | null;
  note: string | null;
  status: SessionStatus;
  /** Moved from its usual day or time. */
  moved: boolean;
  /** Added on top of the weekly pattern. */
  extra: boolean;
}

/** Every meeting of the matching active classes between two dates, pattern and real sessions merged. */
export async function occurrences(classWhere: Prisma.ClassGroupWhereInput, from: string, to: string): Promise<Occurrence[]> {
  const classes = await db.classGroup.findMany({
    where: { AND: [classWhere, { isActive: true, startsOn: { lte: toDate(to) } }, { OR: [{ endsOn: null }, { endsOn: { gte: toDate(from) } }] }] },
    select: {
      id: true,
      name: true,
      mode: true,
      meetingUrl: true,
      startsOn: true,
      endsOn: true,
      program: { select: { id: true, name: true } },
      branch: { select: { id: true, name: true } },
      teacher: { select: { id: true, name: true } },
      room: { select: { id: true, name: true } },
      slots: { select: { id: true, weekday: true, startTime: true, endTime: true, title: true, room: { select: { id: true, name: true } } } },
    },
  });
  if (!classes.length) return [];
  const sessions = await db.classSession.findMany({
    where: { classId: { in: classes.map((c) => c.id) }, OR: [{ date: { gte: toDate(from), lte: toDate(to) } }, { originalDate: { gte: toDate(from), lte: toDate(to) } }] },
    select: { id: true, classId: true, slotId: true, originalDate: true, date: true, startTime: true, endTime: true, status: true, topic: true, note: true, room: { select: { id: true, name: true } }, slot: { select: { weekday: true, startTime: true, endTime: true, title: true } } },
  });
  const taken = new Set(sessions.filter((s) => s.slotId && s.originalDate).map((s) => `${s.slotId}:${toIso(s.originalDate!)}`));
  const byId = new Map(classes.map((c) => [c.id, c]));
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  const items: Occurrence[] = [];
  for (const c of classes) {
    const base = { classId: c.id, className: c.name, program: c.program, branch: c.branch, teacher: c.teacher, mode: c.mode, meetingUrl: c.mode === 'IN_PERSON' ? null : c.meetingUrl };
    const starts = toIso(c.startsOn);
    const ends = c.endsOn ? toIso(c.endsOn) : null;
    for (const slot of c.slots)
      for (const date of days) {
        if (weekdayOf(date) !== slot.weekday || date < starts || (ends && date > ends) || taken.has(`${slot.id}:${date}`)) continue;
        items.push({ ...base, sessionId: null, slotId: slot.id, room: c.mode === 'ONLINE' ? null : (slot.room ?? c.room), date, startTime: slot.startTime, endTime: slot.endTime, title: slot.title, note: null, status: 'SCHEDULED', moved: false, extra: false });
      }
  }
  for (const s of sessions) {
    const date = toIso(s.date);
    if (date < from || date > to) continue;
    const c = byId.get(s.classId)!;
    const moved = Boolean(s.originalDate && (toIso(s.originalDate) !== date || (s.slot && (s.slot.startTime !== s.startTime || s.slot.endTime !== s.endTime))));
    items.push({
      sessionId: s.id,
      slotId: s.slotId,
      classId: c.id,
      className: c.name,
      program: c.program,
      branch: c.branch,
      teacher: c.teacher,
      mode: c.mode,
      meetingUrl: c.mode === 'IN_PERSON' ? null : c.meetingUrl,
      room: c.mode === 'ONLINE' ? null : s.room,
      date,
      startTime: s.startTime,
      endTime: s.endTime,
      title: s.topic ?? s.slot?.title ?? null,
      note: s.note,
      status: s.status,
      moved,
      extra: !s.originalDate,
    });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.className.localeCompare(b.className));
}

const week = (from?: string) => {
  const start = weekStart(from ?? today());
  return { from: start, to: addDays(start, 6) };
};

export async function branchTimetable(user: Who, q: { from?: string; branchId?: string; roomId?: string; teacherId?: string }) {
  const limit = await requireStaff(user, q.branchId, true);
  const branchId = limit ?? q.branchId;
  const range = week(q.from);
  let items = await occurrences({ branchId, teacherId: q.teacherId }, range.from, range.to);
  if (q.roomId) items = items.filter((i) => i.room?.id === q.roomId);
  return { ...range, items };
}

export async function teachingClasses(user: Who) {
  const rows = await db.classGroup.findMany({ where: { teacherId: user.id }, orderBy: [{ isActive: 'desc' }, { name: 'asc' }], include: classSummary });
  const counts = await memberCount(rows.map((r) => r.id));
  return rows.map((r) => classRow(r, counts.get(r.id) ?? 0));
}

export async function teachingWeek(user: Who, from?: string) {
  const range = week(from);
  return { ...range, items: await occurrences({ teacherId: user.id }, range.from, range.to) };
}

/** A student's classes and this week's meetings, found through their own student record. */
export async function myTimetable(user: Who, from?: string) {
  const range = week(from);
  const mine: Prisma.ClassGroupWhereInput = { members: { some: { registration: { status: { in: LISTED }, student: { userId: user.id } } } } };
  const [classes, items] = await Promise.all([
    db.classGroup.findMany({
      where: { ...mine, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, mode: true, meetingUrl: true, program: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } }, teacher: { select: { id: true, name: true } }, room: { select: { id: true, name: true } } },
    }),
    occurrences(mine, range.from, range.to),
  ]);
  return { ...range, classes: classes.map((c) => ({ ...c, meetingUrl: c.mode === 'IN_PERSON' ? null : c.meetingUrl })), items };
}

// ─── Single sessions ───

/** Accounts of the class's current students. */
export async function studentUserIds(classId: string) {
  const rows = await db.classMember.findMany({ where: { classId, registration: { status: { in: LISTED }, student: { userId: { not: null } } } }, select: { registration: { select: { student: { select: { userId: true } } } } } });
  return [...new Set(rows.map((r) => r.registration.student.userId!))];
}

/** Turns one meeting of the weekly pattern into a real session (idempotent), so it can be changed or marked. */
export async function ensureSession(user: Who, classId: string, slotId: string, date: string) {
  // Attendance staff open sessions too, to take attendance; this changes nothing else.
  await classFor(user, classId, true);
  return sessionOfSlot(classId, slotId, date);
}

/** The real session of one weekly meeting, created when first needed. Callers check who may ask. */
export async function sessionOfSlot(classId: string, slotId: string, date: string) {
  const cls = await db.classGroup.findUnique({ where: { id: classId }, select: { mode: true, roomId: true, startsOn: true, endsOn: true } });
  if (!cls) throw notFound('Class');
  const slot = await db.classSlot.findFirst({ where: { id: slotId, classId }, select: { id: true, weekday: true, startTime: true, endTime: true, roomId: true } });
  if (!slot) throw notFound('Timetable time');
  if (weekdayOf(date) !== slot.weekday) throw badRequest(`This class meets on ${WEEKDAYS[slot.weekday]}, not on ${date}`);
  if (date < toIso(cls.startsOn) || (cls.endsOn && date > toIso(cls.endsOn))) throw badRequest('This date is outside the dates of the class');
  return db.classSession.upsert({
    where: { slotId_originalDate: { slotId, originalDate: toDate(date) } },
    update: {},
    create: { classId, slotId, originalDate: toDate(date), date: toDate(date), startTime: slot.startTime, endTime: slot.endTime, roomId: effectiveRoom(cls.mode, slot.roomId, cls.roomId) },
  });
}

export interface SessionInput {
  date?: string;
  startTime?: string;
  endTime?: string;
  roomId?: string | null;
  topic?: string | null;
  note?: string | null;
  status?: 'SCHEDULED' | 'CANCELLED';
}

/** Refuses a one-off meeting that puts the teacher or room in two places at once on that date. */
async function assertNoSessionClash(cls: { id: string; branchId: string; teacherId: string }, sessionId: string | null, at: { date: string; startTime: string; endTime: string; roomId: string | null }) {
  const sameDay = await occurrences({ OR: [{ teacherId: cls.teacherId }, { branchId: cls.branchId }] }, at.date, at.date);
  for (const other of sameDay) {
    if (other.status === 'CANCELLED' || (sessionId && other.sessionId === sessionId) || !overlaps(at, other)) continue;
    const when = `${other.startTime}–${other.endTime}`;
    if (other.classId === cls.id) throw conflict(`This class already meets at ${when} that day`);
    if (other.teacher.id === cls.teacherId) throw conflict(`The teacher already teaches "${other.className}" at ${when} that day`);
    if (at.roomId && other.room?.id === at.roomId) throw conflict(`The room ${other.room.name} is used by "${other.className}" at ${when} that day`);
  }
}

async function checkRoom(branchId: string, roomId: string | null | undefined) {
  if (roomId && !(await db.room.findFirst({ where: { id: roomId, branchId }, select: { id: true } }))) throw badRequest('Choose a room of this branch', [{ path: 'roomId', message: 'Choose a room of this branch' }]);
}

export async function addSession(user: Who, classId: string, input: Required<Pick<SessionInput, 'date' | 'startTime' | 'endTime'>> & SessionInput) {
  const { cls } = await classFor(user, classId);
  if (!cls.isActive) throw invalidState('This class is switched off');
  if (input.date < today()) throw badRequest('Choose today or a later date', [{ path: 'date', message: 'Choose today or a later date' }]);
  const roomId = cls.mode === 'ONLINE' ? null : (input.roomId ?? cls.roomId);
  await checkRoom(cls.branchId, roomId);
  const created = await db.$transaction(async (tx) => {
    await lockKey(tx, 'timetable-branch', cls.branchId);
    await lockKey(tx, 'timetable-teacher', cls.teacherId);
    await assertNoSessionClash(cls, null, { date: input.date, startTime: input.startTime, endTime: input.endTime, roomId });
    return tx.classSession.create({ data: { classId, date: toDate(input.date), startTime: input.startTime, endTime: input.endTime, roomId, topic: input.topic ?? null, note: input.note ?? null } });
  });
  await audit({ actorId: user.id, action: 'class.session.add', entityType: 'ClassSession', entityId: created.id, metadata: { classId, ...input } });
  await announce(cls, 'added', { date: input.date, startTime: input.startTime });
  return created;
}

export async function updateSession(user: Who, sessionId: string, input: SessionInput) {
  const session = await db.classSession.findUnique({ where: { id: sessionId }, include: { _count: { select: { attendance: true } } } });
  if (!session) throw notFound('Session');
  const { cls } = await classFor(user, session.classId);
  // Students who checked in themselves count as attendance too.
  if ((session.status === 'DONE' || session._count.attendance > 0) && (input.status || input.date || input.startTime || input.endTime || input.roomId !== undefined)) throw invalidState('Attendance was taken (or students checked in) for this session, so it can no longer be moved or cancelled');
  const next = {
    date: input.date ?? toIso(session.date),
    startTime: input.startTime ?? session.startTime,
    endTime: input.endTime ?? session.endTime,
    roomId: cls.mode === 'ONLINE' ? null : input.roomId !== undefined ? input.roomId : session.roomId,
    status: input.status ?? session.status,
  };
  if (minutes(next.endTime) <= minutes(next.startTime)) throw badRequest('The end time must be after the start time', [{ path: 'endTime', message: 'The end time must be after the start time' }]);
  const movesTime = next.date !== toIso(session.date) || next.startTime !== session.startTime || next.endTime !== session.endTime || next.roomId !== session.roomId;
  if (movesTime && next.date < today()) throw badRequest('Choose today or a later date', [{ path: 'date', message: 'Choose today or a later date' }]);
  await checkRoom(cls.branchId, next.roomId);
  const updated = await db.$transaction(async (tx) => {
    if (next.status === 'SCHEDULED' && (movesTime || session.status === 'CANCELLED')) {
      await lockKey(tx, 'timetable-branch', cls.branchId);
      await lockKey(tx, 'timetable-teacher', cls.teacherId);
      await assertNoSessionClash(cls, sessionId, next);
    }
    return tx.classSession.update({
      where: { id: sessionId },
      data: { date: toDate(next.date), startTime: next.startTime, endTime: next.endTime, roomId: next.roomId, status: next.status, topic: input.topic, note: input.note },
    });
  });
  await audit({ actorId: user.id, action: 'class.session.update', entityType: 'ClassSession', entityId: sessionId, metadata: { ...input } });
  const what = next.status === 'CANCELLED' && session.status !== 'CANCELLED' ? 'cancelled' : next.status === 'SCHEDULED' && session.status === 'CANCELLED' ? 'restored' : movesTime ? 'moved' : null;
  if (what) await announce(cls, what, { date: next.date, startTime: next.startTime, from: toIso(session.date) });
  else publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId });
  return updated;
}

/** Tells the class's students (with an account) about a change to one meeting. */
async function announce(cls: { id: string; name: string; branchId: string; teacherId: string }, what: 'added' | 'moved' | 'cancelled' | 'restored', at: { date: string; startTime: string; from?: string }) {
  const students = await studentUserIds(cls.id);
  const title = {
    added: `Extra class: ${cls.name} on ${at.date} at ${at.startTime}`,
    moved: `Class moved: ${cls.name} is now on ${at.date} at ${at.startTime}`,
    cancelled: `Class cancelled: ${cls.name} on ${at.date}`,
    restored: `Class back on: ${cls.name} on ${at.date} at ${at.startTime}`,
  }[what];
  await notifyMany(students, { type: 'class.session', title, link: '/learning/programs' });
  publish({ topic: 'classes', branchId: cls.branchId }, { topic: 'classes', userId: cls.teacherId }, ...students.map((userId) => ({ topic: 'classes' as const, userId })));
}

/** Sessions of a class from a date onwards, for its Sessions tab. */
export async function classSessions(user: Who, classId: string, from?: string, to?: string) {
  await classFor(user, classId, true);
  const start = from ?? addDays(today(), -28);
  const end = to ?? addDays(today(), 28);
  if (end < start || Math.round((toDate(end).getTime() - toDate(start).getTime()) / 86400_000) > 120) throw badRequest('Choose at most 120 days');
  return { from: start, to: end, items: await occurrences({ id: classId }, start, end) };
}
