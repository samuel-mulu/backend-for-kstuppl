import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils/format';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('border border-line bg-white', className)} {...props} />;
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4', className)}>
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold">{title}</h2>
        {description && <p className="mt-0.5 text-[14px] text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

type Tone = 'neutral' | 'jade' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'dark';
const tones: Record<Tone, string> = {
  neutral: 'border-line bg-[#f1f3ef] text-muted',
  jade: 'border-[#c4ddd8] bg-jade-50 text-jade',
  gold: 'border-[#ead7ae] bg-gold-50 text-[#7a5a1c]',
  success: 'border-[#bfe0c9] bg-[#effaf2] text-success',
  warning: 'border-[#f0d6b4] bg-[#fdf6ec] text-warning',
  danger: 'border-[#f1c4c4] bg-[#fdf2f2] text-danger',
  info: 'border-[#c9d7f5] bg-[#f0f4fd] text-info',
  dark: 'border-evergreen bg-evergreen text-white',
};
export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] border px-2 py-0.5 text-[12px] font-semibold leading-5', tones[tone], className)}>{children}</span>;
}

export const STATUS_TONE: Record<string, Tone> = {
  DRAFT: 'neutral',
  PENDING_REVIEW: 'info',
  PUBLISHED: 'success',
  CHANGES_REQUIRED: 'warning',
  ARCHIVED: 'neutral',
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  DEACTIVATED: 'neutral',
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  PAID: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REFUNDED: 'info',
  REQUESTED: 'warning',
  PROCESSING: 'info',
  SUCCEEDED: 'success',
  SUBMITTED: 'info',
  GRADED: 'success',
  REVISION_REQUESTED: 'warning',
  HIDDEN: 'neutral',
  NEW: 'warning',
  RESOLVED: 'success',
  REVOKED: 'danger',
  PASSED: 'success',
  NOT_PASSED: 'warning',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{label ?? status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Badge>;
}

export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={cn('h-1.5 w-full bg-line', className)} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
      <div className="h-full bg-jade transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-muted', className)}>
      <Loader2 className="size-5 animate-spin text-jade" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse bg-[#e9ede8]', className)} aria-hidden />;
}

export function LoadingBlock({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cn('h-16 w-full', i === rows - 1 && 'w-2/3')} />
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action, icon, className }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center border border-dashed border-line-strong bg-white px-6 py-12 text-center', className)}>
      <div className="mb-4 flex size-12 items-center justify-center bg-jade-50 text-jade">{icon ?? <Inbox className="size-6" aria-hidden />}</div>
      <h3 className="text-[18px] font-bold">{title}</h3>
      {description && <p className="mt-2 max-w-md text-[15px] text-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'This could not be loaded', message, onRetry, className }: { title?: string; message?: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center border border-[#f1c4c4] bg-white px-6 py-10 text-center', className)}>
      <AlertTriangle className="mb-3 size-7 text-danger" aria-hidden />
      <h3 className="text-[17px] font-bold">{title}</h3>
      {message && <p className="mt-1.5 max-w-md text-[15px] text-muted">{message}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-5 text-[15px] font-semibold text-jade underline-offset-4 hover:underline">
          Try again
        </button>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, action, className }: { tone?: 'info' | 'warning' | 'success' | 'danger' | 'gold'; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const border = { info: 'border-l-jade', warning: 'border-l-warning', success: 'border-l-success', danger: 'border-l-danger', gold: 'border-l-gold' }[tone];
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3 border border-line border-l-4 bg-white px-4 py-3.5', border, className)}>
      <div className="min-w-0 text-[14px]">
        {title && <p className="font-semibold text-ink">{title}</p>}
        {children && <div className={cn('text-muted', title && 'mt-0.5')}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, hint, className }: { label: string; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('border border-line bg-white px-5 py-4', className)}>
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</p>
      <p className="mt-2 font-heading text-[28px] font-bold leading-none text-ink tabular-nums">{value}</p>
      {hint && <p className="mt-2 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions, className }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-8 flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-[28px] font-extrabold leading-tight sm:text-[32px]">{title}</h1>
        {description && <p className="mt-2 text-[16px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <span className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-evergreen font-heading text-[13px] font-bold text-gold', className)} aria-hidden>
      {letters || '·'}
    </span>
  );
}
