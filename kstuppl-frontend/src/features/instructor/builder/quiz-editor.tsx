'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { ErrorState, LoadingBlock, Notice } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { QuestionType } from '@/lib/api/types';
import { cn } from '@/lib/utils/format';
import type { AuthoringQuestion, AuthoringQuiz } from '../types';
import { courseKey } from '../use-course';

const TYPE_LABEL: Record<QuestionType, string> = { SINGLE_CHOICE: 'Single choice', MULTIPLE_CHOICE: 'Multiple choice', TRUE_FALSE: 'True / false', SHORT_ANSWER: 'Short answer' };

export function QuizEditor({ lessonId, courseId, editable }: { lessonId: string; courseId: string; editable: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['authoring-quiz', lessonId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<AuthoringQuiz>(`instructor/lessons/${lessonId}/quiz`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: courseKey(courseId) });
  };
  const [editing, setEditing] = useState<AuthoringQuestion | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AuthoringQuestion | null>(null);
  const reorder = useMutation({ mutationFn: (ids: string[]) => api.put(`instructor/quizzes/${q.data!.id}/questions/order`, { questionIds: ids }), onSuccess: refresh, onError: (e) => toast.error('Could not reorder', errorMessage(e)) });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`instructor/questions/${id}`),
    onSuccess: () => {
      setDeleting(null);
      refresh();
    },
    onError: (e) => toast.error('Could not delete the question', errorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock rows={3} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} />;
  const quiz = q.data;
  const move = (i: number, d: -1 | 1) => {
    const ids = quiz.questions.map((x) => x.id);
    const j = i + d;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    reorder.mutate(ids);
  };

  return (
    <div className="space-y-8">
      <QuizSettings quiz={quiz} editable={editable} onSaved={refresh} />
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[16px] font-bold">Questions ({quiz.questions.length})</h3>
          {editable && editing === null && (
            <Button size="sm" onClick={() => setEditing('new')}>
              <Plus /> Add question
            </Button>
          )}
        </div>
        {quiz._count.attempts > 0 && <Notice tone="info" className="mb-3">Learners have already attempted this quiz. Edits apply to future attempts only.</Notice>}
        {editing === 'new' && <QuestionForm quizId={quiz.id} onDone={() => (setEditing(null), refresh())} />}
        <ol className="space-y-3">
          {quiz.questions.map((question, i) =>
            editing !== 'new' && editing?.id === question.id ? (
              <li key={question.id}>
                <QuestionForm quizId={quiz.id} question={question} onDone={() => (setEditing(null), refresh())} />
              </li>
            ) : (
              <li key={question.id} className="border border-line bg-white p-4">
                <div className="flex items-start gap-3">
                  <span className="font-serif italic text-gold">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
                      {TYPE_LABEL[question.type]} · {question.points} pt
                    </p>
                    <p className="mt-1 whitespace-pre-line text-[15px]">{question.prompt}</p>
                    {question.type === 'SHORT_ANSWER' ? (
                      <p className="mt-2 text-[13px] text-muted">Accepted: {question.acceptedAnswers.join(' · ')}</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-[14px]">
                        {question.options.map((o) => (
                          <li key={o.id} className={cn('flex items-center gap-2', o.isCorrect ? 'font-semibold text-success' : 'text-ink')}>
                            {o.isCorrect ? <CheckCircle2 className="size-4" aria-label="Correct" /> : <span className="size-4" />}
                            {o.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {editable && editing === null && (
                    <div className="flex shrink-0 items-center">
                      <button type="button" className="p-1.5 text-muted hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                        <ArrowUp className="size-4" />
                      </button>
                      <button type="button" className="p-1.5 text-muted hover:text-ink disabled:opacity-30" disabled={i === quiz.questions.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                        <ArrowDown className="size-4" />
                      </button>
                      <button type="button" className="p-1.5 text-muted hover:text-jade" onClick={() => setEditing(question)} aria-label="Edit question">
                        <Pencil className="size-4" />
                      </button>
                      <button type="button" className="p-1.5 text-muted hover:text-danger" onClick={() => setDeleting(question)} aria-label="Delete question">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ),
          )}
        </ol>
        {!quiz.questions.length && editing === null && <p className="text-[14px] text-muted">No questions yet. A quiz needs at least one question before the course can be submitted.</p>}
      </section>
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this question?" tone="danger" confirmLabel="Delete" loading={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </div>
  );
}

function QuizSettings({ quiz, editable, onSaved }: { quiz: AuthoringQuiz; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const initial = { instructions: quiz.instructions, passPercent: quiz.passPercent, maxAttempts: quiz.maxAttempts ?? 0, timeLimitMinutes: quiz.timeLimitMinutes ?? 0, revealAnswers: quiz.revealAnswers };
  const [form, setForm] = useSyncedState(useMemo(() => ({ instructions: quiz.instructions, passPercent: quiz.passPercent, maxAttempts: quiz.maxAttempts ?? 0, timeLimitMinutes: quiz.timeLimitMinutes ?? 0, revealAnswers: quiz.revealAnswers }), [quiz]));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const save = useMutation({
    mutationFn: () => api.patch(`instructor/quizzes/${quiz.id}`, { instructions: form.instructions, passPercent: form.passPercent, maxAttempts: form.maxAttempts || null, timeLimitMinutes: form.timeLimitMinutes || null, revealAnswers: form.revealAnswers }),
    onSuccess: () => {
      onSaved();
      toast.success('Quiz rules saved');
    },
  });
  return (
    <fieldset disabled={!editable} className="space-y-4 border border-line bg-paper p-4">
      <legend className="px-1 text-[14px] font-bold">Rules</legend>
      <Field label="Instructions for learners" optional>
        {(p) => <Textarea {...p} rows={3} maxLength={4000} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Pass mark (%)">{(p) => <Input {...p} type="number" min={1} max={100} value={form.passPercent} onChange={(e) => setForm({ ...form, passPercent: Number(e.target.value) })} />}</Field>
        <Field label="Attempts allowed" hint="0 = unlimited">
          {(p) => <Input {...p} type="number" min={0} max={50} value={form.maxAttempts} onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })} />}
        </Field>
        <Field label="Time limit (minutes)" hint="0 = no limit">
          {(p) => <Input {...p} type="number" min={0} max={600} value={form.timeLimitMinutes} onChange={(e) => setForm({ ...form, timeLimitMinutes: Number(e.target.value) })} />}
        </Field>
      </div>
      <Checkbox label="Show correct answers and explanations after each attempt" checked={form.revealAnswers} onChange={(e) => setForm({ ...form, revealAnswers: e.target.checked })} />
      <FormError message={save.error ? errorMessage(save.error) : null} />
      {editable && (
        <Button size="sm" variant="secondary" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
          Save rules
        </Button>
      )}
    </fieldset>
  );
}

function QuestionForm({ quizId, question, onDone }: { quizId: string; question?: AuthoringQuestion; onDone: () => void }) {
  const [type, setType] = useState<QuestionType>(question?.type ?? 'SINGLE_CHOICE');
  const [prompt, setPrompt] = useState(question?.prompt ?? '');
  const [explanation, setExplanation] = useState(question?.explanation ?? '');
  const [points, setPoints] = useState(question?.points ?? 1);
  const [options, setOptions] = useState<{ text: string; isCorrect: boolean }[]>(
    question?.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })) ?? [
      { text: '', isCorrect: true },
      { text: '', isCorrect: false },
    ],
  );
  const [accepted, setAccepted] = useState<string>(question?.acceptedAnswers.join('\n') ?? '');

  const changeType = (next: QuestionType) => {
    setType(next);
    if (next === 'TRUE_FALSE' && (options.length !== 2 || options[0]?.text !== 'True'))
      setOptions([
        { text: 'True', isCorrect: true },
        { text: 'False', isCorrect: false },
      ]);
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        type,
        prompt: prompt.trim(),
        explanation: explanation.trim() || undefined,
        points,
        ...(type === 'SHORT_ANSWER'
          ? {
              acceptedAnswers: accepted
                .split('\n')
                .map((a) => a.trim())
                .filter(Boolean),
            }
          : { options: options.map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect })).filter((o) => o.text) }),
      };
      return question ? api.put(`instructor/questions/${question.id}`, body) : api.post(`instructor/quizzes/${quizId}/questions`, body);
    },
    onSuccess: onDone,
  });

  const correctCount = options.filter((o) => o.isCorrect && o.text.trim()).length;
  const filled = options.filter((o) => o.text.trim()).length;
  const problem =
    prompt.trim().length < 3
      ? 'Write the question'
      : type === 'SHORT_ANSWER'
        ? !accepted.trim()
          ? 'Add at least one accepted answer'
          : null
        : filled < 2
          ? 'Add at least two options'
          : correctCount === 0
            ? 'Mark the correct answer'
            : type !== 'MULTIPLE_CHOICE' && correctCount > 1
              ? 'Only one answer can be correct'
              : null;

  return (
    <div className="mb-3 space-y-4 border-2 border-jade bg-white p-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
        <Field label="Question type">
          {(p) => (
            <Select {...p} value={type} onChange={(e) => changeType(e.target.value as QuestionType)}>
              {Object.entries(TYPE_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Points">{(p) => <Input {...p} type="number" min={1} max={100} value={points} onChange={(e) => setPoints(Number(e.target.value))} />}</Field>
      </div>
      <Field label="Question">{(p) => <Textarea {...p} rows={3} maxLength={4000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />}</Field>
      {type === 'SHORT_ANSWER' ? (
        <Field label="Accepted answers" hint="One per line. Matching ignores capital letters and extra spaces.">
          {(p) => <Textarea {...p} rows={3} value={accepted} onChange={(e) => setAccepted(e.target.value)} />}
        </Field>
      ) : (
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">Options — {type === 'MULTIPLE_CHOICE' ? 'tick every correct option' : 'select the correct option'}</legend>
          <ul className="space-y-2">
            {options.map((o, i) => (
              <li key={i} className="flex items-center gap-2">
                <input
                  type={type === 'MULTIPLE_CHOICE' ? 'checkbox' : 'radio'}
                  name="correct"
                  className="size-4 accent-jade"
                  aria-label={`Option ${i + 1} is correct`}
                  checked={o.isCorrect}
                  onChange={(e) => setOptions(options.map((x, j) => (type === 'MULTIPLE_CHOICE' ? (j === i ? { ...x, isCorrect: e.target.checked } : x) : { ...x, isCorrect: j === i })))}
                />
                <Input className="h-10" value={o.text} maxLength={1000} disabled={type === 'TRUE_FALSE'} aria-label={`Option ${i + 1}`} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                {type !== 'TRUE_FALSE' && options.length > 2 && (
                  <button type="button" className="p-1.5 text-muted hover:text-danger" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
                    <X className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {type !== 'TRUE_FALSE' && options.length < 10 && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline" onClick={() => setOptions([...options, { text: '', isCorrect: false }])}>
              <Plus className="size-4" aria-hidden /> Add option
            </button>
          )}
        </fieldset>
      )}
      <Field label="Explanation" optional hint="Shown after an attempt when answers are revealed.">
        {(p) => <Textarea {...p} rows={2} maxLength={4000} value={explanation} onChange={(e) => setExplanation(e.target.value)} />}
      </Field>
      <FormError message={save.error ? errorMessage(save.error) : null} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-warning">{problem}</span>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
          <Button size="sm" loading={save.isPending} disabled={Boolean(problem)} onClick={() => save.mutate()}>
            {question ? 'Save question' : 'Add question'}
          </Button>
        </div>
      </div>
    </div>
  );
}
