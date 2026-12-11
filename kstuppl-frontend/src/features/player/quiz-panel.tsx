'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, Notice } from '@/components/ui/display';
import { FormError, Input } from '@/components/ui/form';
import { Markdown } from '@/components/ui/markdown';
import { api, errorMessage } from '@/lib/api/client';
import type { AttemptView, LessonContent } from '@/lib/api/types';
import { cn, formatDateTime } from '@/lib/utils/format';

type Answers = Record<string, { optionIds?: string[]; text?: string }>;

export function QuizPanel({ quiz, preview, onGraded }: { quiz: NonNullable<LessonContent['quiz']>; preview: boolean; onGraded: () => void }) {
  const qc = useQueryClient();
  const open = quiz.attempts.find((a) => a.status === 'IN_PROGRESS');
  const [attemptId, setAttemptId] = useState<string | null>(open?.id ?? null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const used = quiz.attempts.length;
  const best = quiz.attempts.filter((a) => a.status === 'SUBMITTED').reduce((m, a) => Math.max(m, a.scorePercent), -1);
  const passed = quiz.attempts.some((a) => a.passed);
  const exhausted = quiz.maxAttempts !== null && used >= quiz.maxAttempts && !open;

  const start = useMutation({
    mutationFn: () => api.post<AttemptView>(`quizzes/${quiz.id}/attempts`),
    onSuccess: (v) => {
      qc.setQueryData(['attempt', v.attempt.id], v);
      setReviewId(null);
      setAttemptId(v.attempt.id);
    },
  });

  if (attemptId) {
    return (
      <AttemptRunner
        attemptId={attemptId}
        onDone={(id) => {
          setAttemptId(null);
          setReviewId(id);
          onGraded();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {quiz.instructions && <Markdown>{quiz.instructions}</Markdown>}
      <dl className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
        {[
          ['Questions', quiz.questionCount],
          ['Pass mark', `${quiz.passPercent}%`],
          ['Attempts', quiz.maxAttempts ? `${used} of ${quiz.maxAttempts}` : `${used} (unlimited)`],
          ['Time limit', quiz.timeLimitMinutes ? `${quiz.timeLimitMinutes} min` : 'None'],
        ].map(([k, v]) => (
          <div key={k} className="bg-white px-4 py-3">
            <dt className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{k}</dt>
            <dd className="mt-1 font-heading text-[18px] font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      {passed && (
        <Notice tone="success" title={`Passed — best score ${best}%`}>
          This quiz counts towards your course completion.
        </Notice>
      )}
      {preview ? (
        <Notice tone="info" title="Preview mode">
          Learners take the quiz here. Attempts are not recorded while previewing.
        </Notice>
      ) : exhausted ? (
        <Notice tone="warning" title="No attempts remaining">
          You have used every attempt for this quiz.
        </Notice>
      ) : (
        <Button size="lg" loading={start.isPending} onClick={() => start.mutate()}>
          {used ? 'Start a new attempt' : 'Start quiz'}
        </Button>
      )}
      <FormError message={start.error ? errorMessage(start.error) : null} />
      {quiz.attempts.filter((a) => a.status === 'SUBMITTED').length > 0 && (
        <div>
          <h3 className="mb-3 text-[16px] font-bold">Your attempts</h3>
          <ul className="divide-y divide-line border border-line bg-white">
            {quiz.attempts
              .filter((a) => a.status === 'SUBMITTED')
              .map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[14px]">
                  <span>
                    Attempt {a.attemptNumber} · {formatDateTime(a.submittedAt)}
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">{a.scorePercent}%</span>
                    <Badge tone={a.passed ? 'success' : 'danger'}>{a.passed ? 'Passed' : 'Not passed'}</Badge>
                    <button type="button" className="font-semibold text-jade hover:underline" onClick={() => setReviewId(a.id)}>
                      Review
                    </button>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
      {reviewId && <AttemptReview attemptId={reviewId} />}
    </div>
  );
}

function useCountdown(expiresAt: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (!expiresAt) return null;
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
}

function AttemptRunner({ attemptId, onDone }: { attemptId: string; onDone: (id: string) => void }) {
  const storageKey = `kst-attempt-${attemptId}`;
  const q = useQuery({ queryKey: ['attempt', attemptId], queryFn: () => api.get<AttemptView>(`attempts/${attemptId}`), staleTime: Infinity });
  const [answers, setAnswers] = useState<Answers>(() => {
    if (typeof window === 'undefined') return {};
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') as Answers;
    } catch {
      return {};
    }
  });
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify(answers));
  }, [answers, storageKey]);
  const submit = useMutation({
    mutationFn: () => api.post<AttemptView>(`attempts/${attemptId}/submit`, { answers: Object.entries(answers).map(([questionId, a]) => ({ questionId, ...a })) }),
    onSuccess: () => {
      sessionStorage.removeItem(storageKey);
      setConfirm(false);
      onDone(attemptId);
    },
  });
  const remaining = useCountdown(q.data?.attempt.expiresAt);
  useEffect(() => {
    if (remaining === 0 && !submit.isPending && !submit.isSuccess) submit.mutate();
  }, [remaining, submit]);

  const alreadySubmitted = Boolean(q.data && !q.data.questions);
  useEffect(() => {
    if (alreadySubmitted) onDone(attemptId);
  }, [alreadySubmitted, attemptId, onDone]);

  if (q.isLoading) return <p className="text-muted">Loading questions…</p>;
  if (q.error || !q.data) return <FormError message={errorMessage(q.error)} />;
  if (!q.data.questions) return null;
  const questions = q.data.questions;
  const answered = questions.filter((qq) => (answers[qq.id]?.optionIds?.length ?? 0) > 0 || answers[qq.id]?.text?.trim()).length;

  return (
    <div>
      <div className="sticky top-16 z-10 -mx-1 mb-6 flex flex-wrap items-center justify-between gap-3 border border-line bg-white px-4 py-3">
        <span className="text-[14px]">
          Attempt {q.data.attempt.attemptNumber} · {answered} of {questions.length} answered
        </span>
        {remaining !== null && (
          <span className={cn('inline-flex items-center gap-1.5 font-mono text-[15px] font-semibold', remaining < 60 ? 'text-danger' : 'text-ink')} role="timer" aria-live="off">
            <Clock className="size-4" aria-hidden /> {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
          </span>
        )}
      </div>
      <ol className="space-y-6">
        {questions.map((question, i) => {
          const a = answers[question.id] ?? {};
          const multi = question.type === 'MULTIPLE_CHOICE';
          return (
            <li key={question.id} className="border border-line bg-white p-5">
              <fieldset>
                <legend className="mb-1 flex w-full justify-between gap-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <span>
                    Question {i + 1} {multi && '· select all that apply'}
                  </span>
                  <span>
                    {question.points} pt{question.points > 1 ? 's' : ''}
                  </span>
                </legend>
                <Markdown className="font-sans text-[16px] [&_p]:my-1">{question.prompt}</Markdown>
                {question.type === 'SHORT_ANSWER' ? (
                  <Input className="mt-4" aria-label={`Answer to question ${i + 1}`} maxLength={1000} value={a.text ?? ''} onChange={(e) => setAnswers((s) => ({ ...s, [question.id]: { text: e.target.value } }))} />
                ) : (
                  <div className="mt-4 space-y-2">
                    {question.options.map((o) => {
                      const checked = a.optionIds?.includes(o.id) ?? false;
                      return (
                        <label key={o.id} className={cn('flex cursor-pointer items-start gap-3 border px-4 py-3 text-[15px]', checked ? 'border-jade bg-jade-50' : 'border-line hover:border-line-strong')}>
                          <input
                            type={multi ? 'checkbox' : 'radio'}
                            name={question.id}
                            className="mt-1 size-4 accent-jade"
                            checked={checked}
                            onChange={(e) =>
                              setAnswers((s) => {
                                const current = s[question.id]?.optionIds ?? [];
                                const optionIds = multi ? (e.target.checked ? [...current, o.id] : current.filter((x) => x !== o.id)) : [o.id];
                                return { ...s, [question.id]: { optionIds } };
                              })
                            }
                          />
                          <span>{o.text}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>
      <FormError message={submit.error ? errorMessage(submit.error) : null} />
      <Button size="lg" className="mt-6" onClick={() => setConfirm(true)} loading={submit.isPending}>
        Submit answers
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Submit your answers?"
        description={answered < questions.length ? `You have answered ${answered} of ${questions.length} questions. Unanswered questions score zero.` : 'Your answers will be graded straight away.'}
        confirmLabel="Submit"
        loading={submit.isPending}
        onConfirm={() => submit.mutate()}
      />
    </div>
  );
}

function AttemptReview({ attemptId }: { attemptId: string }) {
  const q = useQuery({ queryKey: ['attempt-review', attemptId], queryFn: () => api.get<AttemptView>(`attempts/${attemptId}`) });
  const review = q.data?.review;
  if (!q.data || !review) return null;
  const a = q.data.attempt;
  const answerKey = q.data.answerKey;
  return (
    <section className="border-t border-line pt-6" aria-labelledby="review-title">
      <h3 id="review-title" className="text-[18px] font-bold">
        Attempt {a.attemptNumber}: {a.scorePercent}% ({a.scorePoints} of {a.maxPoints} points) — {a.passed ? 'passed' : 'not passed'}
      </h3>
      {answerKey === 'after-finish' && <p className="mt-1 text-[14px] text-muted">Correct answers appear here once you pass the quiz or use all your attempts.</p>}
      {answerKey === 'never' && <p className="mt-1 text-[14px] text-muted">The instructor has chosen not to reveal correct answers for this quiz.</p>}
      <ol className="mt-5 space-y-4">
        {review.map((r, i) => (
          <li key={r.id} className={cn('border-l-4 border bg-white p-5', r.isCorrect ? 'border-line border-l-success' : 'border-line border-l-danger')}>
            <p className="flex items-center gap-2 text-[13px] font-semibold text-muted">
              {r.isCorrect ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <XCircle className="size-4 text-danger" aria-hidden />}
              Question {i + 1} · {r.pointsAwarded}/{r.points}
            </p>
            <Markdown className="mt-1 font-sans text-[15.5px] [&_p]:my-1">{r.prompt}</Markdown>
            {r.type === 'SHORT_ANSWER' ? (
              <p className="mt-2 text-[14.5px]">
                Your answer: <strong>{r.textAnswer || '—'}</strong>
                {r.acceptedAnswers.length > 0 && <span className="text-muted"> · accepted: {r.acceptedAnswers.join(', ')}</span>}
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-[14.5px]">
                {r.options.map((o) => {
                  const selected = r.selectedOptionIds.includes(o.id);
                  return (
                    <li key={o.id} className={cn('flex items-center gap-2 px-3 py-1.5', o.isCorrect ? 'bg-[#effaf2]' : selected ? 'bg-[#fdf2f2]' : '')}>
                      <span className="w-20 shrink-0 text-[12px] font-semibold text-muted">{selected ? 'Your choice' : ''}</span>
                      {o.text}
                      {o.isCorrect && <CheckCircle2 className="ml-auto size-4 text-success" aria-label="Correct answer" />}
                    </li>
                  );
                })}
              </ul>
            )}
            {r.explanation && <p className="mt-3 border-l-2 border-gold bg-paper px-3 py-2 text-[14px]">{r.explanation}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
