import { Award, BookOpen, CheckCircle2, Clock, FileQuestion, FileText, Globe2, Layers, ListChecks, PlayCircle, Star, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { TiletBand } from '@/components/brand/tilet';
import { CourseCover } from '@/components/shared/course-cover';
import { Badge } from '@/components/ui/display';
import { Markdown } from '@/components/ui/markdown';
import type { CourseDetail } from '@/lib/api/types';
import { getOr404, getPublicSettings } from '@/lib/api/server';
import { formatDuration } from '@/lib/utils/use-duration';
import { EnrollPanel } from './enroll-panel';
import { MobileEnrollBar } from './mobile-enroll-bar';
import { PreviewButton } from './preview-button';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const course = await getOr404<CourseDetail>(`courses/${encodeURIComponent(slug)}`);
    // Only a real cover replaces the site-wide preview image (app/opengraph-image.jpg); an empty list would remove it.
    const cover = course.thumbnailUrl?.startsWith('http') ? course.thumbnailUrl : null;
    return {
      title: course.title,
      description: course.subtitle || course.description.slice(0, 160),
      ...(cover ? { openGraph: { siteName: 'PERFECT KSTUPPL', type: 'website', images: [cover] } } : {}),
    };
  } catch {
    return { title: 'Course' };
  }
}

const LESSON_ICON = { VIDEO: PlayCircle, ARTICLE: FileText, QUIZ: FileQuestion, ASSIGNMENT: ListChecks } as const;

