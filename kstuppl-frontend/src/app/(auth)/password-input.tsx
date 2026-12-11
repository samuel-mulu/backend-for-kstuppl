'use client';

import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Input } from '@/components/ui/form';

export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>((props, ref) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? 'text' : 'password'} className="pr-12" {...props} />
      <button type="button" onClick={() => setVisible((v) => !v)} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted hover:text-ink" aria-label={visible ? 'Hide password' : 'Show password'}>
        {visible ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
      </button>
    </div>
  );
});
PasswordInput.displayName = 'PasswordInput';

/** Mirrors the server's password rules so learners see problems before submitting. */
export const passwordRule = (z: typeof import('zod').z) =>
  z
    .string()
    .min(10, 'Use at least 10 characters')
    .max(128)
    .refine((p) => new Set(p).size >= 4, 'Use a less repetitive password');
