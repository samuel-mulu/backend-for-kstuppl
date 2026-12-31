'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookCopy, ExternalLink, File, FileImage, FileText, LibraryBig, Link2, Pencil, Plus, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { Pagination } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { FilterSelect } from '@/features/office/shared';
import { api, errorMessage } from '@/lib/api/client';
import { fileSize } from '@/lib/utils/format';
import { LibraryItemDialog, useRefreshLibrary, useTaxonomy } from './item-dialog';
import { AUDIENCE_LABEL, type LibraryItem, type LibraryOptions } from './types';

export const useLibraryOptions = () => useQuery({ queryKey: ['library-options'], queryFn: () => api.get<LibraryOptions>('library/options'), staleTime: 60_000 });

function ItemIcon({ item }: { item: LibraryItem }) {
  const type = item.file?.type ?? '';
  const Icon = item.kind === 'LINK' ? Link2 : type === 'application/pdf' ? FileText : type.startsWith('image/') ? FileImage : type === 'application/epub+zip' ? BookCopy : File;
  return (
    <div className="flex size-11 shrink-0 items-center justify-center bg-jade-50 text-jade">
      <Icon className="size-5" aria-hidden />
    </div>
  );
}

/** "PDF · 2.1 MB", or the website a link goes to. */
function sourceText(item: LibraryItem) {
  if (item.file) return `${item.file.name.split('.').pop()?.toUpperCase() ?? ''} · ${fileSize(item.file.size)}`;
  try {
    return new URL(item.url ?? '').hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function LibraryCard({ item, onEdit }: { item: LibraryItem; onEdit: () => void }) {
  const t = useTranslations('library');
  const toast = useToast();
  const refresh = useRefreshLibrary();
  const [opening, setOpening] = useState(false);

  async function open() {
    // The tab opens during the click, so browsers do not block it; the link is filled in after.
    const tab = window.open('', '_blank');
    setOpening(true);
    try {
      const { url } = await api.post<{ url: string }>(`library/items/${item.id}/open`);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
      if (item.downloads !== null) void refresh();
    } catch (e) {
      tab?.close();
      toast.error(t('openFailed'), errorMessage(e));
    } finally {
      setOpening(false);
    }
  }

  const reach = item.audience === 'STAFF' ? t('forStaff') : item.audience === 'PROGRAM' ? item.program?.name : item.audience === 'CLASS' ? item.class?.name : null;
  return (
    <article className="flex flex-col border border-line bg-white p-4" aria-label={item.title}>
      <div className="flex items-start gap-3">
        <ItemIcon item={item} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-bold leading-snug text-ink [overflow-wrap:anywhere]">{item.title}</h3>
          {item.author && <p className="mt-0.5 text-[13px] text-muted">{t('by', { author: item.author })}</p>}
        </div>
      </div>
      {item.description && <p className="mt-3 line-clamp-3 whitespace-pre-line text-[14px] text-muted">{item.description}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {!item.isPublished && <Badge tone="warning">{t('draft')}</Badge>}
        {reach && <Badge tone="jade">{reach}</Badge>}
        {item.category && <Badge>{item.category.name}</Badge>}
        {item.subject && <Badge>{item.subject.name}</Badge>}
        {item.language && <Badge>{item.language.name}</Badge>}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2 pt-4">
        <p className="min-w-0 text-[12px] text-muted">
          <span className="block truncate">{sourceText(item)}</span>
          {item.downloads !== null && <span className="block">{t('openings', { count: item.downloads })}</span>}
        </p>
        <div className="flex shrink-0 gap-1.5">
          {item.canEdit && (
            <Button size="sm" variant="ghost" onClick={onEdit} aria-label={`${t('edit')}: ${item.title}`}>
              <Pencil />
            </Button>
          )}
          <Button size="sm" variant="secondary" loading={opening} onClick={() => void open()} aria-label={`${item.kind === 'LINK' ? t('openLink') : t('open')}: ${item.title}`}>
            {item.kind === 'LINK' ? <ExternalLink /> : <LibraryBig />} {t('open')}
          </Button>
        </div>
      </div>
    </article>
  );
}

const ALL_FILTERS = { kind: '', categoryId: '', subjectId: '', languageId: '', audience: '', status: '' };

/** The library for one person: what they may open, with search and filters. With a class, only its materials. */
export function LibraryBrowser({ classId }: { classId?: string }) {
  const t = useTranslations('library');
  const options = useLibraryOptions();
  const taxonomy = useTaxonomy();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(ALL_FILTERS);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<LibraryItem | 'new' | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const set = (key: keyof typeof ALL_FILTERS) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value, ...(key === 'categoryId' ? { subjectId: '' } : {}) }));
    setPage(1);
  };
  const filtered = Boolean(q) || Object.values(filters).some(Boolean);
  const items = useQuery({
    queryKey: ['library', classId ?? 'all', q, filters, page],
    queryFn: () => api.page<LibraryItem>('library', { q, ...filters, classId, page, limit: 24 }),
    placeholderData: keepPreviousData,
  });
  const opts = options.data;
  const canAdd = Boolean(opts?.canAdd && (!classId || opts.canManage || opts.classes.some((c) => c.id === classId)));
  const subjects = (taxonomy.data?.subjects ?? []).filter((s) => !filters.categoryId || !s.categoryId || s.categoryId === filters.categoryId);

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="relative col-span-2 sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('search')} aria-label={t('search')} className="pl-9" />
        </div>
        {!classId && (
          <>
            <FilterSelect
              label={t('type')}
              all={t('allTypes')}
              value={filters.kind}
              onChange={set('kind')}
              options={[
                { id: 'FILE', name: t('files') },
                { id: 'LINK', name: t('links') },
              ]}
              className="sm:w-36"
            />
            <FilterSelect label={t('category')} all={t('allCategories')} value={filters.categoryId} onChange={set('categoryId')} options={taxonomy.data?.categories ?? []} />
            <FilterSelect label={t('subject')} all={t('allSubjects')} value={filters.subjectId} onChange={set('subjectId')} options={subjects} />
            <FilterSelect label={t('language')} all={t('allLanguages')} value={filters.languageId} onChange={set('languageId')} options={taxonomy.data?.languages ?? []} className="sm:w-40" />
            {opts?.canManage && (
              <>
                <FilterSelect label="Who can open it" all="All audiences" value={filters.audience} onChange={set('audience')} options={opts.audiences.map((a) => ({ id: a, name: AUDIENCE_LABEL[a] }))} />
                <FilterSelect
                  label="Visible or draft"
                  all="All items"
                  value={filters.status}
                  onChange={set('status')}
                  options={[
                    { id: 'published', name: 'Visible' },
                    { id: 'draft', name: 'Drafts' },
                  ]}
                  className="sm:w-40"
                />
              </>
            )}
          </>
        )}
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText('');
              setQ('');
              setFilters(ALL_FILTERS);
              setPage(1);
            }}
          >
            {t('clear')}
          </Button>
        )}
        {canAdd && (
          <Button className="col-span-2 sm:ml-auto" onClick={() => setEditing('new')}>
            <Plus /> {t('add')}
          </Button>
        )}
      </div>

      {items.isLoading ? (
        <LoadingBlock rows={6} />
      ) : items.error ? (
        <ErrorState message={errorMessage(items.error)} onRetry={() => items.refetch()} />
      ) : !items.data?.data.length ? (
        filtered ? (
          <EmptyState title={t('noMatch')} icon={<Search className="size-6" aria-hidden />} />
        ) : (
          <EmptyState title={classId ? t('classEmpty') : t('empty')} description={classId ? t('classEmptyHint') : t('emptyHint')} icon={<LibraryBig className="size-6" aria-hidden />} />
        )
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="list" aria-label={t('title')}>
            {items.data.data.map((item) => (
              <div role="listitem" key={item.id} className="flex">
                <div className="flex w-full flex-col [&>article]:flex-1">
                  <LibraryCard item={item} onEdit={() => setEditing(item)} />
                </div>
              </div>
            ))}
          </div>
          <Pagination meta={items.data.meta} onPage={setPage} />
        </>
      )}

      {opts && <LibraryItemDialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)} item={editing === 'new' ? null : editing} options={opts} classId={classId} />}
    </>
  );
}

export function LibraryPage() {
  const t = useTranslations('library');
  return (
    <>
      <PageHeader title={t('title')} description={t('lead')} />
      <LibraryBrowser />
    </>
  );
}
