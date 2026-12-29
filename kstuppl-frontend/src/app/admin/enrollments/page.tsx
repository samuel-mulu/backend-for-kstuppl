'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input, Select } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { SearchSelect } from '@/components/ui/search-select';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import type { UserRow } from '@/features/admin/types';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDate } from '@/lib/utils/format';

interface EnrollmentRow {
  id: string;
  status: 'ACTIVE' | 'REVOKED';
  source: string;
  progressPercent: number;
  completedAt: string | null;
  createdAt: string;
  revokedReason: string | null;
  user: { id: string; name: string; email: string };
  course: { id: string; title: string };
  grantedBy: { name: string } | null;
}

const SOURCE: Record<string, string> = { FREE: 'Free enrollment', PURCHASE: 'Purchase', ADMIN_GRANT: 'Granted by staff' };

export default function EnrollmentsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const s = useListState({ status: '' });
  const [granting, setGranting] = useState(false);
  const [revoking, setRevoking] = useState<EnrollmentRow | null>(null);
  const q = useQuery({
    queryKey: ['admin-enrollments', s.filters, s.debounced, s.page],
    queryFn: () => api.page<EnrollmentRow>('admin/enrollments', { ...s.filters, search: s.debounced, page: s.page, limit: 20 }),
  });
  const revoke = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`admin/enrollments/${v.id}/revoke`, { reason: v.reason }),
    onSuccess: () => {
      setRevoking(null);
      void qc.invalidateQueries({ queryKey: ['admin-enrollments'] });
      toast.success('Access revoked');
    },
    onError: (e) => toast.error('Not revoked', errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="Enrollments"
        description="Find a learner’s course access, grant scholarships or corrections, and revoke access when required. Every change is audited."
        actions={
          <Button onClick={() => setGranting(true)}>
            <Plus /> Grant access
          </Button>
        }
      />
      <Toolbar>
        <SearchBox label="Search enrollments" placeholder="Learner or course" value={s.search} onChange={s.setSearch} />
        <Select aria-label="Status" value={s.filters.status} onChange={(e) => s.setFilter('status', e.target.value)} className="w-40">
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="REVOKED">Revoked</option>
        </Select>
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No enrollments match" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Learner</Th>
                <Th>Course</Th>
                <Th className="hidden lg:table-cell">Source</Th>
                <Th className="text-right">Progress</Th>
                <Th>Status</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((e) => (
                <Tr key={e.id}>
                  <Td>
                    <Link href={`/admin/users/${e.user.id}`} className="font-semibold text-ink hover:text-jade">
                      {e.user.name}
                    </Link>
                    <p className="text-[13px] text-muted">{contactOf(e.user)}</p>
                  </Td>
                  <Td>
                    {e.course.title}
                    <p className="text-[12px] text-muted">since {formatDate(e.createdAt)}</p>
                  </Td>
                  <Td className="hidden text-[13px] text-muted lg:table-cell">
                    {SOURCE[e.source] ?? e.source}
                    {e.grantedBy && ` · ${e.grantedBy.name}`}
                  </Td>
                  <Td className="text-right tabular-nums">{e.completedAt ? 'Completed' : `${e.progressPercent}%`}</Td>
                  <Td>
                    <StatusBadge status={e.status} />
                    {e.revokedReason && <p className="mt-1 max-w-48 text-[12px] text-muted">{e.revokedReason}</p>}
                  </Td>
                  <Td className="text-right">
                    {e.status === 'ACTIVE' && (
                      <Button size="sm" variant="ghost" onClick={() => setRevoking(e)}>
                        Revoke
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
      {granting && <GrantDialog onClose={() => setGranting(false)} />}
      <ConfirmDialog
        open={Boolean(revoking)}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Revoke ${revoking?.user.name ?? ''}’s access?`}
        description={`They lose access to “${revoking?.course.title ?? ''}”. Progress is kept if access is granted again. Paid orders should be refunded from Orders instead.`}
        confirmLabel="Revoke access"
        tone="danger"
        reason={{ label: 'Reason', required: true }}
        loading={revoke.isPending}
        onConfirm={(reason) => revoking && revoke.mutate({ id: revoking.id, reason })}
      />
    </>
  );
}

function GrantDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [user, setUser] = useState<{ value: string; label: string } | null>(null);
  const [course, setCourse] = useState<{ value: string; label: string } | null>(null);
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('admin/enrollments', { userId: user!.value, courseId: course!.value, reason: reason.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-enrollments'] });
      toast.success('Access granted', 'The learner has been notified.');
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Grant course access"
      description="For scholarships, sponsored learners or to correct a failed purchase. Only published courses can be granted."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={!user || !course || reason.trim().length < 3} onClick={() => m.mutate()}>
            Grant access
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <Field label="Learner">
          {(p) => (
            <SearchSelect
              id={p.id}
              value={user?.value ?? null}
              selectedLabel={user?.label}
              queryKey="grant-user"
              placeholder="Search by name or email"
              load={async (search) => (await api.page<UserRow>('admin/users', { search, limit: 10, status: 'ACTIVE' })).data.map((u) => ({ value: u.id, label: u.name, hint: contactOf(u) }))}
              onChange={(o) => setUser(o)}
            />
          )}
        </Field>
        <Field label="Course">
          {(p) => (
            <SearchSelect
              id={p.id}
              value={course?.value ?? null}
              selectedLabel={course?.label}
              queryKey="grant-course"
              placeholder="Search published courses"
              load={async (search) => (await api.page<{ id: string; title: string; instructor: { name: string } }>('admin/courses', { search, limit: 10, status: 'PUBLISHED' })).data.map((c) => ({ value: c.id, label: c.title, hint: c.instructor.name }))}
              onChange={(o) => setCourse(o)}
            />
          )}
        </Field>
        <Field label="Reason" hint="Recorded in the audit log">
          {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="For example: Scholarship, cohort 2027" />}
        </Field>
      </div>
    </Dialog>
  );
}
