'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ClassDialog, useClassOptions, useRooms } from '@/features/classes/class-form';
import { useRefreshClasses } from '@/features/classes/session-dialog';
import { MODE_LABEL, WEEKDAY_SHORT, type ClassRow, type Room } from '@/features/classes/types';
import { BranchFilter, dayText, FilterSelect, labelOptions, useOfficeOptions } from '@/features/office/shared';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';

export default function ClassesPage() {
  const router = useRouter();
  const { data: me } = useMe();
  // Attendance staff see classes to take attendance; only class staff change them.
  const manages = hasPermission(me, 'classes.manage');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Classes"
        description="Groups of students with a teacher, a weekly timetable and a room or meeting link."
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/admin/timetable">Week timetable</Link>
            </Button>
            {manages && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> New class
              </Button>
            )}
          </>
        }
      />
      <Tabs defaultValue="classes">
        <TabsList>
          <TabsTrigger value="classes">Classes</TabsTrigger>
          {manages && <TabsTrigger value="rooms">Rooms</TabsTrigger>}
        </TabsList>
        <TabsContent value="classes">
          <ClassList manages={manages} onCreate={() => setCreating(true)} />
        </TabsContent>
        <TabsContent value="rooms">
          <Rooms />
        </TabsContent>
      </Tabs>
      {creating && <ClassDialog cls={null} onClose={() => setCreating(false)} onSaved={(id) => router.push(`/admin/classes/${id}`)} />}
    </>
  );
}

const times = (c: ClassRow) => (c.slots.length ? c.slots.map((s) => `${WEEKDAY_SHORT[s.weekday]} ${s.startTime}`).join(', ') : null);

