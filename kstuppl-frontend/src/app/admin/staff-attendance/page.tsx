'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader, Stat } from '@/components/ui/display';
import { Field, Input, Select } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TableMessage, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { addDays } from '@/features/classes/week-view';
import { BranchFilter, DateRange, dayText, ExportButton, EyeButton, FilterSelect, todayIso } from '@/features/office/shared';
import { StaffDayDialog } from '@/features/timeclock/day-dialog';
import { clock, DAY_LABEL, DAY_TONE, dayNotes, duration, expectedText, type Board, type DayRow, type Report } from '@/features/timeclock/types';
import { api, errorMessage } from '@/lib/api/client';

interface StaffMember {
  id: string;
  name: string;
}
type Open = { userId: string; date: string } | null;

const useStaff = () => useQuery({ queryKey: ['staff-report', 'people'], queryFn: () => api.get<StaffMember[]>('admin/time-clock/staff'), staleTime: 60_000 });

export default function StaffAttendancePage() {
  const [open, setOpen] = useState<Open>(null);
  const [picking, setPicking] = useState(false);

  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Staff attendance"
        description="Check-ins, breaks and check-outs of office staff and teachers. Office staff follow their branch’s hours; teachers are expected for their in-person classes."
        actions={
          <Button variant="secondary" onClick={() => setPicking(true)}>
            <Plus /> Add or correct a time
          </Button>
        }
      />
      <Tabs defaultValue="today">
        <TabsList>
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
        </TabsList>
        <TabsContent value="today">
          <TodayBoard onOpen={setOpen} />
        </TabsContent>
        <TabsContent value="report">
          <StaffReport onOpen={setOpen} />
        </TabsContent>
      </Tabs>
      {picking && (
        <PickDay
          onClose={() => setPicking(false)}
          onPick={(o) => {
            setPicking(false);
            setOpen(o);
          }}
        />
      )}
      {open && <StaffDayDialog userId={open.userId} date={open.date} onClose={() => setOpen(null)} />}
    </>
  );
}

function times(d: DayRow) {
  return d.firstIn ? `${clock(d.firstIn)} – ${d.lastOut ? clock(d.lastOut) : '…'}` : '—';
}

function TodayBoard({ onOpen }: { onOpen: (o: Open) => void }) {
  const [branchId, setBranchId] = useState('');
  // Live updates refresh it after every punch; the minute timer moves people from "not in yet" to late or absent.
  const q = useQuery({ queryKey: ['staff-board', branchId], queryFn: () => api.get<Board>('admin/time-clock/board', { branchId }), refetchInterval: 60_000 });
  const d = q.data;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <BranchFilter value={branchId} onChange={setBranchId} />
        {d && <span className="text-[14px] text-muted">{dayText(d.date)}</span>}
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error || !d ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label="In now" value={d.counts.in + d.counts.onBreak} hint={d.counts.onBreak ? `${d.counts.onBreak} on a break` : 'Nobody on a break'} />
            <Stat label="Not in yet" value={d.counts.notIn} hint={`${d.counts.late} late today`} />
            <Stat label="Absent" value={d.counts.absent} hint="Expected, but did not come" />
            <Stat label="Checked out" value={d.counts.out} />
          </div>
          <Table fit>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Status</Th>
                <Th className="hidden sm:table-cell">In – out</Th>
                <Th className="hidden md:table-cell">Worked</Th>
                <Th className="hidden lg:table-cell">Hours</Th>
                <Th className="text-right">Open</Th>
              </tr>
            </THead>
            <TBody>
              {d.rows.length ? (
                d.rows.map((r) => (
                  <Tr key={r.user.id}>
                    <Td>
                      <span className="font-semibold">{r.user.name}</span>
                      <span className="block text-[13px] text-muted">
                        {r.branch?.name ?? 'No branch'}
                        <span className="sm:hidden"> · {times(r)}</span>
                      </span>
                      {dayNotes(r).length > 0 && <span className="block text-[13px] font-semibold text-warning">{dayNotes(r).join(' · ')}</span>}
                    </Td>
                    <Td>
                      <Badge tone={DAY_TONE[r.status]}>{DAY_LABEL[r.status]}</Badge>
                    </Td>
                    <Td className="hidden tabular-nums sm:table-cell">{times(r)}</Td>
                    <Td className="hidden tabular-nums md:table-cell">{r.firstIn ? duration(r.workedMinutes) : '—'}</Td>
                    <Td className="hidden text-muted lg:table-cell">{expectedText(r)}</Td>
                    <Td className="text-right">
                      <EyeButton label={`Open ${r.user.name}’s times`} onClick={() => onOpen({ userId: r.user.id, date: r.date })} />
                    </Td>
                  </Tr>
                ))
              ) : (
                <TableMessage colSpan={6}>Nobody has checked in or is expected today.</TableMessage>
              )}
            </TBody>
          </Table>
        </>
      )}
    </>
  );
}

const SHOW = [
  { id: 'late', name: 'Late' },
  { id: 'early', name: 'Left early' },
  { id: 'absent', name: 'Absent' },
  { id: 'open', name: 'No check-out' },
  { id: 'manual', name: 'Corrected' },
];
const shows = (d: DayRow, show: string) => !show || (show === 'late' && d.lateMinutes > 0) || (show === 'early' && d.earlyMinutes > 0) || (show === 'absent' && d.status === 'ABSENT') || (show === 'open' && d.noCheckOut) || (show === 'manual' && d.manual);

