'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { todayIso, useOfficeOptions } from '@/features/office/shared';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { useRefreshClasses } from './session-dialog';
import { MODE_LABEL, WEEKDAY_LABEL, type ClassOptions, type ClassRow, type LearningMode, type Room, type Slot } from './types';

export const useClassOptions = () => useQuery({ queryKey: ['class-options'], queryFn: () => api.get<ClassOptions>('admin/classes/options'), staleTime: 60_000 });
export const useRooms = (branchId?: string, enabled = true) => useQuery({ queryKey: ['rooms', branchId ?? 'all'], queryFn: () => api.get<Room[]>('admin/rooms', { branchId }), enabled });

export function ClassDialog({ cls: c, onClose, onSaved }: { cls: ClassRow | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const { data: me } = useMe();
  const office = useOfficeOptions();
  const options = useClassOptions();
  const [f, setF] = useState({
    name: c?.name ?? '',
    programId: c?.programId ?? '',
    branchId: c?.branchId ?? me?.staffBranch?.id ?? '',
    teacherId: c?.teacherId ?? '',
    mode: c?.mode ?? ('IN_PERSON' as LearningMode),
    roomId: c?.roomId ?? '',
    meetingUrl: c?.meetingUrl ?? '',
    startsOn: c?.startsOn ?? todayIso(),
    endsOn: c?.endsOn ?? '',
    notes: c?.notes ?? '',
    isActive: c?.isActive ?? true,
  });
  const [shown, setShown] = useState<Record<string, string>>({});
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const rooms = (options.data?.rooms ?? []).filter((r) => r.branchId === f.branchId && (r.isActive || r.id === f.roomId));
  const m = useMutation({
    mutationFn: (body: object) => (c ? api.patch<ClassRow>(`admin/classes/${c.id}`, body) : api.post<ClassRow>('admin/classes', body)),
    onSuccess: (saved) => {
      refresh();
      toast.success(c ? 'Class saved' : 'Class created');
      onClose();
      onSaved?.(saved.id);
    },
  });
  const fe = { ...(m.error instanceof ApiError ? m.error.fieldErrors : {}), ...shown };
  const submit = () => {
    const wrong: Record<string, string> = {};
    if (f.name.trim().length < 2) wrong.name = 'Enter a name, for example "Web Development – morning"';
    if (!f.programId) wrong.programId = 'Choose a program';
    if (!f.branchId) wrong.branchId = 'Choose a branch';
    if (!f.teacherId) wrong.teacherId = 'Choose a teacher';
    if (f.endsOn && f.endsOn < f.startsOn) wrong.endsOn = 'The end date is before the start date';
    setShown(wrong);
    if (Object.keys(wrong).length) return;
    m.mutate({
      name: f.name.trim(),
      programId: f.programId,
      branchId: f.branchId,
      teacherId: f.teacherId,
      mode: f.mode,
      roomId: f.mode === 'ONLINE' ? null : f.roomId || null,
      meetingUrl: f.mode === 'IN_PERSON' ? null : f.meetingUrl.trim() || null,
      startsOn: f.startsOn,
      endsOn: f.endsOn || null,
      notes: f.notes.trim() || null,
      isActive: f.isActive,
    });
  };

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title={c ? `Edit ${c.name}` : 'New class'}
      description="A class is a group of students of one program, at one branch, with one teacher."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={submit}>
            {c ? 'Save' : 'Create class'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <Field label="Name" error={fe.name}>
          {(x) => <Input {...x} value={f.name} maxLength={120} autoFocus onChange={(e) => set({ name: e.target.value })} placeholder="Web Development – morning" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Program" error={fe.programId}>
            {(x) => (
              <Select {...x} value={f.programId} onChange={(e) => set({ programId: e.target.value })}>
                <option value="">Choose…</option>
                {office.data?.programs
                  .filter((p) => p.isActive || p.id === f.programId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label="Branch" error={fe.branchId}>
            {(x) => (
              <Select {...x} value={f.branchId} disabled={Boolean(me?.staffBranch)} onChange={(e) => set({ branchId: e.target.value, roomId: '' })}>
                <option value="">Choose…</option>
                {office.data?.branches
                  .filter((b) => b.isActive || b.id === f.branchId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label="Teacher" error={fe.teacherId} hint={options.data && !options.data.teachers.length ? 'No teacher yet: invite one with the Instructor role in Users & invitations.' : undefined}>
            {(x) => (
              <Select {...x} value={f.teacherId} onChange={(e) => set({ teacherId: e.target.value })}>
                <option value="">Choose…</option>
                {options.data?.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="How it meets" error={fe.mode}>
            {(x) => (
              <Select {...x} value={f.mode} onChange={(e) => set({ mode: e.target.value as LearningMode })}>
                {Object.entries(MODE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {f.mode !== 'ONLINE' && (
            <Field label="Usual room" optional error={fe.roomId} hint={f.branchId && !rooms.length ? 'This branch has no rooms yet. Add them on the Rooms tab.' : undefined}>
              {(x) => (
                <Select {...x} value={f.roomId} onChange={(e) => set({ roomId: e.target.value })}>
                  <option value="">No room</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.capacity ? ` (${r.capacity} seats)` : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {f.mode !== 'IN_PERSON' && (
            <Field label="Meeting link" optional error={fe.meetingUrl} hint="Zoom, Google Meet or Jitsi. Students see it on their timetable.">
              {(x) => <Input {...x} type="url" value={f.meetingUrl} maxLength={500} placeholder="https://meet.google.com/…" onChange={(e) => set({ meetingUrl: e.target.value })} />}
            </Field>
          )}
          <Field label="Starts on" error={fe.startsOn}>
            {(x) => <Input {...x} type="date" value={f.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />}
          </Field>
          <Field label="Ends on" optional error={fe.endsOn}>
            {(x) => <Input {...x} type="date" value={f.endsOn} min={f.startsOn} onChange={(e) => set({ endsOn: e.target.value })} />}
          </Field>
        </div>
        <Field label="Notes" optional>
          {(x) => <Textarea {...x} rows={2} value={f.notes} maxLength={2000} onChange={(e) => set({ notes: e.target.value })} />}
        </Field>
        <Checkbox label="Active" description="Inactive classes leave the timetable. Their history is kept." checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
      </div>
    </Dialog>
  );
}

type SlotDraft = { key: number; weekday: string; startTime: string; endTime: string; title: string; roomId: string };
let draftKey = 0;
const draft = (s?: Slot): SlotDraft => ({ key: ++draftKey, weekday: String(s?.weekday ?? 1), startTime: s?.startTime ?? '08:00', endTime: s?.endTime ?? '10:00', title: s?.title ?? '', roomId: s?.roomId ?? '' });

/** The weekly pattern of a class. Saving replaces it; unchanged times keep their sessions. */
export function SlotsEditor({ cls, rooms }: { cls: ClassRow; rooms: Room[] }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const [rows, setRows] = useState(() => cls.slots.map(draft));
  const m = useMutation({
    mutationFn: () => api.put(`admin/classes/${cls.id}/slots`, { slots: rows.map((r) => ({ weekday: Number(r.weekday), startTime: r.startTime, endTime: r.endTime, title: r.title.trim() || null, roomId: r.roomId || null })) }),
    onSuccess: () => {
      refresh();
      toast.success('Timetable saved');
    },
  });
  const update = (key: number, patch: Partial<SlotDraft>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const usual = rooms.find((r) => r.id === cls.roomId)?.name;

  return (
    <div className="space-y-4">
      <p className="text-[14px] text-muted">The times this class meets every week. Each line can have its own subject and room; without a room it uses the class’s usual room{usual ? ` (${usual})` : ''}.</p>
      <FormError message={m.error ? errorMessage(m.error) : null} />
      {rows.length ? (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <fieldset key={r.key} className="grid items-end gap-3 border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-[150px_140px_140px_1fr_170px_auto]">
              <legend className="sr-only">Time {i + 1}</legend>
              <Field label="Day">
                {(x) => (
                  <Select {...x} value={r.weekday} onChange={(e) => update(r.key, { weekday: e.target.value })}>
                    {WEEKDAY_LABEL.slice(1).map((d, n) => (
                      <option key={d} value={n + 1}>
                        {d}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Starts">{(x) => <Input {...x} type="time" value={r.startTime} onChange={(e) => update(r.key, { startTime: e.target.value })} />}</Field>
              <Field label="Ends">{(x) => <Input {...x} type="time" value={r.endTime} onChange={(e) => update(r.key, { endTime: e.target.value })} />}</Field>
              <Field label="Subject" optional>
                {(x) => <Input {...x} value={r.title} maxLength={120} placeholder="HTML basics" onChange={(e) => update(r.key, { title: e.target.value })} />}
              </Field>
              {cls.mode !== 'ONLINE' ? (
                <Field label="Room" optional>
                  {(x) => (
                    <Select {...x} value={r.roomId} onChange={(e) => update(r.key, { roomId: e.target.value })}>
                      <option value="">Usual room</option>
                      {rooms
                        .filter((room) => room.isActive || room.id === r.roomId)
                        .map((room) => (
                          <option key={room.id} value={room.id}>
                            {room.name}
                          </option>
                        ))}
                    </Select>
                  )}
                </Field>
              ) : (
                <span className="hidden lg:block" />
              )}
              <Button variant="ghost" size="icon" aria-label={`Remove time ${i + 1}`} title="Remove" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                <Trash2 />
              </Button>
            </fieldset>
          ))}
        </div>
      ) : (
        <p className="border border-dashed border-line-strong bg-white p-5 text-muted">No weekly times yet.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setRows([...rows, draft(rows.length ? { ...rows[rows.length - 1], id: '', weekday: Math.min(7, Number(rows[rows.length - 1].weekday) + 1), title: null, roomId: null } : undefined)])}>
          <Plus /> Add a time
        </Button>
        <Button loading={m.isPending} onClick={() => m.mutate()}>
          Save timetable
        </Button>
      </div>
    </div>
  );
}
