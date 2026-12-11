import { Award, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { CourseCover } from '@/components/shared/course-cover';
import { Badge, Progress } from '@/components/ui/display';
import type { Enrollment } from '@/lib/api/types';

export function EnrollmentCard({ e }: { e: Enrollment }) {
  const t = useTranslations('learning');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (
    <article className="flex flex-col border border-line bg-white">
      <Link href={`/learn/${e.course.slug}`} className="no-underline" tabIndex={-1} aria-hidden>
        <CourseCover title={e.course.title} src={e.course.thumbnailUrl} category={e.course.primaryCategory?.name} />
      </Link>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-[17px] font-bold leading-snug">
          <Link href={`/learn/${e.course.slug}`} className="text-ink no-underline hover:text-jade">
            {e.course.title}
          </Link>
        </h3>
        <p className="mt-1 text-[14px] text-muted">{e.course.instructor.name}</p>
        <div className="mt-auto pt-5">
          <div className="mb-2 flex items-center justify-between text-[13px]">
            <span className="font-semibold text-ink">{e.completedAt ? t('statCompleted') : t('percentComplete', { percent: e.progressPercent })}</span>
            {e.lastAccessedAt && <span className="text-muted">{format.relativeTime(new Date(e.lastAccessedAt), now)}</span>}
          </div>
          <Progress value={e.progressPercent} label={t('progressOf', { title: e.course.title })} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <Link href={`/learn/${e.course.slug}`} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-jade no-underline hover:underline">
              <PlayCircle className="size-4" aria-hidden /> {e.completedAt ? t('reviewCourse') : e.progressPercent ? t('continue') : t('start')}
            </Link>
            {e.certificate && !e.certificate.revokedAt && (
              <Badge tone="gold">
                <Award className="size-3.5" aria-hidden /> {t('certificate')}
              </Badge>
            )}
            {e.course.status !== 'PUBLISHED' && <Badge tone="neutral">{t('beingUpdated')}</Badge>}
          </div>
        </div>
      </div>
    </article>
  );
}
