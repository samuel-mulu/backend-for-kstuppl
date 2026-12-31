'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, Paperclip, Plus, SendHorizontal, Trash2, Users, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Avatar, Badge, EmptyState, ErrorState, LoadingBlock, Notice } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, uploadFile } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';
import type { ChatArea, ChatInfo, ChatItem, ChatMessage, Contact } from './types';

const MAX_FILE = 10 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,.docx,.xlsx,.pptx,.zip,.txt,.csv';
const ZONE = 'Africa/Addis_Ababa';

function useWhen() {
  const locale = useLocale();
  return useMemo(() => {
    const lang = locale === 'en' ? 'en-GB' : `${locale}-ET`;
    const time = new Intl.DateTimeFormat(lang, { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const day = new Intl.DateTimeFormat(lang, { timeZone: ZONE, day: 'numeric', month: 'short' });
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
    return (iso: string) => {
      const d = new Date(iso);
      return key.format(d) === key.format(new Date()) ? time.format(d) : `${day.format(d)}, ${time.format(d)}`;
    };
  }, [locale]);
}

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The chat screen of every part of the site: the list of chats and the open chat. */
export function ChatPage({ area }: { area: ChatArea }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const selected = params.get('c');
  const select = (id: string | null) => router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false });

  return (
    <div className={cn('flex min-h-[420px] overflow-hidden border border-line bg-white', area === 'learner' ? 'h-[calc(100dvh-13rem)] lg:h-[calc(100dvh-8rem)]' : 'h-[calc(100dvh-8rem)]')}>
      <div className={cn('flex w-full flex-col border-line md:w-80 md:shrink-0 md:border-r', selected && 'hidden md:flex')}>
        <ChatList selected={selected} onSelect={select} />
      </div>
      <div className={cn('min-w-0 flex-1 flex-col', selected ? 'flex' : 'hidden md:flex')}>{selected ? <Conversation key={selected} id={selected} onBack={() => select(null)} /> : <NoneChosen />}</div>
    </div>
  );
}

function NoneChosen() {
  const t = useTranslations('chat');
  return <div className="flex flex-1 items-center justify-center p-6 text-muted">{t('choose')}</div>;
}

function useChatName() {
  const t = useTranslations('chat');
  return (c: Pick<ChatItem, 'kind' | 'title' | 'subtitle' | 'role'>) => ({
    title: c.kind === 'BRANCH' ? t('branchTitle', { name: c.title }) : c.title,
    subtitle: c.kind === 'BRANCH' ? t('branchSubtitle') : c.kind === 'DIRECT' ? (c.role ? t(`role.${c.role}`) : '') : (c.subtitle ?? ''),
  });
}

