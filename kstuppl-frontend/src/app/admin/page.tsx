'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { ColumnChart } from '@/components/charts/column-chart';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader, Stat } from '@/components/ui/display';
import { TimeClockCard } from '@/features/timeclock/time-clock-card';
import { api, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { money, plural } from '@/lib/utils/format';
import type { Point } from '@/components/charts/column-chart';

interface Overview {
  people: { byRole: Record<string, number>; newLast30Days: number };
  courses: Record<string, number>;
  learning: { activeEnrollments: number; enrollmentsLast30Days: number; completions: number; certificates: number };
  revenue: { totalMinor: number; paidOrders: number; last30DaysMinor: number; currency: string };
  queues: { pendingRefunds: number; newMessages: number; awaitingGrade: number; pendingApplications: number; pendingReviews: number };
  series: { enrollments: Point[]; revenueMinor: Point[]; signups: Point[] };
}

const n = (v: number | undefined) => (v ?? 0).toLocaleString();

export default function AdminOverview() {
  const { data: me } = useMe();
  const canReports = hasPermission(me, 'reports.view');
  const q = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.get<Overview>('admin/overview'), enabled: canReports });

  if (me && !canReports) {
    return (
      <>
        <PageHeader
          eyebrow="Administration"
          title={`Welcome, ${me.name.split(' ')[0]}`}
          description="Use the navigation to reach the areas your permissions cover."
          actions={
            hasPermission(me, 'students.manage') && (
              <Button asChild>
                <Link href="/admin/students">Open students</Link>
              </Button>
            )
          }
        />
        <div className="mb-8 max-w-2xl">
          <TimeClockCard historyHref="/admin/time-clock" />
        </div>
      </>
    );
  }
  if (q.isLoading || !me) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const d = q.data;

  const queues = [
    { label: 'Courses awaiting review', value: d.queues.pendingReviews, href: '/admin/courses?status=PENDING_REVIEW', perm: 'courses.review' },
    { label: 'Instructor applications', value: d.queues.pendingApplications, href: '/admin/applications', perm: 'users.manage' },
    { label: 'Refund requests', value: d.queues.pendingRefunds, href: '/admin/refunds', perm: 'finance.view' },
    { label: 'New contact messages', value: d.queues.newMessages, href: '/admin/messages', perm: 'communication.manage' },
    { label: 'Submissions awaiting grading', value: d.queues.awaitingGrade, href: null, perm: null },
  ].filter((x) => !x.perm || hasPermission(me, x.perm));

  return (
    <>
      <PageHeader eyebrow="Administration" title="Overview" description="Live platform figures. Trends cover the last 30 days (UTC)." />
      <div className="mb-8 max-w-2xl">
        <TimeClockCard historyHref="/admin/time-clock" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Learners" value={n(d.people.byRole.STUDENT)} hint={`${plural(d.people.newLast30Days, 'new account')} in 30 days`} />
        <Stat label="Instructors" value={n(d.people.byRole.INSTRUCTOR)} hint={plural((d.people.byRole.ADMIN ?? 0) + (d.people.byRole.SUPER_ADMIN ?? 0), 'administrator')} />
        <Stat label="Published courses" value={n(d.courses.PUBLISHED)} hint={`${n(d.courses.DRAFT)} drafts · ${n(d.courses.PENDING_REVIEW)} in review`} />
        <Stat label="Active enrollments" value={n(d.learning.activeEnrollments)} hint={`${plural(d.learning.completions, 'completion')} · ${plural(d.learning.certificates, 'certificate')}`} />
      </div>
      {hasPermission(me, 'finance.view') && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Revenue, all time" value={money(d.revenue.totalMinor, { free: '0.00 ETB' })} hint={plural(d.revenue.paidOrders, 'paid order')} />
          <Stat label="Revenue, 30 days" value={money(d.revenue.last30DaysMinor, { free: '0.00 ETB' })} hint="Gross, before refunds" />
        </div>
      )}

      <div className="mt-8 grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="New enrollments" description="Daily, last 30 days" />
            <div className="p-5">
              <ColumnChart data={d.series.enrollments} title="New enrollments" />
            </div>
          </Card>
          <Card>
            <CardHeader title="New accounts" description="Daily, last 30 days" />
            <div className="p-5">
              <ColumnChart data={d.series.signups} title="New accounts" />
            </div>
          </Card>
          {hasPermission(me, 'finance.view') && (
            <Card>
              <CardHeader title="Paid revenue" description="Daily, last 30 days, ETB" />
              <div className="p-5">
                <ColumnChart data={d.series.revenueMinor} title="Paid revenue" format={(v) => money(v, { free: '0 ETB' })} tickFormat={(v) => new Intl.NumberFormat('en', { notation: 'compact' }).format(v / 100)} />
              </div>
            </Card>
          )}
        </div>
        <Card className="self-start">
          <CardHeader title="Work queues" />
          <ul className="divide-y divide-line">
            {queues.map((x) => {
              const body = (
                <>
                  <span className="flex-1 text-[14px] text-ink">{x.label}</span>
                  <span className={x.value ? 'font-heading text-[18px] font-bold tabular-nums text-ink' : 'tabular-nums text-muted'}>{x.value}</span>
                  {x.href && <ArrowRight className="size-4 text-muted" aria-hidden />}
                </>
              );
              return (
                <li key={x.label}>
                  {x.href ? (
                    <Link href={x.href} className="flex items-center gap-3 px-5 py-3 hover:bg-paper">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-5 py-3">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}
