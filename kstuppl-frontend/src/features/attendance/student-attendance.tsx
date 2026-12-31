'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Badge, ErrorState, LoadingBlock } from '@/components/ui/display';
import { dayText } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { Rate } from './class-attendance';
import { ATTENDANCE_TONE, type AttendanceStatus, type StudentAttendance, type Summary } from './types';

interface Labels {
  overall: string;
  classes: string;
  recent: string;
  none: string;
  status: (s: AttendanceStatus) => string;
  counts: (s: Summary) => string;
  /** "Checked in 14:03 · out 15:58" */
  times: (checkIn: string, checkOut: string | null) => string;
}

/** HH:MM in Addis Ababa time. */
const clockText = (at: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));

const ENGLISH: Labels = {
  overall: 'Overall attendance',
  classes: 'By class',
  recent: 'Latest sessions',
  none: 'No attendance has been taken for this student yet.',
  status: (s) => ({ PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused' })[s],
  counts: (s) => [`${s.present} present`, `${s.late} late`, `${s.absent} absent`, `${s.excused} excused`].join(' · '),
  times: (i, o) => `Checked in ${clockText(i)}${o ? ` · out ${clockText(o)}` : ''}`,
};

function AttendanceView({ data, labels }: { data: StudentAttendance; labels: Labels }) {
  if (!data.recent.length) return <p className="text-muted">{labels.none}</p>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[14px] text-muted">{labels.overall}</span>
        <Rate summary={data.summary} className="font-heading text-[24px]" />
        <span className="text-[14px] text-muted">{labels.counts(data.summary)}</span>
      </div>
      {data.classes.length > 1 && (
        <div>
          <h3 className="mb-2 text-[15px] font-semibold">{labels.classes}</h3>
          <ul className="divide-y divide-line border border-line bg-white">
            {data.classes.map((c) => (
              <li key={c.classId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[14px]">
                <span>
                  <span className="font-semibold">{c.className}</span> <span className="text-muted">· {c.program}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-muted">{labels.counts(c.summary)}</span>
                  <Rate summary={c.summary} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-2 text-[15px] font-semibold">{labels.recent}</h3>
        <ul className="divide-y divide-line border border-line bg-white" aria-label={labels.recent}>
          {data.recent.map((r, i) => (
            <li key={`${r.date}-${r.startTime}-${i}`} className="flex items-start justify-between gap-3 px-4 py-3 text-[14px]">
              <div className="min-w-0">
                <p className="font-semibold">
                  {dayText(r.date)} <span className="font-normal tabular-nums text-muted">{r.startTime}</span>
                </p>
                <p className="text-muted">
                  {r.className}
                  {r.topic && ` · ${r.topic}`}
                </p>
                {r.checkInAt && <p className="mt-0.5 text-[13px] tabular-nums text-muted">{labels.times(r.checkInAt, r.checkOutAt)}</p>}
                {r.note && <p className="mt-0.5 text-[13px] text-muted">{r.note}</p>}
              </div>
              <Badge tone={ATTENDANCE_TONE[r.status]} className="shrink-0">
                {labels.status(r.status)}
              </Badge>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The Attendance tab of the office's student record. */
export function StudentAttendanceTab({ studentId }: { studentId: string }) {
  const q = useQuery({ queryKey: ['student-attendance', studentId], queryFn: () => api.get<StudentAttendance>(`admin/students/${studentId}/attendance`) });
  if (q.isLoading) return <LoadingBlock rows={4} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  return <AttendanceView data={q.data} labels={ENGLISH} />;
}

/** A student's own attendance and history, on their Attendance page. */
export function MyAttendance() {
  const t = useTranslations('training.attendance');
  const q = useQuery({ queryKey: ['my-attendance'], queryFn: () => api.get<StudentAttendance | null>('me/attendance') });
  if (q.isLoading) return <LoadingBlock rows={4} />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const labels: Labels = {
    overall: t('overall'),
    classes: t('classes'),
    recent: t('recent'),
    none: '',
    status: (s) => t(`status.${s}`),
    counts: (s) => t('counts', { present: s.present, late: s.late, absent: s.absent, excused: s.excused }),
    times: (i, o) => [t('checkedIn', { time: clockText(i) }), o ? t('checkedOut', { time: clockText(o) }) : null].filter(Boolean).join(' · '),
  };
  return (
    <section aria-labelledby="my-attendance">
      <h2 id="my-attendance" className="mb-1 text-[20px] font-bold">
        {t('title')}
      </h2>
      <p className="mb-4 text-[14px] text-muted">{t('lead')}</p>
      {q.data?.recent.length ? <AttendanceView data={q.data} labels={{ ...labels, recent: t('history') }} /> : <p className="border border-dashed border-line-strong bg-white px-4 py-6 text-center text-muted">{t('empty')}</p>}
    </section>
  );
}
