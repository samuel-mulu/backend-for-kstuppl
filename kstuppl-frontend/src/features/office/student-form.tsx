'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { LoginResultNotice } from './login-result';
import { AboutFields, EducationFields, EmergencyFields, personalBody, personalValues } from './personal-fields';
import { emptyProgram, ProgramFields, programBody } from './program-form';
import { useOfficeOptions } from './shared';
import type { LoginResult, StudentDetail } from './types';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <legend className="float-left mb-4 w-full font-heading text-[15px] font-bold text-evergreen">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

/** Registers a student, or edits one when `student` is given. */
export function StudentFormDialog({ student, onClose, onOpenStudent }: { student?: StudentDetail; onClose: () => void; onOpenStudent?: (id: string) => void }) {
  const { data: me } = useMe();
  const { data: options } = useOfficeOptions();
  const qc = useQueryClient();
  const toast = useToast();
  const [base, setBase] = useState({ fullName: student?.fullName ?? '', email: student?.email ?? '', branchId: student?.branchId ?? me?.staffBranch?.id ?? '', nationalId: student?.nationalId ?? '', notes: student?.notes ?? '' });
  const [personal, setPersonal] = useState(() => personalValues(student));
  const [program, setProgram] = useState(emptyProgram);
  const [agreed, setAgreed] = useState(false);
  const [createLogin, setCreateLogin] = useState(false);
  const [saved, setSaved] = useState<{ id: string; studentNo: string; login: LoginResult | null } | null>(null);

  const chosen = options?.programs.find((p) => p.id === program.programId);
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...base, ...personalBody(personal) };
      if (student) return { id: (await api.patch<StudentDetail>(`admin/students/${student.id}`, body)).id, studentNo: student.studentNo, login: null };
      return api.post<{ id: string; studentNo: string; login: LoginResult | null }>('admin/students', { ...body, agreed, createLogin, program: chosen ? programBody(program, chosen) : undefined });
    },
    onSuccess: (r) => {
      for (const key of ['students', 'student', 'student-due']) void qc.invalidateQueries({ queryKey: [key] });
      if (student) {
        toast.success('Student updated');
        onClose();
      } else setSaved(r);
    },
  });
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const setP = (change: Partial<typeof personal>) => setPersonal((v) => ({ ...v, ...change }));
  const branches = options?.branches.filter((b) => (b.isActive || b.id === student?.branchId) && (!me?.staffBranch || b.id === me.staffBranch.id)) ?? [];
  const levels = options?.levels.filter((l) => l.isActive || l.id === student?.educationLevelId) ?? [];

  if (saved) {
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title={`${base.fullName} is registered`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            {onOpenStudent && <Button onClick={() => onOpenStudent(saved.id)}>Open student</Button>}
          </>
        }
      >
        <div className="space-y-4">
          <div className="border border-line bg-paper px-5 py-4">
            <p className="text-[13px] font-semibold text-muted">Student ID</p>
            <p className="mt-1 font-heading text-[24px] font-bold tabular-nums text-evergreen">{saved.studentNo}</p>
          </div>
          {saved.login && <LoginResultNotice result={saved.login} name={base.fullName} />}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="xl"
      title={student ? `Edit ${student.fullName}` : 'Register a student'}
      description={student ? student.studentNo : 'The student ID is created when you save. Only the name, phone and branch are required.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" loading={save.isPending} disabled={base.fullName.trim().length < 2 || !personal.phone.trim() || !base.branchId}>
            {student ? 'Save changes' : 'Register student'}
          </Button>
        </>
      }
    >
      <form
        id="student-form"
        className="space-y-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Section title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" error={errors.fullName}>
              {(p) => <Input {...p} maxLength={120} autoFocus={!student} value={base.fullName} onChange={(e) => setBase({ ...base, fullName: e.target.value })} />}
            </Field>
            <Field label="Branch" error={errors.branchId}>
              {(p) => (
                <Select {...p} value={base.branchId} disabled={Boolean(me?.staffBranch)} onChange={(e) => setBase({ ...base, branchId: e.target.value })}>
                  <option value="">Choose a branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Phone" error={errors.phone} hint="SMS messages go to this number.">
              {(p) => <Input {...p} type="tel" inputMode="tel" placeholder="0911 223 344" value={personal.phone} onChange={(e) => setP({ phone: e.target.value })} />}
            </Field>
            <Field label="Email" optional error={errors.email} hint={createLogin ? 'Without email, the student signs in with the phone number.' : undefined}>
              {(p) => <Input {...p} type="email" disabled={student?.account?.ready} value={base.email} onChange={(e) => setBase({ ...base, email: e.target.value })} />}
            </Field>
          </div>
        </Section>
        <Section title="Personal details">
          <AboutFields values={personal} onChange={setP} errors={errors} />
          <Field label="National ID or passport number" optional error={errors.nationalId} className="mt-4 sm:w-1/2 sm:pr-2">
            {(p) => <Input {...p} maxLength={60} value={base.nationalId} onChange={(e) => setBase({ ...base, nationalId: e.target.value })} />}
          </Field>
        </Section>
        <Section title="Emergency contact">
          <EmergencyFields values={personal} onChange={setP} errors={errors} />
        </Section>
        <Section title="Education and experience">
          <EducationFields values={personal} onChange={setP} errors={errors} levels={levels} />
        </Section>
        {!student && (
          <Section title="Program">
            <ProgramFields value={program} onChange={setProgram} errors={Object.fromEntries(Object.entries(errors).map(([k, v]) => [k.replace(/^program\./, ''), v]))} optional />
          </Section>
        )}
        <Section title="Office">
          <Field label="Notes" optional error={errors.notes} hint="Only staff can read this.">
            {(p) => <Textarea {...p} rows={2} maxLength={2000} value={base.notes} onChange={(e) => setBase({ ...base, notes: e.target.value })} />}
          </Field>
          {!student && (
            <div className="mt-4 space-y-3">
              <Checkbox label="The student accepted the training agreement" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <Checkbox label="Create an online account" description="Sends a link to choose a password by email and SMS. Needs a date of birth, and an email or an Ethiopian mobile number." checked={createLogin} onChange={(e) => setCreateLogin(e.target.checked)} />
            </div>
          )}
        </Section>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </form>
    </Dialog>
  );
}
