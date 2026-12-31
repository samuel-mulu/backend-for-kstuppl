import type { Gender, LearningMode, PaymentPlan } from '@prisma/client';
import { audit } from '../../common/audit.js';
import { dateSchema, toDate, today } from '../../common/dates.js';
import { normalizePhone } from '../../common/phone.js';
import { db } from '../../config/db.js';
import { refreshBilling } from './billing.js';
import { nextStudentNumber, shortStudentNumber } from './student-records.js';

/**
 * Brings students and payments from the previous system (a Firebase Realtime Database export with
 * the nodes `registrations` and `payments`). It first makes a complete plan, so a preview shows
 * exactly what an import would do, and it can be repeated: records already imported are recognised
 * by their old key. Nothing is guessed silently; everything unusual is listed in the report.
 */

type Raw = Record<string, unknown>;
export interface LegacyExport {
  registrations?: Record<string, Raw> | null;
  payments?: Record<string, Raw> | null;
}
/** Old name → name in this system. `null` leaves the value out on purpose. */
export interface LegacyMap {
  courses?: Record<string, string | null>;
  branches?: Record<string, string>;
  types?: Record<string, string>;
  methods?: Record<string, string>;
}
export interface ImportOptions {
  map?: LegacyMap;
  /** Branch code for records whose branch is unknown. */
  defaultBranch?: string;
  /** Creates missing programs (closed for new students, without a price). */
  createPrograms?: boolean;
  /** Students registered before this day arrive as completed instead of active. */
  completedBefore?: string;
}

interface PlannedStudent {
  legacyId: string;
  studentNo: string | null;
  /** The ID from the old system when the student gets a shorter one; still found by search. */
  previousStudentNo: string | null;
  branchId: string;
  data: {
    fullName: string;
    phone: string | null;
    email: string | null;
    gender: Gender | null;
    dateOfBirth: Date | null;
    nationality: string | null;
    nationalId: string | null;
    address: string | null;
    educationLevelId: string | null;
    educationNote: string | null;
    emergencyName: string | null;
    emergencyRelation: string | null;
    emergencyPhone: string | null;
    learningMode: LearningMode | null;
    hasExperience: boolean | null;
    experienceDetails: string | null;
    motivation: string | null;
    notes: string | null;
    agreedAt: Date | null;
    registeredAt: Date;
  };
  programs: string[];
  plan: PaymentPlan;
  startDate: string;
  completed: boolean;
}
interface PlannedPayment {
  legacyId: string;
  studentKey: string;
  typeId: string;
  methodId: string;
  /** Belongs to the student's program, unlike for example a certificate. */
  linked: boolean;
  amountMinor: number;
  paidOn: string;
  forMonth: string | null;
  reference: string | null;
  notes: string | null;
  createdAt: Date;
}
export interface ImportPlan {
  students: PlannedStudent[];
  payments: PlannedPayment[];
  existingStudents: number;
  existingPayments: number;
  totalMinor: number;
  newPrograms: string[];
  /** Must be solved before anything can be saved. */
  blockers: string[];
  /** Worth checking by hand, grouped by kind. */
  warnings: Record<string, string[]>;
}

const text = (v: unknown, max = 300) => {
  const s = Array.isArray(v) ? v.join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  return s.replace(/\s+/g, ' ').trim().slice(0, max) || null;
};
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function moment(v: unknown): Date | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1900 || d.getFullYear() > 2100 ? null : d;
}
/** Accepts 2025-03-01 and full timestamps; anything else is null. */
function day(v: unknown): string | null {
  const short = typeof v === 'string' ? v.trim() : '';
  if (dateSchema.safeParse(short).success) return short;
  const d = moment(v);
  return d ? today(d) : null;
}

/** The old system stored only a month name. The year is the one that puts it closest to the payment. */
export function monthNear(name: string | null, paidOn: string): string | null {
  if (!name) return null;
  if (/^\d{4}-(0[1-9]|1[0-2])/.test(name)) return name.slice(0, 7);
  const index = MONTHS.findIndex((m) => m === key(name) || (key(name).length >= 3 && m.startsWith(key(name))));
  if (index < 0) return null;
  const year = Number(paidOn.slice(0, 4));
  const paid = year * 12 + Number(paidOn.slice(5, 7)) - 1;
  const best = [year, year - 1, year + 1].map((y) => y * 12 + index).reduce((a, b) => (Math.abs(b - paid) < Math.abs(a - paid) ? b : a));
  return `${Math.floor(best / 12)}-${String((best % 12) + 1).padStart(2, '0')}`;
}

