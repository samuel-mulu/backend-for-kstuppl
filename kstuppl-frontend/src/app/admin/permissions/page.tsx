'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox, FormError } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';

interface Matrix {
  assignable: { key: string; description: string }[];
  superAdminOnly: { key: string; description: string }[];
  admin: string[];
}

export default function PermissionsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-permissions'], queryFn: () => api.get<Matrix>('admin/permissions') });
  const [selected, setSelected] = useSyncedState(useMemo(() => (q.data ? new Set(q.data.admin) : null), [q.data]));
  const save = useMutation({
    mutationFn: () => api.put<{ admin: string[] }>('admin/permissions', { permissions: [...(selected ?? [])] }),
    onSuccess: (r) => {
      qc.setQueryData<Matrix>(['admin-permissions'], (m) => (m ? { ...m, admin: r.admin } : m));
      setSelected(new Set(r.admin));
      toast.success('Administrator permissions updated', 'They apply to every administrator within 30 seconds.');
    },
  });

  if (q.isLoading || (!selected && !q.error)) return <LoadingBlock rows={8} />;
  if (q.error || !q.data || !selected) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const dirty = [...selected].sort().join() !== [...q.data.admin].sort().join();

  return (
    <>
      <PageHeader eyebrow="System" title="Permissions" description="Choose what accounts with the administrator role can do. Super administrators always hold every permission." />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Administrator role" />
          <ul className="divide-y divide-line">
            {q.data.assignable.map((p) => (
              <li key={p.key} className="px-5 py-3">
                <Checkbox
                  label={<span className="font-mono text-[13px]">{p.key}</span>}
                  description={p.description}
                  checked={selected.has(p.key)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(p.key);
                    else next.delete(p.key);
                    setSelected(next);
                  }}
                />
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 border-t border-line p-5">
            <FormError message={save.error ? errorMessage(save.error) : null} />
            <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
              Save permissions
            </Button>
            {dirty && (
              <Button variant="ghost" onClick={() => setSelected(new Set(q.data!.admin))}>
                Discard
              </Button>
            )}
          </div>
        </Card>
        <Card className="self-start">
          <CardHeader title="Super administrator only" description="Cannot be delegated" />
          <ul className="divide-y divide-line">
            {q.data.superAdminOnly.map((p) => (
              <li key={p.key} className="flex gap-3 px-5 py-3">
                <Lock className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <div>
                  <p className="font-mono text-[13px]">{p.key}</p>
                  <p className="text-[13px] text-muted">{p.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
