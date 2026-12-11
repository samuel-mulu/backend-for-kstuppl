'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { YouTubeEmbed } from '@/components/shared/youtube-player';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Sheet } from '@/components/ui/dialog';
import { FileUpload } from '@/components/ui/file-upload';
import { Checkbox, Field, FormError, Input } from '@/components/ui/form';
import { MarkdownEditor } from '@/components/ui/markdown';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { fileSize, LESSON_TYPE_LABEL } from '@/lib/utils/format';
import type { ManagedLesson } from '../types';
import { courseKey, useUnsavedWarning } from '../use-course';
import { AssignmentEditor } from './assignment-editor';
import { QuizEditor } from './quiz-editor';
import { VideoCheck, type VideoStatus } from './video-check';

export function LessonEditor({ lesson, courseId, editable, onClose }: { lesson: ManagedLesson | null; courseId: string; editable: boolean; onClose: () => void }) {
  return (
    <Sheet open={Boolean(lesson)} onOpenChange={(o) => !o && onClose()} title={lesson?.title ?? 'Lesson'} description={lesson ? `${LESSON_TYPE_LABEL[lesson.type]} lesson` : undefined}>
      {lesson && <LessonForm key={lesson.id} lesson={lesson} courseId={courseId} editable={editable} onClose={onClose} />}
    </Sheet>
  );
}

