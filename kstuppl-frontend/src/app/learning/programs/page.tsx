'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, ErrorState, LoadingBlock, PageHeader, Progress } from '@/components/ui/display';
import { Table, TBody, Td, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ClassCheckIn } from '@/features/attendance/class-check-in';
import { MyAttendance } from '@/features/attendance/student-attendance';
import { MyTimetable } from '@/features/classes/my-timetable';
import { canPayOnline, PayOnline, usePaymentsAvailable } from '@/features/learner/pay-online';
import { DetailsForm, JoinProgram, useMyTraining, usePublicOffice } from '@/features/learner/training';
import { birr, dayText, monthText, ReceiptButton, STUDY_TONE } from '@/features/office/shared';
import { Schedule } from '@/features/office/student-tabs';
import type { MyStudent, Registration } from '@/features/office/types';
import { api, errorMessage } from '@/lib/api/client';

export default function TrainingPage() {
  const t = useTranslations('training');
  const mine = useMyTraining();
  const office = usePublicOffice();
  const error = mine.error ?? office.error;
  return (
    <>
      <PageHeader title={t('title')} description={t('lead')} />
      {mine.isLoading || office.isLoading ? (
        <LoadingBlock rows={6} />
      ) : error || !office.data ? (
        <ErrorState
          message={errorMessage(error)}
          onRetry={() => {
            void mine.refetch();
            void office.refetch();
          }}
        />
      ) : mine.data ? (
        <Record student={mine.data} programs={office.data.programs}>
          <DetailsForm key={mine.data.id} student={mine.data} office={office.data} />
        </Record>
      ) : (
        <Card className="max-w-2xl">
          <CardHeader title={t('startTitle')} description={t('startLead')} />
          <div className="p-5">
            <DetailsForm student={null} office={office.data} />
          </div>
        </Card>
      )}
    </>
  );
}

function Record({ student: s, programs, children }: { student: MyStudent; programs: Parameters<typeof JoinProgram>[0]['programs']; children: React.ReactNode }) {
  const t = useTranslations('training');
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 border-l border-t border-line bg-white md:grid-cols-4">
        {(
          [
            [t('studentId'), s.studentNo],
            [t('branch'), s.branch.name],
            [t('paid'), birr(s.paidMinor)],
            [t('balance'), birr(s.balanceMinor)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="border-b border-r border-line px-5 py-4">
            <dt className="text-[14px] text-muted">{label}</dt>
            <dd className="mt-1 break-words font-heading text-[18px] font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <ClassCheckIn />
      <MyTimetable />
      <MyAttendance />
      <section>
        <h2 className="mb-4 text-[20px] font-bold">{t('myPrograms')}</h2>
        {s.registrations.length ? (
          <ul className="grid gap-5 lg:grid-cols-2">
            {s.registrations.map((r) => (
              <ProgramCard key={r.id} registration={r} />
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t('noPrograms')}</p>
        )}
      </section>
      <Card className="max-w-3xl">
        <CardHeader title={t('join')} />
        <div className="p-5">
          <JoinProgram student={s} programs={programs} />
        </div>
      </Card>
      <Card>
        <CardHeader title={t('receipts')} />
        {s.payments.length ? (
          <Table className="border-0">
            <TBody>
              {s.payments.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    <span className="font-semibold">{p.type}</span>
                    <p className="text-[13px] text-muted">{[p.program, p.forMonth && monthText(p.forMonth)].filter(Boolean).join(', ')}</p>
                    {p.voided && <p className="text-[13px] text-danger">{t('voided')}</p>}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted sm:table-cell">{dayText(p.paidOn)}</Td>
                  <Td className="hidden text-muted md:table-cell">{p.receiptNo}</Td>
                  <Td className={`whitespace-nowrap text-right font-semibold tabular-nums${p.voided ? ' text-muted line-through' : ''}`}>{birr(p.amountMinor)}</Td>
                  <Td className="text-right">
                    <ReceiptButton id={p.id} own>
                      {t('receipt')}
                    </ReceiptButton>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        ) : (
          <p className="p-5 text-muted">{t('noPayments')}</p>
        )}
      </Card>
      <Card className="max-w-3xl">
        <CardHeader title={t('details')} description={t('detailsLead')} />
        <div className="p-5">{children}</div>
      </Card>
    </div>
  );
}

function ProgramCard({ registration: r }: { registration: Registration }) {
  const t = useTranslations('training');
  const qc = useQueryClient();
  const toast = useToast();
  const online = usePaymentsAvailable();
  const cancel = useMutation({
    mutationFn: () => api.post<MyStudent>(`me/student/programs/${r.id}/cancel`),
    onSuccess: (record) => {
      qc.setQueryData(['my-training'], record);
      toast.success(t('cancelled'));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <li className="border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-[18px] font-bold">{r.program.name}</h3>
        <Badge tone={STUDY_TONE[r.status]}>{t(`status.${r.status}`)}</Badge>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 text-[14px]">
        {(
          [
            [t('fee'), r.totalFeeMinor === null ? t('feeNotSet') : birr(r.totalFeeMinor)],
            [t('paid'), birr(r.paidMinor)],
            [t('balance'), r.balanceMinor === null ? '—' : birr(r.balanceMinor)],
            [t('nextPayment'), r.nextDueOn ? dayText(r.nextDueOn) : t('none')],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {online && canPayOnline(r) && (
        <div className="mt-5">
          <PayOnline registration={r} />
        </div>
      )}
      {r.status === 'PENDING' ? (
        <div className="mt-5 space-y-3">
          <p className="text-[14px] text-muted">{t('pendingNote')}</p>
          <Button size="sm" variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('cancelRequest')}
          </Button>
        </div>
      ) : (
        r.status !== 'CANCELLED' && (
          <div className="mt-5">
            <p className="mb-2 text-[14px] font-semibold">
              {t('progress')} {r.progressPercent}%
            </p>
            <Progress value={r.progressPercent} label={t('progress')} />
          </div>
        )
      )}
      {r.schedule.length > 0 && (
        <details className="mt-5 text-[14px]">
          <summary className="cursor-pointer font-semibold text-jade">{t('schedule')}</summary>
          <Schedule registration={r} labels={{ paid: t('paidBadge'), notPaid: t('notPaid'), left: (amount) => t('left', { amount }) }} />
        </details>
      )}
      {r.program.course && ['ACTIVE', 'ON_BREAK', 'COMPLETED'].includes(r.status) && (
        <Button asChild size="sm" variant="secondary" className="mt-5">
          <Link href="/learning/courses">{t('openCourse')}</Link>
        </Button>
      )}
    </li>
  );
}
