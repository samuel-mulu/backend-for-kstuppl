'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Socket } from 'socket.io-client';
import { ATTENDANCE_KEYS, CLASS_KEYS } from '@/features/classes/keys';
import { CHAT_KEYS } from '@/features/chat/types';
import { TIMECLOCK_KEYS } from '@/features/timeclock/types';
import { api } from '@/lib/api/client';

/** Which cached data each kind of change makes out of date. */
const KEYS: Record<string, string[]> = {
  students: ['students', 'student', 'student-due', 'student-history', 'programs', 'my-training'],
  payments: ['student-payments', 'students', 'student', 'student-due', 'student-history', 'finance-report', 'my-training'],
  sms: ['sms', 'student'],
  finance: ['finance', 'finance-report'],
  // Students are told about approvals and payments with a notification, so their own pages follow it.
  notifications: ['notifications', 'my-training', 'enrollments'],
  classes: CLASS_KEYS,
  timeclock: TIMECLOCK_KEYS,
  chat: CHAT_KEYS,
  attendance: ATTENDANCE_KEYS,
};
const POLL_MS = 60_000;
const RETRY_MS = 30_000;

/**
 * Keeps open pages up to date. The server only says what changed; the data itself is read again
 * from the normal protected API. While there is no connection, pages check once a minute instead.
 */
export function LiveUpdates() {
  const qc = useQueryClient();

  useEffect(() => {
    let closed = false;
    let connected = false;
    let socket: Socket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let flush: ReturnType<typeof setTimeout> | undefined;
    const waiting = new Set<string>();

    const refresh = (topics: string[]) => {
      for (const key of new Set(topics.flatMap((t) => KEYS[t] ?? []))) void qc.invalidateQueries({ queryKey: [key] });
    };
    // A group SMS or a busy cash desk causes many events at once; one refresh covers them.
    const onChanged = (topic: string) => {
      waiting.add(topic);
      flush ??= setTimeout(() => {
        refresh([...waiting]);
        waiting.clear();
        flush = undefined;
      }, 400);
    };
    const later = () => {
      clearTimeout(retry);
      if (!closed) retry = setTimeout(() => void connect(), RETRY_MS);
    };

    /** Every connection needs a new ticket, so reconnecting is done here and not by the library. */
    async function connect() {
      try {
        const [{ io }, { ticket, url }] = await Promise.all([import('socket.io-client'), api.post<{ ticket: string; url: string }>('me/live-ticket')]);
        if (closed) return;
        socket?.close();
        socket = io(url, { path: '/live', auth: { ticket }, transports: ['websocket'], reconnection: false });
        socket.on('connect', () => {
          connected = true;
          refresh(Object.keys(KEYS)); // anything that changed while there was no connection
        });
        socket.on('changed', onChanged);
        socket.on('connect_error', later);
        socket.on('disconnect', (reason) => {
          connected = false;
          if (closed) return;
          // The server renews long connections on purpose; return at once, with a little spread.
          if (reason === 'io server disconnect') retry = setTimeout(() => void connect(), 500 + Math.random() * 2000);
          else later();
        });
      } catch {
        later();
      }
    }

    void connect();
    const poll = setInterval(() => {
      if (!connected && document.visibilityState === 'visible') refresh(Object.keys(KEYS));
    }, POLL_MS);
    return () => {
      closed = true;
      clearTimeout(retry);
      clearTimeout(flush);
      clearInterval(poll);
      socket?.close();
    };
  }, [qc]);

  return null;
}
