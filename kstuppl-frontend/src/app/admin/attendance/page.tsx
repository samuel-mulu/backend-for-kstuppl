'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Stat } from '@/components/ui/display';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Rate, summaryText } from '@/features/attendance/class-attendance';
import type { ReportRow, Summary } from '@/features/attendance/types';
import type { ClassRow } from '@/features/classes/types';
import { addDays } from '@/features/classes/week-view';
import { BranchFilter, DateRange, ExportButton, EyeButton, FilterSelect, todayIso } from '@/features/office/shared';
import { StudentDialog } from '@/features/office/student-dialog';
import { api, errorMessage } from '@/lib/api/client';

interface Report {
  from: string;
  to: string;
  rows: ReportRow[];
  summary: Summary;
}

export default function AttendanceReportPage() {
  const [filters, setFilters] = useState({ branchId: '', classId: '', from: addDays(todayIso(), -30), to: todayIso() });
  const [below, setBelow] = useState('');
  const [student, setStudent] = useState<string | null>(null);
  const set = (patch: Partial<typeof filters>) => setFilters({ ...filters, ...patch });
  const classes = useQuery({ queryKey: ['classes', { branchId: filters.branchId, active: '' }], queryFn: () => api.get<ClassRow[]>('admin/classes', { branchId: filters.branchId }) });
  const ready = Boolean(filters.from && filters.to && filters.from <= filters.to);
  const q = useQuery({ queryKey: ['attendance-report', filters], queryFn: () => api.get<Report>('admin/attendance/report', filters), enabled: ready });
  const rows = (q.data?.rows ?? []).filter((r) => !below || (r.rate !== null && r.rate < Number(below)));
  const d = q.data;

  return (
    <>
      <PageHeader eyebrow="Office" title="Attendance" description="Attendance of students per class over a period. Lists are taken by teachers from their classes, or by the office from the class page." actions={<ExportButton path="admin/attendance/report/export" query={filters} />} />
      <div className="mb-5 flex flex-wrap gap-2">
        <BranchFilter value={filters.branchId} onChange={(branchId) => set({ branchId, classId: '' })} />
        <FilterSelect label="Class" all="All classes" value={filters.classId} onChange={(classId) => set({ classId })} options={classes.data ?? []} />
        <DateRange label="Sessions" from={filters.from} to={filters.to} onFrom={(from) => set({ from })} onTo={(to) => set({ to })} />
        <FilterSelect label="Attendance" all="Any attendance" value={below} onChange={setBelow} options={[{ id: '90', name: 'Below 90%' }, { id: '75', name: 'Below 75%' }, { id: '50', name: 'Below 50%' }]} />
      </div>
      {!ready ? (
        <EmptyState title="Choose the dates" description="Choose a start date before the end date." />
      ) : q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error || !d ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Attendance" value={<Rate summary={d.summary} />} hint="Present and late, excused not counted" />
            <Stat label="Present" value={d.summary.present + d.summary.late} hint={d.summary.late ? `${d.summary.late} of them late` : undefined} />
            <Stat label="Absent" value={d.summary.absent} />
            <Stat label="Excused" value={d.summary.excused} />
          </div>
          <Table>
            <THead>
              <tr>
                <Th>Student</Th>
                <Th className="hidden md:table-cell">Class</Th>
                <Th className="hidden lg:table-cell">Teacher</Th>
                <Th className="hidden sm:table-cell">Marks</Th>
                <Th className="text-right">Rate</Th>
                <Th className="text-right">Open</Th>
              </tr>
            </THead>
            <TBody>
              {rows.length ? (
                rows.map((r) => (
                  <Tr key={r.key}>
                    <Td>
                      <span className="font-semibold">{r.fullName}</span>
                      <span className="block text-[13px] text-muted">
                        {r.studentNo}
                        <span className="md:hidden"> · {r.className}</span>
                      </span>
                    </Td>
                    <Td className="hidden md:table-cell">
                      {r.className}
                      <span className="block text-[13px] text-muted">
                        {r.program} · {r.branch}
                      </span>
                    </Td>
                    <Td className="hidden lg:table-cell">{r.teacher}</Td>
                    <Td className="hidden text-[14px] text-muted sm:table-cell">{summaryText(r)}</Td>
                    <Td className="text-right">
                      <Rate summary={r} />
                    </Td>
                    <Td className="text-right">
                      <EyeButton label={`Open ${r.fullName}`} onClick={() => setStudent(r.studentId)} />
                    </Td>
                  </Tr>
                ))
              ) : (
                <TableMessage colSpan={6}>{d.rows.length ? 'No student matches this filter.' : 'No attendance was taken in this period.'}</TableMessage>
              )}
            </TBody>
          </Table>
        </>
      )}
      {student && <StudentDialog id={student} onClose={() => setStudent(null)} />}
    </>
  );
}
