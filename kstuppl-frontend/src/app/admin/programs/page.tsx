'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Textarea } from '@/components/ui/form';
import { SearchSelect } from '@/components/ui/search-select';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { birr, BirrField, birrInput, parseBirr } from '@/features/office/shared';
import type { ProgramOption } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { plural } from '@/lib/utils/format';

interface Program extends ProgramOption {
  description: string;
  course: { id: string; title: string; status: string } | null;
  selfRegistration: boolean;
  isActive: boolean;
  position: number;
  activeStudents: number;
  registrations: number;
}

export default function ProgramsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Program | 'new' | null>(null);
  const [removing, setRemoving] = useState<Program | null>(null);
  const q = useQuery({ queryKey: ['programs'], queryFn: () => api.get<Program[]>('admin/programs') });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`admin/office/program/${id}`),
    onSuccess: () => {
      for (const key of ['programs', 'office-options']) void qc.invalidateQueries({ queryKey: [key] });
      setRemoving(null);
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Programs"
        description="Training the office registers students for. A program can open an online course on this site."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> New program
          </Button>
        }
      />
      {q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState title="No programs yet" description="Create the first program, then students can be registered for it." action={<Button onClick={() => setEditing('new')}>New program</Button>} />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Program</Th>
              <Th className="text-right">Full fee</Th>
              <Th className="hidden text-right sm:table-cell">Monthly fee</Th>
              <Th className="hidden text-right lg:table-cell">Registration fee</Th>
              <Th className="hidden lg:table-cell">Length</Th>
              <Th className="hidden md:table-cell">Online course</Th>
              <Th className="text-right">Studying</Th>
              <Th className="text-right">Action</Th>
            </tr>
          </THead>
          <TBody>
            {q.data.map((p) => (
              <Tr key={p.id}>
                <Td>
                  <span className="font-semibold">{p.name}</span>
                  <p className="mt-1 flex flex-wrap gap-1.5">
                    {!p.isActive && <Badge>Inactive</Badge>}
                    {p.isActive && !p.selfRegistration && <Badge tone="info">Office registration only</Badge>}
                  </p>
                </Td>
                <Td className="whitespace-nowrap text-right tabular-nums">{birr(p.feeMinor)}</Td>
                <Td className="hidden whitespace-nowrap text-right tabular-nums sm:table-cell">{p.monthlyFeeMinor ? birr(p.monthlyFeeMinor) : '—'}</Td>
                <Td className="hidden whitespace-nowrap text-right tabular-nums lg:table-cell">{p.registrationFeeMinor ? birr(p.registrationFeeMinor) : '—'}</Td>
                <Td className="hidden whitespace-nowrap lg:table-cell">{plural(p.durationMonths, 'month')}</Td>
                <Td className="hidden md:table-cell">
                  {p.course ? (
                    <Link href={`/admin/courses/${p.course.id}`} className="text-jade hover:underline">
                      {p.course.title}
                    </Link>
                  ) : (
                    '—'
                  )}
                </Td>
                <Td className="text-right tabular-nums">{p.activeStudents}</Td>
                <Td>
                  <div className="flex justify-end">
                    <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} title="Edit" onClick={() => setEditing(p)}>
                      <Pencil />
                    </Button>
                    {p.registrations === 0 && (
                      <Button size="icon" variant="ghost" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => setRemoving(p)}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <ProgramDialog program={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} title={`Delete ${removing?.name ?? ''}?`} description="No student was ever registered for this program, so it can be removed completely." confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
    </>
  );
}

function ProgramDialog({ program: p, onClose }: { program: Program | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    name: p?.name ?? '',
    description: p?.description ?? '',
    fee: p ? birrInput(p.feeMinor) : '',
    monthly: p?.monthlyFeeMinor ? birrInput(p.monthlyFeeMinor) : '',
    registration: p?.registrationFeeMinor ? birrInput(p.registrationFeeMinor) : '',
    months: String(p?.durationMonths ?? 3),
    course: p?.course ? { id: p.course.id, title: p.course.title } : null,
    selfRegistration: p?.selfRegistration ?? true,
    isActive: p?.isActive ?? true,
  });
  const [shown, setShown] = useState<Record<string, string>>({});
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: (body: object) => (p ? api.patch(`admin/programs/${p.id}`, body) : api.post('admin/programs', body)),
    onSuccess: () => {
      for (const key of ['programs', 'office-options', 'students', 'student']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(p ? 'Program saved' : 'Program created');
      onClose();
    },
  });
  const fe = { ...(m.error instanceof ApiError ? m.error.fieldErrors : {}), ...shown };
  const submit = () => {
    const optional = (text: string) => (text.trim() ? parseBirr(text) : 0);
    const feeMinor = parseBirr(f.fee);
    const monthlyFeeMinor = optional(f.monthly);
    const registrationFeeMinor = optional(f.registration);
    const months = Number(f.months);
    const wrong: Record<string, string> = {};
    if (f.name.trim().length < 2) wrong.name = 'Enter the name of the program';
    if (feeMinor === null) wrong.feeMinor = 'Enter the full fee in birr, or 0';
    if (monthlyFeeMinor === null) wrong.monthlyFeeMinor = 'Enter an amount in birr';
    if (registrationFeeMinor === null) wrong.registrationFeeMinor = 'Enter an amount in birr';
    if (!Number.isInteger(months) || months < 1 || months > 60) wrong.durationMonths = 'Enter 1 to 60 months';
    setShown(wrong);
    if (Object.keys(wrong).length) return;
    m.mutate({ name: f.name.trim(), description: f.description.trim(), feeMinor, monthlyFeeMinor, registrationFeeMinor, durationMonths: months, courseId: f.course?.id ?? null, selfRegistration: f.selfRegistration, isActive: f.isActive });
  };

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title={p ? `Edit ${p.name}` : 'New program'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={submit}>
            {p ? 'Save' : 'Create program'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <Field label="Name" error={fe.name}>
          {(x) => <Input {...x} value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} autoFocus />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <BirrField label="Full fee" value={f.fee} onChange={(fee) => set({ fee })} error={fe.feeMinor} hint="For the whole program, paid at once or in parts" />
          <BirrField label="Monthly fee" optional value={f.monthly} onChange={(monthly) => set({ monthly })} error={fe.monthlyFeeMinor} hint="Leave empty if monthly payment is not offered" />
          <BirrField label="Registration fee" optional value={f.registration} onChange={(registration) => set({ registration })} error={fe.registrationFeeMinor} hint="Suggested when a registration payment is recorded" />
          <Field label="Length in months" error={fe.durationMonths}>
            {(x) => <Input {...x} type="number" min={1} max={60} value={f.months} onChange={(e) => set({ months: e.target.value })} />}
          </Field>
        </div>
        <Field label="Online course" optional hint="Students with a login get this course when the program starts, and their progress is filled in automatically.">
          {(x) => (
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <SearchSelect
                  id={x.id}
                  value={f.course?.id ?? null}
                  selectedLabel={f.course?.title}
                  queryKey="published-courses"
                  placeholder="No online course"
                  emptyText="No published course found"
                  load={async (search) => (await api.page<{ id: string; title: string; category?: { name: string } | null }>('courses', { search: search || undefined, limit: 20 })).data.map((c) => ({ value: c.id, label: c.title, hint: c.category?.name }))}
                  onChange={(o) => set({ course: o ? { id: o.value, title: o.label } : null })}
                />
              </div>
              {f.course && (
                <Button variant="ghost" onClick={() => set({ course: null })}>
                  Remove
                </Button>
              )}
            </div>
          )}
        </Field>
        <Field label="Description" optional hint="Shown to students who choose a program online">
          {(x) => <Textarea {...x} rows={3} maxLength={2000} value={f.description} onChange={(e) => set({ description: e.target.value })} />}
        </Field>
        <Checkbox label="Students can choose it online" description="Staff approve every request." checked={f.selfRegistration} onChange={(e) => set({ selfRegistration: e.target.checked })} />
        <Checkbox label="Active" description="Inactive programs accept no new students. Current students are not affected." checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
        {p && p.registrations > 0 && <p className="text-[14px] text-muted">New fees apply to students registered from now on. To change a current student’s fee, open the student.</p>}
      </div>
    </Dialog>
  );
}
