/**
 * Typed client for the PERFECT KSTUPPL REST API. In the browser every call goes through the
 * same-origin proxy (/api/backend), which attaches the HttpOnly session cookies. Server
 * components call the backend directly with `serverApi`.
 */

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
  /** Field-level validation messages keyed by field path. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries((this.details as { path?: string; field?: string; message: string }[]).map((d) => [d.path ?? d.field ?? '', d.message]));
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function toQuery(query?: Query) {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
}

async function parse<T>(res: Response, raw: boolean): Promise<T> {
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    if (!res.ok) throw new ApiError(res.status, 'INTERNAL_ERROR', 'The server returned an unexpected response.');
    return res as unknown as T;
  }
  const body = await res.json();
  if (!res.ok) {
    const err = body?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'INTERNAL_ERROR', err.message ?? 'Something went wrong. Please try again.', err.details);
  }
  return (raw ? body : body.data) as T;
}

async function request<T>(base: string, method: string, path: string, opts: { query?: Query; body?: unknown; raw?: boolean; init?: RequestInit } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base}/${path.replace(/^\//, '')}${toQuery(opts.query)}`, {
      method,
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      ...opts.init,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.');
  }
  return parse<T>(res, Boolean(opts.raw));
}

const BROWSER_BASE = '/api/backend';

export const api = {
  get: <T>(path: string, query?: Query) => request<T>(BROWSER_BASE, 'GET', path, { query }),
  page: <T>(path: string, query?: Query) => request<Paginated<T>>(BROWSER_BASE, 'GET', path, { query, raw: true }),
  post: <T>(path: string, body: unknown = {}) => request<T>(BROWSER_BASE, 'POST', path, { body }),
  put: <T>(path: string, body: unknown = {}) => request<T>(BROWSER_BASE, 'PUT', path, { body }),
  patch: <T>(path: string, body: unknown = {}) => request<T>(BROWSER_BASE, 'PATCH', path, { body }),
  delete: <T = void>(path: string) => request<T>(BROWSER_BASE, 'DELETE', path),
};

/** Server-side reads of public data, with Next.js caching. */
// The gateway secret marks these as server renders, so they don't count against one visitor's limit.
const serverInit = (revalidate: number) => ({ next: { revalidate }, headers: process.env.GATEWAY_SECRET ? { 'x-gateway-secret': process.env.GATEWAY_SECRET } : undefined }) as RequestInit;
export const serverApi = {
  base: () => process.env.BACKEND_URL ?? 'http://127.0.0.1:4000/api/v1',
  get: <T>(path: string, query?: Query, revalidate = 60) => request<T>(serverApi.base(), 'GET', path, { query, init: serverInit(revalidate) }),
  page: <T>(path: string, query?: Query, revalidate = 60) => request<Paginated<T>>(serverApi.base(), 'GET', path, { query, raw: true, init: serverInit(revalidate) }),
};

export function errorMessage(err: unknown) {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

/** Uploads a file: request a signed target, send the bytes, then confirm and validate on the server. */
/** Some systems give no type for less common files (Windows and e-books, for example). */
const TYPE_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv',
  txt: 'text/plain',
  zip: 'application/zip',
};

export type UploadPurpose = 'COURSE_THUMBNAIL' | 'LESSON_RESOURCE' | 'SUBMISSION_ATTACHMENT' | 'CHAT_ATTACHMENT' | 'LIBRARY_FILE';

export async function uploadFile(file: File, purpose: UploadPurpose, onProgress?: (percent: number) => void) {
  const contentType = file.type || TYPE_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
  const { asset, upload } = await api.post<{ asset: { id: string }; upload: { method: 'PUT'; url: string; headers: Record<string, string>; via: 'api' | 'direct' } }>('media/uploads', {
    purpose,
    fileName: file.name,
    contentType,
    sizeBytes: file.size,
  });
  const url = upload.via === 'api' ? `${BROWSER_BASE}/${upload.url}` : upload.url;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(upload.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'The upload did not complete. Please try again.')));
    xhr.onerror = () => reject(new ApiError(0, 'UPLOAD_FAILED', 'The upload was interrupted. Check your connection and try again.'));
    xhr.send(file);
  });
  return api.post<{ id: string; fileName: string; sizeBytes: number; contentType: string }>(`media/${asset.id}/complete`);
}
