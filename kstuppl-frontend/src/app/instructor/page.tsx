'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardCheck, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ColumnChart } from '@/components/charts/column-chart';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, EmptyState, ErrorState, LoadingBlock, PageHeader, Stat, StatusBadge } from '@/components/ui/display';
import { NewCourseDialog } from '@/features/instructor/new-course-dialog';
import { TimeClockCard } from '@/features/timeclock/time-clock-card';
import { useInstructorAnalytics, useReviewQueue } from '@/features/instructor/queries';
import type { InstructorCourseRow } from '@/features/instructor/types';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { COURSE_STATUS_LABEL, money, relativeTime } from '@/lib/utils/format';

export default function InstructorHome() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const stats = useInstructorAnalytics();
  const queue = useReviewQueue('SUBMITTED', 1);
  const attention = useQuery({
    queryKey: ['instructor-courses', 'attention'],
    queryFn: async () => {
      const [changes, drafts] = await Promise.all([
        api.page<InstructorCourseRow>('instructor/courses', { status: 'CHANGES_REQUIRED', limit: 5 }),
        api.page<InstructorCourseRow>('instructor/courses', { status: 'DRAFT', limit: 5 }),
      ]);
      return [...changes.data, ...drafts.data].slice(0, 5);
    },
  });

  const firstName = me.data?.name.split(' ')[0];
  const t = stats.data?.totals;

  return (
    <>
      <PageHeader
        eyebrow="Instructor studio"
        title={firstName ? `Welcome back, ${firstName}` : 'Instructor studio'}
        description="Your courses, learners and work waiting for your review."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> New course
          </Button>
        }
      />

      <div className="mb-8 max-w-2xl">
        <TimeClockCard historyHref="/instructor/time-clock" />
      </div>

      {stats.error ? (
        <ErrorState message={errorMessage(stats.error)} onRetry={() => stats.refetch()} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Active learners" value={t ? t.learners.toLocaleString() : '—'} />
          <Stat label="Completions" value={t ? t.completions.toLocaleString() : '—'} />
          <Stat label="Course revenue" value={t ? money(t.revenueMinor, { free: '0.00 ETB' }) : '—'} hint="Paid orders, before refunds" />
          <Stat label="Awaiting grading" value={t ? t.awaitingGrade : '—'} hint={t?.awaitingGrade ? <Link href="/instructor/submissions" className="text-jade hover:underline">Open the queue</Link> : 'Nothing waiting'} />
        </div>
      )}

      <div className="mt-8 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="New enrollments" description="Daily, across all your courses, last 30 days" action={<Link href="/instructor/analytics" className="text-[14px] font-semibold text-jade hover:underline">Course analytics</Link>} />
          <div className="p-5">
            {stats.isLoading ? (
              <LoadingBlock rows={4} />
            ) : stats.data?.series.enrollments.length ? (
              <ColumnChart data={stats.data.series.enrollments} title="New enrollments" />
            ) : (
              <p className="text-[14px] text-muted">Enrollment activity appears here once your first course is published.</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Needs grading" description="Oldest submissions first" action={<ClipboardCheck className="size-5 text-muted" aria-hidden />} />
          {queue.isLoading ? (
            <div className="p-5">
              <LoadingBlock rows={3} />
            </div>
          ) : queue.error ? (
            <div className="p-5">
              <ErrorState message={errorMessage(queue.error)} onRetry={() => queue.refetch()} />
            </div>
          ) : !queue.data?.data.length ? (
            <p className="p-5 text-[14px] text-muted">No submissions are waiting for review.</p>
          ) : (
            <ul className="divide-y divide-line">
              {queue.data.data.slice(0, 6).map((s) => (
                <li key={s.id}>
                  <Link href={`/instructor/submissions/${s.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-ink">{s.assignment.lesson.title}</p>
                      <p className="truncate text-[13px] text-muted">
                        {s.enrollment.user.name} · {s.assignment.lesson.course.title} · {relativeTime(s.submittedAt)}
                      </p>
                    </div>
                    <ArrowRight className="size-4 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Courses to finish" description="Drafts and courses with requested changes" action={<Link href="/instructor/courses" className="text-[14px] font-semibold text-jade hover:underline">All courses</Link>} />
        {attention.isLoading ? (
          <div className="p-5">
            <LoadingBlock rows={3} />
          </div>
        ) : attention.error ? (
          <div className="p-5">
            <ErrorState message={errorMessage(attention.error)} onRetry={() => attention.refetch()} />
          </div>
        ) : !attention.data?.length ? (
          <div className="p-5">
            {stats.data && !stats.data.courses.length ? (
              <EmptyState title="Start your first course" description="The guided builder walks you through the outline, lessons, assessments and submission." action={<Button onClick={() => setOpen(true)}>Start a course</Button>} />
            ) : (
              <p className="text-[14px] text-muted">Every course is submitted or published.</p>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {attention.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/instructor/courses/${c.id}`} className="font-semibold text-ink hover:text-jade">
                    {c.title}
                  </Link>
                  <p className="text-[13px] text-muted">Updated {relativeTime(c.updatedAt)}</p>
                </div>
                <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status]} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <NewCourseDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
