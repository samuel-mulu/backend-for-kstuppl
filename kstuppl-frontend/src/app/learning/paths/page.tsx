'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader, Progress } from '@/components/ui/display';
import { useMyPaths } from '@/features/learner/queries';
import { errorMessage } from '@/lib/api/client';
import { formatDate } from '@/lib/utils/format';

export default function MyPathsPage() {
  const q = useMyPaths();
  return (
    <>
      <PageHeader eyebrow="My learning" title="Learning paths" description="Paths you have joined and your progress through their required courses." />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : q.data?.length ? (
        <ul className="grid gap-5 lg:grid-cols-2">
          {q.data.map((p) => (
            <li key={p.id} className="flex flex-col border border-line bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/paths/${p.path.slug}`} className="font-heading text-[19px] font-bold text-ink hover:text-jade">
                  {p.path.title}
                </Link>
                {p.completedAt && <Badge tone="success">Completed</Badge>}
              </div>
              <p className="mt-2 line-clamp-2 text-[14.5px] text-muted">{p.path.summary}</p>
              <Progress value={p.progressPercent} className="mt-5" label="Path progress" />
              <p className="mt-2 text-[13px] text-muted">
                {p.completedCourses} of {p.requiredCourses} required courses · joined {formatDate(p.joinedAt)}
              </p>
              {p.nextCourse && (
                <Button asChild variant="secondary" size="sm" className="mt-5 self-start">
                  <Link href={`/courses/${p.nextCourse.slug}`}>Next course: {p.nextCourse.title}</Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="You have not joined a learning path"
          description="Paths combine courses into a guided sequence towards a goal."
          action={
            <Button asChild>
              <Link href="/paths">Browse learning paths</Link>
            </Button>
          }
        />
      )}
    </>
  );
}
