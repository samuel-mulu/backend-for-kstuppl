'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Pagination } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDate } from '@/lib/utils/format';

interface CertRow {
  id: string;
  verificationCode: string;
  recipientName: string;
  courseTitle: string;
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  user: { email: string };
}

export default function AdminCertificatesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const s = useListState({});
  const [action, setAction] = useState<{ cert: CertRow; revoke: boolean } | null>(null);
  const q = useQuery({ queryKey: ['admin-certificates', s.debounced, s.page], queryFn: () => api.page<CertRow>('admin/certificates', { search: s.debounced, page: s.page, limit: 20 }) });
  const m = useMutation({
    mutationFn: (v: { id: string; revoke: boolean; reason: string }) => (v.revoke ? api.post(`admin/certificates/${v.id}/revoke`, { reason: v.reason }) : api.post(`admin/certificates/${v.id}/reinstate`)),
    onSuccess: (_d, v) => {
      setAction(null);
      void qc.invalidateQueries({ queryKey: ['admin-certificates'] });
      toast.success(v.revoke ? 'Certificate revoked' : 'Certificate reinstated', 'Public verification reflects the change immediately.');
    },
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });

  return (
    <>
      <PageHeader eyebrow="Certification" title="Certificates" description="Certificates are issued automatically when a learner completes every requirement. Revoke one only for a verified problem such as academic misconduct or a refunded purchase." />
      <Toolbar>
        <SearchBox label="Search certificates" placeholder="Code, recipient or course" value={s.search} onChange={s.setSearch} />
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={s.debounced ? 'No certificates match' : 'No certificates issued yet'} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Recipient</Th>
                <Th>Course</Th>
                <Th>Code</Th>
                <Th className="hidden md:table-cell">Issued</Th>
                <Th>State</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    {c.recipientName}
                    <p className="text-[12px] text-muted">{contactOf(c.user)}</p>
                  </Td>
                  <Td>{c.courseTitle}</Td>
                  <Td>
                    <Link href={`/verify/${c.verificationCode}`} target="_blank" className="inline-flex items-center gap-1 font-mono text-[13px] text-jade hover:underline">
                      {c.verificationCode} <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted md:table-cell">{formatDate(c.issuedAt)}</Td>
                  <Td>
                    {c.revokedAt ? (
                      <>
                        <Badge tone="danger">Revoked</Badge>
                        {c.revokedReason && <p className="mt-1 max-w-48 text-[12px] text-muted">{c.revokedReason}</p>}
                      </>
                    ) : (
                      <Badge tone="success">Valid</Badge>
                    )}
                  </Td>
                  <Td className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => setAction({ cert: c, revoke: !c.revokedAt })}>
                      {c.revokedAt ? 'Reinstate' : 'Revoke'}
                    </Button>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
      <ConfirmDialog
        open={Boolean(action)}
        onOpenChange={(o) => !o && setAction(null)}
        title={action?.revoke ? `Revoke certificate ${action.cert.verificationCode}?` : 'Reinstate this certificate?'}
        description={action?.revoke ? 'Anyone verifying the code will see that it was revoked. The learner is notified with the reason.' : 'Verification will show the certificate as valid again.'}
        confirmLabel={action?.revoke ? 'Revoke' : 'Reinstate'}
        tone={action?.revoke ? 'danger' : 'primary'}
        reason={action?.revoke ? { label: 'Reason, sent to the learner', required: true, minLength: 5 } : undefined}
        loading={m.isPending}
        onConfirm={(reason) => action && m.mutate({ id: action.cert.id, revoke: action.revoke, reason })}
      />
    </>
  );
}
