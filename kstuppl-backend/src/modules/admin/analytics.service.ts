import { Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { type AuthUser } from '../../common/auth.js';

const DAY = 86400_000;

interface SeriesRow {
  day: Date;
  value: number;
}

async function dailySeries(sql: Prisma.Sql, days: number): Promise<{ date: string; value: number }[]> {
  const rows = await db.$queryRaw<SeriesRow[]>(sql);
  const byDay = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), Number(r.value)]));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10);
    return { date, value: byDay.get(date) ?? 0 };
  });
}

export async function platformOverview() {
  const since = new Date(Date.now() - 30 * DAY);
  const [roles, newUsers, courseStatus, enrollments, enrollments30, completions, revenue, revenue30, pendingRefunds, newMessages, awaitingGrade, pendingApplications, certificates] = await Promise.all([
    db.userRole.groupBy({ by: ['role'], _count: { _all: true } }),
    db.user.count({ where: { createdAt: { gte: since } } }),
    db.course.groupBy({ by: ['status'], _count: { _all: true } }),
    db.enrollment.count({ where: { status: 'ACTIVE' } }),
    db.enrollment.count({ where: { createdAt: { gte: since } } }),
    db.enrollment.count({ where: { completedAt: { not: null } } }),
    db.order.aggregate({ where: { status: 'PAID' }, _sum: { totalMinor: true }, _count: { _all: true } }),
    db.order.aggregate({ where: { status: 'PAID', paidAt: { gte: since } }, _sum: { totalMinor: true } }),
    db.refund.count({ where: { status: { in: ['REQUESTED', 'FAILED'] } } }),
    db.contactMessage.count({ where: { status: 'NEW' } }),
    db.submission.count({ where: { status: 'SUBMITTED' } }),
    db.instructorProfile.count({ where: { status: 'PENDING', headline: { not: '' } } }),
    db.certificate.count({ where: { revokedAt: null } }),
  ]);
  const [enrollmentSeries, revenueSeries, signupSeries] = await Promise.all([
    dailySeries(Prisma.sql`SELECT date_trunc('day', "createdAt" AT TIME ZONE 'UTC') AS day, count(*)::int AS value FROM "Enrollment" WHERE "createdAt" >= ${since} GROUP BY 1`, 30),
    dailySeries(Prisma.sql`SELECT date_trunc('day', "paidAt" AT TIME ZONE 'UTC') AS day, sum("totalMinor")::int AS value FROM "Order" WHERE status = 'PAID' AND "paidAt" >= ${since} GROUP BY 1`, 30),
    dailySeries(Prisma.sql`SELECT date_trunc('day', "createdAt" AT TIME ZONE 'UTC') AS day, count(*)::int AS value FROM "User" WHERE "createdAt" >= ${since} GROUP BY 1`, 30),
  ]);
  return {
    people: { byRole: Object.fromEntries(roles.map((r) => [r.role, r._count._all])), newLast30Days: newUsers },
    courses: Object.fromEntries(courseStatus.map((c) => [c.status, c._count._all])),
    learning: { activeEnrollments: enrollments, enrollmentsLast30Days: enrollments30, completions, certificates },
    revenue: { totalMinor: revenue._sum.totalMinor ?? 0, paidOrders: revenue._count._all, last30DaysMinor: revenue30._sum.totalMinor ?? 0, currency: 'ETB' },
    queues: { pendingRefunds, newMessages, awaitingGrade, pendingApplications, pendingReviews: courseStatus.find((c) => c.status === 'PENDING_REVIEW')?._count._all ?? 0 },
    series: { enrollments: enrollmentSeries, revenueMinor: revenueSeries, signups: signupSeries },
  };
}

interface CourseReportRow {
  id: string;
  title: string;
  status: string;
  instructor: string;
  enrollments: number;
  completions: number;
  avg_progress: number;
  revenue_minor: number;
  rating: number | null;
  reviews: number;
}

