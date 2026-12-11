'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CourseCover } from '@/components/shared/course-cover';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { NewCourseDialog } from '@/features/instructor/new-course-dialog';
import type { InstructorCourseRow } from '@/features/instructor/types';
import { api, errorMessage } from '@/lib/api/client';
import { COURSE_STATUS_LABEL, money, plural, relativeTime } from '@/lib/utils/format';

type Filter = '' | 'DRAFT' | 'PENDING_REVIEW' | 'CHANGES_REQUIRED' | 'PUBLISHED' | 'ARCHIVED';

export default function InstructorCoursesPage() {
  const [status, setStatus] = useState<Filter>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['instructor-courses', status, page], queryFn: () => api.page<InstructorCourseRow>('instructor/courses', { status: status || undefined, page, limit: 12 }) });
  return (
    <>
      <PageHeader
        eyebrow="Instructor studio"
        title="My courses"
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> New course
          </Button>
        }
      />
      <Segmented<Filter>
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          { value: '', label: 'All' },
          { value: 'DRAFT', label: 'Drafts' },
          { value: 'CHANGES_REQUIRED', label: 'Changes requested' },
          { value: 'PENDING_REVIEW', label: 'In review' },
          { value: 'PUBLISHED', label: 'Published' },
          { value: 'ARCHIVED', label: 'Archived' },
        ]}
        className="mb-6"
      />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={status ? 'No courses with this status' : 'Create your first course'} description="The guided builder takes you from the course outline to submission for review." action={<Button onClick={() => setOpen(true)}>Start a course</Button>} />
      ) : (
        <>
          <ul className="space-y-3">
            {q.data.data.map((c) => (
              <li key={c.id} className="grid gap-4 border border-line bg-white p-4 sm:grid-cols-[160px_1fr_auto] sm:items-center">
                <CourseCover title={c.title} src={c.thumbnailUrl} className="hidden sm:flex [&_span]:text-[13px]" />
                <div className="min-w-0">
                  <Link href={`/instructor/courses/${c.id}`} className="font-heading text-[17px] font-bold text-ink hover:text-jade">
                    {c.title}
                  </Link>
                  <p className="mt-1 text-[13px] text-muted">
                    {plural(c._count.sections, 'section')} · {plural(c._count.lessons, 'lesson')} · {plural(c._count.enrollments, 'learner')} · {money(c.priceMinor)} · updated {relativeTime(c.updatedAt)}
                  </p>
                  {c.status === 'CHANGES_REQUIRED' && c.reviewNote && <p className="mt-2 line-clamp-2 border-l-2 border-warning pl-3 text-[13px] text-ink">{c.reviewNote}</p>}
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                  <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status]} />
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`/instructor/courses/${c.id}`}>{c.status === 'DRAFT' || c.status === 'CHANGES_REQUIRED' ? 'Continue building' : 'Manage'}</Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
      <NewCourseDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
