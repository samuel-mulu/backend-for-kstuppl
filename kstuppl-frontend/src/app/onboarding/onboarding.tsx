'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingBlock } from '@/components/ui/display';
import { Field, FormError, Select, Textarea } from '@/components/ui/form';
import { emptyRequest, RequestFields, requestReady, useMyTraining, usePublicOffice } from '@/features/learner/training';
import { EducationFields, EmergencyFields, AboutFields, personalBody, personalValues } from '@/features/office/personal-fields';
import type { MyStudent } from '@/features/office/types';
import { api, errorMessage } from '@/lib/api/client';
import type { Me, Taxonomy } from '@/lib/api/types';
import { safeNext, useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';

const BASE_STEPS = ['Interests', 'Your stage', 'Your goal'];

export function Onboarding() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const locale = useLocale();
  const { data: me } = useMe();
  const taxonomy = useQuery({ queryKey: ['taxonomy'], queryFn: () => api.get<Taxonomy>('taxonomy'), staleTime: 10 * 60_000 });
  const [step, setStep] = useState(0);
  const [interests, setInterests] = useState<string[]>([]);
  const [levelId, setLevelId] = useState('');
  const [languageId, setLanguageId] = useState('');
  const [goal, setGoal] = useState('');
  const tt = useTranslations('training');
  // Training at a branch: an extra, optional step while programs are open for registration.
  const office = usePublicOffice();
  const training = useMyTraining();
  const [request, setRequest] = useState(emptyRequest);
  const [about, setAbout] = useState(() => personalValues());
  const offersTraining = Boolean(office.data?.programs.length && training.data && !training.data.registrations.length);
  const steps = offersTraining ? [...BASE_STEPS, tt('step')] : BASE_STEPS;

  const save = useMutation({
    mutationFn: async () => {
      if (offersTraining && step === 3 && requestReady(request)) {
        const { phone: _phone, ...details } = personalBody(about);
        await api.put('me/student', details);
        // Remembered at once, so pressing the button again after a later error does not ask twice.
        qc.setQueryData(['my-training'], await api.post<MyStudent>('me/student/programs', request));
      }
      return api.put('me/profile', {
        interestIds: interests,
        educationLevelId: levelId || null,
        languageId: languageId || null,
        learningGoal: goal.trim() || null,
        locale: ['en', 'am', 'ti'].includes(locale) ? locale : 'en',
        completeOnboarding: true,
      });
    },
    onSuccess: () => {
      qc.setQueryData<Me | null>(['me'], (m) => (m ? { ...m, onboarded: true } : m));
      void qc.invalidateQueries({ queryKey: ['my-training'] });
      if (request.programId && requestReady(request) && step === 3) return router.replace('/learning/programs');
      const next = safeNext(params.get('next'));
      const firstInterest = taxonomy.data?.categories.find((c) => c.id === interests[0]);
      router.replace(next ?? (firstInterest ? `/categories/${firstInterest.slug}` : '/learning'));
    },
  });

  if (taxonomy.isLoading) return <LoadingBlock rows={4} />;
  if (taxonomy.error || !taxonomy.data) return <ErrorState message={errorMessage(taxonomy.error)} onRetry={() => taxonomy.refetch()} />;
  const t = taxonomy.data;
  const categories = t.categories.filter((c) => c.isActive && !c.parentId);
  const relevantLevels = t.levels.filter((l) => l.isActive && (!interests.length || (l.categoryId && interests.includes(l.categoryId))));

  return (
    <div className="pt-6">
      <p className="eyebrow">Welcome{me ? `, ${me.name.split(' ')[0]}` : ''}</p>
      <h1 className="mt-2 text-[32px] font-extrabold">Let us shape your learning</h1>
      <p className="mt-2 text-[16px] text-muted">A few short questions help us recommend the right courses. You can change these answers later in your profile.</p>

      <ol className="mt-8 flex gap-2" aria-label="Progress">
        {steps.map((s, i) => (
          <li key={s} className="flex-1">
            <div className={cn('h-1', i <= step ? 'bg-jade' : 'bg-line')} />
            <p className={cn('mt-2 text-[13px] font-semibold', i === step ? 'text-jade' : 'text-muted')} aria-current={i === step ? 'step' : undefined}>
              {i + 1}. {s}
            </p>
          </li>
        ))}
      </ol>

      <div className="mt-8 border border-line bg-white p-6 sm:p-8">
        {step === 0 && (
          <fieldset>
            <legend className="text-[20px] font-bold">What would you like to learn?</legend>
            <p className="mt-1 text-[15px] text-muted">Choose up to five areas.</p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {categories.map((c) => {
                const selected = interests.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={!selected && interests.length >= 5}
                    onClick={() => setInterests((x) => (selected ? x.filter((i) => i !== c.id) : [...x, c.id]))}
                    className={cn('flex items-start gap-3 border p-4 text-left transition-colors disabled:opacity-50', selected ? 'border-jade bg-jade-50' : 'border-line hover:border-line-strong')}
                  >
                    <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center border', selected ? 'border-jade bg-jade text-white' : 'border-line-strong')}>{selected && <Check className="size-3.5" strokeWidth={3} />}</span>
                    <span>
                      <span className="block font-heading font-bold text-ink">{c.name}</span>
                      <span className="block text-[13px] text-muted">{c.audience}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {step === 1 && (
          <div className="space-y-5">
            <h2 className="text-[20px] font-bold">Where are you in your education?</h2>
            <Field label="Current grade or stage" optional hint="This helps us suggest courses at the right level.">
              {(p) => (
                <Select {...p} value={levelId} onChange={(e) => setLevelId(e.target.value)}>
                  <option value="">Prefer not to say</option>
                  {relevantLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Preferred teaching language" optional>
              {(p) => (
                <Select {...p} value={languageId} onChange={(e) => setLanguageId(e.target.value)}>
                  <option value="">Any language</option>
                  {t.languages
                    .filter((l) => l.isActive)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} {l.nativeName !== l.name ? `(${l.nativeName})` : ''}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-5">
            <h2 className="text-[20px] font-bold">What is your learning goal?</h2>
            <Field label="Your goal" optional hint="For example: prepare for the grade 12 national exam, or learn bookkeeping for my business.">
              {(p) => <Textarea {...p} rows={4} maxLength={500} value={goal} onChange={(e) => setGoal(e.target.value)} />}
            </Field>
          </div>
        )}
        {step === 3 && office.data && (
          <div className="space-y-5">
            <h2 className="text-[20px] font-bold">{tt('startTitle')}</h2>
            <p className="text-muted">{tt('optional')}</p>
            <RequestFields value={request} onChange={setRequest} programs={office.data.programs} optional />
            {request.programId && (
              <details className="border-t border-line pt-5">
                <summary className="cursor-pointer font-semibold text-jade">{tt('more')}</summary>
                <div className="mt-5 space-y-6">
                  <AboutFields values={about} onChange={(c) => setAbout({ ...about, ...c })} errors={{}} />
                  <EducationFields values={about} onChange={(c) => setAbout({ ...about, ...c })} errors={{}} levels={office.data.levels} />
                  <EmergencyFields values={about} onChange={(c) => setAbout({ ...about, ...c })} errors={{}} />
                </div>
              </details>
            )}
          </div>
        )}
        {step >= 2 && <FormError message={save.error ? errorMessage(save.error) : null} />}
        <div className="mt-8 flex items-center justify-between border-t border-line pt-6">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => save.mutate()} disabled={save.isPending}>
              Skip for now
            </Button>
          )}
          {step < steps.length - 1 ? (
            <Button onClick={() => setStep((s) => s + 1)}>Continue</Button>
          ) : (
            <Button loading={save.isPending} disabled={Boolean(step === 3 && request.programId && !requestReady(request))} onClick={() => save.mutate()}>
              Finish and explore courses
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
