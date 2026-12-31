'use client';

import { useQuery } from '@tanstack/react-query';
import { MessagesSquare } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { api } from '@/lib/api/client';

/** The chat icon in the top bar, with the number of unread messages. */
export function ChatBadge({ href }: { href: string }) {
  const t = useTranslations('chat');
  const { data } = useQuery({ queryKey: ['chat-unread'], queryFn: () => api.get<{ count: number }>('chat/unread'), staleTime: 30_000 });
  const count = data?.count ?? 0;
  return (
    <Link href={href} className="relative inline-flex size-10 items-center justify-center text-ink hover:bg-jade-50 hover:text-jade" aria-label={count ? `${t('title')}, ${t('unread', { count })}` : t('title')}>
      <MessagesSquare className="size-5" aria-hidden />
      {count > 0 && <span className="absolute right-1 top-1.5 min-w-4 rounded-full bg-jade px-1 text-center text-[11px] font-bold leading-4 text-white">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
