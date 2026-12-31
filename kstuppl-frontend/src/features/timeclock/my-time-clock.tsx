'use client';

import { useState } from 'react';
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { addDays } from '@/features/classes/week-view';
import { DateRange, dayText, todayIso } from '@/features/office/shared';
import { errorMessage } from '@/lib/api/client';
import { TimeClockCard, useMyClock } from './time-clock-card';
import { clock, DAY_LABEL, DAY_TONE, dayNotes, duration, expectedText, type DayRow } from './types';

/** A day as one line: times, worked time and notes. Lists fit phones better than tables. */
export function DayLine({ d, name }: { d: DayRow; name?: boolean }) {
  const notes = dayNotes(d);
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <p className="font-semibold">
          {name ? d.user.name : dayText(d.date)}
          {d.branch && <span className="font-normal text-muted"> · {d.branch.name}</span>}
        </p>
        <p className="text-[14px] text-muted">
          {d.firstIn ? `${clock(d.firstIn)} – ${d.lastOut ? clock(d.lastOut) : '…'} · worked ${duration(d.workedMinutes)}${d.breakMinutes ? ` · breaks ${duration(d.breakMinutes)}` : ''}` : `Hours: ${expectedText(d)}`}
        </p>
        {notes.length > 0 && <p className="text-[13px] font-semibold text-warning">{notes.join(' · ')}</p>}
      </div>
      <Badge tone={DAY_TONE[d.status]}>{DAY_LABEL[d.status]}</Badge>
    </div>
  );
}

/** The time clock page of every member of staff: the clock, then their past days. */
export function MyTimeClockPage() {
  const [range, setRange] = useState({ from: addDays(todayIso(), -13), to: todayIso() });
  const ready = Boolean(range.from && range.to && range.from <= range.to);
  const q = useMyClock(ready ? range : {});
  const days = q.data?.days ?? [];
  const worked = days.reduce((n, d) => n + d.workedMinutes, 0);

  return (
    <>
      <PageHeader eyebrow="Work" title="Time clock" description="Check in when you start, take breaks, and check out when you leave. Times come from the server, so they are the same for everyone. If you forget a step, ask the office to correct it." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div>
          <TimeClockCard />
        </div>
        <Card>
          <CardHeader title="My past days" description={q.data && ready ? `Worked ${duration(worked)} in these days` : undefined} />
          <div className="border-b border-line px-5 py-3">
            <DateRange label="Days" from={range.from} to={range.to} onFrom={(from) => setRange({ ...range, from })} onTo={(to) => setRange({ ...range, to })} />
          </div>
          {!ready ? (
            <EmptyState title="Choose the dates" description="Choose a start date before the end date." className="border-0" />
          ) : q.isLoading ? (
            <LoadingBlock rows={4} className="p-5" />
          ) : q.error ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} className="border-0" />
          ) : !days.length ? (
            <EmptyState title="No working days here" description="Days you worked, or were expected to, appear here." className="border-0" />
          ) : (
            <ul className="divide-y divide-line" aria-label="My past days">
              {days.map((d) => (
                <li key={d.date} className="px-5 py-3">
                  <DayLine d={d} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
