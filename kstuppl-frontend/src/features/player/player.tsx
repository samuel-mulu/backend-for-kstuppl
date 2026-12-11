'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, Circle, FileQuestion, FileText, ListChecks, Lock, PlayCircle, Star, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Notice, Progress, Skeleton } from '@/components/ui/display';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { Player as PlayerData, PlayerLesson } from '@/lib/api/types';
import { isStaff, useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';
import { useDuration } from '@/lib/utils/use-duration';
import { LessonView } from './lesson-view';
import { NavButton } from './nav-button';
import { ReviewDialog } from './review-dialog';

const ICON = { VIDEO: PlayCircle, ARTICLE: FileText, QUIZ: FileQuestion, ASSIGNMENT: ListChecks } as const;

export function Player({ slug }: { slug: string }) {
  const t = useTranslations('player');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [panel, setPanel] = useState<'content' | 'curriculum'>('content');
  const [reviewOpen, setReviewOpen] = useState(false);
  const player = useQuery({ queryKey: ['player', slug], queryFn: () => api.get<PlayerData>(`learn/${slug}`), staleTime: 15_000 });
  const data = player.data;
  const lessons = data?.sections.flatMap((s) => s.lessons) ?? [];
  const requested = params.get('lesson');
  const currentId = (requested && lessons.some((l) => l.id === requested) ? requested : null) ?? data?.resumeLessonId ?? lessons[0]?.id ?? null;
  const current = lessons.find((l) => l.id === currentId);

  const go = (lessonId: string) => {
    setPanel('content');
    router.push(`${pathname}?lesson=${lessonId}`, { scroll: false });
    window.scrollTo({ top: 0 });
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['player', slug] });
    void qc.invalidateQueries({ queryKey: ['enrollments'] });
  };

  useEffect(() => {
    document.title = current ? `${current.title} · ${data?.course.title}` : (data?.course.title ?? t('learning'));
  }, [current, data?.course.title, t]);

  if (player.isLoading) return <PlayerSkeleton />;
  if (player.error || !data) {
    const notEnrolled = player.error instanceof ApiError && (player.error.status === 403 || player.error.status === 404);
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        {notEnrolled ? (
          <EmptyState
            title={t('notEnrolled')}
            description={t('notEnrolledBody')}
            action={
              <Button asChild>
                <Link href={`/courses/${slug}`}>{t('viewCourse')}</Link>
              </Button>
            }
          />
        ) : (
          <ErrorState message={errorMessage(player.error)} onRetry={() => player.refetch()} />
        )}
      </div>
    );
  }

  const progress = data.enrollment?.progressPercent ?? 0;
  const completion = data.completion;

  const curriculum = (
    <nav aria-label={t('curriculumLabel')} className="divide-y divide-line">
      {data.sections.map((s, si) => (
        <div key={s.id}>
          <p className="bg-paper px-4 py-3 font-heading text-[14px] font-bold">
            <span className="mr-2 font-serif italic text-gold">{si + 1}.</span>
            {s.title}
          </p>
          <ul>
            {s.lessons.map((l) => (
              <CurriculumItem key={l.id} lesson={l} active={l.id === currentId} onSelect={() => go(l.id)} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white px-3 sm:px-5">
        <Link href={`/courses/${data.course.slug}`} aria-label={t('backToCourse')} className="shrink-0">
          <LogoMark className="size-8" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-heading text-[15px] font-bold">{data.course.title}</p>
          {data.mode === 'learner' && (
            <div className="flex items-center gap-2">
              <Progress value={progress} className="max-w-[180px]" label={t('progress')} />
              <span className="text-[12px] text-muted">{progress}%</span>
            </div>
          )}
        </div>
        {data.mode === 'learner' && me && (
          <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => setReviewOpen(true)}>
            <Star /> {t('rate')}
          </Button>
        )}
        <Button asChild variant="secondary" size="sm">
          <Link href={data.mode === 'preview' ? (me && isStaff(me) ? `/admin/courses/${data.course.id}` : `/instructor/courses/${data.course.id}`) : '/learning'}>
            <X /> <span className="hidden sm:inline">{t('exit')}</span>
          </Link>
        </Button>
      </header>
      {data.mode === 'preview' && (
        <div className="border-b border-[#c9d7f5] bg-[#f0f4fd] px-4 py-2 text-center text-[14px] text-info">{t('previewBanner')}</div>
      )}

      <div className="flex border-b border-line bg-white lg:hidden" role="tablist">
        {(['content', 'curriculum'] as const).map((p) => (
          <button key={p} type="button" role="tab" aria-selected={panel === p} onClick={() => setPanel(p)} className={cn('flex-1 border-b-2 py-3 text-[14px] font-semibold capitalize', panel === p ? 'border-jade text-jade' : 'border-transparent text-muted')}>
            {p === 'content' ? t('lessonTab') : t('curriculumTab')}
          </button>
        ))}
      </div>

      <div className="flex flex-1 lg:grid lg:grid-cols-[1fr_360px]">
        <main id="main" className={cn('min-w-0 flex-1', panel !== 'content' && 'hidden lg:block')}>
          {completion?.complete && (
            <CompletionBanner certificateEnabled={data.course.certificateEnabled} certificate={data.certificate} onReview={() => setReviewOpen(true)} />
          )}
          {current ? (
            current.locked ? (
              <div className="mx-auto max-w-3xl p-6">
                <Notice tone="warning" title={t('lockedTitle')}>
                  {t('lockedBody')}
                </Notice>
              </div>
            ) : (
              <LessonView key={current.id} lessonId={current.id} onProgress={refresh} onNavigate={go} />
            )
          ) : (
            <div className="p-6">
              <EmptyState title={t('noLessons')} />
            </div>
          )}
          {completion && !completion.complete && <RequirementsSummary completion={completion} onSelect={go} />}
        </main>
        <aside className={cn('border-l border-line bg-white lg:sticky lg:top-16 lg:block lg:h-[calc(100dvh-4rem)] lg:overflow-y-auto', panel === 'curriculum' ? 'block w-full' : 'hidden')}>
          {curriculum}
        </aside>
      </div>

      {current && (
        <div className="sticky bottom-0 z-20 flex items-center justify-between gap-2 border-t border-line bg-white px-3 py-2 lg:hidden">
          <NavButton lessons={lessons} currentId={current.id} dir={-1} onGo={go} />
          <NavButton lessons={lessons} currentId={current.id} dir={1} onGo={go} />
        </div>
      )}
      {data.mode === 'learner' && <ReviewDialog open={reviewOpen} onOpenChange={setReviewOpen} courseId={data.course.id} />}
    </div>
  );
}

/** Same frame as the loaded player: header, video area and curriculum column. */
function PlayerSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-paper" role="status" aria-label="Loading course">
      <div className="flex h-16 items-center gap-3 border-b border-line bg-white px-3 sm:px-5">
        <Skeleton className="size-8" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-64 max-w-full" />
          <Skeleton className="h-2 w-44" />
        </div>
      </div>
      <div className="flex flex-1 lg:grid lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 flex-1">
          <div className="bg-ink">
            <div className="mx-auto aspect-video max-w-5xl animate-pulse bg-white/5" />
          </div>
          <div className="mx-auto max-w-4xl space-y-3 px-4 pt-8 sm:px-8">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
        <div className="hidden space-y-px border-l border-line bg-white lg:block">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex gap-3 px-4 py-3">
              <Skeleton className="size-[18px] shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CurriculumItem({ lesson, active, onSelect }: { lesson: PlayerLesson; active: boolean; onSelect: () => void }) {
  const t = useTranslations('player');
  const tc = useTranslations('common');
  const duration = useDuration();
  const Icon = ICON[lesson.type];
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'page' : undefined}
        className={cn('flex w-full items-start gap-3 border-l-[3px] px-4 py-3 text-left text-[14px] transition-colors', active ? 'border-jade bg-jade-50' : 'border-transparent hover:bg-paper', lesson.locked && 'text-muted')}
      >
        <span className="mt-0.5 shrink-0" aria-hidden>
          {lesson.completed ? <CheckCircle2 className="size-[18px] text-success" /> : lesson.locked ? <Lock className="size-[18px] text-muted" /> : <Circle className="size-[18px] text-line-strong" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block', active && 'font-semibold')}>{lesson.title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            <Icon className="size-3.5" />
            {tc(`lessonType.${lesson.type}`)}
            {lesson.durationMinutes > 0 && ` · ${duration(lesson.durationMinutes)}`}
            {!lesson.isRequired && ` · ${t('optional')}`}
          </span>
        </span>
        <span className="sr-only">{lesson.completed ? t('statusCompleted') : lesson.locked ? t('statusLocked') : t('statusOpen')}</span>
      </button>
    </li>
  );
}

function CompletionBanner({ certificateEnabled, certificate, onReview }: { certificateEnabled: boolean; certificate: PlayerData['certificate']; onReview: () => void }) {
  const t = useTranslations('player');
  return (
    <div className="border-b border-line bg-evergreen px-6 py-5 text-white">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-4">
        <Award className="size-8 shrink-0 text-gold" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-[18px] font-bold text-white">{t('completedTitle')}</p>
          <p className="text-[14px] text-white/80">{certificateEnabled ? (certificate ? t('certificateIssued', { code: certificate.verificationCode }) : t('certificatePreparing')) : t('noCertificate')}</p>
        </div>
        <div className="flex gap-2">
          {certificate && (
            <Button asChild variant="gold" size="sm">
              <Link href="/learning/certificates">{t('viewCertificate')}</Link>
            </Button>
          )}
          <Button variant="secondary" size="sm" className="border-white/40 bg-transparent text-white hover:border-white hover:text-white" onClick={onReview}>
            {t('rateCourse')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function RequirementsSummary({ completion, onSelect }: { completion: NonNullable<PlayerData['completion']>; onSelect: (id: string) => void }) {
  const t = useTranslations('player');
  const items = [
    ...completion.lessons.remaining.map((l) => ({ id: l.id, title: l.title, kind: t('kindLesson') })),
    ...completion.quizzes.pending.map((q) => ({ id: q.lessonId, title: q.title, kind: t('kindQuiz') })),
    ...completion.assignments.pending.map((a) => ({ id: a.lessonId, title: a.title, kind: t('kindAssignment') })),
  ];
  if (!items.length) return null;
  return (
    <section className="mx-auto max-w-4xl px-4 py-10 sm:px-8" aria-labelledby="remaining">
      <h2 id="remaining" className="text-[17px] font-bold">
        {t('remainingTitle')}
      </h2>
      <p className="mt-1 text-[14px] text-muted">
        {t('lessonsDone', { done: completion.lessons.completed, required: completion.lessons.required })}
        {completion.assignments.awaitingGrade > 0 && ` · ${t('awaitingGrade', { count: completion.assignments.awaitingGrade })}`}
      </p>
      <ul className="mt-4 divide-y divide-line border border-line bg-white">
        {items.slice(0, 8).map((i) => (
          <li key={`${i.kind}-${i.id}`}>
            <button type="button" onClick={() => onSelect(i.id)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[14.5px] hover:bg-paper">
              <span>{i.title}</span>
              <span className="shrink-0 text-[12px] text-muted">{i.kind}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > 8 && <p className="mt-2 text-[13px] text-muted">{t('andMore', { count: items.length - 8 })}</p>}
    </section>
  );
}
