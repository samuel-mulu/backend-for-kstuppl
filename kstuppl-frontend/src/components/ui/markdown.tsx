'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils/format';
import { Textarea } from './form';

/** Renders learner-facing Markdown. Raw HTML is never rendered. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn('prose-academic', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ href, children: c }) => {
            const external = href?.startsWith('http');
            return (
              <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}>
                {c}
              </a>
            );
          },
          img: ({ alt }) => <span className="text-muted">[{alt || 'image'}]</span>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Markdown editor with write / preview tabs. */
export function MarkdownEditor({
  id,
  value,
  onChange,
  rows = 10,
  placeholder,
  maxLength,
  invalid,
  describedBy,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  maxLength?: number;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  return (
    <div className="border border-line-strong bg-white">
      <div className="flex items-center justify-between border-b border-line bg-paper px-2">
        <div className="flex">
          {(['write', 'preview'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-[13px] font-semibold capitalize', mode === m ? 'border-jade text-jade' : 'border-transparent text-muted hover:text-ink')}
            >
              {m}
            </button>
          ))}
        </div>
        <span className="pr-2 text-[12px] text-muted">Markdown supported: **bold**, _italic_, ## headings, lists, links, tables</span>
      </div>
      {mode === 'write' ? (
        <Textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="rounded-none border-0 font-mono text-[14px] focus:ring-0"
        />
      ) : (
        <div className="min-h-[160px] px-4 py-2">{value.trim() ? <Markdown>{value}</Markdown> : <p className="py-4 text-muted">Nothing to preview yet.</p>}</div>
      )}
    </div>
  );
}
