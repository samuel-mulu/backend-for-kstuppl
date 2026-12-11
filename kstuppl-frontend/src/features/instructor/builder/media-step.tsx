'use client';

import { useMutation } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { CourseCover } from '@/components/shared/course-cover';
import { YouTubeEmbed } from '@/components/shared/youtube-player';
import { Button } from '@/components/ui/button';
import { FileUpload } from '@/components/ui/file-upload';
import { Field, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { ManagedCourse } from '../types';
import { useUpdateCourse } from '../use-course';
import { StepFrame } from './step-frame';
import { useCourseDraft } from './use-draft';
import { VideoCheck, type VideoStatus } from './video-check';

export function MediaStep({ course, editable, onNext }: { course: ManagedCourse; editable: boolean; onNext: () => void }) {
  const toast = useToast();
  const update = useUpdateCourse(course.id);
  const pick = useCallback((c: ManagedCourse) => ({ introVideoUrl: c.introVideoId ? `https://www.youtube.com/watch?v=${c.introVideoId}` : '' }), []);
  const d = useCourseDraft(course, pick, (v) => ({ introVideoUrl: v.introVideoUrl.trim() || null }));
  const [video, setVideo] = useState<VideoStatus | null>(null);
  const removeCover = useMutation({
    mutationFn: () => update.mutateAsync({ thumbnailAssetId: null }),
    onError: (e) => toast.error('Could not remove the cover', errorMessage(e)),
  });

  return (
    <StepFrame title="Cover image and introduction video" description="A clear cover and a short introduction help learners decide. Both are optional." editable={editable} dirty={d.dirty} saving={d.saving} error={d.error} onSave={d.save} onNext={onNext}>
      <div className="grid gap-6 md:grid-cols-[300px_1fr]">
        <div>
          <p className="mb-2 text-[14px] font-semibold">Cover image</p>
          <CourseCover title={course.title} src={course.thumbnailUrl} className="border border-line" />
          {course.thumbnail && editable && (
            <Button variant="ghost" size="sm" className="mt-2" loading={removeCover.isPending} onClick={() => removeCover.mutate()}>
              Remove cover
            </Button>
          )}
        </div>
        <div>
          <p className="mb-2 text-[14px] font-semibold">Upload a new cover</p>
          <FileUpload
            purpose="COURSE_THUMBNAIL"
            accept="image/jpeg,image/png,image/webp"
            hint="JPEG, PNG or WebP, up to 5 MB. A 16:9 image of at least 1280×720 works best. Use images you have the right to publish."
            disabled={!editable}
            onUploaded={(f) =>
              update.mutate(
                { thumbnailAssetId: f.id },
                { onSuccess: () => toast.success('Cover updated'), onError: (e) => toast.error('Could not use this image', errorMessage(e)) },
              )
            }
          />
          <p className="mt-3 text-[13px] text-muted">Without a cover, the course uses a typographic cover in PERFECT KSTUPPL colours{course.introVideoId ? ', or the introduction video’s thumbnail' : ''}.</p>
        </div>
      </div>
      <div className="border-t border-line pt-6">
        <Field label="Introduction video (YouTube link)" optional hint="A public or unlisted video of one to three minutes introducing the course and yourself.">
          {(p) => (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input {...p} type="url" placeholder="https://www.youtube.com/watch?v=…" value={d.draft.introVideoUrl} onChange={(e) => d.set('introVideoUrl', e.target.value)} />
              <VideoCheck url={d.draft.introVideoUrl} onResult={setVideo} />
            </div>
          )}
        </Field>
        {video?.status === 'available' ? (
          <div className="mt-4 max-w-xl">
            <YouTubeEmbed videoId={video.videoId} title={video.title ?? 'Introduction video'} />
          </div>
        ) : (
          course.introVideoId &&
          !d.dirty && (
            <div className="mt-4 max-w-xl">
              <YouTubeEmbed videoId={course.introVideoId} title="Introduction video" />
            </div>
          )
        )}
      </div>
    </StepFrame>
  );
}
