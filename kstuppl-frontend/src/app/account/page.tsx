'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { LOCALE_COOKIE } from '@/i18n/config';
import { api, errorMessage } from '@/lib/api/client';
import type { Me, Taxonomy } from '@/lib/api/types';
import { showPhone } from '@/features/auth/phone-code';
import { useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';

interface Profile {
  headline: string | null;
  bio: string | null;
  country: string | null;
  learningGoal: string | null;
  languageId: string | null;
  educationLevelId: string | null;
  interests: { id: string; name: string }[];
}

export default function ProfilePage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<Profile>('me/profile') });
  const taxonomy = useQuery({ queryKey: ['taxonomy'], queryFn: () => api.get<Taxonomy>('taxonomy'), staleTime: 10 * 60_000 });
  const source = useMemo(
    () => ({
      name: me?.name ?? '',
      locale: me?.locale ?? 'en',
      headline: profile.data?.headline ?? '',
      country: profile.data?.country ?? '',
      learningGoal: profile.data?.learningGoal ?? '',
      languageId: profile.data?.languageId ?? '',
      educationLevelId: profile.data?.educationLevelId ?? '',
      interestIds: profile.data?.interests.map((i) => i.id) ?? ([] as string[]),
    }),
    [profile.data, me],
  );
  const [form, setForm] = useSyncedState(source);
  const save = useMutation({
    mutationFn: () =>
      api.put('me/profile', {
        name: form.name.trim(),
        locale: form.locale,
        headline: form.headline.trim() || null,
        country: form.country.trim() || null,
        learningGoal: form.learningGoal.trim() || null,
        languageId: form.languageId || null,
        educationLevelId: form.educationLevelId || null,
        interestIds: form.interestIds,
      }),
    onSuccess: () => {
      document.cookie = `${LOCALE_COOKIE}=${form.locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
      qc.setQueryData<Me | null>(['me'], (m) => (m ? { ...m, name: form.name.trim(), locale: form.locale } : m));
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Profile saved');
    },
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (profile.isLoading || taxonomy.isLoading || !me) return <LoadingBlock rows={4} />;
  if (profile.error) return <ErrorState message={errorMessage(profile.error)} onRetry={() => profile.refetch()} />;
  const t = taxonomy.data;

  return (
    <>
      <PageHeader eyebrow="Account" title="Your profile" description={`Signed in as ${me.email ?? showPhone(me.phone)}`} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-6"
      >
        <Card>
          <CardHeader title="Personal details" description="Your name appears on certificates and to the instructors of your courses." />
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field label="Full name">{(p) => <Input {...p} required minLength={2} maxLength={100} value={form.name} onChange={set('name')} autoComplete="name" />}</Field>
            <Field label="Country" optional>
              {(p) => <Input {...p} maxLength={80} value={form.country} onChange={set('country')} autoComplete="country-name" />}
            </Field>
            <Field label="Headline" optional hint="For example: Grade 11 student, Addis Ababa">
              {(p) => <Input {...p} maxLength={160} value={form.headline} onChange={set('headline')} />}
            </Field>
            <Field label="Interface language">
              {(p) => (
                <Select {...p} value={form.locale} onChange={set('locale')}>
                  <option value="en">English</option>
                  <option value="am">አማርኛ (Amharic)</option>
                  <option value="ti">ትግርኛ (Tigrinya)</option>
                </Select>
              )}
            </Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Learning preferences" description="Used to recommend courses at the right level." />
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <Field label="Grade or stage" optional>
              {(p) => (
                <Select {...p} value={form.educationLevelId} onChange={set('educationLevelId')}>
                  <option value="">Not specified</option>
                  {t?.categories
                    .filter((c) => !c.parentId)
                    .map((c) => (
                      <optgroup key={c.id} label={c.name}>
                        {t.levels
                          .filter((l) => l.categoryId === c.id && l.isActive)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                </Select>
              )}
            </Field>
            <Field label="Preferred teaching language" optional>
              {(p) => (
                <Select {...p} value={form.languageId} onChange={set('languageId')}>
                  <option value="">Any language</option>
                  {t?.languages.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Learning goal" optional className="sm:col-span-2">
              {(p) => <Textarea {...p} rows={3} maxLength={500} value={form.learningGoal} onChange={set('learningGoal')} />}
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-[14px] font-semibold">Interests</legend>
              <div className="flex flex-wrap gap-2">
                {t?.categories
                  .filter((c) => !c.parentId && c.isActive)
                  .map((c) => {
                    const on = form.interestIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setForm((f) => ({ ...f, interestIds: on ? f.interestIds.filter((i) => i !== c.id) : [...f.interestIds, c.id].slice(0, 20) }))}
                        className={cn('border px-3 py-1.5 text-[14px] font-medium', on ? 'border-jade bg-jade-50 text-jade' : 'border-line-strong bg-white text-ink hover:border-jade')}
                      >
                        {c.name}
                      </button>
                    );
                  })}
              </div>
            </fieldset>
          </div>
        </Card>
        <FormError message={save.error ? errorMessage(save.error) : null} />
        <Button type="submit" loading={save.isPending}>
          Save changes
        </Button>
      </form>
    </>
  );
}
