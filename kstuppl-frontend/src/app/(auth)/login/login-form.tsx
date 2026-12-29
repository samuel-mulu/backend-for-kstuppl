'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/form';
import { api, errorMessage } from '@/lib/api/client';
import type { Me } from '@/lib/api/types';
import { homeFor, safeNext, useAcceptSession } from '@/lib/auth/use-session';
import { PasswordInput } from '../password-input';

/** One box for a phone number (09…, +251…) or an email address; the server tells them apart. */
const schema = z.object({
  login: z
    .string()
    .trim()
    .refine((v) => (v.includes('@') ? z.string().email().safeParse(v).success : /^\+?\d{9,15}$/.test(v.replace(/[\s()\-.]/g, ''))), 'Enter your phone number or email address'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

export function LoginForm() {
  const t = useTranslations('auth');
  const router = useRouter();
  const params = useSearchParams();
  const accept = useAcceptSession();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { login: '', password: '' } });
  const login = useMutation({
    mutationFn: (v: Values) => api.post<{ user: Me }>('auth/login', v),
    onSuccess: ({ user }) => {
      accept(user);
      router.replace(safeNext(params.get('next')) ?? homeFor(user));
      router.refresh();
    },
  });
  const { errors } = form.formState;
  return (
    <>
      <h1 className="text-[30px] font-extrabold">{t('signInTitle')}</h1>
      <p className="mt-2 text-[16px] text-muted">{t('signInLead')}</p>
      <form onSubmit={form.handleSubmit((v) => login.mutate(v))} className="mt-8 space-y-5" noValidate>
        <FormError message={login.error ? errorMessage(login.error) : null} />
        <Field label={t('loginName')} error={errors.login?.message}>
          {(p) => <Input {...p} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="0911 223 344 or name@gmail.com" autoFocus {...form.register('login')} />}
        </Field>
        <Field label={t('password')} error={errors.password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="current-password" {...form.register('password')} />}
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-[14px] font-semibold text-jade">
            {t('forgot')}
          </Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={login.isPending}>
          {t('signIn')}
        </Button>
      </form>
      <p className="mt-8 border-t border-line pt-6 text-center text-[15px] text-muted">
        {t('noAccount')}{' '}
        <Link href={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`} className="font-semibold text-jade">
          {t('create')}
        </Link>
      </p>
    </>
  );
}
