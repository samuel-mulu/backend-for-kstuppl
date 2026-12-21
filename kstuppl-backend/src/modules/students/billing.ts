import type { StudyStatus } from '@prisma/client';
import { lockKey, type Tx } from '../../config/db.js';
import { addDays, addMonths, daysBetween, toDate, toIso } from '../../common/dates.js';

/** A payment counts as "due soon" from this many days before its due date. */
export const DUE_SOON_DAYS = 5;

export interface Break {
  startedOn: string;
  endedOn: string | null;
}
export interface BillingInput {
  status: StudyStatus;
  totalFeeMinor: number | null;
  installmentCount: number;
  startDate: string;
  paidMinor: number;
  breaks: Break[];
}
export interface Installment {
  number: number;
  dueOn: string;
  amountMinor: number;
  /** What is still missing from this installment. */
  openMinor: number;
}

/**
 * Splits the agreed fee into equal monthly installments, the first due on the start date. Money
 * covers the oldest installment first, so partial and advance payments need no special handling.
 * A break moves every installment that falls on or after its first day by the length of the break.
 */
export function buildSchedule(r: Omit<BillingInput, 'status'>): Installment[] {
  if (r.totalFeeMinor === null || r.totalFeeMinor <= 0) return [];
  const share = Math.floor(r.totalFeeMinor / r.installmentCount);
  const breaks = r.breaks.filter((b): b is { startedOn: string; endedOn: string } => b.endedOn !== null).sort((a, b) => a.startedOn.localeCompare(b.startedOn));
  let left = r.paidMinor;
  return Array.from({ length: r.installmentCount }, (_, i) => {
    const amountMinor = i === r.installmentCount - 1 ? r.totalFeeMinor! - share * i : share;
    let dueOn = addMonths(r.startDate, i);
    for (const b of breaks) if (dueOn >= b.startedOn) dueOn = addDays(dueOn, daysBetween(b.startedOn, b.endedOn));
    const covered = Math.min(left, amountMinor);
    left -= covered;
    return { number: i + 1, dueOn, amountMinor, openMinor: amountMinor - covered };
  });
}

/** What the student still owes and when the next part is due. Nothing is due before a registration starts or after it is cancelled. */
export function computeBilling(r: BillingInput): { balanceMinor: number | null; nextDueOn: string | null } {
  if (r.totalFeeMinor === null) return { balanceMinor: null, nextDueOn: null };
  const balanceMinor = Math.max(0, r.totalFeeMinor - r.paidMinor);
  if (r.status === 'PENDING' || r.status === 'CANCELLED') return { balanceMinor, nextDueOn: null };
  const next = buildSchedule(r).find((i) => i.openMinor > 0);
  if (!next) return { balanceMinor, nextDueOn: null };
  // During a break only what was already due before it remains due.
  const running = r.breaks.find((b) => b.endedOn === null);
  if (running && next.dueOn >= running.startedOn) return { balanceMinor, nextDueOn: null };
  return { balanceMinor, nextDueOn: next.dueOn };
}

export const lockRegistration = (tx: Tx, id: string) => lockKey(tx, 'program-registration', id);

/** Recomputes the stored totals. Call inside the transaction that changed a payment, fee, date or status, holding the lock. */
export async function refreshBilling(tx: Tx, registrationId: string) {
  const r = await tx.programRegistration.findUniqueOrThrow({ where: { id: registrationId }, include: { breaks: true } });
  const paid = await tx.studentPayment.aggregate({ where: { registrationId, voidedAt: null, type: { purpose: 'PROGRAM_FEE' } }, _sum: { amountMinor: true } });
  const paidMinor = paid._sum.amountMinor ?? 0;
  const { balanceMinor, nextDueOn } = computeBilling({ ...r, startDate: toIso(r.startDate), paidMinor, breaks: r.breaks.map((b) => ({ startedOn: toIso(b.startedOn), endedOn: b.endedOn ? toIso(b.endedOn) : null })) });
  return tx.programRegistration.update({ where: { id: registrationId }, data: { paidMinor, balanceMinor, nextDueOn: nextDueOn ? toDate(nextDueOn) : null } });
}

export type PaymentState = 'OVERDUE' | 'DUE_SOON' | 'FEE_NOT_SET' | 'ON_SCHEDULE' | 'PAID' | 'NONE';

/** One payment status for a student, the most urgent of their registrations. Mirrors `paymentStateWhere`. */
export function paymentState(registrations: { status: StudyStatus; totalFeeMinor: number | null; balanceMinor: number | null; nextDueOn: Date | null }[], now: string): PaymentState {
  const open = registrations.filter((r) => r.status !== 'CANCELLED');
  if (!open.length) return 'NONE';
  const due = open.flatMap((r) => (r.nextDueOn ? [toIso(r.nextDueOn)] : []));
  if (due.some((d) => d < now)) return 'OVERDUE';
  if (due.some((d) => d <= addDays(now, DUE_SOON_DAYS))) return 'DUE_SOON';
  if (open.some((r) => r.totalFeeMinor === null)) return 'FEE_NOT_SET';
  return open.some((r) => (r.balanceMinor ?? 0) > 0) ? 'ON_SCHEDULE' : 'PAID';
}

type StoredTerms = { totalFeeMinor: number | null; installmentCount: number; startDate: Date; paidMinor: number; breaks: { startedOn: Date; endedOn: Date | null }[] };

/** The payment schedule of a stored registration. */
export const scheduleOf = (r: StoredTerms) =>
  buildSchedule({ ...r, startDate: toIso(r.startDate), breaks: r.breaks.map((b) => ({ startedOn: toIso(b.startedOn), endedOn: b.endedOn ? toIso(b.endedOn) : null })) });

/** What the student should pay now: everything already due, or the next installment when nothing is. */
export function amountDue(r: StoredTerms, now: string) {
  const unpaid = scheduleOf(r).filter((i) => i.openMinor > 0);
  const due = unpaid.filter((i) => i.dueOn <= now);
  return (due.length ? due : unpaid.slice(0, 1)).reduce((sum, i) => sum + i.openMinor, 0);
}
