import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/display';
import { getTaxonomy } from '@/lib/api/server';
import { plural } from '@/lib/utils/format';

export const metadata: Metadata = { title: 'Education levels', description: 'From early learning to professional development: explore PERFECT KSTUPPL by education level.' };

export default async function CategoriesPage() {
  const { data: taxonomy } = await getTaxonomy();
  const categories = taxonomy.categories.filter((c) => c.isActive && !c.parentId);
  return (
    <div className="container-page py-12">
      <PageHeader eyebrow="Education levels" title="Every stage of learning, in one place" description="Choose a stage to see its grades, subjects and published courses." />
      <ol className="divide-y divide-line border border-line bg-white">
        {categories.map((c, i) => {
          const levels = taxonomy.levels.filter((l) => l.categoryId === c.id && l.isActive);
          return (
            <li key={c.id}>
              <Link href={`/categories/${c.slug}`} className="group grid gap-4 p-6 no-underline hover:bg-paper sm:grid-cols-[64px_1fr_auto] sm:items-center sm:p-8">
                <span className="font-serif text-[34px] italic leading-none text-gold">{String(i + 1).padStart(2, '0')}</span>
                <span>
                  <span className="block text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">{c.audience}</span>
                  <span className="mt-1 block font-heading text-[22px] font-bold text-ink group-hover:text-jade">{c.name}</span>
                  <span className="mt-2 block max-w-3xl text-[15px] text-muted">{c.description}</span>
                  {levels.length > 0 && <span className="mt-3 block text-[13px] text-ink">{levels.map((l) => l.name).join(' · ')}</span>}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-jade">
                  {c.publishedCourses ? plural(c.publishedCourses, 'course') : 'Courses coming'} <ArrowRight className="size-4" aria-hidden />
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
