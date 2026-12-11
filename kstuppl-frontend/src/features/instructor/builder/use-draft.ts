'use client';

import { useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api/client';
import type { ManagedCourse } from '../types';
import { useUnsavedWarning, useUpdateCourse } from '../use-course';

/**
 * Local draft of a subset of course fields. Tracks unsaved changes, warns before leaving the page,
 * and saves only the fields that changed.
 */
export function useCourseDraft<T extends Record<string, unknown>>(course: ManagedCourse, pick: (c: ManagedCourse) => T, toPatch: (draft: T) => Record<string, unknown> = (d) => d) {
  const toast = useToast();
  const initial = useMemo(() => pick(course), [course, pick]);
  const [draft, setDraft] = useSyncedState<T>(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useUnsavedWarning(dirty);
  const update = useUpdateCourse(course.id);

  async function save() {
    const patch = toPatch(draft);
    const base = toPatch(initial);
    const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k])));
    if (!Object.keys(changed).length) return;
    try {
      await update.mutateAsync(changed);
      toast.success('Saved');
    } catch (e) {
      toast.error('Could not save', errorMessage(e));
      throw e;
    }
  }
  const set = <K extends keyof T>(key: K, value: T[K]) => setDraft((d) => ({ ...d, [key]: value }));
  return { draft, set, setDraft, dirty, save, saving: update.isPending, error: update.error ? errorMessage(update.error) : null };
}
