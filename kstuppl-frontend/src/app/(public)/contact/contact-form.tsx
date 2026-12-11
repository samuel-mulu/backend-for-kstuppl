'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';

const TOPICS = ['General', 'Learning support', 'Teaching', 'Payments', 'Partnerships', 'Privacy'] as const;
const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(100),
  email: z.string().trim().email('Enter a valid email address'),
  topic: z.enum(TOPICS),
  message: z.string().trim().min(20, 'Please write at least 20 characters').max(5000),
});
type Values = z.infer<typeof schema>;

export function ContactForm() {
  const { data: me } = useMe();
  const form = useForm<Values>({ resolver: zodResolver(schema), values: { name: me?.name ?? '', email: me?.email ?? '', topic: 'General', message: '' }, resetOptions: { keepDirtyValues: true } });
  const send = useMutation({ mutationFn: (v: Values) => api.post('contact', v) });
  const { errors } = form.formState;

  if (send.isSuccess) {
    return (
      <div className="py-6 text-center" role="status">
        <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
        <h2 className="mt-4 text-[22px] font-bold">Message sent</h2>
        <p className="mt-2 text-muted">Thank you. We will reply to the email address you provided.</p>
      </div>
    );
  }
  return (
    <form onSubmit={form.handleSubmit((v) => send.mutate(v))} className="space-y-5" noValidate>
      <h2 className="text-[20px] font-bold">Send a message</h2>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name" error={errors.name?.message}>
          {(p) => <Input {...p} autoComplete="name" {...form.register('name')} />}
        </Field>
        <Field label="Email address" error={errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
      </div>
      <Field label="Topic" error={errors.topic?.message}>
        {(p) => (
          <Select {...p} {...form.register('topic')}>
            {TOPICS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Message" error={errors.message?.message}>
        {(p) => <Textarea {...p} rows={6} {...form.register('message')} />}
      </Field>
      <FormError message={send.error ? errorMessage(send.error) : null} />
      <Button type="submit" loading={send.isPending}>
        Send message
      </Button>
    </form>
  );
}
