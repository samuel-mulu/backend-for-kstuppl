import Link from 'next/link';
import { cn } from '@/lib/utils/format';

/**
 * PERFECT KSTUPPL mark: an open book drawn as two sharp leaves on an evergreen block, under a
 * gold rule — the "next chapter" turning.
 */
export function LogoMark({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('size-9 shrink-0', className)} aria-hidden>
      <rect width="40" height="40" fill={inverted ? '#F7F7F2' : '#103D35'} />
      <rect x="8" y="8" width="24" height="3" fill="#D5AE63" />
      <path d="M8 15.5 L19 18 V32 L8 29.5 Z" fill={inverted ? '#103D35' : '#F7F7F2'} />
      <path d="M32 15.5 L21 18 V32 L32 29.5 Z" fill={inverted ? '#0B7165' : '#0B7165'} />
    </svg>
  );
}

export function Logo({ className, inverted, href = '/' }: { className?: string; inverted?: boolean; href?: string }) {
  return (
    <Link href={href} className={cn('group inline-flex items-center gap-2.5 no-underline', className)} aria-label="PERFECT KSTUPPL home">
      <LogoMark inverted={inverted} />
      <span className="flex flex-col leading-none">
        <span className={cn('font-heading text-[10px] font-bold tracking-[0.28em]', inverted ? 'text-gold' : 'text-jade')}>PERFECT</span>
        <span className={cn('font-heading text-[19px] font-extrabold tracking-[0.04em]', inverted ? 'text-white' : 'text-evergreen')}>KSTUPPL</span>
      </span>
    </Link>
  );
}
