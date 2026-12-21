'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormError, Input, Radio, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { AboutFields, EducationFields, EmergencyFields, personalBody, personalValues } from '@/features/office/personal-fields';
import { offeredPlans, planTerms } from '@/features/office/plan';
import { birr } from '@/features/office/shared';
import type { MyStudent, Plan, PublicOffice } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';

/** My student record at the training center, or null when there is none yet. */
export const useMyTraining = (enabled = true) => useQuery({ queryKey: ['my-training'], queryFn: () => api.get<MyStudent | null>('me/student'), enabled });
export const usePublicOffice = () => useQuery({ queryKey: ['office'], queryFn: () => api.get<PublicOffice>('office'), staleTime: 5 * 60_000 });

export interface RequestValues {
  programId: string;
  plan: Plan | '';
  agreed: boolean;
}
export const emptyRequest: RequestValues = { programId: '', plan: '', agreed: false };
export const requestReady = (v: RequestValues) => Boolean(v.programId && v.plan && v.agreed);

/** Choice of program and payment plan, with the price of each plan. */
export function RequestFields({ value: v, onChange, programs, optional }: { value: RequestValues; onChange: (v: RequestValues) => void; programs: PublicOffice['programs']; optional?: boolean }) {
  const t = useTranslations('training');
  const program = programs.find((p) => p.id === v.programId);
  const names: Record<Plan, string> = { MONTHLY: t('planMonthly'), FULL: t('planFull'), INSTALLMENT: t('planInstallment') };
  return (
    <div className="space-y-5">
      <Field label={t('program')} optional={optional}>
        {(p) => (
          <Select
            {...p}
            value={v.programId}
            onChange={(e) => {
              const next = programs.find((x) => x.id === e.target.value);
              onChange({ ...v, programId: e.target.value, plan: next ? (offeredPlans(next)[0] ?? '') : '' });
            }}
          >
            <option value="">{optional ? t('notNow') : t('chooseProgram')}</option>
            {programs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {program && (
        <>
          {program.description && <p className="whitespace-pre-line text-[15px] text-muted">{program.description}</p>}
          <fieldset>
            <legend className="mb-3 text-[14px] font-semibold">{t('plan')}</legend>
            <div className="space-y-3">
              {offeredPlans(program).map((plan) => {
                const { totalMinor, count } = planTerms(program, plan);
                return (
                  <Radio
                    key={plan}
                    name="plan"
                    label={names[plan]}
                    description={totalMinor === 0 ? t('noFee') : count === 1 ? birr(totalMinor) : t('planText', { count, amount: birr(Math.floor(totalMinor / count)), total: birr(totalMinor) })}
                    checked={v.plan === plan}
                    onChange={() => onChange({ ...v, plan })}
                  />
                );
              })}
            </div>
            {program.registrationFeeMinor > 0 && <p className="mt-3 text-[14px] text-muted">{t('registrationFee', { amount: birr(program.registrationFeeMinor) })}</p>}
          </fieldset>
          <Checkbox label={t('agree')} checked={v.agreed} onChange={(e) => onChange({ ...v, agreed: e.target.checked })} />
        </>
      )}
    </div>
  );
}

/** Asks the office for a place in a program. The office approves it. */
export function JoinProgram({ student, programs }: { student: MyStudent; programs: PublicOffice['programs'] }) {
  const t = useTranslations('training');
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState(emptyRequest);
  const taken = new Set(student.registrations.filter((r) => ['PENDING', 'ACTIVE', 'ON_BREAK'].includes(r.status)).map((r) => r.program.id));
  const open = programs.filter((p) => !taken.has(p.id));
  const send = useMutation({
    mutationFn: () => api.post<MyStudent>('me/student/programs', v),
    onSuccess: (record) => {
      qc.setQueryData(['my-training'], record);
      setV(emptyRequest);
      toast.success(t('sent'));
    },
  });
  if (!open.length) return <p className="text-muted">{t('noneOpen')}</p>;
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (requestReady(v)) send.mutate();
      }}
    >
      <p className="text-muted">{t('joinLead')}</p>
      <RequestFields value={v} onChange={setV} programs={open} />
      <FormError message={send.error ? errorMessage(send.error) : null} />
      <Button type="submit" loading={send.isPending} disabled={!requestReady(v)}>
        {t('send')}
      </Button>
    </form>
  );
}

/** Contact, education and emergency details. Creates the student record when there is none. */
export function DetailsForm({ student, office }: { student: MyStudent | null; office: PublicOffice }) {
  const t = useTranslations('training');
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState(() => personalValues(student));
  const [branchId, setBranchId] = useState(student?.branch.id ?? '');
  const save = useMutation({
    mutationFn: () => api.put<MyStudent>('me/student', { ...personalBody(v), phone: v.phone || undefined, branchId: branchId || undefined }),
    onSuccess: (record) => {
      qc.setQueryData(['my-training'], record);
      toast.success(t('saved'));
    },
  });
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const fixed = Boolean(student && (student.registrations.length || student.payments.length));
  // A branch that closed for new students stays visible to those who belong to it.
  const branches = student && !office.branches.some((b) => b.id === student.branch.id) ? [student.branch, ...office.branches] : office.branches;
  const set = (change: Partial<typeof v>) => setV({ ...v, ...change });
  const section = (title: string, body: React.ReactNode) => (
    <section className="border-t border-line pt-6">
      <h3 className="mb-4 text-[16px] font-bold text-evergreen">{title}</h3>
      {body}
    </section>
  );
  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('phone')} error={errors.phone} hint={t('phoneHint')}>
          {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} />}
        </Field>
        <Field label={t('branch')} error={errors.branchId} hint={fixed ? t('branchFixed') : undefined}>
          {(p) => (
            <Select {...p} value={branchId} disabled={fixed} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">{t('chooseBranch')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {student && (
        <>
          <AboutFields values={v} onChange={set} errors={errors} />
          {section(t('education'), <EducationFields values={v} onChange={set} errors={errors} levels={office.levels} />)}
          {section(t('emergency'), <EmergencyFields values={v} onChange={set} errors={errors} />)}
        </>
      )}
      <FormError message={save.error && !Object.keys(errors).length ? errorMessage(save.error) : null} />
      <Button type="submit" loading={save.isPending}>
        {t('save')}
      </Button>
    </form>
  );
}
