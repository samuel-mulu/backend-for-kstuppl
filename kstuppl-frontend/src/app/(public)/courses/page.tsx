import type { Metadata } from 'next';
import { CatalogView, type CatalogParams } from '@/components/shared/catalog-view';
import { PageHeader } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Courses', description: 'Search reviewed courses across every education level, subject and language.' };

export default async function CoursesPage({ searchParams }: { searchParams: Promise<CatalogParams> }) {
  const params = await searchParams;
  return (
    <div className="container-page py-12">
      <PageHeader eyebrow="Course catalogue" title="Find your next course" description="Every course is reviewed by the PERFECT KSTUPPL academic team before publication." />
      <CatalogView params={params} basePath="/courses" />
    </div>
  );
}
