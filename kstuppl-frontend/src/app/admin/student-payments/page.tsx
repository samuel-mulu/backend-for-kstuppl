'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, MessageSquare, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, ErrorState, LoadingBlock, Notice, PageHeader } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { Pagination, Segmented } from '@/components/ui/navigation';
import { PINNED, Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { PaymentDialog } from '@/features/office/payment-form';
import { birr, BranchFilter, DateRange, dayText, ExportButton, EyeButton, FilterSelect, monthText, phoneText, ReceiptButton, useOfficeOptions } from '@/features/office/shared';
import { SmsDialog } from '@/features/office/sms-form';
import { StudentDialog } from '@/features/office/student-dialog';
import type { DueRow, PaymentRow } from '@/features/office/types';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { cn, formatDateTime, plural } from '@/lib/utils/format';

export default function StudentPaymentsPage() {
  const { data: me } = useMe();
  const [view, setView] = useState<'all' | 'due'>('all');
  const [paying, setPaying] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Office"
        title="Student payments"
        actions={
          hasPermission(me, 'payments.record') && (
            <Button onClick={() => setPaying(true)}>
              <Wallet /> Add payment
            </Button>
          )
        }
      />
      <Segmented
        className="mb-6"
        value={view}
        onChange={setView}
        options={[
          { value: 'all', label: 'All payments' },
          { value: 'due', label: 'Due & overdue' },
        ]}
      />
      {view === 'all' ? <AllPayments /> : <DueList />}
      {paying && <PaymentDialog onClose={() => setPaying(false)} />}
    </>
  );
}

interface Totals {
  count: number;
  totalMinor: number;
  voidedCount: number;
  voidedMinor: number;
  byType: { name: string; totalMinor: number; count: number }[];
  byMethod: { name: string; totalMinor: number; count: number }[];
}

