'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api/client';
import type { CourseDetail } from '@/lib/api/types';
import { useMe } from '@/lib/auth/use-session';
import { cn, money } from '@/lib/utils/format';

/**
 * Small-screen bar that keeps the price and the main action in reach once the enrollment panel has
 * scrolled away. It shares the panel's cached viewer query, and sends visitors back to the panel
 * rather than duplicating its enrollment and payment logic.
 */
export function MobileEnrollBar({ slug, priceMinor }: { slug: string; priceMinor: number }) {
  const t = useTranslations('course');
  const tc = useTranslations('common');
  const { data: me } = useMe();
  const viewer = useQuery({
    queryKey: ['course-viewer', slug],
    queryFn: async () => (await api.get<CourseDetail>(`courses/${slug}`)).viewer,
    enabled: Boolean(me),
    staleTime: 0,
  });
  const [panelVisible, setPanelVisible] = useState(true);

  useEffect(() => {
    const panel = document.getElementById('enroll');
    if (!panel) return;
    const observer = new IntersectionObserver(([entry]) => setPanelVisible(entry.isIntersecting));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  const v = viewer.data;
  if (v?.canManage) return null;

  return (
    <>
      <div className="h-[72px] lg:hidden" aria-hidden />
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-4 border-t border-line bg-white px-4 py-3 shadow-[0_-4px_16px_rgb(23_37_31/0.08)] transition-transform duration-200 lg:hidden',
          panelVisible && 'translate-y-full',
        )}
        aria-hidden={panelVisible}
      >
        {v?.enrolled ? (
          <>
            <span className="text-[14px] text-muted">{v.completedAt ? t('completed') : t('percentComplete', { percent: v.progressPercent })}</span>
            <Button asChild tabIndex={panelVisible ? -1 : 0}>
              <Link href={`/learn/${slug}`}>{v.progressPercent > 0 ? t('continue') : t('start')}</Link>
            </Button>
          </>
        ) : (
          <>
            <span className="font-heading text-[20px] font-extrabold text-ink">{money(priceMinor, { free: tc('free') })}</span>
            <Button
              tabIndex={panelVisible ? -1 : 0}
              onClick={() => document.getElementById('enroll')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              {priceMinor > 0 ? t('buy') : t('enrollFree')}
            </Button>
          </>
        )}
      </div>
    </>
  );
}
