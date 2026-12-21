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

type Grants = { admin: string[]; registrar: string[] };
interface Matrix extends Grants {
  assignable: { key: string; description: string }[];
  registrarAssignable: string[];
  superAdminOnly: { key: string; description: string }[];
}

export default function PermissionsPage() {
  const q = useQuery({ queryKey: ['admin-permissions'], queryFn: () => api.get<Matrix>('admin/permissions') });
  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const m = q.data;

  return (
    <>
      <PageHeader eyebrow="System" title="Permissions" description="Choose what administrators and registrars can do. Super administrators always hold every permission." />
      <div className="grid max-w-6xl gap-6 lg:grid-cols-2">
        <RoleCard role="ADMIN" title="Administrator role" choices={m.assignable} granted={m.admin} />
        <div className="space-y-6">
          <RoleCard role="REGISTRAR" title="Registrar & cashier role" description="Office work only. Each registrar can be limited to one branch on their user page." choices={m.assignable.filter((p) => m.registrarAssignable.includes(p.key))} granted={m.registrar} />
          <Card>
            <CardHeader title="Super administrator only" description="Cannot be delegated" />
            <ul className="divide-y divide-line">
              {m.superAdminOnly.map((p) => (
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
      </div>
    </>
  );
}

function RoleCard({ role, title, description, choices, granted }: { role: 'ADMIN' | 'REGISTRAR'; title: string; description?: string; choices: Matrix['assignable']; granted: string[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useSyncedState(useMemo(() => new Set(granted), [granted]));
  const save = useMutation({
    mutationFn: () => api.put<Grants>('admin/permissions', { role, permissions: [...selected] }),
    onSuccess: (r) => {
      qc.setQueryData<Matrix>(['admin-permissions'], (m) => (m ? { ...m, ...r } : m));
      toast.success('Permissions updated', 'They apply to everyone with this role within 30 seconds.');
    },
  });
  const dirty = [...selected].sort().join() !== [...granted].sort().join();
  return (
    <Card className="self-start">
      <CardHeader title={title} description={description} />
      <ul className="divide-y divide-line">
        {choices.map((p) => (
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
      <div className="flex flex-wrap items-center gap-3 border-t border-line p-5">
        <FormError message={save.error ? errorMessage(save.error) : null} />
        <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
          Save permissions
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setSelected(new Set(granted))}>
            Discard
          </Button>
        )}
      </div>
    </Card>
  );
}
