'use client';

import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import type { LoginResult } from './types';

/** Tells staff how the password link reached the student, and shows it when it did not. */
export function LoginResultNotice({ result, name }: { result: LoginResult; name: string }) {
  const toast = useToast();
  if (result.error) return <Notice tone="warning" title="The online account was not created">{result.error}</Notice>;
  if (result.linked) return <Notice tone="success" title="Online account connected">{name} already had an account with this email or phone number. It is now connected to this student record.</Notice>;
  const sent = [result.emailSent && 'email', result.smsSent && 'SMS'].filter(Boolean).join(' and ');
  return (
    <div className="space-y-3">
      {sent ? (
        <Notice tone="success" title="Online account created">We sent {name} a link by {sent} to choose a password.</Notice>
      ) : (
        <Notice tone="warning" title="The link could not be sent">Give this link to {name} yourself. It works once and expires after 7 days.</Notice>
      )}
      <div className="flex gap-2">
        <Input readOnly value={result.inviteUrl ?? ''} aria-label="Password link" onFocus={(e) => e.currentTarget.select()} />
        <Button variant="secondary" size="icon" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(result.inviteUrl ?? '').then(() => toast.success('Link copied'))}>
          <Copy />
        </Button>
      </div>
    </div>
  );
}
