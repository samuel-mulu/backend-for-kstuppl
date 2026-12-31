'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, MessageSquare, Pencil, Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { ErrorState, LoadingBlock } from '@/components/ui/display';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { StudentAttendanceTab } from '@/features/attendance/student-attendance';
import { LoginResultNotice } from './login-result';
import { PaymentDialog } from './payment-form';
import { AddProgramDialog, ProgressDialog, TermsDialog } from './program-form';
import { PaymentBadge, phoneText } from './shared';
import { SmsDialog } from './sms-form';
import { HistoryTab, InformationTab, MessagesTab, OnlineTab, PaymentsTab, ProgramsTab } from './student-tabs';
import { StudentFormDialog } from './student-form';
import type { LoginResult, Registration, StudentDetail, StudyStatus } from './types';

export type StudentAction =
  | { kind: 'edit' | 'program' | 'sms' | 'login' }
  | { kind: 'payment'; registrationId?: string }
  | { kind: 'terms' | 'progress'; registration: Registration }
  | { kind: 'status'; registration: Registration; to: StudyStatus };

/** Everything the office knows about one student, opened from the eye icon. */
export function StudentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['student', id], queryFn: () => api.get<StudentDetail>(`admin/students/${id}`) });
  const [action, setAction] = useState<StudentAction | null>(null);
  const s = q.data;
  const manages = hasPermission(me, 'students.manage');
  const records = hasPermission(me, 'payments.record');
  const attendance = manages || hasPermission(me, 'attendance.manage');
  const close = () => setAction(null);

  return (
    <>
      <Dialog
        open
        onOpenChange={onClose}
        size="xl"
        title={s ? s.fullName : 'Student'}
        description={
          s && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold tabular-nums text-ink">{s.studentNo}</span>
              <span>{phoneText(s.phone)}</span>
              <span>{s.branch.name}</span>
              <PaymentBadge state={s.payment} />
            </span>
          )
        }
        footer={
          s && (
            <div className="flex w-full flex-wrap gap-2">
              {records && (
                <Button size="sm" onClick={() => setAction({ kind: 'payment' })}>
                  <Wallet /> Add payment
                </Button>
              )}
              {manages && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'program' })}>
                    <Plus /> Add program
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'edit' })}>
                    <Pencil /> Edit
                  </Button>
                </>
              )}
              {hasPermission(me, 'sms.send') && (
                <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'sms' })}>
                  <MessageSquare /> Send SMS
                </Button>
              )}
              {manages && !s.account?.ready && (
                <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'login' })}>
                  <KeyRound /> {s.account ? 'Send login link again' : 'Create login'}
                </Button>
              )}
            </div>
          )
        }
      >
        {q.isLoading ? (
          <LoadingBlock rows={6} />
        ) : q.error || !s ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <Tabs defaultValue="info">
            <TabsList className="sticky -top-5 z-10 -mt-5 bg-white pt-2">
              <TabsTrigger value="info">Information</TabsTrigger>
              <TabsTrigger value="programs">Programs ({s.registrations.length})</TabsTrigger>
              <TabsTrigger value="payments">Payments ({s.payments.length})</TabsTrigger>
              <TabsTrigger value="online">Online courses</TabsTrigger>
              <TabsTrigger value="sms">SMS</TabsTrigger>
              {attendance && <TabsTrigger value="attendance">Attendance</TabsTrigger>}
              {manages && <TabsTrigger value="history">History</TabsTrigger>}
            </TabsList>
            <TabsContent value="info">
              <InformationTab s={s} />
            </TabsContent>
            <TabsContent value="programs">
              <ProgramsTab s={s} canManage={manages} canPay={records} onAction={setAction} />
            </TabsContent>
            <TabsContent value="payments">
              <PaymentsTab s={s} />
            </TabsContent>
            <TabsContent value="online">
              <OnlineTab s={s} />
            </TabsContent>
            <TabsContent value="sms">
              <MessagesTab s={s} />
            </TabsContent>
            <TabsContent value="attendance">
              <StudentAttendanceTab studentId={id} />
            </TabsContent>
            <TabsContent value="history">
              <HistoryTab id={id} />
            </TabsContent>
          </Tabs>
        )}
      </Dialog>
      {s && action?.kind === 'edit' && <StudentFormDialog student={s} onClose={close} />}
      {s && action?.kind === 'payment' && <PaymentDialog student={{ id, label: `${s.fullName}, ${s.studentNo}` }} registrationId={action.registrationId} onClose={close} />}
      {s && action?.kind === 'program' && <AddProgramDialog studentId={id} name={s.fullName} onClose={close} />}
      {s && action?.kind === 'sms' && <SmsDialog target={{ studentIds: [id] }} title={`SMS to ${s.fullName}`} onClose={close} />}
      {s && action?.kind === 'login' && <LoginDialog student={s} onClose={close} />}
      {action?.kind === 'terms' && <TermsDialog registration={action.registration} onClose={close} />}
      {action?.kind === 'progress' && <ProgressDialog registration={action.registration} onClose={close} />}
      {action?.kind === 'status' && <StatusDialog registration={action.registration} to={action.to} onClose={close} />}
    </>
  );
}