function StaffReport({ onOpen }: { onOpen: (o: Open) => void }) {
  const [filters, setFilters] = useState({ branchId: '', userId: '', from: addDays(todayIso(), -13), to: todayIso() });
  const [show, setShow] = useState('');
  const set = (patch: Partial<typeof filters>) => setFilters({ ...filters, ...patch });
  const staff = useStaff();
  const ready = Boolean(filters.from && filters.to && filters.from <= filters.to);
  const q = useQuery({ queryKey: ['staff-report', filters], queryFn: () => api.get<Report>('admin/time-clock/report', filters), enabled: ready });
  const d = q.data;
  const days = (d?.days ?? []).filter((x) => shows(x, show));

  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2">
        <BranchFilter value={filters.branchId} onChange={(branchId) => set({ branchId })} />
        <FilterSelect label="Person" all="Everyone" value={filters.userId} onChange={(userId) => set({ userId })} options={staff.data ?? []} />
        <DateRange label="Days" from={filters.from} to={filters.to} onFrom={(from) => set({ from })} onTo={(to) => set({ to })} />
        <FilterSelect label="Show" all="All days" value={show} onChange={setShow} options={SHOW} />
        <ExportButton path="admin/time-clock/report/export" query={filters} />
      </div>
      {!ready ? (
        <EmptyState title="Choose the dates" description="Choose a start date before the end date." />
      ) : q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error || !d ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          <h2 className="mb-3 text-[17px] font-bold">Per person</h2>
          <Table fit className="mb-8">
            <THead>
              <tr>
                <Th>Name</Th>
                <Th className="text-right">Days worked</Th>
                <Th className="hidden text-right sm:table-cell">Worked</Th>
                <Th className="text-right">Late</Th>
                <Th className="hidden text-right md:table-cell">Left early</Th>
                <Th className="text-right">Absent</Th>
                <Th className="hidden text-right md:table-cell">No check-out</Th>
              </tr>
            </THead>
            <TBody>
              {d.people.length ? (
                d.people.map((p) => (
                  <Tr key={p.user.id}>
                    <Td className="font-semibold">{p.user.name}</Td>
                    <Td className="text-right tabular-nums">
                      {p.daysWorked}
                      {p.expectedDays ? <span className="text-muted"> of {p.expectedDays}</span> : null}
                    </Td>
                    <Td className="hidden text-right tabular-nums sm:table-cell">{duration(p.workedMinutes)}</Td>
                    <Td className="text-right tabular-nums">{p.lateDays ? <span className="font-semibold text-warning">{p.lateDays} d</span> : 0}</Td>
                    <Td className="hidden text-right tabular-nums md:table-cell">{p.earlyDays}</Td>
                    <Td className="text-right tabular-nums">{p.absentDays ? <span className="font-semibold text-danger">{p.absentDays}</span> : 0}</Td>
                    <Td className="hidden text-right tabular-nums md:table-cell">{p.noCheckOutDays}</Td>
                  </Tr>
                ))
              ) : (
                <TableMessage colSpan={7}>Nobody worked or was expected in these days.</TableMessage>
              )}
            </TBody>
          </Table>

          <h2 className="mb-3 text-[17px] font-bold">Days</h2>
          <Table fit>
            <THead>
              <tr>
                <Th>Day</Th>
                <Th className="hidden md:table-cell">Name</Th>
                <Th>Status</Th>
                <Th className="hidden sm:table-cell">In – out</Th>
                <Th className="hidden lg:table-cell">Worked</Th>
                <Th className="text-right">Open</Th>
              </tr>
            </THead>
            <TBody>
              {days.length ? (
                days.map((r) => (
                  <Tr key={`${r.user.id}:${r.date}`}>
                    <Td>
                      <span className="font-semibold">{dayText(r.date)}</span>
                      <span className="block text-[13px] text-muted">
                        <span className="md:hidden">{r.user.name} · </span>
                        {r.branch?.name ?? 'No branch'} · {expectedText(r)}
                      </span>
                      {dayNotes(r).length > 0 && <span className="block text-[13px] font-semibold text-warning">{dayNotes(r).join(' · ')}</span>}
                    </Td>
                    <Td className="hidden md:table-cell">{r.user.name}</Td>
                    <Td>
                      <Badge tone={DAY_TONE[r.status]}>{DAY_LABEL[r.status]}</Badge>
                    </Td>
                    <Td className="hidden tabular-nums sm:table-cell">{times(r)}</Td>
                    <Td className="hidden tabular-nums lg:table-cell">{r.firstIn ? duration(r.workedMinutes) : '—'}</Td>
                    <Td className="text-right">
                      <EyeButton label={`Open ${r.user.name}’s times on ${dayText(r.date)}`} onClick={() => onOpen({ userId: r.user.id, date: r.date })} />
                    </Td>
                  </Tr>
                ))
              ) : (
                <TableMessage colSpan={6}>{d.days.length ? 'No day matches this filter.' : 'Nobody worked or was expected in these days.'}</TableMessage>
              )}
            </TBody>
          </Table>
        </>
      )}
    </>
  );
}

/** Chooses a person and a day to correct, for days that are not on the board or in the report. */
function PickDay({ onClose, onPick }: { onClose: () => void; onPick: (o: { userId: string; date: string }) => void }) {
  const staff = useStaff();
  const [userId, setUserId] = useState('');
  const [date, setDate] = useState(todayIso());
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="sm"
      title="Add or correct a time"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!userId || !date} onClick={() => onPick({ userId, date })}>
            Open the day
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Person">
          {(p) => (
            <Select {...p} value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Choose a person</option>
              {(staff.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Day">
          {(p) => <Input {...p} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} className="w-48" />}
        </Field>
      </div>
    </Dialog>
  );
}
