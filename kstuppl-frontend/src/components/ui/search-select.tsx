'use client';

import * as P from '@radix-ui/react-popover';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils/format';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Searchable selector backed by an API search (never asks users for raw identifiers).
 * `load` receives the search text and returns options.
 */
export function SearchSelect({
  id,
  value,
  selectedLabel,
  onChange,
  load,
  queryKey,
  placeholder = 'Search…',
  emptyText = 'No matches',
  disabled,
  renderTrigger,
}: {
  id?: string;
  value: string | null;
  selectedLabel?: string | null;
  onChange: (option: Option | null) => void;
  load: (search: string) => Promise<Option[]>;
  queryKey: string;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  renderTrigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const deferred = useDeferredValue(search.trim());
  const q = useQuery({ queryKey: ['search-select', queryKey, deferred], queryFn: () => load(deferred), enabled: open, staleTime: 30_000 });
  return (
    <P.Root open={open} onOpenChange={setOpen}>
      <P.Trigger asChild disabled={disabled}>
        {renderTrigger ?? (
          <button id={id} type="button" className="flex h-11 w-full items-center justify-between gap-2 border border-line-strong bg-white px-3 text-left text-[15px] hover:border-[#9fb0a5] disabled:opacity-60">
            <span className={cn('truncate', !selectedLabel && 'text-[#8a978f]')}>{selectedLabel ?? placeholder}</span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden />
          </button>
        )}
      </P.Trigger>
      <P.Portal>
        <P.Content align="start" sideOffset={4} className="z-50 w-[var(--radix-popover-trigger-width)] min-w-[280px] border border-line bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="size-4 text-muted" aria-hidden />
            <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder={placeholder} className="h-10 flex-1 bg-transparent text-[14px] focus:outline-none" aria-label="Search" />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
            {q.isLoading ? (
              <li className="px-3 py-2 text-[14px] text-muted">Searching…</li>
            ) : !q.data?.length ? (
              <li className="px-3 py-2 text-[14px] text-muted">{emptyText}</li>
            ) : (
              q.data.map((o) => (
                <li key={o.value} role="option" aria-selected={o.value === value}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-[14px] hover:bg-jade-50"
                    onClick={() => {
                      onChange(o);
                      setOpen(false);
                      setSearch('');
                    }}
                  >
                    <Check className={cn('mt-0.5 size-4 shrink-0 text-jade', o.value === value ? 'opacity-100' : 'opacity-0')} aria-hidden />
                    <span>
                      <span className="block">{o.label}</span>
                      {o.hint && <span className="block text-[12px] text-muted">{o.hint}</span>}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
