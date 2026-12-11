'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ColumnChart } from '@/components/charts/column-chart';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import type { CourseReportRow } from '@/features/instructor/queries';
import { api, errorMessage } from '@/lib/api/client';
import { downloadProtected } from '@/lib/api/download';
import type { CourseStatus } from '@/lib/api/types';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { COURSE_STATUS_LABEL, money } from '@/lib/utils/format';

interface RevenueMonth {
  month: string;
  grossMinor: number;
  orders: number;
  refundedMinor: number;
  netMinor: number;
}

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const etb = (v: number) => money(v, { free: '0.00 ETB' });

export default function ReportsPage() {
  const { data: me } = useMe();
  const toast = useToast();
  const finance = hasPermission(me, 'finance.view');
  const reports = hasPermission(me, 'reports.view');
  const [months, setMonths] = useState(12);
  const [downloading, setDownloading] = useState(false);
  const revenue = useQuery({ queryKey: ['admin-revenue', months], queryFn: () => api.get<RevenueMonth[]>('admin/reports/revenue', { months }), enabled: finance });
  const courses = useQuery({ queryKey: ['admin-course-report'], queryFn: () => api.get<CourseReportRow[]>('admin/reports/courses'), enabled: reports });

  const csv = async () => {
    setDownloading(true);
    try {
      await downloadProtected('admin/reports/courses?format=csv', 'course-report.csv');
    } catch (e) {
      toast.error('Download failed', errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  // Fill months without sales so the chart has a continuous time axis.
  const series = (() => {
    const byMonth = new Map((revenue.data ?? []).map((r) => [r.month, r]));
    const now = new Date();
    return Array.from({ length: months }, (_, i) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1));
      const key = d.toISOString().slice(0, 7);
      return { date: key, value: byMonth.get(key)?.grossMinor ?? 0 };
    });
  })();
  const totals = (revenue.data ?? []).reduce((t, r) => ({ gross: t.gross + r.grossMinor, refunded: t.refunded + r.refundedMinor, net: t.net + r.netMinor, orders: t.orders + r.orders }), { gross: 0, refunded: 0, net: 0, orders: 0 });

  return (
    <>
      <PageHeader eyebrow="Analytics" title="Reports" description="Figures are computed from orders, refunds, enrollments and reviews at the moment you open this page." />

      {finance && (
        <Card className="mb-6">
          <CardHeader
            title="Revenue by month"
            description="Gross paid orders, refunds processed in the month, and net, in ETB"
            action={
              <Select aria-label="Period" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="w-40">
                <option value={6}>Last 6 months</option>
                <option value={12}>Last 12 months</option>
                <option value={24}>Last 24 months</option>
              </Select>
            }
          />
          {revenue.isLoading ? (
            <div className="p-5">
              <LoadingBlock rows={4} />
            </div>
          ) : revenue.error ? (
            <div className="p-5">
              <ErrorState message={errorMessage(revenue.error)} onRetry={() => revenue.refetch()} />
            </div>
          ) : (
            <>
              <div className="p-5">
                <ColumnChart data={series} title="Gross revenue" unit="months" labelFormat={monthLabel} format={etb} tickFormat={(v) => new Intl.NumberFormat('en', { notation: 'compact' }).format(v / 100)} />
              </div>
              <Table className="border-0 border-t">
                <THead>
                  <tr>
                    <Th>Month</Th>
                    <Th className="text-right">Orders</Th>
                    <Th className="text-right">Gross</Th>
                    <Th className="text-right">Refunded</Th>
                    <Th className="text-right">Net</Th>
                  </tr>
                </THead>
                <TBody>
                  {[...(revenue.data ?? [])].reverse().map((r) => (
                    <Tr key={r.month}>
                      <Td>{monthLabel(r.month)}</Td>
                      <Td className="text-right tabular-nums">{r.orders}</Td>
                      <Td className="text-right tabular-nums">{etb(r.grossMinor)}</Td>
                      <Td className="text-right tabular-nums">{etb(r.refundedMinor)}</Td>
                      <Td className="text-right font-semibold tabular-nums">{etb(r.netMinor)}</Td>
                    </Tr>
                  ))}
                  <Tr className="bg-paper font-semibold">
                    <Td>Total</Td>
                    <Td className="text-right tabular-nums">{totals.orders}</Td>
                    <Td className="text-right tabular-nums">{etb(totals.gross)}</Td>
                    <Td className="text-right tabular-nums">{etb(totals.refunded)}</Td>
                    <Td className="text-right tabular-nums">{etb(totals.net)}</Td>
                  </Tr>
                </TBody>
              </Table>
            </>
          )}
        </Card>
      )}

      {reports && (
        <Card>
          <CardHeader
            title="Course performance"
            description="Every submitted or published course, by active enrollments"
            action={
              <Button size="sm" variant="secondary" loading={downloading} onClick={csv}>
                <Download /> CSV
              </Button>
            }
          />
          {courses.isLoading ? (
            <div className="p-5">
              <LoadingBlock rows={5} />
            </div>
          ) : courses.error ? (
            <div className="p-5">
              <ErrorState message={errorMessage(courses.error)} onRetry={() => courses.refetch()} />
            </div>
          ) : !courses.data?.length ? (
            <p className="p-5 text-[14px] text-muted">No courses yet.</p>
          ) : (
            <Table className="border-0">
              <THead>
                <tr>
                  <Th>Course</Th>
                  <Th className="text-right">Learners</Th>
                  <Th className="text-right">Completion</Th>
                  <Th className="hidden text-right lg:table-cell">Avg. progress</Th>
                  <Th className="text-right">Revenue</Th>
                  <Th className="hidden text-right md:table-cell">Rating</Th>
                </tr>
              </THead>
              <TBody>
                {courses.data.map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <Link href={`/admin/courses/${c.id}`} className="font-semibold text-ink hover:text-jade">
                        {c.title}
                      </Link>
                      <p className="text-[12px] text-muted">
                        {c.instructor} · <StatusBadge status={c.status} label={COURSE_STATUS_LABEL[c.status as CourseStatus]} />
                      </p>
                    </Td>
                    <Td className="text-right tabular-nums">{c.enrollments}</Td>
                    <Td className="text-right tabular-nums">
                      {c.completionRate}% <span className="text-muted">({c.completions})</span>
                    </Td>
                    <Td className="hidden text-right tabular-nums lg:table-cell">{c.averageProgress}%</Td>
                    <Td className="whitespace-nowrap text-right tabular-nums">{money(c.revenueMinor, { free: '—' })}</Td>
                    <Td className="hidden text-right tabular-nums md:table-cell">{c.rating !== null ? `${c.rating.toFixed(1)} (${c.reviews})` : '—'}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
