'use client';

import { useMutation } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/form';
import { api, errorMessage } from '@/lib/api/client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => api.post('auth/forgot-password', { email: email.trim() }) });
  if (send.isSuccess) {
    return (
      <div role="status">
        <MailCheck className="size-10 text-jade" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Check your email</h1>
        <p className="mt-3 text-[16px] text-muted">If an account exists for {email.trim()}, we have sent a link to reset its password. The link expires in one hour.</p>
        <Link href="/login" className="mt-8 inline-block font-semibold text-jade">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <>
      <h1 className="text-[30px] font-extrabold">Reset your password</h1>
      <p className="mt-2 text-[16px] text-muted">Enter the email address of your account and we will send you a reset link.</p>
      <form
        className="mt-8 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <FormError message={send.error ? errorMessage(send.error) : null} />
        <Field label="Email address">{(p) => <Input {...p} type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Button type="submit" size="lg" className="w-full" loading={send.isPending}>
          Send reset link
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
