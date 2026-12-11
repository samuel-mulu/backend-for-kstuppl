'use client';

import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api/client';

export function NotificationBell() {
  const { data } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api.get<{ count: number }>('me/notifications/unread-count'),
    staleTime: 30_000,
  });
  const count = data?.count ?? 0;
  return (
    <Link href="/notifications" className="relative inline-flex size-10 items-center justify-center text-ink hover:bg-jade-50 hover:text-jade" aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}>
      <Bell className="size-5" aria-hidden />
      {count > 0 && <span className="absolute right-1.5 top-1.5 min-w-4 bg-gold px-1 text-center text-[11px] font-bold leading-4 text-evergreen">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
