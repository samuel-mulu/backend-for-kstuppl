'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, Eye, FileText, ListChecks, PenLine, PlayCircle, Star } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { CourseCover } from '@/components/shared/course-cover';
import { YouTubeEmbed } from '@/components/shared/youtube-player';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, ErrorState, LoadingBlock, Notice, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input, Radio, Textarea } from '@/components/ui/form';
import { Markdown } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import type { ManagedCourse, ManagedLesson } from '@/features/instructor/types';
import { api, errorMessage } from '@/lib/api/client';
import type { Taxonomy } from '@/lib/api/types';
import { COURSE_STATUS_LABEL, DIFFICULTY_LABEL, duration, etbToMinor, formatDateTime, LESSON_TYPE_LABEL, minorToEtb, money, plural } from '@/lib/utils/format';

const LESSON_ICON = { VIDEO: PlayCircle, ARTICLE: FileText, QUIZ: ListChecks, ASSIGNMENT: PenLine } as const;

export default function AdminCourseReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin-course', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ManagedCourse>(`admin/courses/${id}`) });
  const tax = useQuery({ queryKey: ['admin-taxonomy'], queryFn: () => api.get<Taxonomy>('admin/taxonomy'), staleTime: 5 * 60_000 });
  const [dialog, setDialog] = useState<'decision' | 'archive' | 'restore' | 'price' | null>(null);

  const refresh = (msg: string) => {
    setDialog(null);
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['admin-courses'] });
    void qc.invalidateQueries({ queryKey: ['admin-overview'] });
    toast.success(msg);
  };
  const archive = useMutation({ mutationFn: (note: string) => api.post(`admin/courses/${id}/archive`, { note }), onSuccess: () => refresh('Course archived'), onError: (e) => toast.error('Not archived', errorMessage(e)) });
  const restore = useMutation({ mutationFn: () => api.post(`admin/courses/${id}/restore`), onSuccess: () => refresh('Course restored'), onError: (e) => toast.error('Not restored', errorMessage(e)) });
  const feature = useMutation({
    mutationFn: (isFeatured: boolean) => api.patch(`admin/courses/${id}/featured`, { isFeatured }),
    onSuccess: (_d, f) => refresh(f ? 'Featured on the home page' : 'Removed from featured'),
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const c = q.data;
  const t = tax.data;
  const name = (list: { id: string; name: string }[] | undefined, id: string | null) => (id ? (list?.find((x) => x.id === id)?.name ?? '…') : '—');
  const lessons = c.sections.flatMap((s) => s.lessons);
  const minutes = lessons.reduce((m, l) => m + l.durationMinutes, 0);

  return (
    <>
      <Link href="/admin/courses" className="mb-4 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Courses
      </Link>
      <PageHeader
        eyebrow={`By ${c.instructor.name}`}
        title={c.title}
        description={c.subtitle}
        actions={
          <>
            <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status]} />
            <Button asChild variant="secondary" size="sm">
              <Link href={`/learn/${c.slug}`} target="_blank">
                <Eye /> Preview as learner
              </Link>
            </Button>
            {c.status === 'PUBLISHED' && (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/courses/${c.slug}`} target="_blank">
                  <ExternalLink /> Public page
                </Link>
              </Button>
            )}
          </>
        }
      />

      {c.status === 'PENDING_REVIEW' && (
        <Notice
          tone="info"
          title={`Submitted ${c.submittedAt ? formatDateTime(c.submittedAt) : ''}`}
          className="mb-6"
          action={
            <Button size="sm" onClick={() => setDialog('decision')}>
              Record decision
            </Button>
          }
        >
          Check the content against the publishing standards, preview the lessons, then approve or return it with clear changes.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Course page" />
            <div className="space-y-5 p-5">
              {c.thumbnailUrl && <CourseCover title={c.title} src={c.thumbnailUrl} className="max-w-md border border-line" />}
              {c.introVideoId && (
                <div className="max-w-xl">
                  <YouTubeEmbed videoId={c.introVideoId} title={`${c.title} introduction`} />
                </div>
              )}
              <Markdown>{c.description || '_No description_'}</Markdown>
              <div className="grid gap-5 md:grid-cols-2">
                <List title="Learners will be able to" items={c.outcomes} />
                <List title="Requirements" items={c.requirements} />
              </div>
              {c.audience && (
                <div>
                  <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Who it is for</h3>
                  <p className="text-[14px]">{c.audience}</p>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Curriculum" description={`${plural(c.sections.length, 'section')} · ${plural(lessons.length, 'lesson')} · ${duration(minutes)}`} />
            <ol className="divide-y divide-line">
              {c.sections.map((s, si) => (
                <li key={s.id} className="p-5">
                  <h3 className="font-heading font-bold text-ink">
                    {si + 1}. {s.title}
                  </h3>
                  {s.description && <p className="mt-1 text-[13px] text-muted">{s.description}</p>}
                  <ul className="mt-3 space-y-2">
                    {s.lessons.map((l) => (
                      <LessonRow key={l.id} lesson={l} />
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Readiness" />
            <div className="p-5">
              {c.readiness.length ? (
                <ul className="space-y-2 text-[14px]">
                  {c.readiness.map((r, i) => (
                    <li key={i} className="flex gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                      {r.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 text-[14px] text-success">
                  <CheckCircle2 className="size-4" aria-hidden /> Meets every automatic check
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Details" />
            <dl className="divide-y divide-line text-[14px]">
              {[
                ['Price', money(c.priceMinor)],
                ['Category', name(t?.categories, c.primaryCategoryId)],
                ['Education level', name(t?.levels, c.educationLevelId)],
                ['Subject', name(t?.subjects, c.subjectId)],
                ['Language', name(t?.languages, c.languageId)],
                ['Difficulty', DIFFICULTY_LABEL[c.difficulty]],
                ['Progression', c.progression === 'SEQUENTIAL' ? 'In order' : 'Any order'],
                ['Certificate', c.certificateEnabled ? 'Issued on completion' : 'None'],
                ['Learners', String(c._count.enrollments)],
                ['Instructor email', c.instructor.email],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-5 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right">{v}</dd>
                </div>
              ))}
            </dl>
            {c.prerequisites.length > 0 && <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Prerequisites: {c.prerequisites.map((p) => p.title).join(', ')}</p>}
          </Card>

          <Card>
            <CardHeader title="Operations" />
            <div className="flex flex-col gap-2 p-5">
              <Button variant="secondary" onClick={() => setDialog('price')}>
                Override price
              </Button>
              {c.status === 'PUBLISHED' && (
                <Button variant="secondary" loading={feature.isPending} onClick={() => feature.mutate(!c.isFeatured)}>
                  <Star className={c.isFeatured ? 'fill-gold text-gold' : ''} /> {c.isFeatured ? 'Remove from featured' : 'Feature on home page'}
                </Button>
              )}
              {c.status === 'ARCHIVED' ? (
                <Button variant="secondary" onClick={() => setDialog('restore')}>
                  Restore course
                </Button>
              ) : (
                <Button variant="danger-outline" onClick={() => setDialog('archive')}>
                  Archive course
                </Button>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Decision history" />
            {!c.decisions.length ? (
              <p className="p-5 text-[14px] text-muted">No decisions yet.</p>
            ) : (
              <ol className="divide-y divide-line">
                {c.decisions.map((d) => (
                  <li key={d.id} className="px-5 py-3 text-[14px]">
                    <p>
                      <span className="font-semibold">{d.action.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (x) => x.toUpperCase())}</span> · {d.actor.name}
                    </p>
                    <p className="text-[12px] text-muted">{formatDateTime(d.createdAt)}</p>
                    {d.note && <p className="mt-1 whitespace-pre-line text-muted">{d.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>

      {dialog === 'decision' && <DecisionDialog course={c} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'price' && <PriceDialog course={c} onClose={() => setDialog(null)} onDone={refresh} />}
      <ConfirmDialog
        open={dialog === 'archive'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Archive this course?"
        description="It disappears from the catalogue and cannot be bought. Enrolled learners keep their access and certificates."
        confirmLabel="Archive"
        tone="danger"
        reason={{ label: 'Reason, shared with the instructor', required: true }}
        loading={archive.isPending}
        onConfirm={(note) => archive.mutate(note)}
      />
      <ConfirmDialog
        open={dialog === 'restore'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Restore this course?"
        description={c.publishedAt ? 'It returns to the catalogue as published.' : 'It returns to the instructor as a draft.'}
        confirmLabel="Restore"
        loading={restore.isPending}
        onConfirm={() => restore.mutate()}
      />
    </>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">{title}</h3>
      {items.length ? (
        <ul className="list-disc space-y-1 pl-5 text-[14px]">
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-muted">None listed</p>
      )}
    </div>
  );
}

function LessonRow({ lesson: l }: { lesson: ManagedLesson }) {
  const Icon = LESSON_ICON[l.type];
  const detail =
    l.type === 'VIDEO'
      ? l.youtubeVideoId
        ? (l.videoTitle ?? 'YouTube video')
        : 'No video linked'
      : l.type === 'QUIZ'
        ? plural(l.quiz?._count.questions ?? 0, 'question')
        : l.type === 'ASSIGNMENT'
          ? l.assignment
            ? `${l.assignment.kind === 'PROJECT' ? 'Project' : 'Assignment'} · ${l.assignment.passPoints}/${l.assignment.maxPoints} to pass`
            : 'Not configured'
          : `${l.content.trim().split(/\s+/).filter(Boolean).length} words`;
  return (
    <li className="flex items-start gap-3 text-[14px]">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted" aria-label={LESSON_TYPE_LABEL[l.type]} />
      <div className="min-w-0 flex-1">
        <p className="text-ink">{l.title}</p>
        <p className="text-[12px] text-muted">
          {detail}
          {l.durationMinutes > 0 && ` · ${duration(l.durationMinutes)}`}
          {l.resources.length > 0 && ` · ${plural(l.resources.length, 'resource')}`}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        {l.isFreePreview && <Badge tone="info">Preview</Badge>}
        {!l.isRequired && <Badge>Optional</Badge>}
      </div>
    </li>
  );
}

function DecisionDialog({ course, onClose, onDone }: { course: ManagedCourse; onClose: () => void; onDone: (msg: string) => void }) {
  const [decision, setDecision] = useState<'APPROVE' | 'REQUEST_CHANGES'>(course.readiness.length ? 'REQUEST_CHANGES' : 'APPROVE');
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`admin/courses/${course.id}/decision`, { decision, note: note.trim() || undefined }),
    onSuccess: () => onDone(decision === 'APPROVE' ? 'Course approved and published' : 'Changes requested'),
  });
  const blocked = decision === 'REQUEST_CHANGES' && note.trim().length < 10;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Review decision"
      description="The instructor is notified by email and in the app."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={blocked} onClick={() => m.mutate()}>
            {decision === 'APPROVE' ? 'Approve and publish' : 'Return to instructor'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <fieldset className="space-y-2">
          <legend className="sr-only">Decision</legend>
          <Radio name="decision" checked={decision === 'APPROVE'} onChange={() => setDecision('APPROVE')} label="Approve" description="Publishes the course to the catalogue immediately." />
          <Radio name="decision" checked={decision === 'REQUEST_CHANGES'} onChange={() => setDecision('REQUEST_CHANGES')} label="Request changes" description="Returns the course to the instructor for editing." />
        </fieldset>
        {decision === 'APPROVE' && course.readiness.length > 0 && <Notice tone="warning">This course currently fails {plural(course.readiness.length, 'automatic check')}. Consider requesting changes instead.</Notice>}
        <Field label={decision === 'APPROVE' ? 'Note to the instructor' : 'What needs to change'} optional={decision === 'APPROVE'} hint={decision === 'REQUEST_CHANGES' ? 'Be specific: name the lessons and what to fix.' : undefined}>
          {(p) => <Textarea {...p} rows={6} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

function PriceDialog({ course, onClose, onDone }: { course: ManagedCourse; onClose: () => void; onDone: (msg: string) => void }) {
  const [price, setPrice] = useState(minorToEtb(course.priceMinor));
  const [note, setNote] = useState('');
  const minor = etbToMinor(price);
  const m = useMutation({
    mutationFn: () => api.patch(`admin/courses/${course.id}/price`, { priceMinor: minor, note: note.trim() }),
    onSuccess: () => onDone('Price updated'),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Override price"
      description="Applies to new purchases only. Existing orders keep the price paid."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={!/^\d+(\.\d{1,2})?$/.test(price.trim()) || !Number.isFinite(minor) || note.trim().length < 3} onClick={() => m.mutate()}>
            Save price
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <Field label="Price (ETB)" hint="Enter 0 to make the course free">
          {(p) => <Input {...p} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="w-40" />}
        </Field>
        <Field label="Reason" hint="Recorded in the audit log">
          {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}
        </Field>
      </div>
    </Dialog>
  );
}
