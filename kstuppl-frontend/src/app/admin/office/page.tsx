'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { localPhone } from '@/features/office/personal-fields';
import { phoneText } from '@/features/office/shared';
import { PURPOSE_LABEL, type Purpose } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';

interface Entry {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  /** How many records use it; only unused entries can be deleted. */
  used?: number;
  purpose?: Purpose;
  code?: string;
  phone?: string | null;
  address?: string | null;
  nextStudentNumber?: number;
  students?: number;
  staff?: number;
  workDays?: number[];
  workStart?: string;
  workEnd?: string;
  graceMinutes?: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Mon–Sat 08:30–17:30, for the branch list. */
function hoursText(e: Entry) {
  if (!e.workDays?.length) return 'No working days';
  const days = e.workDays;
  const run = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  return `${run ? `${WEEKDAYS[days[0] - 1]}–${WEEKDAYS[days.at(-1)! - 1]}` : days.map((d) => WEEKDAYS[d - 1]).join(', ')} ${e.workStart}–${e.workEnd}`;
}
type Kind = 'branch' | 'payment-type' | 'payment-method' | 'level';

const LISTS: { kind: Kind; path: string; tab: string; add: string; one: string; about: string }[] = [
  { kind: 'branch', path: 'admin/branches', tab: 'Branches', add: 'Add branch', one: 'branch', about: 'Every student belongs to a branch. Its code is the first part of the student ID, for example SH-125.' },
  { kind: 'payment-type', path: 'admin/payment-types', tab: 'Payment types', add: 'Add payment type', one: 'payment type', about: 'Choices in the “Payment type” list when staff record a payment.' },
  { kind: 'payment-method', path: 'admin/payment-methods', tab: 'Payment methods', add: 'Add payment method', one: 'payment method', about: 'How money is received, for example cash or a bank.' },
  { kind: 'level', path: 'admin/levels', tab: 'Education levels', add: 'Add level', one: 'level of education', about: 'Choices for a student’s level of education.' },
];

export default function OfficeSetupPage() {
  return (
    <>
      <PageHeader eyebrow="Office" title="Office setup" description="Lists used in registration, payments and filters. Changes show in every dropdown at once." />
      <Tabs defaultValue="branch">
        <TabsList>
          {LISTS.map((l) => (
            <TabsTrigger key={l.kind} value={l.kind}>
              {l.tab}
            </TabsTrigger>
          ))}
        </TabsList>
        {LISTS.map((l) => (
          <TabsContent key={l.kind} value={l.kind}>
            <EntryList list={l} />
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}

function EntryList({ list }: { list: (typeof LISTS)[number] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Entry | 'new' | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const q = useQuery({ queryKey: ['office-list', list.kind], queryFn: () => api.get<Entry[]>(list.path) });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`admin/office/${list.kind}/${id}`),
    onSuccess: () => {
      for (const key of ['office-list', 'office-options']) void qc.invalidateQueries({ queryKey: [key] });
      setRemoving(null);
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });
  const branch = list.kind === 'branch';

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-muted">{list.about}</p>
        <Button onClick={() => setEditing('new')}>
          <Plus /> {list.add}
        </Button>
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={5} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState title="Nothing here yet" action={<Button onClick={() => setEditing('new')}>{list.add}</Button>} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Name</Th>
              {branch && <Th>Code</Th>}
              {branch && <Th className="hidden md:table-cell">Phone</Th>}
              {branch && <Th className="hidden xl:table-cell">Working hours</Th>}
              {branch && <Th className="hidden text-right lg:table-cell">Next student number</Th>}
              {list.kind === 'payment-type' && <Th className="hidden md:table-cell">Effect</Th>}
              <Th className="text-right">{branch || list.kind === 'level' ? 'Students' : 'Times used'}</Th>
              <Th className="text-right">Action</Th>
            </tr>
          </THead>
          <TBody>
            {q.data.map((e) => {
              const used = e.used ?? (e.students ?? 0) + (e.staff ?? 0);
              return (
                <Tr key={e.id}>
                  <Td>
                    <span className="font-semibold">{e.name}</span>
                    {!e.isActive && (
                      <span className="ml-2">
                        <Badge>Inactive</Badge>
                      </span>
                    )}
                    {e.address && <p className="text-[13px] text-muted">{e.address}</p>}
                  </Td>
                  {branch && <Td className="font-mono text-[14px]">{e.code}</Td>}
                  {branch && <Td className="hidden whitespace-nowrap md:table-cell">{phoneText(e.phone)}</Td>}
                  {branch && <Td className="hidden whitespace-nowrap text-muted xl:table-cell">{hoursText(e)}</Td>}
                  {branch && <Td className="hidden text-right tabular-nums lg:table-cell">{e.nextStudentNumber}</Td>}
                  {list.kind === 'payment-type' && <Td className="hidden text-muted md:table-cell">{e.purpose && PURPOSE_LABEL[e.purpose]}</Td>}
                  <Td className="text-right tabular-nums">{e.students ?? e.used}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <Button size="icon" variant="ghost" aria-label={`Edit ${e.name}`} title="Edit" onClick={() => setEditing(e)}>
                        <Pencil />
                      </Button>
                      {used === 0 && (
                        <Button size="icon" variant="ghost" aria-label={`Delete ${e.name}`} title="Delete" onClick={() => setRemoving(e)}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      {editing && <EntryDialog list={list} entry={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} title={`Delete ${removing?.name ?? ''}?`} description="It was never used, so it can be removed completely." confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
    </>
  );
}

function EntryDialog({ list, entry: e, onClose }: { list: (typeof LISTS)[number]; entry: Entry | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const branch = list.kind === 'branch';
  const type = list.kind === 'payment-type';
  const [f, setF] = useState({
    name: e?.name ?? '',
    code: e?.code ?? '',
    phone: localPhone(e?.phone),
    address: e?.address ?? '',
    next: String(e?.nextStudentNumber ?? 1),
    purpose: e?.purpose ?? ('PROGRAM_FEE' as Purpose),
    position: String(e?.position ?? 0),
    isActive: e?.isActive ?? true,
    workDays: e?.workDays ?? [1, 2, 3, 4, 5, 6],
    workStart: e?.workStart ?? '08:30',
    workEnd: e?.workEnd ?? '17:30',
    grace: String(e?.graceMinutes ?? 10),
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: () => {
      const next = Number(f.next);
      const body = {
        name: f.name.trim(),
        position: Number(f.position) || 0,
        isActive: f.isActive,
        ...(type ? { purpose: f.purpose } : {}),
        // The number only moves forward, so it is sent only when someone changed it.
        ...(branch
          ? {
              code: f.code.trim().toUpperCase(),
              phone: f.phone.trim() || null,
              address: f.address.trim() || null,
              ...(next !== e?.nextStudentNumber ? { nextStudentNumber: next } : {}),
              workDays: f.workDays,
              workStart: f.workStart,
              workEnd: f.workEnd,
              graceMinutes: Number(f.grace) || 0,
            }
          : {}),
      };
      return e ? api.patch(`${list.path}/${e.id}`, body) : api.post(list.path, body);
    },
    onSuccess: () => {
      for (const key of ['office-list', 'office-options', 'students', 'student']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success('Saved');
      onClose();
    },
  });
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  const used = e?.used ?? e?.students ?? 0;

  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={e ? `Edit ${e.name}` : list.add}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()} disabled={f.name.trim().length < 2 || (branch && f.code.trim().length < 2)}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <Field label="Name" error={fe.name}>
          {(p) => <Input {...p} value={f.name} onChange={(x) => set({ name: x.target.value })} maxLength={120} autoFocus />}
        </Field>
        {type && (
          <Field label="What this payment is for" error={fe.purpose} hint={e && used > 0 ? 'Already used, so this cannot change. Create a new type instead.' : undefined}>
            {(p) => (
              <Select {...p} value={f.purpose} disabled={Boolean(e) && used > 0} onChange={(x) => set({ purpose: x.target.value as Purpose })}>
                {(Object.keys(PURPOSE_LABEL) as Purpose[]).map((k) => (
                  <option key={k} value={k}>
                    {PURPOSE_LABEL[k]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {branch && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Code" error={fe.code} hint="2 to 6 letters, used in new student IDs">
                {(p) => <Input {...p} value={f.code} onChange={(x) => set({ code: x.target.value.toUpperCase() })} maxLength={6} className="font-mono" />}
              </Field>
              <Field label="Next student number" error={fe.nextStudentNumber} hint="Set it above the last number of the old system">
                {(p) => <Input {...p} type="number" min={1} value={f.next} onChange={(x) => set({ next: x.target.value })} />}
              </Field>
            </div>
            <Field label="Phone" optional error={fe.phone}>
              {(p) => <Input {...p} type="tel" value={f.phone} onChange={(x) => set({ phone: x.target.value })} placeholder="0911 223 344" />}
            </Field>
            <Field label="Address" optional error={fe.address}>
              {(p) => <Input {...p} value={f.address} onChange={(x) => set({ address: x.target.value })} maxLength={300} />}
            </Field>
            <fieldset className="space-y-3 border border-line p-4">
              <legend className="px-1 text-[14px] font-semibold">Working hours</legend>
              <p className="text-[13px] text-muted">Office staff of this branch are expected on these days and hours. Check-ins after the start, plus the grace minutes, count as late.</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Working days">
                {WEEKDAYS.map((label, i) => {
                  const day = i + 1;
                  const on = f.workDays.includes(day);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ workDays: on ? f.workDays.filter((d) => d !== day) : [...f.workDays, day].sort() })}
                      className={on ? 'h-10 min-w-12 rounded-[2px] border border-jade bg-jade px-3 text-[14px] font-semibold text-white' : 'h-10 min-w-12 rounded-[2px] border border-line-strong bg-white px-3 text-[14px] font-semibold text-ink hover:border-jade'}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {fe.workDays && <p className="text-[13px] font-medium text-danger">{fe.workDays}</p>}
              <div className="flex flex-wrap gap-4">
                <Field label="Starts" error={fe.workStart}>
                  {(p) => <Input {...p} type="time" value={f.workStart} onChange={(x) => set({ workStart: x.target.value })} className="w-[140px]" />}
                </Field>
                <Field label="Ends" error={fe.workEnd}>
                  {(p) => <Input {...p} type="time" value={f.workEnd} onChange={(x) => set({ workEnd: x.target.value })} className="w-[140px]" />}
                </Field>
                <Field label="Grace minutes" error={fe.graceMinutes}>
                  {(p) => <Input {...p} type="number" min={0} max={120} value={f.grace} onChange={(x) => set({ grace: x.target.value })} className="w-28" />}
                </Field>
              </div>
            </fieldset>
          </>
        )}
        <Field label="Order in lists" hint="Lower numbers come first" error={fe.position}>
          {(p) => <Input {...p} type="number" min={0} max={1000} value={f.position} onChange={(x) => set({ position: x.target.value })} className="w-28" />}
        </Field>
        <Checkbox label="Active" description="Inactive entries cannot be chosen for new records. Old records keep them." checked={f.isActive} onChange={(x) => set({ isActive: x.target.checked })} />
      </div>
    </Dialog>
  );
}
