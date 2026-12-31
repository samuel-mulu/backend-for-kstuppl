import type { AuthUser } from '../../common/auth.js';

/** What changed. Browsers answer by reloading that data through the protected API. */
export type LiveTopic = 'students' | 'payments' | 'sms' | 'finance' | 'notifications' | 'classes' | 'attendance' | 'timeclock' | 'chat';
export interface LiveEvent {
  topic: LiveTopic;
  /** Staff of this branch and staff of every branch are told. */
  branchId?: string | null;
  /** Only this account is told. */
  userId?: string;
}

type Listener = (event: LiveEvent) => void;
const listeners = new Set<Listener>();

/** Announces a change. Events carry no data, so a missed or extra event can never leak or corrupt anything. */
export function publish(...events: LiveEvent[]) {
  for (const event of events) for (const listener of listeners) listener(event);
}

export function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export type LiveUser = Pick<AuthUser, 'id' | 'roles' | 'staffBranchId'>;
