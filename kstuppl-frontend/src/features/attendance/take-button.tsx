'use client';

import { useMutation } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import type { Occurrence } from '@/features/classes/types';
import { api, errorMessage } from '@/lib/api/client';
import { AttendanceDialog } from './attendance-dialog';

/** Opens the attendance list of a meeting, turning it into a real session first if needed. */
export function TakeAttendanceButton({ item, size = 'sm' }: { item: Occurrence; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const open = useMutation({
    mutationFn: async () => item.sessionId ?? (await api.post<{ id: string }>(`classes/${item.classId}/sessions/ensure`, { slotId: item.slotId, date: item.date })).id,
    onSuccess: setSessionId,
    onError: (e) => toast.error('Attendance could not be opened', errorMessage(e)),
  });
  const held = item.status === 'DONE';
  return (
    <>
      <Button size={size} variant={held ? 'secondary' : 'primary'} loading={open.isPending} onClick={() => open.mutate()}>
        <ClipboardCheck /> {held ? 'Attendance' : 'Take attendance'}
      </Button>
      {sessionId && <AttendanceDialog sessionId={sessionId} onClose={() => setSessionId(null)} />}
    </>
  );
}
