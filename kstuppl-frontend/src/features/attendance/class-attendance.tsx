'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/display';
import { DateRange } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';
import { AttendanceDialog } from './attendance-dialog';
import { ATTENDANCE_LABEL, ATTENDANCE_LETTER, type AttendanceStatus, type ClassAttendance, type Summary } from './types';

const CELL: Record<AttendanceStatus, string> = { PRESENT: 'bg-[#e7f4ec] text-success', LATE: 'bg-[#fdf3e3] text-warning', ABSENT: 'bg-[#fdecec] text-danger', EXCUSED: 'bg-[#e8eefc] text-info' };
const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "92%", coloured when it is low enough to need attention. */
export function Rate({ summary, className }: { summary: Summary; className?: string }) {
  if (summary.rate === null) return <span className={cn('text-muted', className)}>—</span>;
  return <span className={cn('font-semibold tabular-nums', summary.rate < 75 ? 'text-danger' : summary.rate < 90 ? 'text-warning' : 'text-success', className)}>{summary.rate}%</span>;
}

export const summaryText = (s: Summary) => [`${s.present} present`, s.late && `${s.late} late`, `${s.absent} absent`, s.excused && `${s.excused} excused`].filter(Boolean).join(' · ');

/** Students by held sessions of one class. Click a date to open or correct that list. */
export function ClassAttendanceGrid({ classId }: { classId: string }) {
  const [range, setRange] = useState({ from: '', to: '' });
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['class-attendance', classId, range], queryFn: () => api.get<ClassAttendance>(`classes/${classId}/attendance`, range) });
  const d = q.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DateRange label="Sessions" from={range.from || d?.from || ''} to={range.to || d?.to || ''} onFrom={(from) => setRange({ ...range, from })} onTo={(to) => setRange({ ...range, to })} />
        {d && d.sessions.length > 0 && (
          <p className="text-[14px]">
            Class attendance <Rate summary={d.summary} /> <span className="text-muted">({summaryText(d.summary)})</span>
          </p>
        )}
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={5} />
      ) : q.error || !d ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !d.sessions.length ? (
        <EmptyState title="No attendance yet" description="Open a session on the Sessions tab and choose Take attendance. Held sessions appear here." />
      ) : (
        <div className="overflow-x-auto border border-line bg-white">
          <table className="w-full border-collapse text-[14px]">
            <thead className="bg-paper text-[12px] text-muted">
              <tr>
                <th scope="col" className="sticky left-0 z-10 min-w-48 border-b border-r border-line bg-paper px-3 py-2 text-left font-semibold uppercase tracking-[0.06em]">
                  Student
                </th>
                <th scope="col" className="border-b border-r border-line px-3 py-2 text-right font-semibold uppercase tracking-[0.06em]">
                  Rate
                </th>
                {d.sessions.map((s) => (
                  <th key={s.id} scope="col" className="border-b border-line px-1 py-1 font-semibold">
                    <button type="button" className="w-full whitespace-nowrap px-1 py-1 hover:text-jade hover:underline" title={s.topic ? `${s.topic}: open the list` : 'Open the list'} onClick={() => setOpen(s.id)}>
                      {short(s.date)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.students.map((st) => (
                <tr key={st.registrationId}>
                  <th scope="row" className="sticky left-0 z-10 border-r border-line bg-white px-3 py-2 text-left font-normal">
                    <span className="font-semibold">{st.fullName}</span>
                    <span className="block text-[12px] text-muted">
                      {st.studentNo}
                      {!st.inClass && ' · left'}
                    </span>
                  </th>
                  <td className="border-r border-line px-3 py-2 text-right" title={summaryText(st.summary)}>
                    <Rate summary={st.summary} />
                  </td>
                  {d.sessions.map((s) => {
                    const status = st.marks[s.id];
                    return (
                      <td key={s.id} className="px-1 py-1 text-center">
                        {status ? (
                          <span className={cn('inline-flex size-7 items-center justify-center text-[12px] font-bold', CELL[status])} title={ATTENDANCE_LABEL[status]}>
                            <span aria-hidden>{ATTENDANCE_LETTER[status]}</span>
                            <span className="sr-only">{ATTENDANCE_LABEL[status]}</span>
                          </span>
                        ) : (
                          <span className="text-muted" aria-label="Not marked">
                            ·
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[13px] text-muted">P present · L late · A absent · E excused. The rate counts present and late out of all sessions except excused ones.</p>
      {open && <AttendanceDialog sessionId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
