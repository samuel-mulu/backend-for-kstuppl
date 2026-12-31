'use client';

import { ArrowRight, BookOpen, Megaphone, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { CourseCover } from '@/components/shared/course-cover';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Progress, Skeleton, Stat } from '@/components/ui/display';
import { Markdown } from '@/components/ui/markdown';
import { ClassCheckIn } from '@/features/attendance/class-check-in';
import { EnrollmentCard } from '@/features/learner/enrollment-card';
import { useEnrollments, useMyAnnouncements, useMyCertificates, useMyPaths } from '@/features/learner/queries';
import { errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';

export default function LearnerHome() {
  const t = useTranslations('learning');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const relativeTime = (iso: string) => format.relativeTime(new Date(iso), now);
  const { data: me } = useMe();
  const enrollments = useEnrollments('all');
  const certificates = useMyCertificates();
  const paths = useMyPaths();
  const announcements = useMyAnnouncements();

  if (enrollments.isLoading) return <DashboardSkeleton />;
  if (enrollments.error) return <ErrorState message={errorMessage(enrollments.error)} onRetry={() => enrollments.refetch()} />;
  const all = enrollments.data ?? [];
  const active = all.filter((e) => !e.completedAt);
  const current = active[0];

  return (
    <>
      <PageHeader eyebrow={t('eyebrow')} title={me ? t('welcomeName', { name: me.name.split(' ')[0] }) : t('welcome')} />
      <ClassCheckIn className="mb-10" />
      {current ? (
        <section className="grid overflow-hidden border border-line bg-white md:grid-cols-[320px_1fr]" aria-labelledby="continue">
          <CourseCover title={current.course.title} src={current.course.thumbnailUrl} category={current.course.primaryCategory?.name} className="md:aspect-auto md:h-full" />
          <div className="p-6 sm:p-8">
            <p id="continue" className="eyebrow">
              {t('continueLearning')}
            </p>
            <h2 className="mt-2 text-[24px] font-extrabold">{current.course.title}</h2>
            {current.resumeLessonTitle && <p className="mt-2 text-[15px] text-muted">{t('nextLesson', { title: current.resumeLessonTitle })}</p>}
            <div className="mt-5 max-w-md">
              <Progress value={current.progressPercent} label={t('progress')} />
              <p className="mt-2 text-[13px] text-muted">
                {t('percentComplete', { percent: current.progressPercent })}
                {current.lastAccessedAt ? ` · ${t('lastStudied', { when: relativeTime(current.lastAccessedAt) })}` : ''}
              </p>
            </div>
            <Button asChild size="lg" className="mt-6">
              <Link href={`/learn/${current.course.slug}`}>
                <PlayCircle /> {current.progressPercent ? t('resume') : t('startCourse')}
              </Link>
            </Button>
          </div>
        </section>
      ) : (
        <EmptyState
          icon={<BookOpen className="size-6" />}
          title={all.length ? t('allDoneTitle') : t('notStartedTitle')}
          description={all.length ? t('allDoneBody') : t('notStartedBody')}
          action={
            <Button asChild>
              <Link href="/courses">{t('exploreCourses')}</Link>
            </Button>
          }
        />
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Stat label={t('statInProgress')} value={active.length} />
        <Stat label={t('statCompleted')} value={all.length - active.length} />
        <Stat label={t('statCertificates')} value={certificates.data?.filter((c) => !c.revokedAt).length ?? '–'} />
      </div>

      {active.length > 1 && (
        <section className="mt-12">
          <div className="mb-5 flex items-end justify-between">
            <h2 className="text-[22px] font-bold">{t('yourCourses')}</h2>
            <Link href="/learning/courses" className="inline-flex items-center gap-1 text-[14px] font-semibold text-jade">
              {t('allCourses')} <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {active.slice(1, 4).map((e) => (
              <EnrollmentCard key={e.id} e={e} />
            ))}
          </div>
        </section>
      )}

      <div className="mt-12 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-4 text-[20px] font-bold">{t('paths')}</h2>
          {paths.data?.length ? (
            <ul className="space-y-3">
              {paths.data.slice(0, 3).map((p) => (
                <li key={p.id} className="border border-line bg-white p-5">
                  <Link href={`/paths/${p.path.slug}`} className="font-heading text-[16px] font-bold text-ink hover:text-jade">
                    {p.path.title}
                  </Link>
                  <Progress value={p.progressPercent} className="mt-3" label={t('progressOf', { title: p.path.title })} />
                  <p className="mt-2 text-[13px] text-muted">
                    {t('pathProgress', { done: p.completedCourses, required: p.requiredCourses })}
                    {p.nextCourse ? ` · ${t('nextCourse', { title: p.nextCourse.title })}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border border-dashed border-line-strong bg-white p-5 text-[15px] text-muted">
              {t('pathsEmpty')}{' '}
              <Link href="/paths" className="font-semibold text-jade">
                {t('browsePaths')}
              </Link>
            </p>
          )}
        </section>
        <section>
          <h2 className="mb-4 flex items-center gap-2 text-[20px] font-bold">
            <Megaphone className="size-5 text-jade" aria-hidden /> {t('announcements')}
          </h2>
          {announcements.data?.length ? (
            <ul className="divide-y divide-line border border-line bg-white">
              {announcements.data.slice(0, 4).map((a) => (
                <li key={a.id} className="p-5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
                    {a.course ? a.course.title : 'PERFECT KSTUPPL'} · {relativeTime(a.createdAt)}
                  </p>
                  <h3 className="mt-1 text-[16px] font-bold">{a.title}</h3>
                  <Markdown className="mt-1 line-clamp-3 font-sans text-[14.5px] leading-relaxed [&_p]:my-1">{a.body}</Markdown>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border border-dashed border-line-strong bg-white p-5 text-[15px] text-muted">{t('announcementsEmpty')}</p>
          )}
        </section>
      </div>
    </>
  );
}

/** Same frame as the loaded dashboard: greeting, continue-learning card and the three counters. */
function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading your learning">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-9 w-72 max-w-full" />
      <div className="mt-8 grid border border-line bg-white md:grid-cols-[320px_1fr]">
        <Skeleton className="aspect-[16/9] md:aspect-auto md:h-full" />
        <div className="space-y-3 p-6 sm:p-8">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-2 w-full max-w-md" />
          <Skeleton className="h-11 w-40" />
        </div>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    </div>
  );
}
