'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { OrderCard } from '@/features/learner/order-card';
import { useMyOrders } from '@/features/learner/queries';
import { api, errorMessage } from '@/lib/api/client';
import type { PublicSettings } from '@/lib/api/types';

export default function OrdersPage() {
  const q = useMyOrders();
  const settings = useQuery({ queryKey: ['settings', 'public'], queryFn: () => api.get<PublicSettings>('settings/public'), staleTime: 10 * 60_000 });
  return (
    <>
      <PageHeader eyebrow="My learning" title="Orders and payments" description="Your course purchases, payment status and refund requests." />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : q.data?.length ? (
        <ul className="space-y-4">
          {q.data.map((o) => (
            <OrderCard key={o.id} order={o} refundDays={settings.data?.['commerce.refundWindowDays'] ?? 7} />
          ))}
        </ul>
      ) : (
        <EmptyState
          title="No orders yet"
          description="When you buy a course, the order and its payment status appear here."
          action={
            <Button asChild variant="secondary">
              <Link href="/free">Browse free courses</Link>
            </Button>
          }
        />
      )}
    </>
  );
}
