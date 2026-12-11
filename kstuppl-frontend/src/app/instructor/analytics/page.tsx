'use client';

import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ColumnChart } from '@/components/charts/column-chart';
import { Card, CardHeader, EmptyState, ErrorState, LoadingBlock, PageHeader, Progress, Stat, StatusBadge } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useInstructorAnalytics } from '@/features/instructor/queries';
import { api, errorMessage } from '@/lib/api/client';
import { COURSE_STATUS_LABEL, formatDateTime, money } from '@/lib/utils/format';
import type { CourseStatus } from '@/lib/api/types';

interface QuizResultRow {
  id: string;
  attemptNumber: number;
  scorePercent: number | null;
  passed: boolean | null;
  submittedAt: string;
  enrollment: { user: { name: string; email: string }; course: { id: string; title: string } };
  quiz: { lesson: { title: string } };
}

export default function InstructorAnalyticsPage() {
  const q = useInstructorAnalytics();
  const [courseId, setCourseId] = useState('');
  const [page, setPage] = useState(1);
  const quiz = useQuery({
    queryKey: ['instructor-quiz-results', courseId, page],
    queryFn: () => api.page<QuizResultRow>('instructor/quiz-attempts', { courseId: courseId || undefined, page, limit: 15 }),
  });

  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const { totals, courses, series } = q.data;
  const completionRate = totals.learners ? Math.round((totals.completions / totals.learners) * 100) : 0;

  return (
    <>
      <PageHeader eyebrow="Instructor studio" title="Analytics" description="Figures come straight from enrollments, progress, paid orders and published reviews in your courses." />
      {!courses.length ? (
        <EmptyState title="No course data yet" description="Analytics appear once you have created a course and learners enroll." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Active learners" value={totals.learners.toLocaleString()} />
            <Stat label="Completions" value={totals.completions.toLocaleString()} hint={`${completionRate}% of active learners`} />
            <Stat label="Course revenue" value={money(totals.revenueMinor, { free: '0.00 ETB' })} hint="Paid orders, before refunds" />
            <Stat label="Awaiting grading" value={totals.awaitingGrade} />
          </div>

          <Card className="mt-6">
            <CardHeader title="New enrollments" description="Daily, last 30 days (UTC)" />
            <div className="p-5">
              <ColumnChart data={series.enrollments} title="New enrollments" />
            </div>
          </Card>

          <Card className="mt-6">
            <CardHeader title="Courses" description="Completion rate is completions divided by active enrollments" />
            <Table className="border-0">
              <THead>
                <tr>
                  <Th>Course</Th>
                  <Th className="text-right">Learners</Th>
                  <Th className="min-w-36">Completion</Th>
                  <Th className="hidden text-right lg:table-cell">Avg. progress</Th>
                  <Th className="text-right">Revenue</Th>
                  <Th className="hidden text-right md:table-cell">Rating</Th>
                </tr>
              </THead>
              <TBody>
                {courses.map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <Link href={`/instructor/courses/${c.id}`} className="font-semibold text-ink hover:text-jade">
                        {c.title}
                      </Link>
                      <div className="mt-1">
                        <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status as CourseStatus]} />
                      </div>
                    </Td>
                    <Td className="text-right tabular-nums">{c.enrollments.toLocaleString()}</Td>
                    <Td>
                      <div className="flex items-center gap-3">
                        <Progress value={c.completionRate} className="w-20" label={`${c.title} completion rate`} />
                        <span className="tabular-nums text-[13px]">
                          {c.completionRate}% <span className="text-muted">({c.completions})</span>
                        </span>
                      </div>
                    </Td>
                    <Td className="hidden text-right tabular-nums lg:table-cell">{c.averageProgress}%</Td>
                    <Td className="whitespace-nowrap text-right tabular-nums">{money(c.revenueMinor, { free: '—' })}</Td>
                    <Td className="hidden text-right md:table-cell">
                      {c.rating !== null ? (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Star className="size-3.5 fill-gold text-gold" aria-hidden />
                          {c.rating.toFixed(1)} <span className="text-[12px] text-muted">({c.reviews})</span>
                        </span>
                      ) : (
                        <span className="text-muted">No reviews</span>
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>

          <Card className="mt-6">
            <CardHeader
              title="Quiz results"
              description="Submitted attempts, newest first"
              action={
                <Select
                  aria-label="Filter quiz results by course"
                  value={courseId}
                  onChange={(e) => {
                    setCourseId(e.target.value);
                    setPage(1);
                  }}
                  className="w-56"
                >
                  <option value="">All courses</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </Select>
              }
            />
            {quiz.isLoading ? (
              <div className="p-5">
                <LoadingBlock rows={4} />
              </div>
            ) : quiz.error ? (
              <div className="p-5">
                <ErrorState message={errorMessage(quiz.error)} onRetry={() => quiz.refetch()} />
              </div>
            ) : !quiz.data?.data.length ? (
              <p className="p-5 text-[14px] text-muted">No quiz attempts have been submitted yet.</p>
            ) : (
              <>
                <Table className="border-0">
                  <THead>
                    <tr>
                      <Th>Learner</Th>
                      <Th>Quiz</Th>
                      <Th className="hidden md:table-cell">Submitted</Th>
                      <Th className="text-right">Score</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {quiz.data.data.map((r) => (
                      <Tr key={r.id}>
                        <Td>
                          {r.enrollment.user.name}
                          {r.attemptNumber > 1 && <span className="ml-2 text-[12px] text-muted">attempt {r.attemptNumber}</span>}
                        </Td>
                        <Td>
                          <p>{r.quiz.lesson.title}</p>
                          <p className="text-[13px] text-muted">{r.enrollment.course.title}</p>
                        </Td>
                        <Td className="hidden whitespace-nowrap text-muted md:table-cell">{formatDateTime(r.submittedAt)}</Td>
                        <Td className="text-right">
                          <span className="tabular-nums">{r.scorePercent ?? 0}%</span>{' '}
                          <StatusBadge status={r.passed ? 'PASSED' : 'NOT_PASSED'} label={r.passed ? 'Passed' : 'Not passed'} />
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
                <div className="px-5 pb-4">
                  <Pagination meta={quiz.data.meta} onPage={setPage} />
                </div>
              </>
            )}
          </Card>
        </>
      )}
    </>
  );
}
