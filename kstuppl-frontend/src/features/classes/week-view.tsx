'use client';

import { ChevronLeft, ChevronRight, MapPin, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/display';
import { todayIso } from '@/features/office/shared';
import { cn } from '@/lib/utils/format';
import type { Occurrence } from './types';

/** Calendar arithmetic on YYYY-MM-DD dates, which carry no time zone. */
export const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const weekdayOf = (iso: string) => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (iso: string) => addDays(iso, 1 - weekdayOf(iso));

const LABELS = {
  previous: 'Previous week',
  next: 'Next week',
  thisWeek: 'This week',
  empty: 'No classes this week.',
  free: 'Free',
  cancelled: 'Cancelled',
  moved: 'Moved',
  extra: 'Extra',
  done: 'Attendance taken',
  online: 'Online',
  join: 'Join class',
};
export type WeekLabels = typeof LABELS;

const dayFormat = (locale: string, iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', ...options });

export function WeekNav({ from, onChange, labels = LABELS, locale = 'en-GB' }: { from: string; onChange: (from: string) => void; labels?: WeekLabels; locale?: string }) {
  const current = mondayOf(todayIso());
  const to = addDays(from, 6);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" size="icon" aria-label={labels.previous} title={labels.previous} onClick={() => onChange(addDays(from, -7))}>
        <ChevronLeft />
      </Button>
      <Button variant="secondary" size="icon" aria-label={labels.next} title={labels.next} onClick={() => onChange(addDays(from, 7))}>
        <ChevronRight />
      </Button>
      <p className="font-heading text-[16px] font-semibold tabular-nums" aria-live="polite">
        {dayFormat(locale, from, { day: 'numeric', month: 'short' })} – {dayFormat(locale, to, { day: 'numeric', month: 'short', year: 'numeric' })}
      </p>
      {from !== current && (
        <Button variant="link" size="sm" onClick={() => onChange(current)}>
          {labels.thisWeek}
        </Button>
      )}
    </div>
  );
}

/**
 * A week of meetings: seven day columns on wide screens, a list of days on phones. Each meeting shows
 * its time, class, room or link and any change; `onSelect` makes meetings clickable.
 */
export function WeekView({
  from,
  items,
  onSelect,
  showTeacher = false,
  showBranch = false,
  labels = LABELS,
  locale = 'en-GB',
}: {
  from: string;
  items: Occurrence[];
  onSelect?: (item: Occurrence) => void;
  showTeacher?: boolean;
  showBranch?: boolean;
  labels?: WeekLabels;
  locale?: string;
}) {
  const today = todayIso();
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const byDay = new Map(days.map((d) => [d, items.filter((i) => i.date === d)]));
  const card = (item: Occurrence) => <MeetingCard key={`${item.sessionId ?? item.slotId}-${item.date}`} item={item} onSelect={onSelect} showTeacher={showTeacher} showBranch={showBranch} labels={labels} />;

  return (
    <>
      <div className="hidden grid-cols-7 border-l border-t border-line bg-white xl:grid">
        {days.map((d) => (
          <section key={d} className={cn('min-h-48 border-b border-r border-line', d === today && 'bg-jade-50')} aria-label={dayFormat(locale, d, { weekday: 'long', day: 'numeric', month: 'long' })}>
            <h3 className={cn('border-b border-line px-3 py-2 text-[13px] font-semibold', d === today ? 'text-jade' : 'text-muted')}>
              {dayFormat(locale, d, { weekday: 'short' })} <span className="tabular-nums">{dayFormat(locale, d, { day: 'numeric', month: 'short' })}</span>
            </h3>
            <div className="space-y-2 p-2">{byDay.get(d)!.length ? byDay.get(d)!.map(card) : <p className="px-1 py-2 text-[13px] text-muted">{labels.free}</p>}</div>
          </section>
        ))}
      </div>
      <div className="space-y-5 xl:hidden">
        {items.length ? (
          days
            .filter((d) => byDay.get(d)!.length)
            .map((d) => (
              <section key={d}>
                <h3 className={cn('mb-2 text-[14px] font-semibold', d === today ? 'text-jade' : 'text-muted')}>{dayFormat(locale, d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                <div className="grid gap-2 sm:grid-cols-2">{byDay.get(d)!.map(card)}</div>
              </section>
            ))
        ) : (
          <p className="border border-line bg-white p-5 text-muted">{labels.empty}</p>
        )}
      </div>
    </>
  );
}

function MeetingCard({ item, onSelect, showTeacher, showBranch, labels }: { item: Occurrence; onSelect?: (item: Occurrence) => void; showTeacher: boolean; showBranch: boolean; labels: WeekLabels }) {
  const cancelled = item.status === 'CANCELLED';
  const body = (
    <>
      <p className={cn('text-[13px] font-semibold tabular-nums', cancelled ? 'text-muted line-through' : 'text-jade')}>
        {item.startTime}–{item.endTime}
      </p>
      <p className={cn('mt-0.5 font-semibold leading-snug', cancelled && 'text-muted line-through')}>{item.className}</p>
      {item.title && <p className="text-[13px] text-muted">{item.title}</p>}
      <p className="mt-1 flex items-start gap-1 text-[13px] text-muted">
        {item.room ? <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <Video className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
        <span className="min-w-0">
          {item.room?.name ?? labels.online}
          {showBranch && ` · ${item.branch.name}`}
        </span>
      </p>
      {showTeacher && <p className="text-[13px] text-muted">{item.teacher.name}</p>}
      {(cancelled || item.moved || item.extra || item.status === 'DONE') && (
        <p className="mt-1.5 flex flex-wrap gap-1">
          {item.status === 'DONE' && <Badge tone="success">{labels.done}</Badge>}
          {cancelled && <Badge tone="danger">{labels.cancelled}</Badge>}
          {!cancelled && item.moved && <Badge tone="warning">{labels.moved}</Badge>}
          {!cancelled && item.extra && <Badge tone="info">{labels.extra}</Badge>}
        </p>
      )}
    </>
  );
  return (
    <div className={cn('border border-line bg-white p-2.5 text-[14px]', cancelled ? 'border-dashed' : 'border-l-4 border-l-jade')}>
      {onSelect ? (
        <button type="button" className="block w-full text-left hover:opacity-80 focus-visible:outline-2" onClick={() => onSelect(item)}>
          {body}
        </button>
      ) : (
        body
      )}
      {item.meetingUrl && !cancelled && (
        <a href={item.meetingUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-jade hover:underline">
          <Video className="size-3.5" aria-hidden /> {labels.join}
        </a>
      )}
    </div>
  );
}
