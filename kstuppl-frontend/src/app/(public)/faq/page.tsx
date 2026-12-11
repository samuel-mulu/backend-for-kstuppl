import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Frequently asked questions' };

const FAQ: { group: string; items: { q: string; a: React.ReactNode }[] }[] = [
  {
    group: 'Learning',
    items: [
      { q: 'Do I need an account to learn?', a: 'You can browse the catalogue and watch free preview lessons without an account. To enroll, track progress, take assessments and earn certificates, create a free learner account.' },
      { q: 'Can I study at my own pace?', a: 'Yes. Courses are self-paced and your progress is saved, including where you stopped in a video. Some courses unlock lessons in order; this is shown on the course page.' },
      { q: 'How do I complete a course?', a: 'Complete every required lesson, pass the required quizzes and receive a passing grade on required assignments. Your course page shows exactly what remains.' },
      { q: 'Which languages are courses taught in?', a: 'Each course states its teaching language. The website itself is available in English, Amharic and Tigrinya.' },
    ],
  },
  {
    group: 'Payments',
    items: [
      { q: 'How do I pay for a course?', a: 'Paid courses are bought with a one-time payment in Ethiopian birr through Chapa, which supports Telebirr, CBE Birr, bank cards and other local methods. Access opens once the payment is confirmed.' },
      { q: 'I paid but my course is not open. What should I do?', a: 'Open Orders & payments in your dashboard and choose “Check payment status”. If the payment provider confirms the payment, access opens immediately. If not, contact us with your order reference.' },
      { q: 'Can I get a refund?', a: 'You can request a refund from Orders & payments within the refund period shown on the pricing page. Approved refunds are returned through the payment provider and access to the course ends.' },
    ],
  },
  {
    group: 'Certificates',
    items: [
      { q: 'Are certificates accredited?', a: 'Certificates confirm completion of a PERFECT KSTUPPL course. They are not accredited academic degrees unless a course explicitly states an existing accreditation.' },
      { q: 'How can an employer check my certificate?', a: <>Every certificate has a verification code and QR link. Anyone can check it on the <Link href="/verify">verification page</Link>. You decide whether your full name or only your initials are shown.</> },
    ],
  },
  {
    group: 'Teaching',
    items: [
      { q: 'How do I become an instructor?', a: <>Create an account and apply from <Link href="/teach">Teach on PERFECT KSTUPPL</Link>. Our team reviews every application.</> },
      { q: 'Can I use YouTube videos in my course?', a: 'Yes. Lessons use public or unlisted YouTube videos that you have the right to use. Your course should add original teaching value: explanations, resources, assessments and feedback.' },
    ],
  },
  {
    group: 'Accounts and privacy',
    items: [
      { q: 'Can children have accounts?', a: 'Accounts are for people aged 18 or over. Parents, guardians and teachers can use early-learning courses together with children.' },
      { q: 'How is my data used?', a: <>We use your data to provide your learning, payments and certificates. Read the <Link href="/privacy">privacy notice</Link> for details.</> },
    ],
  },
];

export default function FaqPage() {
  return (
    <div className="container-page max-w-4xl py-12">
      <PageHeader eyebrow="Help" title="Frequently asked questions" description={<>Cannot find what you need? <Link href="/contact" className="text-jade">Contact the team</Link>.</>} />
      <div className="space-y-10">
        {FAQ.map((g) => (
          <section key={g.group}>
            <h2 className="mb-3 text-[20px] font-bold">{g.group}</h2>
            <div className="divide-y divide-line border border-line bg-white">
              {g.items.map((i) => (
                <details key={i.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-heading text-[16px] font-semibold hover:bg-paper">
                    {i.q}
                    <span className="text-[20px] font-normal text-jade transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <div className="px-5 pb-5 text-[15.5px] leading-relaxed text-ink [&_a]:font-semibold [&_a]:text-jade">{i.a}</div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
