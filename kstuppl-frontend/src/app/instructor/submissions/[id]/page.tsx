'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, Notice, PageHeader, StatusBadge } from '@/components/ui/display';
import { FileChip } from '@/components/ui/file-upload';
import { Field, FormError, Input, Radio, Textarea } from '@/components/ui/form';
import { Markdown } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import type { ReviewSubmission } from '@/features/instructor/queries';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { downloadProtected } from '@/lib/api/download';
import { formatDateTime } from '@/lib/utils/format';

export default function GradeSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ['submission', id], queryFn: () => api.get<ReviewSubmission>(`instructor/submissions/${id}`) });

  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data;
  const a = s.assignment;

  return (
    <>
      <Link href="/instructor/submissions" className="mb-4 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Grading queue
      </Link>
      <PageHeader
        eyebrow={a.lesson.course.title}
        title={a.lesson.title}
        description={
          <>
            {a.kind === 'PROJECT' ? 'Project' : 'Assignment'} by <strong className="text-ink">{s.enrollment.user.name}</strong> · attempt {s.revision} · submitted {formatDateTime(s.submittedAt)}
          </>
        }
        actions={<StatusBadge status={s.status} label={s.status === 'SUBMITTED' ? 'Awaiting review' : undefined} />}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Learner’s submission" />
            <div className="space-y-4 p-5">
              {s.body.trim() ? <Markdown>{s.body}</Markdown> : <p className="text-[14px] text-muted">No written answer — see the attached files.</p>}
              {s.files.length > 0 && <Attachments files={s.files} />}
            </div>
          </Card>
          <details className="border border-line bg-white">
            <summary className="cursor-pointer px-5 py-4 font-heading font-bold text-ink">Instructions and rubric</summary>
            <div className="space-y-5 border-t border-line p-5">
              <Markdown>{a.instructions}</Markdown>
              {a.rubric.trim() && (
                <div>
                  <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Rubric</h3>
                  <Markdown>{a.rubric}</Markdown>
                </div>
              )}
            </div>
          </details>
        </div>

        <div>{s.status === 'SUBMITTED' ? <GradeForm submission={s} /> : <Outcome submission={s} />}</div>
      </div>
    </>
  );
}

function Attachments({ files }: { files: ReviewSubmission['files'] }) {
  const toast = useToast();
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Attachments</h3>
      <div className="flex flex-wrap gap-2">
        {files.map((f) => (
          <button
            key={f.asset.id}
            type="button"
            className="max-w-full text-left"
            onClick={() => downloadProtected(`submission-files/${f.asset.id}/download`, f.asset.fileName).catch((e) => toast.error('Download failed', errorMessage(e)))}
          >
            <FileChip file={f.asset} />
          </button>
        ))}
      </div>
    </div>
  );
}

function Outcome({ submission: s }: { submission: ReviewSubmission }) {
  return (
    <Card>
      <CardHeader title={s.status === 'GRADED' ? 'Grade' : 'Revision requested'} />
      <div className="space-y-4 p-5">
        {s.status === 'GRADED' && (
          <p className="font-heading text-[32px] font-bold leading-none text-ink tabular-nums">
            {s.points}
            <span className="text-[18px] text-muted">/{s.assignment.maxPoints}</span>
          </p>
        )}
        {s.status === 'GRADED' && (
          <Notice tone={s.passed ? 'success' : 'warning'}>{s.passed ? 'Passed' : `Not yet passed — ${s.assignment.passPoints} points needed. The learner can submit again.`}</Notice>
        )}
        {s.status === 'REVISION_REQUESTED' && <Notice tone="warning">The learner has been asked to revise and resubmit. The new attempt will appear in your queue.</Notice>}
        {s.feedback && (
          <div>
            <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Your feedback</h3>
            <Markdown>{s.feedback}</Markdown>
          </div>
        )}
        <p className="text-[13px] text-muted">
          {s.gradedBy ? `Reviewed by ${s.gradedBy.name}` : 'Reviewed'}
          {s.gradedAt && ` on ${formatDateTime(s.gradedAt)}`}
        </p>
      </div>
    </Card>
  );
}

function GradeForm({ submission: s }: { submission: ReviewSubmission }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { maxPoints, passPoints } = s.assignment;
  const [decision, setDecision] = useState<'GRADE' | 'REQUEST_REVISION'>('GRADE');
  const [points, setPoints] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errors, setErrors] = useState<{ points?: string; feedback?: string }>({});

  const m = useMutation({
    mutationFn: (body: { decision: typeof decision; points?: number; feedback: string }) => api.post<ReviewSubmission>(`instructor/submissions/${s.id}/grade`, body),
    onSuccess: (data) => {
      qc.setQueryData(['submission', s.id], data);
      qc.invalidateQueries({ queryKey: ['review-queue'] });
      qc.invalidateQueries({ queryKey: ['instructor-analytics'] });
      toast.success(decision === 'GRADE' ? 'Grade saved' : 'Revision requested', 'The learner has been notified.');
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'INVALID_STATE') qc.invalidateQueries({ queryKey: ['submission', s.id] });
    },
  });

  const n = Number(points);
  const pointsValid = points.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= maxPoints;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (decision === 'GRADE' && !pointsValid) next.points = `Enter a whole number from 0 to ${maxPoints}`;
    if (feedback.trim().length < 3) next.feedback = 'Give the learner some feedback';
    setErrors(next);
    if (Object.keys(next).length) return;
    m.mutate({ decision, points: decision === 'GRADE' ? n : undefined, feedback: feedback.trim() });
  };

  return (
    <Card className="lg:sticky lg:top-6">
      <CardHeader title="Your review" description={`Out of ${maxPoints} points · ${passPoints} to pass`} />
      <form onSubmit={submit} className="space-y-5 p-5" noValidate>
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <fieldset className="space-y-2">
          <legend className="sr-only">Decision</legend>
          <Radio name="decision" checked={decision === 'GRADE'} onChange={() => setDecision('GRADE')} label="Grade this submission" description="Records a score. A failing score lets the learner try again." />
          <Radio name="decision" checked={decision === 'REQUEST_REVISION'} onChange={() => setDecision('REQUEST_REVISION')} label="Request a revision" description="No score is recorded. The learner revises and resubmits." />
        </fieldset>
        {decision === 'GRADE' && (
          <Field label="Score" error={errors.points} hint={pointsValid ? (n >= passPoints ? 'This score passes.' : 'This score does not pass.') : `0 – ${maxPoints}`}>
            {(p) => <Input {...p} type="number" inputMode="numeric" min={0} max={maxPoints} step={1} value={points} onChange={(e) => setPoints(e.target.value)} className="w-32" />}
          </Field>
        )}
        <Field label="Feedback" error={errors.feedback} hint="Shown to the learner. Markdown is supported.">
          {(p) => <Textarea {...p} rows={8} maxLength={10_000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}
        </Field>
        <Button type="submit" loading={m.isPending} className="w-full">
          {decision === 'GRADE' ? 'Save grade' : 'Send revision request'}
        </Button>
      </form>
    </Card>
  );
}
