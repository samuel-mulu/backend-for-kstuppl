'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { planTerms, planText } from './plan';
import { BirrField, birr, birrInput, parseBirr, todayIso, useOfficeOptions } from './shared';
import { PLAN_LABEL, type Plan, type ProgramOption, type Registration } from './types';

export interface ProgramValues {
  programId: string;
  plan: Plan;
  startDate: string;
  /** Empty: the price of the program. */
  fee: string;
  installments: string;
  activate: boolean;
}
export const emptyProgram = (): ProgramValues => ({ programId: '', plan: 'MONTHLY', startDate: todayIso(), fee: '', installments: '', activate: true });

const count = (text: string) => (/^\d{1,2}$/.test(text) && Number(text) > 0 ? Number(text) : undefined);

export function programBody(v: ProgramValues, program: ProgramOption) {
  const terms = planTerms(program, v.plan, count(v.installments));
  const fee = v.fee.trim() ? parseBirr(v.fee) : null;
  return { programId: v.programId, plan: v.plan, startDate: v.startDate || undefined, totalFeeMinor: fee ?? (terms.offered ? undefined : null), installmentCount: v.plan === 'FULL' ? 1 : terms.count, activate: v.activate };
}

/** Program, payment plan and fee. Shows what the student will pay before saving. */
export function ProgramFields({ value: v, onChange, errors, optional }: { value: ProgramValues; onChange: (v: ProgramValues) => void; errors: Record<string, string | undefined>; optional?: boolean }) {
  const { data } = useOfficeOptions();
  const program = data?.programs.find((p) => p.id === v.programId);
  const terms = program ? planTerms(program, v.plan, count(v.installments)) : null;
  const feeText = v.fee.trim();
  const fee = feeText ? parseBirr(feeText) : null;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Program" optional={optional} error={errors.programId}>
          {(p) => (
            <Select
              {...p}
              value={v.programId}
              onChange={(e) => {
                const next = data?.programs.find((x) => x.id === e.target.value);
                const plan = next && !planTerms(next, v.plan).offered ? ((['MONTHLY', 'FULL'] as const).find((x) => planTerms(next, x).offered) ?? v.plan) : v.plan;
                onChange({ ...v, programId: e.target.value, plan, fee: '', installments: '' });
              }}
            >
              <option value="">{optional ? 'Add later' : 'Choose a program'}</option>
              {data?.programs
                .filter((x) => x.isActive)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {program && (
          <>
            <Field label="Payment plan" error={errors.plan}>
              {(p) => (
                <Select {...p} value={v.plan} onChange={(e) => onChange({ ...v, plan: e.target.value as Plan, fee: '', installments: '' })}>
                  {(Object.keys(PLAN_LABEL) as Plan[]).map((x) => (
                    <option key={x} value={x}>
                      {PLAN_LABEL[x]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Start date" error={errors.startDate} hint="The first payment is due on this day.">
              {(p) => <Input {...p} type="date" value={v.startDate} onChange={(e) => onChange({ ...v, startDate: e.target.value })} />}
            </Field>
            {v.plan !== 'FULL' && (
              <Field label="Number of payments" optional error={errors.installmentCount}>
                {(p) => <Input {...p} type="number" min={1} max={60} placeholder={String(planTerms(program, v.plan).count)} value={v.installments} onChange={(e) => onChange({ ...v, installments: e.target.value })} />}
              </Field>
            )}
            <BirrField label="Agreed fee" optional hint="Leave empty to use the program price." error={feeText && fee === null ? 'Enter an amount such as 2500' : errors.totalFeeMinor} value={v.fee} onChange={(text) => onChange({ ...v, fee: text })} />
          </>
        )}
      </div>
      {program && terms && (
        <>
          <p className="border-l-4 border-jade bg-jade-50 px-4 py-3 text-[14px] text-ink">
            {fee !== null ? planText(fee, terms.count) : terms.offered ? planText(terms.totalMinor, terms.count) : 'This program has no price for this plan. Enter the agreed fee, or it is saved as “fee not set”.'}
            {program.registrationFeeMinor > 0 && ` Registration fee: ${birr(program.registrationFeeMinor)}, paid separately.`}
          </p>
          <Checkbox label="Start now" description="Leave this off to keep the student pending until the first payment." checked={v.activate} onChange={(e) => onChange({ ...v, activate: e.target.checked })} />
        </>
      )}
    </div>
  );
}

const useRefreshStudent = () => {
  const qc = useQueryClient();
  return () => {
    for (const key of ['students', 'student', 'student-due', 'student-history', 'programs']) void qc.invalidateQueries({ queryKey: [key] });
  };
};

export function AddProgramDialog({ studentId, name, onClose }: { studentId: string; name: string; onClose: () => void }) {
  const { data } = useOfficeOptions();
  const refresh = useRefreshStudent();
  const toast = useToast();
  const [v, setV] = useState(emptyProgram);
  const program = data?.programs.find((p) => p.id === v.programId);
  const save = useMutation({
    mutationFn: () => api.post(`admin/students/${studentId}/programs`, programBody(v, program!)),
    onSuccess: () => {
      refresh();
      toast.success('Program added');
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title="Add a program"
      description={name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!program || Boolean(v.fee.trim() && parseBirr(v.fee) === null)} onClick={() => save.mutate()}>
            Add program
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ProgramFields value={v} onChange={setV} errors={save.error instanceof ApiError ? save.error.fieldErrors : {}} />
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </div>
    </Dialog>
  );
}

/** Changes fee, plan and start date of an existing registration. */
export function TermsDialog({ registration: r, onClose }: { registration: Registration; onClose: () => void }) {
  const refresh = useRefreshStudent();
  const toast = useToast();
  const [v, setV] = useState({ plan: r.plan, fee: r.totalFeeMinor === null ? '' : birrInput(r.totalFeeMinor), installments: String(r.installmentCount), startDate: r.startDate });
  const fee = v.fee.trim() ? parseBirr(v.fee) : null;
  const save = useMutation({
    mutationFn: () => api.patch(`admin/registrations/${r.id}`, { plan: v.plan, totalFeeMinor: fee, installmentCount: v.plan === 'FULL' ? 1 : count(v.installments), startDate: v.startDate }),
    onSuccess: () => {
      refresh();
      toast.success('Fee and plan updated');
      onClose();
    },
  });
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title="Fee and payment plan"
      description={r.program.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={Boolean(v.fee.trim() && fee === null) || !v.startDate || (v.plan !== 'FULL' && !count(v.installments))} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <BirrField label="Agreed fee" hint={r.paidMinor ? `${birr(r.paidMinor)} is already paid. Leave empty if the fee is not agreed yet.` : 'Leave empty if the fee is not agreed yet.'} error={v.fee.trim() && fee === null ? 'Enter an amount such as 2500' : errors.totalFeeMinor} value={v.fee} onChange={(text) => setV({ ...v, fee: text })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Payment plan" error={errors.plan}>
            {(p) => (
              <Select {...p} value={v.plan} onChange={(e) => setV({ ...v, plan: e.target.value as Plan })}>
                {(Object.keys(PLAN_LABEL) as Plan[]).map((x) => (
                  <option key={x} value={x}>
                    {PLAN_LABEL[x]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {v.plan !== 'FULL' && (
            <Field label="Number of payments" error={errors.installmentCount}>
              {(p) => <Input {...p} type="number" min={1} max={60} value={v.installments} onChange={(e) => setV({ ...v, installments: e.target.value })} />}
            </Field>
          )}
          <Field label="Start date" error={errors.startDate}>
            {(p) => <Input {...p} type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} />}
          </Field>
        </div>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </div>
    </Dialog>
  );
}

export function ProgressDialog({ registration: r, onClose }: { registration: Registration; onClose: () => void }) {
  const refresh = useRefreshStudent();
  const toast = useToast();
  const [percent, setPercent] = useState(r.progressPercent);
  const [note, setNote] = useState(r.progressNote ?? '');
  const save = useMutation({
    mutationFn: () => api.put(`admin/registrations/${r.id}/progress`, { progressPercent: r.automaticProgress ? undefined : percent, progressNote: note }),
    onSuccess: () => {
      refresh();
      toast.success('Progress saved');
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title="Progress"
      description={r.program.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save progress
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label={`Progress: ${percent}%`} hint={r.automaticProgress ? 'This program follows the online course, which reports progress by itself.' : undefined}>
          {(p) => <input {...p} type="range" min={0} max={100} step={5} disabled={r.automaticProgress} value={percent} onChange={(e) => setPercent(Number(e.target.value))} className="w-full accent-jade disabled:opacity-50" />}
        </Field>
        <Field label="Note for staff" optional>
          {(p) => <Textarea {...p} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: finished HTML, started CSS" />}
        </Field>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </div>
    </Dialog>
  );
}
