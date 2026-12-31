'use client';

import { useQuery } from '@tanstack/react-query';
import { MapPin, Users, Video } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { TakeAttendanceButton } from '@/features/attendance/take-button';
import { SessionDialog } from '@/features/classes/session-dialog';
import { MODE_LABEL, WEEKDAY_SHORT, type ClassRow, type Occurrence, type Week } from '@/features/classes/types';
import { mondayOf, WeekNav, WeekView } from '@/features/classes/week-view';
import { todayIso } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';

export default function TeacherClassesPage() {
  const [from, setFrom] = useState(() => mondayOf(todayIso()));
  const [selected, setSelected] = useState<Occurrence | null>(null);
  const week = useQuery({ queryKey: ['teaching-week', from], queryFn: () => api.get<Week>('me/teaching/week', { from }) });
  const classes = useQuery({ queryKey: ['teaching-classes'], queryFn: () => api.get<ClassRow[]>('me/teaching/classes') });
  const active = classes.data?.filter((c) => c.isActive) ?? [];
  const today = todayIso();
  const todays = week.data?.items.filter((i) => i.date === today && i.status !== 'CANCELLED') ?? [];

  return (
    <>
      <PageHeader eyebrow="Teaching" title="My classes" description="Your timetable for the week and the classes the office gave you. Click a meeting to take attendance, cancel it, move it or note its topic." />
      {classes.data && !classes.data.length ? (
        <EmptyState icon={<Users />} title="No classes yet" description="When the office makes you the teacher of a class, it appears here with its timetable and students." />
      ) : (
        <div className="space-y-10">
          {from === mondayOf(today) && todays.length > 0 && (
            <section aria-labelledby="today">
              <h2 id="today" className="mb-3 text-[18px] font-bold">
                Today
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {todays.map((i) => (
                  <li key={`${i.sessionId ?? i.slotId}`} className="border border-l-4 border-line border-l-jade bg-white p-4">
                    <p className="text-[14px] font-semibold tabular-nums text-jade">
                      {i.startTime}–{i.endTime}
                    </p>
                    <Link href={`/instructor/classes/${i.classId}`} className="font-semibold hover:text-jade hover:underline">
                      {i.className}
                    </Link>
                    {i.title && <p className="text-[14px] text-muted">{i.title}</p>}
                    <p className="mt-1 flex items-center gap-1 text-[14px] text-muted">
                      {i.room ? <MapPin className="size-4" aria-hidden /> : <Video className="size-4" aria-hidden />}
                      {i.room?.name ?? 'Online'}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <TakeAttendanceButton item={i} />
                      {i.meetingUrl && (
                        <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
                          <Video className="size-4" aria-hidden /> Start the online class
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[18px] font-bold">Week</h2>
              <WeekNav from={from} onChange={setFrom} />
            </div>
            {week.isLoading ? <LoadingBlock rows={5} /> : week.error ? <ErrorState message={errorMessage(week.error)} onRetry={() => week.refetch()} /> : <WeekView from={from} items={week.data?.items ?? []} onSelect={setSelected} />}
          </section>
          <section>
            <h2 className="mb-3 text-[18px] font-bold">Classes</h2>
            {classes.isLoading ? (
              <LoadingBlock rows={3} />
            ) : classes.error ? (
              <ErrorState message={errorMessage(classes.error)} onRetry={() => classes.refetch()} />
            ) : (
              <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {[...active, ...(classes.data ?? []).filter((c) => !c.isActive)].map((c) => (
                  <li key={c.id}>
                    <Link href={`/instructor/classes/${c.id}`} className="block h-full border border-line bg-white p-5 transition-colors hover:border-jade">
                      <p className="text-[13px] text-muted">
                        {c.program.name} · {c.branch.name}
                      </p>
                      <h3 className="mt-1 text-[17px] font-bold">{c.name}</h3>
                      <p className="mt-2 flex flex-wrap gap-1.5">
                        <Badge tone={c.mode === 'IN_PERSON' ? 'neutral' : 'info'}>{MODE_LABEL[c.mode]}</Badge>
                        {!c.isActive && <Badge>Inactive</Badge>}
                      </p>
                      <p className="mt-3 text-[14px] text-muted">{c.slots.length ? c.slots.map((s) => `${WEEKDAY_SHORT[s.weekday]} ${s.startTime}`).join(', ') : 'No weekly times yet'}</p>
                      <p className="mt-1 flex items-center gap-1 text-[14px] text-muted">
                        <Users className="size-4" aria-hidden /> {c.students} {c.students === 1 ? 'student' : 'students'}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {selected && <SessionDialog key={`${selected.sessionId}-${selected.date}`} item={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
