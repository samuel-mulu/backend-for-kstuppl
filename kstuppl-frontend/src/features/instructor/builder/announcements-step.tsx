'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Notice } from '@/components/ui/display';
import { Field, FormError, Input } from '@/components/ui/form';
import { Markdown, MarkdownEditor } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { formatDateTime } from '@/lib/utils/format';

interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  author: { name: string };
}

export function AnnouncementsStep({ courseId, published }: { courseId: string; published: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['course-announcements', courseId];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<Announcement[]>(`courses/${courseId}/announcements`) });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const post = useMutation({
    mutationFn: () => api.post(`instructor/courses/${courseId}/announcements`, { title: title.trim(), body: body.trim() }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      void qc.invalidateQueries({ queryKey: key });
      toast.success('Announcement sent', 'Enrolled learners have been notified.');
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`announcements/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: key }), onError: (e) => toast.error('Could not delete', errorMessage(e)) });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="New announcement" description="Sent as a notification to every learner enrolled in this course." />
        <div className="space-y-4 p-5">
          {!published && <Notice tone="info">Announcements reach learners once the course is published and has enrollments.</Notice>}
          <Field label="Title">{(p) => <Input {...p} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label="Message">{(p) => <MarkdownEditor id={p.id} value={body} onChange={setBody} rows={6} maxLength={10_000} />}</Field>
          <FormError message={post.error ? errorMessage(post.error) : null} />
          <Button loading={post.isPending} disabled={title.trim().length < 3 || body.trim().length < 5} onClick={() => post.mutate()}>
            Send announcement
          </Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="Previous announcements" />
        {list.data?.length ? (
          <ul className="divide-y divide-line">
            {list.data.map((a) => (
              <li key={a.id} className="px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{a.title}</p>
                    <p className="text-[12px] text-muted">
                      {a.author.name} · {formatDateTime(a.createdAt)}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" aria-label="Delete announcement" onClick={() => remove.mutate(a.id)}>
                    <Trash2 />
                  </Button>
                </div>
                <Markdown className="mt-2 font-sans text-[15px]">{a.body}</Markdown>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-6 text-[14px] text-muted">{list.isLoading ? 'Loading…' : 'No announcements yet.'}</p>
        )}
      </Card>
    </div>
  );
}
