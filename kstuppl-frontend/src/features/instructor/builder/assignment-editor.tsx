'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingBlock, Notice } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Radio } from '@/components/ui/form';
import { MarkdownEditor } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { AuthoringAssignment } from '../types';
import { courseKey, useUnsavedWarning } from '../use-course';

export function AssignmentEditor({ lessonId, courseId, editable }: { lessonId: string; courseId: string; editable: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['authoring-assignment', lessonId], queryFn: () => api.get<AuthoringAssignment>(`instructor/lessons/${lessonId}/assignment`) });
  const server = useMemo(() => (q.data ? editableFields(q.data) : null), [q.data]);
  const [form, setForm] = useSyncedState(server);
  const dirty = Boolean(server && form && JSON.stringify(form) !== JSON.stringify(server));
  useUnsavedWarning(dirty);
  const save = useMutation({
    mutationFn: () => api.patch(`instructor/assignments/${q.data!.id}`, form!),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['authoring-assignment', lessonId] });
      void qc.invalidateQueries({ queryKey: courseKey(courseId) });
      toast.success('Assignment saved');
    },
  });
  if (q.isLoading || !form) return <LoadingBlock rows={3} />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const invalidPass = form.passPoints > form.maxPoints;

  return (
    <fieldset disabled={!editable} className="space-y-5">
      {q.data!._count.submissions > 0 && <Notice tone="info">{q.data!._count.submissions} learner submission(s) exist. Changes to scoring apply to future grading.</Notice>}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[14px] font-semibold">Type</legend>
        <Radio name="kind" label="Assignment" description="A focused task such as an essay, problem set or exercise." checked={form.kind === 'ASSIGNMENT'} onChange={() => setForm({ ...form, kind: 'ASSIGNMENT' })} />
        <Radio name="kind" label="Project" description="A larger practical piece of work, often with files." checked={form.kind === 'PROJECT'} onChange={() => setForm({ ...form, kind: 'PROJECT' })} />
      </fieldset>
      <Field label="Instructions" hint={`${form.instructions.trim().length} characters · at least 20 required`}>
        {(p) => <MarkdownEditor id={p.id} value={form.instructions} onChange={(v) => setForm({ ...form, instructions: v })} rows={10} maxLength={20_000} placeholder="Explain the task, what to submit, and the expected length or format." />}
      </Field>
      <Field label="Grading rubric" optional hint="Shown to learners so they know how their work will be judged.">
        {(p) => <MarkdownEditor id={p.id} value={form.rubric} onChange={(v) => setForm({ ...form, rubric: v })} rows={6} maxLength={10_000} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Maximum points">{(p) => <Input {...p} type="number" min={1} max={1000} value={form.maxPoints} onChange={(e) => setForm({ ...form, maxPoints: Number(e.target.value) })} />}</Field>
        <Field label="Points needed to pass" error={invalidPass ? 'Cannot exceed the maximum points' : undefined}>
          {(p) => <Input {...p} type="number" min={0} max={1000} value={form.passPoints} onChange={(e) => setForm({ ...form, passPoints: Number(e.target.value) })} />}
        </Field>
      </div>
      <div className="space-y-2">
        <p className="text-[14px] font-semibold">Learners can submit</p>
        <Checkbox label="A written response" checked={form.allowText} onChange={(e) => setForm({ ...form, allowText: e.target.checked })} />
        <Checkbox label="File attachments (up to 5)" checked={form.allowFiles} onChange={(e) => setForm({ ...form, allowFiles: e.target.checked })} />
      </div>
      <FormError message={save.error ? errorMessage(save.error) : !form.allowText && !form.allowFiles ? 'Allow at least one way to submit work.' : null} />
      {editable && (
        <Button loading={save.isPending} disabled={!dirty || invalidPass || (!form.allowText && !form.allowFiles)} onClick={() => save.mutate()}>
          Save assignment
        </Button>
      )}
    </fieldset>
  );
}

function editableFields(a: AuthoringAssignment): Omit<AuthoringAssignment, 'id' | '_count'> {
  return { kind: a.kind, instructions: a.instructions, rubric: a.rubric, maxPoints: a.maxPoints, passPoints: a.passPoints, allowText: a.allowText, allowFiles: a.allowFiles };
}