/** Per-course performance, computed in one query. */
export async function courseReport(instructorId?: string) {
  const rows = await db.$queryRaw<CourseReportRow[]>`
    SELECT c.id, c.title, c.status::text, u.name AS instructor,
      (SELECT count(*)::int FROM "Enrollment" e WHERE e."courseId" = c.id AND e.status = 'ACTIVE') AS enrollments,
      (SELECT count(*)::int FROM "Enrollment" e WHERE e."courseId" = c.id AND e."completedAt" IS NOT NULL) AS completions,
      COALESCE((SELECT round(avg(e."progressPercent"))::int FROM "Enrollment" e WHERE e."courseId" = c.id AND e.status = 'ACTIVE'), 0) AS avg_progress,
      COALESCE((SELECT sum(oi."priceMinor")::int FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId" WHERE oi."courseId" = c.id AND o.status = 'PAID'), 0) AS revenue_minor,
      (SELECT round(avg(r.rating)::numeric, 1)::float FROM "Review" r WHERE r."courseId" = c.id AND r.status = 'PUBLISHED') AS rating,
      (SELECT count(*)::int FROM "Review" r WHERE r."courseId" = c.id AND r.status = 'PUBLISHED') AS reviews
    FROM "Course" c JOIN "User" u ON u.id = c."instructorId"
    WHERE ${instructorId ? Prisma.sql`c."instructorId" = ${instructorId}::uuid` : Prisma.sql`(c.status <> 'DRAFT' OR c."publishedAt" IS NOT NULL)`}
    ORDER BY enrollments DESC, c.title ASC
    LIMIT 200`;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    instructor: r.instructor,
    enrollments: r.enrollments,
    completions: r.completions,
    completionRate: r.enrollments ? Math.round((r.completions / r.enrollments) * 100) : 0,
    averageProgress: r.avg_progress,
    revenueMinor: r.revenue_minor,
    rating: r.rating,
    reviews: r.reviews,
  }));
}

export async function instructorAnalytics(user: AuthUser) {
  const courseIds = (await db.course.findMany({ where: { instructorId: user.id }, select: { id: true } })).map((c) => c.id);
  const since = new Date(Date.now() - 30 * DAY);
  if (!courseIds.length) return { courses: [], totals: { learners: 0, completions: 0, revenueMinor: 0, awaitingGrade: 0 }, series: { enrollments: [] as { date: string; value: number }[] } };
  const report = await courseReport(user.id);
  const [awaitingGrade, series] = await Promise.all([
    db.submission.count({ where: { status: 'SUBMITTED', assignment: { lesson: { courseId: { in: courseIds } } } } }),
    dailySeries(Prisma.sql`SELECT date_trunc('day', "createdAt" AT TIME ZONE 'UTC') AS day, count(*)::int AS value FROM "Enrollment" WHERE "createdAt" >= ${since} AND "courseId" = ANY(${courseIds}::uuid[]) GROUP BY 1`, 30),
  ]);
  return {
    courses: report,
    totals: {
      learners: report.reduce((s, r) => s + r.enrollments, 0),
      completions: report.reduce((s, r) => s + r.completions, 0),
      revenueMinor: report.reduce((s, r) => s + r.revenueMinor, 0),
      awaitingGrade,
    },
    series: { enrollments: series },
  };
}

export async function revenueByMonth(months = 12) {
  const rows = await db.$queryRaw<{ month: Date; total: number; orders: number }[]>`
    SELECT date_trunc('month', "paidAt" AT TIME ZONE 'UTC') AS month, sum("totalMinor")::int AS total, count(*)::int AS orders
    FROM "Order" WHERE status IN ('PAID', 'REFUNDED') AND "paidAt" >= now() - (${months}::int * interval '1 month')
    GROUP BY 1 ORDER BY 1`;
  const refunds = await db.$queryRaw<{ month: Date; total: number }[]>`
    SELECT date_trunc('month', "processedAt" AT TIME ZONE 'UTC') AS month, sum("amountMinor")::int AS total
    FROM "Refund" WHERE status = 'SUCCEEDED' AND "processedAt" >= now() - (${months}::int * interval '1 month')
    GROUP BY 1 ORDER BY 1`;
  const refundMap = new Map(refunds.map((r) => [r.month.toISOString().slice(0, 7), r.total]));
  return rows.map((r) => {
    const key = r.month.toISOString().slice(0, 7);
    return { month: key, grossMinor: r.total, orders: r.orders, refundedMinor: refundMap.get(key) ?? 0, netMinor: r.total - (refundMap.get(key) ?? 0) };
  });
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // neutralise spreadsheet formula injection
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => cell(r[h])).join(','))].join('\n');
}
