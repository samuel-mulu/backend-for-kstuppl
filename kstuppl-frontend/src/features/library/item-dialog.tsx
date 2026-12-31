'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { FileChip, FileUpload, type UploadedFile } from '@/components/ui/file-upload';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { Segmented } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { Taxonomy } from '@/lib/api/types';
import { AUDIENCE_LABEL, LIBRARY_ACCEPT, LIBRARY_KEYS, type LibraryAudience, type LibraryItem, type LibraryKind, type LibraryOptions } from './types';

export const useTaxonomy = () => useQuery({ queryKey: ['taxonomy'], queryFn: () => api.get<Taxonomy>('taxonomy'), staleTime: 5 * 60_000 });

export function useRefreshLibrary() {
  const qc = useQueryClient();
  return () => Promise.all(LIBRARY_KEYS.map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

/**
 * Adds or changes a library item. Managers choose who may open it; a teacher adds materials for one
 * of their classes (and, from a class page, for that class).
 */
export function LibraryItemDialog({ open, onOpenChange, item, options, classId }: { open: boolean; onOpenChange: (open: boolean) => void; item: LibraryItem | null; options: LibraryOptions; classId?: string }) {
  return <Dialog open={open} onOpenChange={onOpenChange} title={item ? 'Edit library item' : 'Add to library'} size="lg">{open && <ItemForm item={item} options={options} classId={classId} onDone={() => onOpenChange(false)} />}</Dialog>;
}

function ItemForm({ item, options, classId, onDone }: { item: LibraryItem | null; options: LibraryOptions; classId?: string; onDone: () => void }) {
  const toast = useToast();
  const refresh = useRefreshLibrary();
  const taxonomy = useTaxonomy();
  const firstAudience: LibraryAudience = classId ? 'CLASS' : (options.audiences[0] ?? 'CLASS');
  const [title, setTitle] = useState(item?.title ?? '');
  const [author, setAuthor] = useState(item?.author ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [kind, setKind] = useState<LibraryKind>(item?.kind ?? 'FILE');
  const [upload, setUpload] = useState<UploadedFile | null>(null);
  const [url, setUrl] = useState(item?.url ?? '');
  const [categoryId, setCategoryId] = useState(item?.category?.id ?? '');
  const [subjectId, setSubjectId] = useState(item?.subject?.id ?? '');
  const [languageId, setLanguageId] = useState(item?.language?.id ?? '');
  const [audience, setAudience] = useState<LibraryAudience>(item?.audience ?? firstAudience);
  const [programId, setProgramId] = useState(item?.program?.id ?? '');
  const [chosenClass, setChosenClass] = useState(item?.class?.id ?? classId ?? (options.classes.length === 1 ? options.classes[0].id : ''));
  const [isPublished, setIsPublished] = useState(item?.isPublished ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existingFile = item?.file && !upload ? { fileName: item.file.name, sizeBytes: item.file.size } : null;
  const subjects = (taxonomy.data?.subjects ?? []).filter((s) => !categoryId || !s.categoryId || s.categoryId === categoryId);
  // A teacher editing materials of a class they no longer list still sees its name.
  const classChoices = item?.class && !options.classes.some((c) => c.id === item.class!.id) ? [...options.classes, { ...item.class, program: '', branch: '' }] : options.classes;
  const audiences: LibraryAudience[] = options.audiences.includes(audience) ? options.audiences : [...options.audiences, audience];

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        author: author.trim() || null,
        description: description.trim(),
        kind,
        ...(kind === 'FILE' ? (upload ? { assetId: upload.id } : {}) : { url: url.trim() || null }),
        categoryId: categoryId || null,
        subjectId: subjectId || null,
        languageId: languageId || null,
        audience,
        programId: audience === 'PROGRAM' ? programId || null : null,
        classId: audience === 'CLASS' ? chosenClass || null : null,
        isPublished,
      };
      return item ? api.patch<LibraryItem>(`library/items/${item.id}`, body) : api.post<LibraryItem>('library/items', body);
    },
    onSuccess: async (saved) => {
      toast.success(item ? 'Library item saved' : 'Added to the library', saved.title);
      await refresh();
      onDone();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api.delete(`library/items/${item!.id}`),
    onSuccess: async () => {
      toast.success('Removed from the library', item!.title);
      await refresh();
      onDone();
    },
    onError: (e) => toast.error('The item could not be removed', errorMessage(e)),
  });

  function submit() {
    setError(null);
    if (!title.trim()) return setError('Give the item a title.');
    if (kind === 'FILE' && !upload && !existingFile) return setError('Upload the file first.');
    if (kind === 'LINK' && !/^https?:\/\//i.test(url.trim())) return setError('Give a web link that starts with https://');
    if (audience === 'PROGRAM' && !programId) return setError('Choose the training program.');
    if (audience === 'CLASS' && !chosenClass) return setError('Choose the class.');
    save.mutate();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label="Title">{(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Author" optional>
          {(p) => <Input {...p} value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={160} />}
        </Field>
        <Field label="Language" optional>
          {(p) => (
            <Select {...p} value={languageId} onChange={(e) => setLanguageId(e.target.value)}>
              <option value="">Not set</option>
              {taxonomy.data?.languages.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Description" optional>
        {(p) => <Textarea {...p} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />}
      </Field>

      <div>
        <p className="mb-2 text-[14px] font-semibold text-ink">What is it?</p>
        <Segmented<LibraryKind>
          value={kind}
          onChange={setKind}
          options={[
            { value: 'FILE', label: 'A file' },
            { value: 'LINK', label: 'A web link' },
          ]}
        />
      </div>
      {kind === 'FILE' ? (
        <div className="space-y-2">
          {(upload || existingFile) && (
            <FileChip
              file={upload ?? existingFile!}
              onRemove={
                upload
                  ? () => {
                      void api.delete(`media/${upload.id}`).catch(() => undefined);
                      setUpload(null);
                    }
                  : undefined
              }
            />
          )}
          <FileUpload
            purpose="LIBRARY_FILE"
            accept={LIBRARY_ACCEPT}
            hint={`${existingFile ? 'Choose a file to replace it. ' : ''}PDF, e-book (EPUB), Word, Excel, PowerPoint or photos, up to 50 MB.`}
            onUploaded={(f) => {
              if (upload) void api.delete(`media/${upload.id}`).catch(() => undefined);
              setUpload(f);
              if (!title.trim()) setTitle(f.fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
            }}
          />
        </div>
      ) : (
        <Field label="Web link" hint="For example a free e-book, a video or an article.">
          {(p) => <Input {...p} type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000} />}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" optional>
          {(p) => (
            <Select
              {...p}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubjectId('');
              }}
            >
              <option value="">Not set</option>
              {taxonomy.data?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Subject" optional>
          {(p) => (
            <Select {...p} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">Not set</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Who can open it">
          {(p) => (
            <Select {...p} value={audience} onChange={(e) => setAudience(e.target.value as LibraryAudience)} disabled={audiences.length < 2}>
              {audiences.map((a) => (
                <option key={a} value={a}>
                  {AUDIENCE_LABEL[a]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {audience === 'PROGRAM' && (
          <Field label="Training program">
            {(p) => (
              <Select {...p} value={programId} onChange={(e) => setProgramId(e.target.value)}>
                <option value="">Choose…</option>
                {options.programs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
                {item?.program && !options.programs.some((o) => o.id === item.program!.id) && <option value={item.program.id}>{item.program.name}</option>}
              </Select>
            )}
          </Field>
        )}
        {audience === 'CLASS' && (
          <Field label="Class">
            {(p) => (
              <Select {...p} value={chosenClass} onChange={(e) => setChosenClass(e.target.value)} disabled={Boolean(classId)}>
                <option value="">Choose…</option>
                {classChoices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.branch ? ` · ${c.branch}` : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>
      <Checkbox
        label="Visible now"
        description={isPublished ? (audience === 'CLASS' ? 'The class’s students can open it and get a notification.' : 'People it is for can open it.') : 'Saved as a draft: only library managers and you can see it.'}
        checked={isPublished}
        onChange={(e) => setIsPublished(e.target.checked)}
      />
      <FormError message={error} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        {item ? (
          <Button type="button" variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 /> Remove
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            {item ? 'Save changes' : 'Add to library'}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Remove this item?"
        description="It disappears from the library for everyone, and its file is deleted."
        confirmLabel="Remove"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </form>
  );
}
