import { ArrowRight, BadgeCheck, BookOpenCheck, ClipboardList, Compass, Languages, PlayCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { CategoryScene } from '@/components/brand/category-scene';
import { Ornament, TiletBand } from '@/components/brand/tilet';
import { CatalogSearch } from '@/components/shared/catalog-search';
import { CourseGrid } from '@/components/shared/course-card';
import { Button } from '@/components/ui/button';
import type { CourseCard, LearningPathSummary } from '@/lib/api/types';
import { getTaxonomy, tryPage } from '@/lib/api/server';
import { money } from '@/lib/utils/format';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export default async function HomePage() {
  const t = await getTranslations('home');
  const tc = await getTranslations('common');
  const [{ data: taxonomy }, featured, newest, free, paths] = await Promise.all([
    getTaxonomy(),
    tryPage<CourseCard>('courses', { featured: true, limit: 6 }),
    tryPage<CourseCard>('courses', { sort: 'newest', limit: 6 }),
    tryPage<CourseCard>('courses', { price: 'free', sort: 'popular', limit: 9 }),
    tryPage<LearningPathSummary>('learning-paths', { limit: 3 }),
  ]);
  const categories = taxonomy.categories.filter((c) => !c.parentId && c.isActive);
  // Featured first, topped up with the newest so the three-column grid has no gaps; the free section
  // then skips anything already shown above, so no course appears twice on the page.
  const showcase = unique([...featured.data.data, ...newest.data.data]).slice(0, 6);
  const shown = new Set(showcase.map((c) => c.id));
  const freeCourses = free.data.data.filter((c) => !shown.has(c.id)).slice(0, 3);
  const totalCourses = newest.data.meta.total;
  const languages = taxonomy.languages.filter((l) => l.isActive);

  const steps = [
    { icon: Compass, key: 'discover' },
    { icon: PlayCircle, key: 'learn' },
    { icon: ClipboardList, key: 'practise' },
    { icon: BadgeCheck, key: 'certify' },
  ] as const;
  const commitments = [
    { icon: BookOpenCheck, key: 'reviewed' },
    { icon: Languages, key: 'language' },
    { icon: ShieldCheck, key: 'certificates' },
    { icon: BadgeCheck, key: 'prices' },
  ] as const;

  return (
    <>
      {/* ───── Hero ───── */}
      <section className="relative border-b border-line">
        <div className="container-page grid gap-12 py-14 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div className="flex flex-col justify-center">
            <p className="eyebrow mb-5">{t('eyebrow')}</p>
            <h1 className="max-w-[15ch] text-display font-extrabold tracking-[-0.03em] text-evergreen">{t('title')}</h1>
            <span className="rule-gold my-7" />
            <p className="max-w-xl font-serif text-[19px] leading-relaxed text-ink sm:text-[21px]">{t('lead')}</p>
            <CatalogSearch large className="mt-9 max-w-xl" />
            {/* One clear next step besides searching; the free route stays visible but quieter. */}
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Button asChild size="lg">
                <Link href="/courses">
                  {t('browse')} <ArrowRight />
                </Link>
              </Button>
              <Link href="/free" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-jade no-underline hover:underline">
                {t('orFree')} <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>

          {/* Editorial "table of contents" of the education stages, from the live taxonomy. */}
          <div className="relative self-center border border-line bg-white">
            {/* The photograph leads; the contents title sits on it, and the stage list below stays compact. */}
            <div className="relative">
              <CategoryScene slug="hero" className="aspect-[4/3]" sizes="(min-width: 1024px) 540px, 100vw" preload />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-evergreen via-evergreen/80 to-transparent px-6 pb-5 pt-16">
                <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">{t('contents')}</p>
                <p className="mt-1 font-serif text-[22px] text-white">{t('everyStage')}</p>
              </div>
            </div>
            <ol className="grid divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0">
              {categories.slice(0, 9).map((c, i) => (
                <li key={c.id} className="sm:border-b sm:border-line sm:odd:border-r">
                  <Link href={`/categories/${c.slug}`} className="group flex items-baseline gap-3 px-5 py-2.5 no-underline hover:bg-jade-50">
                    <span className="w-7 shrink-0 font-serif text-[13px] italic text-gold">{ROMAN[i]}</span>
                    <span className="flex-1 font-heading text-[14px] font-semibold leading-snug text-ink group-hover:text-jade">{c.name}</span>
                    {!c.publishedCourses && <span className="shrink-0 text-[11px] text-muted">{t('comingSoon')}</span>}
                  </Link>
                </li>
              ))}
              {/* An odd number of stages leaves the two-column grid one cell short: point to the full list there. */}
              {categories.slice(0, 9).length % 2 === 1 && (
                <li className="hidden sm:block sm:border-b sm:border-line">
                  <Link href="/categories" className="flex h-full items-center gap-1.5 px-5 py-2.5 text-[14px] font-semibold text-jade no-underline hover:bg-jade-50">
                    {t('allLevels')} <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </li>
              )}
              {!categories.length && <li className="px-6 py-8 text-[15px] text-muted">{t('catalogueEmpty')}</li>}
            </ol>
          </div>
        </div>
        <TiletBand />
      </section>

      {/* ───── Featured / newest courses ───── */}
      <section className="container-page py-16 lg:py-20">
        <SectionTitle
          eyebrow={featured.data.data.length ? t('featured') : t('recent')}
          title={t('coursesTitle')}
          link={{ href: '/courses', label: totalCourses ? t('allCourses', { count: totalCourses }) : t('catalogue') }}
        />
        {showcase.length ? (
          <CourseGrid courses={showcase} />
        ) : (
          <div className="border border-dashed border-line-strong bg-white px-6 py-12 text-center">
            <p className="font-serif text-[20px] text-ink">{t('emptyTitle')}</p>
            <p className="mx-auto mt-2 max-w-lg text-muted">{t('emptyBody')}</p>
            <Button asChild className="mt-6">
              <Link href="/register">{t('createAccount')}</Link>
            </Button>
          </div>
        )}
      </section>

      {/* ───── Education levels ───── */}
      {categories.length > 0 && (
        <section className="border-y border-line bg-white">
          <div className="container-page py-16 lg:py-20">
            <SectionTitle eyebrow={t('levelsEyebrow')} title={t('levelsTitle')} link={{ href: '/categories', label: t('allLevels') }} />
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {categories.map((c) => (
                <Link key={c.id} href={`/categories/${c.slug}`} className="group flex flex-col overflow-hidden border border-line bg-paper no-underline transition-colors hover:border-jade">
                  <CategoryScene slug={c.slug} className="aspect-[16/9] border-b border-line" />
                  <span className="flex flex-1 flex-col p-6">
                    <span className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">{c.audience}</span>
                    <h3 className="mt-2 text-[20px] font-bold text-ink group-hover:text-jade">{c.name}</h3>
                    <span className="mt-2 line-clamp-3 text-[15px] text-muted">{c.description}</span>
                    <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[14px] font-semibold text-jade">
                      {c.publishedCourses ? t('exploreCourses', { count: c.publishedCourses }) : t('planned')} <ArrowRight className="size-4" aria-hidden />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ───── How learning works ───── */}
      <section className="container-page py-16 lg:py-20">
        <SectionTitle eyebrow={t('howEyebrow')} title={t('howTitle')} />
        <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          {steps.map((s, i) => (
            <li key={s.key} className="border-t-2 border-gold pt-6">
              <div className="flex items-center justify-between">
                <s.icon className="size-7 text-jade" aria-hidden />
                <span className="font-serif text-[28px] italic text-gold/80">{i + 1}</span>
              </div>
              <h3 className="mt-5 text-[19px] font-bold">{t(`steps.${s.key}.title`)}</h3>
              <p className="mt-2 text-[15px] text-muted">{t(`steps.${s.key}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ───── Learning paths ───── */}
      {paths.data.data.length > 0 && (
        <section className="border-y border-line bg-white">
          <div className="container-page py-16 lg:py-20">
            <SectionTitle eyebrow={t('pathsEyebrow')} title={t('pathsTitle')} link={{ href: '/paths', label: t('allPaths') }} />
            <div className="grid gap-5 lg:grid-cols-3">
              {paths.data.data.map((p) => (
                <Link key={p.id} href={`/paths/${p.slug}`} className="group flex flex-col border border-line bg-paper p-6 no-underline hover:border-jade">
                  <span className="eyebrow">{p.category?.name ?? t('pathFallback')}</span>
                  <h3 className="mt-2 text-[20px] font-bold text-ink group-hover:text-jade">{p.title}</h3>
                  <span className="mt-2 line-clamp-3 text-[15px] text-muted">{p.summary}</span>
                  <span className="mt-auto pt-5 text-[14px] text-ink">
                    {tc('courses', { count: p.courseCount ?? p.courses.length })} · {p.totalPriceMinor ? money(p.totalPriceMinor) : tc('free')}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ───── Free learning ───── */}
      {freeCourses.length > 0 && (
        <section className="container-page py-16 lg:py-20">
          <SectionTitle eyebrow={t('freeEyebrow')} title={t('freeTitle')} link={{ href: '/free', label: t('allFree') }} />
          <CourseGrid courses={freeCourses} />
        </section>
      )}

      {/* ───── Trust & principles ───── */}
      <section className="bg-evergreen text-white">
        <TiletBand tone="dark" />
        <div className="container-page grid gap-10 py-16 lg:grid-cols-3 lg:py-20">
          <div>
            <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-gold">{t('commitmentsEyebrow')}</p>
            <h2 className="mt-3 text-[30px] font-extrabold leading-tight text-white">{t('commitmentsTitle')}</h2>
          </div>
          <ul className="grid gap-8 sm:grid-cols-2 lg:col-span-2">
            {commitments.map((c) => (
              <li key={c.key} className="flex gap-4">
                <c.icon className="mt-1 size-6 shrink-0 text-gold" aria-hidden />
                <div>
                  <h3 className="text-[17px] font-bold text-white">{t(`commitments.${c.key}.title`)}</h3>
                  <p className="mt-1.5 text-[15px] text-white/75">
                    {t(`commitments.${c.key}.body`, { languages: languages.length ? languages.map((l) => l.name).join(', ') : t('severalLanguages') })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ───── Teach & verify ───── */}
      <section className="container-page grid gap-5 py-16 md:grid-cols-2 lg:py-20">
        <div className="border border-line bg-white p-8">
          <p className="eyebrow">{t('teachEyebrow')}</p>
          <h2 className="mt-2 text-[26px] font-extrabold">{t('teachTitle')}</h2>
          <p className="mt-3 text-[16px] text-muted">{t('teachBody')}</p>
          <Button asChild variant="dark" className="mt-6">
            <Link href="/teach">{t('teachAction')}</Link>
          </Button>
        </div>
        <div className="border border-line bg-white p-8">
          <p className="eyebrow">{t('verifyEyebrow')}</p>
          <h2 className="mt-2 text-[26px] font-extrabold">{t('verifyTitle')}</h2>
          <p className="mt-3 text-[16px] text-muted">{t('verifyBody')}</p>
          <Button asChild variant="secondary" className="mt-6">
            <Link href="/verify">{t('verifyAction')}</Link>
          </Button>
        </div>
      </section>
    </>
  );
}

function SectionTitle({ eyebrow, title, link }: { eyebrow: string; title: string; link?: { href: string; label: string } }) {
  return (
    <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow mb-2 flex items-center gap-2">
          <Ornament /> {eyebrow}
        </p>
        <h2 className="text-[28px] font-extrabold leading-tight sm:text-[34px]">{title}</h2>
      </div>
      {link && (
        <Link href={link.href} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-jade no-underline hover:underline">
          {link.label} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}

function unique(courses: CourseCard[]) {
  const seen = new Set<string>();
  return courses.filter((c) => !seen.has(c.id) && seen.add(c.id));
}
