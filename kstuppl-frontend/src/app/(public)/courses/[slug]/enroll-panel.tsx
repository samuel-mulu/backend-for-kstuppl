'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/display';
import { FormError } from '@/components/ui/form';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { CourseDetail, CourseStatus } from '@/lib/api/types';
import { useMe } from '@/lib/auth/use-session';
import { money } from '@/lib/utils/format';
import { PreviewButton } from './preview-button';

export function EnrollPanel({
  course,
  paymentsAvailable,
  refundDays,
}: {
  course: { id: string; slug: string; priceMinor: number; status: CourseStatus; firstLessonPreview: { id: string; title: string } | null };
  paymentsAvailable: boolean;
  refundDays: number;
}) {
  const t = useTranslations('course');
  const tc = useTranslations('common');
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me, isLoading: meLoading } = useMe();
  const viewer = useQuery({
    queryKey: ['course-viewer', course.slug],
    queryFn: async () => (await api.get<CourseDetail>(`courses/${course.slug}`)).viewer,
    enabled: Boolean(me),
    staleTime: 0,
  });
  const enroll = useMutation({
    mutationFn: () => api.post(`courses/${course.id}/enroll`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['enrollments'] });
      router.push(`/learn/${course.slug}`);
    },
  });
  const checkout = useMutation({
    mutationFn: () => api.post<{ orderId: string; checkoutUrl: string }>('checkout', { courseId: course.id }),
    onSuccess: ({ checkoutUrl }) => {
      // Chapa's hosted checkout. Access is granted only after the server verifies the payment.
      window.location.assign(checkoutUrl);
    },
  });
  const paid = course.priceMinor > 0;
  const v = viewer.data;
  const error = enroll.error ?? checkout.error;
  const loginHref = `/login?next=${encodeURIComponent(`/courses/${course.slug}`)}`;

  return (
    <div className="px-6 py-5">
      <p className="font-heading text-[30px] font-extrabold text-ink">{money(course.priceMinor, { free: tc('free') })}</p>
      {paid && <p className="mt-1 text-[13px] text-muted">{t('oneTime')}</p>}

      <div className="mt-5 space-y-3">
        {meLoading || (me && viewer.isLoading) ? (
          <div className="h-12 animate-pulse bg-line" />
        ) : v?.enrolled ? (
          <>
            <Progress value={v.progressPercent} label={t('progress')} />
            <p className="text-[14px] text-muted">{v.completedAt ? t('completedCourse') : t('percentComplete', { percent: v.progressPercent })}</p>
            <Button asChild size="lg" className="w-full">
              <Link href={`/learn/${course.slug}`}>{v.progressPercent > 0 ? t('continue') : t('start')}</Link>
            </Button>
          </>
        ) : v?.canManage ? (
          <>
            <Button asChild size="lg" className="w-full">
              <Link href={`/learn/${course.slug}`}>{t('previewAsLearner')}</Link>
            </Button>
            <p className="text-[13px] text-muted">{t('youManage')}</p>
          </>
        ) : course.status !== 'PUBLISHED' ? (
          <p className="text-[14px] text-muted">{t('closed')}</p>
        ) : !me ? (
          <>
            <Button asChild size="lg" className="w-full">
              <Link href={loginHref}>{paid ? t('signInToBuy') : t('signInToEnroll')}</Link>
            </Button>
            <p className="text-center text-[13px] text-muted">
              {t('newHere')}{' '}
              <Link href={`/register?next=${encodeURIComponent(`/courses/${course.slug}`)}`} className="font-semibold text-jade">
                {t('createAccount')}
              </Link>
            </p>
          </>
        ) : !paid ? (
          <Button size="lg" className="w-full" loading={enroll.isPending} onClick={() => enroll.mutate()}>
            {t('enrollFree')}
          </Button>
        ) : paymentsAvailable ? (
          <>
            <Button size="lg" className="w-full" loading={checkout.isPending} onClick={() => checkout.mutate()} disabled={!me.emailVerified}>
              {v?.pendingOrderId ? t('continuePayment') : t('buy')}
            </Button>
            {!me.emailVerified && <p className="text-[13px] text-warning">{t('confirmEmail')}</p>}
            <p className="text-[13px] text-muted">
              {t('payOnChapa', { days: refundDays })}
            </p>
          </>
        ) : (
          <>
            <div className="border border-[#ead7ae] bg-gold-50 px-4 py-3 text-[14px] text-[#5c4415]">{t('paymentsUnavailable')}</div>
            {!course.firstLessonPreview && (
              <Button asChild size="lg" variant="secondary" className="w-full">
                <Link href="/free">{t('browseFree')}</Link>
              </Button>
            )}
          </>
        )}
        {/* A taste of the course before any commitment, and the way forward while paid checkout is closed. */}
        {course.firstLessonPreview && !v?.enrolled && !v?.canManage && course.status === 'PUBLISHED' && (
          <PreviewButton slug={course.slug} lessonId={course.firstLessonPreview.id} title={course.firstLessonPreview.title} label={t('watchFree')} />
        )}
        <FormError message={error ? (error instanceof ApiError && error.code === 'PREREQUISITES_INCOMPLETE' ? error.message : errorMessage(error)) : null} />
      </div>
    </div>
  );
}
