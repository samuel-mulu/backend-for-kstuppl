'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { formatDate, formatDateTime, money } from '@/lib/utils/format';

type Status = '' | 'REQUESTED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'REJECTED';
interface RefundRow {
  id: string;
  amountMinor: number;
  reason: string;
  status: Exclude<Status, ''>;
  decisionNote: string | null;
  failureReason: string | null;
  createdAt: string;
  processedAt: string | null;
  requestedBy: { name: string; email: string };
  processedBy: { name: string } | null;
  payment: { txRef: string; orderId: string; order: { paidAt: string | null; items: { title: string }[] } };
}

export default function RefundsPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('REQUESTED');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<{ refund: RefundRow; decision: 'APPROVE' | 'REJECT' } | null>(null);
  const q = useQuery({ queryKey: ['admin-refunds', status, page], queryFn: () => api.page<RefundRow>('admin/refunds', { status, page, limit: 20 }) });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'APPROVE' | 'REJECT'; note: string }) => api.post(`admin/refunds/${v.id}/decision`, { decision: v.decision, note: v.note || undefined }),
    onSuccess: (_d, v) => {
      setAction(null);
      void qc.invalidateQueries({ queryKey: ['admin-refunds'] });
      void qc.invalidateQueries({ queryKey: ['admin-overview'] });
      toast.success(v.decision === 'APPROVE' ? 'Refund sent to Chapa' : 'Refund declined', v.decision === 'APPROVE' ? 'Access ends when Chapa confirms the refund.' : undefined);
    },
    onError: (e) => toast.error('Decision not completed', errorMessage(e)),
  });
  const canDecide = hasPermission(me, 'finance.refund');

  return (
    <>
      <PageHeader eyebrow="Commerce" title="Refunds" description="Approving sends the refund to Chapa. Access is revoked only after the provider confirms the refund." />
      <Segmented<Status>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: 'REQUESTED', label: 'Requested' },
          { value: 'FAILED', label: 'Failed' },
          { value: 'PROCESSING', label: 'Processing' },
          { value: 'SUCCEEDED', label: 'Refunded' },
          { value: 'REJECTED', label: 'Declined' },
          { value: '', label: 'All' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No refunds here" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Request</Th>
                <Th className="text-right">Amount</Th>
                <Th>Status</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <Link href={`/admin/orders/${r.payment.orderId}`} className="font-semibold text-ink hover:text-jade">
                      {r.payment.order.items.map((i) => i.title).join(', ')}
                    </Link>
                    <p className="text-[13px] text-muted">
                      {r.requestedBy.name} · requested {formatDateTime(r.createdAt)}
                      {r.payment.order.paidAt && ` · paid ${formatDate(r.payment.order.paidAt)}`}
                    </p>
                    <p className="mt-1 text-[13px]">“{r.reason}”</p>
                    {r.failureReason && <p className="text-[13px] text-danger">{r.failureReason}</p>}
                    {r.decisionNote && <p className="text-[13px] text-muted">Note: {r.decisionNote}</p>}
                  </Td>
                  <Td className="whitespace-nowrap text-right tabular-nums">{money(r.amountMinor)}</Td>
                  <Td>
                    <StatusBadge status={r.status} label={r.status === 'REJECTED' ? 'Declined' : r.status === 'SUCCEEDED' ? 'Refunded' : undefined} />
                  </Td>
                  <Td>
                    {canDecide && (r.status === 'REQUESTED' || r.status === 'FAILED') && (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => setAction({ refund: r, decision: 'APPROVE' })}>
                          {r.status === 'FAILED' ? 'Retry' : 'Approve'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setAction({ refund: r, decision: 'REJECT' })}>
                          Decline
                        </Button>
                      </div>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
      <ConfirmDialog
        open={Boolean(action)}
        onOpenChange={(o) => !o && setAction(null)}
        title={action?.decision === 'APPROVE' ? `Refund ${money(action.refund.amountMinor)} through Chapa?` : 'Decline this refund request?'}
        description={action?.decision === 'APPROVE' ? 'The money is returned to the buyer’s original payment method. Their course access ends once Chapa confirms the refund.' : 'The learner keeps access and is told the request was declined.'}
        confirmLabel={action?.decision === 'APPROVE' ? 'Refund' : 'Decline'}
        tone={action?.decision === 'APPROVE' ? 'danger' : 'primary'}
        reason={{ label: action?.decision === 'REJECT' ? 'Reason shared with the learner' : 'Note', required: action?.decision === 'REJECT' }}
        loading={decide.isPending}
        onConfirm={(note) => action && decide.mutate({ id: action.refund.id, decision: action.decision, note })}
      />
    </>
  );
}
