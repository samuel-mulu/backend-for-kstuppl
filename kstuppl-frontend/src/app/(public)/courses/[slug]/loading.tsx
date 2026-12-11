import { Skeleton } from '@/components/ui/display';

/** Mirrors the course page layout so the page does not jump when the course arrives. */
export default function CourseLoading() {
  return (
    <div role="status" aria-label="Loading course">
      <section className="bg-evergreen">
        <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_380px] lg:py-16">
          <div className="space-y-4" aria-hidden>
            <div className="h-3 w-40 animate-pulse bg-white/10" />
            <div className="h-11 w-4/5 animate-pulse bg-white/15" />
            <div className="h-11 w-3/5 animate-pulse bg-white/15" />
            <div className="h-5 w-2/3 animate-pulse bg-white/10" />
            <div className="flex gap-2 pt-2">
              <div className="h-6 w-24 animate-pulse bg-white/10" />
              <div className="h-6 w-20 animate-pulse bg-white/10" />
            </div>
          </div>
          <div className="border border-white/15 bg-white">
            <Skeleton className="aspect-[16/9] w-full" />
            <div className="space-y-3 px-6 py-5">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </div>
      </section>
      <div className="container-page grid gap-12 py-12 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    </div>
  );
}
