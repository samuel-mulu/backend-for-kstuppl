'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, FormError } from '@/components/ui/form';
import { api, errorMessage } from '@/lib/api/client';
import type { Me } from '@/lib/api/types';
import { homeFor, useAcceptSession } from '@/lib/auth/use-session';
import { PasswordInput, passwordRule } from './password-input';

const schema = z
  .object({ password: passwordRule(z), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords do not match' });
type Values = z.infer<typeof schema>;

/** Shared by password reset and invitation acceptance (both set a password from an emailed token). */
export function SetPasswordForm({ mode }: { mode: 'reset' | 'invite' }) {
  const params = useSearchParams();
  const router = useRouter();
  const accept = useAcceptSession();
  const token = params.get('token') ?? '';
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });
  const submit = useMutation({
    mutationFn: async ({ password }: Values) => {
      if (mode === 'invite') return api.post<{ user: Me }>('auth/accept-invite', { token, password });
      await api.post('auth/reset-password', { token, password });
      return null;
    },
    onSuccess: (result) => {
      if (result?.user) {
        accept(result.user);
        router.replace(homeFor(result.user));
        router.refresh();
      }
    },
  });
  const { errors } = form.formState;

  if (!token) {
    return (
      <>
        <h1 className="text-[28px] font-extrabold">This link is incomplete</h1>
        <p className="mt-3 text-muted">Open the link from your email again, or {mode === 'reset' ? 'request a new reset link' : 'ask the administrator for a new invitation'}.</p>
        {mode === 'reset' && (
          <Link href="/forgot-password" className="mt-6 inline-block font-semibold text-jade">
            Request a new link
          </Link>
        )}
      </>
    );
  }
  if (submit.isSuccess && mode === 'reset') {
    return (
      <div role="status">
        <CheckCircle2 className="size-10 text-success" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Password changed</h1>
        <p className="mt-3 text-muted">For your security, all devices were signed out. Sign in with your new password.</p>
        <Button asChild className="mt-6">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }
  return (
    <>
      <h1 className="text-[30px] font-extrabold">{mode === 'reset' ? 'Choose a new password' : 'Activate your account'}</h1>
      <p className="mt-2 text-[16px] text-muted">{mode === 'reset' ? 'Your new password replaces the old one on every device.' : 'You were invited to PERFECT KSTUPPL. Set a password to finish creating your account.'}</p>
      <form onSubmit={form.handleSubmit((v) => submit.mutate(v))} className="mt-8 space-y-5" noValidate>
        <FormError message={submit.error ? errorMessage(submit.error) : null} />
        <Field label="New password" error={errors.password?.message} hint="At least 10 characters.">
          {(p) => <PasswordInput {...p} autoComplete="new-password" autoFocus {...form.register('password')} />}
        </Field>
        <Field label="Repeat the password" error={errors.confirm?.message}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...form.register('confirm')} />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={submit.isPending}>
          {mode === 'reset' ? 'Change password' : 'Activate account'}
        </Button>
      </form>
    </>
  );
}
