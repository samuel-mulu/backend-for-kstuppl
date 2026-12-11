import Link from 'next/link';
import { Suspense } from 'react';
import type { CourseCard } from '@/lib/api/types';
import { getTaxonomy, tryPage } from '@/lib/api/server';
import { plural } from '@/lib/utils/format';
import { ErrorState } from '@/components/ui/display';
import { CatalogFilters, SortSelect } from './catalog-filters';
import { CourseGrid } from './course-card';
import { CatalogSearch } from './catalog-search';

export type CatalogParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Server-rendered catalogue listing with URL-driven filters (shareable and indexable). */
export async function CatalogView({ params, fixed = {}, basePath }: { params: CatalogParams; fixed?: Record<string, string>; basePath: string }) {
  const page = Math.max(1, Number(one(params.page)) || 1);
  const query = {
    search: one(params.search),
    category: one(params.category),
    level: one(params.level),
    subject: one(params.subject),
    language: one(params.language),
    difficulty: one(params.difficulty),
    price: one(params.price),
    sort: one(params.sort) ?? 'newest',
    ...fixed,
    page,
    limit: 12,
  };
  const [{ data: taxonomy }, result] = await Promise.all([getTaxonomy(), tryPage<CourseCard>('courses', query)]);
  const { data, meta } = result.data;
  const hrefFor = (p: number) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (one(v) && k !== 'page') next.set(k, one(v)!);
    if (p > 1) next.set('page', String(p));
    const s = next.toString();
    return `${basePath}${s ? `?${s}` : ''}`;
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
      <aside aria-label="Filters">
        <Suspense>
          <CatalogFilters taxonomy={taxonomy} lockPrice={Boolean(fixed.price)} />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <CatalogSearch initial={query.search ?? ''} className="mb-5" />
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px] text-muted" aria-live="polite">
            {result.failed ? 'The catalogue is temporarily unavailable.' : `${plural(meta.total, 'course')}${query.search ? ` matching “${query.search}”` : ''}`}
          </p>
          <Suspense>
            <SortSelect />
          </Suspense>
        </div>
        {result.failed ? (
          <ErrorState message="We could not reach the course catalogue. Please refresh the page in a moment." />
        ) : data.length ? (
          <>
            <CourseGrid courses={data} className="lg:grid-cols-2 xl:grid-cols-3" />
            {meta.totalPages > 1 && (
              <nav className="mt-10 flex items-center justify-between border-t border-line pt-6 text-[15px]" aria-label="Pagination">
                {meta.page > 1 ? (
                  <Link href={hrefFor(meta.page - 1)} className="font-semibold text-jade">
                    ← Previous
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted">
                  Page {meta.page} of {meta.totalPages}
                </span>
                {meta.page < meta.totalPages ? (
                  <Link href={hrefFor(meta.page + 1)} className="font-semibold text-jade">
                    Next →
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </>
        ) : (
          <div className="border border-dashed border-line-strong bg-white px-6 py-14 text-center">
            <p className="font-serif text-[20px]">No courses match these choices yet.</p>
            <p className="mx-auto mt-2 max-w-md text-muted">Try removing a filter or searching for a broader subject. New courses are added after academic review.</p>
            <Link href={basePath} className="mt-5 inline-block font-semibold text-jade">
              Show all courses
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
