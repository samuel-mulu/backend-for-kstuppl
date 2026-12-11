import type { Metadata } from 'next';
import { getPublicSettings } from '@/lib/api/server';
import { ContactForm } from './contact-form';

export const metadata: Metadata = { title: 'Contact', description: 'Send a message to the PERFECT KSTUPPL team.' };

export default async function ContactPage() {
  const { data: settings } = await getPublicSettings();
  const email = settings?.['platform.supportEmail'];
  return (
    <div className="container-page grid gap-12 py-14 lg:grid-cols-[1fr_1.2fr]">
      <div>
        <p className="eyebrow">Contact</p>
        <h1 className="mt-2 text-[34px] font-extrabold">Talk to the PERFECT KSTUPPL team</h1>
        <p className="mt-4 font-serif text-[18px] text-ink">Questions about learning, teaching, payments or partnerships? Send us a message and a member of the team will reply by email.</p>
        <dl className="mt-8 space-y-5 text-[15px]">
          {email && (
            <div>
              <dt className="font-semibold">Email</dt>
              <dd>
                <a href={`mailto:${email}`} className="text-jade">
                  {email}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt className="font-semibold">Already a learner?</dt>
            <dd className="text-muted">Sign in before writing so we can find your account faster. Never send your password.</dd>
          </div>
          <div>
            <dt className="font-semibold">Payment questions</dt>
            <dd className="text-muted">Include your order reference (shown in Orders &amp; payments) when asking about a payment or refund.</dd>
          </div>
        </dl>
      </div>
      <div className="border border-line bg-white p-6 sm:p-8">
        <ContactForm />
      </div>
    </div>
  );
}