function LessonForm({ lesson, courseId, editable, onClose }: { lesson: ManagedLesson; courseId: string; editable: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const initial = {
    title: lesson.title,
    content: lesson.content,
    youtubeUrl: lesson.youtubeVideoId ? `https://www.youtube.com/watch?v=${lesson.youtubeVideoId}` : '',
    durationMinutes: lesson.durationMinutes,
    isFreePreview: lesson.isFreePreview,
    isRequired: lesson.isRequired,
  };
  const [form, setForm] = useState(initial);
  const [video, setVideo] = useState<VideoStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useUnsavedWarning(dirty);
  const refresh = () => qc.invalidateQueries({ queryKey: courseKey(courseId) });

  // When YouTube reports a duration, suggest it if none was entered.
  const onVideo = (v: VideoStatus | null) => {
    setVideo(v);
    if (v?.durationSeconds) setForm((f) => (f.durationMinutes ? f : { ...f, durationMinutes: Math.max(1, Math.round(v.durationSeconds! / 60)) }));
  };

  const save = useMutation({
    mutationFn: () => {
      const patch: Record<string, unknown> = {};
      if (form.title !== initial.title) patch.title = form.title.trim();
      if (form.content !== initial.content) patch.content = form.content;
      if (form.youtubeUrl !== initial.youtubeUrl) patch.youtubeUrl = form.youtubeUrl.trim() || null;
      if (form.durationMinutes !== initial.durationMinutes) patch.durationMinutes = Number(form.durationMinutes) || 0;
      if (form.isFreePreview !== initial.isFreePreview) patch.isFreePreview = form.isFreePreview;
      if (form.isRequired !== initial.isRequired) patch.isRequired = form.isRequired;
      return api.patch(`instructor/lessons/${lesson.id}`, patch);
    },
    onSuccess: () => {
      void refresh();
      toast.success('Lesson saved');
    },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`instructor/lessons/${lesson.id}`),
    onSuccess: () => {
      void refresh();
      onClose();
      toast.success('Lesson deleted');
    },
    onError: (e) => toast.error('Could not delete the lesson', errorMessage(e)),
  });
  const media = lesson.type === 'VIDEO' || lesson.type === 'ARTICLE';

  const details = (
    <fieldset disabled={!editable} className="space-y-5">
      <Field label="Lesson title">{(p) => <Input {...p} maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
      {lesson.type === 'VIDEO' && (
        <div>
          <Field label="YouTube video link" hint="Public or unlisted videos you have the right to use. Private videos and videos with embedding disabled cannot be played.">
            {(p) => (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input {...p} type="url" placeholder="https://www.youtube.com/watch?v=…" value={form.youtubeUrl} onChange={(e) => setForm({ ...form, youtubeUrl: e.target.value })} />
                <VideoCheck url={form.youtubeUrl} onResult={onVideo} />
              </div>
            )}
          </Field>
          {(video?.status === 'available' ? video.videoId : !dirty && lesson.youtubeVideoId) && (
            <div className="mt-3">
              <YouTubeEmbed videoId={(video?.status === 'available' ? video.videoId : lesson.youtubeVideoId)!} title={lesson.videoTitle ?? lesson.title} />
            </div>
          )}
        </div>
      )}
      <Field
        label={lesson.type === 'ARTICLE' ? 'Lesson text' : lesson.type === 'VIDEO' ? 'Notes below the video' : 'Introduction'}
        optional={lesson.type !== 'ARTICLE'}
        hint={lesson.type === 'ARTICLE' ? `${form.content.trim().length} characters · at least 50 required` : undefined}
      >
        {(p) => <MarkdownEditor id={p.id} value={form.content} onChange={(v) => setForm({ ...form, content: v })} rows={lesson.type === 'ARTICLE' ? 16 : 6} maxLength={100_000} />}
      </Field>
      {media && (
        <Field label="Estimated duration (minutes)" optional>
          {(p) => <Input {...p} type="number" min={0} max={1440} className="max-w-[140px]" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} />}
        </Field>
      )}
      <div className="space-y-3">
        <Checkbox label="Required for course completion" checked={form.isRequired} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />
        {media && <Checkbox label="Free preview" description="Visitors can watch or read this lesson from the course page without enrolling." checked={form.isFreePreview} onChange={(e) => setForm({ ...form, isFreePreview: e.target.checked })} />}
      </div>
      <FormError message={save.error ? errorMessage(save.error) : null} />
      {editable && (
        <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-5">
          <Button variant="danger-outline" onClick={() => setConfirmDelete(true)}>
            <Trash2 /> Delete lesson
          </Button>
          <Button loading={save.isPending} disabled={!dirty || !form.title.trim()} onClick={() => save.mutate()}>
            Save lesson
          </Button>
        </div>
      )}
    </fieldset>
  );

  return (
    <>
      <Tabs defaultValue={lesson.type === 'QUIZ' ? 'quiz' : lesson.type === 'ASSIGNMENT' ? 'assignment' : 'details'}>
        <TabsList>
          {lesson.type === 'QUIZ' && <TabsTrigger value="quiz">Questions & rules</TabsTrigger>}
          {lesson.type === 'ASSIGNMENT' && <TabsTrigger value="assignment">Brief & grading</TabsTrigger>}
          <TabsTrigger value="details">Lesson details</TabsTrigger>
          <TabsTrigger value="resources">Resources ({lesson.resources.length})</TabsTrigger>
        </TabsList>
        {lesson.type === 'QUIZ' && (
          <TabsContent value="quiz">
            <QuizEditor lessonId={lesson.id} courseId={courseId} editable={editable} />
          </TabsContent>
        )}
        {lesson.type === 'ASSIGNMENT' && (
          <TabsContent value="assignment">
            <AssignmentEditor lessonId={lesson.id} courseId={courseId} editable={editable} />
          </TabsContent>
        )}
        <TabsContent value="details">{details}</TabsContent>
        <TabsContent value="resources">
          <Resources lesson={lesson} editable={editable} onChanged={refresh} />
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${lesson.title}”?`}
        description="The lesson and its resources will be deleted. Lessons with learner progress or submissions cannot be deleted."
        confirmLabel="Delete lesson"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

function Resources({ lesson, editable, onChanged }: { lesson: ManagedLesson; editable: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [link, setLink] = useState({ title: '', url: '' });
  const add = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`instructor/lessons/${lesson.id}/resources`, body),
    onSuccess: () => {
      setLink({ title: '', url: '' });
      onChanged();
    },
    onError: (e) => toast.error('Could not add the resource', errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`instructor/resources/${id}`), onSuccess: onChanged, onError: (e) => toast.error('Could not remove the resource', errorMessage(e)) });
  return (
    <div className="space-y-6">
      {lesson.resources.length ? (
        <ul className="divide-y divide-line border border-line">
          {lesson.resources.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-[14.5px]">
              {r.kind === 'LINK' ? <ExternalLink className="size-4 text-jade" aria-hidden /> : <FileText className="size-4 text-jade" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{r.title}</span>
                <span className="block truncate text-[12px] text-muted">{r.kind === 'LINK' ? r.url : `${r.asset?.fileName} · ${fileSize(r.asset?.sizeBytes ?? 0)}`}</span>
              </span>
              {editable && (
                <Button size="sm" variant="ghost" aria-label={`Remove ${r.title}`} loading={remove.isPending && remove.variables === r.id} onClick={() => remove.mutate(r.id)}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-muted">No resources yet. Add worksheets, slides, readings or useful links.</p>
      )}
      {editable && (
        <>
          <div>
            <p className="mb-2 text-[14px] font-semibold">Upload a file</p>
            <FileUpload purpose="LESSON_RESOURCE" hint="PDF, Word, Excel, PowerPoint, images, text or ZIP" onUploaded={(f) => add.mutate({ kind: 'FILE', title: f.fileName.replace(/\.[^.]+$/, ''), assetId: f.id })} />
          </div>
          <form
            className="space-y-3 border-t border-line pt-5"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate({ kind: 'LINK', title: link.title.trim(), url: link.url.trim() });
            }}
          >
            <p className="text-[14px] font-semibold">Add a link</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input placeholder="Title" aria-label="Link title" maxLength={200} value={link.title} onChange={(e) => setLink({ ...link, title: e.target.value })} />
              <Input placeholder="https://" aria-label="Link address" type="url" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} />
            </div>
            <Button type="submit" variant="secondary" size="sm" loading={add.isPending} disabled={!link.title.trim() || !link.url.startsWith('https://')}>
              Add link
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
