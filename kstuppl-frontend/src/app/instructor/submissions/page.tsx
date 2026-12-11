'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useReviewQueue, type SubmissionStatus } from '@/features/instructor/queries';
import { errorMessage } from '@/lib/api/client';
import { formatDateTime, relativeTime } from '@/lib/utils/format';

const STATUS_LABEL: Record<SubmissionStatus, string> = { SUBMITTED: 'Awaiting review', REVISION_REQUESTED: 'Revision requested', GRADED: 'Graded' };

export default function SubmissionsPage() {
  const [status, setStatus] = useState<SubmissionStatus | ''>('SUBMITTED');
  const [page, setPage] = useState(1);
  const q = useReviewQueue(status, page);

  return (
    <>
      <PageHeader eyebrow="Instructor studio" title="Grading" description="Assignments and projects submitted by learners in your courses. Waiting work is listed oldest first." />
      <Segmented<SubmissionStatus | ''>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: 'SUBMITTED', label: 'Awaiting review' },
          { value: 'REVISION_REQUESTED', label: 'Revision requested' },
          { value: 'GRADED', label: 'Graded' },
          { value: '', label: 'All' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={status === 'SUBMITTED' ? 'You are all caught up' : 'Nothing here yet'} description={status === 'SUBMITTED' ? 'New submissions appear here and you are notified when learners submit.' : undefined} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Learner</Th>
                <Th>Assignment</Th>
                <Th className="hidden md:table-cell">Submitted</Th>
                <Th>Status</Th>
                <Th className="text-right">Score</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    <Link href={`/instructor/submissions/${s.id}`} className="font-semibold text-ink hover:text-jade">
                      {s.enrollment.user.name}
                    </Link>
                    {s.revision > 1 && <span className="ml-2 text-[12px] text-muted">attempt {s.revision}</span>}
                  </Td>
                  <Td>
                    <p className="text-ink">{s.assignment.lesson.title}</p>
                    <p className="text-[13px] text-muted">{s.assignment.lesson.course.title}</p>
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted md:table-cell" title={formatDateTime(s.submittedAt)}>
                    {relativeTime(s.submittedAt)}
                  </Td>
                  <Td>
                    <StatusBadge status={s.status} label={STATUS_LABEL[s.status]} />
                  </Td>
                  <Td className="text-right tabular-nums">{s.points !== null ? `${s.points}/${s.assignment.maxPoints}` : '—'}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}
