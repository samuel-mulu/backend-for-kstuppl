'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, Notice, PageHeader, StatusBadge } from '@/components/ui/display';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input, Select } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { ROLE_LABEL, type UserRow } from '@/features/admin/types';
import { useOfficeOptions } from '@/features/office/shared';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/api/types';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { contactOf, formatDate, relativeTime } from '@/lib/utils/format';

export default function UsersPage() {
  const s = useListState({ role: '', status: '' });
  const [inviting, setInviting] = useState(false);
  const q = useQuery({
    queryKey: ['admin-users', s.filters, s.debounced, s.page],
    queryFn: () => api.page<UserRow>('admin/users', { ...s.filters, search: s.debounced, page: s.page, limit: 20 }),
  });

  return (
    <>
      <PageHeader
        eyebrow="People"
        title="Users"
        description="Search accounts, review their activity and manage roles and access."
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlus /> Invite staff
          </Button>
        }
      />
      <Toolbar>
        <SearchBox label="Search users" placeholder="Name or email" value={s.search} onChange={s.setSearch} />
        <Select aria-label="Role" value={s.filters.role} onChange={(e) => s.setFilter('role', e.target.value)} className="w-44">
          <option value="">All roles</option>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" value={s.filters.status} onChange={(e) => s.setFilter('status', e.target.value)} className="w-40">
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </Select>
      </Toolbar>
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title="No accounts match" />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Roles</Th>
                <Th className="hidden md:table-cell">Joined</Th>
                <Th className="hidden lg:table-cell">Last sign-in</Th>
                <Th>Status</Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <Link href={`/admin/users/${u.id}`} className="font-semibold text-ink hover:text-jade">
                      {u.name}
                    </Link>
                    <p className="text-[13px] text-muted">
                      {contactOf(u)}
                      {!u.emailVerifiedAt && ' · unverified'}
                    </p>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <Badge key={r} tone={r === 'STUDENT' ? 'neutral' : r === 'INSTRUCTOR' ? 'info' : 'gold'}>
                          {ROLE_LABEL[r]}
                        </Badge>
                      ))}
                    </div>
                    {u.staffBranch && <p className="mt-1 text-[13px] text-muted">{u.staffBranch.name} branch</p>}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted md:table-cell">{formatDate(u.createdAt)}</Td>
                  <Td className="hidden whitespace-nowrap text-muted lg:table-cell">{u.lastLoginAt ? relativeTime(u.lastLoginAt) : 'Never'}</Td>
                  <Td>
                    <StatusBadge status={u.status} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </>
      )}
      <InviteDialog open={inviting} onOpenChange={setInviting} />
    </>
  );
}

const EMPTY_INVITE = { name: '', email: '', role: 'INSTRUCTOR' as 'INSTRUCTOR' | 'REGISTRAR' | 'ADMIN', branchId: '' };

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const canInviteAdmin = hasPermission(me, 'admins.manage');
  const { data: office } = useOfficeOptions(open && canInviteAdmin);
  const [form, setForm] = useState(EMPTY_INVITE);
  const [result, setResult] = useState<{ inviteUrl: string; emailSent: boolean; user: { name: string; email: string } } | null>(null);
  const m = useMutation({
    mutationFn: () => api.post<{ inviteUrl: string; emailSent: boolean; user: { id: string; name: string; email: string } }>('admin/invitations', { name: form.name, email: form.email, role: form.role, ...(form.role === 'REGISTRAR' ? { branchId: form.branchId || null } : {}) }),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
  const fe = m.error instanceof ApiError ? m.error.fieldErrors : {};
  const close = (o: boolean) => {
    if (!o) {
      setResult(null);
      setForm(EMPTY_INVITE);
      m.reset();
    }
    onOpenChange(o);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={result ? 'Invitation created' : 'Invite a staff member'}
      description={result ? undefined : 'Creates the account and a single-use link to set a password.'}
      footer={
        result ? (
          <Button onClick={() => close(false)}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()} disabled={form.name.trim().length < 2 || !form.email.includes('@')}>
              Create invitation
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-4">
          {result.emailSent ? (
            <Notice tone="success">
              We emailed {result.user.name} at {result.user.email}.
            </Notice>
          ) : (
            <Notice tone="warning" title="The email was not sent">
              Email delivery is not configured. Share this setup link with {result.user.name} through a trusted channel. It works once and expires.
            </Notice>
          )}
          <div className="flex gap-2">
            <Input readOnly value={result.inviteUrl} aria-label="Setup link" onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="secondary"
              size="icon"
              aria-label="Copy link"
              onClick={() => navigator.clipboard.writeText(result.inviteUrl).then(() => toast.success('Link copied'))}
            >
              <Copy />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
          <Field label="Full name" error={fe.name}>
            {(p) => <Input {...p} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} />}
          </Field>
          <Field label="Email" error={fe.email}>
            {(p) => <Input {...p} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}
          </Field>
          <Field label="Role" hint={canInviteAdmin ? undefined : 'Only a super administrator can invite registrars and administrators.'}>
            {(p) => (
              <Select {...p} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as typeof form.role })}>
                <option value="INSTRUCTOR">Instructor</option>
                {canInviteAdmin && <option value="REGISTRAR">Registrar & cashier</option>}
                {canInviteAdmin && <option value="ADMIN">Administrator</option>}
              </Select>
            )}
          </Field>
          {form.role === 'REGISTRAR' && (
            <Field label="Branch" error={fe.branchId} hint="A registrar limited to a branch sees only that branch’s students, payments and SMS.">
              {(p) => (
                <Select {...p} value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                  <option value="">All branches</option>
                  {office?.branches.filter((b) => b.isActive).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
}
