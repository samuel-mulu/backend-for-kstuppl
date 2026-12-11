import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Logo } from '@/components/brand/logo';
import { TiletBand } from '@/components/brand/tilet';
import { Onboarding } from './onboarding';

export const metadata: Metadata = { title: 'Welcome', robots: { index: false } };

export default function OnboardingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <TiletBand />
      <div className="container-page py-6">
        <Logo />
      </div>
      <main id="main" className="container-page max-w-3xl flex-1 pb-16">
        <Suspense>
          <Onboarding />
        </Suspense>
      </main>
    </div>
  );
}
