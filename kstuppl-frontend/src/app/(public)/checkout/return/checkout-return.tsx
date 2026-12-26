'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState, Spinner } from '@/components/ui/display';
import { api, errorMessage } from '@/lib/api/client';
import { ReceiptButton } from '@/features/office/shared';
import type { Order } from '@/lib/api/types';
import { money } from '@/lib/utils/format';

/**
 * Landing page after Chapa's hosted checkout. The page never trusts the redirect itself: it asks
 * the API, which verifies the transaction with Chapa before granting access.
 */
export function CheckoutReturn() {
  const orderId = useSearchParams().get('order') ?? '';
  const qc = useQueryClient();
  const [checks, setChecks] = useState(0);
  const q = useQuery({
    queryKey: ['order-verify', orderId, checks],
    queryFn: () => api.post<Order>(`me/orders/${orderId}/verify`),
    enabled: Boolean(orderId),
    staleTime: Infinity,
    retry: false,
  });
  const status = q.data?.status;

  // Payments can take a few seconds to settle: re-check a limited number of times.
  useEffect(() => {
    if (status !== 'PENDING' || checks >= 4) return;
    const t = setTimeout(() => setChecks((c) => c + 1), 4000 * (checks + 1));
    return () => clearTimeout(t);
  }, [status, checks]);
  useEffect(() => {
    if (status === 'PAID') {
      void qc.invalidateQueries({ queryKey: ['enrollments'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['my-training'] });
    }
  }, [status, qc]);

  if (!orderId) return <ErrorState title="No order to check" message="Open Orders & payments to see your purchases." />;
  if (q.isLoading) {
    return (
      <div className="border border-line bg-white p-8 text-center">
        <Spinner />
        <p className="mt-3 text-[16px]">Confirming your payment with Chapa…</p>
      </div>
    );
  }
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => setChecks((c) => c + 1)} />;
  const order = q.data!;
  const course = order.items[0]?.course;
  const fee = order.registration;

  return (
    <div className="border border-line bg-white p-8">
      {order.status === 'PAID' && fee ? (
        <>
          <CheckCircle2 className="size-10 text-success" aria-hidden />
          <h1 className="mt-4 text-[28px] font-extrabold">Payment confirmed</h1>
          <p className="mt-2 text-[16px] text-muted">
            Thank you. {money(order.totalMinor)} was received for <strong className="text-ink">{fee.program.name}</strong>
            {order.receipt ? <> with receipt {order.receipt.receiptNo}</> : null}.
            {fee.balanceMinor !== null && <> {fee.balanceMinor > 0 ? `Remaining balance: ${money(fee.balanceMinor)}.` : 'This program is now fully paid.'}</>}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/learning/programs">Back to my training</Link>
            </Button>
            {order.receipt && (
              <ReceiptButton id={order.receipt.id} own size="lg">
                Download receipt
              </ReceiptButton>
            )}
          </div>
        </>
      ) : order.status === 'PAID' ? (
        <>
          <CheckCircle2 className="size-10 text-success" aria-hidden />
          <h1 className="mt-4 text-[28px] font-extrabold">Payment confirmed</h1>
          <p className="mt-2 text-[16px] text-muted">
            Thank you. {money(order.totalMinor)} was received and <strong className="text-ink">{course?.title}</strong> is now in your courses.
          </p>
          {course && (
            <Button asChild size="lg" className="mt-6">
              <Link href={`/learn/${course.slug}`}>Start learning</Link>
            </Button>
          )}
        </>
      ) : order.status === 'PENDING' ? (
        <>
          <Clock className="size-10 text-warning" aria-hidden />
          <h1 className="mt-4 text-[28px] font-extrabold">Waiting for confirmation</h1>
          <p className="mt-2 text-[16px] text-muted">Chapa has not confirmed this payment yet. If you completed the payment, it usually confirms within a few minutes. You will not be charged twice.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={() => setChecks((c) => c + 1)} loading={q.isFetching}>
              Check again
            </Button>
            <Button asChild variant="secondary">
              <Link href="/learning/orders">Orders &amp; payments</Link>
            </Button>
          </div>
        </>
      ) : (
        <>
          <XCircle className="size-10 text-danger" aria-hidden />
          <h1 className="mt-4 text-[28px] font-extrabold">The payment was not completed</h1>
          <p className="mt-2 text-[16px] text-muted">
            {order.payments[0]?.failureReason ?? 'No money was taken for this order.'} You can try again from {fee ? 'My training' : 'the course page'}.
          </p>
          {fee && (
            <Button asChild className="mt-6">
              <Link href="/learning/programs">Back to my training</Link>
            </Button>
          )}
          {course && (
            <Button asChild className="mt-6">
              <Link href={`/courses/${course.slug}`}>Back to the course</Link>
            </Button>
          )}
        </>
      )}
    </div>
  );
}
