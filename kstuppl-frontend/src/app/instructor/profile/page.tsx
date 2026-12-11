'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { useToast } from '@/components/ui/toast';
import { InstructorProfileForm } from '@/features/instructor/instructor-profile-form';
import { api, errorMessage } from '@/lib/api/client';

interface Profile {
  headline: string;
  bio: string;
  expertise: string;
  website: string | null;
}

export default function InstructorProfilePage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['instructor-application'], queryFn: () => api.get<Profile | null>('me/instructor-application') });
  const save = useMutation({
    mutationFn: (v: Profile) => api.put<Profile>('me/instructor-profile', v),
    onSuccess: (data) => {
      qc.setQueryData(['instructor-application'], (old: object | null | undefined) => ({ ...(old ?? {}), ...data }));
      toast.success('Profile saved', 'Your course pages now show the updated profile.');
    },
  });

  if (q.isLoading) return <LoadingBlock rows={5} />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const p = q.data;

  return (
    <>
      <PageHeader eyebrow="Instructor studio" title="Public profile" description="Learners see this beside your courses. Describe only qualifications and experience you can stand behind." />
      <Card className="max-w-3xl p-6">
        <InstructorProfileForm
          key={p ? 'loaded' : 'empty'}
          initial={p ? { headline: p.headline, bio: p.bio, expertise: p.expertise, website: p.website ?? '' } : undefined}
          submitLabel="Save profile"
          loading={save.isPending}
          error={save.error ? errorMessage(save.error) : null}
          onSubmit={(v) => save.mutate(v)}
        />
      </Card>
    </>
  );
}
