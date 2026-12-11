import { cn } from '@/lib/utils/format';

/**
 * Geometric border inspired by the woven tilet bands of Ethiopian textiles: stepped diamonds
 * and chevrons in jade and gold. Decorative only.
 */
export function TiletBand({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'dark' }) {
  const ground = tone === 'dark' ? '#103D35' : '#F7F7F2';
  const id = `tilet-${tone}`;
  return (
    <svg className={cn('block h-4 w-full', className)} preserveAspectRatio="none" aria-hidden>
      <defs>
        <pattern id={id} width="32" height="16" patternUnits="userSpaceOnUse">
          <rect width="32" height="16" fill={ground} />
          <rect y="0" width="32" height="2" fill="#0B7165" />
          <rect y="14" width="32" height="2" fill="#0B7165" />
          <path d="M8 3 L13 8 L8 13 L3 8 Z" fill="#D5AE63" />
          <path d="M8 6 L10 8 L8 10 L6 8 Z" fill={ground} />
          <path d="M16 4 L20 8 L16 12 M24 4 L20 8 L24 12" stroke="#0B7165" strokeWidth="1.5" fill="none" />
          <path d="M28 6 L30 8 L28 10 L26 8 Z" fill="#D5AE63" />
        </pattern>
      </defs>
      <rect width="100%" height="16" fill={`url(#${id})`} />
    </svg>
  );
}

/** Small stepped-diamond ornament used beside section titles. */
export function Ornament({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 12" className={cn('h-3 w-6', className)} aria-hidden>
      <path d="M6 0 L12 6 L6 12 L0 6 Z" fill="#D5AE63" />
      <path d="M18 2 L22 6 L18 10 L14 6 Z" fill="#0B7165" />
    </svg>
  );
}
