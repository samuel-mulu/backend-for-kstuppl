'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, ExternalLink, Link2, PlayCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useRef } from 'react';
import { YouTubePlayer } from '@/components/shared/youtube-player';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingBlock } from '@/components/ui/display';
import { Markdown } from '@/components/ui/markdown';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { LessonContent } from '@/lib/api/types';
import { fileSize } from '@/lib/utils/format';
import { AssignmentPanel } from './assignment-panel';
import { QuizPanel } from './quiz-panel';
import { NavButton } from './nav-button';

export function LessonView({ lessonId, onProgress, onNavigate }: { lessonId: string; onProgress: () => void; onNavigate: (id: string) => void }) {
  const t = useTranslations('player');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['lesson', lessonId], queryFn: () => api.get<LessonContent>(`learn/lessons/${lessonId}`), staleTime: 15_000 });
  const reload = () => {
    void qc.invalidateQueries({ queryKey: ['lesson', lessonId] });
    onProgress();
  };
  const complete = useMutation({
    mutationFn: (playback?: { positionSeconds: number; durationSeconds: number }) => api.post<{ progressPercent: number; completion: { complete: boolean } }>(`learn/lessons/${lessonId}/complete`, playback ?? {}),
    onSuccess: (r) => {
      reload();
      if (r.completion.complete) toast.success(t('courseCompleteToast'), t('courseCompleteToastBody'));
    },
    onError: (e) => toast.error(t('saveFailed'), errorMessage(e)),
  });
  const lastSaved = useRef(0);
  const savePosition = useCallback(
    (seconds: number) => {
      // Throttled: at most one write every 30 seconds while playing, plus one on leaving.
      if (Math.abs(seconds - lastSaved.current) < 30 && seconds !== 0) return;
      lastSaved.current = seconds;
      void api.put(`learn/lessons/${lessonId}/position`, { positionSeconds: Math.floor(seconds) }).catch(() => undefined);
    },
    [lessonId],
  );
  const autoComplete = useRef(false);

  if (q.isLoading) return <LoadingBlock rows={3} className="mx-auto max-w-4xl p-6" />;
  if (q.error || !q.data) return <ErrorState className="m-6" message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const { lesson, resources, progress, quiz, assignment, mode } = q.data;
  const done = Boolean(progress.completedAt);
  const learner = mode === 'learner';
  // Videos complete themselves near the end; readings (and videos without a player) are marked by hand.
  const watchToComplete = lesson.type === 'VIDEO' && Boolean(lesson.youtubeVideoId);
  const manual = (lesson.type === 'VIDEO' || lesson.type === 'ARTICLE') && !watchToComplete;

  async function openResource(id: string) {
    try {
      const { url } = await api.get<{ url: string }>(`learn/resources/${id}/download`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(t('resourceFailed'), errorMessage(e));
    }
  }

  return (
    <article className="pb-10">
      {lesson.type === 'VIDEO' && lesson.youtubeVideoId && (
        <div className="bg-ink">
          <div className="mx-auto max-w-5xl">
            <YouTubePlayer
              videoId={lesson.youtubeVideoId}
              title={lesson.videoTitle ?? lesson.title}
              startSeconds={done ? 0 : progress.positionSeconds}
              onPosition={learner ? savePosition : undefined}
              onNearlyComplete={(playback) => {
                if (learner && !done && !autoComplete.current) {
                  autoComplete.current = true;
                  complete.mutate(playback);
                }
              }}
            />
          </div>
        </div>
      )}
      <div className="mx-auto max-w-4xl px-4 pt-8 sm:px-8">
        <p className="eyebrow">{t(`eyebrow.${lesson.type}`)}</p>
        <h1 className="mt-2 text-[26px] font-extrabold leading-tight sm:text-[30px]">{lesson.title}</h1>

        {lesson.content && lesson.type !== 'QUIZ' && lesson.type !== 'ASSIGNMENT' && <Markdown className="mt-6">{lesson.content}</Markdown>}
        {lesson.content && (lesson.type === 'QUIZ' || lesson.type === 'ASSIGNMENT') && <Markdown className="mt-6">{lesson.content}</Markdown>}

        {quiz && (
          <div className="mt-8">
            <QuizPanel quiz={quiz} preview={!learner} onGraded={reload} />
          </div>
        )}
        {assignment && (
          <div className="mt-8">
            <AssignmentPanel assignment={assignment} preview={!learner} onSubmitted={reload} />
          </div>
        )}

        {resources.length > 0 && (
          <section className="mt-10 border-t border-line pt-6" aria-labelledby="resources">
            <h2 id="resources" className="text-[17px] font-bold">
              {t('resources')}
            </h2>
            <ul className="mt-3 divide-y divide-line border border-line bg-white">
              {resources.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => openResource(r.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14.5px] hover:bg-paper">
                    {r.kind === 'LINK' ? <Link2 className="size-4 text-jade" aria-hidden /> : <Download className="size-4 text-jade" aria-hidden />}
                    <span className="flex-1 font-medium">{r.title}</span>
                    <span className="text-[12px] text-muted">{r.asset ? fileSize(r.asset.sizeBytes) : <ExternalLink className="size-3.5" aria-label={t('externalLink')} />}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
          <div className="hidden lg:block">
            <NavButton lessons={navList(q.data)} currentId={lessonId} dir={-1} onGo={onNavigate} />
          </div>
          {(manual || watchToComplete) && learner ? (
            done ? (
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-success">
                <CheckCircle2 className="size-5" aria-hidden /> {t('completed')}
              </span>
            ) : watchToComplete ? (
              <span className="inline-flex items-center gap-2 text-[14px] text-muted">
                <PlayCircle className="size-4" aria-hidden /> {t('watchToComplete')}
              </span>
            ) : (
              <Button loading={complete.isPending} onClick={() => complete.mutate(undefined)}>
                <CheckCircle2 /> {t('markComplete')}
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="hidden lg:block">
            {q.data.nextLessonId ? (
              <Button
                variant={done || !manual || !learner ? 'primary' : 'secondary'}
                onClick={() => {
                  if (manual && learner && !done) complete.mutate(undefined);
                  onNavigate(q.data!.nextLessonId!);
                }}
              >
                {manual && learner && !done ? t('completeAndContinue') : t('nextLesson')}
              </Button>
            ) : (
              <span />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** Minimal ordered list for the previous/next buttons, derived from the lesson's neighbours. */
function navList(c: LessonContent) {
  return [c.previousLessonId, c.lesson.id, c.nextLessonId].filter((x): x is string => Boolean(x)).map((id) => ({ id }));
}
