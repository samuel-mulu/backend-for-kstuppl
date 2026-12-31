'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Coffee, LogIn, LogOut, Play } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, Card, CardHeader, ErrorState, LoadingBlock } from '@/components/ui/display';
import { Field, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { dayText } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { clock, dayNotes, duration, PUNCH_DONE, PUNCH_LABEL, STATE_LABEL, type MyClock, type Punch } from './types';

const ICON = { CHECK_IN: LogIn, BREAK_START: Coffee, BREAK_END: Play, CHECK_OUT: LogOut } as const;
const STATE_TONE = { OUT: 'neutral', IN: 'success', BREAK: 'gold' } as const;

export const useMyClock = (range: { from?: string; to?: string } = {}) =>
  useQuery({
    queryKey: ['my-time-clock', range],
    queryFn: () => api.get<MyClock>('me/time-clock', range),
    // While the clock runs, worked and break minutes keep counting.
    refetchInterval: (q) => (q.state.data && q.state.data.state !== 'OUT' ? 60_000 : false),
  });

/** Check in, breaks and check out for the signed-in member of staff, with today's timeline. */
export function TimeClockCard({ historyHref }: { historyHref?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useMyClock();
  const [branchId, setBranchId] = useState('');
  const [confirmOut, setConfirmOut] = useState(false);
  const m = useMutation({
    mutationFn: (kind: Punch) => api.post<MyClock>('me/time-clock', { kind, ...(kind === 'CHECK_IN' && branchId ? { branchId } : {}) }),
    onSuccess: (data, kind) => {
      setConfirmOut(false);
      qc.setQueryData(['my-time-clock', {}], data);
      void qc.invalidateQueries({ queryKey: ['my-time-clock'] });
      toast.success(`${PUNCH_DONE[kind]} at ${clock(data.entries.at(-1)?.at)}`);
    },
    onError: (e) => {
      setConfirmOut(false);
      toast.error('Not saved', errorMessage(e));
      void qc.invalidateQueries({ queryKey: ['my-time-clock'] });
    },
  });

  if (q.isLoading) return <LoadingBlock rows={3} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const d = q.data;
  const last = d.entries.at(-1);
  const t = d.today;
  const chosen = branchId || d.suggestedBranchId || '';
  const chooseBranch = d.state === 'OUT' && !d.branchFixed && d.branches.length > 1;
  const press = (kind: Punch) => (kind === 'CHECK_OUT' ? setConfirmOut(true) : m.mutate(kind));

  return (
    <Card role="region" aria-labelledby="time-clock-title">
      <CardHeader
        title={<span id="time-clock-title">Time clock</span>}
        description={dayText(d.date)}
        action={
          <Badge tone={STATE_TONE[d.state]} className="text-[13px]">
            {STATE_LABEL[d.state]}
          </Badge>
        }
      />
      <div className="space-y-5 px-5 py-5">
        <div>
          <p className="text-[16px] font-semibold" role="status">
            {d.state === 'IN' && last ? `Checked in since ${clock(d.entries.findLast((e) => e.kind === 'CHECK_IN' || e.kind === 'BREAK_END')?.at)} at ${d.branch?.name ?? last.branch.name}` : d.state === 'BREAK' && last ? `On a break since ${clock(last.at)}` : last ? `Checked out at ${clock(last.at)}` : 'You have not checked in today'}
          </p>
          <p className="mt-1 text-[14px] text-muted">{t?.expected ? `Your hours today: ${t.expected.start}–${t.expected.end}${t.expected.source === 'CLASSES' ? ', from your classes' : ''}` : 'No working hours are set for you today.'}</p>
        </div>

        {chooseBranch && (
          <Field label="Branch you are working at">
            {(p) => (
              <Select {...p} value={chosen} onChange={(e) => setBranchId(e.target.value)} className="max-w-sm">
                {!chosen && <option value="">Choose a branch</option>}
                {d.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}

        <div className="flex flex-wrap gap-3">
          {d.next.map((kind) => {
            const Icon = ICON[kind];
            // The main step is the one most people take next: check in, check out, or end the break.
            const main = kind === 'CHECK_IN' || kind === 'BREAK_END' || (kind === 'CHECK_OUT' && d.state === 'IN');
            return (
              <Button key={kind} size="lg" variant={main ? 'primary' : 'secondary'} className="min-w-40" loading={m.isPending && m.variables === kind} disabled={m.isPending || (kind === 'CHECK_IN' && chooseBranch && !chosen)} onClick={() => press(kind)}>
                <Icon /> {PUNCH_LABEL[kind]}
              </Button>
            );
          })}
        </div>

        {t && t.firstIn && (
          <dl className="grid grid-cols-3 gap-3 border-t border-line pt-4 text-[14px]">
            <div>
              <dt className="text-muted">Worked</dt>
              <dd className="font-semibold tabular-nums">{duration(t.workedMinutes)}</dd>
            </div>
            <div>
              <dt className="text-muted">Breaks</dt>
              <dd className="font-semibold tabular-nums">{duration(t.breakMinutes)}</dd>
            </div>
            <div>
              <dt className="text-muted">Notes</dt>
              <dd className="font-semibold">{dayNotes(t).join(', ') || 'On time'}</dd>
            </div>
          </dl>
        )}

        {d.entries.length > 0 && (
          <ol className="space-y-2 border-t border-line pt-4" aria-label="Today’s times">
            {d.entries.map((e) => (
              <li key={e.id} className="flex items-baseline gap-3 text-[14px]">
                <span className="w-12 shrink-0 font-semibold tabular-nums">{clock(e.at)}</span>
                <span>{PUNCH_DONE[e.kind]}</span>
                {e.source === 'MANUAL' && <Badge tone="info">Added by the office</Badge>}
              </li>
            ))}
          </ol>
        )}

        {historyHref && (
          <Link href={historyHref} className="inline-block text-[14px] font-semibold text-jade hover:underline">
            See my past days
          </Link>
        )}
      </div>
      <ConfirmDialog open={confirmOut} onOpenChange={setConfirmOut} title="Check out now?" description="Your working day ends here. If you come back later, you can check in again." confirmLabel="Check out" loading={m.isPending} onConfirm={() => m.mutate('CHECK_OUT')} />
    </Card>
  );
}
