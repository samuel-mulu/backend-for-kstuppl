'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldX } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/display';
import { api, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';

export function VerifyEmail() {
  const token = useSearchParams().get('token') ?? '';
  const qc = useQueryClient();
  const { data: me } = useMe();
  const verify = useMutation({
    mutationFn: () => api.post('auth/verify-email', { token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
  const started = useRef(false);
  useEffect(() => {
    // The token is single-use: submit it exactly once.
    if (token && !started.current) {
      started.current = true;
      verify.mutate();
    }
  }, [token, verify]);

  if (!token || verify.isError) {
    return (
      <div>
        <ShieldX className="size-10 text-danger" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">This confirmation link is not valid</h1>
        <p className="mt-3 text-muted">{verify.error ? errorMessage(verify.error) : 'The link is incomplete.'} Links expire after 48 hours and can be used once. Sign in to request a new one.</p>
        <Button asChild className="mt-6">
          <Link href={me ? '/learning' : '/login'}>{me ? 'Go to my dashboard' : 'Sign in'}</Link>
        </Button>
      </div>
    );
  }
  if (verify.isSuccess) {
    return (
      <div role="status">
        <CheckCircle2 className="size-10 text-success" aria-hidden />
        <h1 className="mt-4 text-[28px] font-extrabold">Email confirmed</h1>
        <p className="mt-3 text-muted">Thank you. Your email address is confirmed.</p>
        <Button asChild className="mt-6">
          <Link href={me ? '/learning' : '/login'}>{me ? 'Continue learning' : 'Sign in'}</Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <Spinner /> Confirming your email address…
    </div>
  );
}
