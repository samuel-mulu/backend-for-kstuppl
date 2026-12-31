'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, Video } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/display';
import { useToast } from '@/components/ui/toast';
import { ATTENDANCE_KEYS } from '@/features/classes/keys';
import { api, errorMessage } from '@/lib/api/client';
import { ATTENDANCE_TONE, type AttendanceStatus } from './types';

interface Meeting {
  sessionId: string | null;
  slotId: string | null;
  classId: string;
  className: string;
  teacher: string;
  mode: 'IN_PERSON' | 'ONLINE' | 'HYBRID';
  meetingUrl: string | null;
  room: string | null;
  startTime: string;
  endTime: string;
  title: string | null;
  status: 'SCHEDULED' | 'CANCELLED' | 'DONE';
  opensAt: string;
  checkOutUntil: string;
  mark: { status: AttendanceStatus; checkInAt: string | null; checkOutAt: string | null; byTeacher: boolean } | null;
  canCheckIn: boolean;
  canCheckOut: boolean;
}
interface Today {
  date: string;
  now: string;
  items: Meeting[];
}

const clockText = (at: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
const plus = (hhmm: string, minutes: number) => {
  const total = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
/** Matches the server: after the start plus this many minutes a check-in counts as late. */
const LATE_AFTER = 10;

/** Today's class meetings of a student, with Check in and Check out. Hidden on days without classes. */
export function ClassCheckIn({ className, showEmpty }: { className?: string; /** Say so on days without classes, instead of hiding. */ showEmpty?: boolean }) {
  const t = useTranslations('training.checkIn');
  const empty = useTranslations('training.attendance')('noClassesToday');
  const q = useQuery({ queryKey: ['my-check-in'], queryFn: () => api.get<Today>('me/check-in'), refetchInterval: 60_000 });
  if (!q.data?.items.length)
    return showEmpty && q.data ? (
      <section aria-labelledby="class-check-in" className={className}>
        <h2 id="class-check-in" className="mb-2 text-[20px] font-bold">
          {t('title')}
        </h2>
        <p className="border border-dashed border-line-strong bg-white px-4 py-6 text-center text-muted">{empty}</p>
      </section>
    ) : null;
  return (
    <section aria-labelledby="class-check-in" className={className}>
      <h2 id="class-check-in" className="text-[20px] font-bold">
        {t('title')}
      </h2>
      <p className="mb-4 text-[14px] text-muted">{t('lead')}</p>
      <ul className="grid gap-3 lg:grid-cols-2">
        {q.data.items.map((m) => (
          <MeetingCard key={m.sessionId ?? `${m.classId}:${m.slotId}`} meeting={m} now={q.data.now} />
        ))}
      </ul>
    </section>
  );
}

function MeetingCard({ meeting: m, now }: { meeting: Meeting; now: string }) {
  const t = useTranslations('training.checkIn');
  const qc = useQueryClient();
  const toast = useToast();
  const done = (data: Today) => {
    qc.setQueryData(['my-check-in'], data);
    for (const key of ATTENDANCE_KEYS) void qc.invalidateQueries({ queryKey: [key] });
  };
  const checkIn = useMutation({
    mutationFn: () => api.post<Today>('me/check-in', { classId: m.classId, sessionId: m.sessionId, slotId: m.slotId }),
    onSuccess: done,
    onError: (e) => toast.error(t('failed'), errorMessage(e)),
  });
  const checkOut = useMutation({
    mutationFn: () => api.post<Today>('me/check-out', { sessionId: m.sessionId }),
    onSuccess: done,
    onError: (e) => toast.error(t('failed'), errorMessage(e)),
  });

  const cancelled = m.status === 'CANCELLED';
  let line: string | null = null;
  if (cancelled) line = t('cancelled');
  else if (m.mark?.byTeacher && !m.mark.checkInAt) line = t('byTeacher', { status: t(`status.${m.mark.status}`) });
  else if (m.mark?.checkInAt) line = [t('checkedIn', { time: clockText(m.mark.checkInAt) }), m.mark.checkOutAt ? t('checkedOut', { time: clockText(m.mark.checkOutAt) }) : null].filter(Boolean).join(' · ');
  else if (now < m.opensAt) line = t('opensAt', { time: m.opensAt });
  else if (!m.canCheckIn) line = t('closed');
  else line = t('lateAfter', { time: plus(m.startTime, LATE_AFTER) });

  return (
    <li className="flex flex-col gap-3 border border-line bg-white p-4" aria-label={`${m.className}, ${m.startTime}–${m.endTime}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-heading text-[18px] font-bold tabular-nums">
            {m.startTime}–{m.endTime}
          </p>
          <p className="font-semibold">{m.className}</p>
          <p className="text-[13px] text-muted">{[m.title, m.room ? t('room', { name: m.room }) : m.mode === 'ONLINE' ? t('online') : null].filter(Boolean).join(' · ')}</p>
        </div>
        {m.mark && !cancelled && <Badge tone={ATTENDANCE_TONE[m.mark.status]}>{t(`status.${m.mark.status}`)}</Badge>}
      </div>
      <p className="text-[14px] text-muted" aria-live="polite">
        {line}
      </p>
      <div className="flex flex-wrap gap-2">
        {m.canCheckIn && (
          <Button loading={checkIn.isPending} onClick={() => checkIn.mutate()}>
            <LogIn /> {t('checkIn')}
          </Button>
        )}
        {m.canCheckOut && (
          <Button variant="secondary" loading={checkOut.isPending} onClick={() => checkOut.mutate()}>
            <LogOut /> {t('checkOut')}
          </Button>
        )}
        {m.meetingUrl && !cancelled && (
          <Button asChild variant="ghost">
            <a href={m.meetingUrl} target="_blank" rel="noopener noreferrer">
              <Video /> {t('join')}
            </a>
          </Button>
        )}
      </div>
    </li>
  );
}
