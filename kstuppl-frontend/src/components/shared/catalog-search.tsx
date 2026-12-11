'use client';

import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { cn } from '@/lib/utils/format';

export function CatalogSearch({ className, initial = '', placeholder = 'Search courses, subjects or instructors', large }: { className?: string; initial?: string; placeholder?: string; large?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  return (
    <form
      role="search"
      className={cn('flex w-full border border-line-strong bg-white focus-within:border-jade focus-within:ring-2 focus-within:ring-jade/20', className)}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(`/courses${q.trim() ? `?search=${encodeURIComponent(q.trim())}` : ''}`);
      }}
    >
      <label htmlFor="catalog-search" className="sr-only">
        Search courses
      </label>
      <Search className={cn('ml-4 shrink-0 self-center text-muted', large ? 'size-5' : 'size-4')} aria-hidden />
      <input id="catalog-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className={cn('min-w-0 flex-1 bg-transparent px-3 focus:outline-none', large ? 'h-14 text-[16px]' : 'h-11 text-[15px]')} maxLength={100} />
      <button type="submit" className={cn('shrink-0 bg-jade px-5 font-heading font-semibold text-white hover:bg-jade-hover', large ? 'text-[16px]' : 'text-[14px]')}>
        Search
      </button>
    </form>
  );
}
