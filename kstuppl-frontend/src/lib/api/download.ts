import { ApiError } from './client';

/**
 * Downloads a protected file through the gateway. The API either streams the file or answers with
 * a short-lived signed URL ({ data: { url } }) when files are held in object storage.
 */
export async function downloadProtected(path: string, fallbackName = 'download') {
  const res = await fetch(`/api/backend/${path.replace(/^\//, '')}`, { credentials: 'same-origin', redirect: 'follow' });
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const body = await res.json();
    if (!res.ok) throw new ApiError(res.status, body?.error?.code ?? 'INTERNAL_ERROR', body?.error?.message ?? 'The file could not be downloaded.');
    if (body?.data?.url) {
      window.location.assign(body.data.url as string);
      return;
    }
    throw new ApiError(500, 'INTERNAL_ERROR', 'The file could not be downloaded.');
  }
  if (!res.ok) throw new ApiError(res.status, 'INTERNAL_ERROR', 'The file could not be downloaded.');
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition) ?? /filename="([^"]+)"/i.exec(disposition);
  const name = match ? decodeURIComponent(match[1]!) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
