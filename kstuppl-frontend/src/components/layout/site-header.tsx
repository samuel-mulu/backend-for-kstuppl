'use client';

import * as D from '@radix-ui/react-dialog';
import { Menu as MenuIcon, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';
import { LanguageSwitcher } from './language-switcher';
import { NotificationBell } from './notification-bell';
import { DashboardLink, UserMenu } from './user-menu';

const LINKS = [
  { href: '/courses', key: 'courses' },
  { href: '/categories', key: 'categories' },
  { href: '/paths', key: 'paths' },
  { href: '/free', key: 'free' },
  { href: '/pricing', key: 'pricing' },
  { href: '/teach', key: 'teach' },
] as const;

export function SiteHeader() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const { data: me, isLoading } = useMe();
  const [open, setOpen] = useState(false);
  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-[2px]">
      <div className="container-page flex h-16 items-center gap-6">
        <Logo />
        <nav className="hidden flex-1 items-center gap-1 lg:flex" aria-label="Main">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn('px-3 py-2 text-[14.5px] font-semibold no-underline transition-colors hover:text-jade', active(l.href) ? 'text-jade' : 'text-ink')}
              aria-current={active(l.href) ? 'page' : undefined}
            >
              {t(l.key)}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/courses" className="inline-flex size-10 items-center justify-center hover:bg-jade-50 lg:hidden" aria-label={t('search')}>
            <Search className="size-5" aria-hidden />
          </Link>
          <LanguageSwitcher className="hidden md:inline-flex" />
          {isLoading ? (
            <span className="h-9 w-24" aria-hidden />
          ) : me ? (
            <>
              <DashboardLink me={me} />
              <NotificationBell />
              <UserMenu me={me} />
            </>
          ) : (
            <>
              <Link href="/login" className="hidden px-3 py-2 text-[14.5px] font-semibold text-ink no-underline hover:text-jade sm:inline-flex">
                {t('signIn')}
              </Link>
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link href="/register">{t('join')}</Link>
              </Button>
            </>
          )}
          <D.Root open={open} onOpenChange={setOpen}>
            <D.Trigger className="inline-flex size-10 items-center justify-center hover:bg-jade-50 lg:hidden" aria-label={t('menu')}>
              <MenuIcon className="size-5" />
            </D.Trigger>
            <D.Portal>
              <D.Overlay className="fixed inset-0 z-50 bg-ink/40" />
              <D.Content className="fixed inset-y-0 right-0 z-50 flex w-[88vw] max-w-sm flex-col bg-paper shadow-lg focus:outline-none">
                <div className="flex h-16 items-center justify-between border-b border-line px-4">
                  <D.Title className="font-heading text-[15px] font-bold">{t('menu')}</D.Title>
                  <D.Description className="sr-only">Site navigation</D.Description>
                  <D.Close className="p-2" aria-label="Close menu">
                    <X className="size-5" />
                  </D.Close>
                </div>
                <nav className="flex flex-col p-2" aria-label="Mobile">
                  {[...LINKS, { href: '/about', key: 'about' } as const].map((l) => (
                    <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className={cn('border-b border-line px-3 py-3.5 text-[16px] font-semibold no-underline', active(l.href) ? 'text-jade' : 'text-ink')}>
                      {t(l.key)}
                    </Link>
                  ))}
                </nav>
                <div className="mt-auto space-y-3 border-t border-line p-4">
                  <LanguageSwitcher />
                  {!me && (
                    <div className="grid grid-cols-2 gap-2">
                      <Button asChild variant="secondary">
                        <Link href="/login" onClick={() => setOpen(false)}>
                          {t('signIn')}
                        </Link>
                      </Button>
                      <Button asChild>
                        <Link href="/register" onClick={() => setOpen(false)}>
                          {t('join')}
                        </Link>
                      </Button>
                    </div>
                  )}
                </div>
              </D.Content>
            </D.Portal>
          </D.Root>
        </div>
      </div>
    </header>
  );
}