function courseNames(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(', ') : v && typeof v === 'object' ? Object.values(v) : [];
  return list.map((x) => text(x, 120)).filter((x): x is string => Boolean(x) && x !== 'Other');
}

export async function planImport(data: LegacyExport, options: ImportOptions = {}): Promise<ImportPlan> {
  const [branches, programs, types, methods, levels, oldStudents, oldPayments, numbers] = await Promise.all([
    db.branch.findMany({ select: { id: true, name: true, code: true } }),
    db.trainingProgram.findMany({ select: { name: true } }),
    db.paymentType.findMany({ select: { id: true, name: true, purpose: true } }),
    db.paymentMethod.findMany({ select: { id: true, name: true } }),
    db.educationLevel.findMany({ where: { categoryId: null }, select: { id: true, name: true } }),
    db.student.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true } }),
    db.studentPayment.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true } }),
    db.student.findMany({ select: { studentNo: true, previousStudentNo: true } }),
  ]);
  const haveStudent = new Set(oldStudents.map((s) => s.legacyId));
  const havePayment = new Set(oldPayments.map((p) => p.legacyId));
  const takenNumbers = new Set(numbers.flatMap((n) => [n.studentNo, n.previousStudentNo]).filter((n): n is string => Boolean(n)));
  const usedShort = new Set<string>();
  const blocked = new Map<string, number>();
  const block = (message: string) => void blocked.set(message, (blocked.get(message) ?? 0) + 1);
  const warnings: Record<string, string[]> = {};
  const warn = (kind: string, line: string) => void (warnings[kind] ??= []).push(line);

  const rename = (group: keyof LegacyMap, name: string): string | null => {
    const entry = Object.entries(options.map?.[group] ?? {}).find(([old]) => key(old) === key(name));
    return entry ? (entry[1] as string | null) : name;
  };
  const programNames = new Map(programs.map((p) => [key(p.name), p.name]));
  const newPrograms = new Map<string, string>();
  const programFor = (old: string): string | null => {
    const name = rename('courses', old);
    if (name === null) return null;
    const known = programNames.get(key(name)) ?? newPrograms.get(key(name));
    if (known) return known;
    if (!options.createPrograms) {
      block(`Unknown course "${name}"`);
      return null;
    }
    newPrograms.set(key(name), name);
    return name;
  };
  const branchFor = (r: Raw, idNumber: string | null) => {
    const fromId = /^[A-Z0-9]+-([A-Z0-9]{2,6})-\d+$/.exec(idNumber ?? '')?.[1] ?? null;
    for (const value of [text(r.branch, 60), fromId]) {
      const name = value && rename('branches', value);
      const found = name && branches.find((b) => key(b.code) === key(name) || key(b.name) === key(name));
      if (found) return found;
    }
    return options.defaultBranch ? branches.find((b) => key(b.code) === key(options.defaultBranch!)) : undefined;
  };
  const levelFor = (name: string) => {
    const short = key(name).split(' ')[0].replace(/'?s$/, '');
    const start = short === 'degree' ? 'bachelor' : short;
    return levels.find((l) => key(l.name).startsWith(start))?.id ?? null;
  };

  const registrations = Object.entries(data.registrations ?? {}).filter((e) => Boolean(e[1]) && typeof e[1] === 'object');
  // Oldest first, so the first holder of a repeated ID number keeps it.
  registrations.sort(([, a], [, b]) => (moment(a.timestamp)?.getTime() ?? Number.MAX_SAFE_INTEGER) - (moment(b.timestamp)?.getTime() ?? Number.MAX_SAFE_INTEGER));
  const students: PlannedStudent[] = [];
  const programCount = new Map<string, number>();
  const usedNumbers = new Map<string, string>();
  const people = new Map<string, string>();

  for (const [id, r] of registrations) {
    const idNumber = text(r.idNumber, 60)?.toUpperCase() ?? null;
    const fullName = text(r.fullName, 120);
    const who = `${fullName ?? 'No name'} (${idNumber ?? id})`;
    const wanted = [...new Set([...courseNames(r.courses), ...courseNames(r.otherCourse)].map(programFor).filter((p): p is string => Boolean(p)))];
    programCount.set(id, wanted.length);
    if (haveStudent.has(id)) continue;
    const branch = branchFor(r, idNumber);
    if (!branch) {
      block(`No known branch for ${who}. Use --default-branch, for example --default-branch SH`);
      continue;
    }
    const notes: string[] = [];
    const registeredAt = moment(r.timestamp);
    if (!fullName) warn('Student without a name, saved as "No name"', who);
    if (!registeredAt) warn('No registration date, saved with the date of the import', who);
    if (!wanted.length) warn('No course, imported without a program', who);

    // Old IDs become short (PTIH-SH-000125 → SH-125); the old one stays on the record for search.
    const short = idNumber ? shortStudentNumber(idNumber) : null;
    let studentNo = short;
    let previousStudentNo = idNumber && idNumber !== short ? idNumber : null;
    if (!idNumber) warn('No ID number, a new one is given', who);
    else if (takenNumbers.has(idNumber) || usedNumbers.has(idNumber)) {
      warn('ID number used twice, a new one is given', `${who}, same as ${usedNumbers.get(idNumber) ?? 'a student already in this system'}`);
      notes.push(`ID number in the old system: ${idNumber}`);
      studentNo = null;
      previousStudentNo = null;
    } else {
      usedNumbers.set(idNumber, who);
      if (!short) {
        warn('ID number of another shape, a new short one is given (the old one is kept for search)', `${who}: ${idNumber}`);
        studentNo = null;
      } else if (takenNumbers.has(short) || usedShort.has(short)) {
        warn('Short ID already taken, a new one is given (the old one is kept for search)', `${who}: ${idNumber} → ${short}`);
        studentNo = null;
      } else usedShort.add(short);
    }

    const rawPhone = text(r.phone, 60);
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (!phone) {
      warn('Phone number missing or wrong, left empty', `${who}: ${rawPhone ?? 'none'}`);
      if (rawPhone) notes.push(`Phone in the old system: ${rawPhone}`);
    }
    const rawEmergency = text(r.emergencyPhone, 60);
    const emergencyPhone = rawEmergency ? normalizePhone(rawEmergency) : null;
    if (rawEmergency && !emergencyPhone) notes.push(`Emergency phone in the old system: ${rawEmergency}`);
    const rawEmail = text(r.email, 200)?.toLowerCase() ?? null;
    const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
    if (rawEmail && !email) notes.push(`Email in the old system: ${rawEmail}`);
    const person = `${key(fullName ?? '')}|${phone}`;
    if (phone && people.has(person)) warn('Same name and phone more than once, all are imported', `${who} and ${people.get(person)}`);
    else people.set(person, who);

    const level = text(r.educationLevel, 120);
    const levelId = level ? levelFor(level) : null;
    const mode = key(text(r.learningMode) ?? '');
    const experience = key(text(r.experience) ?? '');
    const born = day(r.dob);
    const plan = key(text(r.paymentPlan) ?? '');
    const startDate = today(registeredAt ?? new Date());
    students.push({
      legacyId: id,
      studentNo,
      previousStudentNo,
      branchId: branch.id,
      data: {
        fullName: fullName ?? 'No name',
        phone,
        email,
        gender: ({ male: 'MALE', female: 'FEMALE', other: 'OTHER' } as Record<string, Gender>)[key(text(r.gender) ?? '')] ?? null,
        dateOfBirth: born && born < today() ? toDate(born) : null,
        nationality: text(r.nationality, 80),
        nationalId: text(r.PIDNumber, 60),
        address: text(r.address, 300),
        educationLevelId: levelId,
        educationNote: text(r.otherEducation, 200) ?? (levelId ? null : level),
        emergencyName: text(r.emergencyName, 120),
        emergencyRelation: text(r.emergencyRel ?? r.emergencyRelationship, 60),
        emergencyPhone,
        learningMode: mode.startsWith('in') ? 'IN_PERSON' : mode.startsWith('online') ? 'ONLINE' : mode.startsWith('hybrid') ? 'HYBRID' : null,
        hasExperience: experience === 'yes' ? true : experience === 'no' ? false : null,
        experienceDetails: text(r.expDetails, 1000) ?? text(r.experienceDetails, 1000),
        motivation: text(r.motivation, 1000),
        notes: notes.join('\n') || null,
        agreedAt: r.agreement && r.agreement !== 'false' ? (registeredAt ?? new Date()) : null,
        registeredAt: registeredAt ?? new Date(),
      },
      programs: wanted,
      plan: plan.startsWith('full') ? 'FULL' : plan.startsWith('install') ? 'INSTALLMENT' : 'MONTHLY',
      startDate,
      completed: Boolean(options.completedBefore && startDate < options.completedBefore),
    });
  }

  const payments: PlannedPayment[] = [];
  const known = new Map(registrations);
  const same = new Map<string, string>();
  for (const [id, p] of Object.entries(data.payments ?? {})) {
    if (!p || typeof p !== 'object' || havePayment.has(id)) continue;
    const studentKey = text(p.studentId, 100) ?? '';
    const student = known.get(studentKey);
    const amount = Number(text(p.amount)?.replace(/[,\s]/g, '') || NaN);
    const line = `${text(student?.fullName) ?? `student ${studentKey || 'unknown'}`}, ${Number.isFinite(amount) ? amount : 'no amount'} ETB, ${text(p.date) ?? 'no date'} (${id})`;
    if (!student) {
      warn('Payment of a student who is not in the file, NOT imported', line);
      continue;
    }
    const status = text(p.status) ?? 'Paid';
    if (key(status) !== 'paid') {
      warn('Payment not marked as paid, NOT imported', `${line}, ${status}`);
      continue;
    }
    const amountMinor = Math.round(amount * 100);
    if (!Number.isFinite(amount) || amountMinor <= 0 || amountMinor > 2_000_000_000) {
      warn('Payment without a correct amount, NOT imported', line);
      continue;
    }
    const typeName = rename('types', text(p.type) ?? 'Monthly') ?? '';
    const methodName = rename('methods', text(p.method) ?? 'Other') ?? '';
    const type = types.find((t) => key(t.name) === key(typeName));
    const method = methods.find((m) => key(m.name) === key(methodName));
    if (!type) block(`Unknown payment type "${typeName}"`);
    if (!method) block(`Unknown payment method "${methodName}"`);
    if (!type || !method) continue;
    let paidOn = day(p.date) ?? day(p.timestamp);
    if (!paidOn || paidOn > today()) {
      warn('Payment date missing or in the future, the day it was entered is used', line);
      const entered = day(p.timestamp);
      paidOn = entered && entered <= today() ? entered : today();
    }
    if (type.purpose === 'PROGRAM_FEE') {
      const count = programCount.get(studentKey) ?? 0;
      if (count > 1) warn('Student with several courses, the payment is counted for the first one', line);
      if (count === 0) warn('Fee of a student without a program, saved without one', line);
    }
    const forMonth = monthNear(text(p.month), paidOn);
    const twin = [studentKey, amountMinor, paidOn, type.id, forMonth].join('|');
    if (same.has(twin)) warn('Possible double payment, both are imported', `${line} and ${same.get(twin)}`);
    else same.set(twin, id);
    payments.push({ legacyId: id, studentKey, typeId: type.id, methodId: method.id, linked: type.purpose !== 'OTHER', amountMinor, paidOn, forMonth, reference: text(p.reference, 100), notes: text(p.notes, 500), createdAt: moment(p.timestamp) ?? toDate(paidOn) });
  }
  // Receipt numbers follow the dates.
  payments.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.createdAt.getTime() - b.createdAt.getTime() || a.legacyId.localeCompare(b.legacyId));

  return {
    students,
    payments,
    existingStudents: registrations.filter(([id]) => haveStudent.has(id)).length,
    existingPayments: Object.keys(data.payments ?? {}).filter((id) => havePayment.has(id)).length,
    totalMinor: payments.reduce((n, p) => n + p.amountMinor, 0),
    newPrograms: [...newPrograms.values()],
    blockers: [...blocked].map(([message, n]) => (n > 1 ? `${message} (${n} records)` : message)),
    warnings,
  };
}

