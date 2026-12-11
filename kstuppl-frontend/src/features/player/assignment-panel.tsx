'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Notice } from '@/components/ui/display';
import { FileChip, FileUpload, type UploadedFile } from '@/components/ui/file-upload';
import { Field, FormError } from '@/components/ui/form';
import { Markdown, MarkdownEditor } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { downloadProtected } from '@/lib/api/download';
import type { LessonContent } from '@/lib/api/types';
import { formatDateTime } from '@/lib/utils/format';

export function AssignmentPanel({ assignment, preview, onSubmitted }: { assignment: NonNullable<LessonContent['assignment']>; preview: boolean; onSubmitted: () => void }) {
  const toast = useToast();
  const s = assignment.submission;
  const canEdit = !preview && (!s || s.status === 'REVISION_REQUESTED');
  const [editing, setEditing] = useState(!s);
  const [body, setBody] = useState(s?.body ?? '');
  const [files, setFiles] = useState<UploadedFile[]>(s?.files.map((f) => ({ id: f.asset.id, fileName: f.asset.fileName, sizeBytes: f.asset.sizeBytes })) ?? []);
  const submit = useMutation({
    mutationFn: () => api.put(`assignments/${assignment.id}/submission`, { body, fileAssetIds: files.map((f) => f.id) }),
    onSuccess: () => {
      setEditing(false);
      toast.success('Work submitted', 'Your instructor will grade it and send feedback.');
      onSubmitted();
    },
  });
  const empty = !body.trim() && files.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Badge tone="gold">{assignment.kind === 'PROJECT' ? 'Project' : 'Assignment'}</Badge>
        <Badge>
          Pass mark {assignment.passPoints} / {assignment.maxPoints} points
        </Badge>
      </div>
      <Markdown>{assignment.instructions}</Markdown>
      {assignment.rubric && (
        <details className="border border-line bg-white">
          <summary className="cursor-pointer px-4 py-3 font-heading font-semibold">How this work is graded</summary>
          <div className="border-t border-line px-4 py-2">
            <Markdown className="text-[15px]">{assignment.rubric}</Markdown>
          </div>
        </details>
      )}

      {s && (
        <section className="border border-line bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[16px] font-bold">Your submission {s.revision > 1 ? `(revision ${s.revision})` : ''}</h3>
            <Badge tone={s.status === 'GRADED' ? (s.passed ? 'success' : 'danger') : s.status === 'REVISION_REQUESTED' ? 'warning' : 'info'}>
              {s.status === 'GRADED' ? (s.passed ? 'Passed' : 'Not passed') : s.status === 'REVISION_REQUESTED' ? 'Revision requested' : 'Awaiting grade'}
            </Badge>
          </div>
          <p className="mt-1 text-[13px] text-muted">Submitted {formatDateTime(s.submittedAt)}</p>
          {s.status === 'GRADED' && (
            <p className="mt-3 font-heading text-[22px] font-bold">
              {s.points} / {assignment.maxPoints}
            </p>
          )}
          {s.feedback && (
            <div className="mt-4 border-l-2 border-gold bg-paper px-4 py-3">
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Feedback{s.gradedBy ? ` from ${s.gradedBy.name}` : ''}</p>
              <p className="mt-1 whitespace-pre-line text-[15px]">{s.feedback}</p>
            </div>
          )}
          {!editing && (
            <>
              {s.body && <Markdown className="mt-4 text-[15px]">{s.body}</Markdown>}
              {s.files.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {s.files.map((f) => (
                    <button key={f.asset.id} type="button" onClick={() => downloadProtected(`submission-files/${f.asset.id}/download`, f.asset.fileName).catch((e) => toast.error('Download failed', errorMessage(e)))}>
                      <FileChip file={f.asset} />
                    </button>
                  ))}
                </div>
              )}
              {canEdit && (
                <Button className="mt-5" onClick={() => setEditing(true)}>
                  Revise and resubmit
                </Button>
              )}
            </>
          )}
        </section>
      )}

      {preview ? (
        <Notice tone="info" title="Preview mode">
          Learners submit their work here.
        </Notice>
      ) : (
        canEdit &&
        editing && (
          <section className="space-y-5 border border-line bg-white p-5">
            <h3 className="text-[16px] font-bold">{s ? 'Update your work' : 'Submit your work'}</h3>
            {assignment.allowText && (
              <Field label="Written response" optional={assignment.allowFiles}>
                {(p) => <MarkdownEditor id={p.id} value={body} onChange={setBody} rows={10} maxLength={50_000} />}
              </Field>
            )}
            {assignment.allowFiles && (
              <div>
                <p className="mb-2 text-[14px] font-semibold">Attachments (up to 5)</p>
                {files.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    {files.map((f) => (
                      <FileChip key={f.id} file={f} onRemove={() => setFiles((x) => x.filter((y) => y.id !== f.id))} />
                    ))}
                  </div>
                )}
                {files.length < 5 && <FileUpload purpose="SUBMISSION_ATTACHMENT" hint="PDF, Word, Excel, PowerPoint, images or ZIP" onUploaded={(f) => setFiles((x) => [...x, f].slice(0, 5))} />}
              </div>
            )}
            <FormError message={submit.error ? errorMessage(submit.error) : null} />
            <div className="flex gap-2">
              <Button loading={submit.isPending} disabled={empty} onClick={() => submit.mutate()}>
                Submit for grading
              </Button>
              {s && (
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </div>
          </section>
        )
      )}
    </div>
  );
}
