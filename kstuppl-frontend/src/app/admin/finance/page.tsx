'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ColumnChart, SERIES_COLOR } from '@/components/charts/column-chart';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Toolbar } from '@/features/admin/toolbar';
import { birr, BranchFilter, monthText, todayIso } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';

interface Amounts {
  studentPaymentsMinor: number;
  otherIncomeMinor: number;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
}
interface Report {
  totals: Amounts & { onlineMinor: number; refundsMinor: number };
  months: (Amounts & { month: string; onlineMinor: number; refundsMinor: number })[];
  branches: (Amounts & { id: string | null; name: string })[];
  income: { name: string; totalMinor: number }[];
  expenses: { name: string; totalMinor: number }[];
}

/** The month `n` months before `month`. */
function before(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
}
function periods() {
  const now = todayIso().slice(0, 7);
  const year = now.slice(0, 4);
  return {
    month: { label: 'This month', from: now, to: now },
    last: { label: 'Last month', from: before(now, 1), to: before(now, 1) },
    six: { label: 'Last 6 months', from: before(now, 5), to: now },
    twelve: { label: 'Last 12 months', from: before(now, 11), to: now },
    year: { label: `This year (${year})`, from: `${year}-01`, to: now },
    lastYear: { label: `Last year (${Number(year) - 1})`, from: `${Number(year) - 1}-01`, to: `${Number(year) - 1}-12` },
  };
}
const compact = (v: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v / 100);

export default function FinancePage() {
  const all = periods();
  const [period, setPeriod] = useState<keyof typeof all>('six');
  const [branchId, setBranchId] = useState('');
  const { from, to } = all[period];
  const q = useQuery({ queryKey: ['finance-report', from, to, branchId], queryFn: () => api.get<Report>('admin/finance/report', { from, to, branchId }), placeholderData: keepPreviousData });

  return (
    <>
      <PageHeader eyebrow="Finance" title="Finance report" description="Student payments, online course sales after refunds, other income and expenses." />
      <Toolbar>
        <Select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as keyof typeof all)} className="w-full sm:w-52">
          {(Object.keys(all) as (keyof typeof all)[]).map((k) => (
            <option key={k} value={k}>
              {all[k].label}
            </option>
          ))}
        </Select>
        <BranchFilter value={branchId} onChange={setBranchId} />
      </Toolbar>
      {q.isLoading ? <LoadingBlock rows={8} /> : q.error || !q.data ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} /> : <ReportView report={q.data} stale={q.isPlaceholderData} oneBranch={Boolean(branchId)} />}
    </>
  );
}

function ReportView({ report: { totals: t, months, branches, income, expenses }, stale, oneBranch }: { report: Report; stale: boolean; oneBranch: boolean }) {
  const top = Math.max(...months.map((m) => Math.max(m.incomeMinor, m.expenseMinor)));
  const chart = (title: string, key: 'incomeMinor' | 'expenseMinor') => (
    <Card>
      <CardHeader title={title} description="By month, ETB" />
      <div className="p-5">
        <ColumnChart data={months.map((m) => ({ date: m.month, value: Math.max(0, m[key]) }))} title={title} scaleTo={top} unit="months" labelFormat={monthText} format={birr} tickFormat={compact} />
      </div>
    </Card>
  );
  return (
    <div aria-busy={stale} className={cn('space-y-6', stale && 'opacity-60')}>
      <dl className="grid divide-y divide-line border border-line bg-white md:grid-cols-3 md:divide-x md:divide-y-0">
        {(
          [
            ['Income', t.incomeMinor],
            ['Expenses', t.expenseMinor],
            [t.netMinor < 0 ? 'Loss' : 'Net income', t.netMinor],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="px-5 py-5">
            <dt className="text-[14px] text-muted">{label}</dt>
            <dd className={cn('mt-1 font-heading text-[28px] font-bold leading-tight tabular-nums', value < 0 && 'text-danger')}>{birr(value)}</dd>
          </div>
        ))}
      </dl>
      {months.length > 1 && (
        <div className="grid gap-6 lg:grid-cols-2">
          {chart('Income', 'incomeMinor')}
          {chart('Expenses', 'expenseMinor')}
        </div>
      )}
      <Card>
        <CardHeader title="Month by month" description={oneBranch ? 'Online course sales belong to no branch, so they are not included.' : undefined} />
        <Table className="border-0">
          <THead>
            <tr>
              <Th>Month</Th>
              <Th className="text-right">Student payments</Th>
              <Th className="hidden text-right md:table-cell">Online, after refunds</Th>
              <Th className="hidden text-right md:table-cell">Other income</Th>
              <Th className="text-right">Expenses</Th>
              <Th className="text-right">Net</Th>
            </tr>
          </THead>
          <TBody>
            {[...months].reverse().map((m) => (
              <Tr key={m.month}>
                <Td className="whitespace-nowrap">{monthText(m.month)}</Td>
                <Amount value={m.studentPaymentsMinor} />
                <Amount value={m.onlineMinor - m.refundsMinor} className="hidden md:table-cell" />
                <Amount value={m.otherIncomeMinor} className="hidden md:table-cell" />
                <Amount value={m.expenseMinor} />
                <Amount value={m.netMinor} strong />
              </Tr>
            ))}
          </TBody>
        </Table>
      </Card>
      {branches.length > 0 && (
        <Card>
          <CardHeader title="By branch" />
          <Table className="border-0">
            <THead>
              <tr>
                <Th>Branch</Th>
                <Th className="text-right">Income</Th>
                <Th className="text-right">Expenses</Th>
                <Th className="text-right">Net</Th>
              </tr>
            </THead>
            <TBody>
              {branches.map((b) => (
                <Tr key={b.id ?? 'none'}>
                  <Td>{b.name}</Td>
                  <Amount value={b.incomeMinor} />
                  <Amount value={b.expenseMinor} />
                  <Amount value={b.netMinor} strong />
                </Tr>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Shares title="Where income came from" rows={income} />
        <Shares title="Where money was spent" rows={expenses} />
      </div>
    </div>
  );
}

const Amount = ({ value, strong, className }: { value: number; strong?: boolean; className?: string }) => <Td className={cn('whitespace-nowrap text-right tabular-nums', strong && 'font-semibold', value < 0 && 'text-danger', className)}>{birr(value)}</Td>;

/** Amounts per category, largest first, with the length of the bar showing the amount. */
function Shares({ title, rows }: { title: string; rows: { name: string; totalMinor: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.totalMinor));
  return (
    <Card className="self-start">
      <CardHeader title={title} />
      {rows.length === 0 ? (
        <p className="p-5 text-[14px] text-muted">Nothing in this period.</p>
      ) : (
        <ul className="space-y-4 p-5 text-[14px]">
          {rows.map((r) => (
            <li key={r.name}>
              <div className="flex justify-between gap-4">
                <span>{r.name}</span>
                <span className="whitespace-nowrap font-semibold tabular-nums">{birr(r.totalMinor)}</span>
              </div>
              <div className="mt-1.5 h-1.5 bg-paper" aria-hidden>
                <div className="h-full" style={{ width: `${Math.max(0, (r.totalMinor / max) * 100)}%`, background: SERIES_COLOR }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
