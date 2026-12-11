import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { TiletBand } from '@/components/brand/tilet';
import { CourseCover } from '@/components/shared/course-cover';
import { Markdown } from '@/components/ui/markdown';
import type { LearningPathSummary } from '@/lib/api/types';
import { getOr404 } from '@/lib/api/server';
import { DIFFICULTY_LABEL, money, plural } from '@/lib/utils/format';
import { PathActions } from './path-actions';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const p = await getOr404<LearningPathSummary>(`learning-paths/${encodeURIComponent(slug)}`);
    return { title: p.title, description: p.summary };
  } catch {
    return { title: 'Learning path' };
  }
}

export default async function PathPage({ params }: Props) {
  const { slug } = await params;
  const path = await getOr404<LearningPathSummary>(`learning-paths/${encodeURIComponent(slug)}`);
  return (
    <>
      <section className="bg-evergreen text-white">
        <div className="container-page py-12 lg:py-16">
          <nav className="mb-4 text-[13px] text-white/70" aria-label="Breadcrumb">
            <Link href="/paths" className="text-white/80">
              Learning paths
            </Link>
          </nav>
          <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-gold">{[path.category?.name, path.educationLevel?.name].filter(Boolean).join(' · ') || 'Learning path'}</p>
          <h1 className="mt-3 max-w-3xl text-[34px] font-extrabold leading-tight text-white sm:text-[42px]">{path.title}</h1>
          <p className="mt-4 max-w-2xl font-serif text-[19px] text-white/85">{path.summary}</p>
          <p className="mt-5 text-[14px] text-white/75">
            {plural(path.courses.length, 'course')} · {path.totalPriceMinor ? `${money(path.totalPriceMinor)} total if every course is purchased` : 'All courses are free'}
          </p>
        </div>
        <TiletBand tone="dark" />
      </section>
      <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-10">
          {path.outcomes.length > 0 && (
            <section className="border border-line bg-white p-6">
              <h2 className="text-[20px] font-bold">What this path prepares you for</h2>
              <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {path.outcomes.map((o) => (
                  <li key={o} className="flex gap-2 text-[15px]">
                    <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-jade" aria-hidden /> {o}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2 className="text-[22px] font-bold">Courses in order</h2>
            <ol className="mt-5 space-y-4">
              {path.courses.map((c, i) => (
                <li key={c.id} className="grid gap-4 border border-line bg-white p-4 sm:grid-cols-[48px_180px_1fr]">
                  <span className="font-serif text-[30px] italic leading-none text-gold">{i + 1}</span>
                  <CourseCover title={c.title} src={c.thumbnailUrl} className="hidden sm:flex" />
                  <div>
                    <Link href={`/courses/${c.slug}`} className="font-heading text-[18px] font-bold text-ink hover:text-jade">
                      {c.title}
                    </Link>
                    {c.subtitle && <p className="mt-1 text-[14.5px] text-muted">{c.subtitle}</p>}
                    <p className="mt-2 text-[13px] text-muted">
                      {c.instructor.name} · {plural(c.lessonCount, 'lesson')} · {DIFFICULTY_LABEL[c.difficulty]} · {money(c.priceMinor)}
                      {!c.isRequired && ' · Optional'}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {path.description && (
            <section>
              <h2 className="text-[22px] font-bold">About this path</h2>
              <Markdown className="mt-3">{path.description}</Markdown>
            </section>
          )}
        </div>
        <aside>
          <PathActions pathId={path.id} slug={path.slug} />
        </aside>
      </div>
    </>
  );
}
