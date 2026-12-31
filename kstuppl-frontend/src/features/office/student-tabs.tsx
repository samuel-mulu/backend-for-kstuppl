'use client';

import { useQuery } from '@tanstack/react-query';
import { MoreVertical, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, ErrorState, LoadingBlock, Progress, StatusBadge } from '@/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api/client';
import { cn, contactOf, formatDateTime } from '@/lib/utils/format';
import { birr, dayText, monthText, phoneText, ReceiptButton, StudyBadge } from './shared';
import type { StudentAction } from './student-dialog';
import { GENDER_LABEL, MODE_LABEL, PLAN_LABEL, SMS_KIND_LABEL, SMS_STATUS_LABEL, type HistoryRow, type Registration, type SmsStatus, type StudentDetail, type StudyStatus } from './types';

function Facts({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <section>
      <h3 className="mb-2 text-[15px] font-bold text-evergreen">{title}</h3>
      <dl className="divide-y divide-line border-y border-line">
        {rows.map(([name, value]) => (
          <div key={name} className="grid grid-cols-[42%_1fr] gap-3 py-2 text-[14px]">
            <dt className="text-muted">{name}</dt>
            <dd className="min-w-0 whitespace-pre-line break-words font-medium text-ink">{value || <span className="font-normal text-muted">—</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="border border-dashed border-line-strong px-5 py-8 text-center text-[14px] text-muted">{children}</p>;
}

export function InformationTab({ s }: { s: StudentDetail }) {
  return (
    <div className="grid gap-x-8 gap-y-7 md:grid-cols-2">
      <Facts
        title="Personal"
        rows={[
          ['Full name', s.fullName],
          ['Student ID', s.studentNo],
          ...(s.previousStudentNo ? [['Old student ID', s.previousStudentNo] as [string, string]] : []),
          ['Gender', s.gender && GENDER_LABEL[s.gender]],
          ['Date of birth', s.dateOfBirth && dayText(s.dateOfBirth)],
          ['Nationality', s.nationality],
          ['National ID', s.nationalId],
        ]}
      />
      <Facts
        title="Contact"
        rows={[
          [
            'Phone',
            s.phone && (
              <a key="phone" href={`tel:+${s.phone}`} className="text-jade hover:underline">
                {phoneText(s.phone)}
              </a>
            ),
          ],
          ['Email', s.email],
          ['Address', s.address],
          ['Branch', s.branch.name],
          ['Online account', !s.account ? 'No login' : s.account.ready ? `Active${s.account.lastLoginAt ? `, last sign-in ${dayText(s.account.lastLoginAt)}` : ''}` : 'Waiting for the student to set a password'],
          ...(s.account ? [['Signs in with', contactOf(s.account)] as [string, string]] : []),
        ]}
      />
      <Facts
        title="Education and experience"
        rows={[
          ['Level of education', s.educationLevel?.name],
          ['School or field', s.educationNote],
          ['How they learn', s.learningMode && MODE_LABEL[s.learningMode]],
          ['Experience', s.hasExperience === null ? null : s.hasExperience ? s.experienceDetails || 'Yes' : 'No'],
          ['Why they joined', s.motivation],
        ]}
      />
      <div className="space-y-7">
        <Facts
          title="Emergency contact"
          rows={[
            ['Name', s.emergencyName],
            ['Relation', s.emergencyRelation],
            ['Phone', s.emergencyPhone && phoneText(s.emergencyPhone)],
          ]}
        />
        <Facts
          title="Registration"
          rows={[
            ['Registered', dayText(s.registeredAt)],
            ['Registered by', s.source === 'SELF' ? 'The student' : s.source === 'IMPORT' ? 'Old system' : s.registeredBy?.name],
            ['Agreement', s.agreedAt ? `Accepted ${dayText(s.agreedAt)}` : 'Not recorded'],
            ['Notes', s.notes],
          ]}
        />
      </div>
    </div>
  );
}

const NEXT: Record<StudyStatus, { to: StudyStatus; label: string }[]> = {
  PENDING: [
    { to: 'ACTIVE', label: 'Approve and start' },
    { to: 'CANCELLED', label: 'Cancel registration' },
  ],
  ACTIVE: [
    { to: 'ON_BREAK', label: 'Pause (on break)' },
    { to: 'COMPLETED', label: 'Mark completed' },
    { to: 'CANCELLED', label: 'Cancel registration' },
  ],
  ON_BREAK: [
    { to: 'ACTIVE', label: 'Continue studying' },
    { to: 'COMPLETED', label: 'Mark completed' },
    { to: 'CANCELLED', label: 'Cancel registration' },
  ],
  COMPLETED: [{ to: 'ACTIVE', label: 'Reopen' }],
  CANCELLED: [],
};

/** Installments with what is paid and what is open. Also shown to the student. */
export function Schedule({ registration: r, labels }: { registration: Registration; labels?: { paid: string; notPaid: string; left: (amount: string) => string } }) {
  const text = labels ?? { paid: 'Paid', notPaid: 'Not paid', left: (amount: string) => `${amount} left` };
  return (
    <ul className="mt-2 divide-y divide-line">
      {r.schedule.map((i) => (
        <li key={i.number} className="flex items-center gap-3 py-2 tabular-nums">
          <span className="w-28 text-muted">{dayText(i.dueOn)}</span>
          <span className="flex-1">{birr(i.amountMinor)}</span>
          {i.openMinor === 0 ? <Badge tone="success">{text.paid}</Badge> : i.openMinor < i.amountMinor ? <Badge tone="warning">{text.left(birr(i.openMinor))}</Badge> : <Badge>{text.notPaid}</Badge>}
        </li>
      ))}
    </ul>
  );
}

export function ProgramsTab({ s, canManage, canPay, onAction }: { s: StudentDetail; canManage: boolean; canPay: boolean; onAction: (a: StudentAction) => void }) {
  if (!s.registrations.length) return <Empty>No program yet. Use “Add program” to register this student for one.</Empty>;
  return (
    <ul className="space-y-5">
      {s.registrations.map((r) => (
        <li key={r.id} className={cn('border border-line', r.status === 'CANCELLED' && 'opacity-70')}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
            <h3 className="mr-auto text-[16px] font-bold">{r.program.name}</h3>
            <StudyBadge status={r.status} />
            {canManage && NEXT[r.status].length > 0 && (
              <>
                {r.status === 'PENDING' && (
                  <Button size="sm" onClick={() => onAction({ kind: 'status', registration: r, to: 'ACTIVE' })}>
                    Approve
                  </Button>
                )}
                <Menu>
                  <MenuTrigger asChild>
                    <Button size="icon" variant="ghost" aria-label={`Change ${r.program.name}`}>
                      <MoreVertical />
                    </Button>
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem onSelect={() => onAction({ kind: 'terms', registration: r })}>Change fee or plan</MenuItem>
                    {NEXT[r.status].map((n) => (
                      <MenuItem key={n.to} danger={n.to === 'CANCELLED'} onSelect={() => onAction({ kind: 'status', registration: r, to: n.to })}>
                        {n.label}
                      </MenuItem>
                    ))}
                  </MenuContent>
                </Menu>
              </>
            )}
          </div>
          <div className="grid gap-5 px-4 py-4 md:grid-cols-2">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[14px]">
              {(
                [
                  ['Fee', r.totalFeeMinor === null ? 'Not set' : birr(r.totalFeeMinor)],
                  ['Plan', `${PLAN_LABEL[r.plan]}${r.installmentCount > 1 ? `, ${r.installmentCount} payments` : ''}`],
                  ['Paid', birr(r.paidMinor)],
                  ['Balance', r.balanceMinor === null ? '—' : birr(r.balanceMinor)],
                  ['Started', dayText(r.startDate)],
                  ['Next payment', dayText(r.nextDueOn)],
                ] as const
              ).map(([name, value]) => (
                <div key={name}>
                  <dt className="text-[13px] text-muted">{name}</dt>
                  <dd className="font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <div className="flex items-center justify-between text-[14px]">
                <span className="font-semibold">Progress {r.progressPercent}%</span>
                {canManage && r.status !== 'CANCELLED' && (
                  <Button size="sm" variant="link" onClick={() => onAction({ kind: 'progress', registration: r })}>
                    Update
                  </Button>
                )}
              </div>
              <Progress value={r.progressPercent} className="mt-2" label={`Progress in ${r.program.name}`} />
              <p className="mt-2 text-[13px] text-muted">{r.automaticProgress ? `From the online course ${r.program.course?.title ?? ''}` : r.progressNote || 'Entered by staff'}</p>
              {r.automaticProgress && r.progressNote && <p className="mt-1 text-[13px] text-muted">{r.progressNote}</p>}
            </div>
          </div>
          {r.schedule.length > 0 && (
            <details className="border-t border-line px-4 py-3 text-[14px]" open={r.schedule.length <= 4 && Boolean(r.balanceMinor)}>
              <summary className="cursor-pointer font-semibold text-jade">Payment schedule</summary>
              <Schedule registration={r} />
            </details>
          )}
          {canPay && r.status !== 'CANCELLED' && r.balanceMinor !== 0 && (
            <div className="border-t border-line px-4 py-3">
              <Button size="sm" variant="secondary" onClick={() => onAction({ kind: 'payment', registrationId: r.id })}>
                <Wallet /> Add payment for this program
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function PaymentsTab({ s }: { s: StudentDetail }) {
  const next = s.registrations.flatMap((r) => (r.nextDueOn ? [r.nextDueOn] : [])).sort()[0];
  return (
    <div className="space-y-5">
      <dl className="grid divide-y divide-line border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {(
          [
            ['Paid for programs', birr(s.paidMinor)],
            ['Balance', birr(s.balanceMinor)],
            ['Next payment', dayText(next)],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="flex items-baseline justify-between gap-3 px-4 py-3 sm:block">
            <dt className="text-[13px] text-muted">{name}</dt>
            <dd className="mt-0.5 font-heading text-[17px] font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {!s.payments.length ? (
        <Empty>No payments yet.</Empty>
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Receipt</Th>
              <Th>For</Th>
              <Th>Method</Th>
              <Th className="text-right">Amount</Th>
              <Th>
                <span className="sr-only">Receipt file</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {s.payments.map((p) => (
              <Tr key={p.id} className={p.voidedAt ? 'text-muted' : undefined}>
                <Td className="whitespace-nowrap">
                  <span className="font-semibold">{p.receiptNo}</span>
                  <p className="text-[13px] text-muted">{dayText(p.paidOn)}</p>
                </Td>
                <Td>
                  {p.type.name}
                  <p className="text-[13px] text-muted">{[p.program, p.forMonth && monthText(p.forMonth)].filter(Boolean).join(', ')}</p>
                  {p.voidedAt && <p className="text-[13px] text-danger">Voided: {p.voidReason}</p>}
                </Td>
                <Td>
                  {p.method.name}
                  {p.reference && <p className="text-[13px] text-muted">{p.reference}</p>}
                </Td>
                <Td className={cn('whitespace-nowrap text-right font-semibold tabular-nums', p.voidedAt && 'line-through')}>{birr(p.amountMinor)}</Td>
                <Td className="text-right">
                  <ReceiptButton id={p.id} variant="ghost" />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

function List({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[15px] font-bold text-evergreen">{title}</h3>
      <ul className="divide-y divide-line border border-line [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-3 [&>li]:px-4 [&>li]:py-3 [&>li]:text-[14px]">{children}</ul>
    </section>
  );
}

export function OnlineTab({ s }: { s: StudentDetail }) {
  if (!s.account) return <Empty>This student has no online account. Use “Create login” to give them one.</Empty>;
  if (!s.enrollments.length && !s.orders.length) return <Empty>No online courses yet.</Empty>;
  return (
    <div className="space-y-6">
      {s.enrollments.length > 0 && (
        <List title="Courses">
          {s.enrollments.map((e) => (
            <li key={e.id}>
              <span className="min-w-0 flex-1 font-semibold">{e.course.title}</span>
              <span className="w-24">
                <Progress value={e.progressPercent} label={`Progress in ${e.course.title}`} />
              </span>
              <span className="w-10 text-right tabular-nums">{e.progressPercent}%</span>
              <StatusBadge status={e.status} />
            </li>
          ))}
        </List>
      )}
      {s.certificates.length > 0 && (
        <List title="Certificates">
          {s.certificates.map((c) => (
            <li key={c.id}>
              <span className="flex-1 font-semibold">{c.course}</span>
              <span className="font-mono text-[13px] text-muted">{c.verificationCode}</span>
              <span className="text-muted">{dayText(c.issuedAt)}</span>
              {c.revokedAt && <StatusBadge status="REVOKED" />}
            </li>
          ))}
        </List>
      )}
      {s.orders.length > 0 && (
        <List title="Online orders">
          {s.orders.map((o) => (
            <li key={o.id}>
              <span className="min-w-0 flex-1 font-semibold">{o.title}</span>
              <span className="text-muted">{dayText(o.createdAt)}</span>
              <span className="tabular-nums">{birr(o.totalMinor)}</span>
              <StatusBadge status={o.status} />
            </li>
          ))}
        </List>
      )}
    </div>
  );
}

export const SmsStatusBadge = ({ status }: { status: SmsStatus }) => <Badge tone={status === 'SENT' ? 'success' : status === 'FAILED' ? 'danger' : 'info'}>{SMS_STATUS_LABEL[status]}</Badge>;

export function MessagesTab({ s }: { s: StudentDetail }) {
  if (!s.sms.length) return <Empty>No SMS sent to this student.</Empty>;
  return (
    <ul className="divide-y divide-line border border-line">
      {s.sms.map((m) => (
        <li key={m.id} className="px-4 py-3 text-[14px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">{SMS_KIND_LABEL[m.kind]}</span>
            <SmsStatusBadge status={m.status} />
            <span className="ml-auto text-[13px] text-muted">{formatDateTime(m.createdAt)}</span>
          </div>
          <p className="mt-1.5 whitespace-pre-line text-muted">{m.body}</p>
          {m.error && <p className="mt-1 text-[13px] text-danger">{m.error}</p>}
        </li>
      ))}
    </ul>
  );
}

const ACTIONS: Record<string, string> = {
  'student.create': 'Registered the student',
  'student.self_register': 'Signed up online',
  'student.import': 'Imported from the old system',
  'student.update': 'Edited details',
  'student.self_update': 'Edited their own details',
  'student.program_add': 'Added a program',
  'student.program_status': 'Changed program status',
  'student.program_terms': 'Changed fee or plan',
  'student.progress': 'Updated progress',
  'student.payment': 'Recorded a payment',
  'student.payment_void': 'Voided a payment',
  'student.login_created': 'Created a login link',
  'student.account_linked': 'Connected the online account',
  'sms.send': 'Sent an SMS',
};
const FIELDS: Record<string, string> = {
  fullName: 'name',
  branchId: 'branch',
  educationLevelId: 'level of education',
  educationNote: 'school or field',
  dateOfBirth: 'date of birth',
  nationalId: 'national ID',
  emergencyName: 'emergency contact',
  emergencyRelation: 'emergency relation',
  emergencyPhone: 'emergency phone',
  hasExperience: 'experience',
  experienceDetails: 'experience details',
  learningMode: 'how they learn',
};

function historyText(m: Record<string, unknown> | null) {
  if (!m) return '';
  const words = (v: unknown) => String(v).toLowerCase().replace('_', ' ');
  return [
    m.receipt,
    m.program,
    typeof m.amountMinor === 'number' && birr(m.amountMinor),
    m.from && m.to && `${words(m.from)} to ${words(m.to)}`,
    typeof m.progressPercent === 'number' && `${m.progressPercent}%`,
    typeof m.totalFeeMinor === 'number' && `fee ${birr(m.totalFeeMinor)}`,
    Array.isArray(m.fields) && m.fields.map((f) => FIELDS[String(f)] ?? String(f)).join(', '),
    m.reason ?? m.note ?? m.text,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function HistoryTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['student-history', id], queryFn: () => api.get<HistoryRow[]>(`admin/students/${id}/history`), staleTime: 0 });
  if (q.isLoading) return <LoadingBlock />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data.length) return <Empty>Nothing recorded yet.</Empty>;
  return (
    <ol className="divide-y divide-line border border-line">
      {q.data.map((h) => (
        <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-3 text-[14px]">
          <span className="font-semibold">{ACTIONS[h.action] ?? h.action}</span>
          <span className="min-w-0 flex-1 text-muted">{historyText(h.metadata)}</span>
          <span className="text-[13px] text-muted">
            {h.actor?.name ?? 'System'}, {formatDateTime(h.createdAt)}
          </span>
        </li>
      ))}
    </ol>
  );
}
