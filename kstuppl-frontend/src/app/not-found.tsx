import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { TiletBand } from '@/components/brand/tilet';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="container-page py-6">
        <Logo />
      </div>
      <main id="main" className="container-page flex flex-1 flex-col justify-center py-16">
        <p className="font-serif text-[64px] italic leading-none text-gold">404</p>
        <h1 className="mt-4 text-[34px] font-extrabold">This page is not in our catalogue</h1>
        <p className="mt-3 max-w-xl text-[17px] text-muted">The page may have moved, or the course may no longer be available. Try the course catalogue or return home.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/courses">Browse courses</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </main>
      <TiletBand />
    </div>
  );
}
