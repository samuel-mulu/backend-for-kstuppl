'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDateTime, money } from '@/lib/utils/format';

interface OrderRow {
  id: string;
  status: string;
  totalMinor: number;
  createdAt: string;
  paidAt: string | null;
  user: { id: string; name: string; email: string };
  items: { title: string; courseId: string }[];
  registration: { program: { name: string }; student: { id: string; studentNo: string } } | null;
  payments: { status: string; txRef: string; method: string | null }[];
}

export default function AdminOrdersPage() {
  const s = useListState({ status: '' });
  const q = useQuery({
    queryKey: ['admin-orders', s.filters, s.debounced, s.page],
    queryFn: () => api.page<OrderRow>('admin/orders', { ...s.filters, search: s.debounced, page: s.page, limit: 20 }),
  });

  return (
    <>
      <PageHeader eyebrow="Commerce" title="Orders" description="Every checkout and its latest payment. Payment status is only ever set from verification with Chapa, never from the browser." />
      <Toolbar>
        <SearchBox label="Search orders" placeholder="Buyer, course or transaction reference" value={s.search} onChange={s.setSearch} />
        <Select aria-label="Status" value={s.filters.status} onChange={(e) => s.setFilter('status', e.target.value)} className="w-40">
          <option value="">Any status</option>
          {['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED'].map((x) => (
            <option key={x} value={x}>
              {x.charAt(0) + x.slice(1).toLowerCase()}
            </option>
          ))}
        </Select>
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No orders match" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Order</Th>
                <Th>Buyer</Th>
                <Th className="text-right">Total</Th>
                <Th className="hidden lg:table-cell">Reference</Th>
                <Th>Status</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((o) => (
                <Tr key={o.id}>
                  <Td>
                    <Link href={`/admin/orders/${o.id}`} className="font-semibold text-ink hover:text-jade">
                      {o.registration ? `Training fee: ${o.registration.program.name}` : o.items.map((i) => i.title).join(', ')}
                    </Link>
                    <p className="text-[12px] text-muted">{formatDateTime(o.createdAt)}</p>
                  </Td>
                  <Td>
                    {o.user.name}
                    <p className="text-[12px] text-muted">{contactOf(o.user)}</p>
                  </Td>
                  <Td className="whitespace-nowrap text-right tabular-nums">{money(o.totalMinor)}</Td>
                  <Td className="hidden font-mono text-[12px] text-muted lg:table-cell">{o.payments[0]?.txRef ?? '—'}</Td>
                  <Td>
                    <StatusBadge status={o.status} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
    </>
  );
}
