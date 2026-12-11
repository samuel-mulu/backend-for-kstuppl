import { notFound } from 'next/navigation';
import { ApiError, serverApi, type Paginated } from './client';
import type { PublicSettings, Taxonomy } from './types';

/** Server-side read that turns a missing record into the 404 page. */
export async function getOr404<T>(path: string, revalidate = 60): Promise<T> {
  try {
    return await serverApi.get<T>(path, undefined, revalidate);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
}

/** Server-side read that degrades to a fallback when the API is unreachable. */
export async function tryGet<T>(path: string, fallback: T, query?: Record<string, string | number | boolean | undefined>, revalidate = 60): Promise<{ data: T; failed: boolean }> {
  try {
    return { data: await serverApi.get<T>(path, query, revalidate), failed: false };
  } catch {
    return { data: fallback, failed: true };
  }
}

export async function tryPage<T>(path: string, query?: Record<string, string | number | boolean | undefined>, revalidate = 60): Promise<{ data: Paginated<T>; failed: boolean }> {
  try {
    return { data: await serverApi.page<T>(path, query, revalidate), failed: false };
  } catch {
    return { data: { data: [], meta: { page: 1, limit: 0, total: 0, totalPages: 1 } }, failed: true };
  }
}

export const getTaxonomy = () => tryGet<Taxonomy>('taxonomy', { categories: [], levels: [], subjects: [], languages: [] }, undefined, 300);
export const getPublicSettings = () => tryGet<PublicSettings | null>('settings/public', null, undefined, 120);
