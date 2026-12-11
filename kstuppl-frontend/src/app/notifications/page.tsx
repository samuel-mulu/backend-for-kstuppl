'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { api, errorMessage } from '@/lib/api/client';
import type { Notification } from '@/lib/api/types';
import { cn, relativeTime } from '@/lib/utils/format';

export default function NotificationsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const q = useQuery({ queryKey: ['notifications', filter, page], queryFn: () => api.page<Notification>('me/notifications', { page, limit: 20, unread: filter === 'unread' ? 'true' : undefined }), staleTime: 15_000 });
  const read = useMutation({
    mutationFn: (ids?: string[]) => api.post('me/notifications/read', ids ? { ids } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unread = q.data?.data.filter((n) => !n.readAt) ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        actions={
          <Button variant="secondary" size="sm" onClick={() => read.mutate(undefined)} loading={read.isPending && !read.variables} disabled={!unread.length && filter === 'all'}>
            Mark all as read
          </Button>
        }
      />
      <Segmented
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setPage(1);
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'unread', label: 'Unread' },
        ]}
        className="mb-5"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState icon={<Bell className="size-6" />} title={filter === 'unread' ? 'You are all caught up' : 'No notifications yet'} description="Updates about your courses, grades, payments and certificates appear here." />
      ) : (
        <>
          <ul className="divide-y divide-line border border-line bg-white">
            {q.data.data.map((n) => {
              const body = (
                <>
                  <p className={cn('text-[15px]', n.readAt ? 'text-ink' : 'font-semibold text-ink')}>{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-[14px] text-muted">{n.body}</p>}
                  <p className="mt-1 text-[12px] text-muted">{relativeTime(n.createdAt)}</p>
                </>
              );
              return (
                <li key={n.id} className={cn('flex gap-3 px-5 py-4', !n.readAt && 'bg-jade-50/50')}>
                  <span className={cn('mt-2 size-2 shrink-0', n.readAt ? 'bg-transparent' : 'bg-gold')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    {n.link ? (
                      <Link href={n.link} className="block no-underline" onClick={() => !n.readAt && read.mutate([n.id])}>
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                  </div>
                  {!n.readAt && (
                    <button type="button" className="shrink-0 self-start text-[13px] font-semibold text-jade hover:underline" onClick={() => read.mutate([n.id])}>
                      Mark read
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}
