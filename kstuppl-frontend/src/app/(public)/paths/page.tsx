import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, PageHeader } from '@/components/ui/display';
import type { LearningPathSummary } from '@/lib/api/types';
import { tryPage } from '@/lib/api/server';
import { money, plural } from '@/lib/utils/format';

export const metadata: Metadata = { title: 'Learning paths', description: 'Guided sequences of courses that build towards a goal.' };

export default async function PathsPage() {
  const { data, failed } = await tryPage<LearningPathSummary>('learning-paths', { limit: 50 });
  return (
    <div className="container-page py-12">
      <PageHeader eyebrow="Learning paths" title="Follow a guided sequence" description="Learning paths group reviewed courses in a recommended order so you can build towards a qualification, an exam or a career goal." />
      {data.data.length ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {data.data.map((p) => (
            <Link key={p.id} href={`/paths/${p.slug}`} className="group flex flex-col border border-line bg-white no-underline hover:border-jade">
              <div className="border-b border-line p-6">
                <p className="eyebrow">{[p.category?.name, p.educationLevel?.name].filter(Boolean).join(' · ') || 'Learning path'}</p>
                <h2 className="mt-2 text-[22px] font-bold text-ink group-hover:text-jade">{p.title}</h2>
                <p className="mt-2 text-[15px] text-muted">{p.summary}</p>
              </div>
              <ol className="flex-1 space-y-2 p-6">
                {p.courses.slice(0, 5).map((c, i) => (
                  <li key={c.id} className="flex gap-3 text-[14.5px] text-ink">
                    <span className="w-5 shrink-0 font-serif italic text-gold">{i + 1}</span>
                    <span className="flex-1">{c.title}</span>
                    {!c.isRequired && <span className="text-[12px] text-muted">Optional</span>}
                  </li>
                ))}
                {p.courses.length > 5 && <li className="pl-8 text-[13px] text-muted">and {p.courses.length - 5} more</li>}
              </ol>
              <p className="border-t border-line px-6 py-4 text-[14px] text-muted">
                {plural(p.courseCount ?? p.courses.length, 'course')} · {p.totalPriceMinor ? `${money(p.totalPriceMinor)} if bought separately` : 'All courses free'}
              </p>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          title={failed ? 'Learning paths are temporarily unavailable' : 'Learning paths are being prepared'}
          description={failed ? 'Please refresh the page in a moment.' : 'Our academic team publishes a path once at least two of its courses have passed review. Meanwhile, explore individual courses.'}
          action={
            <Link href="/courses" className="font-semibold text-jade">
              Browse courses
            </Link>
          }
        />
      )}
    </div>
  );
}
