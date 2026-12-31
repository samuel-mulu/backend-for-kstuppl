'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarPlus, MessagesSquare, Pencil, Search, UserPlus, Video, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { FormError, Input } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { dayText, phoneText, StudyBadge, todayIso } from '@/features/office/shared';
import { ClassAttendanceGrid } from '@/features/attendance/class-attendance';
import { LibraryBrowser } from '@/features/library/library-page';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { ClassDialog, SlotsEditor, useRooms } from './class-form';
import { ExtraSessionDialog, SessionDialog, useRefreshClasses } from './session-dialog';
import { MODE_LABEL, WEEKDAY_LABEL, type ClassDetail, type ClassMember, type Occurrence, type Room, type Week } from './types';
import { addDays, mondayOf, WeekNav, WeekView } from './week-view';

/** Opens the class's chat: the teacher and students talk there; staff can watch over it. */
function ClassChatButton({ classId, chatPath }: { classId: string; chatPath: string }) {
  const router = useRouter();
  const toast = useToast();
  const open = useMutation({
    mutationFn: () => api.post<{ id: string }>(`chat/classes/${classId}`),
    onSuccess: (c) => router.push(`${chatPath}?c=${c.id}`),
    onError: (e) => toast.error('The chat could not be opened', errorMessage(e)),
  });
  return (
    <Button variant="secondary" loading={open.isPending} onClick={() => open.mutate()}>
      <MessagesSquare /> Class chat
    </Button>
  );
}

/** A class page for managing staff (everything) and its teacher (students to read, sessions to change). */
export function ClassPage({ id, back }: { id: string; back: { href: string; label: string } }) {
  const q = useQuery({ queryKey: ['class', id], queryFn: () => api.get<ClassDetail>(`classes/${id}`) });
  const [editing, setEditing] = useState(false);
  const c = q.data;
  const rooms = useRooms(c?.branchId, Boolean(c?.canManage));

  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !c) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  return (
    <>
      <Link href={back.href} className="mb-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" /> {back.label}
      </Link>
      <PageHeader
        eyebrow={c.program.name}
        title={c.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{c.branch.name}</span>
            <span>Teacher: {c.teacher.name}</span>
            <span>
              {dayText(c.startsOn)} – {c.endsOn ? dayText(c.endsOn) : 'no end date'}
            </span>
            {c.room && <span>Room: {c.room.name}</span>}
          </span>
        }
        actions={
          <>
            <ClassChatButton classId={c.id} chatPath={back.href.startsWith('/instructor') ? '/instructor/chat' : '/admin/chat'} />
            {c.canManage && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil /> Edit class
              </Button>
            )}
          </>
        }
      />
      <p className="-mt-3 mb-6 flex flex-wrap items-center gap-2">
        <Badge tone="jade">{MODE_LABEL[c.mode]}</Badge>
        {!c.isActive && <Badge>Inactive</Badge>}
        {c.meetingUrl && (
          <a href={c.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
            <Video className="size-4" aria-hidden /> Meeting link
          </a>
        )}
      </p>
      <Tabs defaultValue="sessions">
        <TabsList>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="students">Students ({c.students})</TabsTrigger>
          <TabsTrigger value="timetable">Weekly timetable</TabsTrigger>
          <TabsTrigger value="materials">Materials</TabsTrigger>
        </TabsList>
        <TabsContent value="sessions">
          <Sessions cls={c} rooms={c.canManage ? rooms.data : undefined} />
        </TabsContent>
        <TabsContent value="attendance">
          <ClassAttendanceGrid classId={c.id} />
        </TabsContent>
        <TabsContent value="students">
          <Students cls={c} />
        </TabsContent>
        <TabsContent value="timetable">
          {c.canManage ? (
            <SlotsEditor key={c.slots.map((s) => s.id).join()} cls={c} rooms={rooms.data ?? []} />
          ) : c.slots.length ? (
            <ul className="divide-y divide-line border border-line bg-white">
              {c.slots.map((s) => (
                <li key={s.id} className="flex flex-wrap gap-x-4 px-4 py-3">
                  <span className="w-28 font-semibold">{WEEKDAY_LABEL[s.weekday]}</span>
                  <span className="tabular-nums">
                    {s.startTime}–{s.endTime}
                  </span>
                  {s.title && <span className="text-muted">{s.title}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">The office has not set weekly times yet.</p>
          )}
        </TabsContent>
        <TabsContent value="materials">
          <LibraryBrowser classId={c.id} />
        </TabsContent>
      </Tabs>
      {editing && <ClassDialog cls={c} onClose={() => setEditing(false)} />}
    </>
  );
}

function Sessions({ cls, rooms }: { cls: ClassDetail; rooms?: Room[] }) {
  const { data: me } = useMe();
  // Attendance staff see the sessions to take attendance, but only class staff and the teacher change them.
  const canChange = cls.canManage || me?.id === cls.teacherId;
  const [from, setFrom] = useState(() => mondayOf(todayIso()));
  const [selected, setSelected] = useState<Occurrence | null>(null);
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['class-sessions', cls.id, from], queryFn: () => api.get<Week>(`classes/${cls.id}/sessions`, { from, to: addDays(from, 6) }) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <WeekNav from={from} onChange={setFrom} />
        {cls.isActive && canChange && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <CalendarPlus /> Extra session
          </Button>
        )}
      </div>
      {q.isLoading ? <LoadingBlock rows={4} /> : q.error ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} /> : <WeekView from={from} items={q.data?.items ?? []} onSelect={setSelected} />}
      <p className="text-[13px] text-muted">Click a session to take attendance, cancel it, move it or note its topic.</p>
      {selected && <SessionDialog key={`${selected.sessionId}-${selected.date}`} item={selected} rooms={rooms} canChange={canChange} onClose={() => setSelected(null)} />}
      {adding && <ExtraSessionDialog classId={cls.id} rooms={rooms} defaultRoomId={cls.roomId} online={cls.mode === 'ONLINE'} onClose={() => setAdding(false)} />}
    </div>
  );
}

