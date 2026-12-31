import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, today } from '../../src/common/dates.js';
import { canReceiveSms, normalizePhone } from '../../src/common/phone.js';
import { buildSchedule, computeBilling, paymentState, type BillingInput } from '../../src/modules/students/billing.js';
import { planTerms } from '../../src/modules/students/registrations.service.js';
import { shortStudentNumber, studentNumber } from '../../src/modules/students/student-records.js';
import { reminderStage } from '../../src/modules/sms/reminders.js';
import { DEFAULT_SMS_TEMPLATES, fillText, unknownPlaceholders, type TemplateKind } from '../../src/modules/sms/sms-text.js';

describe('student IDs', () => {
  it('are short: branch code and a plain number', () => {
    expect(studentNumber('SH', 125)).toBe('SH-125');
    expect(shortStudentNumber('PTIH-SH-000125')).toBe('SH-125');
    expect(shortStudentNumber('ptih-aa-000003')).toBe('AA-3');
    expect(shortStudentNumber('SH-0007')).toBe('SH-7');
    expect(shortStudentNumber('PTIH-AA-000000')).toBe('AA-0');
    expect(shortStudentNumber('12345')).toBeNull();
    expect(shortStudentNumber('OLD/77')).toBeNull();
  });
});

describe('office dates', () => {
  it('uses the calendar day in Ethiopia', () => {
    expect(today(new Date('2026-01-01T20:59:00Z'))).toBe('2026-01-01');
    expect(today(new Date('2026-01-01T21:00:00Z'))).toBe('2026-01-02');
  });
  it('adds months without skipping short ones', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
  });
});

describe('phone numbers', () => {
  it('stores every usual spelling the same way', () => {
    for (const p of ['0911223344', '911223344', '+251 911 223 344', '251911223344', '00251911223344', '0911-22-33-44']) expect(normalizePhone(p), p).toBe('251911223344');
    expect(normalizePhone('+1 202 555 0143')).toBe('12025550143');
    for (const p of ['', '12345', '09112233', '09112233445', 'abc0911223344', '+251 911 22']) expect(normalizePhone(p), p).toBeNull();
  });
  it('knows which numbers get SMS', () => {
    expect(canReceiveSms('251911223344')).toBe(true);
    expect(canReceiveSms('251711223344')).toBe(true);
    expect(canReceiveSms('251344401234')).toBe(false); // landline
    expect(canReceiveSms('12025550143')).toBe(false);
    expect(canReceiveSms(null)).toBe(false);
  });
});

