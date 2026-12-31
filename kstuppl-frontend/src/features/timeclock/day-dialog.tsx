'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, ErrorState, LoadingBlock, Notice } from '@/components/ui/display';
import { Field, FormError, Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { dayText, todayIso } from '@/features/office/shared';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';
import { DayLine } from './my-time-clock';
import { clock, PUNCH_DONE, PUNCHES, type DayDetail, type Entry, type Punch } from './types';

type Editor = { mode: 'add' } | { mode: 'change'; entry: Entry } | { mode: 'remove'; entry: Entry };

/** A short name for the browser a punch came from. */
function device(agent: string | null) {
  if (!agent) return null;
  const os = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iPhone' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : null;
  const browser = /Edg\//.test(agent) ? 'Edge' : /Chrome\//.test(agent) ? 'Chrome' : /Firefox\//.test(agent) ? 'Firefox' : /Safari\//.test(agent) ? 'Safari' : null;
  return [browser, os].filter(Boolean).join(' on ') || 'Unknown browser';
}

/** One person's times on one day, with corrections for attendance staff. */
export function StaffDayDialog({ userId, date, onClose }: { userId: string; date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['staff-day', userId, date];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<DayDetail>('admin/time-clock/day', { userId, date }) });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [f, setF] = useState({ kind: 'CHECK_IN' as Punch, time: '', reason: '' });
  const m = useMutation({
    mutationFn: () => {
      if (!editor) throw new Error('Nothing to save');
      if (editor.mode === 'add') return api.post<DayDetail>('admin/time-clock/entries', { userId, date, kind: f.kind, time: f.time, reason: f.reason.trim() });
      if (editor.mode === 'change') return api.patch<DayDetail>(`admin/time-clock/entries/${editor.entry.id}`, { time: f.time, reason: f.reason.trim() });
      return api.post<DayDetail>(`admin/time-clock/entries/${editor.entry.id}/void`, { reason: f.reason.trim() });
    },
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      for (const k of ['staff-board', 'staff-report']) void qc.invalidateQueries({ queryKey: [k] });
      toast.success(editor?.mode === 'add' ? 'Time added' : editor?.mode === 'change' ? 'Time changed' : 'Time removed');
      setEditor(null);
    },
  });
  const open = (next: Editor) => {
    setEditor(next);
    setF({ kind: next.mode === 'add' ? suggestKind(q.data) : next.entry.kind, time: next.mode === 'change' ? clock(next.entry.at) : '', reason: '' });
    m.reset();
  };
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  const d = q.data;

  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title={d ? `${d.user.name}: ${dayText(date)}` : 'Working day'}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {q.isLoading ? (
        <LoadingBlock rows={4} />
      ) : q.error || !d ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-5">
          {d.summary ? <DayLine d={d.summary} /> : <p className="text-muted">No times and no working hours on this day.</p>}
          {!d.canCorrect && <Notice tone="warning" title="These are your own times">Another manager corrects them, so every correction is checked by someone else.</Notice>}

          <section aria-labelledby="punches">
            <h3 id="punches" className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">
              Times
            </h3>
            {d.entries.length ? (
              <ol className="divide-y divide-line border border-line">
                {d.entries.map((e) => (
                  <li key={e.id} className={cn('flex flex-wrap items-start justify-between gap-3 px-4 py-3', e.voidedAt && 'bg-paper')}>
                    <div className="min-w-0 text-[14px]">
                      <p className={cn('font-semibold', e.voidedAt && 'text-muted line-through')}>
                        <span className="tabular-nums">{clock(e.at)}</span> {PUNCH_DONE[e.kind]}
                        <span className="font-normal text-muted"> · {e.branch.name}</span>
                      </p>
                      <p className="text-[13px] text-muted">{e.source === 'SELF' ? ['From their own device', device(e.userAgent), e.ipAddress && `IP ${e.ipAddress}`].filter(Boolean).join(' · ') : `Added by ${e.recordedBy ?? 'the office'}: ${e.reason}`}</p>
                      {e.voidedAt && (
                        <p className="text-[13px] text-danger">
                          Removed by {e.voidedBy ?? 'the office'}: {e.voidReason}
                        </p>
                      )}
                    </div>
                    {d.canCorrect && !e.voidedAt && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => open({ mode: 'change', entry: e })} aria-label={`Change ${PUNCH_DONE[e.kind].toLowerCase()} at ${clock(e.at)}`}>
                          <Pencil /> Change
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => open({ mode: 'remove', entry: e })} aria-label={`Remove ${PUNCH_DONE[e.kind].toLowerCase()} at ${clock(e.at)}`}>
                          <Trash2 /> Remove
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[14px] text-muted">No times were recorded.</p>
            )}
          </section>

          {d.canCorrect && !editor && (
            <Button variant="secondary" onClick={() => open({ mode: 'add' })}>
              <Plus /> Add a missing time
            </Button>
          )}

          {editor && (
            <form
              className="space-y-4 border border-line bg-paper p-4"
              aria-label={editor.mode === 'add' ? 'Add a missing time' : editor.mode === 'change' ? 'Change a time' : 'Remove a time'}
              onSubmit={(e) => {
                e.preventDefault();
                m.mutate();
              }}
            >
              <p className="font-semibold">{editor.mode === 'add' ? 'Add a missing time' : editor.mode === 'change' ? `Change ${PUNCH_DONE[editor.entry.kind].toLowerCase()} at ${clock(editor.entry.at)}` : `Remove ${PUNCH_DONE[editor.entry.kind].toLowerCase()} at ${clock(editor.entry.at)}`}</p>
              <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
              {editor.mode !== 'remove' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {editor.mode === 'add' && (
                    <Field label="What" error={fe.kind}>
                      {(p) => (
                        <Select {...p} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Punch })}>
                          {PUNCHES.map((k) => (
                            <option key={k} value={k}>
                              {PUNCH_DONE[k]}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}
                  <Field label="Time" error={fe.time}>
                    {(p) => <Input {...p} type="time" required value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className="w-[140px]" />}
                  </Field>
                </div>
              )}
              <Field label="Reason" error={fe.reason} hint="Saved with the change and shown to the person">
                {(p) => <Input {...p} required minLength={3} maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="For example: phone battery was empty" autoFocus />}
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={m.isPending} variant={editor.mode === 'remove' ? 'danger' : 'primary'} disabled={f.reason.trim().length < 3 || (editor.mode !== 'remove' && !f.time)}>
                  {editor.mode === 'add' ? 'Add time' : editor.mode === 'change' ? 'Save time' : 'Remove time'}
                </Button>
                <Button variant="secondary" onClick={() => setEditor(null)}>
                  Cancel
                </Button>
              </div>
              {date === todayIso() && editor.mode !== 'remove' && <p className="text-[13px] text-muted">Times later than now cannot be saved.</p>}
            </form>
          )}
          {d.entries.some((e) => e.source === 'MANUAL' || e.voidedAt) && (
            <p className="text-[13px] text-muted">
              <Badge tone="info">Kept</Badge> Removed and changed times stay in this list and in the audit log.
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** The step most likely missing: check-out after an open day, otherwise check-in. */
function suggestKind(d: DayDetail | undefined): Punch {
  const kinds = (d?.entries ?? []).filter((e) => !e.voidedAt).map((e) => e.kind);
  const last = kinds.at(-1);
  return last === 'CHECK_IN' || last === 'BREAK_END' ? 'CHECK_OUT' : last === 'BREAK_START' ? 'BREAK_END' : 'CHECK_IN';
}
