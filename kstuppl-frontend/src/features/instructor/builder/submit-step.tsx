'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Eye } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Notice } from '@/components/ui/display';
import { Field, FormError, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { formatDateTime, money } from '@/lib/utils/format';
import type { ManagedCourse } from '../types';
import { courseKey } from '../use-course';

const FIELD_STEP: Record<string, { step: string; label: string }> = {
  title: { step: 'basics', label: 'Basic information' },
  description: { step: 'basics', label: 'Basic information' },
  outcomes: { step: 'basics', label: 'Basic information' },
  classification: { step: 'classification', label: 'Classification' },
  curriculum: { step: 'curriculum', label: 'Curriculum' },
  assessments: { step: 'assessments', label: 'Assessments' },
  price: { step: 'pricing', label: 'Pricing' },
};
const ACTION_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted for review',
  WITHDRAWN: 'Submission withdrawn',
  APPROVED: 'Approved and published',
  CHANGES_REQUESTED: 'Changes requested',
  REVISION_STARTED: 'Revision started',
  ARCHIVED: 'Archived',
  RESTORED: 'Restored',
};

export function SubmitStep({ course, onGoTo }: { course: ManagedCourse; onGoTo: (step: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<'revise' | 'delete' | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: courseKey(course.id) });
  const submit = useMutation({
    mutationFn: () => api.post(`instructor/courses/${course.id}/submit`, { note: note.trim() || undefined }),
    onSuccess: () => {
      void refresh();
      toast.success('Submitted for review', 'The review team has been notified.');
    },
    onError: () => void refresh(),
  });
  const withdraw = useMutation({ mutationFn: () => api.post(`instructor/courses/${course.id}/withdraw`), onSuccess: () => void refresh(), onError: (e) => toast.error('Could not withdraw', errorMessage(e)) });
  const revise = useMutation({
    mutationFn: () => api.post(`instructor/courses/${course.id}/revise`),
    onSuccess: () => {
      setConfirm(null);
      void refresh();
    },
    onError: (e) => toast.error('Could not start a revision', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`instructor/courses/${course.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['instructor-courses'] });
      router.replace('/instructor/courses');
    },
    onError: (e) => toast.error('Could not delete the course', errorMessage(e)),
  });
  const lessons = course.sections.flatMap((s) => s.lessons);
  const ready = course.readiness.length === 0;
  const submitIssues = submit.error instanceof ApiError && Array.isArray(submit.error.details) ? (submit.error.details as { message: string }[]) : null;

  return (
    <div className="space-y-6">
      <section className="border border-line bg-white">
        <header className="border-b border-line px-6 py-5">
          <h2 className="text-[20px] font-bold">Preview and submit</h2>
          <p className="mt-1 text-[14.5px] text-muted">Check the course as learners will see it, then send it to the review team.</p>
        </header>
        <div className="space-y-6 px-6 py-6">
          <dl className="grid gap-px border border-line bg-line sm:grid-cols-4">
            {[
              ['Sections', course.sections.length],
              ['Lessons', lessons.length],
              ['Price', money(course.priceMinor)],
              ['Certificate', course.certificateEnabled ? 'Yes' : 'No'],
            ].map(([k, v]) => (
              <div key={k} className="bg-white px-4 py-3">
                <dt className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{k}</dt>
                <dd className="mt-1 font-heading text-[18px] font-bold">{v}</dd>
              </div>
            ))}
          </dl>

          <div>
            <h3 className="mb-3 text-[16px] font-bold">Readiness checklist</h3>
            {ready ? (
              <p className="flex items-center gap-2 text-[15px] font-semibold text-success">
                <CheckCircle2 className="size-5" aria-hidden /> Everything required for review is in place.
              </p>
            ) : (
              <ul className="divide-y divide-line border border-line">
                {course.readiness.map((r) => (
                  <li key={r.message} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[14.5px]">
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden /> {r.message}
                    </span>
                    {FIELD_STEP[r.field] && (
                      <button type="button" className="shrink-0 text-[13px] font-semibold text-jade hover:underline" onClick={() => onGoTo(FIELD_STEP[r.field]!.step)}>
                        Go to {FIELD_STEP[r.field]!.label}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <Link href={`/learn/${course.slug}`} target="_blank">
                <Eye /> Preview lessons as a learner
              </Link>
            </Button>
            {course.status === 'PUBLISHED' && (
              <Button asChild variant="secondary">
                <Link href={`/courses/${course.slug}`} target="_blank">
                  Public course page
                </Link>
              </Button>
            )}
          </div>

          {(course.status === 'DRAFT' || course.status === 'CHANGES_REQUIRED') && (
            <div className="space-y-4 border-t border-line pt-6">
              <Field label="Note for the review team" optional hint="For example, what changed since the last review.">
                {(p) => <Textarea {...p} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
              {submitIssues ? (
                <Notice tone="danger" title="The course is not ready yet">
                  <ul className="list-disc pl-5">
                    {submitIssues.map((i) => (
                      <li key={i.message}>{i.message}</li>
                    ))}
                  </ul>
                </Notice>
              ) : (
                <FormError message={submit.error ? errorMessage(submit.error) : null} />
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button size="lg" disabled={!ready} loading={submit.isPending} onClick={() => submit.mutate()}>
                  Submit for review
                </Button>
                {!course.publishedAt && (
                  <Button variant="danger-outline" onClick={() => setConfirm('delete')}>
                    Delete draft
                  </Button>
                )}
              </div>
            </div>
          )}
          {course.status === 'PENDING_REVIEW' && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
              <p className="text-[15px]">Submitted {formatDateTime(course.submittedAt)}. You will be notified of the decision.</p>
              <Button variant="secondary" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>
                Withdraw submission
              </Button>
            </div>
          )}
          {course.status === 'PUBLISHED' && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
              <p className="max-w-xl text-[15px]">Need to change content? Starting a revision hides the course from the catalogue until it is approved again. Enrolled learners keep access throughout.</p>
              <Button variant="secondary" onClick={() => setConfirm('revise')}>
                Start a revision
              </Button>
            </div>
          )}
        </div>
      </section>

      {course.decisions.length > 0 && (
        <section className="border border-line bg-white">
          <h3 className="border-b border-line px-6 py-4 text-[16px] font-bold">Review history</h3>
          <ol className="divide-y divide-line">
            {course.decisions.map((d) => (
              <li key={d.id} className="px-6 py-3 text-[14.5px]">
                <p>
                  <span className="font-semibold">{ACTION_LABEL[d.action] ?? d.action}</span> · {d.actor.name} · <span className="text-muted">{formatDateTime(d.createdAt)}</span>
                </p>
                {d.note && <p className="mt-1 whitespace-pre-line text-muted">{d.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <ConfirmDialog
        open={confirm === 'revise'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Start a revision?"
        description="The course will leave the catalogue and return to draft. Submit it for review again when your changes are ready."
        confirmLabel="Start revision"
        loading={revise.isPending}
        onConfirm={() => revise.mutate()}
      />
      <ConfirmDialog open={confirm === 'delete'} onOpenChange={(o) => !o && setConfirm(null)} title="Delete this draft?" description="The course and all its content will be permanently deleted." confirmLabel="Delete course" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </div>
  );
}
