'use client';

import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Card, CardHeader, Progress, StatusBadge } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api/client';
import { contactOf, formatDate, relativeTime } from '@/lib/utils/format';

interface LearnerRow {
  id: string;
  status: 'ACTIVE' | 'REVOKED';
  source: string;
  progressPercent: number;
  completedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string };
  certificate: { verificationCode: string } | null;
}

export function LearnersStep({ courseId }: { courseId: string }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search.trim());
  const q = useQuery({ queryKey: ['course-learners', courseId, deferred, page], queryFn: () => api.page<LearnerRow>(`instructor/courses/${courseId}/learners`, { search: deferred || undefined, page, limit: 20 }) });
  return (
    <Card>
      <CardHeader title="Learners" description="Everyone enrolled in this course and their progress." action={<Input className="h-10 w-64" placeholder="Search name or email" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} aria-label="Search learners" />} />
      <Table className="border-0">
        <THead>
          <tr>
            <Th>Learner</Th>
            <Th>Enrolled</Th>
            <Th className="w-48">Progress</Th>
            <Th>Last active</Th>
            <Th>Status</Th>
          </tr>
        </THead>
        <TBody>
          {q.isLoading ? (
            <TableMessage colSpan={5}>Loading…</TableMessage>
          ) : q.error ? (
            <TableMessage colSpan={5}>{errorMessage(q.error)}</TableMessage>
          ) : !q.data?.data.length ? (
            <TableMessage colSpan={5}>{deferred ? 'No learners match this search.' : 'No learners yet.'}</TableMessage>
          ) : (
            q.data.data.map((l) => (
              <Tr key={l.id}>
                <Td>
                  <p className="font-semibold">{l.user.name}</p>
                  <p className="text-[13px] text-muted">{contactOf(l.user)}</p>
                </Td>
                <Td className="text-muted">{formatDate(l.createdAt)}</Td>
                <Td>
                  <Progress value={l.progressPercent} label={`${l.user.name} progress`} />
                  <span className="text-[12px] text-muted">{l.completedAt ? `Completed ${formatDate(l.completedAt)}` : `${l.progressPercent}%`}</span>
                </Td>
                <Td className="text-muted">{l.lastAccessedAt ? relativeTime(l.lastAccessedAt) : '—'}</Td>
                <Td>
                  <StatusBadge status={l.status} />
                </Td>
              </Tr>
            ))
          )}
        </TBody>
      </Table>
      <div className="px-5 pb-4">
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </div>
    </Card>
  );
}
