import type { Metadata } from 'next';
import Link from 'next/link';
import { CategoryScene } from '@/components/brand/category-scene';
import { TiletBand } from '@/components/brand/tilet';
import { CatalogView, type CatalogParams } from '@/components/shared/catalog-view';
import { Notice } from '@/components/ui/display';
import type { Category, EducationLevel, Subject } from '@/lib/api/types';
import { getOr404 } from '@/lib/api/server';

interface CategoryPage extends Category {
  parent: { name: string; slug: string } | null;
  children: Category[];
  levels: EducationLevel[];
  subjects: Subject[];
}

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<CatalogParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const data = await getOr404<CategoryPage>(`categories/${encodeURIComponent(slug)}`, 300);
    return { title: data.name, description: data.description };
  } catch {
    return { title: 'Education level' };
  }
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const data = await getOr404<CategoryPage>(`categories/${encodeURIComponent(slug)}`, 300);
  const sp = await searchParams;
  const guardian = data.slug.startsWith('kids');
  return (
    <>
      <section className="border-b border-line bg-white">
        <div className="container-page grid items-center gap-8 py-12 lg:grid-cols-[1fr_0.8fr]">
          <div>
          <nav className="mb-4 text-[13px] text-muted" aria-label="Breadcrumb">
            <Link href="/categories">Education levels</Link> <span className="mx-1.5">/</span> {data.name}
          </nav>
          <p className="eyebrow">{data.audience}</p>
          <h1 className="mt-2 text-[34px] font-extrabold sm:text-[42px]">{data.name}</h1>
          <p className="mt-3 max-w-3xl font-serif text-[18px] text-ink">{data.description}</p>
          {data.levels.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {data.levels.map((l) => (
                <Link key={l.id} href={`/categories/${data.slug}?level=${l.slug}`} className="border border-line-strong bg-paper px-3 py-1.5 text-[14px] font-medium text-ink no-underline hover:border-jade hover:text-jade">
                  {l.name}
                </Link>
              ))}
            </div>
          )}
          {guardian && (
            <Notice tone="gold" className="mt-6 max-w-3xl" title="For parents, guardians and teachers">
              Early-learning courses are designed to be used with an adult. Accounts are held by parents, guardians or teachers aged 18 or over; children do not create their own accounts.
            </Notice>
          )}
          </div>
          <CategoryScene slug={data.slug} className="aspect-[4/3] border border-line" sizes="(min-width: 1024px) 540px, 100vw" preload />
        </div>
        <TiletBand />
      </section>
      <div className="container-page py-10">
        <CatalogView params={sp} fixed={{ category: data.slug }} basePath={`/categories/${data.slug}`} />
      </div>
    </>
  );
}
