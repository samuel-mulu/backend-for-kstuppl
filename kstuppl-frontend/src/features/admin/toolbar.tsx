'use client';

import { Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/form';

/** Value that settles `ms` after the last change, for search-as-you-type. */
export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** One row of filters above the content they scope. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-center gap-3">{children}</div>;
}

export function SearchBox({ value, onChange, placeholder = 'Search', label }: { value: string; onChange: (v: string) => void; placeholder?: string; label: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <Input type="search" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" maxLength={120} />
    </div>
  );
}

/** Paged list state with a debounced search that resets the page. */
export function useListState<F extends Record<string, string>>(initial: F) {
  const [filters, setFilters] = useState(initial);
  const [search, setSearchRaw] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search.trim());
  return {
    filters,
    setFilter: <K extends keyof F>(k: K, v: F[K]) => {
      setFilters((f) => ({ ...f, [k]: v }));
      setPage(1);
    },
    search,
    setSearch: (v: string) => {
      setSearchRaw(v);
      setPage(1);
    },
    debounced,
    page,
    setPage,
  };
}
