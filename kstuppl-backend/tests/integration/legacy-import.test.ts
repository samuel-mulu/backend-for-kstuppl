import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../../src/config/db.js';
import { smsOutbox } from '../../src/integrations/sms.js';
import { applyImport, monthNear, planImport, type LegacyExport } from '../../src/modules/students/legacy-import.js';
import { studentSearch } from '../../src/modules/students/student-query.js';

/** Invented records in the shape the old pages saved. */
const data: LegacyExport = {
  registrations: {
    a1: { fullName: 'Letay Hagos', idNumber: 'PTIH-SH-000120', phone: '0911000101', email: 'Letay@Example.test', gender: 'Female', dob: '2004-05-06', educationLevel: 'Degree', branch: 'SH', courses: ['Software Development'], learningMode: 'In-Person (Shire Center)', paymentPlan: 'Monthly Payment', experience: 'No', agreement: 'on', emergencyRelationship: 'Mother', timestamp: '2025-10-03T08:00:00.000Z' },
    a2: { fullName: 'Kibrom Alem', idNumber: 'PTIH-SH-000120', phone: 911000102, courses: 'Software Development, Digital Marketing', agreement: true, timestamp: '2025-11-03T08:00:00.000Z' },
    a3: { fullName: 'Rahel Gebre', phone: 'call mother', branch: 'MK', courses: ['Digital Marketing'], timestamp: '2025-12-01T08:00:00.000Z' },
  },
  payments: {
    p1: { studentId: 'a1', amount: 1500, type: 'Monthly', month: 'October', method: 'Cash', date: '2025-10-03', status: 'Paid', timestamp: '2025-10-03T08:10:00.000Z' },
    p2: { studentId: 'a1', amount: '1,500', type: 'Monthly', month: 'December', method: 'Telebirr', date: '2026-01-04', status: 'Paid', timestamp: '2026-01-04T08:10:00.000Z' },
    p3: { studentId: 'a1', amount: 300, type: 'Certificate', method: 'Cash', date: '2026-01-05', status: 'Paid' },
    p4: { studentId: 'a2', amount: 2000, type: 'Premium', method: 'Bank Transfer', date: '2025-11-03', status: 'Paid' },
    p5: { studentId: 'a2', amount: 900, type: 'Monthly', method: 'Cash', date: '2025-12-03', status: 'Pending' },
    p6: { studentId: 'gone', amount: 100, type: 'Monthly', method: 'Cash', date: '2025-12-03', status: 'Paid' },
  },
};
const options = { map: { courses: { 'Software Development': 'Legacy Software' } }, createPrograms: true };
const counts = () => Promise.all([db.student.count(), db.studentPayment.count(), db.programRegistration.count(), db.trainingProgram.count()]);

afterAll(() => db.$disconnect());

describe('import from the previous system', () => {
  it('finds the year of a month name', () => {
    expect(monthNear('December', '2026-01-04')).toBe('2025-12');
    expect(monthNear('January', '2025-12-28')).toBe('2026-01');
    expect(monthNear('October', '2025-10-03')).toBe('2025-10');
    expect(monthNear(null, '2025-10-03')).toBeNull();
  });

  it('refuses to save while courses are unknown, and a preview changes nothing', async () => {
    const before = await counts();
    const plan = await planImport(data);
    expect(plan.blockers.join()).toContain('Unknown course "Software Development"');
    await expect(applyImport(plan)).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });

  it('keeps old ID numbers, reports problems and imports only money that was received', async () => {
    const plan = await planImport(data, options);
    expect(plan.blockers).toEqual([]);
    expect([...plan.newPrograms].sort()).toEqual(['Digital Marketing', 'Legacy Software']);
    const kinds = Object.keys(plan.warnings).join('\n');
    for (const kind of ['used twice', 'Phone number missing', 'not in the file', 'not marked as paid', 'several courses', 'No ID number']) expect(kinds).toContain(kind);
    smsOutbox.length = 0;
    await applyImport(plan);
    expect(smsOutbox).toHaveLength(0);

    const a1 = await db.student.findUniqueOrThrow({ where: { legacyId: 'a1' }, include: { registrations: true, payments: { orderBy: { paidOn: 'asc' } }, educationLevel: true } });
    expect(a1).toMatchObject({ studentNo: 'SH-120', previousStudentNo: 'PTIH-SH-000120', phone: '251911000101', email: 'letay@example.test', gender: 'FEMALE', learningMode: 'IN_PERSON', source: 'IMPORT', emergencyRelation: 'Mother' });
    expect(a1.educationLevel?.name).toBe("Bachelor's degree");
    // The old long ID still finds the student.
    expect((await db.student.findFirstOrThrow({ where: studentSearch('ptih-sh-000120') })).id).toBe(a1.id);
    expect(a1.registrations[0]).toMatchObject({ status: 'ACTIVE', totalFeeMinor: null, paidMinor: 300_000, balanceMinor: null, nextDueOn: null });
    expect(a1.payments.map((p) => [p.amountMinor, p.forMonth])).toEqual([[150_000, '2025-10'], [150_000, '2025-12'], [30_000, null]]);

    const a2 = await db.student.findUniqueOrThrow({ where: { legacyId: 'a2' }, include: { registrations: { orderBy: { createdAt: 'asc' }, include: { program: true } }, payments: true, branch: true } });
    expect(a2.branch.code).toBe('SH');
    expect(a2.studentNo).toMatch(/^SH-\d+$/);
    expect(Number(a2.studentNo.slice(3))).toBeGreaterThan(120);
    expect(a2.previousStudentNo).toBeNull();
    expect(a2.notes).toContain('PTIH-SH-000120');
    expect(a2.payments).toHaveLength(1);
    expect(a2.registrations.map((r) => [r.program.name, r.paidMinor])).toEqual([['Legacy Software', 200_000], ['Digital Marketing', 0]]);
    expect(await db.student.findUniqueOrThrow({ where: { legacyId: 'a3' } })).toMatchObject({ phone: null, notes: 'Phone in the old system: call mother' });
  });

  it('changes nothing when it runs again', async () => {
    const before = await counts();
    const plan = await planImport(data, options);
    expect(plan).toMatchObject({ students: [], payments: [], existingStudents: 3, existingPayments: 4, newPrograms: [] });
    await applyImport(plan);
    expect(await counts()).toEqual(before);
    expect((await db.programRegistration.findFirstOrThrow({ where: { student: { legacyId: 'a1' } } })).paidMinor).toBe(300_000);
  });
});