export default async function CourseDetailPage({ params }: Props) {
  const { slug } = await params;
  const [course, { data: settings }] = await Promise.all([getOr404<CourseDetail>(`courses/${encodeURIComponent(slug)}`), getPublicSettings()]);
  const lessons = course.sections.flatMap((s) => s.lessons);
  const firstPreview = lessons.find((l) => l.isFreePreview);
  const quizzes = lessons.filter((l) => l.type === 'QUIZ').length;
  const assignments = lessons.filter((l) => l.type === 'ASSIGNMENT').length;
  const [t, tc, format] = await Promise.all([getTranslations('course'), getTranslations('common'), getFormatter()]);
  const duration = (minutes: number) => formatDuration(tc, minutes);
  const formatDate = (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' });

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: course.title,
    description: course.subtitle || course.description.slice(0, 300),
    provider: { '@type': 'Organization', name: 'PERFECT KSTUPPL', sameAs: process.env.APP_ORIGIN },
    inLanguage: course.language?.code,
    offers: { '@type': 'Offer', price: (course.priceMinor / 100).toFixed(2), priceCurrency: 'ETB', category: course.priceMinor ? 'Paid' : 'Free' },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <section className="bg-evergreen text-white">
        <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_380px] lg:py-16">
          <div>
            <nav className="mb-5 text-[13px] text-white/70" aria-label={t('breadcrumb')}>
              <Link href="/courses" className="text-white/80 hover:text-white">
                {t('courses')}
              </Link>
              {course.primaryCategory && (
                <>
                  <span className="mx-2">/</span>
                  <Link href={`/categories/${course.primaryCategory.slug}`} className="text-white/80 hover:text-white">
                    {course.primaryCategory.name}
                  </Link>
                </>
              )}
            </nav>
            <h1 className="text-[32px] font-extrabold leading-[1.1] text-white sm:text-[42px]">{course.title}</h1>
            {course.subtitle && <p className="mt-4 max-w-2xl font-serif text-[19px] leading-relaxed text-white/85">{course.subtitle}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-white/80">
              <span>
                {t.rich('by', { name: course.instructor.name, strong: (chunks) => <span className="font-semibold text-white">{chunks}</span> })}
              </span>
              {course.rating.count > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Star className="size-4 fill-gold text-gold" aria-hidden /> {course.rating.average.toFixed(1)} · {tc('reviews', { count: course.rating.count })}
                </span>
              )}
              {course.enrollmentCount > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Users className="size-4" aria-hidden /> {tc('learners', { count: course.enrollmentCount })}
                </span>
              )}
              <span>{t('updated', { date: formatDate(course.updatedAt) })}</span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {course.educationLevel && <Badge tone="gold">{course.educationLevel.name}</Badge>}
              {course.subject && <Badge tone="gold">{course.subject.name}</Badge>}
              <Badge tone="gold">{tc(`difficulty.${course.difficulty}`)}</Badge>
              {course.status !== 'PUBLISHED' && <Badge tone="warning">{t('notListed')}</Badge>}
            </div>
          </div>
          <div className="lg:row-span-2">
            <div id="enroll" className="scroll-mt-24 border border-white/15 bg-white text-ink shadow-lg lg:sticky lg:top-24">
              <CourseCover title={course.title} src={course.thumbnailUrl} category={course.primaryCategory?.name} />
              <EnrollPanel course={{ id: course.id, slug: course.slug, priceMinor: course.priceMinor, status: course.status, firstLessonPreview: firstPreview ? { id: firstPreview.id, title: firstPreview.title } : null }} paymentsAvailable={Boolean(settings?.paymentsAvailable)} refundDays={settings?.['commerce.refundWindowDays'] ?? 7} />
              <ul className="space-y-2.5 border-t border-line px-6 py-5 text-[14px]">
                <li className="flex items-center gap-2.5">
                  <BookOpen className="size-4 text-jade" aria-hidden /> {t('lessonsInSections', { lessons: lessons.length, sections: course.sections.length })}
                </li>
                {course.durationMinutes > 0 && (
                  <li className="flex items-center gap-2.5">
                    <Clock className="size-4 text-jade" aria-hidden /> {t('material', { duration: duration(course.durationMinutes) })}
                  </li>
                )}
                {(quizzes > 0 || assignments > 0) && (
                  <li className="flex items-center gap-2.5">
                    <ListChecks className="size-4 text-jade" aria-hidden /> {[quizzes && tc('quizzes', { count: quizzes }), assignments && tc('gradedAssignments', { count: assignments })].filter(Boolean).join(' · ')}
                  </li>
                )}
                {course.language && (
                  <li className="flex items-center gap-2.5">
                    <Globe2 className="size-4 text-jade" aria-hidden /> {t('taughtIn', { language: course.language.name })}
                  </li>
                )}
                <li className="flex items-center gap-2.5">
                  <Layers className="size-4 text-jade" aria-hidden /> {course.progression === 'SEQUENTIAL' ? t('sequential') : t('flexible')}
                </li>
                {course.certificateEnabled && (
                  <li className="flex items-center gap-2.5">
                    <Award className="size-4 text-jade" aria-hidden /> {t('certificate')}
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
        <TiletBand tone="dark" />
      </section>

      <div className="container-page grid gap-12 py-12 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-12">
          {course.outcomes.length > 0 && (
            <section className="border border-line bg-white p-6 sm:p-8">
              <h2 className="text-[22px] font-bold">{t('outcomes')}</h2>
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {course.outcomes.map((o) => (
                  <li key={o} className="flex gap-2.5 text-[15px]">
                    <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-jade" aria-hidden /> {o}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="text-[22px] font-bold">{t('curriculum')}</h2>
            <p className="mt-1 text-[15px] text-muted">
              {tc('sections', { count: course.sections.length })} · {tc('lessons', { count: lessons.length })}
              {course.durationMinutes ? ` · ${duration(course.durationMinutes)}` : ''}
            </p>
            <div className="mt-5 divide-y divide-line border border-line bg-white">
              {course.sections.map((s, si) => (
                <details key={s.id} open={si === 0} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 hover:bg-paper">
                    <span>
                      <span className="mr-3 font-serif italic text-gold">{si + 1}.</span>
                      <span className="font-heading text-[16px] font-bold">{s.title}</span>
                    </span>
                    <span className="shrink-0 text-[13px] text-muted">{tc('lessons', { count: s.lessons.length })}</span>
                  </summary>
                  <ul className="border-t border-line bg-paper/60">
                    {s.lessons.map((l) => {
                      const Icon = LESSON_ICON[l.type];
                      return (
                        <li key={l.id} className="flex items-center gap-3 px-5 py-3 text-[14.5px]">
                          <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                          <span className="flex-1">{l.title}</span>
                          {l.isFreePreview && <PreviewButton slug={course.slug} lessonId={l.id} title={l.title} />}
                          <span className="hidden text-[13px] text-muted sm:inline">{tc(`lessonType.${l.type}`)}</span>
                          {l.durationMinutes > 0 && <span className="w-16 text-right text-[13px] text-muted">{duration(l.durationMinutes)}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ))}
            </div>
          </section>

          {course.description && (
            <section>
              <h2 className="text-[22px] font-bold">{t('about')}</h2>
              <Markdown className="mt-3">{course.description}</Markdown>
            </section>
          )}

          {(course.requirements.length > 0 || course.prerequisites.length > 0) && (
            <section>
              <h2 className="text-[22px] font-bold">{t('beforeYouStart')}</h2>
              <ul className="mt-4 list-disc space-y-1.5 pl-5 text-[15.5px]">
                {course.requirements.map((r) => (
                  <li key={r}>{r}</li>
                ))}
                {course.prerequisites.map((p) => (
                  <li key={p.id}>
                    {t.rich('prerequisite', {
                      course: () => (
                        <Link href={`/courses/${p.slug}`} className="font-semibold text-jade">
                          {p.title}
                        </Link>
                      ),
                    })}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {course.audience && (
            <section>
              <h2 className="text-[22px] font-bold">{t('audience')}</h2>
              <p className="mt-3 text-[16px] text-ink">{course.audience}</p>
            </section>
          )}

          <section className="border-t border-line pt-10">
            <p className="eyebrow">{t('instructor')}</p>
            <h2 className="mt-2 text-[22px] font-bold">{course.instructor.name}</h2>
            {course.instructor.headline && <p className="mt-1 text-[15px] text-muted">{course.instructor.headline}</p>}
            {course.instructor.bio && <Markdown className="mt-4 text-[16px]">{course.instructor.bio}</Markdown>}
          </section>

          <section className="border-t border-line pt-10">
            <h2 className="text-[22px] font-bold">{t('reviews')}</h2>
            {course.reviews.length ? (
              <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                {course.reviews.map((r) => (
                  <li key={r.id} className="border border-line bg-white p-5">
                    <div className="flex items-center gap-1" aria-label={t('stars', { rating: r.rating })}>
                      {Array.from({ length: 5 }, (_, i) => (
                        <Star key={i} className={i < r.rating ? 'size-4 fill-gold text-gold' : 'size-4 text-line-strong'} aria-hidden />
                      ))}
                    </div>
                    {r.body && <p className="mt-3 text-[15px]">{r.body}</p>}
                    <p className="mt-3 text-[13px] text-muted">
                      {r.user.name} · {formatDate(r.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[15px] text-muted">{t('noReviews')}</p>
            )}
          </section>
        </div>
      </div>
      <MobileEnrollBar slug={course.slug} priceMinor={course.priceMinor} />
    </>
  );
}
