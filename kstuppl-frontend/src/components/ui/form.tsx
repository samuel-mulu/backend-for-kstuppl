import { Check } from 'lucide-react';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/format';

const control =
  'w-full rounded-[2px] border border-line-strong bg-white px-3 text-[15px] text-ink placeholder:text-[#8a978f] transition-colors hover:border-[#9fb0a5] focus:border-jade focus:outline-none focus:ring-2 focus:ring-jade/20 disabled:cursor-not-allowed disabled:bg-[#f1f3ef] aria-[invalid=true]:border-danger';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input ref={ref} className={cn(control, 'h-11', className)} {...props} />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, rows = 4, ...props }, ref) => (
  <textarea ref={ref} rows={rows} className={cn(control, 'py-2.5 leading-relaxed', className)} {...props} />
));
Textarea.displayName = 'Textarea';

/** Set as a style: a class name cannot hold the spaces inside this picture. */
const CHEVRON = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='#53635B' stroke-width='2.5'><path d='m6 9 6 6 6-6'/></svg>")}")`;

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, style, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(control, 'h-11 appearance-none truncate pr-9', className)}
    style={{ backgroundImage: CHEVRON, backgroundSize: '12px', backgroundPosition: 'right 12px center', backgroundRepeat: 'no-repeat', ...style }}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({ htmlFor, children, optional, className }: { htmlFor?: string; children: ReactNode; optional?: boolean; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn('mb-1.5 block text-[14px] font-semibold text-ink', className)}>
      {children}
      {optional && <span className="ml-1.5 font-normal text-muted">(optional)</span>}
    </label>
  );
}

/** Label + control + hint + error, wired for screen readers. */
export function Field({
  label,
  hint,
  error,
  optional,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  className?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      {label && (
        <Label htmlFor={id} optional={optional}>
          {label}
        </Label>
      )}
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Checkbox({ label, description, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={props.id ?? id} className={cn('flex cursor-pointer items-start gap-3', props.disabled && 'cursor-not-allowed opacity-60', className)}>
      <span className="relative mt-0.5 flex size-[18px] shrink-0">
        <input id={props.id ?? id} type="checkbox" className="peer size-[18px] cursor-pointer appearance-none rounded-[2px] border border-line-strong bg-white checked:border-jade checked:bg-jade" {...props} />
        <Check className="pointer-events-none absolute inset-0 m-auto hidden size-3.5 text-white peer-checked:block" strokeWidth={3} aria-hidden />
      </span>
      <span className="text-[15px] leading-snug">
        <span className="text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-muted">{description}</span>}
      </span>
    </label>
  );
}

export function Radio({ label, description, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={props.id ?? id} className={cn('flex cursor-pointer items-start gap-3', className)}>
      <input id={props.id ?? id} type="radio" className="mt-1 size-4 shrink-0 cursor-pointer accent-jade" {...props} />
      <span className="text-[15px] leading-snug">
        <span className="text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-muted">{description}</span>}
      </span>
    </label>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="border border-[#f1c4c4] border-l-4 border-l-danger bg-[#fdf2f2] px-4 py-3 text-[14px] text-[#7f1d1d]">
      {message}
    </div>
  );
}
