'use client';

import * as DM from '@radix-ui/react-dropdown-menu';
import * as T from '@radix-ui/react-tabs';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/format';
import type { PageMeta } from '@/lib/api/client';

export const Tabs = T.Root;
export function TabsList({ className, children }: { className?: string; children: ReactNode }) {
  return <T.List className={cn('flex gap-1 overflow-x-auto border-b border-line', className)}>{children}</T.List>;
}
export function TabsTrigger({ value, children, className }: { value: string; children: ReactNode; className?: string }) {
  return (
    <T.Trigger
      value={value}
      className={cn(
        '-mb-px shrink-0 whitespace-nowrap border-b-2 border-transparent px-3.5 py-2.5 font-heading text-[14px] font-semibold text-muted transition-colors hover:text-ink data-[state=active]:border-jade data-[state=active]:text-jade',
        className,
      )}
    >
      {children}
    </T.Trigger>
  );
}
export const TabsContent = ({ value, children, className }: { value: string; children: ReactNode; className?: string }) => (
  <T.Content value={value} className={cn('pt-6 focus:outline-none', className)}>
    {children}
  </T.Content>
);

/** Segmented filter rendered as square tabs (used for list filters). */
export function Segmented<V extends string>({ value, onChange, options, className }: { value: V; onChange: (v: V) => void; options: { value: V; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('inline-flex flex-wrap border border-line-strong bg-white', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('border-r border-line px-3.5 py-2 text-[14px] font-semibold last:border-r-0', value === o.value ? 'bg-evergreen text-white' : 'text-muted hover:bg-jade-50 hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ meta, onPage, className }: { meta?: PageMeta; onPage: (page: number) => void; className?: string }) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <nav className={cn('mt-6 flex items-center justify-between gap-4 text-[14px]', className)} aria-label="Pagination">
      <p className="text-muted">
        Page {meta.page} of {meta.totalPages} · {meta.total.toLocaleString()} total
      </p>
      <div className="flex gap-2">
        <button type="button" className="inline-flex h-9 items-center gap-1 border border-line-strong bg-white px-3 font-semibold disabled:opacity-40" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> Previous
        </button>
        <button type="button" className="inline-flex h-9 items-center gap-1 border border-line-strong bg-white px-3 font-semibold disabled:opacity-40" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
          Next <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
    </nav>
  );
}

export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;
export function MenuContent({ children, align = 'end', className }: { children: ReactNode; align?: 'start' | 'end'; className?: string }) {
  return (
    <DM.Portal>
      <DM.Content align={align} sideOffset={6} className={cn('z-50 min-w-[220px] rounded-[2px] border border-line bg-white p-1 shadow-lg data-[state=open]:animate-fade-in', className)}>
        {children}
      </DM.Content>
    </DM.Portal>
  );
}
export function MenuItem({ children, onSelect, danger, asChild }: { children: ReactNode; onSelect?: () => void; danger?: boolean; asChild?: boolean }) {
  return (
    <DM.Item
      asChild={asChild}
      onSelect={onSelect}
      className={cn('flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[14px] outline-none data-[highlighted]:bg-jade-50 [&_svg]:size-4 [&_svg]:text-muted', danger ? 'text-danger' : 'text-ink')}
    >
      {children}
    </DM.Item>
  );
}
export const MenuSeparator = () => <DM.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => <DM.Label className="px-3 py-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{children}</DM.Label>;