describe('payment schedule', () => {
  const base: BillingInput = { status: 'ACTIVE', totalFeeMinor: 300_000, installmentCount: 3, startDate: '2026-01-31', paidMinor: 0, breaks: [] };
  it('splits the fee by month and keeps month ends', () => {
    expect(buildSchedule(base).map((i) => [i.dueOn, i.amountMinor])).toEqual([['2026-01-31', 100_000], ['2026-02-28', 100_000], ['2026-03-31', 100_000]]);
    const uneven = buildSchedule({ ...base, totalFeeMinor: 100_000 });
    expect(uneven.map((i) => i.amountMinor)).toEqual([33_333, 33_333, 33_334]);
    expect(uneven.reduce((s, i) => s + i.amountMinor, 0)).toBe(100_000);
  });
  it('covers the oldest installment first for partial and advance payments', () => {
    expect(computeBilling({ ...base, paidMinor: 50_000 })).toEqual({ balanceMinor: 250_000, nextDueOn: '2026-01-31' });
    expect(computeBilling({ ...base, paidMinor: 100_000 })).toEqual({ balanceMinor: 200_000, nextDueOn: '2026-02-28' });
    expect(computeBilling({ ...base, paidMinor: 250_000 })).toEqual({ balanceMinor: 50_000, nextDueOn: '2026-03-31' });
    expect(computeBilling({ ...base, paidMinor: 300_000 })).toEqual({ balanceMinor: 0, nextDueOn: null });
  });
  it('has no due date while waiting, cancelled or without a fee', () => {
    expect(computeBilling({ ...base, status: 'PENDING' }).nextDueOn).toBeNull();
    expect(computeBilling({ ...base, status: 'CANCELLED' }).nextDueOn).toBeNull();
    expect(computeBilling({ ...base, totalFeeMinor: null })).toEqual({ balanceMinor: null, nextDueOn: null });
  });
  it('moves later installments by the length of a break and keeps earlier debts', () => {
    const afterBreak = { ...base, startDate: '2026-01-10', breaks: [{ startedOn: '2026-02-01', endedOn: '2026-02-15' }] };
    expect(buildSchedule(afterBreak).map((i) => i.dueOn)).toEqual(['2026-01-10', '2026-02-24', '2026-03-24']);
    const onBreak = { ...base, startDate: '2026-01-10', status: 'ON_BREAK' as const, breaks: [{ startedOn: '2026-02-01', endedOn: null }] };
    expect(computeBilling(onBreak).nextDueOn).toBe('2026-01-10');
    expect(computeBilling({ ...onBreak, paidMinor: 100_000 }).nextDueOn).toBeNull();
  });
  it('shows the most urgent payment status', () => {
    const r = (nextDueOn: string | null, balanceMinor: number | null = 1, status: BillingInput['status'] = 'ACTIVE') => ({ status, totalFeeMinor: balanceMinor === null ? null : 1, balanceMinor, nextDueOn: nextDueOn ? new Date(`${nextDueOn}T00:00:00Z`) : null });
    const now = '2026-05-10';
    expect(paymentState([], now)).toBe('NONE');
    expect(paymentState([r('2026-01-01', 1, 'CANCELLED')], now)).toBe('NONE');
    expect(paymentState([r('2026-05-09'), r(null, 0)], now)).toBe('OVERDUE');
    expect(paymentState([r('2026-05-10')], now)).toBe('DUE_SOON');
    expect(paymentState([r('2026-05-15')], now)).toBe('DUE_SOON');
    expect(paymentState([r('2026-05-16')], now)).toBe('ON_SCHEDULE');
    expect(paymentState([r(null, null)], now)).toBe('FEE_NOT_SET');
    expect(paymentState([r(null, 0)], now)).toBe('PAID');
  });
  it('prices each plan from the program', () => {
    const program = { name: 'Web', feeMinor: 1_000_000, monthlyFeeMinor: 400_000, durationMonths: 3 };
    expect(planTerms(program, 'FULL')).toEqual({ offered: true, totalFeeMinor: 1_000_000, installmentCount: 1 });
    expect(planTerms(program, 'MONTHLY')).toEqual({ offered: true, totalFeeMinor: 1_200_000, installmentCount: 3 });
    expect(planTerms(program, 'INSTALLMENT', 2)).toEqual({ offered: true, totalFeeMinor: 1_000_000, installmentCount: 2 });
    expect(planTerms({ ...program, monthlyFeeMinor: 0 }, 'MONTHLY').offered).toBe(false);
    expect(planTerms({ ...program, feeMinor: 0 }, 'FULL').offered).toBe(false);
  });
});

describe('SMS texts', () => {
  it('reminds once before the date and weekly after it, three times at most', () => {
    const stage = (now: string) => reminderStage('2026-05-10', now)?.stage ?? null;
    expect(stage('2026-05-04')).toBeNull();
    expect(stage('2026-05-05')).toBe('soon');
    expect(stage('2026-05-10')).toBe('soon');
    expect(stage('2026-05-11')).toBe('late1');
    expect(stage('2026-05-17')).toBe('late1');
    expect(stage('2026-05-18')).toBe('late2');
    expect(stage('2026-05-31')).toBe('late3');
    expect(stage('2026-06-01')).toBeNull();
  });
  it('fills known words and the default texts use only those', () => {
    expect(fillText('Dear {name}, {missing} ok', { name: 'Abebe' })).toBe('Dear Abebe, ok');
    for (const [kind, body] of Object.entries(DEFAULT_SMS_TEMPLATES)) expect(unknownPlaceholders(kind as TemplateKind, body), kind).toEqual([]);
    expect(unknownPlaceholders('MANUAL', 'Hi {name} {password}')).toEqual(['password']);
  });
});
