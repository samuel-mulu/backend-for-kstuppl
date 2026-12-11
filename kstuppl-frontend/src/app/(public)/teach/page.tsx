import { ClipboardCheck, FileVideo, GraduationCap, Send } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { TiletBand } from '@/components/brand/tilet';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Teach on PERFECT KSTUPPL', description: 'Apply to teach and publish reviewed courses for learners across Ethiopia.' };

export default function TeachPage() {
  return (
    <>
      <section className="bg-evergreen text-white">
        <div className="container-page py-14 lg:py-20">
          <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-gold">Teach</p>
          <h1 className="mt-3 max-w-3xl text-[36px] font-extrabold leading-tight text-white sm:text-[48px]">Share what you know with learners at every stage.</h1>
          <p className="mt-5 max-w-2xl font-serif text-[19px] text-white/85">Teachers, lecturers, trainers and professionals can apply to build courses on PERFECT KSTUPPL. Every course is reviewed before it is published.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild variant="gold" size="lg">
              <Link href="/account/teach">Apply to teach</Link>
            </Button>
            <Button asChild variant="secondary" size="lg" className="border-white/40 bg-transparent text-white hover:border-white hover:text-white">
              <Link href="/faq">Read the FAQ</Link>
            </Button>
          </div>
        </div>
        <TiletBand tone="dark" />
      </section>
      <section className="container-page py-14">
        <h2 className="text-[28px] font-extrabold">How it works</h2>
        <ol className="mt-8 grid gap-px border border-line bg-line md:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Send, title: 'Apply', body: 'Tell us about your expertise and what you would like to teach. Our team reviews each application.' },
            { icon: FileVideo, title: 'Build', body: 'Use the guided course builder: course details, classification, price, sections, video and reading lessons, resources, quizzes and assignments.' },
            { icon: ClipboardCheck, title: 'Submit for review', body: 'The builder checks that your course is complete. Our team then reviews it and either publishes it or explains what to change.' },
            { icon: GraduationCap, title: 'Teach', body: 'Answer learners through announcements, grade assignments with feedback, and follow progress and revenue in your analytics.' },
          ].map((s, i) => (
            <li key={s.title} className="bg-white p-6">
              <div className="flex items-center justify-between">
                <s.icon className="size-7 text-jade" aria-hidden />
                <span className="font-serif text-[26px] italic text-gold">{i + 1}</span>
              </div>
              <h3 className="mt-5 text-[18px] font-bold">{s.title}</h3>
              <p className="mt-2 text-[15px] text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          <div>
            <h2 className="text-[22px] font-bold">What we look for</h2>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-[15.5px]">
              <li>Clear learning outcomes and a logical structure.</li>
              <li>Original teaching: explanations, worked examples, resources and assessments.</li>
              <li>Videos you have the right to use, hosted on YouTube as public or unlisted.</li>
              <li>Accurate, respectful content appropriate for the stated education level.</li>
            </ul>
          </div>
          <div>
            <h2 className="text-[22px] font-bold">Pricing your course</h2>
            <p className="mt-4 text-[15.5px]">You can publish free courses or set a price in birr within the range PERFECT KSTUPPL allows. Learners pay once for lifetime access to the course.</p>
          </div>
        </div>
      </section>
    </>
  );
}
