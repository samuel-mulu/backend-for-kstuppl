'use client';

import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { YouTubeEmbed } from '@/components/shared/youtube-player';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, LoadingBlock } from '@/components/ui/display';
import { Markdown } from '@/components/ui/markdown';
import { api, errorMessage } from '@/lib/api/client';

interface PreviewLesson {
  id: string;
  title: string;
  type: 'VIDEO' | 'ARTICLE';
  content: string;
  youtubeVideoId: string | null;
}

export function PreviewButton({ slug, lessonId, title }: { slug: string; lessonId: string; title: string }) {
  const t = useTranslations('course');
  const [open, setOpen] = useState(false);
  const lesson = useQuery({ queryKey: ['preview', slug, lessonId], queryFn: () => api.get<PreviewLesson>(`courses/${slug}/preview/${lessonId}`), enabled: open });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-[13px] font-semibold text-jade hover:underline">
        <Eye className="size-3.5" aria-hidden /> {t('preview')}
      </button>
      <Dialog open={open} onOpenChange={setOpen} title={title} description={t('previewLesson')} size="xl">
        {lesson.isLoading ? (
          <LoadingBlock rows={2} />
        ) : lesson.error ? (
          <ErrorState message={errorMessage(lesson.error)} onRetry={() => lesson.refetch()} />
        ) : lesson.data ? (
          <div className="space-y-5">
            {lesson.data.youtubeVideoId && <YouTubeEmbed videoId={lesson.data.youtubeVideoId} title={lesson.data.title} />}
            {lesson.data.content && <Markdown>{lesson.data.content}</Markdown>}
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
