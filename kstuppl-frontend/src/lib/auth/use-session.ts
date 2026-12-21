'use client';

import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { api, ApiError } from '@/lib/api/client';
import type { Me, Role } from '@/lib/api/types';

const hasSessionHint = () => typeof document !== 'undefined' && document.cookie.split('; ').some((c) => c.startsWith('kst_session='));

const noop = () => () => undefined;
/** False while React hydrates server HTML, true afterwards (and on every client-side mount). */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/**
 * The signed-in user, or null for visitors.
 *
 * The server never knows the session, so it renders the loading state. A component that hydrates
 * after the query has already settled (for example inside a later Suspense boundary) must still
 * render that same loading state first, or React reports a hydration mismatch.
 */
export function useMe(): UseQueryResult<Me | null> {
  const query = useMeQuery();
  const hydrated = useHydrated();
  if (hydrated) return query;
  return { ...query, data: undefined, status: 'pending', isPending: true, isLoading: true, isSuccess: false, isError: false, error: null } as UseQueryResult<Me | null>;
}

function useMeQuery() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: async () => {
      if (!hasSessionHint()) return null;
      try {
        return await api.get<Me>('me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export const hasRole = (me: Me | null | undefined, ...roles: Role[]) => Boolean(me?.roles.some((r) => roles.includes(r)));
export const isStaff = (me: Me | null | undefined) => hasRole(me, 'ADMIN', 'SUPER_ADMIN');
/** Everyone who may open the administration area. Each page still checks its own permission. */
export const usesAdmin = (me: Me | null | undefined) => isStaff(me) || hasRole(me, 'REGISTRAR');
export const hasPermission = (me: Me | null | undefined, permission: string) => Boolean(me && (me.roles.includes('SUPER_ADMIN') || me.permissions.includes(permission)));

/** First page of the administration area: registrars start at the student table. */
export const adminHome = (me: Me) => (isStaff(me) ? '/admin' : '/admin/students');

/** Where a user lands after signing in. */
export function homeFor(me: Me) {
  if (usesAdmin(me)) return adminHome(me);
  if (hasRole(me, 'INSTRUCTOR')) return '/instructor';
  if (!me.onboarded) return '/onboarding';
  return '/learning';
}

/** Only allow same-site relative redirects after sign-in. */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/api/') ? next : null;
}

export function useSignOut() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => api.post('auth/logout'),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(['me'], null);
      router.replace('/');
      router.refresh();
    },
  });
}

/** Stores the user returned by sign-in endpoints so the UI updates without another request. */
export function useAcceptSession() {
  const qc = useQueryClient();
  return (user: Me) => {
    qc.clear();
    qc.setQueryData(['me'], user);
  };
}
