'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, Notice, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { useUnsavedWarning } from '@/features/instructor/use-course';
import { api, errorMessage } from '@/lib/api/client';
import { etbToMinor, minorToEtb } from '@/lib/utils/format';

interface Setting {
  key: string;
  label: string;
  value: string | number | boolean;
  isDefault: boolean;
}

const GROUPS: { title: string; description: string; keys: string[] }[] = [
  { title: 'Platform', description: 'Contact details shown publicly', keys: ['platform.supportEmail'] },
  { title: 'Office', description: 'Used on receipts, in SMS messages and for new student numbers', keys: ['office.name', 'office.phone', 'office.studentNumberPrefix', 'sms.autoReminders'] },
  { title: 'Registration', description: 'Who can create accounts and apply to teach', keys: ['registration.minimumAge', 'registration.instructorApplicationsOpen'] },
  { title: 'Commerce', description: 'Payments, pricing limits and refunds. Prices are in ETB.', keys: ['commerce.paymentsEnabled', 'commerce.minCoursePriceMinor', 'commerce.maxCoursePriceMinor', 'commerce.refundWindowDays'] },
  { title: 'Certificates', description: 'Printed on newly issued certificates', keys: ['certificates.issuerName', 'certificates.signatoryName', 'certificates.signatoryTitle'] },
];
const isMoney = (key: string) => key.endsWith('PriceMinor');
const toDraft = (list: Setting[]): Record<string, string | boolean> => Object.fromEntries(list.map((s) => [s.key, typeof s.value === 'boolean' ? s.value : isMoney(s.key) ? minorToEtb(s.value as number) : String(s.value)]));

export default function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-settings'], queryFn: () => api.get<Setting[]>('admin/settings') });
  const original = useMemo(() => (q.data ? toDraft(q.data) : {}), [q.data]);
  const [draft, setDraft] = useSyncedState(original);
  const changed = Object.keys(draft).filter((k) => draft[k] !== original[k]);
  useUnsavedWarning(changed.length > 0);

  const save = useMutation({
    mutationFn: () => {
      const values: Record<string, unknown> = {};
      for (const k of changed) {
        const s = q.data!.find((x) => x.key === k)!;
        const v = draft[k];
        values[k] = typeof s.value === 'boolean' ? v : isMoney(k) ? etbToMinor(v as string) : typeof s.value === 'number' ? Number(v) : v;
      }
      return api.put<Setting[]>('admin/settings', { values });
    },
    onSuccess: (list) => {
      qc.setQueryData(['admin-settings'], list);
      void qc.invalidateQueries({ queryKey: ['settings', 'public'] });
      toast.success('Settings saved');
    },
  });

  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const byKey = new Map(q.data.map((s) => [s.key, s]));

  return (
    <>
      <PageHeader eyebrow="System" title="Settings" description="Changes apply within 30 seconds and are recorded in the audit log." />
      <div className="max-w-3xl space-y-6">
        {GROUPS.map((g) => (
          <Card key={g.title}>
            <CardHeader title={g.title} description={g.description} />
            <div className="space-y-4 p-5">
              {g.keys.map((k) => {
                const s = byKey.get(k);
                if (!s || draft[k] === undefined) return null;
                if (typeof s.value === 'boolean')
                  return <Checkbox key={k} label={s.label} checked={Boolean(draft[k])} onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })} description={s.isDefault ? 'Using the default value' : undefined} />;
                return (
                  <Field key={k} label={isMoney(k) ? s.label.replace('(santim)', '(ETB)') : s.label} hint={s.isDefault ? 'Using the default value' : undefined}>
                    {(p) => <Input {...p} type={typeof s.value === 'number' && !isMoney(k) ? 'number' : 'text'} inputMode={isMoney(k) ? 'decimal' : undefined} value={String(draft[k])} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} className={typeof s.value === 'number' ? 'w-40' : undefined} />}
                  </Field>
                );
              })}
              {g.title === 'Office' && draft['sms.autoReminders'] === true && original['sms.autoReminders'] === false && (
                <Notice tone="warning">Students who are already overdue will receive an SMS. Check the “Due & overdue” list before you save. Each payment gets at most 3 overdue reminders.</Notice>
              )}
              {g.title === 'Commerce' && draft['commerce.paymentsEnabled'] === true && (
                <Notice tone="info">Checkout opens only when this is on and Chapa credentials are configured on the server. See System for the integration status.</Notice>
              )}
            </div>
          </Card>
        ))}
        <div className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-paper py-4">
          <FormError message={save.error ? errorMessage(save.error) : null} />
          <Button loading={save.isPending} disabled={!changed.length} onClick={() => save.mutate()}>
            Save {changed.length ? `${changed.length} change${changed.length > 1 ? 's' : ''}` : 'changes'}
          </Button>
          {changed.length > 0 && (
            <Button variant="ghost" onClick={() => setDraft(original)}>
              Discard
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
