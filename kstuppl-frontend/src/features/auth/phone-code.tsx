'use client';

import { useQuery } from '@tanstack/react-query';
import { forwardRef, useEffect, useState, type InputHTMLAttributes } from 'react';
import { Input } from '@/components/ui/form';
import { api } from '@/lib/api/client';
import type { PublicSettings } from '@/lib/api/types';
import { cn } from '@/lib/utils/format';

/** Sign-up and password reset by SMS code work only when the server can send text messages. */
export function usePhoneSignIn() {
  const q = useQuery({ queryKey: ['settings', 'public'], queryFn: () => api.get<PublicSettings>('settings/public'), staleTime: 10 * 60_000 });
  return { available: q.data?.phoneSignIn ?? false, loading: q.isLoading };
}

export { showPhone } from '@/lib/utils/format';

/** Six digits; phones offer the code from the SMS as a suggestion (one-time-code). */
export const CodeInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, onChange, ...props }, ref) => (
  <Input
    ref={ref}
    inputMode="numeric"
    autoComplete="one-time-code"
    pattern="[0-9]*"
    maxLength={6}
    placeholder="––––––"
    className={cn('text-center font-mono text-[22px] font-bold tracking-[0.45em]', className)}
    onChange={(e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
      onChange?.(e);
    }}
    {...props}
  />
));
CodeInput.displayName = 'CodeInput';

/** The current time, refreshed every second. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** When the next code may be asked for: `retryAfterSeconds` from the server's answer. */
export const resendAt = (retryAfterSeconds = 60) => Date.now() + retryAfterSeconds * 1000;

/** "Send a new code" once the wait is over; until then the seconds left. */
export function ResendCode({ onResend, pending, until }: { onResend: () => void; pending?: boolean; until: number }) {
  const left = Math.max(0, Math.ceil((until - useNow()) / 1000));
  return (
    <p className="text-[14px] text-muted">
      Did not get it?{' '}
      {left > 0 ? (
        <span>Send a new code in {left} s</span>
      ) : (
        <button type="button" onClick={onResend} disabled={pending} className="font-semibold text-jade disabled:opacity-60">
          {pending ? 'Sending…' : 'Send a new code'}
        </button>
      )}
    </p>
  );
}
