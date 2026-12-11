'use client';

import { SlidersHorizontal, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { Taxonomy } from '@/lib/api/types';
import { cn } from '@/lib/utils/format';
import { Select } from '@/components/ui/form';

const FILTER_KEYS = ['category', 'level', 'subject', 'language', 'difficulty', 'price'] as const;

export function CatalogFilters({ taxonomy, lockPrice }: { taxonomy: Taxonomy; lockPrice?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const category = params.get('category') ?? '';
  const categoryId = taxonomy.categories.find((c) => c.slug === category)?.id;

  function set(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    if (key === 'category') {
      next.delete('level');
      next.delete('subject');
    }
    start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  }
  const active = FILTER_KEYS.filter((k) => params.get(k) && !(lockPrice && k === 'price')).length;
  const levels = taxonomy.levels.filter((l) => l.isActive && (!categoryId || l.categoryId === categoryId));
  const subjects = taxonomy.subjects.filter((s) => s.isActive && (!categoryId || s.categoryId === categoryId || !s.categoryId));

  const controls = (
    <div className={cn('grid gap-4', pending && 'opacity-70')}>
      <FilterSelect label="Education level" value={category} onChange={(v) => set('category', v)} options={taxonomy.categories.filter((c) => c.isActive && !c.parentId).map((c) => ({ value: c.slug, label: c.name }))} />
      <FilterSelect label="Grade or stage" value={params.get('level') ?? ''} onChange={(v) => set('level', v)} options={levels.map((l) => ({ value: l.slug, label: l.name }))} />
      <FilterSelect label="Subject" value={params.get('subject') ?? ''} onChange={(v) => set('subject', v)} options={subjects.map((s) => ({ value: s.slug, label: s.name }))} />
      <FilterSelect label="Language" value={params.get('language') ?? ''} onChange={(v) => set('language', v)} options={taxonomy.languages.filter((l) => l.isActive).map((l) => ({ value: l.code, label: l.name }))} />
      <FilterSelect
        label="Difficulty"
        value={params.get('difficulty') ?? ''}
        onChange={(v) => set('difficulty', v)}
        options={[
          { value: 'BEGINNER', label: 'Beginner' },
          { value: 'INTERMEDIATE', label: 'Intermediate' },
          { value: 'ADVANCED', label: 'Advanced' },
          { value: 'ALL_LEVELS', label: 'All levels' },
        ]}
      />
      {!lockPrice && (
        <FilterSelect
          label="Price"
          value={params.get('price') ?? ''}
          onChange={(v) => set('price', v)}
          options={[
            { value: 'free', label: 'Free' },
            { value: 'paid', label: 'Paid' },
          ]}
        />
      )}
      {active > 0 && (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-left text-[14px] font-semibold text-jade hover:underline"
          onClick={() => {
            const next = new URLSearchParams();
            const search = params.get('search');
            if (search) next.set('search', search);
            start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
          }}
        >
          <X className="size-4" aria-hidden /> Clear {active} filter{active > 1 ? 's' : ''}
        </button>
      )}
    </div>
  );

  return (
    <>
      <div className="lg:hidden">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex h-11 items-center gap-2 border border-line-strong bg-white px-4 text-[14px] font-semibold">
          <SlidersHorizontal className="size-4" aria-hidden /> Filters{active ? ` (${active})` : ''}
        </button>
        {open && <div className="mt-4 border border-line bg-white p-4">{controls}</div>}
      </div>
      <div className="hidden lg:block">{controls}</div>
    </>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = `filter-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 text-[14px]">
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function SortSelect() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <label className="inline-flex items-center gap-2 text-[14px] text-muted">
      Sort by
      <Select
        value={params.get('sort') ?? 'newest'}
        onChange={(e) => {
          const next = new URLSearchParams(params.toString());
          next.set('sort', e.target.value);
          next.delete('page');
          router.push(`${pathname}?${next.toString()}`, { scroll: false });
        }}
        className="h-10 w-auto text-[14px]"
      >
        <option value="newest">Newest</option>
        <option value="popular">Most enrolled</option>
        <option value="title">Title A–Z</option>
        <option value="price_asc">Price: low to high</option>
        <option value="price_desc">Price: high to low</option>
      </Select>
    </label>
  );
}
