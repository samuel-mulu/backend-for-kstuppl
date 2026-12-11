'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { formatDate } from '@/lib/utils/format';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED';
interface Application {
  userId: string;
  headline: string;
  bio: string;
  expertise: string;
  website: string | null;
  status: Status;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  user: { id: string; name: string; email: string; createdAt: string };
}

export default function ApplicationsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('PENDING');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<{ app: Application; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const q = useQuery({ queryKey: ['admin-applications', status, page], queryFn: () => api.page<Application>('admin/instructor-applications', { status, page, limit: 10 }) });
  const decide = useMutation({
    mutationFn: (v: { userId: string; decision: 'APPROVED' | 'REJECTED'; note: string }) => api.post(`admin/instructor-applications/${v.userId}/decision`, { decision: v.decision, note: v.note || undefined }),
    onSuccess: (_d, v) => {
      setAction(null);
      void qc.invalidateQueries({ queryKey: ['admin-applications'] });
      void qc.invalidateQueries({ queryKey: ['admin-overview'] });
      toast.success(v.decision === 'APPROVED' ? 'Instructor approved' : 'Application declined', 'The applicant has been notified.');
    },
    onError: (e) => toast.error('Decision not saved', errorMessage(e)),
  });

  return (
    <>
      <PageHeader eyebrow="People" title="Instructor applications" description="Check each applicant’s stated qualifications before approving. Approval grants the instructor role." />
      <Segmented<Status>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: 'PENDING', label: 'Pending' },
          { value: 'APPROVED', label: 'Approved' },
          { value: 'REJECTED', label: 'Declined' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={status === 'PENDING' ? 'No applications waiting' : 'Nothing here yet'} />
      ) : (
        <>
          <ul className="space-y-4">
            {q.data.data.map((a) => (
              <li key={a.userId}>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-[18px] font-bold text-ink">{a.user.name}</h2>
                    <p className="text-[13px] text-muted">
                      {a.user.email} · applied {formatDate(a.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={a.status} label={a.status === 'REJECTED' ? 'Declined' : undefined} />
                </div>
                <p className="mt-3 font-semibold text-ink">{a.headline}</p>
                <p className="mt-1 text-[14px] text-muted">Expertise: {a.expertise}</p>
                <p className="mt-3 whitespace-pre-line text-[14px] leading-relaxed">{a.bio}</p>
                {a.website && (
                  <a href={a.website} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-block text-[14px] text-jade hover:underline">
                    {a.website}
                  </a>
                )}
                {a.reviewNote && <p className="mt-3 border-l-2 border-line-strong pl-3 text-[14px] text-muted">Note: {a.reviewNote}</p>}
                {a.status === 'PENDING' && (
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" onClick={() => setAction({ app: a, decision: 'APPROVED' })}>
                      Approve
                    </Button>
                    <Button size="sm" variant="danger-outline" onClick={() => setAction({ app: a, decision: 'REJECTED' })}>
                      Decline
                    </Button>
                  </div>
                )}
              </Card>
              </li>
            ))}
          </ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
      <ConfirmDialog
        open={Boolean(action)}
        onOpenChange={(o) => !o && setAction(null)}
        title={action?.decision === 'APPROVED' ? `Approve ${action.app.user.name}?` : `Decline ${action?.app.user.name ?? ''}?`}
        description={action?.decision === 'APPROVED' ? 'They receive the instructor role and can create courses. Every course is still reviewed before publication.' : 'They are told the application was not approved and can apply again.'}
        confirmLabel={action?.decision === 'APPROVED' ? 'Approve' : 'Decline'}
        tone={action?.decision === 'REJECTED' ? 'danger' : 'primary'}
        reason={{ label: action?.decision === 'REJECTED' ? 'Reason shared with the applicant' : 'Note to the applicant' }}
        loading={decide.isPending}
        onConfirm={(note) => action && decide.mutate({ userId: action.app.userId, decision: action.decision, note })}
      />
    </>
  );
}
