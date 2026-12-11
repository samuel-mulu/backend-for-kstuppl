'use client';

import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { api, errorMessage } from '@/lib/api/client';
import type { CourseStatus } from '@/lib/api/types';
import { COURSE_STATUS_LABEL, formatDate, money, relativeTime } from '@/lib/utils/format';

interface AdminCourseRow {
  id: string;
  slug: string;
  title: string;
  status: CourseStatus;
  priceMinor: number;
  isFeatured: boolean;
  submittedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  instructor: { id: string; name: string };
  primaryCategory: { name: string } | null;
  _count: { enrollments: number; lessons: number };
}

type Filter = '' | CourseStatus;

export default function AdminCoursesPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <CourseList />
    </Suspense>
  );
}

function CourseList() {
  const initial = (useSearchParams().get('status') ?? 'PENDING_REVIEW') as Filter;
  const s = useListState({ status: initial as string });
  const q = useQuery({
    queryKey: ['admin-courses', s.filters, s.debounced, s.page],
    queryFn: () => api.page<AdminCourseRow>('admin/courses', { status: s.filters.status, search: s.debounced, page: s.page, limit: 20 }),
  });
  const reviewing = s.filters.status === 'PENDING_REVIEW';

  return (
    <>
      <PageHeader eyebrow="Content" title="Courses" description="Review submissions, then manage published courses: pricing, featuring and archiving." />
      <Segmented<Filter>
        value={s.filters.status as Filter}
        onChange={(v) => s.setFilter('status', v)}
        options={[
          { value: 'PENDING_REVIEW', label: 'Awaiting review' },
          { value: 'PUBLISHED', label: 'Published' },
          { value: 'CHANGES_REQUIRED', label: 'Changes requested' },
          { value: 'DRAFT', label: 'Drafts' },
          { value: 'ARCHIVED', label: 'Archived' },
          { value: '', label: 'All' },
        ]}
        className="mb-4"
      />
      <Toolbar>
        <SearchBox label="Search courses" placeholder="Title or instructor" value={s.search} onChange={s.setSearch} />
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={reviewing ? 'No courses are waiting for review' : 'No courses match'} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Course</Th>
                <Th className="hidden md:table-cell">Instructor</Th>
                <Th className="text-right">Price</Th>
                <Th className="hidden text-right lg:table-cell">Learners</Th>
                <Th>{reviewing ? 'Submitted' : 'Status'}</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link href={`/admin/courses/${c.id}`} className="font-semibold text-ink hover:text-jade">
                      {c.title}
                    </Link>
                    {c.isFeatured && <Star className="ml-1.5 inline size-3.5 fill-gold text-gold" aria-label="Featured" />}
                    <p className="text-[13px] text-muted">
                      {c.primaryCategory?.name ?? 'Unclassified'} · {c._count.lessons} lessons · updated {relativeTime(c.updatedAt)}
                    </p>
                  </Td>
                  <Td className="hidden md:table-cell">{c.instructor.name}</Td>
                  <Td className="whitespace-nowrap text-right tabular-nums">{money(c.priceMinor)}</Td>
                  <Td className="hidden text-right tabular-nums lg:table-cell">{c._count.enrollments}</Td>
                  <Td className="whitespace-nowrap">{reviewing && c.submittedAt ? <span title={formatDate(c.submittedAt)}>{relativeTime(c.submittedAt)}</span> : <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status]} />}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
    </>
  );
}
