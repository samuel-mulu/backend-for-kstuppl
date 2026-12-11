'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input } from '@/components/ui/form';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api/client';
import { relativeTime } from '@/lib/utils/format';

type Status = '' | 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
interface PathRow {
  id: string;
  title: string;
  slug: string;
  status: Exclude<Status, ''>;
  updatedAt: string;
  category: { name: string } | null;
  _count: { courses: number; enrollments: number };
}

export default function AdminPathsPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const q = useQuery({ queryKey: ['admin-paths', status, page], queryFn: () => api.page<PathRow>('admin/learning-paths', { status, page, limit: 20 }) });
  const create = useMutation({ mutationFn: () => api.post<{ id: string }>('admin/learning-paths', { title: title.trim() }), onSuccess: (p) => router.push(`/admin/paths/${p.id}`) });

  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="Learning paths"
        description="Ordered sequences of courses toward a larger goal. A path needs a summary and at least two published courses before it can be published."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New path
          </Button>
        }
      />
      <Segmented<Status>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: '', label: 'All' },
          { value: 'DRAFT', label: 'Drafts' },
          { value: 'PUBLISHED', label: 'Published' },
          { value: 'ARCHIVED', label: 'Archived' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No learning paths yet" action={<Button onClick={() => setCreating(true)}>Create a path</Button>} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Path</Th>
                <Th className="text-right">Courses</Th>
                <Th className="hidden text-right md:table-cell">Learners</Th>
                <Th>Status</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    <Link href={`/admin/paths/${p.id}`} className="font-semibold text-ink hover:text-jade">
                      {p.title}
                    </Link>
                    <p className="text-[13px] text-muted">
                      {p.category?.name ?? 'No category'} · updated {relativeTime(p.updatedAt)}
                    </p>
                  </Td>
                  <Td className="text-right tabular-nums">{p._count.courses}</Td>
                  <Td className="hidden text-right tabular-nums md:table-cell">{p._count.enrollments}</Td>
                  <Td>
                    <StatusBadge status={p.status} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title="New learning path"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button loading={create.isPending} disabled={title.trim().length < 5} onClick={() => create.mutate()}>
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormError message={create.error ? errorMessage(create.error) : null} />
          <Field label="Title" hint="At least 5 characters. You can change it later.">
            {(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} autoFocus />}
          </Field>
        </div>
      </Dialog>
    </>
  );
}
