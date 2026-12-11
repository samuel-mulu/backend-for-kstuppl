import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/logo';
import { TiletBand } from '@/components/brand/tilet';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between bg-evergreen p-12 text-white lg:flex">
        <Logo inverted />
        <div className="max-w-md">
          <span className="rule-gold mb-8" />
          <p className="font-serif text-[34px] leading-[1.25] text-white">{t('home.title')}</p>
          <p className="mt-5 text-[16px] text-white/75">{t('home.lead')}</p>
        </div>
        <p className="text-[13px] text-white/60">{t('brand.parent')}</p>
        <TiletBand tone="dark" className="absolute inset-x-0 bottom-0" />
      </aside>
      <div className="flex flex-col">
        <div className="flex items-center justify-between px-5 py-5 sm:px-10">
          <div className="lg:invisible">
            <Logo />
          </div>
          <LanguageSwitcher />
        </div>
        <main id="main" className="flex flex-1 items-center justify-center px-5 pb-16 sm:px-10">
          <div className="w-full max-w-[440px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
