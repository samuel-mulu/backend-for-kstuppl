'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Notice } from '@/components/ui/display';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { birr, birrInput, BirrField, parseBirr, ReceiptButton, todayIso, useOfficeOptions } from './shared';
import { StudentPicker } from './student-picker';
import { STUDY_LABEL, type PaymentRow, type StudentDetail } from './types';

/** Records money received at the office and then offers the receipt. */
export function PaymentDialog({ student: fixed, registrationId: preset, onClose }: { student?: { id: string; label: string }; registrationId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: options } = useOfficeOptions();
  const [student, setStudent] = useState(fixed ?? null);
  const detail = useQuery({ queryKey: ['student', student?.id], queryFn: () => api.get<StudentDetail>(`admin/students/${student!.id}`), enabled: Boolean(student) });
  const [typeId, setTypeId] = useState('');
  const [registrationId, setRegistrationId] = useState(preset ?? '');
  const [amount, setAmount] = useState('');
  const [rest, setRest] = useState({ methodId: '', paidOn: todayIso(), forMonth: todayIso().slice(0, 7), reference: '', notes: '' });
  // One key per filled-in form: a double click or a retry after a lost connection records one payment.
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [done, setDone] = useState<PaymentRow | null>(null);

  const types = options?.paymentTypes.filter((t) => t.isActive) ?? [];
  const methods = options?.paymentMethods.filter((m) => m.isActive) ?? [];
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const method = methods.find((m) => m.id === rest.methodId) ?? methods[0];
  const open = detail.data?.registrations.filter((r) => r.status !== 'CANCELLED') ?? [];
  const isFee = type?.purpose === 'PROGRAM_FEE';
  // Without a choice, the program that is due first.
  const suggested = [...open].filter((r) => r.balanceMinor !== 0).sort((a, b) => (a.nextDueOn ?? '9').localeCompare(b.nextDueOn ?? '9'))[0] ?? open[0];
  const registration = open.find((r) => r.id === registrationId) ?? (isFee || type?.purpose === 'REGISTRATION_FEE' ? suggested : undefined);
  const next = registration?.schedule.find((i) => i.openMinor > 0);
  const programPrice = options?.programs.find((p) => p.id === registration?.program.id);
  const amountMinor = parseBirr(amount);

  const save = useMutation({
    mutationFn: () => api.post<PaymentRow>('admin/student-payments', { studentId: student!.id, registrationId: registration?.id ?? null, typeId: type!.id, methodId: method!.id, amountMinor, paidOn: rest.paidOn, forMonth: rest.forMonth || null, reference: rest.reference, notes: rest.notes, requestKey }),
    onSuccess: (p) => {
      for (const key of ['students', 'student', 'student-payments', 'student-due', 'student-history', 'finance-report', 'sms']) void qc.invalidateQueries({ queryKey: [key] });
      setDone(p);
    },
  });
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {};

  if (done) {
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title="Payment saved"
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setDone(null);
                setAmount('');
                setRequestKey(crypto.randomUUID());
                if (!fixed) setStudent(null);
                setRegistrationId(preset ?? '');
              }}
            >
              Add another
            </Button>
            <ReceiptButton id={done.id} size="md" variant="primary">
              Download receipt
            </ReceiptButton>
          </>
        }
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-1 size-6 shrink-0 text-success" aria-hidden />
          <div>
            <p className="font-heading text-[24px] font-bold tabular-nums">{birr(done.amountMinor)}</p>
            <p className="mt-1 text-[14px] text-muted">
              {done.receiptNo} for {done.student.fullName}
              {done.program && `, ${done.program}`}
            </p>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title="Add payment"
      description={fixed?.label}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" loading={save.isPending} disabled={!student || !type || !method || !amountMinor || !rest.paidOn || (isFee && !registration)}>
            {amountMinor ? `Save ${birr(amountMinor)}` : 'Save payment'}
          </Button>
        </>
      }
    >
      <form
        id="payment-form"
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {!fixed && (
          <Field label="Student">
            {(p) => (
              <StudentPicker
                id={p.id}
                value={student}
                onChange={(s) => {
                  setStudent(s);
                  setRegistrationId('');
                }}
              />
            )}
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Payment type" error={errors.typeId}>
            {(p) => (
              <Select {...p} value={type?.id ?? ''} onChange={(e) => setTypeId(e.target.value)}>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Program" optional={!isFee} error={errors.registrationId}>
            {(p) => (
              <Select {...p} value={registration?.id ?? ''} disabled={!open.length} onChange={(e) => setRegistrationId(e.target.value)}>
                {!isFee && <option value="">No program</option>}
                {isFee && !open.length && <option value="">{student ? 'No program yet' : 'Choose a student first'}</option>}
                {open.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.program.name} ({STUDY_LABEL[r.status].toLowerCase()})
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {student && isFee && detail.data && !open.length && <Notice tone="warning">This student has no program. Add one first, or choose a payment type that is not a program fee.</Notice>}
        {registration && isFee && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-jade bg-jade-50 px-4 py-3 text-[14px]">
            <span>{registration.balanceMinor === null ? `Fee not set. ${birr(registration.paidMinor)} paid so far.` : `Balance ${birr(registration.balanceMinor)} of ${birr(registration.totalFeeMinor ?? 0)}`}</span>
            <span className="flex gap-2">
              {next && (
                <Button size="sm" variant="secondary" onClick={() => setAmount(birrInput(next.openMinor))}>
                  Next payment: {birr(next.openMinor)}
                </Button>
              )}
              {registration.balanceMinor !== null && registration.balanceMinor > 0 && registration.balanceMinor !== next?.openMinor && (
                <Button size="sm" variant="secondary" onClick={() => setAmount(birrInput(registration.balanceMinor!))}>
                  Pay all
                </Button>
              )}
            </span>
          </div>
        )}
        {type?.purpose === 'REGISTRATION_FEE' && Boolean(programPrice?.registrationFeeMinor) && (
          <Button size="sm" variant="secondary" onClick={() => setAmount(birrInput(programPrice!.registrationFeeMinor))}>
            Use registration fee: {birr(programPrice!.registrationFeeMinor)}
          </Button>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <BirrField label="Amount" value={amount} onChange={setAmount} error={amount.trim() && amountMinor === null ? 'Enter an amount such as 1500' : errors.amountMinor} />
          <Field label="Method" error={errors.methodId}>
            {(p) => (
              <Select {...p} value={method?.id ?? ''} onChange={(e) => setRest({ ...rest, methodId: e.target.value })}>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Payment date" error={errors.paidOn}>
            {(p) => <Input {...p} type="date" max={todayIso()} value={rest.paidOn} onChange={(e) => setRest({ ...rest, paidOn: e.target.value })} />}
          </Field>
          <Field label="For month" optional error={errors.forMonth}>
            {(p) => <Input {...p} type="month" value={rest.forMonth} onChange={(e) => setRest({ ...rest, forMonth: e.target.value })} />}
          </Field>
          <Field label="Reference number" optional error={errors.reference} hint="Telebirr or bank transaction number">
            {(p) => <Input {...p} maxLength={100} value={rest.reference} onChange={(e) => setRest({ ...rest, reference: e.target.value })} />}
          </Field>
          <Field label="Note" optional error={errors.notes}>
            {(p) => <Textarea {...p} rows={1} maxLength={500} value={rest.notes} onChange={(e) => setRest({ ...rest, notes: e.target.value })} className="h-11 min-h-11" />}
          </Field>
        </div>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </form>
    </Dialog>
  );
}