const STATUS_TEXT: Record<Exclude<StudyStatus, 'PENDING'>, { title: string; text: string; button: string }> = {
  ACTIVE: { title: 'Start this program?', text: 'Payments become due from the start date. If the program has an online course and the student has a login, the course opens.', button: 'Start program' },
  ON_BREAK: { title: 'Pause this program?', text: 'Payments that are not due yet move forward by the length of the break. Anything already due stays due.', button: 'Pause' },
  COMPLETED: { title: 'Mark this program completed?', text: 'The student keeps access to the online course. A remaining balance stays due.', button: 'Mark completed' },
  CANCELLED: { title: 'Cancel this registration?', text: 'The balance is removed and the online course opened by this program closes. Payments already received stay recorded. This cannot be undone, but the student can be registered again.', button: 'Cancel registration' },
};

function StatusDialog({ registration: r, to, onClose }: { registration: Registration; to: StudyStatus; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (note: string) => api.post(`admin/registrations/${r.id}/status`, { status: to, note: note || undefined }),
    onSuccess: () => {
      for (const key of ['students', 'student', 'student-due', 'student-history', 'programs']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success('Program updated');
      onClose();
    },
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });
  if (to === 'PENDING') return null;
  const text = STATUS_TEXT[to];
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={text.title}
      description={`${r.program.name}. ${text.text}`}
      confirmLabel={text.button}
      tone={to === 'CANCELLED' ? 'danger' : 'primary'}
      reason={{ label: 'Note' }}
      loading={m.isPending}
      onConfirm={(note) => m.mutate(note)}
    />
  );
}

function LoginDialog({ student, onClose }: { student: StudentDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const [result, setResult] = useState<LoginResult | null>(null);
  const m = useMutation({
    mutationFn: () => api.post<LoginResult>(`admin/students/${student.id}/login`),
    onSuccess: (r) => {
      setResult(r);
      for (const key of ['student', 'students', 'student-history']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={result ? 'Online account' : 'Give this student a login?'}
      description={result ? student.fullName : `${student.fullName} gets a private link to choose a password, by email and SMS.`}
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()}>
              Send link
            </Button>
          </>
        )
      }
    >
      {result ? (
        <LoginResultNotice result={result} name={student.fullName} />
      ) : (
        <div className="space-y-3 text-[14px]">
          <p>
            Email: <strong>{student.email ?? 'not added yet'}</strong>
          </p>
          <p>
            Phone: <strong>{phoneText(student.phone)}</strong>
          </p>
          {m.error && (
            <p role="alert" className="font-medium text-danger">
              {errorMessage(m.error)}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
