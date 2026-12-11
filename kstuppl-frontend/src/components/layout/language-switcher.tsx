'use client';

import { Globe } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, type Locale } from '@/i18n/config';
import { cn } from '@/lib/utils/format';

export function LanguageSwitcher({ className, dark }: { className?: string; dark?: boolean }) {
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  function change(next: Locale) {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    start(() => router.refresh());
  }
  return (
    <label className={cn('inline-flex items-center gap-1.5 text-[14px]', dark ? 'text-white/85' : 'text-muted', className)}>
      <Globe className="size-4" aria-hidden />
      <span className="sr-only">Language</span>
      <select
        value={locale}
        disabled={pending}
        onChange={(e) => change(e.target.value as Locale)}
        className={cn('cursor-pointer bg-transparent py-1 font-medium focus:outline-none', dark ? 'text-white [&>option]:text-ink' : 'text-ink')}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
