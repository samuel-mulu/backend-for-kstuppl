import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Manrope, Noto_Sans_Ethiopic, Source_Serif_4 } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AppProviders } from '@/providers/app-providers';
import '@/styles/globals.css';

const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const serif = Source_Serif_4({ subsets: ['latin'], variable: '--font-source-serif', display: 'swap' });
const ethiopic = Noto_Sans_Ethiopic({ subsets: ['ethiopic'], variable: '--font-ethiopic', display: 'swap', weight: ['400', '600', '700'] });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });

const siteUrl = process.env.APP_ORIGIN ?? 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: 'PERFECT KSTUPPL — Your next chapter starts here', template: '%s · PERFECT KSTUPPL' },
  description:
    'PERFECT KSTUPPL is an Ethiopian online learning platform by PERFECT HUB: academic education, practical skills and professional development in one connected learning experience.',
  applicationName: 'PERFECT KSTUPPL',
  openGraph: { siteName: 'PERFECT KSTUPPL', type: 'website', locale: 'en_US' },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: '#103D35', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${manrope.variable} ${inter.variable} ${serif.variable} ${ethiopic.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only z-[200] bg-evergreen px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
          Skip to content
        </a>
        <NextIntlClientProvider>
          <AppProviders>{children}</AppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
