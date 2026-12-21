'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Eye } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/display';
import { Field, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, toQuery } from '@/lib/api/client';
import { downloadProtected } from '@/lib/api/download';
import { useMe } from '@/lib/auth/use-session';
import { cn, money } from '@/lib/utils/format';
import { PAYMENT_LABEL, STUDY_LABEL, type OfficeOptions, type PaymentState, type StudyStatus } from './types';

/** Branches, programs, payment types and other choices, including inactive ones used by old records. */
export const useOfficeOptions = (enabled = true) => useQuery({ queryKey: ['office-options'], queryFn: () => api.get<OfficeOptions>('admin/office/options'), staleTime: 60_000, enabled });

/** Office amounts: zero is a real amount here, not "Free". */
export const birr = (minor: number) => money(minor, { free: '0.00 ETB' });

/** 251911223344 → 0911 223 344, the way people read it aloud. */
export function phoneText(phone: string | null | undefined) {
  if (!phone) return '—';
  const local = /^251(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return local ? `0${local[1]} ${local[2]} ${local[3]}` : `+${phone}`;
}

/** Calendar dates carry no time, so they are shown without converting time zones. */
export const dayText = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
export const monthText = (month: string | null | undefined) => (month ? new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
/** Today in Ethiopia, as YYYY-MM-DD. */
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Birr typed by a person → santim, or null when it is not an amount. */
export function parseBirr(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '');
  return /^\d{1,8}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}
/** Santim → text for an amount input, without needless ".00". */
export const birrInput = (minor: number) => (minor / 100).toFixed(2).replace(/\.00$/, '');

const PAYMENT_TONE = { OVERDUE: 'danger', DUE_SOON: 'warning', ON_SCHEDULE: 'info', PAID: 'success', FEE_NOT_SET: 'gold', NONE: 'neutral' } as const;
export const PaymentBadge = ({ state }: { state: PaymentState }) => <Badge tone={PAYMENT_TONE[state]}>{PAYMENT_LABEL[state]}</Badge>;
export const STUDY_TONE = { PENDING: 'warning', ACTIVE: 'success', ON_BREAK: 'gold', COMPLETED: 'info', CANCELLED: 'neutral' } as const;
export const StudyBadge = ({ status }: { status: StudyStatus }) => <Badge tone={STUDY_TONE[status]}>{STUDY_LABEL[status]}</Badge>;

/** A filter whose first choice means "all". Inactive entries stay available to find old records. */
export function FilterSelect({ label, all, value, onChange, options, className }: { label: string; all: string; value: string; onChange: (v: string) => void; options: { id: string; name: string; isActive?: boolean }[]; className?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn('w-full sm:w-44', className)}>
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {o.isActive === false ? ' (inactive)' : ''}
        </option>
      ))}
    </Select>
  );
}
export const labelOptions = (labels: Record<string, string>) => Object.entries(labels).map(([id, name]) => ({ id, name }));

/** Staff limited to one branch see its name instead of a branch filter. */
export function BranchFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: me } = useMe();
  const { data } = useOfficeOptions();
  if (me?.staffBranch) return <Badge tone="jade" className="h-11 px-3 text-[14px]">{me.staffBranch.name} branch</Badge>;
  return <FilterSelect label="Branch" all="All branches" value={value} onChange={onChange} options={data?.branches ?? []} />;
}

export function DateRange({ from, to, onFrom, onTo, label }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void; label: string }) {
  return (
    <div className="flex w-full items-center gap-2 sm:w-auto">
      <Input type="date" aria-label={`${label} from`} value={from} max={to || undefined} onChange={(e) => onFrom(e.target.value)} className="sm:w-40" />
      <span className="text-[13px] text-muted">to</span>
      <Input type="date" aria-label={`${label} until`} value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} className="sm:w-40" />
    </div>
  );
}

export function BirrField({ label, value, onChange, error, hint, optional, autoFocus, disabled, className }: { label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; optional?: boolean; autoFocus?: boolean; disabled?: boolean; className?: string }) {
  return (
    <Field label={label} error={error} hint={hint} optional={optional} className={className}>
      {(p) => (
        <div className="relative">
          <Input {...p} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} disabled={disabled} className="pr-14 tabular-nums" placeholder="0" />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] font-semibold text-muted">ETB</span>
        </div>
      )}
    </Field>
  );
}

export function EyeButton({ label, ...props }: { label: string } & ComponentProps<typeof Button>) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} {...props}>
      <Eye className="!size-[18px]" />
    </Button>
  );
}

/** Downloads a table with the filters currently chosen. */
export function ExportButton({ path, query }: { path: string; query: Record<string, string> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={() => {
        setBusy(true);
        downloadProtected(`${path}${toQuery(query)}`, 'export.csv')
          .catch((e) => toast.error('The file could not be downloaded', errorMessage(e)))
          .finally(() => setBusy(false));
      }}
    >
      <Download /> Export CSV
    </Button>
  );
}

export function ReceiptButton({ id, own, children = 'Receipt', ...props }: { id: string; own?: boolean } & ComponentProps<typeof Button>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={busy}
      {...props}
      onClick={() => {
        setBusy(true);
        downloadProtected(`${own ? 'me/student/payments' : 'admin/student-payments'}/${id}/receipt`, 'receipt.pdf')
          .catch((e) => toast.error('The receipt could not be downloaded', errorMessage(e)))
          .finally(() => setBusy(false));
      }}
    >
      <Download /> {children}
    </Button>
  );
}
