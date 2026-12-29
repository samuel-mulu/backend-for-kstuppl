'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDate } from '@/lib/utils/format';

type Status = '' | 'PUBLISHED' | 'HIDDEN';
interface ReviewRow {
  id: string;
  rating: number;
  body: string;
  status: Exclude<Status, ''>;
  createdAt: string;
  user: { name: string; email: string };
  course: { title: string; slug: string };
}

export default function AdminReviewsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin-reviews', status, page], queryFn: () => api.page<ReviewRow>('admin/reviews', { status, page, limit: 20 }) });
  const m = useMutation({
    mutationFn: (v: { id: string; status: 'PUBLISHED' | 'HIDDEN' }) => api.patch(`admin/reviews/${v.id}`, { status: v.status }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['admin-reviews'] });
      toast.success(v.status === 'HIDDEN' ? 'Review hidden' : 'Review published');
    },
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });

  return (
    <>
      <PageHeader eyebrow="Content" title="Reviews" description="Learner reviews publish immediately. Hide a review only if it breaks the community rules — not because it is critical. Hidden reviews do not count toward ratings." />
      <Segmented<Status>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: '', label: 'All' },
          { value: 'PUBLISHED', label: 'Published' },
          { value: 'HIDDEN', label: 'Hidden' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No reviews here" />
      ) : (
        <>
          <ul className="space-y-3">
            {q.data.data.map((r) => (
              <li key={r.id} className="border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-1" aria-label={`${r.rating} out of 5 stars`}>
                      {Array.from({ length: 5 }, (_, i) => (
                        <Star key={i} className={i < r.rating ? 'size-4 fill-gold text-gold' : 'size-4 text-line-strong'} aria-hidden />
                      ))}
                    </p>
                    <p className="mt-1 text-[13px] text-muted">
                      {r.user.name} ({contactOf(r.user)}) on{' '}
                      <Link href={`/courses/${r.course.slug}`} target="_blank" className="text-jade hover:underline">
                        {r.course.title}
                      </Link>{' '}
                      · {formatDate(r.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.status} />
                    <Button size="sm" variant="ghost" loading={m.isPending && m.variables?.id === r.id} onClick={() => m.mutate({ id: r.id, status: r.status === 'PUBLISHED' ? 'HIDDEN' : 'PUBLISHED' })}>
                      {r.status === 'PUBLISHED' ? 'Hide' : 'Publish'}
                    </Button>
                  </div>
                </div>
                {r.body ? <p className="mt-3 whitespace-pre-line text-[14px]">{r.body}</p> : <p className="mt-3 text-[14px] text-muted">Rating only, no written review.</p>}
              </li>
            ))}
          </ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}
