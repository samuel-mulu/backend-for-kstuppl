'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MessageSquare, UserPlus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Pagination } from '@/components/ui/navigation';
import { PINNED, Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { birr, BranchFilter, DateRange, dayText, ExportButton, EyeButton, FilterSelect, labelOptions, PaymentBadge, phoneText, useOfficeOptions } from '@/features/office/shared';
import { SmsDialog } from '@/features/office/sms-form';
import { StudentDialog } from '@/features/office/student-dialog';
import { StudentFormDialog } from '@/features/office/student-form';
import { PAYMENT_LABEL, STUDY_LABEL, type StudentRow } from '@/features/office/types';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';

const EMPTY = { branchId: '', programId: '', educationLevelId: '', status: '', payment: '', from: '', to: '' };

export default function StudentsPage() {
  return (
    <Suspense fallback={<LoadingBlock rows={8} />}>
      <Students />
    </Suspense>
  );
}

function Students() {
  const params = useSearchParams();
  const { data: me } = useMe();
  const { data: options } = useOfficeOptions();
  const s = useListState({ ...EMPTY, status: params.get('status') ?? '', payment: params.get('payment') ?? '' });
  const [open, setOpen] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [texting, setTexting] = useState(false);
  const manages = hasPermission(me, 'students.manage');
  const filters = { ...s.filters, search: s.debounced };
  const filtered = Object.values(filters).some(Boolean);
  const q = useQuery({
    queryKey: ['students', 'list', filters, s.page],
    queryFn: () => api.page<StudentRow>('admin/students', { ...filters, page: s.page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  // The counters are buttons for these two filters, so they count without them.
  const base = { ...filters, status: '', payment: '' };
  const counters = useQuery({
    queryKey: ['students', 'counters', base],
    queryFn: () => api.get<{ total: number; active: number; pending: number; dueSoon: number; overdue: number }>('admin/students/counters', base),
    placeholderData: keepPreviousData,
    enabled: manages,
  });
  const c = counters.data;
  const clear = () => {
    s.setSearch('');
    for (const key of Object.keys(EMPTY) as (keyof typeof EMPTY)[]) s.setFilter(key, '');
  };
  const pick = (status: string, payment: string) => {
    s.setFilter('status', status);
    s.setFilter('payment', payment);
  };

  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Students"
        actions={
          <>
            {manages && <ExportButton path="admin/students/export" query={filters} />}
            {hasPermission(me, 'sms.send') && (
              <Button variant="secondary" onClick={() => setTexting(true)} disabled={!q.data?.data.length}>
                <MessageSquare /> SMS to this list
              </Button>
            )}
            {manages && (
              <Button onClick={() => setRegistering(true)}>
                <UserPlus /> Register student
              </Button>
            )}
          </>
        }
      />
      {manages && (
        <div className="mb-6 grid grid-cols-2 border-l border-t border-line sm:grid-cols-3 xl:grid-cols-5">
          {(
            [
              ['All students', c?.total, '', ''],
              ['Active', c?.active, 'ACTIVE', ''],
              ['Waiting for approval', c?.pending, 'PENDING', ''],
              ['Payment due soon', c?.dueSoon, '', 'DUE_SOON'],
              ['Overdue', c?.overdue, '', 'OVERDUE'],
            ] as const
          ).map(([label, value, status, payment]) => {
            const on = s.filters.status === status && s.filters.payment === payment;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => pick(status, payment)}
                className={cn('border-b border-r border-line px-5 py-4 text-left', on ? 'bg-jade-50' : 'bg-white hover:bg-paper')}
              >
                <span className="block text-[14px] text-muted">{label}</span>
                <span className={cn('mt-1 block font-heading text-[26px] font-bold leading-none tabular-nums', payment === 'OVERDUE' && value ? 'text-danger' : 'text-ink')}>{value?.toLocaleString() ?? '–'}</span>
              </button>
            );
          })}
        </div>
      )}
      <Toolbar>
        <SearchBox label="Search students" placeholder="Name, ID, phone or email" value={s.search} onChange={s.setSearch} />
        <BranchFilter value={s.filters.branchId} onChange={(v) => s.setFilter('branchId', v)} />
        <FilterSelect label="Program" all="All programs" value={s.filters.programId} onChange={(v) => s.setFilter('programId', v)} options={options?.programs ?? []} />
        <FilterSelect label="Level of education" all="All education levels" value={s.filters.educationLevelId} onChange={(v) => s.setFilter('educationLevelId', v)} options={options?.levels ?? []} className="sm:w-52" />
        <FilterSelect label="Study status" all="Any study status" value={s.filters.status} onChange={(v) => s.setFilter('status', v)} options={labelOptions({ ...STUDY_LABEL, NONE: 'No program' })} />
        <FilterSelect label="Payment status" all="Any payment status" value={s.filters.payment} onChange={(v) => s.setFilter('payment', v)} options={labelOptions(PAYMENT_LABEL)} className="sm:w-48" />
        <DateRange label="Registered" from={s.filters.from} to={s.filters.to} onFrom={(v) => s.setFilter('from', v)} onTo={(v) => s.setFilter('to', v)} />
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        )}
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock rows={8} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        filtered ? (
          <EmptyState title="No students match" action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
        ) : (
          <EmptyState title="No students yet" description="Register the first student, or wait for students to sign up online." />
        )
      ) : (
        <div aria-busy={q.isPlaceholderData} className={cn(q.isPlaceholderData && 'opacity-60')}>
          <Table fit>
            <THead>
              <tr>
                <Th>Student</Th>
                <Th className="hidden sm:table-cell">Phone</Th>
                <Th className="hidden xl:table-cell">Level of education</Th>
                <Th className="hidden md:table-cell">Branch</Th>
                <Th className="hidden lg:table-cell">Programs</Th>
                <Th className="hidden text-right sm:table-cell">Paid / balance</Th>
                <Th>Payment</Th>
                <Th className="hidden 2xl:table-cell">Registered</Th>
                <Th className={cn(PINNED, 'bg-paper text-center')}>Action</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <button type="button" onClick={() => setOpen(r.id)} className="text-left font-semibold text-ink hover:text-jade">
                      {r.fullName}
                    </button>
                    <p className="whitespace-nowrap text-[13px] tabular-nums text-muted">{r.studentNo}</p>
                    <p className="whitespace-nowrap text-[13px] tabular-nums text-muted sm:hidden">{phoneText(r.phone)}</p>
                  </Td>
                  <Td className="hidden whitespace-nowrap tabular-nums sm:table-cell">{phoneText(r.phone)}</Td>
                  <Td className="hidden xl:table-cell">{r.educationLevel?.name ?? '—'}</Td>
                  <Td className="hidden md:table-cell">{r.branch.name}</Td>
                  <Td className="hidden lg:table-cell">
                    {r.programs.length
                      ? r.programs.map((p) => (
                          <p key={p.registrationId}>
                            {p.name}
                            {p.status !== 'ACTIVE' && <span className="text-[13px] text-muted"> ({STUDY_LABEL[p.status].toLowerCase()})</span>}
                          </p>
                        ))
                      : '—'}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-right tabular-nums sm:table-cell">
                    {birr(r.paidMinor)}
                    <p className={cn('text-[13px]', r.payment === 'OVERDUE' ? 'text-danger' : 'text-muted')}>{birr(r.balanceMinor)} left</p>
                  </Td>
                  <Td>
                    <PaymentBadge state={r.payment} />
                    {r.nextDueOn && <p className="mt-1 whitespace-nowrap text-[13px] text-muted">{dayText(r.nextDueOn)}</p>}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted 2xl:table-cell">{dayText(r.registeredAt)}</Td>
                  <Td className={cn(PINNED, 'text-center')}>
                    <EyeButton label={`Open ${r.fullName}`} onClick={() => setOpen(r.id)} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </div>
      )}
      {registering && (
        <StudentFormDialog
          onClose={() => setRegistering(false)}
          onOpenStudent={(id) => {
            setRegistering(false);
            setOpen(id);
          }}
        />
      )}
      {texting && <SmsDialog target={{ filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }} title={filtered ? 'SMS to the filtered students' : 'SMS to all students'} onClose={() => setTexting(false)} />}
      {open && <StudentDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