function ClassList({ manages, onCreate }: { manages: boolean; onCreate: () => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const office = useOfficeOptions();
  const options = useClassOptions();
  const [filters, setFilters] = useState({ branchId: '', programId: '', teacherId: '', mode: '', active: 'true', search: '' });
  const [editing, setEditing] = useState<ClassRow | null>(null);
  const [removing, setRemoving] = useState<ClassRow | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters({ ...filters, ...patch });
  const q = useQuery({ queryKey: ['classes', filters], queryFn: () => api.get<ClassRow[]>('admin/classes', filters) });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`admin/classes/${id}`),
    onSuccess: () => {
      refresh();
      setRemoving(null);
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Search classes" placeholder="Search classes" value={filters.search} onChange={(e) => set({ search: e.target.value })} className="w-full sm:w-56" />
        <BranchFilter value={filters.branchId} onChange={(branchId) => set({ branchId })} />
        <FilterSelect label="Program" all="All programs" value={filters.programId} onChange={(programId) => set({ programId })} options={office.data?.programs ?? []} />
        <FilterSelect label="Teacher" all="All teachers" value={filters.teacherId} onChange={(teacherId) => set({ teacherId })} options={options.data?.teachers ?? []} />
        <FilterSelect label="How it meets" all="In person and online" value={filters.mode} onChange={(mode) => set({ mode })} options={labelOptions(MODE_LABEL)} />
        <FilterSelect label="State" all="Active and inactive" value={filters.active} onChange={(active) => set({ active })} options={[{ id: 'true', name: 'Active' }, { id: 'false', name: 'Inactive' }]} />
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length && !Object.entries(filters).some(([k, v]) => v && k !== 'active') ? (
        <EmptyState title="No classes yet" description="Create a class, add its students and set its weekly times." action={manages ? <Button onClick={onCreate}>New class</Button> : undefined} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Class</Th>
              <Th className="hidden md:table-cell">Teacher</Th>
              <Th className="hidden lg:table-cell">Every week</Th>
              <Th className="hidden sm:table-cell">Room</Th>
              <Th className="text-right">Students</Th>
              <Th className="text-right">Action</Th>
            </tr>
          </THead>
          <TBody>
            {q.data?.length ? (
              q.data.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link href={`/admin/classes/${c.id}`} className="font-semibold text-ink hover:text-jade hover:underline">
                      {c.name}
                    </Link>
                    <p className="text-[13px] text-muted">
                      {c.program.name} · {c.branch.name} · from {dayText(c.startsOn)}
                    </p>
                    <p className="mt-1 flex flex-wrap gap-1.5">
                      <Badge tone={c.mode === 'IN_PERSON' ? 'neutral' : 'info'}>{MODE_LABEL[c.mode]}</Badge>
                      {!c.isActive && <Badge>Inactive</Badge>}
                    </p>
                  </Td>
                  <Td className="hidden md:table-cell">{c.teacher.name}</Td>
                  <Td className="hidden text-[14px] lg:table-cell">{times(c) ?? <span className="text-warning">No times yet</span>}</Td>
                  <Td className="hidden sm:table-cell">{c.mode === 'ONLINE' ? 'Online' : (c.room?.name ?? '—')}</Td>
                  <Td className="text-right tabular-nums">{c.students}</Td>
                  <Td>
                    <div className="flex justify-end">
                      {manages ? (
                        <>
                          <Button size="icon" variant="ghost" aria-label={`Edit ${c.name}`} title="Edit" onClick={() => setEditing(c)}>
                            <Pencil />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label={`Delete ${c.name}`} title="Delete" onClick={() => setRemoving(c)}>
                            <Trash2 />
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="secondary" asChild>
                          <Link href={`/admin/classes/${c.id}`}>Open</Link>
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))
            ) : (
              <TableMessage colSpan={6}>No class matches these filters.</TableMessage>
            )}
          </TBody>
        </Table>
      )}
      {editing && <ClassDialog cls={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Delete ${removing?.name ?? ''}?`}
        description="The class, its timetable and its student list are removed. Students keep their registrations. A class that has already held sessions can only be switched off."
        confirmLabel="Delete"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </div>
  );
}

function Rooms() {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const [branchId, setBranchId] = useState('');
  const [editing, setEditing] = useState<Room | 'new' | null>(null);
  const [removing, setRemoving] = useState<Room | null>(null);
  const q = useRooms(branchId || undefined);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`admin/rooms/${id}`),
    onSuccess: () => {
      refresh();
      setRemoving(null);
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BranchFilter value={branchId} onChange={setBranchId} />
        <Button onClick={() => setEditing('new')}>
          <Plus /> New room
        </Button>
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={4} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Room</Th>
              <Th>Branch</Th>
              <Th className="text-right">Seats</Th>
              <Th className="text-right">Action</Th>
            </tr>
          </THead>
          <TBody>
            {q.data?.length ? (
              q.data.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <span className="font-semibold">{r.name}</span> {!r.isActive && <Badge>Inactive</Badge>}
                  </Td>
                  <Td>{r.branch?.name}</Td>
                  <Td className="text-right tabular-nums">{r.capacity ?? '—'}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing(r)}>
                        <Pencil />
                      </Button>
                      {!r.used && (
                        <Button size="icon" variant="ghost" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => setRemoving(r)}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))
            ) : (
              <TableMessage colSpan={4}>No rooms yet. Add the classrooms and labs of each branch.</TableMessage>
            )}
          </TBody>
        </Table>
      )}
      {editing && <RoomDialog room={editing === 'new' ? null : editing} defaultBranch={branchId} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} title={`Delete ${removing?.name ?? ''}?`} description="No class uses this room." confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
    </div>
  );
}

function RoomDialog({ room: r, defaultBranch, onClose }: { room: Room | null; defaultBranch: string; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshClasses();
  const { data: me } = useMe();
  const office = useOfficeOptions();
  const [f, setF] = useState({ branchId: r?.branchId ?? me?.staffBranch?.id ?? defaultBranch, name: r?.name ?? '', capacity: r?.capacity ? String(r.capacity) : '', isActive: r?.isActive ?? true });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: () => {
      const body = { name: f.name.trim(), capacity: f.capacity ? Number(f.capacity) : null, isActive: f.isActive };
      return r ? api.patch(`admin/rooms/${r.id}`, body) : api.post('admin/rooms', { ...body, branchId: f.branchId });
    },
    onSuccess: () => {
      refresh();
      toast.success(r ? 'Room saved' : 'Room added');
      onClose();
    },
  });
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={r ? `Edit ${r.name}` : 'New room'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={!f.name.trim() || !f.branchId} onClick={() => m.mutate()}>
            {r ? 'Save' : 'Add room'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <Field label="Branch" error={fe.branchId}>
          {(x) => (
            <Select {...x} value={f.branchId} disabled={Boolean(r || me?.staffBranch)} onChange={(e) => set({ branchId: e.target.value })}>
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
        <Field label="Name" error={fe.name}>
          {(x) => <Input {...x} value={f.name} maxLength={80} autoFocus placeholder="Lab 1" onChange={(e) => set({ name: e.target.value })} />}
        </Field>
        <Field label="Seats" optional error={fe.capacity}>
          {(x) => <Input {...x} type="number" min={1} max={10000} value={f.capacity} onChange={(e) => set({ capacity: e.target.value })} className="sm:w-32" />}
        </Field>
        <Checkbox label="Active" description="Inactive rooms cannot be chosen for new times." checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
      </div>
    </Dialog>
  );
}
