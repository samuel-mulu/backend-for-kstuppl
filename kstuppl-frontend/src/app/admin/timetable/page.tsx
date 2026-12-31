'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { useClassOptions, useRooms } from '@/features/classes/class-form';
import { SessionDialog } from '@/features/classes/session-dialog';
import type { Occurrence, Week } from '@/features/classes/types';
import { mondayOf, WeekNav, WeekView } from '@/features/classes/week-view';
import { BranchFilter, FilterSelect, todayIso } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';

export default function TimetablePage() {
  const { data: me } = useMe();
  const options = useClassOptions();
  const [from, setFrom] = useState(() => mondayOf(todayIso()));
  const [filters, setFilters] = useState({ branchId: '', roomId: '', teacherId: '' });
  const [selected, setSelected] = useState<Occurrence | null>(null);
  const branchId = me?.staffBranch?.id ?? filters.branchId;
  const rooms = useRooms(branchId || undefined);
  const q = useQuery({ queryKey: ['timetable', from, filters], queryFn: () => api.get<Week>('admin/timetable', { from, ...filters }) });
  const counts = q.data && { total: q.data.items.length, cancelled: q.data.items.filter((i) => i.status === 'CANCELLED').length };

  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Week timetable"
        description="Every class meeting of the week. Click a meeting to take attendance, cancel it, move it or change its room."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/admin/classes">Classes</Link>
          </Button>
        }
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <WeekNav from={from} onChange={setFrom} />
        <div className="flex flex-wrap gap-2">
          <BranchFilter value={filters.branchId} onChange={(b) => setFilters({ branchId: b, roomId: '', teacherId: filters.teacherId })} />
          <FilterSelect label="Room" all="All rooms" value={filters.roomId} onChange={(roomId) => setFilters({ ...filters, roomId })} options={(rooms.data ?? []).map((r) => ({ id: r.id, name: branchId ? r.name : `${r.name} (${r.branch?.name ?? ''})`, isActive: r.isActive }))} />
          <FilterSelect label="Teacher" all="All teachers" value={filters.teacherId} onChange={(teacherId) => setFilters({ ...filters, teacherId })} options={options.data?.teachers ?? []} />
        </div>
      </div>
      {counts && (
        <p className="mb-3 text-[14px] text-muted">
          {counts.total} {counts.total === 1 ? 'meeting' : 'meetings'}
          {counts.cancelled ? `, ${counts.cancelled} cancelled` : ''}
        </p>
      )}
      {q.isLoading ? <LoadingBlock rows={6} /> : q.error ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} /> : <WeekView from={from} items={q.data?.items ?? []} onSelect={setSelected} showTeacher showBranch={!branchId} />}
      {selected && <SessionDialog key={`${selected.sessionId}-${selected.date}`} item={selected} rooms={(rooms.data ?? []).filter((r) => r.branchId === selected.branch.id)} canChange={hasPermission(me, 'classes.manage')} onClose={() => setSelected(null)} />}
    </>
  );
}
