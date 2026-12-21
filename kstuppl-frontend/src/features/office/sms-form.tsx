'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/display';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { useDebounced } from '@/features/admin/toolbar';
import { api, ApiError, errorMessage } from '@/lib/api/client';

export type SmsTarget = { studentIds: string[] } | { filters: Record<string, string | undefined> } | { phone: string };
interface SmsInfo {
  enabled: boolean;
  autoReminders: boolean;
  sent: number;
  waiting: number;
  failed: number;
  placeholders: string[];
}
export const useSmsStatus = (enabled = true) => useQuery({ queryKey: ['sms', 'status'], queryFn: () => api.get<SmsInfo>('admin/sms/status'), enabled });

/** One SMS holds 160 plain characters, but only 70 when it contains Amharic or Tigrinya letters. */
export function smsParts(text: string) {
  const unicode = [...text].some((c) => c.charCodeAt(0) > 127);
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  return { length: text.length, unicode, parts: text.length === 0 ? 0 : text.length <= single ? 1 : Math.ceil(text.length / multi) };
}

export function SmsLength({ text }: { text: string }) {
  const s = smsParts(text);
  return (
    <>
      {s.length} characters, {s.parts} SMS per person{s.unicode ? ' (Ethiopic letters use more space)' : ''}
    </>
  );
}

export function PlaceholderButtons({ names, onInsert }: { names: string[]; onInsert: (text: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[13px] text-muted">Insert:</span>
      {names.map((n) => (
        <button key={n} type="button" onClick={() => onInsert(`{${n}}`)} className="border border-line-strong bg-white px-2 py-1 font-mono text-[12px] hover:border-jade hover:text-jade">
          {`{${n}}`}
        </button>
      ))}
    </div>
  );
}

/** Message box with a live count of who will receive it. Used in the dialog and on the SMS page. */
export function SmsComposer({ target, onSent }: { target: SmsTarget | null; onSent: (queued: number) => void }) {
  const qc = useQueryClient();
  const status = useSmsStatus();
  const [body, setBody] = useState('');
  const settled = useDebounced(body.trim(), 500);
  const ready = Boolean(target) && settled.length >= 3;
  const preview = useQuery({
    queryKey: ['sms-preview', target, settled],
    queryFn: () => api.post<{ recipients: number; skipped: number; sample: string }>('admin/sms/preview', { body: settled, ...target }),
    enabled: ready,
    staleTime: 30_000,
  });
  const send = useMutation({
    mutationFn: () => api.post<{ queued: number; skipped: number }>('admin/sms', { body: body.trim(), ...target }),
    onSuccess: (r) => {
      setBody('');
      for (const key of ['sms', 'student', 'student-history']) void qc.invalidateQueries({ queryKey: [key] });
      onSent(r.queued);
    },
  });
  const error = send.error ?? (ready ? preview.error : null);
  const fieldError = error instanceof ApiError ? Object.values(error.fieldErrors)[0] : undefined;
  const words = target && 'phone' in target ? ['office', 'officePhone'] : (status.data?.placeholders ?? []);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (target && body.trim().length >= 3 && !send.isPending) send.mutate();
      }}
    >
      {status.data && !status.data.enabled && (
        <Notice tone="warning" title="SMS is not set up yet">
          Messages cannot be sent until the SMS key is added on the server.
        </Notice>
      )}
      <Field label="Message" error={fieldError} hint={<SmsLength text={preview.data?.sample || body} />}>
        {(p) => <Textarea {...p} rows={5} maxLength={600} value={body} onChange={(e) => setBody(e.target.value)} placeholder={target && 'phone' in target ? '' : 'Dear {name}, …'} />}
      </Field>
      <PlaceholderButtons names={words} onInsert={(text) => setBody((b) => `${b}${b && !b.endsWith(' ') ? ' ' : ''}${text}`)} />
      {ready && preview.data && (
        <div className="border border-line bg-paper px-4 py-3 text-[14px]" aria-live="polite">
          <p className="font-semibold">
            {preview.data.recipients === 1 ? '1 person' : `${preview.data.recipients.toLocaleString()} people`} will receive this
            {preview.data.skipped > 0 && <span className="font-normal text-muted">. {preview.data.skipped} without a mobile number will be skipped</span>}
          </p>
          {preview.data.sample && <p className="mt-2 whitespace-pre-line text-muted">{preview.data.sample}</p>}
        </div>
      )}
      <FormError message={error && !fieldError ? errorMessage(error) : null} />
      <div className="flex justify-end">
        <Button type="submit" loading={send.isPending} disabled={!target || body.trim().length < 3 || !status.data?.enabled || preview.data?.recipients === 0}>
          Send SMS
        </Button>
      </div>
    </form>
  );
}

export function SmsDialog({ target, title, onClose }: { target: SmsTarget; title: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog open onOpenChange={onClose} title={title}>
      <SmsComposer
        target={target}
        onSent={(n) => {
          toast.success(n === 1 ? 'SMS is on its way' : `${n} SMS are on their way`);
          onClose();
        }}
      />
    </Dialog>
  );
}
