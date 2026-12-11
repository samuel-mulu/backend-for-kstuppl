'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Segmented } from '@/components/ui/navigation';
import { EnrollmentCard } from '@/features/learner/enrollment-card';
import { useEnrollments } from '@/features/learner/queries';
import { errorMessage } from '@/lib/api/client';

export default function MyCoursesPage() {
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const q = useEnrollments(filter);
  return (
    <>
      <PageHeader
        eyebrow="My learning"
        title="My courses"
        actions={
          <Button asChild variant="secondary">
            <Link href="/courses">Find a course</Link>
          </Button>
        }
      />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'active', label: 'In progress' },
          { value: 'completed', label: 'Completed' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock rows={3} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : q.data?.length ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {q.data.map((e) => (
            <EnrollmentCard key={e.id} e={e} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={filter === 'completed' ? 'No completed courses yet' : 'No courses here yet'}
          description="Courses you enroll in or purchase appear here with your progress."
          action={
            <Button asChild>
              <Link href="/courses">Explore courses</Link>
            </Button>
          }
        />
      )}
    </>
  );
}
