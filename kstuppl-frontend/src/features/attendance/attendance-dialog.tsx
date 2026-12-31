'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, ErrorState, LoadingBlock, Notice } from '@/components/ui/display';
import { FormError, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { ATTENDANCE_KEYS } from '@/features/classes/keys';
import { dayText } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';
import { ATTENDANCE, ATTENDANCE_LABEL, ATTENDANCE_TONE, type AttendanceStatus, type SessionAttendance } from './types';

const PILL: Record<AttendanceStatus, string> = {
  PRESENT: 'peer-checked:border-success peer-checked:bg-success peer-checked:text-white',
  LATE: 'peer-checked:border-warning peer-checked:bg-warning peer-checked:text-white',
  ABSENT: 'peer-checked:border-danger peer-checked:bg-danger peer-checked:text-white',
  EXCUSED: 'peer-checked:border-info peer-checked:bg-info peer-checked:text-white',
};

type Draft = Record<string, { status: AttendanceStatus; note: string }>;

/** HH:MM in Addis Ababa time. */
const clockText = (at: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));

/**
 * The attendance list of one session. Everyone starts as Present, so the teacher only taps the
 * exceptions; once students have checked in from their phones, those who did not start as Absent.
 * Students who left the class but were marked before stay on the list. The list refreshes live as
 * students check in; lines the teacher already changed keep the teacher's choice.
 */
export function AttendanceDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['session-attendance', sessionId], queryFn: () => api.get<SessionAttendance>(`class-sessions/${sessionId}/attendance`) });
  if (q.data) return <AttendanceForm data={q.data} onClose={onClose} />;
  return (
    <Dialog open onOpenChange={onClose} size="lg" title="Attendance">
      {q.isLoading ? <LoadingBlock rows={5} /> : <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />}
    </Dialog>
  );
}

function AttendanceForm({ data, onClose }: { data: SessionAttendance; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  // Only the teacher's own changes are kept here; every other line follows the latest data.
  const [edits, setEdits] = useState<Draft>({});
  const unmarked: AttendanceStatus = data.checkedIn > 0 && !data.taken ? 'ABSENT' : 'PRESENT';
  const draft: Draft = Object.fromEntries(data.students.filter((s) => s.inClass || s.status).map((s) => [s.registrationId, edits[s.registrationId] ?? { status: s.status ?? unmarked, note: s.note ?? '' }]));
  const set = (id: string, patch: Partial<Draft[string]>) => setEdits({ ...edits, [id]: { ...draft[id], ...patch } });
  const m = useMutation({
    mutationFn: () =>
      api.put<{ saved: number }>(`class-sessions/${data.session.id}/attendance`, { marks: Object.entries(draft).map(([registrationId, d]) => ({ registrationId, status: d.status, note: d.status === 'PRESENT' ? null : d.note.trim() || null })) }),
    onSuccess: (r) => {
      for (const key of ATTENDANCE_KEYS) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(data.taken ? (r.saved ? 'Attendance corrected' : 'Nothing changed') : 'Attendance saved');
      onClose();
    },
  });
  const rows = data.students.filter((s) => draft[s.registrationId]);
  const counts = ATTENDANCE.map((status) => [status, rows.filter((s) => draft[s.registrationId].status === status).length] as const).filter(([, n]) => n);

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title={`Attendance: ${data.session.className}`}
      description={`${dayText(data.session.date)}, ${data.session.startTime}–${data.session.endTime}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {data.canEdit ? 'Cancel' : 'Close'}
          </Button>
          {data.canEdit && rows.length > 0 && (
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              {data.taken ? 'Save changes' : 'Save attendance'}
            </Button>
          )}
        </>
      }
    >
      {rows.length ? (
        <div className="space-y-4">
          {!data.canEdit && data.reason && <Notice tone="info">{data.reason}</Notice>}
          {data.canEdit && data.editableUntil && <p className="text-[13px] text-muted">You can change this list until {dayText(data.editableUntil)}. After that, ask the office.</p>}
          {data.checkedIn > 0 && !data.taken && (
            <Notice tone="info">
              {data.checkedIn === 1 ? '1 student' : `${data.checkedIn} students`} checked in from their phone. Students who did not check in start as Absent. Check the list and press Save attendance.
            </Notice>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-wrap gap-1.5" aria-live="polite">
              {counts.map(([status, n]) => (
                <Badge key={status} tone={ATTENDANCE_TONE[status]}>
                  {n} {ATTENDANCE_LABEL[status].toLowerCase()}
                </Badge>
              ))}
            </p>
            {data.canEdit && (
              <Button variant="secondary" size="sm" onClick={() => setEdits(Object.fromEntries(Object.keys(draft).map((id) => [id, { status: 'PRESENT', note: '' }])))}>
                <CheckCheck /> Everyone present
              </Button>
            )}
          </div>
          <FormError message={m.error ? errorMessage(m.error) : null} />
          <ul className="divide-y divide-line border border-line">
            {rows.map((s) => {
              const d = draft[s.registrationId];
              return (
                <li key={s.registrationId} className="px-3 py-3">
                  <fieldset disabled={!data.canEdit} className="grid gap-2 md:grid-cols-[1fr_auto] md:items-center">
                    <legend className="contents">
                      <span className="font-semibold">{s.fullName}</span>
                      <span className="ml-2 text-[13px] text-muted">
                        {s.studentNo}
                        {!s.inClass && ' · left the class'}
                      </span>
                      {s.checkInAt && (
                        <span className="block text-[13px] text-muted">
                          Checked in {clockText(s.checkInAt)}
                          {s.checkOutAt ? ` · out ${clockText(s.checkOutAt)}` : ''}
                          {s.self ? ' (by the student)' : ''}
                        </span>
                      )}
                    </legend>
                    <div className="grid grid-cols-4 gap-1 md:w-[360px]" role="radiogroup" aria-label={`${s.fullName}: attendance`}>
                      {ATTENDANCE.map((status) => (
                        <label key={status} className="cursor-pointer">
                          <input type="radio" className="peer sr-only" name={`a-${s.registrationId}`} checked={d.status === status} onChange={() => set(s.registrationId, { status })} aria-label={`${s.fullName}: ${ATTENDANCE_LABEL[status]}`} />
                          <span
                            className={cn(
                              'flex h-9 items-center justify-center border border-line-strong bg-white text-[13px] font-semibold text-muted peer-focus-visible:outline-2 peer-focus-visible:outline-jade peer-disabled:cursor-default',
                              PILL[status],
                            )}
                          >
                            {ATTENDANCE_LABEL[status]}
                          </span>
                        </label>
                      ))}
                    </div>
                    {d.status !== 'PRESENT' && (
                      <Input aria-label={`Note for ${s.fullName}`} placeholder="Note (optional), for example: sick" value={d.note} maxLength={300} onChange={(e) => set(s.registrationId, { note: e.target.value })} className="h-9 md:col-span-2" />
                    )}
                  </fieldset>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-muted">This class has no students yet.</p>
      )}
    </Dialog>
  );
}