function Students({ cls }: { cls: ClassDetail }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ClassMember | null>(null);
  const remove = useMutation({
    mutationFn: (m: ClassMember) => api.delete(`admin/classes/${cls.id}/members/${m.registrationId}`),
    onSuccess: () => {
      refresh();
      setRemoving(null);
    },
    onError: (e) => toast.error('Not removed', errorMessage(e)),
  });
  return (
    <div className="space-y-4">
      {cls.canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setAdding(true)}>
            <UserPlus /> Add students
          </Button>
        </div>
      )}
      {!cls.members.length ? (
        <EmptyState title="No students yet" description={cls.canManage ? `Add students registered for ${cls.program.name} at ${cls.branch.name}.` : 'The office adds the students of this class.'} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Student</Th>
              <Th className="hidden sm:table-cell">Phone</Th>
              <Th>Status</Th>
              <Th className="hidden md:table-cell">Account</Th>
              {cls.canManage && <Th className="text-right">Action</Th>}
            </tr>
          </THead>
          <TBody>
            {cls.members.map((m) => (
              <Tr key={m.registrationId}>
                <Td>
                  <span className="font-semibold">{m.fullName}</span>
                  <p className="text-[13px] text-muted">{m.studentNo}</p>
                </Td>
                <Td className="hidden whitespace-nowrap tabular-nums sm:table-cell">{phoneText(m.phone)}</Td>
                <Td>
                  <StudyBadge status={m.status} />
                </Td>
                <Td className="hidden md:table-cell">{m.hasAccount ? <Badge tone="success">Signs in</Badge> : <span className="text-muted">No account</span>}</Td>
                {cls.canManage && (
                  <Td className="text-right">
                    <Button variant="ghost" size="icon" aria-label={`Remove ${m.fullName}`} title="Remove from class" onClick={() => setRemoving(m)}>
                      <X />
                    </Button>
                  </Td>
                )}
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {adding && <AddStudents cls={cls} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.fullName ?? ''} from this class?`}
        description="The student keeps their program registration and payments."
        confirmLabel="Remove"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
}

interface Candidate {
  registrationId: string;
  status: ClassMember['status'];
  studentNo: string;
  fullName: string;
  phone: string | null;
  otherClasses: number;
}

function AddStudents({ cls, onClose }: { cls: ClassDetail; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const q = useQuery({ queryKey: ['class-candidates', cls.id, search], queryFn: () => api.get<Candidate[]>(`admin/classes/${cls.id}/candidates`, { search: search.trim() || undefined }) });
  const m = useMutation({
    mutationFn: () => api.post<{ added: number }>(`admin/classes/${cls.id}/members`, { registrationIds: [...chosen] }),
    onSuccess: (r) => {
      refresh();
      toast.success(`${r.added} ${r.added === 1 ? 'student' : 'students'} added`);
      onClose();
    },
  });
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };
  const rows = q.data ?? [];
  const allChosen = rows.length > 0 && rows.every((r) => chosen.has(r.registrationId));
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title="Add students"
      description={`Students registered for ${cls.program.name} at ${cls.branch.name} who are not in this class yet.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={!chosen.size} onClick={() => m.mutate()}>
            Add {chosen.size || ''} {chosen.size === 1 ? 'student' : 'students'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input aria-label="Search students" placeholder="Name, student ID or phone" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        {q.isLoading ? (
          <LoadingBlock rows={4} />
        ) : q.error ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th className="w-10">
                  <input type="checkbox" aria-label="Choose all" className="size-4 accent-jade" checked={allChosen} onChange={() => setChosen(allChosen ? new Set() : new Set(rows.map((r) => r.registrationId)))} />
                </Th>
                <Th>Student</Th>
                <Th>Status</Th>
                <Th className="hidden sm:table-cell">Other classes</Th>
              </tr>
            </THead>
            <TBody>
              {rows.length ? (
                rows.map((r) => (
                  <Tr key={r.registrationId} className="cursor-pointer" onClick={() => toggle(r.registrationId)}>
                    <Td>
                      <input type="checkbox" aria-label={`Choose ${r.fullName}`} className="size-4 accent-jade" checked={chosen.has(r.registrationId)} onChange={() => toggle(r.registrationId)} onClick={(e) => e.stopPropagation()} />
                    </Td>
                    <Td>
                      <span className="font-semibold">{r.fullName}</span>
                      <p className="text-[13px] text-muted">
                        {r.studentNo} · {phoneText(r.phone)}
                      </p>
                    </Td>
                    <Td>
                      <StudyBadge status={r.status} />
                    </Td>
                    <Td className="hidden tabular-nums sm:table-cell">{r.otherClasses || '—'}</Td>
                  </Tr>
                ))
              ) : (
                <TableMessage colSpan={4}>{search ? 'No student matches.' : 'Every registered student is already in this class.'}</TableMessage>
              )}
            </TBody>
          </Table>
        )}
      </div>
    </Dialog>
  );
}
