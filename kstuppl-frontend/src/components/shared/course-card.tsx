import { BookOpen, Clock, Star, Users } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { CourseCard as Course } from '@/lib/api/types';
import { cn, money } from '@/lib/utils/format';
import { useDuration } from '@/lib/utils/use-duration';
import { CourseCover } from './course-cover';

export function CourseCard({ course, className }: { course: Course; className?: string }) {
  const t = useTranslations('common');
  const duration = useDuration();
  const difficulty = t(`difficulty.${course.difficulty}`);
  return (
    <article className={cn('group relative flex flex-col border border-line bg-white transition-shadow hover:shadow-md', className)}>
      <CourseCover title={course.title} src={course.thumbnailUrl} category={course.primaryCategory?.name} />
      <div className="flex flex-1 flex-col p-5">
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-jade">{[course.primaryCategory?.name, course.educationLevel?.name].filter(Boolean).join(' · ') || difficulty}</p>
        <h3 className="text-[18px] font-bold leading-snug">
          <Link href={`/courses/${course.slug}`} className="text-ink no-underline after:absolute after:inset-0 group-hover:text-jade">
            {course.title}
          </Link>
        </h3>
        {course.subtitle && <p className="mt-1.5 line-clamp-2 text-[14.5px] text-muted">{course.subtitle}</p>}
        <p className="mt-3 text-[14px] text-ink">{course.instructor.name}</p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="size-3.5" aria-hidden /> {t('lessons', { count: course.lessonCount })}
          </span>
          {course.durationMinutes > 0 && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden /> {duration(course.durationMinutes)}
            </span>
          )}
          {course.enrollmentCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" aria-hidden /> {t('learners', { count: course.enrollmentCount })}
            </span>
          )}
          {course.rating.count > 0 && (
            <span className="inline-flex items-center gap-1">
              <Star className="size-3.5 fill-gold text-gold" aria-hidden /> {course.rating.average.toFixed(1)} ({course.rating.count})
            </span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between pt-5">
          <span className={cn('font-heading text-[17px] font-bold', course.priceMinor === 0 ? 'text-jade' : 'text-ink')}>{money(course.priceMinor, { free: t('free') })}</span>
          <span className="text-[12px] text-muted">{difficulty}</span>
        </div>
      </div>
    </article>
  );
}

export function CourseGrid({ courses, className }: { courses: Course[]; className?: string }) {
  return <div className={cn('grid gap-5 sm:grid-cols-2 lg:grid-cols-3', className)}>{courses.map((c) => <CourseCard key={c.id} course={c} />)}</div>;
}
