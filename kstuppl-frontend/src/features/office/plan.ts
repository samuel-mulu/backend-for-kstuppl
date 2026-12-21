import { money } from '@/lib/utils/format';
import type { Plan, ProgramOption } from './types';

/** Shows the price of a plan before saving; the API decides with the same rules (see planTerms in the backend). */
export function planTerms(p: Pick<ProgramOption, 'feeMinor' | 'monthlyFeeMinor' | 'durationMonths'>, plan: Plan, installments?: number) {
  if (plan === 'MONTHLY') {
    const count = installments ?? p.durationMonths;
    return { offered: p.monthlyFeeMinor > 0, totalMinor: p.monthlyFeeMinor * count, count };
  }
  const offered = p.feeMinor > 0 || p.monthlyFeeMinor === 0;
  if (plan === 'FULL') return { offered, totalMinor: p.feeMinor, count: 1 };
  return { offered: offered && p.feeMinor > 0, totalMinor: p.feeMinor, count: installments ?? Math.min(Math.max(p.durationMonths, 2), 3) };
}

export const offeredPlans = (p: ProgramOption) => (['MONTHLY', 'FULL', 'INSTALLMENT'] as const).filter((plan) => planTerms(p, plan).offered);

/** "3 payments of 1,000.00 ETB (3,000.00 ETB)" */
export function planText(totalMinor: number, count: number) {
  if (totalMinor === 0) return 'No fee';
  return count === 1 ? money(totalMinor) : `${count} payments of ${money(Math.floor(totalMinor / count))} (total ${money(totalMinor)})`;
}
