'use client';

import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Input } from './form';

/** Edits a short ordered list of sentences (learning outcomes, requirements). */
export function ListEditor({ value, onChange, placeholder, max = 20, label }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; max?: number; label: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v.length < 2 || value.length >= max) return;
    onChange([...value, v]);
    setDraft('');
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <div>
      {value.length > 0 && (
        <ol className="mb-3 divide-y divide-line border border-line bg-white">
          {value.map((item, i) => (
            <li key={`${i}-${item}`} className="flex items-center gap-2 px-3 py-2 text-[15px]">
              <span className="w-5 shrink-0 font-serif italic text-gold">{i + 1}</span>
              <input
                className="min-w-0 flex-1 bg-transparent py-1 focus:outline-none"
                value={item}
                maxLength={300}
                aria-label={`${label} ${i + 1}`}
                onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
              />
              <button type="button" className="p-1 text-muted hover:text-ink disabled:opacity-30" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                <ArrowUp className="size-4" />
              </button>
              <button type="button" className="p-1 text-muted hover:text-ink disabled:opacity-30" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label="Move down">
                <ArrowDown className="size-4" />
              </button>
              <button type="button" className="p-1 text-muted hover:text-danger" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove ${label} ${i + 1}`}>
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ol>
      )}
      {value.length < max && (
        <div className="flex gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            maxLength={300}
            aria-label={`New ${label}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <button type="button" onClick={add} disabled={draft.trim().length < 2} className="inline-flex h-11 shrink-0 items-center gap-1.5 border border-line-strong bg-white px-4 text-[14px] font-semibold hover:border-jade hover:text-jade disabled:opacity-50">
            <Plus className="size-4" aria-hidden /> Add
          </button>
        </div>
      )}
    </div>
  );
}
