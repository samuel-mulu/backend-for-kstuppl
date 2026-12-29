'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { contactOf, formatDateTime, money } from '@/lib/utils/format';

interface OrderDetail {
  id: string;
  status: string;
  totalMinor: number;
  currency: string;
  createdAt: string;
  paidAt: string | null;
  user: { id: string; name: string; email: string };
  items: { id: string; title: string; priceMinor: number; course: { id: string; title: string; slug: string } }[];
  registration: { program: { name: string }; student: { id: string; studentNo: string } } | null;
  receipt: { id: string; receiptNo: string } | null;
  enrollments: { id: string; status: string; revokedReason: string | null }[];
  payments: {
    id: string;
    provider: string;
    txRef: string;
    providerReference: string | null;
    status: string;
    amountMinor: number;
    method: string | null;
    failureReason: string | null;
    verifiedAt: string | null;
    createdAt: string;
    events: { id: string; source: string; signatureValid: boolean; createdAt: string }[];
    refunds: { id: string; amountMinor: number; reason: string; status: string; decisionNote: string | null; failureReason: string | null; createdAt: string; processedAt: string | null; requestedBy: { name: string }; processedBy: { name: string } | null }[];
  }[];
}

export default function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin-order', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<OrderDetail>(`admin/orders/${id}`) });
  const [refunding, setRefunding] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['admin-orders'] });
    void qc.invalidateQueries({ queryKey: ['admin-refunds'] });
  };
  const reconcile = useMutation({
    mutationFn: (paymentId: string) => api.post<{ status: string }>(`admin/payments/${paymentId}/reconcile`),
    onSuccess: () => {
      refresh();
      toast.success('Re-verified with Chapa');
    },
    onError: (e) => toast.error('Verification failed', errorMessage(e)),
  });
  const refund = useMutation({
    mutationFn: (reason: string) => api.post(`admin/orders/${id}/refund`, { reason }),
    onSuccess: () => {
      setRefunding(false);
      refresh();
      toast.success('Refund submitted to Chapa');
    },
    onError: (e) => toast.error('Refund failed', errorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const o = q.data;
  const canRefund = hasPermission(me, 'finance.refund') && o.status === 'PAID' && !o.registration;

  return (
    <>
      <Link href="/admin/orders" className="mb-4 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Orders
      </Link>
      <PageHeader
        eyebrow={`Order ${o.id.slice(0, 8)}`}
        title={money(o.totalMinor)}
        description={
          <>
            <Link href={`/admin/users/${o.user.id}`} className="text-jade hover:underline">
              {o.user.name}
            </Link>{' '}
            · {contactOf(o.user)} · created {formatDateTime(o.createdAt)}
            {o.paidAt && ` · paid ${formatDateTime(o.paidAt)}`}
          </>
        }
        actions={
          <>
            <StatusBadge status={o.status} />
            {canRefund && (
              <Button size="sm" variant="danger-outline" onClick={() => setRefunding(true)}>
                Refund order
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {o.payments.map((p) => (
            <Card key={p.id}>
              <CardHeader
                title={`${p.provider} payment`}
                description={<span className="font-mono text-[12px]">{p.txRef}</span>}
                action={
                  <div className="flex items-center gap-2">
                    <StatusBadge status={p.status} />
                    <Button size="sm" variant="ghost" loading={reconcile.isPending && reconcile.variables === p.id} onClick={() => reconcile.mutate(p.id)}>
                      <RefreshCw /> Re-verify
                    </Button>
                  </div>
                }
              />
              <dl className="grid gap-x-6 gap-y-2 p-5 text-[14px] sm:grid-cols-2">
                <Row k="Amount" v={money(p.amountMinor)} />
                <Row k="Method" v={p.method ?? '—'} />
                <Row k="Provider reference" v={p.providerReference ?? '—'} />
                <Row k="Verified" v={p.verifiedAt ? formatDateTime(p.verifiedAt) : 'Not yet'} />
                {p.failureReason && <Row k="Failure" v={p.failureReason} />}
              </dl>
              {p.events.length > 0 && (
                <div className="border-t border-line px-5 py-4">
                  <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Provider events</h3>
                  <ul className="space-y-1 text-[13px]">
                    {p.events.map((e) => (
                      <li key={e.id} className="flex flex-wrap gap-2">
                        <span className="text-muted">{formatDateTime(e.createdAt)}</span>
                        <span>{e.source}</span>
                        <Badge tone={e.signatureValid ? 'success' : 'danger'}>{e.signatureValid ? 'Signature valid' : 'Signature invalid'}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {p.refunds.map((r) => (
                <div key={r.id} className="border-t border-line px-5 py-4 text-[14px]">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold">Refund of {money(r.amountMinor)}</p>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="mt-1 text-muted">
                    Requested by {r.requestedBy.name} on {formatDateTime(r.createdAt)}: “{r.reason}”
                  </p>
                  {r.processedBy && (
                    <p className="text-muted">
                      Decided by {r.processedBy.name}
                      {r.processedAt && ` on ${formatDateTime(r.processedAt)}`}
                      {r.decisionNote && `: ${r.decisionNote}`}
                    </p>
                  )}
                  {r.failureReason && <p className="text-danger">{r.failureReason}</p>}
                </div>
              ))}
            </Card>
          ))}
          {!o.payments.length && <p className="text-[14px] text-muted">No payment was started for this order.</p>}
        </div>
        {o.registration ? (
          <Card className="self-start">
            <CardHeader title="Training fee" />
            <div className="space-y-2 px-5 py-4 text-[14px]">
              <p className="font-semibold">{o.registration.program.name}</p>
              <p className="text-muted">
                Student ID <span className="font-mono text-ink">{o.registration.student.studentNo}</span>
              </p>
              <p className="text-muted">{o.receipt ? `Office receipt ${o.receipt.receiptNo}` : 'No receipt yet: one is made when Chapa confirms the payment.'}</p>
              <p className="text-[13px] text-muted">Refunds of training fees: void the receipt on Student payments, then refund it in the Chapa dashboard.</p>
            </div>
          </Card>
        ) : (
        <Card className="self-start">
          <CardHeader title="Items" />
          <ul className="divide-y divide-line text-[14px]">
            {o.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 px-5 py-3">
                <Link href={`/admin/courses/${i.course.id}`} className="hover:text-jade">
                  {i.title}
                </Link>
                <span className="tabular-nums">{money(i.priceMinor)}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            Access: {o.enrollments.length ? o.enrollments.map((e) => e.status.toLowerCase()).join(', ') : 'not granted'}
          </p>
        </Card>
        )}
      </div>

      <ConfirmDialog
        open={refunding}
        onOpenChange={setRefunding}
        title="Refund this order through Chapa?"
        description={`${money(o.totalMinor)} is returned to the buyer and their course access is revoked when the refund succeeds.`}
        confirmLabel="Refund"
        tone="danger"
        reason={{ label: 'Reason', required: true, minLength: 5 }}
        loading={refund.isPending}
        onConfirm={(reason) => refund.mutate(reason)}
      />
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 sm:block">
      <dt className="text-muted">{k}</dt>
      <dd className="break-all">{v}</dd>
    </div>
  );
}
