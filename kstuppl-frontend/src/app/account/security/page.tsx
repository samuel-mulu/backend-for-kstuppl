'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, Smartphone } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PasswordInput, passwordRule } from '@/app/(auth)/password-input';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Field, FormError } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { ContactCard } from '@/features/auth/contact-card';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { relativeTime } from '@/lib/utils/format';

const schema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: passwordRule(z), confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'The passwords do not match' });
type Values = z.infer<typeof schema>;

interface SessionRow {
  id: string;
  lastActiveAt: string;
  userAgent: string | null;
  ipAddress: string | null;
  current: boolean;
}

function describeAgent(ua: string | null) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${os ? ` on ${os}` : ''}`;
}

export default function SecurityPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const change = useMutation({
    mutationFn: (v: Values) => api.post('auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }),
    onSuccess: () => {
      form.reset();
      void qc.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('Password changed', 'Other devices were signed out.');
    },
  });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<SessionRow[]>('auth/sessions'), staleTime: 0 });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`auth/sessions/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('Device signed out');
    },
    onError: (e) => toast.error('Could not sign out the device', errorMessage(e)),
  });
  const { errors } = form.formState;
  const { data: me } = useMe();

  return (
    <>
      <PageHeader eyebrow="Account" title="Sign-in and security" />
      <div className="grid gap-6 lg:grid-cols-2">
        {me && (
          <div className="lg:col-span-2">
            <ContactCard me={me} />
          </div>
        )}
        <Card>
          <CardHeader title="Change password" description="Changing your password signs out every other device." />
          <form onSubmit={form.handleSubmit((v) => change.mutate(v))} className="space-y-5 p-5" noValidate>
            <FormError message={change.error ? errorMessage(change.error) : null} />
            <Field label="Current password" error={errors.currentPassword?.message}>
              {(p) => <PasswordInput {...p} autoComplete="current-password" {...form.register('currentPassword')} />}
            </Field>
            <Field label="New password" error={errors.newPassword?.message} hint="At least 10 characters.">
              {(p) => <PasswordInput {...p} autoComplete="new-password" {...form.register('newPassword')} />}
            </Field>
            <Field label="Repeat the new password" error={errors.confirm?.message}>
              {(p) => <PasswordInput {...p} autoComplete="new-password" {...form.register('confirm')} />}
            </Field>
            <Button type="submit" loading={change.isPending}>
              Change password
            </Button>
          </form>
        </Card>
        <Card>
          <CardHeader title="Signed-in devices" description="Sign out any device you do not recognise, then change your password." />
          {sessions.isLoading ? (
            <LoadingBlock rows={2} className="p-5" />
          ) : (
            <ul className="divide-y divide-line">
              {sessions.data?.map((s) => {
                const mobile = /Android|iPhone|iPad|Mobile/.test(s.userAgent ?? '');
                const Icon = mobile ? Smartphone : Monitor;
                return (
                  <li key={s.id} className="flex items-center gap-4 px-5 py-4">
                    <Icon className="size-5 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold">
                        {describeAgent(s.userAgent)} {s.current && <Badge tone="jade">This device</Badge>}
                      </p>
                      <p className="text-[13px] text-muted">
                        Active {relativeTime(s.lastActiveAt)}
                        {s.ipAddress ? ` · ${s.ipAddress}` : ''}
                      </p>
                    </div>
                    {!s.current && (
                      <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>
                        Sign out
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
