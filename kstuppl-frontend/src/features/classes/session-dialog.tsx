'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, MapPin, Video } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, Notice } from '@/components/ui/display';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { dayText, todayIso } from '@/features/office/shared';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { AttendanceDialog } from '@/features/attendance/attendance-dialog';
import { CLASS_KEYS } from './keys';
import type { Occurrence, Room } from './types';

export function useRefreshClasses() {
  const qc = useQueryClient();
  return () => {
    for (const key of CLASS_KEYS) void qc.invalidateQueries({ queryKey: [key] });
  };
}

/** Turns a meeting of the weekly pattern into a real session first, so it can be changed. */
async function sessionId(item: Occurrence) {
  if (item.sessionId) return item.sessionId;
  return (
    await api.post<{ id: string }>(`classes/${item.classId}/sessions/ensure`, {
      slotId: item.slotId,
      date: item.date,
    })
  ).id;
}

/**
 * One meeting: cancel it, bring it back, move it or note its topic. Teachers and staff use the same
 * dialog; only staff get the room list, because rooms are managed by the office.
 */
export function SessionDialog({ item, rooms, canChange = true, onClose }: { item: Occurrence; rooms?: Room[]; canChange?: boolean; onClose: () => void }) {
  const [taking, setTaking] = useState<string | null>(null);
  if (taking) return <AttendanceDialog sessionId={taking} onClose={onClose} />;
  return <SessionForm item={item} rooms={rooms} canChange={canChange} onClose={onClose} onAttendance={setTaking} />;
}

