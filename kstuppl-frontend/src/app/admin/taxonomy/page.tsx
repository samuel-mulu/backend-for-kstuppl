'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/navigation';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { Category, Taxonomy } from '@/lib/api/types';

type Kind = 'category' | 'level' | 'subject' | 'language';
const ENDPOINT: Record<Kind, string> = { category: 'admin/categories', level: 'admin/levels', subject: 'admin/subjects', language: 'admin/languages' };
const NOUN: Record<Kind, string> = { category: 'category', level: 'education level', subject: 'subject', language: 'language' };

type Values = Record<string, string | number | boolean | null>;
interface Editing {
  kind: Kind;
  id: string | null;
  values: Values;
}

const blank = (kind: Kind): Values =>
  ({
    category: { name: '', description: '', audience: '', parentId: '', position: 0, isActive: true },
    level: { name: '', categoryId: '', position: 0, isActive: true },
    subject: { name: '', categoryId: '', isActive: true },
    language: { code: '', name: '', nativeName: '', isActive: true },
  })[kind];

export default function TaxonomyPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-taxonomy'], queryFn: () => api.get<Taxonomy>('admin/taxonomy') });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<{ kind: Kind; id: string; name: string } | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-taxonomy'] });
    void qc.invalidateQueries({ queryKey: ['taxonomy'] });
  };
  const save = useMutation({
    mutationFn: (e: Editing) => {
      const body: Values = {};
      for (const [k, v] of Object.entries(e.values)) body[k] = (k === 'parentId' || k === 'categoryId') && v === '' ? null : v;
      return e.id ? api.patch(`${ENDPOINT[e.kind]}/${e.id}`, body) : api.post(ENDPOINT[e.kind], body);
    },
    onSuccess: (_d, e) => {
      setEditing(null);
      refresh();
      toast.success(e.id ? 'Saved' : `New ${NOUN[e.kind]} added`);
    },
  });
  const toggle = useMutation({
    mutationFn: (v: { kind: Kind; id: string; isActive: boolean }) => api.patch(`${ENDPOINT[v.kind]}/${v.id}`, { isActive: v.isActive }),
    onSuccess: refresh,
    onError: (e) => toast.error('Not changed', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (v: { kind: Kind; id: string }) => api.delete(`admin/taxonomy/${v.kind}/${v.id}`),
    onSuccess: () => {
      setRemoving(null);
      refresh();
      toast.success('Deleted');
    },
    onError: (e) => toast.error('Not deleted', errorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const t = q.data;
  const catName = (id: string | null) => (id ? (t.categories.find((c) => c.id === id)?.name ?? '—') : 'All categories');

  const open = (kind: Kind, row?: Record<string, unknown> & { id: string }) => {
    save.reset();
    const values = blank(kind);
    if (row) for (const k of Object.keys(values)) values[k] = (row[k] as Values[string]) ?? (typeof values[k] === 'string' ? '' : values[k]);
    setEditing({ kind, id: row?.id ?? null, values });
  };

  const actions = (kind: Kind, row: { id: string; name: string; isActive: boolean } & Record<string, unknown>, canDelete = true) => (
    <div className="flex items-center justify-end gap-1">
      <Button size="sm" variant="ghost" onClick={() => toggle.mutate({ kind, id: row.id, isActive: !row.isActive })}>
        {row.isActive ? 'Deactivate' : 'Activate'}
      </Button>
      <Button size="icon" variant="ghost" aria-label={`Edit ${row.name}`} onClick={() => open(kind, row)}>
        <Pencil />
      </Button>
      {canDelete && (
        <Button size="icon" variant="ghost" aria-label={`Delete ${row.name}`} onClick={() => setRemoving({ kind, id: row.id, name: row.name })}>
          <Trash2 />
        </Button>
      )}
    </div>
  );
  const state = (active: boolean) => <Badge tone={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Inactive'}</Badge>;
  const addButton = (kind: Kind) => (
    <Button size="sm" onClick={() => open(kind)}>
      <Plus /> Add {NOUN[kind]}
    </Button>
  );

  return (
    <>
      <PageHeader eyebrow="Education" title="Taxonomy" description="Categories, education levels, subjects and languages that organise the catalogue. Inactive entries are hidden from learners; entries in use cannot be deleted." />
      <Tabs defaultValue="categories">
        <TabsList>
          <TabsTrigger value="categories">Categories ({t.categories.length})</TabsTrigger>
          <TabsTrigger value="levels">Levels ({t.levels.length})</TabsTrigger>
          <TabsTrigger value="subjects">Subjects ({t.subjects.length})</TabsTrigger>
          <TabsTrigger value="languages">Languages ({t.languages.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="categories">
          <div className="mb-4 flex justify-end">{addButton('category')}</div>
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">Parent</Th>
                <Th className="text-right">Courses</Th>
                <Th>State</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {t.categories.map((c: Category) => (
                <Tr key={c.id}>
                  <Td>
                    <p className="font-semibold">{c.name}</p>
                    {c.audience && <p className="text-[13px] text-muted">{c.audience}</p>}
                  </Td>
                  <Td className="hidden text-muted md:table-cell">{c.parentId ? catName(c.parentId) : '—'}</Td>
                  <Td className="text-right tabular-nums">{c.publishedCourses}</Td>
                  <Td>{state(c.isActive)}</Td>
                  <Td>{actions('category', c as unknown as { id: string; name: string; isActive: boolean })}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TabsContent>

        <TabsContent value="levels">
          <div className="mb-4 flex justify-end">{addButton('level')}</div>
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">Category</Th>
                <Th className="text-right">Order</Th>
                <Th>State</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {t.levels.map((l) => (
                <Tr key={l.id}>
                  <Td className="font-semibold">{l.name}</Td>
                  <Td className="hidden text-muted md:table-cell">{catName(l.categoryId)}</Td>
                  <Td className="text-right tabular-nums">{l.position}</Td>
                  <Td>{state(l.isActive)}</Td>
                  <Td>{actions('level', l as unknown as { id: string; name: string; isActive: boolean })}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TabsContent>

        <TabsContent value="subjects">
          <div className="mb-4 flex justify-end">{addButton('subject')}</div>
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">Category</Th>
                <Th>State</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {t.subjects.map((s) => (
                <Tr key={s.id}>
                  <Td className="font-semibold">{s.name}</Td>
                  <Td className="hidden text-muted md:table-cell">{catName(s.categoryId)}</Td>
                  <Td>{state(s.isActive)}</Td>
                  <Td>{actions('subject', s as unknown as { id: string; name: string; isActive: boolean })}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TabsContent>

        <TabsContent value="languages">
          <div className="mb-4 flex justify-end">{addButton('language')}</div>
          <Table>
            <THead>
              <tr>
                <Th>Language</Th>
                <Th>Code</Th>
                <Th>State</Th>
                <Th className="sr-only">Actions</Th>
              </tr>
            </THead>
            <TBody>
              {t.languages.map((l) => (
                <Tr key={l.id}>
                  <Td>
                    <span className="font-semibold">{l.name}</span> <span className="text-muted">· {l.nativeName}</span>
                  </Td>
                  <Td className="font-mono text-[13px]">{l.code}</Td>
                  <Td>{state(l.isActive)}</Td>
                  <Td>{actions('language', l as unknown as { id: string; name: string; isActive: boolean })}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TabsContent>
      </Tabs>

      {editing && <EntryDialog editing={editing} setEditing={setEditing} categories={t.categories} saving={save.isPending} error={save.error} onSave={() => save.mutate(editing)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Delete “${removing?.name ?? ''}”?`}
        description="Only entries not used by any course, path or profile can be deleted. Deactivate it instead to hide it while keeping history."
        confirmLabel="Delete"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}

function EntryDialog({
  editing,
  setEditing,
  categories,
  saving,
  error,
  onSave,
}: {
  editing: Editing;
  setEditing: (e: Editing | null) => void;
  categories: Category[];
  saving: boolean;
  error: Error | null;
  onSave: () => void;
}) {
  const v = editing.values;
  const set = (k: string, val: Values[string]) => setEditing({ ...editing, values: { ...v, [k]: val } });
  const fe = error instanceof ApiError ? error.fieldErrors : {};
  const text = (k: string, label: string, opts: { optional?: boolean; max?: number; hint?: string } = {}) => (
    <Field label={label} optional={opts.optional} error={fe[k]} hint={opts.hint}>
      {(p) => <Input {...p} value={String(v[k] ?? '')} onChange={(e) => set(k, e.target.value)} maxLength={opts.max ?? 120} />}
    </Field>
  );
  const categorySelect = (k: 'parentId' | 'categoryId', label: string, none: string) => (
    <Field label={label} optional error={fe[k]}>
      {(p) => (
        <Select {...p} value={String(v[k] ?? '')} onChange={(e) => set(k, e.target.value)}>
          <option value="">{none}</option>
          {categories
            .filter((c) => c.id !== editing.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
      )}
    </Field>
  );
  const position = (
    <Field label="Display order" error={fe.position} hint="Lower numbers appear first">
      {(p) => <Input {...p} type="number" min={0} max={1000} value={Number(v.position ?? 0)} onChange={(e) => set('position', Number(e.target.value) || 0)} className="w-28" />}
    </Field>
  );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && setEditing(null)}
      title={editing.id ? `Edit ${NOUN[editing.kind]}` : `Add ${NOUN[editing.kind]}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => setEditing(null)}>
            Cancel
          </Button>
          <Button loading={saving} onClick={onSave}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormError message={error && !Object.keys(fe).length ? errorMessage(error) : null} />
        {editing.kind === 'language' && text('code', 'ISO code', { max: 12, hint: 'For example en, am, ti or om' })}
        {text('name', 'Name')}
        {editing.kind === 'language' && text('nativeName', 'Name in the language itself')}
        {editing.kind === 'category' && (
          <>
            {text('audience', 'Who it is for', { optional: true, max: 200, hint: 'For example: Grades 9–12, or Working professionals' })}
            <Field label="Description" optional error={fe.description}>
              {(p) => <Textarea {...p} rows={3} maxLength={1000} value={String(v.description ?? '')} onChange={(e) => set('description', e.target.value)} />}
            </Field>
            {categorySelect('parentId', 'Parent category', 'None (top level)')}
            {position}
          </>
        )}
        {editing.kind === 'level' && (
          <>
            {categorySelect('categoryId', 'Belongs to category', 'Any category')}
            {position}
          </>
        )}
        {editing.kind === 'subject' && categorySelect('categoryId', 'Belongs to category', 'Any category')}
        <Checkbox label="Active" description="Visible to learners and instructors" checked={Boolean(v.isActive)} onChange={(e) => set('isActive', e.target.checked)} />
      </div>
    </Dialog>
  );
}
