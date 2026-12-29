'use client';

import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, MailCheck, MessageSquareText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/form';
import { CodeInput, ResendCode, resendAt, showPhone, usePhoneSignIn } from '@/features/auth/phone-code';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { PasswordInput } from '../password-input';

interface Accepted {
  channel: 'email' | 'sms';
  phone?: string;
  retryAfterSeconds?: number;
}

/** Password reset: an email address gets a link, a phone number gets a 6-digit SMS code. */
export default function ForgotPasswordPage() {
  const sms = usePhoneSignIn();
  const [login, setLogin] = useState('');
  const [sent, setSent] = useState<{ channel: 'email' } | { channel: 'sms'; phone: string; until: number } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const send = useMutation({
    mutationFn: () => api.post<Accepted>('auth/forgot-password', { login: login.trim() }),
    onSuccess: (r) => setSent(r.channel === 'sms' && r.phone ? { channel: 'sms', phone: r.phone, until: resendAt(r.retryAfterSeconds) } : { channel: 'email' }),
  });
  const reset = useMutation({ mutationFn: () => api.post('auth/reset-password/code', { phone: sent?.channel === 'sms' ? sent.phone : '', code, password }) });
  const fields = reset.error instanceof ApiError ? reset.error.fieldErrors : {};
  const mismatch = confirm.length > 0 && confirm !== password;

  if (reset.isSuccess) {
    return (
      <div role="status">
        <CheckCircle2 className="size-10 text-jade" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Password changed</h1>
        <p className="mt-3 text-[16px] text-muted">Sign in with your phone number and the new password. Other devices were signed out.</p>
        <Button asChild size="lg" className="mt-8">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  if (sent?.channel === 'email') {
    return (
      <div role="status">
        <MailCheck className="size-10 text-jade" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Check your email</h1>
        <p className="mt-3 text-[16px] text-muted">If an account exists for {login.trim()}, we have sent a link to reset its password. The link expires in one hour.</p>
        <Link href="/login" className="mt-8 inline-block font-semibold text-jade">
          Back to sign in
        </Link>
      </div>
    );
  }

  if (sent?.channel === 'sms') {
    return (
      <>
        <MessageSquareText className="size-10 text-jade" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Enter the code</h1>
        <p className="mt-2 text-[16px] text-muted">If an account uses {showPhone(sent.phone)}, we have texted it a 6-digit code. It expires in 10 minutes.</p>
        <form
          className="mt-8 space-y-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6 && password.length >= 10 && !mismatch) reset.mutate();
          }}
        >
          <FormError message={reset.error && !fields.code && !fields.password ? errorMessage(reset.error) : null} />
          <Field label="Code from the SMS" error={fields.code}>
            {(p) => <CodeInput {...p} autoFocus value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <Field label="New password" error={fields.password} hint="At least 10 characters.">
            {(p) => <PasswordInput {...p} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <Field label="Repeat the new password" error={mismatch ? 'The passwords do not match' : undefined}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={reset.isPending} disabled={code.length !== 6 || password.length < 10 || confirm !== password}>
            Set new password
          </Button>
          <ResendCode until={sent.until} pending={send.isPending} onResend={() => send.mutate()} />
        </form>
        <p className="mt-8 border-t border-line pt-6 text-center text-[15px]">
          <button type="button" onClick={() => setSent(null)} className="font-semibold text-jade">
            Use another number or email
          </button>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-[30px] font-extrabold">Reset your password</h1>
      <p className="mt-2 text-[16px] text-muted">
        {sms.available ? 'Enter the phone number or email of your account. We will text you a code or email you a link.' : 'Enter the email address of your account and we will send you a reset link.'}
      </p>
      <form
        className="mt-8 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <FormError message={send.error ? errorMessage(send.error) : null} />
        <Field label={sms.available ? 'Phone number or email' : 'Email address'}>
          {(p) => (
            <Input
              {...p}
              type={sms.available ? 'text' : 'email'}
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={sms.available ? '0911 223 344 or name@gmail.com' : undefined}
              autoFocus
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={send.isPending}>
          {login.includes('@') || !sms.available ? 'Send reset link' : 'Send code'}
        </Button>
      </form>
      <p className="mt-8 border-t border-line pt-6 text-center text-[15px]">
        <Link href="/login" className="font-semibold text-jade">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
