'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PasswordInput } from '@/app/(auth)/password-input';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader } from '@/components/ui/display';
import { Field, FormError, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { Me } from '@/lib/api/types';
import { CodeInput, ResendCode, resendAt, showPhone, usePhoneSignIn } from './phone-code';

/** The phone number and email the account signs in with, and the forms to add or change them. */
export function ContactCard({ me }: { me: Me }) {
  const sms = usePhoneSignIn();
  const [open, setOpen] = useState<'phone' | 'email' | null>(null);
  return (
    <Card>
      <CardHeader title="Phone and email" description="You can sign in with either one. Password resets go to them too." />
      <div className="divide-y divide-line">
        <Row
          label="Phone number"
          value={me.phone ? showPhone(me.phone) : 'Not added'}
          badge={me.phone ? (me.phoneVerified ? <Badge tone="success">Confirmed</Badge> : <Badge tone="warning">Not confirmed</Badge>) : null}
          action={sms.available && open !== 'phone' ? { label: me.phone ? 'Change' : 'Add phone', onClick: () => setOpen('phone') } : null}
        >
          {open === 'phone' && <PhoneForm onDone={() => setOpen(null)} />}
        </Row>
        <Row
          label="Email address"
          value={me.email ?? 'Not added'}
          badge={me.email ? (me.emailVerified ? <Badge tone="success">Confirmed</Badge> : <Badge tone="warning">Not confirmed</Badge>) : null}
          action={!me.emailVerified && open !== 'email' ? { label: me.email ? 'Change' : 'Add email', onClick: () => setOpen('email') } : null}
        >
          {me.email && !me.emailVerified && open !== 'email' && <ResendLink />}
          {open === 'email' && <EmailForm current={me.email} onDone={() => setOpen(null)} />}
        </Row>
      </div>
    </Card>
  );
}

function Row({ label, value, badge, action, children }: { label: string; value: string; badge: React.ReactNode; action: { label: string; onClick: () => void } | null; children?: React.ReactNode }) {
  return (
    <div className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-muted">{label}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[16px] font-semibold">
            {value} {badge}
          </p>
        </div>
        {action && (
          <Button variant="secondary" size="sm" onClick={action.onClick}>
            {action.label}
          </Button>
        )}
      </div>
      {children}
    </div>
  );
}

function ResendLink() {
  const toast = useToast();
  const resend = useMutation({
    mutationFn: () => api.post('auth/verify-email/resend'),
    onSuccess: () => toast.success('Link sent', 'Open the link in the email to confirm the address.'),
    onError: (e) => toast.error('The link was not sent', errorMessage(e)),
  });
  return (
    <Button variant="link" size="sm" className="mt-2" loading={resend.isPending} onClick={() => resend.mutate()}>
      Send the confirmation link again
    </Button>
  );
}

function useSaveMe() {
  const qc = useQueryClient();
  return (me: Me) => qc.setQueryData<Me | null>(['me'], (m) => (m ? { ...m, ...me } : m));
}

/** New phone: password first (so a borrowed session cannot add a number), then the SMS code. */
function PhoneForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const saveMe = useSaveMe();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<{ to: string; until: number } | null>(null);
  const ask = useMutation({
    mutationFn: () => api.post<{ sentTo: string; retryAfterSeconds: number }>('auth/phone/code', { phone, password }),
    onSuccess: (r) => setSent({ to: r.sentTo, until: resendAt(r.retryAfterSeconds) }),
  });
  const confirm = useMutation({
    mutationFn: () => api.post<Me>('auth/phone', { phone: sent!.to, code }),
    onSuccess: (me) => {
      saveMe(me);
      toast.success('Phone number saved', 'You can now sign in with it.');
      onDone();
    },
  });
  const askFields = ask.error instanceof ApiError ? ask.error.fieldErrors : {};
  const codeError = confirm.error instanceof ApiError ? confirm.error.fieldErrors.code : undefined;

  if (sent) {
    return (
      <form
        className="mt-4 max-w-sm space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === 6) confirm.mutate();
        }}
      >
        <p className="text-[14px] text-muted">We texted a 6-digit code to {showPhone(sent.to)}.</p>
        <FormError message={confirm.error && !codeError ? errorMessage(confirm.error) : null} />
        <Field label="Code from the SMS" error={codeError}>
          {(p) => <CodeInput {...p} autoFocus value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>
            Save phone number
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
        <ResendCode until={sent.until} pending={ask.isPending} onResend={() => ask.mutate()} />
      </form>
    );
  }
  return (
    <form
      className="mt-4 max-w-sm space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        ask.mutate();
      }}
    >
      <FormError message={ask.error && !askFields.phone && !askFields.password ? errorMessage(ask.error) : null} />
      <Field label="New phone number" error={askFields.phone} hint="An Ethiopian mobile number, for example 0911 223 344">
        {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} />}
      </Field>
      <Field label="Your password" error={askFields.password}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={ask.isPending} disabled={!phone.trim() || !password}>
          Send code
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function EmailForm({ current, onDone }: { current: string | null; onDone: () => void }) {
  const toast = useToast();
  const saveMe = useSaveMe();
  const [email, setEmail] = useState(current ?? '');
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api.post<Me & { emailSent: boolean }>('auth/email', { email: email.trim(), password }),
    onSuccess: ({ emailSent, ...me }) => {
      saveMe(me);
      if (emailSent) toast.success('Check your email', `We sent a confirmation link to ${me.email}.`);
      else toast.error('Email saved, but the link was not sent', 'Try “Send link again” later.');
      onDone();
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <form
      className="mt-4 max-w-sm space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <FormError message={save.error && !fields.email && !fields.password ? errorMessage(save.error) : null} />
      <Field label="Email address" error={fields.email}>
        {(p) => <Input {...p} type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Your password" error={fields.password}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={save.isPending} disabled={!email.trim() || !password}>
          Save and send link
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
