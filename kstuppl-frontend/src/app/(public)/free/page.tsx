import type { Metadata } from 'next';
import { CatalogView, type CatalogParams } from '@/components/shared/catalog-view';
import { PageHeader } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Free learning', description: 'Free courses on PERFECT KSTUPPL, open to every registered learner.' };

export default async function FreePage({ searchParams }: { searchParams: Promise<CatalogParams> }) {
  const params = await searchParams;
  return (
    <div className="container-page py-12">
      <PageHeader
        eyebrow="Free learning"
        title="Learn without paying"
        description="These courses are free for every registered learner. Free courses include the same lessons, assessments and certificates as paid courses, where the instructor has enabled certificates."
      />
      <CatalogView params={params} fixed={{ price: 'free' }} basePath="/free" />
    </div>
  );
}
