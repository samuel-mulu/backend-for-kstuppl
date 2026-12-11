'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/lib/api/client';
import type { ManagedCourse } from './types';

export const courseKey = (id: string) => ['instructor-course', id] as const;

export function useManagedCourse(id: string, scope: 'instructor' | 'admin' = 'instructor') {
  return useQuery({ queryKey: courseKey(id), queryFn: () => api.get<ManagedCourse>(`${scope}/courses/${id}`), staleTime: 10_000 });
}

/** Mutation that refreshes the course after success. */
export function useCourseMutation<TVars, TResult = unknown>(courseId: string, fn: (vars: TVars) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: courseKey(courseId) }),
  });
}

export function useUpdateCourse(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.patch<ManagedCourse>(`instructor/courses/${courseId}`, patch),
    onSuccess: (course) => qc.setQueryData(courseKey(courseId), course),
  });
}

/** Warns before leaving the page while a form has unsaved changes. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}
