'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorState, LoadingBlock } from '@/components/ui/display';
import { todayIso } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import type { ClassRow, Week } from './types';
import { mondayOf, WeekNav, WeekView, type WeekLabels } from './week-view';

type MyClass = Pick<ClassRow, 'id' | 'name' | 'mode' | 'meetingUrl' | 'program' | 'branch' | 'teacher' | 'room'>;

const DATE_LOCALE: Record<string, string> = { en: 'en-GB', am: 'am-ET', ti: 'ti-ET' };

/** A student's week of classes, with rooms and links to join online classes. Hidden until they are in a class. */
export function MyTimetable() {
  const t = useTranslations('training.timetable');
  const locale = DATE_LOCALE[useLocale()] ?? 'en-GB';
  const [from, setFrom] = useState(() => mondayOf(todayIso()));
  const q = useQuery({ queryKey: ['my-timetable', from], queryFn: () => api.get<Week & { classes: MyClass[] }>('me/timetable', { from }) });
  const labels: WeekLabels = { previous: t('previous'), next: t('next'), thisWeek: t('thisWeek'), empty: t('empty'), free: t('free'), cancelled: t('cancelled'), moved: t('moved'), extra: t('extra'), done: t('done'), online: t('online'), join: t('join') };

  if (q.isLoading) return <LoadingBlock rows={3} />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data?.classes.length) return null;
  return (
    <section aria-labelledby="my-timetable">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="my-timetable" className="text-[20px] font-bold">
            {t('title')}
          </h2>
          <p className="text-[14px] text-muted">{t('lead')}</p>
        </div>
        <WeekNav from={from} onChange={setFrom} labels={labels} locale={locale} />
      </div>
      <ul className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
        {q.data.classes.map((c) => (
          <li key={c.id}>
            <span className="font-semibold">{c.name}</span> <span className="text-muted">· {t('teacher', { name: c.teacher.name })}</span>
          </li>
        ))}
      </ul>
      <WeekView from={from} items={q.data.items} labels={labels} locale={locale} />
    </section>
  );
}
