'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/form';
import { Pagination, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { SearchBox, Toolbar, useListState } from '@/features/admin/toolbar';
import { birr, BirrField, BranchFilter, DateRange, dayText, ExportButton, FilterSelect, parseBirr, todayIso, useOfficeOptions } from '@/features/office/shared';
import type { FinanceKind, Named } from '@/features/office/types';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import { useMe } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils/format';

interface Category extends Named {
  kind: FinanceKind;
  position: number;
  isActive: boolean;
  used: number;
}
interface EntryRow {
  id: string;
  kind: FinanceKind;
  amountMinor: number;
  occurredOn: string;
  description: string;
  reference: string | null;
  handledBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  category: Named;
  branch: Named | null;
  method: Named | null;
  recordedBy: { name: string } | null;
}
const KIND: Record<FinanceKind, string> = { INCOME: 'Income', EXPENSE: 'Expense' };
const useCategories = () => useQuery({ queryKey: ['finance', 'categories'], queryFn: () => api.get<Category[]>('admin/finance/categories') });

export default function AccountingPage() {
  const [adding, setAdding] = useState<FinanceKind | null>(null);
  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Income & expenses"
        description="Only money that is not a student payment. Student payments and online course sales are added to the finance report automatically."
        actions={
          <>
            <Button variant="secondary" onClick={() => setAdding('EXPENSE')}>
              <Plus /> Add expense
            </Button>
            <Button onClick={() => setAdding('INCOME')}>
              <Plus /> Add other income
            </Button>
          </>
        }
      />
      <Tabs defaultValue="entries">
        <TabsList>
          <TabsTrigger value="entries">Entries</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
        </TabsList>
        <TabsContent value="entries">
          <Entries />
        </TabsContent>
        <TabsContent value="categories">
          <div className="grid gap-6 lg:grid-cols-2">
            <Categories kind="INCOME" />
            <Categories kind="EXPENSE" />
          </div>
        </TabsContent>
      </Tabs>
      {adding && <EntryDialog kind={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

const EMPTY = { kind: '', categoryId: '', branchId: '', methodId: '', state: '', from: '', to: '' };

function Entries() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: options } = useOfficeOptions();
  const { data: categories } = useCategories();
  const s = useListState(EMPTY);
  const [voiding, setVoiding] = useState<EntryRow | null>(null);
  const filters = { ...s.filters, search: s.debounced };
  const q = useQuery({ queryKey: ['finance', 'entries', filters, s.page], queryFn: () => api.page<EntryRow>('admin/finance/entries', { ...filters, page: s.page, limit: 20 }), placeholderData: keepPreviousData });
  const totals = useQuery({ queryKey: ['finance', 'totals', filters], queryFn: () => api.get<{ incomeMinor: number; expenseMinor: number; netMinor: number }>('admin/finance/entries/totals', filters), placeholderData: keepPreviousData });
  const t = totals.data;
  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post(`admin/finance/entries/${id}/void`, { reason }),
    onSuccess: () => {
      for (const key of ['finance', 'finance-report']) void qc.invalidateQueries({ queryKey: [key] });
      setVoiding(null);
      toast.success('Entry voided');
    },
    onError: (e) => toast.error('Not voided', errorMessage(e)),
  });

  return (
    <>
      <Toolbar>
        <SearchBox label="Search entries" placeholder="Description, reference or person" value={s.search} onChange={s.setSearch} />
        <FilterSelect
          label="Kind"
          all="Income and expenses"
          value={s.filters.kind}
          onChange={(v) => {
            s.setFilter('kind', v);
            s.setFilter('categoryId', '');
          }}
          options={[{ id: 'INCOME', name: 'Other income' }, { id: 'EXPENSE', name: 'Expenses' }]}
          className="sm:w-52"
        />
        <FilterSelect label="Category" all="All categories" value={s.filters.categoryId} onChange={(v) => s.setFilter('categoryId', v)} options={(categories ?? []).filter((c) => !s.filters.kind || c.kind === s.filters.kind)} />
        <BranchFilter value={s.filters.branchId} onChange={(v) => s.setFilter('branchId', v)} />
        <FilterSelect label="Payment method" all="All methods" value={s.filters.methodId} onChange={(v) => s.setFilter('methodId', v)} options={options?.paymentMethods ?? []} />
        <FilterSelect label="Status" all="Valid and voided" value={s.filters.state} onChange={(v) => s.setFilter('state', v)} options={[{ id: 'VALID', name: 'Valid' }, { id: 'VOIDED', name: 'Voided' }]} />
        <DateRange label="Date" from={s.filters.from} to={s.filters.to} onFrom={(v) => s.setFilter('from', v)} onTo={(v) => s.setFilter('to', v)} />
        <span className="sm:ml-auto">
          <ExportButton path="admin/finance/entries/export" query={filters} />
        </span>
      </Toolbar>
      <dl className="mb-6 grid divide-y divide-line border border-line bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {(
          [
            ['Other income', t?.incomeMinor],
            ['Expenses', t?.expenseMinor],
            ['Difference', t?.netMinor],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="px-5 py-4">
            <dt className="text-[14px] text-muted">{label}</dt>
            <dd className="mt-1 font-heading text-[22px] font-bold tabular-nums">{value === undefined ? '–' : birr(value)}</dd>
          </div>
        ))}
      </dl>
      {q.isLoading ? (
        <LoadingBlock rows={6} />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState title={Object.values(filters).some(Boolean) ? 'No entries match' : 'No entries yet'} />
      ) : (
        <div className={cn(q.isPlaceholderData && 'opacity-60')}>
          <Table>
            <THead>
              <tr>
                <Th>Date</Th>
                <Th>Description</Th>
                <Th className="hidden md:table-cell">Category</Th>
                <Th className="hidden lg:table-cell">Branch</Th>
                <Th className="hidden xl:table-cell">Method</Th>
                <Th className="hidden xl:table-cell">Recorded by</Th>
                <Th className="text-right">Amount</Th>
                <Th>
                  <span className="sr-only">Action</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {q.data.data.map((e) => (
                <Tr key={e.id} className={e.voidedAt ? 'text-muted' : undefined}>
                  <Td className="whitespace-nowrap">{dayText(e.occurredOn)}</Td>
                  <Td>
                    {e.description}
                    <p className="text-[13px] text-muted">{[e.handledBy, e.reference].filter(Boolean).join(', ')}</p>
                    {e.voidedAt && <p className="text-[13px] text-danger">Voided: {e.voidReason}</p>}
                  </Td>
                  <Td className="hidden md:table-cell">{e.category.name}</Td>
                  <Td className="hidden lg:table-cell">{e.branch?.name ?? '—'}</Td>
                  <Td className="hidden xl:table-cell">{e.method?.name ?? '—'}</Td>
                  <Td className="hidden text-muted xl:table-cell">{e.recordedBy?.name ?? '—'}</Td>
                  <Td className="whitespace-nowrap text-right">
                    <span className={cn('font-semibold tabular-nums', e.voidedAt && 'line-through')}>{birr(e.amountMinor)}</span>
                    <p>
                      <Badge tone={e.kind === 'INCOME' ? 'success' : 'gold'}>{KIND[e.kind]}</Badge>
                    </p>
                  </Td>
                  <Td className="text-right">
                    {!e.voidedAt && (
                      <Button size="icon" variant="ghost" aria-label={`Void ${e.description}`} title="Void" onClick={() => setVoiding(e)}>
                        <Ban />
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={q.data.meta} onPage={s.setPage} />
        </div>
      )}
      <ConfirmDialog
        open={Boolean(voiding)}
        onOpenChange={(o) => !o && setVoiding(null)}
        title="Void this entry?"
        description={voiding && `${voiding.description}, ${birr(voiding.amountMinor)}. It stays in the list as voided and no longer counts. If something was wrong, enter it again afterwards.`}
        confirmLabel="Void entry"
        tone="danger"
        reason={{ label: 'Reason', required: true }}
        loading={remove.isPending}
        onConfirm={(reason) => voiding && remove.mutate({ id: voiding.id, reason })}
      />
    </>
  );
}

function EntryDialog({ kind, onClose }: { kind: FinanceKind; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const { data: options } = useOfficeOptions();
  const { data: categories } = useCategories();
  const [f, setF] = useState({ categoryId: '', branchId: me?.staffBranch?.id ?? '', methodId: '', amount: '', occurredOn: todayIso(), description: '', reference: '', handledBy: '' });
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const m = useMutation({
    mutationFn: (amountMinor: number) => api.post('admin/finance/entries', { kind, categoryId: f.categoryId, branchId: f.branchId || null, methodId: f.methodId || null, amountMinor, occurredOn: f.occurredOn, description: f.description.trim(), reference: f.reference.trim() || null, handledBy: f.handledBy.trim() || null }),
    onSuccess: () => {
      for (const key of ['finance', 'finance-report']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(kind === 'INCOME' ? 'Income saved' : 'Expense saved');
      onClose();
    },
  });
  const fe = { ...(m.error instanceof ApiError ? m.error.fieldErrors : {}), ...wrong };
  const choices = (categories ?? []).filter((c) => c.kind === kind && c.isActive);
  const submit = () => {
    const amount = parseBirr(f.amount);
    const w: Record<string, string> = {};
    if (!amount) w.amountMinor = 'Enter an amount in birr';
    if (!f.categoryId) w.categoryId = 'Choose a category';
    if (f.description.trim().length < 2) w.description = 'Describe this entry';
    setWrong(w);
    if (!Object.keys(w).length && amount) m.mutate(amount);
  };
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="lg"
      title={kind === 'INCOME' ? 'Add other income' : 'Add expense'}
      description={kind === 'INCOME' ? 'Do not enter student payments here. They are counted already.' : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={submit}>
            {kind === 'INCOME' ? 'Save income' : 'Save expense'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error && !Object.keys(fe).length ? errorMessage(m.error) : null} />
        <div className="grid gap-4 sm:grid-cols-2">
          <BirrField label="Amount" value={f.amount} onChange={(amount) => set({ amount })} error={fe.amountMinor} autoFocus />
          <Field label="Date" error={fe.occurredOn}>
            {(p) => <Input {...p} type="date" max={todayIso()} value={f.occurredOn} onChange={(e) => set({ occurredOn: e.target.value })} />}
          </Field>
          <Field label="Category" error={fe.categoryId}>
            {(p) => (
              <Select {...p} value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
                <option value="">Choose…</option>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Branch" optional error={fe.branchId}>
            {(p) => (
              <Select {...p} value={f.branchId} disabled={Boolean(me?.staffBranch)} onChange={(e) => set({ branchId: e.target.value })}>
                <option value="">No branch</option>
                {options?.branches.filter((b) => b.isActive).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Description" error={fe.description}>
          {(p) => <Input {...p} value={f.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} placeholder={kind === 'INCOME' ? 'For example: hall rent, December' : 'For example: internet bill, December'} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Method" optional error={fe.methodId}>
            {(p) => (
              <Select {...p} value={f.methodId} onChange={(e) => set({ methodId: e.target.value })}>
                <option value="">Choose…</option>
                {options?.paymentMethods.filter((x) => x.isActive).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Reference" optional error={fe.reference}>
            {(p) => <Input {...p} value={f.reference} maxLength={100} onChange={(e) => set({ reference: e.target.value })} />}
          </Field>
          <Field label={kind === 'INCOME' ? 'Received from' : 'Paid to'} optional error={fe.handledBy}>
            {(p) => <Input {...p} value={f.handledBy} maxLength={120} onChange={(e) => set({ handledBy: e.target.value })} />}
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

function Categories({ kind }: { kind: FinanceKind }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useCategories();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Category | null>(null);
  const changed = () => void qc.invalidateQueries({ queryKey: ['finance'] });
  const add = useMutation({
    mutationFn: () => api.post('admin/finance/categories', { kind, name: name.trim() }),
    onSuccess: () => {
      setName('');
      changed();
    },
    onError: (e) => toast.error('Not added', errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`admin/finance/categories/${id}`), onSuccess: changed, onError: (e) => toast.error('Not deleted', errorMessage(e)) });
  const rows = (q.data ?? []).filter((c) => c.kind === kind);
  return (
    <Card className="self-start">
      <CardHeader title={kind === 'INCOME' ? 'Other income' : 'Expenses'} />
      {q.isLoading ? (
        <LoadingBlock className="p-5" />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-2 pl-5 pr-3">
              <span className="min-w-0 flex-1">
                {c.name} {!c.isActive && <Badge>Inactive</Badge>}
              </span>
              <Button size="icon" variant="ghost" aria-label={`Edit ${c.name}`} title="Edit" onClick={() => setEditing(c)}>
                <Pencil />
              </Button>
              {c.used === 0 && (
                <Button size="icon" variant="ghost" aria-label={`Delete ${c.name}`} title="Delete" onClick={() => remove.mutate(c.id)}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2 border-t border-line p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) add.mutate();
        }}
      >
        <Input aria-label="New category" placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <Button type="submit" variant="secondary" loading={add.isPending} disabled={name.trim().length < 2}>
          Add
        </Button>
      </form>
      {editing && (
        <CategoryDialog
          category={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            changed();
            setEditing(null);
          }}
        />
      )}
    </Card>
  );
}

function CategoryDialog({ category: c, onClose, onSaved }: { category: Category; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(c.name);
  const [isActive, setActive] = useState(c.isActive);
  const m = useMutation({ mutationFn: () => api.patch(`admin/finance/categories/${c.id}`, { name: name.trim(), isActive }), onSuccess: onSaved });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="sm"
      title="Edit category"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} disabled={name.trim().length < 2} onClick={() => m.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={m.error ? errorMessage(m.error) : null} />
        <Field label="Name">{(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
        <Checkbox label="Active" description="Inactive categories cannot be chosen for new entries." checked={isActive} onChange={(e) => setActive(e.target.checked)} />
      </div>
    </Dialog>
  );
}
