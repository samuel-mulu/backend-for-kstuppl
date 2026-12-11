import type { MetadataRoute } from 'next';
import { getTaxonomy, tryPage } from '@/lib/api/server';
import type { CourseCard, LearningPathSummary } from '@/lib/api/types';

/** Rebuilt hourly from the live catalogue. If the API is unreachable the static pages are still listed. */
export const revalidate = 3600;

const origin = (process.env.APP_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, '');
const STATIC_PAGES = ['', '/courses', '/categories', '/paths', '/free', '/pricing', '/teach', '/about', '/faq', '/contact', '/verify', '/terms', '/privacy'];

/** Reads every page of a public list (the API caps a page at 100 items). */
async function all<T>(path: string, maxPages = 50) {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, failed } = await tryPage<T>(path, { page, limit: 100 }, revalidate);
    items.push(...data.data);
    if (failed || page >= data.meta.totalPages) break;
  }
  return items;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [courses, paths, { data: taxonomy }] = await Promise.all([all<CourseCard>('courses'), all<LearningPathSummary>('learning-paths'), getTaxonomy()]);
  return [
    ...STATIC_PAGES.map((p) => ({ url: `${origin}${p}`, changeFrequency: 'weekly' as const, priority: p === '' ? 1 : 0.5 })),
    ...taxonomy.categories.filter((c) => c.isActive).map((c) => ({ url: `${origin}/categories/${c.slug}`, changeFrequency: 'weekly' as const, priority: 0.6 })),
    ...courses.map((c) => ({ url: `${origin}/courses/${c.slug}`, lastModified: c.publishedAt ?? undefined, changeFrequency: 'weekly' as const, priority: 0.8 })),
    ...paths.map((p) => ({ url: `${origin}/paths/${p.slug}`, changeFrequency: 'weekly' as const, priority: 0.7 })),
  ];
}
