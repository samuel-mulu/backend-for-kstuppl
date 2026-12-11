'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main id="main" className="container-page flex min-h-[70dvh] flex-col justify-center py-16">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="mt-3 text-[32px] font-extrabold">We could not show this page</h1>
      <p className="mt-3 max-w-xl text-[17px] text-muted">
        An unexpected error occurred. Please try again. If the problem continues, contact us{error.digest ? ` and mention reference ${error.digest}` : ''}.
      </p>
      <div className="mt-8 flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="secondary">
          <Link href="/">Go home</Link>
        </Button>
      </div>
    </main>
  );
}
