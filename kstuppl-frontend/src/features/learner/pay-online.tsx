'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/form';
import { birr, birrInput, BirrField, parseBirr } from '@/features/office/shared';
import type { Registration } from '@/features/office/types';
import { api, errorMessage } from '@/lib/api/client';
import type { PublicSettings } from '@/lib/api/types';

/** Smallest part payment, as on the server (unless less is owed). */
const MIN_MINOR = 10_00;

export const usePaymentsAvailable = () => {
  const q = useQuery({ queryKey: ['settings', 'public'], queryFn: () => api.get<PublicSettings>('settings/public'), staleTime: 10 * 60_000 });
  return Boolean(q.data?.paymentsAvailable);
};

/** Whether the student can pay this program online now. */
export const canPayOnline = (r: Registration) => (r.status === 'ACTIVE' || r.status === 'ON_BREAK') && (r.balanceMinor ?? 0) > 0;

/**
 * "Pay online" for one training program: choose the amount (what is due now is filled in), then
 * Chapa's hosted page. The receipt is made by the server once Chapa confirms the payment.
 */
export function PayOnline({ registration: r }: { registration: Registration }) {
  const t = useTranslations('training');
  const [open, setOpen] = useState(false);
  const balance = r.balanceMinor ?? 0;
  const due = r.dueMinor && r.dueMinor > 0 ? Math.min(r.dueMinor, balance) : balance;
  const min = Math.min(MIN_MINOR, balance);
  const [amount, setAmount] = useState(() => birrInput(due));
  const amountMinor = parseBirr(amount);
  const valid = amountMinor !== null && amountMinor >= min && amountMinor <= balance;
  const start = useMutation({
    mutationFn: () => api.post<{ orderId: string; checkoutUrl: string }>(`me/student/programs/${r.id}/pay`, { amountMinor }),
    // Chapa's own page takes over; the button keeps spinning until it opens.
    onSuccess: ({ checkoutUrl }) => window.location.assign(checkoutUrl),
  });
  const choices = [
    ...(due < balance ? [{ label: t('payDue'), value: due }] : []),
    { label: t('payFull'), value: balance },
  ];

  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setAmount(birrInput(due));
          start.reset();
          setOpen(true);
        }}
      >
        <CreditCard /> {t('payOnline')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => !start.isPending && setOpen(next)}
        size="sm"
        title={t('payTitle', { program: r.program.name })}
        description={t('payLead')}
        footer={
          <>
            <Button variant="ghost" disabled={start.isPending} onClick={() => setOpen(false)}>
              {t('payCancel')}
            </Button>
            <Button type="submit" form={`pay-${r.id}`} loading={start.isPending || start.isSuccess} disabled={!valid}>
              {valid ? t('payButton', { amount: birr(amountMinor) }) : t('payOnline')}
            </Button>
          </>
        }
      >
        <form
          id={`pay-${r.id}`}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !start.isPending) start.mutate();
          }}
        >
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => setAmount(birrInput(c.value))}
                aria-pressed={amountMinor === c.value}
                className="rounded-[4px] border border-line px-3 py-2 text-left text-[14px] hover:border-jade aria-pressed:border-jade aria-pressed:bg-jade/10"
              >
                <span className="block text-muted">{c.label}</span>
                <span className="font-semibold tabular-nums">{birr(c.value)}</span>
              </button>
            ))}
          </div>
          <BirrField
            label={t('payAmount')}
            value={amount}
            onChange={setAmount}
            error={amount.trim() && !valid ? t('payRange', { min: birr(min), max: birr(balance) }) : undefined}
            hint={t('payHint', { min: birr(min), max: birr(balance) })}
          />
          <FormError message={start.error ? errorMessage(start.error) : null} />
        </form>
      </Dialog>
    </>
  );
}
