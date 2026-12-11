'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { formatDateTime } from '@/lib/utils/format';

type Status = '' | 'NEW' | 'RESOLVED';
interface Message {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  status: Exclude<Status, ''>;
  createdAt: string;
  resolvedAt: string | null;
}

export default function AdminMessagesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('NEW');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin-messages', status, page], queryFn: () => api.page<Message>('admin/contact-messages', { status, page, limit: 20 }) });
  const m = useMutation({
    mutationFn: (v: { id: string; status: 'NEW' | 'RESOLVED' }) => api.patch(`admin/contact-messages/${v.id}`, { status: v.status }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['admin-messages'] });
      void qc.invalidateQueries({ queryKey: ['admin-overview'] });
      toast.success(v.status === 'RESOLVED' ? 'Marked resolved' : 'Reopened');
    },
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });

  return (
    <>
      <PageHeader eyebrow="Communication" title="Contact messages" description="Messages sent from the public contact form. Reply by email, then mark the message resolved." />
      <Segmented<Status>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: 'NEW', label: 'New' },
          { value: 'RESOLVED', label: 'Resolved' },
          { value: '', label: 'All' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={status === 'NEW' ? 'No new messages' : 'No messages here'} />
      ) : (
        <>
          <ul className="space-y-3">
            {q.data.data.map((msg) => (
              <li key={msg.id} className="border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">
                      {msg.name} <Badge className="ml-1">{msg.topic}</Badge>
                    </p>
                    <p className="text-[13px] text-muted">
                      {msg.email} · {formatDateTime(msg.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={msg.status} />
                    <Button asChild size="sm" variant="secondary">
                      <a href={`mailto:${encodeURIComponent(msg.email)}?subject=${encodeURIComponent(`Re: ${msg.topic}`)}`}>
                        <Mail /> Reply
                      </a>
                    </Button>
                    <Button size="sm" variant="ghost" loading={m.isPending && m.variables?.id === msg.id} onClick={() => m.mutate({ id: msg.id, status: msg.status === 'NEW' ? 'RESOLVED' : 'NEW' })}>
                      {msg.status === 'NEW' ? 'Mark resolved' : 'Reopen'}
                    </Button>
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-line text-[14px]">{msg.message}</p>
              </li>
            ))}
          </ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </>
  );
}