function Breakdown({ title, rows }: { title: string; rows: Totals['byType'] }) {
  return (
    <div className="px-5 py-4">
      <p className="text-[14px] text-muted">{title}</p>
      <dl className="mt-1.5 space-y-1 text-[14px]">
        {rows.length === 0 && <dt className="text-muted">—</dt>}
        {rows.slice(0, 4).map((r) => (
          <div key={r.name} className="flex justify-between gap-4">
            <dt className="truncate">{r.name}</dt>
            <dd className="whitespace-nowrap font-semibold tabular-nums">{birr(r.totalMinor)}</dd>
          </div>
        ))}
        {rows.length > 4 && (
          <div className="flex justify-between gap-4">
            <dt>Other</dt>
            <dd className="font-semibold tabular-nums">{birr(rows.slice(4).reduce((n, r) => n + r.totalMinor, 0))}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

const EMPTY = { branchId: '', programId: '', typeId: '', methodId: '', educationLevelId: '', forMonth: '', state: '', from: '', to: '' };

function AllPayments() {
  const { data: options } = useOfficeOptions();
  const s = useListState(EMPTY);
  const [payment, setPayment] = useState<PaymentRow | null>(null);
  const [student, setStudent] = useState<string | null>(null);
  const filters = { ...s.filters, search: s.debounced };
  const filtered = Object.values(filters).some(Boolean);
  const q = useQuery({ queryKey: ['student-payments', 'list', filters, s.page], queryFn: () => api.page<PaymentRow>('admin/student-payments', { ...filters, page: s.page, limit: 20 }), placeholderData: keepPreviousData });
  const totals = useQuery({ queryKey: ['student-payments', 'totals', filters], queryFn: () => api.get<Totals>('admin/student-payments/totals', filters), placeholderData: keepPreviousData });
  const t = totals.data;
  const clear = () => {
    s.setSearch('');
    for (const key of Object.keys(EMPTY) as (keyof typeof EMPTY)[]) s.setFilter(key, '');
  };

  return (
    <>
      <Toolbar>
        <SearchBox label="Search payments" placeholder="Receipt, name, ID or phone" value={s.search} onChange={s.setSearch} />
        <BranchFilter value={s.filters.branchId} onChange={(v) => s.setFilter('branchId', v)} />
        <FilterSelect label="Program" all="All programs" value={s.filters.programId} onChange={(v) => s.setFilter('programId', v)} options={options?.programs ?? []} />
        <FilterSelect label="Payment type" all="All types" value={s.filters.typeId} onChange={(v) => s.setFilter('typeId', v)} options={options?.paymentTypes ?? []} />
        <FilterSelect label="Payment method" all="All methods" value={s.filters.methodId} onChange={(v) => s.setFilter('methodId', v)} options={options?.paymentMethods ?? []} />
        <FilterSelect label="Level of education" all="All education levels" value={s.filters.educationLevelId} onChange={(v) => s.setFilter('educationLevelId', v)} options={options?.levels ?? []} className="sm:w-52" />
        <FilterSelect label="Status" all="Valid and voided" value={s.filters.state} onChange={(v) => s.setFilter('state', v)} options={[{ id: 'VALID', name: 'Valid' }, { id: 'VOIDED', name: 'Voided' }]} />
        <label className="flex w-full items-center gap-2 text-[14px] text-muted sm:w-auto">
          <span className="whitespace-nowrap">For month</span>
          <Input type="month" value={s.filters.forMonth} onChange={(e) => s.setFilter('forMonth', /^(\d{4}-\d{2})?$/.test(e.target.value) ? e.target.value : s.filters.forMonth)} placeholder="2026-12" className="sm:w-44" />
        </label>
        <DateRange label="Paid" from={s.filters.from} to={s.filters.to} onFrom={(v) => s.setFilter('from', v)} onTo={(v) => s.setFilter('to', v)} />
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        )}
        <span className="sm:ml-auto">
          <ExportButton path="admin/student-payments/export" query={filters} />
        </span>
      </Toolbar>
      <div className="mb-6 grid divide-y divide-line border border-line bg-white md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="px-5 py-4">
          <p className="text-[14px] text-muted">{filtered ? 'Received, with these filters' : 'Received in total'}</p>
          <p className="mt-1.5 font-heading text-[26px] font-bold leading-tight tabular-nums">{t ? birr(t.totalMinor) : '–'}</p>
          {t && (
            <p className="mt-1 text-[14px] text-muted">
              {plural(t.count, 'payment')}
              {t.voidedCount > 0 && `, ${t.voidedCount} voided not counted`}
            </p>
          )}
        </div>
        <Breakdown title="By type" rows={t?.byType ?? []} />
        <Breakdown title="By method" rows={t?.byMethod ?? []} />
      </div>
      {q.isLoading ? (
        <LoadingBlock rows={8} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={filtered ? 'No payments match' : 'No payments yet'} action={filtered && <Button variant="secondary" onClick={clear}>Clear filters</Button>} />
      ) : (
        <div aria-busy={q.isPlaceholderData} className={cn(q.isPlaceholderData && 'opacity-60')}>
          <Table fit>
            <THead>
              <tr>
                <Th className="hidden sm:table-cell">Receipt</Th>
                <Th>Student</Th>
                <Th className="hidden lg:table-cell">Phone</Th>
                <Th className="hidden xl:table-cell">Level of education</Th>
                <Th className="hidden md:table-cell">Branch</Th>
                <Th className="hidden lg:table-cell">For</Th>
                <Th className="text-right">Amount and method</Th>
                <Th className="hidden 2xl:table-cell">Received by</Th>
                <Th className={cn(PINNED, 'bg-paper text-center')}>Action</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((p) => (
                <Tr key={p.id} className={p.voidedAt ? 'text-muted' : undefined}>
                  <Td className="hidden whitespace-nowrap sm:table-cell">
                    <span className="font-semibold">{p.receiptNo}</span>
                    <p className="text-[13px] text-muted">{dayText(p.paidOn)}</p>
                  </Td>
                  <Td>
                    <button type="button" onClick={() => setStudent(p.student.id)} className="text-left font-semibold hover:text-jade">
                      {p.student.fullName}
                    </button>
                    <p className="whitespace-nowrap text-[13px] tabular-nums text-muted">{p.student.studentNo}</p>
                    <p className="whitespace-nowrap text-[13px] text-muted sm:hidden">{p.receiptNo}</p>
                    <p className="whitespace-nowrap text-[13px] text-muted sm:hidden">{dayText(p.paidOn)}</p>
                  </Td>
                  <Td className="hidden whitespace-nowrap tabular-nums lg:table-cell">{phoneText(p.student.phone)}</Td>
                  <Td className="hidden xl:table-cell">{p.student.educationLevel?.name ?? '—'}</Td>
                  <Td className="hidden md:table-cell">{p.branch.name}</Td>
                  <Td className="hidden lg:table-cell">
                    {p.type.name}
                    <p className="text-[13px] text-muted">{[p.program, p.forMonth && monthText(p.forMonth)].filter(Boolean).join(', ')}</p>
                  </Td>
                  <Td className="whitespace-nowrap text-right font-semibold tabular-nums">
                    <span className={cn(p.voidedAt && 'line-through')}>{birr(p.amountMinor)}</span>
                    <p className="text-[13px] font-normal text-muted">{p.method.name}</p>
                    {p.voidedAt && (
                      <p>
                        <Badge tone="danger">Voided</Badge>
                      </p>
                    )}
                  </Td>
                  <Td className="hidden text-muted 2xl:table-cell">{p.receivedBy?.name ?? 'Old system'}</Td>
                  <Td className={cn(PINNED, 'text-center')}>
                    <EyeButton label={`Open payment ${p.receiptNo}`} onClick={() => setPayment(p)} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </div>
      )}
      {payment && (
        <PaymentDetail
          payment={payment}
          onClose={() => setPayment(null)}
          onStudent={() => {
            setStudent(payment.student.id);
            setPayment(null);
          }}
        />
      )}
      {student && <StudentDialog id={student} onClose={() => setStudent(null)} />}
    </>
  );
}

function PaymentDetail({ payment: p, onClose, onStudent }: { payment: PaymentRow; onClose: () => void; onStudent: () => void }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [voiding, setVoiding] = useState(false);
  const m = useMutation({
    mutationFn: (reason: string) => api.post(`admin/student-payments/${p.id}/void`, { reason }),
    onSuccess: () => {
      for (const key of ['student-payments', 'students', 'student', 'student-due', 'student-history', 'finance-report']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(`${p.receiptNo} voided`);
      onClose();
    },
    onError: (e) => toast.error('Not voided', errorMessage(e)),
  });
  const rows: [string, string | null | undefined][] = [
    ['Student', `${p.student.fullName}, ${p.student.studentNo}`],
    ['Phone', phoneText(p.student.phone)],
    ['Level of education', p.student.educationLevel?.name],
    ['Branch', p.branch.name],
    ['Payment type', p.type.name],
    ['Program', p.program],
    ['For month', p.forMonth && monthText(p.forMonth)],
    ['Method', p.method.name],
    ['Reference', p.reference],
    ['Paid on', dayText(p.paidOn)],
    ['Received by', p.receivedBy?.name],
    ['Entered', formatDateTime(p.createdAt)],
    ['Notes', p.notes],
  ];
  return (
    <>
      <Dialog
        open
        onOpenChange={onClose}
        title={`${p.receiptNo}, ${birr(p.amountMinor)}`}
        footer={
          <div className="flex w-full flex-wrap gap-2">
            <ReceiptButton id={p.id}>Download receipt</ReceiptButton>
            <Button size="sm" variant="secondary" onClick={onStudent}>
              Open student
            </Button>
            {!p.voidedAt && hasPermission(me, 'payments.void') && (
              <Button size="sm" variant="danger-outline" className="sm:ml-auto" onClick={() => setVoiding(true)}>
                <Ban /> Void payment
              </Button>
            )}
          </div>
        }
      >
        {p.voidedAt && (
          <Notice tone="danger" className="mb-4">
            Voided {dayText(p.voidedAt)} by {p.voidedBy?.name ?? 'staff'}: {p.voidReason}
          </Notice>
        )}
        <dl className="divide-y divide-line border-y border-line">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="grid grid-cols-[38%_1fr] gap-3 py-2 text-[14px]">
                <dt className="text-muted">{k}</dt>
                <dd className="break-words font-medium">{v}</dd>
              </div>
            ))}
        </dl>
      </Dialog>
      <ConfirmDialog
        open={voiding}
        onOpenChange={setVoiding}
        title={`Void ${p.receiptNo}?`}
        description={`${birr(p.amountMinor)} will no longer count for ${p.student.fullName} or in the finance report. The payment stays in the list as voided. If the amount or type was wrong, enter it again afterwards.`}
        confirmLabel="Void payment"
        tone="danger"
        reason={{ label: 'Reason', required: true }}
        loading={m.isPending}
        onConfirm={(reason) => m.mutate(reason)}
      />
    </>
  );
}

const DUE_STATE = { OVERDUE: 'danger', DUE_SOON: 'warning', UPCOMING: 'neutral' } as const;

function DueBadge({ due }: { due: DueRow }) {
  return <Badge tone={DUE_STATE[due.state]}>{due.state === 'OVERDUE' ? `${plural(due.daysLate, 'day')} late` : due.daysLate === 0 ? 'Today' : `In ${plural(-due.daysLate, 'day')}`}</Badge>;
}

function DueList() {
  const { data: me } = useMe();
  const { data: options } = useOfficeOptions();
  const s = useListState({ branchId: '', programId: '', educationLevelId: '', state: '' });
  const [paying, setPaying] = useState<DueRow | null>(null);
  const [texting, setTexting] = useState<DueRow | null>(null);
  const [student, setStudent] = useState<string | null>(null);
  const filters = { ...s.filters, search: s.debounced };
  const q = useQuery({ queryKey: ['student-due', filters, s.page], queryFn: () => api.page<DueRow>('admin/student-payments/due', { ...filters, page: s.page, limit: 20 }), placeholderData: keepPreviousData });
  return (
    <>
      <Toolbar>
        <SearchBox label="Search students" placeholder="Name, ID or phone" value={s.search} onChange={s.setSearch} />
        <FilterSelect label="When" all="Overdue and due soon" value={s.filters.state} onChange={(v) => s.setFilter('state', v)} options={[{ id: 'OVERDUE', name: 'Overdue' }, { id: 'DUE_SOON', name: 'Due in 5 days or less' }, { id: 'UPCOMING', name: 'Later' }]} className="sm:w-56" />
        <BranchFilter value={s.filters.branchId} onChange={(v) => s.setFilter('branchId', v)} />
        <FilterSelect label="Program" all="All programs" value={s.filters.programId} onChange={(v) => s.setFilter('programId', v)} options={options?.programs ?? []} />
        <FilterSelect label="Level of education" all="All education levels" value={s.filters.educationLevelId} onChange={(v) => s.setFilter('educationLevelId', v)} options={options?.levels ?? []} className="sm:w-52" />
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock rows={8} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No payments are due" description="Students appear here 5 days before a payment is due." />
      ) : (
        <div aria-busy={q.isPlaceholderData} className={cn(q.isPlaceholderData && 'opacity-60')}>
          <Table fit>
            <THead>
              <tr>
                <Th>Student</Th>
                <Th className="hidden sm:table-cell">Phone</Th>
                <Th className="hidden xl:table-cell">Level of education</Th>
                <Th className="hidden md:table-cell">Branch</Th>
                <Th className="hidden lg:table-cell">Program</Th>
                <Th className="hidden sm:table-cell">Due</Th>
                <Th className="text-right">Amount due</Th>
                <Th className="hidden 2xl:table-cell">Last reminder</Th>
                <Th className={cn(PINNED, 'bg-paper text-right')}>Action</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((d) => (
                <Tr key={d.registrationId}>
                  <Td>
                    <button type="button" onClick={() => setStudent(d.student.id)} className="text-left font-semibold hover:text-jade">
                      {d.student.fullName}
                    </button>
                    <p className="whitespace-nowrap text-[13px] tabular-nums text-muted">{d.student.studentNo}</p>
                    <p className="mt-1 sm:hidden">
                      <DueBadge due={d} />
                    </p>
                  </Td>
                  <Td className="hidden whitespace-nowrap tabular-nums sm:table-cell">{phoneText(d.student.phone)}</Td>
                  <Td className="hidden xl:table-cell">{d.student.educationLevel?.name ?? '—'}</Td>
                  <Td className="hidden md:table-cell">{d.student.branch.name}</Td>
                  <Td className="hidden lg:table-cell">{d.program}</Td>
                  <Td className="hidden whitespace-nowrap sm:table-cell">
                    <DueBadge due={d} />
                    <p className="mt-1 text-[13px] text-muted">{dayText(d.dueOn)}</p>
                  </Td>
                  <Td className="whitespace-nowrap text-right font-semibold tabular-nums">
                    {birr(d.dueMinor)}
                    {d.balanceMinor !== null && <p className="hidden text-[13px] font-normal text-muted sm:block">of {birr(d.balanceMinor)} left</p>}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted 2xl:table-cell">{dayText(d.lastReminderAt)}</Td>
                  <Td className={PINNED}>
                    <div className="flex items-center justify-end">
                      {hasPermission(me, 'payments.record') && (
                        <Button size="icon" variant="ghost" className="hidden sm:inline-flex" aria-label={`Add payment for ${d.student.fullName}`} title="Add payment" onClick={() => setPaying(d)}>
                          <Wallet />
                        </Button>
                      )}
                      {hasPermission(me, 'sms.send') && d.student.phone && (
                        <Button size="icon" variant="ghost" className="hidden sm:inline-flex" aria-label={`Send SMS to ${d.student.fullName}`} title="Send SMS" onClick={() => setTexting(d)}>
                          <MessageSquare />
                        </Button>
                      )}
                      <EyeButton label={`Open ${d.student.fullName}`} onClick={() => setStudent(d.student.id)} />
                    </div>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </div>
      )}
      {paying && <PaymentDialog student={{ id: paying.student.id, label: `${paying.student.fullName}, ${paying.student.studentNo}` }} registrationId={paying.registrationId} onClose={() => setPaying(null)} />}
      {texting && <SmsDialog target={{ studentIds: [texting.student.id] }} title={`SMS to ${texting.student.fullName}`} onClose={() => setTexting(null)} />}
      {student && <StudentDialog id={student} onClose={() => setStudent(null)} />}
    </>
  );
}
