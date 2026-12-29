'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageSquareText } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/form';
import { CodeInput, ResendCode, resendAt, showPhone, usePhoneSignIn } from '@/features/auth/phone-code';
import type { PublicOffice } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { Me } from '@/lib/api/types';
import { safeNext, useAcceptSession } from '@/lib/auth/use-session';
import { PasswordInput, passwordRule } from '../password-input';

const digits = (v: string) => v.replace(/[\s()\-.]/g, '');
const schema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(100),
  email: z.string().trim().email('Enter a valid email address').or(z.literal('')),
  phone: z.string().refine((v) => /^(\+?\d{1,3}|0)?\d{9,12}$/.test(digits(v)), 'Enter a phone number, for example 0911 223 344'),
  branchId: z.string().min(1, 'Choose a branch'),
  password: passwordRule(z),
  ageConfirmed: z.boolean().refine((v) => v, 'You must confirm that you are 18 or older'),
  terms: z.boolean().refine((v) => v, 'You must accept the terms to continue'),
});
type Values = z.infer<typeof schema>;
interface CodeSent {
  sentTo: string;
  retryAfterSeconds: number;
}

/**
 * Sign-up. When the server can text, the phone number is proven with a 6-digit SMS code and email is
 * optional; otherwise the email address is required and confirmed by link.
 */
export function RegisterForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const accept = useAcceptSession();
  const sms = usePhoneSignIn();
  const [sent, setSent] = useState<{ to: string; until: number } | null>(null);
  const [code, setCode] = useState('');
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', phone: '', branchId: '', password: '', ageConfirmed: false, terms: false } });
  const office = useQuery({ queryKey: ['office'], queryFn: () => api.get<PublicOffice>('office'), staleTime: 5 * 60_000 });

  /** Puts the server's field messages next to the fields and returns to them if needed. */
  const showFieldErrors = (err: unknown) => {
    if (!(err instanceof ApiError)) return;
    const fields = Object.entries(err.fieldErrors).filter(([field]) => field in form.getValues());
    for (const [field, message] of fields) form.setError(field as keyof Values, { message });
    if (fields.length) setSent(null);
  };
  const askCode = useMutation({
    mutationFn: (v: Values) => api.post<CodeSent>('auth/register/code', { phone: v.phone, email: v.email.trim() || undefined }),
    onSuccess: (r) => {
      setCode('');
      setSent({ to: r.sentTo, until: resendAt(r.retryAfterSeconds) });
    },
    onError: showFieldErrors,
  });
  const register = useMutation({
    mutationFn: ({ name, email, phone, branchId, password }: Values) =>
      api.post<{ user: Me }>('auth/register', { name, email: email.trim() || undefined, phone, branchId, password, ageConfirmed: true, ...(sent ? { code } : {}) }),
    onSuccess: ({ user }) => {
      accept(user);
      const next = safeNext(params.get('next'));
      router.replace(`/onboarding${next ? `?next=${encodeURIComponent(next)}` : ''}`);
      router.refresh();
    },
    onError: showFieldErrors,
  });
  const submitDetails = form.handleSubmit((v) => {
    if (!sms.available) {
      if (!v.email.trim()) return form.setError('email', { message: 'Enter your email address' });
      return register.mutate(v);
    }
    askCode.mutate(v);
  });
  const { errors } = form.formState;
  const codeError = register.error instanceof ApiError ? register.error.fieldErrors.code : undefined;
  const failed = askCode.error ?? register.error;
  const fieldOnly = failed instanceof ApiError && Object.keys(failed.fieldErrors).length > 0;

  if (sent) {
    return (
      <>
        <MessageSquareText className="size-10 text-jade" aria-hidden />
        <h1 className="mt-4 text-[30px] font-extrabold">{t('codeTitle')}</h1>
        <p className="mt-2 text-[16px] text-muted">{t('codeLead', { phone: showPhone(sent.to) })}</p>
        <form
          className="mt-8 space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) register.mutate(form.getValues());
          }}
        >
          <FormError message={register.error && !codeError ? errorMessage(register.error) : null} />
          <Field label={t('code')} error={codeError}>
            {(p) => <CodeInput {...p} autoFocus value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={register.isPending} disabled={code.length !== 6}>
            {t('createAccount')}
          </Button>
          <ResendCode until={sent.until} pending={askCode.isPending} onResend={() => askCode.mutate(form.getValues())} />
          {askCode.error ? <p className="text-[13px] font-medium text-danger">{errorMessage(askCode.error)}</p> : null}
        </form>
        <p className="mt-8 border-t border-line pt-6 text-center text-[15px]">
          <button type="button" onClick={() => setSent(null)} className="font-semibold text-jade">
            {t('changeNumber')}
          </button>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-[30px] font-extrabold">{t('registerTitle')}</h1>
      <p className="mt-2 text-[16px] text-muted">{t('registerLead')}</p>
      <form onSubmit={submitDetails} className="mt-8 space-y-5" noValidate>
        <FormError message={failed && !fieldOnly ? errorMessage(failed) : null} />
        <Field label={t('name')} error={errors.name?.message}>
          {(p) => <Input {...p} autoComplete="name" autoFocus {...form.register('name')} />}
        </Field>
        <Field label={t('phone')} error={errors.phone?.message} hint={sms.available ? t('phoneCodeHint') : t('phoneHint')}>
          {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" placeholder="0911 223 344" {...form.register('phone')} />}
        </Field>
        <Field label={t('email')} optional={sms.available} error={errors.email?.message} hint={sms.available ? t('emailOptionalHint') : 'We will send a confirmation link to this address.'}>
          {(p) => <Input {...p} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Field label={t('branch')} error={errors.branchId?.message ?? (office.error ? errorMessage(office.error) : undefined)}>
          {(p) => (
            <Select {...p} {...form.register('branchId')}>
              <option value="">{t('chooseBranch')}</option>
              {office.data?.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('password')} error={errors.password?.message} hint="At least 10 characters. A short phrase is easier to remember.">
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...form.register('password')} />}
        </Field>
        <div className="space-y-3">
          <Checkbox label="I am 18 years of age or older" description="Parents, guardians and teachers can use early-learning courses with children." {...form.register('ageConfirmed')} />
          {errors.ageConfirmed && <p className="text-[13px] font-medium text-danger">{errors.ageConfirmed.message}</p>}
          <Checkbox
            label={
              <>
                I accept the{' '}
                <Link href="/terms" target="_blank" className="font-semibold text-jade">
                  terms of use
                </Link>{' '}
                and have read the{' '}
                <Link href="/privacy" target="_blank" className="font-semibold text-jade">
                  privacy notice
                </Link>
              </>
            }
            {...form.register('terms')}
          />
          {errors.terms && <p className="text-[13px] font-medium text-danger">{errors.terms.message}</p>}
        </div>
        <Button type="submit" size="lg" className="w-full" loading={askCode.isPending || register.isPending} disabled={sms.loading}>
          {sms.available ? t('sendCode') : t('createAccount')}
        </Button>
      </form>
      <p className="mt-8 border-t border-line pt-6 text-center text-[15px] text-muted">
        {t('haveAccount')}{' '}
        <Link href="/login" className="font-semibold text-jade">
          {t('signIn')}
        </Link>
      </p>
    </>
  );
}
