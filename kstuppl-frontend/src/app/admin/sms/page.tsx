'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, RotateCcw, Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, EmptyState, ErrorState, LoadingBlock, Notice, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Textarea } from '@/components/ui/form';
import { Pagination, Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { BranchFilter, DateRange, FilterSelect, labelOptions, phoneText, useOfficeOptions } from '@/features/office/shared';
import { PlaceholderButtons, SmsComposer, SmsLength, useSmsStatus, type SmsTarget } from '@/features/office/sms-form';
import { StudentDialog } from '@/features/office/student-dialog';
import { StudentPicker, type PickedStudent } from '@/features/office/student-picker';
import { SmsStatusBadge } from '@/features/office/student-tabs';
import { PAYMENT_LABEL, SMS_KIND_LABEL, SMS_STATUS_LABEL, STUDY_LABEL, type SmsKind, type SmsStatus } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { cn, formatDateTime } from '@/lib/utils/format';

export default function SmsPage() {
  const { data: me } = useMe();
  const status = useSmsStatus();
  const sends = hasPermission(me, 'sms.send');
  const edits = hasPermission(me, 'sms.manage');
  const [tab, setTab] = useState(sends ? 'send' : 'texts');
  const s = status.data;
  return (
    <>
      <PageHeader eyebrow="Office" title="SMS" description={s && `${s.sent.toLocaleString()} sent, ${s.waiting.toLocaleString()} waiting, ${s.failed.toLocaleString()} failed`} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {sends && <TabsTrigger value="send">Send</TabsTrigger>}
          {sends && <TabsTrigger value="history">History</TabsTrigger>}
          {edits && <TabsTrigger value="texts">Automatic messages</TabsTrigger>}
          {edits && <TabsTrigger value="connection">Connection</TabsTrigger>}
        </TabsList>
        {sends && (
          <TabsContent value="send">
            <SendTab onSent={() => setTab('history')} />
          </TabsContent>
        )}
        {sends && (
          <TabsContent value="history">
            <History />
          </TabsContent>
        )}
        {edits && (
          <TabsContent value="texts">
            <Templates autoReminders={s?.autoReminders} canChangeSettings={hasPermission(me, 'settings.manage')} />
          </TabsContent>
        )}
        {edits && (
          <TabsContent value="connection">
            <Connection />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}

const GROUP = { branchId: '', programId: '', educationLevelId: '', status: 'ACTIVE', payment: '' };

function SendTab({ onSent }: { onSent: () => void }) {
  const toast = useToast();
  const { data: options } = useOfficeOptions();
  const [to, setTo] = useState<'group' | 'one' | 'number'>('group');
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [phone, setPhone] = useState('');
  const [group, setGroup] = useState(GROUP);
  const set = (patch: Partial<typeof GROUP>) => setGroup({ ...group, ...patch });
  const digits = phone.replace(/\D/g, '');
  const target: SmsTarget | null = to === 'group' ? { filters: Object.fromEntries(Object.entries(group).filter(([, v]) => v)) } : to === 'one' ? (student ? { studentIds: [student.id] } : null) : digits.length >= 9 ? { phone } : null;

  return (
    <Card className="max-w-3xl p-5 sm:p-6">
      <div className="mb-5 space-y-4">
        <Segmented
          value={to}
          onChange={setTo}
          options={[
            { value: 'group', label: 'A group' },
            { value: 'one', label: 'One student' },
            { value: 'number', label: 'A phone number' },
          ]}
        />
        {to === 'group' && (
          <div className="flex flex-wrap gap-3">
            <BranchFilter value={group.branchId} onChange={(branchId) => set({ branchId })} />
            <FilterSelect label="Program" all="All programs" value={group.programId} onChange={(programId) => set({ programId })} options={options?.programs ?? []} />
            <FilterSelect label="Study status" all="Any study status" value={group.status} onChange={(status) => set({ status })} options={labelOptions({ ...STUDY_LABEL, NONE: 'No program' })} />
            <FilterSelect label="Payment status" all="Any payment status" value={group.payment} onChange={(payment) => set({ payment })} options={labelOptions(PAYMENT_LABEL)} className="sm:w-48" />
            <FilterSelect label="Level of education" all="All education levels" value={group.educationLevelId} onChange={(educationLevelId) => set({ educationLevelId })} options={options?.levels ?? []} className="sm:w-52" />
          </div>
        )}
        {to === 'one' && <Field label="Student">{(p) => <StudentPicker id={p.id} value={student} onChange={setStudent} />}</Field>}
        {to === 'number' && (
          <Field label="Phone number" hint="For someone who is not registered yet">
            {(p) => <Input {...p} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0911 223 344" className="sm:w-64" />}
          </Field>
        )}
      </div>
      <SmsComposer
        target={target}
        onSent={(n) => {
          toast.success(n === 1 ? 'SMS is on its way' : `${n} SMS are on their way`);
          onSent();
        }}
      />
    </Card>
  );
}

interface SmsRow {
  id: string;
  kind: SmsKind;
  phone: string;
  body: string;
  status: SmsStatus;
  error: string | null;
  createdAt: string;
  student: { id: string; fullName: string; studentNo: string } | null;
  sentBy: { name: string } | null;
}

function History() {
  const qc = useQueryClient();
  const toast = useToast();
  const s = useListState({ kind: '', status: '', from: '', to: '' });
  const [student, setStudent] = useState<string | null>(null);
  const filters = { ...s.filters, search: s.debounced };
  const q = useQuery({ queryKey: ['sms', 'list', filters, s.page], queryFn: () => api.page<SmsRow>('admin/sms', { ...filters, page: s.page, limit: 20 }), placeholderData: keepPreviousData });
  const retry = useMutation({
    mutationFn: (id: string) => api.post(`admin/sms/${id}/retry`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['sms'] }),
    onError: (e) => toast.error('Not sent again', errorMessage(e)),
  });
  return (
    <>
      <Toolbar>
        <SearchBox label="Search SMS" placeholder="Name, ID, phone or text" value={s.search} onChange={s.setSearch} />
        <FilterSelect label="Kind" all="All messages" value={s.filters.kind} onChange={(v) => s.setFilter('kind', v)} options={labelOptions(SMS_KIND_LABEL)} />
        <FilterSelect label="Status" all="Any status" value={s.filters.status} onChange={(v) => s.setFilter('status', v)} options={labelOptions(SMS_STATUS_LABEL)} />
        <DateRange label="Sent" from={s.filters.from} to={s.filters.to} onFrom={(v) => s.setFilter('from', v)} onTo={(v) => s.setFilter('to', v)} />
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No SMS here" />
      ) : (
        <div className={cn(q.isPlaceholderData && 'opacity-60')}>
          <Table>
            <THead>
              <tr>
                <Th>To</Th>
                <Th>Message</Th>
                <Th className="hidden md:table-cell">Kind</Th>
                <Th>Status</Th>
                <Th className="hidden lg:table-cell">Time</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((m) => (
                <Tr key={m.id}>
                  <Td className="align-top">
                    {m.student ? (
                      <button type="button" onClick={() => setStudent(m.student!.id)} className="text-left font-semibold hover:text-jade">
                        {m.student.fullName}
                      </button>
                    ) : (
                      <span className="text-muted">Not a student</span>
                    )}
                    <p className="whitespace-nowrap text-[13px] tabular-nums text-muted">{phoneText(m.phone)}</p>
                  </Td>
                  <Td className="max-w-md align-top">
                    <p className="whitespace-pre-line break-words text-[14px]">{m.body}</p>
                    {m.error && <p className="mt-1 text-[13px] text-danger">{m.error}</p>}
                  </Td>
                  <Td className="hidden align-top md:table-cell">
                    {SMS_KIND_LABEL[m.kind]}
                    {m.sentBy && <p className="text-[13px] text-muted">{m.sentBy.name}</p>}
                  </Td>
                  <Td className="align-top">
                    <SmsStatusBadge status={m.status} />
                    {m.status === 'FAILED' && (
                      <Button size="sm" variant="link" loading={retry.isPending && retry.variables === m.id} onClick={() => retry.mutate(m.id)}>
                        <RotateCcw /> Send again
                      </Button>
                    )}
                  </Td>
                  <Td className="hidden whitespace-nowrap align-top text-muted lg:table-cell">{formatDateTime(m.createdAt)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </div>
      )}
      {student && <StudentDialog id={student} onClose={() => setStudent(null)} />}
    </>
  );
}

interface Template {
  kind: Exclude<SmsKind, 'MANUAL'>;
  body: string;
  enabled: boolean;
  defaultBody: string;
  placeholders: string[];
}
const WHEN: Record<Template['kind'], string> = {
  WELCOME: 'When a student is registered, by staff or online',
  PAYMENT: 'When a payment is recorded',
  DUE_SOON: 'Before a payment is due (daily reminders)',
  OVERDUE: 'After a payment is late, at most 3 times (daily reminders)',
  ACCOUNT_LINK: 'When staff create a login for a student',
};

function Templates({ autoReminders, canChangeSettings }: { autoReminders?: boolean; canChangeSettings: boolean }) {
  const q = useQuery({ queryKey: ['sms', 'templates'], queryFn: () => api.get<Template[]>('admin/sms/templates') });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  return (
    <div className="max-w-3xl space-y-6">
      {autoReminders === false && (
        <Notice
          tone="info"
          title="Daily payment reminders are off"
          action={
            canChangeSettings && (
              <Button asChild size="sm" variant="secondary">
                <Link href="/admin/settings">Open settings</Link>
              </Button>
            )
          }
        >
          “Due soon” and “Overdue” messages start when a super administrator turns on daily reminders in Settings.
        </Notice>
      )}
      {q.data.map((t) => (
        <TemplateCard key={t.kind} template={t} />
      ))}
    </div>
  );
}

function TemplateCard({ template: t }: { template: Template }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState(t.body);
  const [enabled, setEnabled] = useState(t.enabled);
  const m = useMutation({
    mutationFn: () => api.put(`admin/sms/templates/${t.kind}`, { body: body.trim(), enabled }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sms'] });
      toast.success(`${SMS_KIND_LABEL[t.kind]} message saved`);
    },
  });
  const changed = body.trim() !== t.body || enabled !== t.enabled;
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold">{SMS_KIND_LABEL[t.kind]}</h2>
          <p className="text-[14px] text-muted">{WHEN[t.kind]}</p>
        </div>
        <Badge tone={t.enabled ? 'success' : 'neutral'}>{t.enabled ? 'On' : 'Off'}</Badge>
      </div>
      <div className="space-y-4">
        <Field label="Text" error={fe.body} hint={<SmsLength text={body} />}>
          {(p) => <Textarea {...p} rows={4} maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} />}
        </Field>
        <PlaceholderButtons names={t.placeholders} onInsert={(x) => setBody((b) => `${b}${b && !b.endsWith(' ') ? ' ' : ''}${x}`)} />
        <Checkbox label="Send this message automatically" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <FormError message={m.error && !fe.body ? errorMessage(m.error) : null} />
        <div className="flex flex-wrap gap-2">
          <Button loading={m.isPending} disabled={!changed || body.trim().length < 3} onClick={() => m.mutate()}>
            Save
          </Button>
          {body !== t.defaultBody && (
            <Button variant="ghost" onClick={() => setBody(t.defaultBody)}>
              Use the original text
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

interface SmsConnection {
  transport: 'geez' | 'log' | 'memory' | 'disabled';
  enabled: boolean;
  shortcode: boolean;
  credit: number | null;
  error?: string;
  checkedAt: string;
}

const TRANSPORT: Record<SmsConnection['transport'], { label: string; tone: 'success' | 'warning' | 'neutral'; text: string }> = {
  geez: { label: 'Geez SMS', tone: 'success', text: 'Messages are delivered through Geez SMS.' },
  log: { label: 'Test mode', tone: 'warning', text: 'Messages are only written to the server log and never reach a phone (SMS_TRANSPORT=log).' },
  memory: { label: 'Test mode', tone: 'warning', text: 'Messages are kept in memory for automated tests.' },
  disabled: { label: 'Off', tone: 'neutral', text: 'No messages are sent. Set SMS_TRANSPORT=geez and GEEZSMS_TOKEN on the server.' },
};

/** How SMS is set up, the credit left at Geez SMS, and a test message to any phone. */
function Connection() {
  const toast = useToast();
  const [fresh, setFresh] = useState(0);
  const q = useQuery({ queryKey: ['sms', 'connection', fresh], queryFn: () => api.get<SmsConnection>('admin/sms/connection', fresh ? { fresh: '1' } : undefined), placeholderData: keepPreviousData });
  const [phone, setPhone] = useState('');
  const test = useMutation({
    mutationFn: () => api.post<{ phone: string }>('admin/sms/test', { phone }),
    onSuccess: (r) => {
      toast.success('Test SMS sent', `Check the phone ${phoneText(r.phone)}.`);
      setFresh((n) => n + 1);
    },
  });
  if (q.isLoading) return <LoadingBlock rows={3} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const c = q.data;
  const mode = TRANSPORT[c.transport];
  const fieldError = test.error instanceof ApiError ? test.error.fieldErrors.phone : undefined;
  return (
    <div className="max-w-3xl space-y-6">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[14px] text-muted">Sending</p>
            <div className="mt-1 flex items-center gap-2">
              <Badge tone={mode.tone}>{mode.label}</Badge>
              {c.transport === 'geez' && <span className="text-[13px] text-muted">{c.shortcode ? 'Your own shortcode' : 'Geez SMS shortcode'}</span>}
            </div>
            <p className="mt-2 max-w-md text-[14px] text-muted">{mode.text}</p>
          </div>
          {c.transport === 'geez' && (
            <div className="text-right">
              <p className="text-[14px] text-muted">Credit left</p>
              <p className="font-heading text-[26px] font-bold tabular-nums">{c.credit === null ? '—' : c.credit.toLocaleString()}</p>
              {c.error && <p className="max-w-56 text-[13px] text-warning">{c.error}</p>}
              <Button size="sm" variant="ghost" className="mt-1" loading={q.isFetching} onClick={() => setFresh((n) => n + 1)}>
                <RefreshCw /> Check again
              </Button>
            </div>
          )}
        </div>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="font-heading text-[17px] font-bold">Send a test SMS</h2>
        <p className="mt-1 text-[14px] text-muted">Checks the token and shortcode. The message is not saved in any student&apos;s history.</p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (phone.trim()) test.mutate();
          }}
        >
          <Field label="Phone number" error={fieldError} className="w-full sm:w-64">
            {(p) => <Input {...p} type="tel" inputMode="tel" placeholder="0911 234 567" value={phone} onChange={(e) => setPhone(e.target.value)} />}
          </Field>
          <Button type="submit" loading={test.isPending} disabled={!phone.trim() || !c.enabled}>
            <Send /> Send test
          </Button>
        </form>
        <FormError message={test.error && !fieldError ? errorMessage(test.error) : null} />
      </Card>
    </div>
  );
}
