'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/display';
import { useToast } from '@/components/ui/toast';
import { ReceiptButton } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import type { Order } from '@/lib/api/types';
import { formatDateTime, money } from '@/lib/utils/format';

export function OrderCard({ order, refundDays }: { order: Order; refundDays: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [refundOpen, setRefundOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const payment = order.payments[0];
  const refund = order.payments.flatMap((p) => p.refunds)[0];
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['orders'] });
    void qc.invalidateQueries({ queryKey: ['enrollments'] });
    void qc.invalidateQueries({ queryKey: ['my-training'] });
  };
  const verify = useMutation({
    mutationFn: () => api.post<Order>(`me/orders/${order.id}/verify`),
    onSuccess: (o) => {
      refresh();
      if (o.status === 'PAID') toast.success('Payment confirmed', o.registration ? `Receipt ${o.receipt?.receiptNo ?? ''} is in My training.` : 'Your course is now open.');
      else if (o.status === 'PENDING') toast.info('Payment not confirmed yet', 'If you completed the payment, check again in a minute.');
      else toast.error('Payment was not completed');
    },
    onError: (e) => toast.error('Could not check the payment', errorMessage(e)),
  });
  const cancel = useMutation({
    mutationFn: () => api.post(`me/orders/${order.id}/cancel`),
    onSuccess: () => {
      setCancelOpen(false);
      refresh();
      toast.success('Order cancelled');
    },
    onError: (e) => toast.error('Could not cancel the order', errorMessage(e)),
  });
  const requestRefund = useMutation({
    mutationFn: (reason: string) => api.post(`me/orders/${order.id}/refund-request`, { reason }),
    onSuccess: () => {
      setRefundOpen(false);
      refresh();
      toast.success('Refund requested', 'Our team will review your request and reply by notification.');
    },
    onError: (e) => toast.error('Could not request a refund', errorMessage(e)),
  });
  const [now] = useState(() => Date.now());
  const withinWindow = order.paidAt && now - new Date(order.paidAt).getTime() < refundDays * 86400_000;

  return (
    <li className="border border-line bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <p className="font-heading text-[16px] font-bold">{order.registration ? `Training fee: ${order.registration.program.name}` : order.items.map((i) => i.title).join(', ')}</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {formatDateTime(order.createdAt)} · Reference <span className="font-mono">{payment?.txRef ?? order.id.slice(0, 8)}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="font-heading text-[18px] font-bold tabular-nums">{money(order.totalMinor)}</p>
          <StatusBadge status={order.status} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[14px]">
        <div className="text-muted">
          {order.status === 'PAID' && `Paid ${formatDateTime(order.paidAt)}${payment?.method ? ` · ${payment.method}` : ''}`}
          {order.status === 'PENDING' && 'Awaiting payment confirmation from Chapa.'}
          {order.status === 'FAILED' && (payment?.failureReason ?? 'The payment did not complete.')}
          {refund && (
            <span className="ml-2">
              · Refund <StatusBadge status={refund.status} />
              {refund.decisionNote ? ` — ${refund.decisionNote}` : ''}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {order.status === 'PAID' && order.receipt && (
            <ReceiptButton id={order.receipt.id} own>
              {order.receipt.receiptNo}
            </ReceiptButton>
          )}
          {order.status === 'PAID' && order.items[0] && (
            <Button asChild size="sm" variant="secondary">
              <Link href={`/learn/${order.items[0].course.slug}`}>Open course</Link>
            </Button>
          )}
          {order.status === 'PENDING' && (
            <>
              <Button size="sm" variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}>
                Check payment status
              </Button>
              {payment?.checkoutUrl && (
                <Button asChild size="sm">
                  <a href={payment.checkoutUrl}>Continue to payment</a>
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setCancelOpen(true)}>
                Cancel
              </Button>
            </>
          )}
          {order.status === 'PAID' && withinWindow && !refund && !order.registration && (
            <Button size="sm" variant="ghost" onClick={() => setRefundOpen(true)}>
              Request refund
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        title="Request a refund"
        description="If the refund is approved, the payment is returned through Chapa and your access to the course ends."
        confirmLabel="Request refund"
        reason={{ label: 'Why are you requesting a refund?', required: true }}
        loading={requestRefund.isPending}
        onConfirm={(reason) => requestRefund.mutate(reason)}
      />
      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Cancel this order?" description="Cancel only if you have not paid. If you already paid, check the payment status instead." confirmLabel="Cancel order" tone="danger" loading={cancel.isPending} onConfirm={() => cancel.mutate()} />
    </li>
  );
}
