'use client';

import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api/client';

export interface VideoStatus {
  status: 'available' | 'unavailable' | 'unknown';
  videoId: string;
  title?: string;
  author?: string;
  durationSeconds?: number | null;
  reason?: string;
}

/** Confirms with YouTube that a link points to an embeddable video before it is saved. */
export function VideoCheck({ url, onResult }: { url: string; onResult?: (r: VideoStatus | null) => void }) {
  const check = useMutation({
    mutationFn: () => api.post<VideoStatus>('instructor/youtube/check', { url: url.trim() }),
    onSuccess: (r) => onResult?.(r),
    onError: () => onResult?.(null),
  });
  return (
    <div className="shrink-0">
      <Button variant="secondary" loading={check.isPending} disabled={!url.trim()} onClick={() => check.mutate()}>
        Check video
      </Button>
      {check.data && (
        <p className={`mt-2 flex items-start gap-1.5 text-[13px] ${check.data.status === 'available' ? 'text-success' : 'text-warning'}`} role="status">
          {check.data.status === 'available' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
          <span>
            {check.data.status === 'available'
              ? `${check.data.title} — ${check.data.author}${check.data.durationSeconds ? ` · ${Math.round(check.data.durationSeconds / 60)} min` : ''}`
              : check.data.reason}
          </span>
        </p>
      )}
      {check.error && <p className="mt-2 text-[13px] text-danger">{errorMessage(check.error)}</p>}
    </div>
  );
}
