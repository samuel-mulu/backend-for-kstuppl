'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, ErrorState, LoadingBlock, Notice, PageHeader } from '@/components/ui/display';
import { InstructorProfileForm } from '@/features/instructor/instructor-profile-form';
import { api, errorMessage } from '@/lib/api/client';
import type { PublicSettings } from '@/lib/api/types';
import { hasRole, useMe } from '@/lib/auth/use-session';
import { formatDate } from '@/lib/utils/format';

interface Application {
  headline: string;
  bio: string;
  expertise: string;
  website: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export default function TeachApplicationPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const app = useQuery({ queryKey: ['instructor-application'], queryFn: () => api.get<Application | null>('me/instructor-application') });
  const settings = useQuery({ queryKey: ['settings', 'public'], queryFn: () => api.get<PublicSettings>('settings/public'), staleTime: 10 * 60_000 });
  const apply = useMutation({
    mutationFn: (v: { headline: string; bio: string; expertise: string; website: string | null }) => api.post('me/instructor-application', v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['instructor-application'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  if (app.isLoading || !me) return <LoadingBlock />;
  if (app.error) return <ErrorState message={errorMessage(app.error)} onRetry={() => app.refetch()} />;
  const a = app.data;

  return (
    <>
      <PageHeader eyebrow="Account" title="Teach on PERFECT KSTUPPL" description="Share your knowledge with learners at every stage. Our team reviews every application." />
      {hasRole(me, 'INSTRUCTOR') ? (
        <Notice tone="success" title="You are an approved instructor" action={<Button asChild size="sm"><Link href="/instructor">Open instructor studio</Link></Button>}>
          Build and manage your courses in the instructor studio.
        </Notice>
      ) : a?.status === 'PENDING' ? (
        <Notice tone="info" title="Your application is under review">
          Submitted {formatDate(a.createdAt)}. We will notify you when a decision is made.
        </Notice>
      ) : settings.data && !settings.data['registration.instructorApplicationsOpen'] ? (
        <Notice tone="warning" title="Applications are currently closed">
          We are not accepting new instructor applications at the moment. Please check back later.
        </Notice>
      ) : (
        <>
          {a?.status === 'REJECTED' && (
            <Notice tone="warning" title="Your previous application was not approved" className="mb-6">
              {a.reviewNote ?? 'You may update your details and apply again.'}
            </Notice>
          )}
          <Card className="max-w-3xl p-6">
            <InstructorProfileForm
              initial={a ? { headline: a.headline, bio: a.bio, expertise: a.expertise, website: a.website ?? '' } : undefined}
              submitLabel="Submit application"
              loading={apply.isPending}
              error={apply.error ? errorMessage(apply.error) : null}
              onSubmit={(v) => apply.mutate(v)}
            />
          </Card>
        </>
      )}
    </>
  );
}
