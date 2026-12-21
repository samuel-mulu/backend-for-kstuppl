'use client';

import { SearchSelect } from '@/components/ui/search-select';
import { api } from '@/lib/api/client';
import { phoneText } from './shared';
import type { StudentRow } from './types';

export interface PickedStudent {
  id: string;
  label: string;
}

/** Finds a student by name, ID or phone. */
export function StudentPicker({ id, value, onChange }: { id?: string; value: PickedStudent | null; onChange: (s: PickedStudent | null) => void }) {
  return (
    <SearchSelect
      id={id}
      value={value?.id ?? null}
      selectedLabel={value?.label}
      queryKey="students"
      placeholder="Name, ID or phone"
      emptyText="No student found"
      load={async (search) => (await api.page<StudentRow>('admin/students', { search, limit: 20 })).data.map((s) => ({ value: s.id, label: s.fullName, hint: `${s.studentNo} · ${phoneText(s.phone)} · ${s.branch.name}` }))}
      onChange={(o) => onChange(o ? { id: o.value, label: o.label } : null)}
    />
  );
}
