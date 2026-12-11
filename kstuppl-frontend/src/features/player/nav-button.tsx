'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function NavButton({ lessons, currentId, dir, onGo }: { lessons: { id: string }[]; currentId: string; dir: 1 | -1; onGo: (id: string) => void }) {
  const t = useTranslations('player');
  const i = lessons.findIndex((l) => l.id === currentId);
  const target = i >= 0 ? lessons[i + dir] : undefined;
  return (
    <Button variant="secondary" size="sm" disabled={!target} onClick={() => target && onGo(target.id)}>
      {dir < 0 && <ChevronLeft />} {dir < 0 ? t('previous') : t('next')} {dir > 0 && <ChevronRight />}
    </Button>
  );
}
