import { cn } from '@/lib/utils/format';

/**
 * Course cover image. Courses without an uploaded cover get a typographic cover in brand colours
 * rather than a stock photograph.
 */
export function CourseCover({ title, src, category, className }: { title: string; src: string | null; category?: string | null; className?: string }) {
  if (src) {
    return (
      <div className={cn('relative aspect-[16/9] overflow-hidden bg-line', className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- covers come from signed storage URLs and YouTube */}
        <img src={src} alt="" loading="lazy" className="size-full object-cover" />
      </div>
    );
  }
  return (
    <div className={cn('relative flex aspect-[16/9] flex-col justify-between overflow-hidden bg-evergreen p-5', className)} aria-hidden>
      <span className="block h-[3px] w-10 bg-gold" />
      <span className="line-clamp-3 font-serif text-[19px] leading-snug text-white">{title}</span>
      <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">{category ?? 'PERFECT KSTUPPL'}</span>
      <svg className="absolute -right-6 -top-6 size-28 opacity-15" viewBox="0 0 40 40">
        <path d="M20 0 L40 20 L20 40 L0 20 Z" fill="none" stroke="#D5AE63" strokeWidth="1.5" />
        <path d="M20 8 L32 20 L20 32 L8 20 Z" fill="none" stroke="#D5AE63" strokeWidth="1.5" />
      </svg>
    </div>
  );
}
