import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/logo';
import { LanguageSwitcher } from './language-switcher';

export async function SiteFooter() {
  const t = await getTranslations();
  const columns = [
    {
      title: t('footer.learn'),
      links: [
        { href: '/courses', label: t('nav.courses') },
        { href: '/categories', label: t('nav.categories') },
        { href: '/paths', label: t('nav.paths') },
        { href: '/free', label: t('nav.free') },
      ],
    },
    {
      title: t('footer.platform'),
      links: [
        { href: '/pricing', label: t('nav.pricing') },
        { href: '/teach', label: t('nav.teach') },
        { href: '/verify', label: t('footer.verify') },
        { href: '/faq', label: t('footer.faq') },
      ],
    },
    {
      title: 'PERFECT HUB',
      links: [
        { href: '/about', label: t('nav.about') },
        { href: '/contact', label: t('footer.contact') },
        { href: '/terms', label: t('footer.terms') },
        { href: '/privacy', label: t('footer.privacy') },
      ],
    },
  ];
  return (
    <footer className="mt-auto bg-evergreen text-white">
      <div className="container-page grid gap-10 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Logo inverted />
          <p className="mt-5 max-w-xs font-serif text-[17px] italic text-white/85">{t('brand.tagline')}</p>
          <p className="mt-2 text-[14px] text-white/65">{t('brand.parent')}</p>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <h2 className="mb-4 font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-gold">{col.title}</h2>
            <ul className="space-y-2.5">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-[15px] text-white/85 no-underline hover:text-white hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/12">
        <div className="container-page flex flex-wrap items-center justify-between gap-4 py-5 text-[13px] text-white/65">
          <p>
            © {new Date().getFullYear()} PERFECT HUB. {t('footer.rights')}
          </p>
          <LanguageSwitcher dark />
        </div>
      </div>
    </footer>
  );
}