/** Saves a plan. Each student is saved completely or not at all, so an interrupted import is simply repeated. */
export async function applyImport(plan: ImportPlan, progress: (line: string) => void = () => undefined) {
  if (plan.blockers.length) throw new Error('Solve the problems in the report first');
  if (plan.newPrograms.length) await db.trainingProgram.createMany({ data: plan.newPrograms.map((name) => ({ name, feeMinor: 0, monthlyFeeMinor: 0, registrationFeeMinor: 0, durationMonths: 1, isActive: false, selfRegistration: false })) });
  const programs = new Map((await db.trainingProgram.findMany({ select: { id: true, name: true } })).map((p) => [p.name, p.id]));

  const save = async (list: PlannedStudent[]) => {
    for (const [i, s] of list.entries()) {
      await db.$transaction(
        async (tx) => {
          const student = await tx.student.create({ data: { ...s.data, branchId: s.branchId, legacyId: s.legacyId, source: 'IMPORT', previousStudentNo: s.previousStudentNo, studentNo: s.studentNo ?? (await nextStudentNumber(tx, s.branchId)) } });
          const start = toDate(s.startDate);
          if (s.programs.length)
            await tx.programRegistration.createMany({
              // A millisecond apart, so the first program of the old list stays the first one.
              data: s.programs.map((name, n) => ({ studentId: student.id, programId: programs.get(name)!, plan: s.plan, startDate: start, status: s.completed ? ('COMPLETED' as const) : ('ACTIVE' as const), completedAt: s.completed ? start : null, source: 'IMPORT' as const, createdAt: new Date(s.data.registeredAt.getTime() + n) })),
            });
          await audit({ action: 'student.import', entityType: 'Student', entityId: student.id, metadata: { studentNo: student.studentNo } }, tx);
        },
        { timeout: 30_000 },
      );
      if ((i + 1) % 100 === 0) progress(`${i + 1} of ${list.length} students`);
    }
  };
  // Students who keep their number come first; new numbers then continue above the highest old one.
  const numbered = plan.students.filter((s) => s.studentNo);
  await save(numbered);
  const highest = new Map<string, number>();
  for (const s of numbered) {
    const n = Number(/-(\d{1,7})$/.exec(s.studentNo!)?.[1] ?? 0);
    highest.set(s.branchId, Math.max(highest.get(s.branchId) ?? 0, n));
  }
  for (const [id, n] of highest) await db.branch.updateMany({ where: { id, lastStudentNumber: { lt: n } }, data: { lastStudentNumber: n } });
  await save(plan.students.filter((s) => !s.studentNo));

  const keys = [...new Set(plan.payments.map((p) => p.studentKey))];
  const owners = new Map<string, { id: string; branchId: string; registrationId: string | null }>();
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await db.student.findMany({ where: { legacyId: { in: keys.slice(i, i + 500) } }, select: { id: true, legacyId: true, branchId: true, registrations: { select: { id: true }, orderBy: { createdAt: 'asc' }, take: 1 } } });
    for (const r of rows) owners.set(r.legacyId!, { id: r.id, branchId: r.branchId, registrationId: r.registrations[0]?.id ?? null });
  }
  for (let i = 0; i < plan.payments.length; i += 500) {
    const rows = plan.payments.slice(i, i + 500).map(({ studentKey, linked, paidOn, ...p }) => {
      const o = owners.get(studentKey)!;
      return { ...p, paidOn: toDate(paidOn), studentId: o.id, branchId: o.branchId, registrationId: linked ? o.registrationId : null };
    });
    await db.studentPayment.createMany({ data: rows, skipDuplicates: true });
    progress(`${Math.min(i + 500, plan.payments.length)} of ${plan.payments.length} payments`);
  }
  // All imported registrations, not only new ones: a repeated run also completes an interrupted one.
  const touched = await db.programRegistration.findMany({ where: { payments: { some: { legacyId: { not: null } } } }, select: { id: true } });
  for (const r of touched) await db.$transaction((tx) => refreshBilling(tx, r.id));
}
