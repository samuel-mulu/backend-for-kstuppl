import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/** Extracts the 11-character video ID from the common YouTube URL formats, or returns null. */
export function parseYouTubeId(input: string): string | null {
  const value = input.trim();
  if (VIDEO_ID.test(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  let id: string | null = null;
  if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (HOSTS.has(url.hostname)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const match = /^\/(embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname);
      id = match?.[2] ?? null;
    }
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export const youtubeUrlSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v, ctx) => {
    const id = parseYouTubeId(v);
    if (!id) ctx.addIssue({ code: 'custom', message: 'Enter a valid YouTube video link' });
    return id ?? '';
  });

export type VideoCheck =
  | { status: 'available'; videoId: string; title: string; author: string; thumbnailUrl: string; durationSeconds: number | null }
  | { status: 'unavailable'; videoId: string; reason: string }
  | { status: 'unknown'; videoId: string; reason: string };

function isoDurationToSeconds(iso: string) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return null;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

/**
 * Checks that a video exists and allows embedding using YouTube oEmbed (no key required). When
 * YOUTUBE_API_KEY is configured the Data API also supplies the duration.
 */
export async function checkVideo(videoId: string): Promise<VideoCheck> {
  try {
    const watch = `https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { signal: AbortSignal.timeout(6000) });
    if (res.status === 401 || res.status === 403) return { status: 'unavailable', videoId, reason: 'The video is private or embedding is disabled by its owner.' };
    if (res.status === 404 || res.status === 400) return { status: 'unavailable', videoId, reason: 'The video does not exist or was removed.' };
    if (!res.ok) return { status: 'unknown', videoId, reason: `YouTube responded with ${res.status}` };
    const meta = (await res.json()) as { title: string; author_name: string; thumbnail_url: string };
    let durationSeconds: number | null = null;
    if (env.YOUTUBE_API_KEY) {
      const api = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoId}&key=${env.YOUTUBE_API_KEY}`, { signal: AbortSignal.timeout(6000) });
      if (api.ok) {
        const body = (await api.json()) as { items?: { contentDetails?: { duration?: string } }[] };
        const iso = body.items?.[0]?.contentDetails?.duration;
        durationSeconds = iso ? isoDurationToSeconds(iso) : null;
      }
    }
    return { status: 'available', videoId, title: meta.title, author: meta.author_name, thumbnailUrl: meta.thumbnail_url, durationSeconds };
  } catch (err) {
    logger.warn({ err, videoId }, 'YouTube check failed');
    return { status: 'unknown', videoId, reason: 'YouTube could not be reached to confirm the video.' };
  }
}
