import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { TiletBand } from '@/components/brand/tilet';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/display';
import { getPublicSettings } from '@/lib/api/server';
import { money } from '@/lib/utils/format';

export const metadata: Metadata = { title: 'Pricing', description: 'Free courses and one-time course purchases in Ethiopian birr.' };

export default async function PricingPage() {
  const { data: s } = await getPublicSettings();
  const min = s?.['commerce.minCoursePriceMinor'];
  const max = s?.['commerce.maxCoursePriceMinor'];
  const refund = s?.['commerce.refundWindowDays'] ?? 7;
  return (
    <>
      <section className="border-b border-line bg-white">
        <div className="container-page py-12 lg:py-16">
          <p className="eyebrow">Pricing</p>
          <h1 className="mt-3 text-[34px] font-extrabold sm:text-[44px]">Simple, transparent prices in birr</h1>
          <p className="mt-4 max-w-2xl font-serif text-[19px]">Learn for free, or buy individual courses with a one-time payment. No subscriptions and no hidden fees.</p>
        </div>
        <TiletBand />
      </section>
      <div className="container-page py-12">
        <div className="grid gap-6 lg:grid-cols-2">
          <Plan
            name="Free courses"
            price="0 ETB"
            note="Always free"
            features={['Every lesson, quiz and assignment in the course', 'Progress tracking and resume', 'Certificate of completion where the instructor offers one', 'Available to every registered learner']}
            cta={{ href: '/free', label: 'Browse free courses' }}
          />
          <Plan
            name="Individual courses"
            price="Price per course"
            note={min && max ? `Courses are priced by their instructors between ${money(min)} and ${money(max)}, as set by PERFECT KSTUPPL.` : 'Each course shows its price in Ethiopian birr.'}
            features={['One-time payment, lifetime access to the course', 'Pay with Chapa: Telebirr, CBE Birr, bank cards and other local methods', `Refunds can be requested within ${refund} days of purchase`, 'Access is granted only after the payment is confirmed']}
            cta={{ href: '/courses', label: 'Explore the catalogue' }}
            highlight
          />
        </div>
        {s && !s.paymentsAvailable && (
          <Notice tone="gold" className="mt-8" title="Online payments are not open yet">
            Paid courses become available for purchase once online payments are enabled. Free courses are open now.
          </Notice>
        )}
        <div className="mt-12 border border-line bg-white p-8">
          <h2 className="text-[22px] font-bold">For schools, institutions and companies</h2>
          <p className="mt-2 max-w-3xl text-[16px] text-muted">Institutional packages, group enrollment, scholarships and corporate training are planned. If your organisation is interested, tell us what you need and we will be in touch as these options open.</p>
          <Button asChild variant="secondary" className="mt-5">
            <Link href="/contact">Contact the team</Link>
          </Button>
        </div>
      </div>
    </>
  );
}

function Plan({ name, price, note, features, cta, highlight }: { name: string; price: string; note: string; features: string[]; cta: { href: string; label: string }; highlight?: boolean }) {
  return (
    <div className={highlight ? 'border-2 border-evergreen bg-white p-8' : 'border border-line bg-white p-8'}>
      <h2 className="text-[20px] font-bold">{name}</h2>
      <p className="mt-4 font-heading text-[34px] font-extrabold text-evergreen">{price}</p>
      <p className="mt-2 text-[14.5px] text-muted">{note}</p>
      <ul className="mt-6 space-y-3">
        {features.map((f) => (
          <li key={f} className="flex gap-2.5 text-[15px]">
            <Check className="mt-0.5 size-[18px] shrink-0 text-jade" aria-hidden /> {f}
          </li>
        ))}
      </ul>
      <Button asChild className="mt-8" variant={highlight ? 'primary' : 'secondary'}>
        <Link href={cta.href}>{cta.label}</Link>
      </Button>
    </div>
  );
}