function ChatList({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const t = useTranslations('chat');
  const when = useWhen();
  const name = useChatName();
  const [picking, setPicking] = useState(false);
  const q = useQuery({ queryKey: ['chat-list'], queryFn: () => api.get<ChatItem[]>('chat/conversations') });

  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h1 className="text-[20px] font-extrabold">{t('chats')}</h1>
        <Button size="sm" onClick={() => setPicking(true)}>
          <Plus /> {t('newChat')}
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {q.isLoading ? (
          <LoadingBlock rows={5} className="p-4" />
        ) : q.error ? (
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} className="m-4" />
        ) : !q.data?.length ? (
          <EmptyState title={t('empty')} description={t('emptyHint')} className="m-4" />
        ) : (
          <ul aria-label={t('chats')}>
            {q.data.map((c) => {
              const n = name(c);
              const last = c.lastMessage;
              const preview = last ? `${last.mine ? `${t('you')}: ` : c.kind === 'DIRECT' ? '' : `${last.sender}: `}${last.removed ? t('removed') : last.text || (last.file ? `${t('file')}: ${last.file}` : '')}` : n.subtitle;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    aria-current={selected === c.id ? 'true' : undefined}
                    aria-label={`${n.title}${c.unread ? `, ${t('unread', { count: c.unread })}` : ''}`}
                    className={cn('flex w-full items-start gap-3 border-b border-line px-4 py-3 text-left hover:bg-paper', selected === c.id && 'bg-jade-50 hover:bg-jade-50')}
                  >
                    <ChatIcon item={c} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cn('truncate', c.unread ? 'font-bold' : 'font-semibold')}>{n.title}</span>
                        {last && <span className="shrink-0 text-[12px] text-muted">{when(last.at)}</span>}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn('truncate text-[13px]', c.unread ? 'text-ink' : 'text-muted')}>{preview}</span>
                        {c.unread > 0 && <span className="shrink-0 rounded-full bg-jade px-1.5 text-[11px] font-bold leading-5 text-white">{c.unread > 99 ? '99+' : c.unread}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {picking && (
        <NewChat
          onClose={() => setPicking(false)}
          onOpen={(id) => {
            setPicking(false);
            onSelect(id);
          }}
        />
      )}
    </>
  );
}

function ChatIcon({ item }: { item: Pick<ChatItem, 'kind' | 'title'> }) {
  if (item.kind === 'DIRECT') return <Avatar name={item.title} className="size-10 shrink-0" />;
  return (
    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full text-white', item.kind === 'CLASS' ? 'bg-jade' : 'bg-evergreen')}>
      {item.kind === 'CLASS' ? <Users className="size-5" aria-hidden /> : <span className="text-[13px] font-bold">{item.title.slice(0, 2).toUpperCase()}</span>}
    </span>
  );
}

function NewChat({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const t = useTranslations('chat');
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const people = useQuery({ queryKey: ['chat-contacts', debounced], queryFn: () => api.get<Contact[]>('chat/contacts', { q: debounced }) });
  const start = useMutation({
    mutationFn: (userId: string) => api.post<{ id: string }>('chat/direct', { userId }),
    onSuccess: (c) => onOpen(c.id),
    onError: (e) => toast.error(t('notSent'), errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={onClose} size="sm" title={t('newChat')}>
      <Input type="search" aria-label={t('search')} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="mt-3 max-h-80 overflow-y-auto">
        {people.isLoading ? (
          <LoadingBlock rows={3} />
        ) : !people.data?.length ? (
          <p className="py-4 text-[14px] text-muted">{t('nobody')}</p>
        ) : (
          <ul className="divide-y divide-line" aria-label={t('newChat')}>
            {people.data.map((p) => (
              <li key={p.id}>
                <button type="button" disabled={start.isPending} onClick={() => start.mutate(p.id)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-paper">
                  <Avatar name={p.name} className="size-9 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  <Badge tone={p.role === 'STUDENT' ? 'neutral' : p.role === 'TEACHER' ? 'jade' : 'gold'}>{t(`role.${p.role}`)}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function Conversation({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useTranslations('chat');
  const qc = useQueryClient();
  const name = useChatName();
  const [showPeople, setShowPeople] = useState(false);
  const [older, setOlder] = useState<{ messages: ChatMessage[]; hasMore: boolean } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const keepFromBottom = useRef<number | null>(null);
  const stick = useRef(true);
  const info = useQuery({ queryKey: ['chat-info', id], queryFn: () => api.get<ChatInfo>(`chat/conversations/${id}`) });
  const latest = useQuery({ queryKey: ['chat-messages', id], queryFn: () => api.get<{ messages: ChatMessage[]; hasMore: boolean }>(`chat/conversations/${id}/messages`) });

  const all = useMemo(() => {
    const seen = new Set<string>();
    return [...(older?.messages ?? []), ...(latest.data?.messages ?? [])].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  }, [older, latest.data]);
  const hasMore = older ? older.hasMore : Boolean(latest.data?.hasMore);
  const lastId = latest.data?.messages.at(-1)?.id;

  // Reading the chat marks it read, here and in the badges.
  useEffect(() => {
    if (!latest.data || document.visibilityState !== 'visible') return;
    void api.post(`chat/conversations/${id}/read`).then(() => {
      void qc.invalidateQueries({ queryKey: ['chat-list'] });
      void qc.invalidateQueries({ queryKey: ['chat-unread'] });
    });
  }, [id, lastId, latest.data, qc]);

  // New messages scroll into view when the reader is at the bottom; older ones keep the place.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (stick.current) el.scrollTop = el.scrollHeight;
  }, [all, info.data]);

  // Photos load after the text, and the header can arrive after the messages: stay at the bottom while it grows.
  const ready = Boolean(info.data);
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return;
    const observer = new ResizeObserver(() => {
      if (stick.current && keepFromBottom.current === null) el.scrollTop = el.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [ready]);

  async function loadOlder() {
    const first = all[0];
    if (!first || !scroller.current) return;
    setLoadingOlder(true);
    try {
      const page = await api.get<{ messages: ChatMessage[]; hasMore: boolean }>(`chat/conversations/${id}/messages`, { before: first.createdAt });
      keepFromBottom.current = scroller.current.scrollHeight - scroller.current.scrollTop;
      setOlder({ messages: [...page.messages, ...(older?.messages ?? [])], hasMore: page.hasMore });
    } finally {
      setLoadingOlder(false);
    }
  }

  if (info.isLoading) return <LoadingBlock rows={6} className="p-5" />;
  if (info.error || !info.data) return <ErrorState message={errorMessage(info.error)} onRetry={() => info.refetch()} className="m-5" />;
  const c = info.data;
  const n = name(c);
  const group = c.kind !== 'DIRECT';

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={n.title}>
      <header className="flex items-center gap-3 border-b border-line px-3 py-2.5 sm:px-4">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onBack} aria-label={t('back')}>
          <ArrowLeft />
        </Button>
        <ChatIcon item={c} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-bold">{n.title}</h2>
          {n.subtitle && <p className="truncate text-[13px] text-muted">{n.subtitle}</p>}
        </div>
        {group && (
          <Button variant="ghost" size="sm" onClick={() => setShowPeople(true)}>
            <Users /> {t('people', { count: c.people.length })}
          </Button>
        )}
      </header>
      {c.watching && (
        <Notice tone="gold" className="rounded-none border-x-0 border-t-0">
          {t('watching')}
        </Notice>
      )}
      <div
        ref={scroller}
        className="flex-1 overflow-y-auto bg-paper px-3 py-4 sm:px-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div ref={content}>
          {hasMore && (
            <div className="mb-4 text-center">
              <Button variant="secondary" size="sm" loading={loadingOlder} onClick={loadOlder}>
                {t('older')}
              </Button>
            </div>
          )}
          {latest.isLoading ? (
            <LoadingBlock rows={4} />
          ) : latest.error ? (
            <ErrorState message={errorMessage(latest.error)} onRetry={() => latest.refetch()} />
          ) : !all.length ? (
            <p className="py-10 text-center text-muted">{t('noMessages')}</p>
          ) : (
            <ol className="space-y-3" aria-label={t('title')}>
              {all.map((m, i) => (
                <Bubble key={m.id} m={m} showName={group && !m.mine && all[i - 1]?.sender.id !== m.sender.id} />
              ))}
            </ol>
          )}
        </div>
      </div>
      <Composer
        chatId={id}
        onSent={() => {
          stick.current = true;
        }}
      />
      {showPeople && (
        <Dialog open onOpenChange={setShowPeople} size="sm" title={t('people', { count: c.people.length })}>
          <ul className="divide-y divide-line">
            {c.people.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <Avatar name={p.name} className="size-9" />
                <span className="flex-1 font-semibold">{p.name}</span>
                <Badge tone={p.role === 'STUDENT' ? 'neutral' : p.role === 'TEACHER' ? 'jade' : 'gold'}>{t(`role.${p.role}`)}</Badge>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </section>
  );
}

function Bubble({ m, showName }: { m: ChatMessage; showName: boolean }) {
  const t = useTranslations('chat');
  const when = useWhen();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.delete(`chat/messages/${m.id}`),
    onSuccess: () => {
      setConfirm(false);
      for (const key of ['chat-messages', 'chat-list']) void qc.invalidateQueries({ queryKey: [key] });
    },
    onError: (e) => toast.error(t('notSent'), errorMessage(e)),
  });
  const image = m.file?.type.startsWith('image/');

  return (
    <li className={cn('group flex flex-col', m.mine ? 'items-end' : 'items-start')}>
      {showName && <span className="mb-0.5 px-1 text-[12px] font-semibold text-muted">{m.sender.name}</span>}
      <div className="flex max-w-[85%] items-end gap-1 sm:max-w-[70%]">
        {m.canRemove && m.mine && <RemoveButton onClick={() => setConfirm(true)} label={t('remove')} />}
        <div className={cn('min-w-0 rounded-[10px] px-3 py-2 text-[15px] shadow-sm', m.removed ? 'border border-dashed border-line bg-white italic text-muted' : m.mine ? 'bg-jade text-white' : 'bg-white text-ink')}>
          {m.removed ? (
            t('removed')
          ) : (
            <>
              {m.file &&
                (image ? (
                  <a href={m.file.url} target="_blank" rel="noreferrer" className="mb-1 block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private links cannot go through the image optimiser */}
                    <img src={m.file.url} alt={m.file.name} className="max-h-64 w-auto max-w-full rounded-[6px]" />
                  </a>
                ) : (
                  <a href={m.file.url} target="_blank" rel="noreferrer" className={cn('mb-1 flex items-center gap-2 rounded-[6px] border px-2.5 py-2 no-underline', m.mine ? 'border-white/30 text-white' : 'border-line text-ink')}>
                    <FileText className="size-5 shrink-0" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{m.file.name}</span>
                      <span className={cn('block text-[12px]', m.mine ? 'text-white/80' : 'text-muted')}>{sizeText(m.file.size)}</span>
                    </span>
                  </a>
                ))}
              {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
            </>
          )}
        </div>
        {m.canRemove && !m.mine && <RemoveButton onClick={() => setConfirm(true)} label={t('remove')} />}
      </div>
      <span className="mt-0.5 px-1 text-[11px] text-muted">{when(m.createdAt)}</span>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('removeTitle')} description={t('removeText')} confirmLabel={t('remove')} tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </li>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="mb-1 p-1 text-muted opacity-60 hover:text-danger hover:opacity-100 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
      <Trash2 className="size-4" aria-hidden />
    </button>
  );
}

function Composer({ chatId, onSent }: { chatId: string; onSent: () => void }) {
  const t = useTranslations('chat');
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const send = useMutation({
    mutationFn: async () => {
      let assetId: string | undefined;
      if (file) {
        setProgress(0);
        assetId = (await uploadFile(file, 'CHAT_ATTACHMENT', setProgress)).id;
      }
      return api.post<ChatMessage>(`chat/conversations/${chatId}/messages`, { body: text, assetId });
    },
    onSuccess: (message) => {
      setText('');
      setFile(null);
      onSent();
      qc.setQueryData<{ messages: ChatMessage[]; hasMore: boolean }>(['chat-messages', chatId], (old) => (old ? { ...old, messages: [...old.messages.filter((m) => m.id !== message.id), message] } : old));
      void qc.invalidateQueries({ queryKey: ['chat-list'] });
      box.current?.focus();
    },
    onError: (e) => toast.error(t('notSent'), errorMessage(e)),
    onSettled: () => setProgress(null),
  });
  const ready = (text.trim() || file) && !send.isPending;
  const submit = () => ready && send.mutate();

  return (
    <form
      className="border-t border-line bg-white px-3 py-2.5 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {file && (
        <div className="mb-2 flex items-center gap-2 text-[13px]">
          <Badge tone="info" className="max-w-full">
            <Paperclip className="size-3.5" aria-hidden /> <span className="truncate">{file.name}</span> · {sizeText(file.size)}
          </Badge>
          {progress !== null ? (
            <span className="text-muted">{t('uploading', { percent: progress })}</span>
          ) : (
            <button type="button" onClick={() => setFile(null)} aria-label={t('removeFile')} className="p-1 text-muted hover:text-danger">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="hidden"
          aria-label={t('attach')}
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            if (chosen.size > MAX_FILE) toast.error(t('tooBig'));
            else setFile(chosen);
          }}
        />
        <Button type="button" variant="ghost" size="icon" onClick={() => input.current?.click()} aria-label={t('attach')} title={t('attach')} disabled={send.isPending}>
          <Paperclip />
        </Button>
        <textarea
          ref={box}
          rows={1}
          value={text}
          maxLength={4000}
          onChange={(e) => {
            setText(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label={t('placeholder')}
          placeholder={t('placeholder')}
          title={t('enterHint')}
          className="max-h-[140px] min-h-11 flex-1 resize-none rounded-[2px] border border-line-strong bg-white px-3 py-2.5 text-[15px] focus:border-jade focus:outline-none"
        />
        <Button type="submit" size="icon" aria-label={t('send')} title={t('send')} disabled={!ready} loading={send.isPending}>
          <SendHorizontal />
        </Button>
      </div>
    </form>
  );
}
