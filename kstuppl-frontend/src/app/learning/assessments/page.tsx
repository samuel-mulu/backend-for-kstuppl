'use client';

import Link from 'next/link';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useMyQuizResults, useMySubmissions } from '@/features/learner/queries';
import { errorMessage } from '@/lib/api/client';
import { formatDate } from '@/lib/utils/format';

export default function AssessmentsPage() {
  const quizzes = useMyQuizResults();
  const submissions = useMySubmissions();
  return (
    <>
      <PageHeader eyebrow="My learning" title="Assessments and results" description="Your quiz attempts, assignment submissions, grades and instructor feedback." />
      <Tabs defaultValue="assignments">
        <TabsList>
          <TabsTrigger value="assignments">Assignments &amp; projects</TabsTrigger>
          <TabsTrigger value="quizzes">Quiz results</TabsTrigger>
        </TabsList>
        <TabsContent value="assignments">
          {submissions.isLoading ? (
            <LoadingBlock />
          ) : submissions.error ? (
            <ErrorState message={errorMessage(submissions.error)} onRetry={() => submissions.refetch()} />
          ) : !submissions.data?.length ? (
            <EmptyState title="No submissions yet" description="Assignments and projects you submit will appear here with their grades and feedback." />
          ) : (
            <ul className="space-y-4">
              {submissions.data.map((s) => (
                <li key={s.id} className="border border-line bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[13px] text-muted">{s.assignment.lesson.course.title}</p>
                      <Link href={`/learn/${s.assignment.lesson.course.slug}?lesson=${s.assignment.lesson.id}`} className="font-heading text-[17px] font-bold text-ink hover:text-jade">
                        {s.assignment.lesson.title}
                      </Link>
                    </div>
                    <StatusBadge status={s.status} label={s.status === 'GRADED' ? (s.passed ? 'Passed' : 'Not passed') : s.status === 'REVISION_REQUESTED' ? 'Revision requested' : 'Awaiting grade'} />
                  </div>
                  <p className="mt-2 text-[13px] text-muted">
                    Submitted {formatDate(s.submittedAt)}
                    {s.revision > 1 ? ` · revision ${s.revision}` : ''}
                    {s.points !== null ? ` · ${s.points} / ${s.assignment.maxPoints} points (pass mark ${s.assignment.passPoints})` : ''}
                  </p>
                  {s.feedback && (
                    <div className="mt-4 border-l-2 border-gold bg-paper px-4 py-3 text-[14.5px]">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Instructor feedback</p>
                      <p className="mt-1 whitespace-pre-line">{s.feedback}</p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="quizzes">
          <Table>
            <THead>
              <tr>
                <Th>Quiz</Th>
                <Th>Course</Th>
                <Th>Attempt</Th>
                <Th>Score</Th>
                <Th>Result</Th>
                <Th>Date</Th>
              </tr>
            </THead>
            <TBody>
              {quizzes.isLoading ? (
                <TableMessage colSpan={6}>Loading…</TableMessage>
              ) : quizzes.error ? (
                <TableMessage colSpan={6}>{errorMessage(quizzes.error)}</TableMessage>
              ) : !quizzes.data?.length ? (
                <TableMessage colSpan={6}>No quiz attempts yet.</TableMessage>
              ) : (
                quizzes.data.map((a) => (
                  <Tr key={a.id}>
                    <Td className="font-semibold">
                      <Link href={`/learn/${a.quiz.lesson.course.slug}?lesson=${a.quiz.lesson.id}`} className="text-ink hover:text-jade">
                        {a.quiz.lesson.title}
                      </Link>
                    </Td>
                    <Td className="text-muted">{a.quiz.lesson.course.title}</Td>
                    <Td>#{a.attemptNumber}</Td>
                    <Td className="tabular-nums">{a.scorePercent}%</Td>
                    <Td>
                      <StatusBadge status={a.passed ? 'SUCCEEDED' : 'FAILED'} label={a.passed ? 'Passed' : `Below ${a.quiz.passPercent}%`} />
                    </Td>
                    <Td className="text-muted">{formatDate(a.submittedAt)}</Td>
                  </Tr>
                ))
              )}
            </TBody>
          </Table>
        </TabsContent>
      </Tabs>
    </>
  );
}
