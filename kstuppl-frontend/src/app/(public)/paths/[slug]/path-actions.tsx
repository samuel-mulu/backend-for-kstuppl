'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/display';
import { FormError } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';

interface PathViewer {
  viewer: { enrolled: boolean; completedAt: string | null; requiredCourses: number; completedCourses: number; progressPercent: number } | null;
  courses: { id: string; slug: string; title: string; priceMinor: number; viewer: { progressPercent: number; completedAt: string | null } | null }[];
}

export function PathActions({ pathId, slug }: { pathId: string; slug: string }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const state = useQuery({ queryKey: ['path-viewer', slug], queryFn: () => api.get<PathViewer>(`learning-paths/${slug}`), enabled: Boolean(me) });
  const join = useMutation({
    mutationFn: () => api.post<{ enrolledCourseIds: string[] }>(`learning-paths/${pathId}/join`),
    onSuccess: (r) => {
      toast.success('You joined this learning path', r.enrolledCourseIds.length ? `You were enrolled in ${r.enrolledCourseIds.length} free course(s).` : 'Paid courses can be purchased individually.');
      void qc.invalidateQueries({ queryKey: ['path-viewer', slug] });
      void qc.invalidateQueries({ queryKey: ['enrollments'] });
    },
  });
  const v = state.data?.viewer;
  const next = state.data?.courses.find((c) => !c.viewer?.completedAt);

  return (
    <div className="border border-line bg-white p-6 lg:sticky lg:top-24">
      {!me ? (
        <>
          <h2 className="text-[18px] font-bold">Start this path</h2>
          <p className="mt-2 text-[14.5px] text-muted">Sign in to join the path and track your progress across its courses.</p>
          <Button asChild className="mt-5 w-full">
            <Link href={`/login?next=/paths/${slug}`}>Sign in to join</Link>
          </Button>
        </>
      ) : v?.enrolled ? (
        <>
          <h2 className="text-[18px] font-bold">{v.completedAt ? 'Path completed' : 'Your progress'}</h2>
          <Progress value={v.progressPercent} className="mt-4" label="Path progress" />
          <p className="mt-2 text-[14px] text-muted">
            {v.completedCourses} of {v.requiredCourses} required courses completed
          </p>
          {next && (
            <Button asChild className="mt-5 w-full">
              <Link href={next.viewer ? `/learn/${next.slug}` : `/courses/${next.slug}`}>{next.viewer ? `Continue: ${next.title}` : `Next: ${next.title}`}</Link>
            </Button>
          )}
        </>
      ) : (
        <>
          <h2 className="text-[18px] font-bold">Join this path</h2>
          <p className="mt-2 text-[14.5px] text-muted">Joining enrolls you in the path’s free courses straight away. Paid courses are bought one at a time.</p>
          <Button className="mt-5 w-full" loading={join.isPending} onClick={() => join.mutate()}>
            Join learning path
          </Button>
          <FormError message={join.error ? errorMessage(join.error) : null} />
        </>
      )}
    </div>
  );
}
