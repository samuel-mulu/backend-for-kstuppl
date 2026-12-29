'use client';

import { useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { SearchBox, Toolbar, useDebounced, useListState } from '@/features/admin/toolbar';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDateTime } from '@/lib/utils/format';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor: { name: string; email: string } | null;
}

export default function AuditPage() {
  const s = useListState({});
  const [entityType, setEntityType] = useState('');
  const entity = useDebounced(entityType.trim());
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['admin-audit', s.debounced, entity, s.page],
    queryFn: () => api.page<AuditRow>('admin/audit-logs', { action: s.debounced, entityType: entity, page: s.page, limit: 30 }),
  });

  return (
    <>
      <PageHeader eyebrow="System" title="Audit log" description="Every administrative, financial and security-relevant action, newest first. Entries cannot be edited or deleted." />
      <Toolbar>
        <SearchBox label="Filter by action" placeholder="Action, e.g. refund or role.grant" value={s.search} onChange={s.setSearch} />
        <Input
          aria-label="Entity type"
          placeholder="Entity type, e.g. Course"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            s.setPage(1);
          }}
          className="w-full sm:w-56"
        />
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No entries match" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>When</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th className="hidden md:table-cell">Entity</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((a) => (
                <Fragment key={a.id}>
                  <Tr className="cursor-pointer" onClick={() => setOpen(open === a.id ? null : a.id)}>
                    <Td className="whitespace-nowrap text-[13px] text-muted">{formatDateTime(a.createdAt)}</Td>
                    <Td>
                      {a.actor ? a.actor.name : <span className="text-muted">System</span>}
                      {a.actor && <p className="text-[12px] text-muted">{contactOf(a.actor)}</p>}
                    </Td>
                    <Td>
                      <button type="button" className="font-mono text-[13px] text-ink hover:text-jade" aria-expanded={open === a.id}>
                        {a.action}
                      </button>
                    </Td>
                    <Td className="hidden font-mono text-[12px] text-muted md:table-cell">
                      {a.entityType}
                      {a.entityId && ` ${a.entityId.slice(0, 8)}`}
                    </Td>
                  </Tr>
                  {open === a.id && (
                    <tr className="bg-paper">
                      <td colSpan={4} className="px-4 py-3">
                        <dl className="grid gap-1 text-[12px]">
                          <div>
                            <dt className="inline text-muted">Entity ID: </dt>
                            <dd className="inline font-mono">{a.entityId ?? '—'}</dd>
                          </div>
                          <div>
                            <dt className="inline text-muted">IP address: </dt>
                            <dd className="inline font-mono">{a.ipAddress ?? '—'}</dd>
                          </div>
                        </dl>
                        {a.metadata != null && <pre className="mt-2 max-h-64 overflow-auto border border-line bg-white p-3 font-mono text-[12px]">{JSON.stringify(a.metadata, null, 2)}</pre>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
    </>
  );
}
