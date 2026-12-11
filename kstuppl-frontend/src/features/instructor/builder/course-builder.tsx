'use client';

import { AlertTriangle, CheckCircle2, Eye } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingBlock, Notice, StatusBadge } from '@/components/ui/display';
import { COURSE_STATUS_LABEL, cn } from '@/lib/utils/format';
import { errorMessage } from '@/lib/api/client';
import { EDITABLE, type ManagedCourse } from '../types';
import { useManagedCourse } from '../use-course';
import { AnnouncementsStep } from './announcements-step';
import { BasicsStep } from './basics-step';
import { ClassificationStep } from './classification-step';
import { CurriculumStep } from './curriculum-step';
import { LearnersStep } from './learners-step';
import { MediaStep } from './media-step';
import { PricingStep } from './pricing-step';
import { SubmitStep } from './submit-step';

const STEPS = [
  { key: 'basics', label: 'Basic information', fields: ['title', 'description', 'outcomes'] },
  { key: 'classification', label: 'Classification', fields: ['classification'] },
  { key: 'pricing', label: 'Pricing & certificate', fields: ['price'] },
  { key: 'media', label: 'Cover & intro video', fields: [] },
  { key: 'curriculum', label: 'Curriculum & resources', fields: ['curriculum'] },
  { key: 'assessments', label: 'Assessments', fields: ['assessments'] },
  { key: 'submit', label: 'Preview & submit', fields: [] },
] as const;
const EXTRA = [
  { key: 'learners', label: 'Learners' },
  { key: 'announcements', label: 'Announcements' },
] as const;
type StepKey = (typeof STEPS)[number]['key'] | (typeof EXTRA)[number]['key'];

export function CourseBuilder({ courseId }: { courseId: string }) {
  const q = useManagedCourse(courseId);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const step = (params.get('step') as StepKey) ?? 'basics';
  const go = (s: StepKey) => router.replace(`${pathname}?step=${s}`, { scroll: false });

  if (q.isLoading) return <LoadingBlock rows={5} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const course = q.data;
  const editable = EDITABLE.includes(course.status);
  const issuesFor = (fields: readonly string[]) => course.readiness.filter((r) => fields.includes(r.field)).length;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href="/instructor/courses" className="text-[13px] font-semibold text-muted hover:text-jade">
            ← My courses
          </Link>
          <h1 className="mt-1 text-[26px] font-extrabold leading-tight sm:text-[30px]">{course.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={course.status} label={COURSE_STATUS_LABEL[course.status]} />
            <span className="text-[13px] text-muted">{course._count.enrollments} learners</span>
          </div>
        </div>
        <Button asChild variant="secondary">
          <Link href={`/learn/${course.slug}`} target="_blank">
            <Eye /> Preview as learner
          </Link>
        </Button>
      </div>
      <StatusNotice course={course} />

      <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Course builder steps" className="lg:sticky lg:top-24 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto border-b border-line pb-px lg:flex-col lg:border-b-0 lg:border-l">
            {STEPS.map((s, i) => {
              const issues = issuesFor(s.fields);
              const active = step === s.key;
              return (
                <li key={s.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => go(s.key)}
                    aria-current={active ? 'step' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-left text-[14px] lg:-ml-px lg:border-b-0 lg:border-l-2',
                      active ? 'border-jade font-semibold text-jade' : 'border-transparent text-ink hover:text-jade',
                    )}
                  >
                    <span className={cn('flex size-6 shrink-0 items-center justify-center text-[12px] font-bold', active ? 'bg-jade text-white' : 'bg-line text-muted')}>{i + 1}</span>
                    <span className="flex-1">{s.label}</span>
                    {s.fields.length > 0 && (issues ? <AlertTriangle className="size-4 text-warning" aria-label={`${issues} item(s) to complete`} /> : <CheckCircle2 className="size-4 text-success" aria-label="Complete" />)}
                  </button>
                </li>
              );
            })}
            <li className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted lg:block">Teaching</li>
            {EXTRA.map((s) => (
              <li key={s.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => go(s.key)}
                  aria-current={step === s.key ? 'step' : undefined}
                  className={cn('w-full whitespace-nowrap border-b-2 px-3 py-2.5 text-left text-[14px] lg:-ml-px lg:border-b-0 lg:border-l-2', step === s.key ? 'border-jade font-semibold text-jade' : 'border-transparent text-ink hover:text-jade')}
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0">
          {step === 'basics' && <BasicsStep course={course} editable={editable} onNext={() => go('classification')} />}
          {step === 'classification' && <ClassificationStep course={course} editable={editable} onNext={() => go('pricing')} />}
          {step === 'pricing' && <PricingStep course={course} editable={editable} onNext={() => go('media')} />}
          {step === 'media' && <MediaStep course={course} editable={editable} onNext={() => go('curriculum')} />}
          {step === 'curriculum' && <CurriculumStep course={course} editable={editable} focus="all" onNext={() => go('assessments')} />}
          {step === 'assessments' && <CurriculumStep course={course} editable={editable} focus="assessments" onNext={() => go('submit')} />}
          {step === 'submit' && <SubmitStep course={course} onGoTo={(s) => go(s as StepKey)} />}
          {step === 'learners' && <LearnersStep courseId={course.id} />}
          {step === 'announcements' && <AnnouncementsStep courseId={course.id} published={Boolean(course.publishedAt)} />}
        </div>
      </div>
    </>
  );
}

function StatusNotice({ course }: { course: ManagedCourse }) {
  if (course.status === 'CHANGES_REQUIRED')
    return (
      <Notice tone="warning" title="The review team requested changes" className="mb-6">
        <p className="whitespace-pre-line">{course.reviewNote}</p>
      </Notice>
    );
  if (course.status === 'PENDING_REVIEW')
    return (
      <Notice tone="info" title="This course is being reviewed" className="mb-6">
        Editing is paused while the review team checks your course. Withdraw the submission from the last step if you need to make changes.
      </Notice>
    );
  if (course.status === 'PUBLISHED')
    return (
      <Notice tone="success" title="This course is published" className="mb-6">
        To change content, start a revision from the last step. The course is hidden from the catalogue during revision; enrolled learners keep access.
      </Notice>
    );
  if (course.status === 'ARCHIVED')
    return (
      <Notice tone="warning" title="This course is archived" className="mb-6">
        {course.reviewNote ?? 'Archived courses are hidden from the catalogue. Contact the administration team to restore it.'}
      </Notice>
    );
  return null;
}
