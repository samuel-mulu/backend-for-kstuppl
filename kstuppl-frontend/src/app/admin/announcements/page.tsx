'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, FormError, Input, Radio } from '@/components/ui/form';
import { Markdown, MarkdownEditor } from '@/components/ui/markdown';
import { Pagination } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { formatDateTime } from '@/lib/utils/format';

type Audience = 'ALL' | 'STUDENT' | 'INSTRUCTOR';
interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  author: { name: string };
}

const AUDIENCE: Record<Audience, string> = { ALL: 'Everyone', STUDENT: 'Learners', INSTRUCTOR: 'Instructors' };

export default function AdminAnnouncementsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ title: '', body: '', audience: 'ALL' as Audience });
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState<AnnouncementRow | null>(null);
  const q = useQuery({ queryKey: ['admin-announcements', page], queryFn: () => api.page<AnnouncementRow>('admin/announcements', { page, limit: 10 }) });
  const publish = useMutation({
    mutationFn: () => api.post<{ recipients: number }>('admin/announcements', { title: form.title.trim(), body: form.body.trim(), audience: form.audience }),
    onSuccess: (r) => {
      setConfirming(false);
      setForm({ title: '', body: '', audience: 'ALL' });
      void qc.invalidateQueries({ queryKey: ['admin-announcements'] });
      toast.success('Announcement published', `Sent to ${r.recipients.toLocaleString()} accounts.`);
    },
    onError: () => setConfirming(false),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`announcements/${id}`),
    onSuccess: () => {
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: ['admin-announcements'] });
      toast.success('Announcement deleted');
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });
  const fe = publish.error instanceof ApiError ? publish.error.fieldErrors : {};
  const ready = form.title.trim().length >= 3 && form.body.trim().length >= 5;

  return (
    <>
      <PageHeader eyebrow="Communication" title="Announcements" description="Platform-wide notices delivered as in-app notifications. Course announcements are written by instructors from their courses." />
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card className="self-start">
          <CardHeader title="New announcement" />
          <div className="space-y-4 p-5">
            <FormError message={publish.error && !Object.keys(fe).length ? errorMessage(publish.error) : null} />
            <Field label="Title" error={fe.title}>
              {(p) => <Input {...p} value={form.title} maxLength={160} onChange={(e) => setForm({ ...form, title: e.target.value })} />}
            </Field>
            <div>
              <p className="mb-2 text-[14px] font-semibold text-ink">Message</p>
              <MarkdownEditor value={form.body} onChange={(body) => setForm({ ...form, body })} rows={8} maxLength={10_000} />
              {fe.body && <p className="mt-1 text-[13px] text-danger">{fe.body}</p>}
            </div>
            <fieldset>
              <legend className="mb-2 text-[14px] font-semibold text-ink">Audience</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {(Object.keys(AUDIENCE) as Audience[]).map((a) => (
                  <Radio key={a} name="audience" label={AUDIENCE[a]} checked={form.audience === a} onChange={() => setForm({ ...form, audience: a })} />
                ))}
              </div>
            </fieldset>
            <Button disabled={!ready} onClick={() => setConfirming(true)}>
              Publish announcement
            </Button>
          </div>
        </Card>

        <div>
          <h2 className="mb-3 font-heading text-[18px] font-bold text-ink">Published</h2>
          {q.isLoading ? (
            <LoadingBlock />
          ) : q.error ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          ) : !q.data?.data.length ? (
            <p className="text-[14px] text-muted">No platform announcements yet.</p>
          ) : (
            <>
              <ul className="space-y-3">
                {q.data.data.map((a) => (
                  <li key={a.id} className="border border-line bg-white p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-ink">{a.title}</h3>
                        <p className="text-[12px] text-muted">
                          {a.author.name} · {formatDateTime(a.createdAt)}
                        </p>
                      </div>
                      <Button size="icon" variant="ghost" aria-label={`Delete ${a.title}`} onClick={() => setRemoving(a)}>
                        <Trash2 />
                      </Button>
                    </div>
                    <Markdown className="mt-2 text-[14px]">{a.body}</Markdown>
                  </li>
                ))}
              </ul>
              <Pagination meta={q.data.meta} onPage={setPage} />
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Send to ${AUDIENCE[form.audience].toLowerCase()}?`}
        description="Every active account in the audience receives a notification. This cannot be unsent."
        confirmLabel="Publish"
        loading={publish.isPending}
        onConfirm={() => publish.mutate()}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Delete this announcement?"
        description="It is removed from announcement lists. Notifications already delivered remain in inboxes."
        confirmLabel="Delete"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </>
  );
}
