import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/format';

export const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-[2px] font-heading font-semibold transition-colors disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-jade text-white hover:bg-jade-hover',
        dark: 'bg-evergreen text-white hover:bg-evergreen-900',
        secondary: 'border border-line-strong bg-white text-ink hover:border-jade hover:text-jade',
        ghost: 'text-ink hover:bg-jade-50 hover:text-jade',
        gold: 'bg-gold text-evergreen hover:bg-[#c99f4f]',
        danger: 'bg-danger text-white hover:bg-[#991b1b]',
        'danger-outline': 'border border-[#f1c4c4] bg-white text-danger hover:bg-[#fdf2f2]',
        link: 'h-auto px-0 text-jade underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-9 px-3 text-[14px]',
        md: 'h-11 px-5 text-[15px]',
        lg: 'h-12 px-6 text-[16px]',
        icon: 'size-10',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, loading, children, disabled, type, ...props }, ref) => {
  if (asChild) {
    return (
      <Slot ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props}>
        {children}
      </Slot>
    );
  }
  return (
    <button ref={ref} type={type ?? 'button'} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
});
Button.displayName = 'Button';
