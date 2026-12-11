'use client';

import { useEffect, useRef, useState } from 'react';

interface YTPlayer {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('YouTube could not be loaded'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

/**
 * Privacy-enhanced YouTube player. Reports the playback position periodically so learners can
 * resume where they stopped, and signals when most of the video has been watched.
 */
export function YouTubePlayer({
  videoId,
  title,
  startSeconds = 0,
  onPosition,
  onNearlyComplete,
}: {
  videoId: string;
  title: string;
  startSeconds?: number;
  onPosition?: (seconds: number) => void;
  onNearlyComplete?: (playback: { positionSeconds: number; durationSeconds: number }) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const callbacks = useRef({ onPosition, onNearlyComplete });
  useEffect(() => {
    callbacks.current = { onPosition, onNearlyComplete };
  });

  useEffect(() => {
    let player: YTPlayer | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let lastReported = -1;
    let signalled = false;
    let cancelled = false;
    const mount = document.createElement('div');
    host.current?.appendChild(mount);

    loadApi()
      .then((YT) => {
        if (cancelled) return;
        player = new YT.Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          videoId,
          width: '100%',
          height: '100%',
          playerVars: { rel: 0, modestbranding: 1, start: Math.floor(startSeconds), playsinline: 1 },
          events: {
            onReady: () => {
              timer = setInterval(() => {
                if (!player || player.getPlayerState() !== 1) return;
                const t = Math.floor(player.getCurrentTime());
                const d = player.getDuration();
                if (Math.abs(t - lastReported) >= 15) {
                  lastReported = t;
                  callbacks.current.onPosition?.(t);
                }
                if (!signalled && d > 0 && t / d >= 0.9) {
                  signalled = true;
                  callbacks.current.onNearlyComplete?.({ positionSeconds: t, durationSeconds: Math.ceil(d) });
                }
              }, 5000);
            },
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (player) {
        try {
          const t = Math.floor(player.getCurrentTime());
          if (t > 0 && t !== lastReported) callbacks.current.onPosition?.(t);
        } catch {
          /* player already gone */
        }
        player.destroy();
      }
      mount.remove();
    };
    // Re-create only when the video changes; the start position applies to the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-ink">
      {failed ? (
        <iframe
          className="absolute inset-0 size-full"
          src={`https://www.youtube-nocookie.com/embed/${videoId}?rel=0&start=${Math.floor(startSeconds)}`}
          title={title}
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <div ref={host} className="absolute inset-0 [&_iframe]:size-full" aria-label={title} />
      )}
    </div>
  );
}

/** Lightweight embed for previews where no tracking is needed. */
export function YouTubeEmbed({ videoId, title }: { videoId: string; title: string }) {
  return (
    <div className="relative aspect-video w-full overflow-hidden bg-ink">
      <iframe
        className="absolute inset-0 size-full"
        src={`https://www.youtube-nocookie.com/embed/${videoId}?rel=0`}
        title={title}
        loading="lazy"
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
      />
    </div>
  );
}
