'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '@/components/ui/display';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/form';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ROLE_LABEL, type UserRow } from '@/features/admin/types';
import { useOfficeOptions } from '@/features/office/shared';
import { StudentDialog } from '@/features/office/student-dialog';
import { api, errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/api/types';
import { hasPermission, useMe } from '@/lib/auth/use-session';
import { formatDate, formatDateTime, money, showPhone } from '@/lib/utils/format';

interface UserDetail extends UserRow {
  instructorProfile: { headline: string; bio: string; expertise: string; website: string | null; status: string } | null;
  enrollments: { id: string; status: string; source: string; progressPercent: number; createdAt: string; course: { id: string; title: string } }[];
  orders: { id: string; status: string; totalMinor: number; createdAt: string }[];
}

const ALL_ROLES: Role[] = ['STUDENT', 'INSTRUCTOR', 'REGISTRAR', 'ADMIN', 'SUPER_ADMIN'];
const PRIVILEGED: Role[] = ['REGISTRAR', 'ADMIN', 'SUPER_ADMIN'];

export default function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin-user', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<UserDetail>(`admin/users/${id}`) });
  const [recordOpen, setRecordOpen] = useState(false);
  const canAdmins = hasPermission(me, 'admins.manage');
  const { data: office } = useOfficeOptions(canAdmins);
  const [statusOpen, setStatusOpen] = useState(false);
  const [roleAction, setRoleAction] = useState<{ role: Role; grant: boolean } | null>(null);

  const done = (data: UserDetail, msg: string) => {
    qc.setQueryData(key, data);
    void qc.invalidateQueries({ queryKey: ['admin-users'] });
    toast.success(msg);
  };
  const status = useMutation({
    mutationFn: (reason: string) => api.patch<UserDetail>(`admin/users/${id}/status`, { status: q.data?.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE', reason }),
    onSuccess: (d) => {
      setStatusOpen(false);
      done(d, d.status === 'SUSPENDED' ? 'Account suspended and signed out everywhere' : 'Account reactivated');
    },
    onError: (e) => toast.error('Status not changed', errorMessage(e)),
  });
  const role = useMutation({
    mutationFn: (a: { role: Role; grant: boolean }) => (a.grant ? api.post<UserDetail>(`admin/users/${id}/roles`, { role: a.role }) : api.delete<UserDetail>(`admin/users/${id}/roles/${a.role}`)),
    onSuccess: (d, a) => {
      setRoleAction(null);
      done(d, a.grant ? `${ROLE_LABEL[a.role]} role granted` : `${ROLE_LABEL[a.role]} role removed`);
    },
    onError: (e) => toast.error('Role not changed', errorMessage(e)),
  });
  const branch = useMutation({
    mutationFn: (branchId: string) => api.put<UserDetail>(`admin/users/${id}/branch`, { branchId: branchId || null }),
    onSuccess: (d) => done(d, d.staffBranch ? `Now limited to ${d.staffBranch.name}` : 'Now sees all branches'),
    onError: (e) => toast.error('Branch not changed', errorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const u = q.data;
  const self = me?.id === u.id;
  const editable = (r: Role) => !PRIVILEGED.includes(r) || (canAdmins && !self);

  return (
    <>
      <Link href="/admin/users" className="mb-4 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Users
      </Link>
      <PageHeader
        eyebrow="Account"
        title={u.name}
        description={`${[u.email, showPhone(u.phone)].filter(Boolean).join(' · ')} · joined ${formatDate(u.createdAt)} · ${u.email ? (u.emailVerifiedAt ? 'email verified' : 'email not verified') : 'phone account'} · last sign-in ${u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'never'}`}
        actions={
          <>
            <StatusBadge status={u.status} />
            {u.student && hasPermission(me, 'students.manage') && (
              <Button variant="secondary" size="sm" onClick={() => setRecordOpen(true)}>
                Student record {u.student.studentNo}
              </Button>
            )}
            {!self && (
              <Button variant={u.status === 'ACTIVE' ? 'danger-outline' : 'secondary'} size="sm" onClick={() => setStatusOpen(true)}>
                {u.status === 'ACTIVE' ? 'Suspend account' : 'Reactivate'}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Enrollments" description="Most recent 20" />
            {!u.enrollments.length ? (
              <p className="p-5 text-[14px] text-muted">No enrollments.</p>
            ) : (
              <Table className="border-0">
                <THead>
                  <tr>
                    <Th>Course</Th>
                    <Th className="hidden sm:table-cell">Source</Th>
                    <Th className="text-right">Progress</Th>
                    <Th>Status</Th>
                  </tr>
                </THead>
                <TBody>
                  {u.enrollments.map((e) => (
                    <Tr key={e.id}>
                      <Td>
                        <Link href={`/admin/courses/${e.course.id}`} className="hover:text-jade">
                          {e.course.title}
                        </Link>
                        <p className="text-[12px] text-muted">{formatDate(e.createdAt)}</p>
                      </Td>
                      <Td className="hidden text-muted sm:table-cell">{e.source.replace(/_/g, ' ').toLowerCase()}</Td>
                      <Td className="text-right tabular-nums">{e.progressPercent}%</Td>
                      <Td>
                        <StatusBadge status={e.status} />
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          {hasPermission(me, 'finance.view') && (
            <Card>
              <CardHeader title="Orders" description="Most recent 10" />
              {!u.orders.length ? (
                <p className="p-5 text-[14px] text-muted">No orders.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {u.orders.map((o) => (
                    <li key={o.id}>
                      <Link href={`/admin/orders/${o.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper">
                        <span className="flex-1 text-[14px]">{formatDateTime(o.createdAt)}</span>
                        <span className="tabular-nums">{money(o.totalMinor)}</span>
                        <StatusBadge status={o.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {u.instructorProfile && u.instructorProfile.headline && (
            <Card>
              <CardHeader title="Instructor profile" description={u.instructorProfile.headline} />
              <div className="space-y-3 p-5 text-[14px]">
                <p className="whitespace-pre-line">{u.instructorProfile.bio}</p>
                <p className="text-muted">Expertise: {u.instructorProfile.expertise}</p>
                {u.instructorProfile.website && (
                  <a href={u.instructorProfile.website} target="_blank" rel="noopener noreferrer nofollow" className="text-jade hover:underline">
                    {u.instructorProfile.website}
                  </a>
                )}
              </div>
            </Card>
          )}
        </div>

        <Card className="self-start">
          <CardHeader title="Roles" description="Every account keeps at least one role." />
          <ul className="divide-y divide-line">
            {ALL_ROLES.map((r) => {
              const has = u.roles.includes(r);
              return (
                <li key={r} className="flex items-center gap-3 px-5 py-3">
                  <span className="flex-1 text-[14px]">
                    {ROLE_LABEL[r]}
                    {has && <span className="ml-2 text-[12px] font-semibold text-success">granted</span>}
                  </span>
                  {editable(r) && (
                    <Button size="sm" variant={has ? 'ghost' : 'secondary'} onClick={() => setRoleAction({ role: r, grant: !has })} disabled={has && u.roles.length === 1}>
                      {has ? 'Remove' : 'Grant'}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {u.roles.includes('REGISTRAR') && (
            <div className="border-t border-line px-5 py-4">
              <Field label="Branch" hint="Limits students, payments and SMS to one branch.">
                {(p) => (
                  <Select {...p} value={u.staffBranch?.id ?? ''} disabled={!canAdmins || self || branch.isPending} onChange={(e) => branch.mutate(e.target.value)}>
                    <option value="">All branches</option>
                    {(office?.branches ?? (u.staffBranch ? [u.staffBranch] : [])).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
          <p className="border-t border-line px-5 py-3 text-[12px] text-muted">
            {u._count.courses} courses authored · {u._count.enrollments} enrollments
          </p>
        </Card>
      </div>

      <ConfirmDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        title={u.status === 'ACTIVE' ? `Suspend ${u.name}?` : `Reactivate ${u.name}?`}
        description={u.status === 'ACTIVE' ? 'They are signed out everywhere and cannot sign in until reactivated. Their data is kept.' : 'They will be able to sign in again.'}
        confirmLabel={u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
        tone={u.status === 'ACTIVE' ? 'danger' : 'primary'}
        reason={{ label: 'Reason', required: true }}
        loading={status.isPending}
        onConfirm={(reason) => status.mutate(reason)}
      />
      <ConfirmDialog
        open={Boolean(roleAction)}
        onOpenChange={(o) => !o && setRoleAction(null)}
        title={roleAction ? `${roleAction.grant ? 'Grant' : 'Remove'} the ${ROLE_LABEL[roleAction.role].toLowerCase()} role?` : ''}
        description={roleAction?.grant && PRIVILEGED.includes(roleAction.role) ? (roleAction.role === 'REGISTRAR' ? 'This gives access to students and payments of all branches. You can limit it to one branch afterwards. The change is audited.' : 'This gives access to platform administration. The change is audited.') : 'The change takes effect at their next request and is audited.'}
        confirmLabel={roleAction?.grant ? 'Grant role' : 'Remove role'}
        tone={roleAction?.grant ? 'primary' : 'danger'}
        loading={role.isPending}
        onConfirm={() => roleAction && role.mutate(roleAction)}
      />
      {recordOpen && u.student && <StudentDialog id={u.student.id} onClose={() => setRecordOpen(false)} />}
    </>
  );
}