/** `canChange` is false for attendance staff, who may take attendance but not move or cancel classes. */
function SessionForm({ item, rooms, canChange, onClose, onAttendance }: { item: Occurrence; rooms?: Room[]; canChange: boolean; onClose: () => void; onAttendance: (sessionId: string) => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const past = item.date < todayIso();
  const [f, setF] = useState({
    date: item.date,
    startTime: item.startTime,
    endTime: item.endTime,
    roomId: item.room?.id ?? '',
    topic: item.title ?? '',
    note: item.note ?? '',
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: async (body: object) => api.patch(`class-sessions/${await sessionId(item)}`, body),
    onSuccess: (_, body) => {
      refresh();
      toast.success('status' in body ? (body.status === 'CANCELLED' ? 'Class cancelled. Students with an account were told.' : 'Class is back on') : 'Session saved');
      onClose();
    },
  });
  const opening = useMutation({
    mutationFn: () => sessionId(item),
    onSuccess: onAttendance,
    onError: (e) => toast.error('Attendance could not be opened', errorMessage(e)),
  });
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  const cancelled = item.status === 'CANCELLED';
  const held = item.status === 'DONE';
  const attendance = !cancelled && item.date <= todayIso() && (
    <Button variant={held ? 'secondary' : 'primary'} loading={opening.isPending} onClick={() => opening.mutate()}>
      <ClipboardCheck /> {held ? 'Attendance' : 'Take attendance'}
    </Button>
  );
  const save = () => {
    const body: Record<string, unknown> = {
      topic: f.topic.trim() || null,
      note: f.note.trim() || null,
    };
    if (f.date !== item.date) body.date = f.date;
    if (f.startTime !== item.startTime) body.startTime = f.startTime;
    if (f.endTime !== item.endTime) body.endTime = f.endTime;
    if (rooms && item.mode !== 'ONLINE' && f.roomId !== (item.room?.id ?? '')) body.roomId = f.roomId || null;
    m.mutate(body);
  };

  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={item.className}
      description={`${dayText(item.date)}, ${item.startTime}–${item.endTime}`}
      footer={
        !canChange ? (
          attendance || (
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          )
        ) : held ? (
          <>
            {attendance}
            <Button
              loading={m.isPending}
              onClick={() =>
                m.mutate({
                  topic: f.topic.trim() || null,
                  note: f.note.trim() || null,
                })
              }
            >
              Save topic
            </Button>
          </>
        ) : (
          <>
            {attendance}
            {cancelled ? (
              <Button variant="secondary" loading={m.isPending} onClick={() => m.mutate({ status: 'SCHEDULED' })} disabled={past}>
                Bring the class back
              </Button>
            ) : (
              <Button variant="danger-outline" loading={m.isPending} onClick={() => m.mutate({ status: 'CANCELLED' })} disabled={past}>
                Cancel this class
              </Button>
            )}
            {!cancelled && (
              <Button loading={m.isPending} onClick={save}>
                Save
              </Button>
            )}
          </>
        )
      }
    >
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-[14px] text-muted">
          {item.room ? <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Video className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span className="min-w-0">
            {item.room?.name ?? 'Online'} · {item.teacher.name} · {item.program.name}
          </span>
        </p>
        {(cancelled || item.moved || item.extra) && (
          <p className="flex flex-wrap gap-1.5">
            {cancelled && <Badge tone="danger">Cancelled</Badge>}
            {item.moved && <Badge tone="warning">Moved</Badge>}
            {item.extra && <Badge tone="info">Extra</Badge>}
          </p>
        )}
        {item.meetingUrl && (
          <a href={item.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-jade hover:underline">
            <Video className="size-4" aria-hidden /> Open meeting link
          </a>
        )}
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        {held ? (
          <Notice tone="success">Attendance was taken, so this session counts as held.{canChange && ' You can still correct the list or note its topic.'}</Notice>
        ) : (
          canChange && past && <Notice tone="info">This date has passed, so the class can no longer be moved or cancelled. You can still note its topic.</Notice>
        )}
        {canChange && !cancelled && (
          <>
            {!held && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Date" error={fe.date}>
                  {(x) => <Input {...x} type="date" min={todayIso()} value={f.date} disabled={past} onChange={(e) => set({ date: e.target.value })} />}
                </Field>
                <Field label="Starts" error={fe.startTime}>
                  {(x) => <Input {...x} type="time" value={f.startTime} disabled={past} onChange={(e) => set({ startTime: e.target.value })} />}
                </Field>
                <Field label="Ends" error={fe.endTime}>
                  {(x) => <Input {...x} type="time" value={f.endTime} disabled={past} onChange={(e) => set({ endTime: e.target.value })} />}
                </Field>
              </div>
            )}
            {!held && rooms && item.mode !== 'ONLINE' && (
              <Field label="Room" error={fe.roomId}>
                {(x) => (
                  <Select {...x} value={f.roomId} disabled={past} onChange={(e) => set({ roomId: e.target.value })}>
                    <option value="">No room</option>
                    {rooms
                      .filter((r) => r.isActive || r.id === f.roomId)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            )}
            <Field label="Topic" optional hint="What this session covers, shown to students">
              {(x) => <Input {...x} value={f.topic} maxLength={200} onChange={(e) => set({ topic: e.target.value })} />}
            </Field>
            <Field label="Note for students" optional>
              {(x) => <Textarea {...x} rows={2} value={f.note} maxLength={1000} onChange={(e) => set({ note: e.target.value })} />}
            </Field>
            {!past && !held && <p className="text-[13px] text-muted">If you change the date or time, students with an account get a notification. A clash with another class of the teacher or room is refused.</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Adds a meeting outside the weekly pattern, such as a revision class. */
export function ExtraSessionDialog({ classId, rooms, defaultRoomId, online, onClose }: { classId: string; rooms?: Room[]; defaultRoomId?: string | null; online: boolean; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const [f, setF] = useState({
    date: todayIso(),
    startTime: '08:00',
    endTime: '10:00',
    roomId: defaultRoomId ?? '',
    topic: '',
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: () =>
      api.post(`classes/${classId}/sessions`, {
        date: f.date,
        startTime: f.startTime,
        endTime: f.endTime,
        topic: f.topic.trim() || null,
        ...(rooms && !online ? { roomId: f.roomId || null } : {}),
      }),
    onSuccess: () => {
      refresh();
      toast.success('Extra session added. Students with an account were told.');
      onClose();
    },
  });
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title="Add an extra session"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            Add session
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" error={fe.date}>
            {(x) => <Input {...x} type="date" min={todayIso()} value={f.date} onChange={(e) => set({ date: e.target.value })} />}
          </Field>
          <Field label="Starts" error={fe.startTime}>
            {(x) => <Input {...x} type="time" value={f.startTime} onChange={(e) => set({ startTime: e.target.value })} />}
          </Field>
          <Field label="Ends" error={fe.endTime}>
            {(x) => <Input {...x} type="time" value={f.endTime} onChange={(e) => set({ endTime: e.target.value })} />}
          </Field>
        </div>
        {rooms && !online && (
          <Field label="Room" error={fe.roomId}>
            {(x) => (
              <Select {...x} value={f.roomId} onChange={(e) => set({ roomId: e.target.value })}>
                <option value="">No room</option>
                {rooms
                  .filter((r) => r.isActive)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Topic" optional>
          {(x) => <Input {...x} value={f.topic} maxLength={200} onChange={(e) => set({ topic: e.target.value })} />}
        </Field>
      </div>
    </Dialog>
  );
}
