'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';

export function VerifyForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initial);
  const normalized = code.trim().toUpperCase().replace(/\s+/g, '');
  return (
    <form
      className="mt-8 flex flex-col gap-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (normalized) router.push(`/verify/${encodeURIComponent(normalized)}`);
      }}
    >
      <label htmlFor="code" className="sr-only">
        Verification code
      </label>
      <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="KST-XXXX-XXXX-XXXX" className="h-12 font-mono text-[16px] uppercase tracking-wider" autoComplete="off" maxLength={40} required />
      <Button type="submit" size="lg">
        Verify
      </Button>
    </form>
  );
}
