import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { AwsClient } from 'aws4fetch';
import { env } from '../config/env.js';
import { hmac, safeEqual } from '../common/security.js';
import { AppError, unavailable } from '../common/errors.js';

export interface UploadTarget {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  /** `api`: the URL is relative to the web app's API proxy. `direct`: absolute object-storage URL. */
  via: 'api' | 'direct';
}

export interface ObjectInfo {
  sizeBytes: number;
  contentType: string | null;
}

export interface StorageDriver {
  readonly name: 'r2' | 'local' | 'disabled';
  uploadTarget(key: string, contentType: string, maxBytes: number): Promise<UploadTarget>;
  head(key: string): Promise<ObjectInfo | null>;
  /** First bytes of an object, used to verify the real file type. */
  readStart(key: string, bytes: number): Promise<Buffer>;
  /** A short-lived link. `inline` asks the browser to show the file (PDFs, photos) instead of saving it. */
  downloadUrl(key: string, fileName: string, contentType: string, inline?: boolean): Promise<string>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const URL_TTL_SECONDS = 600;
const signingSecret = hmac(env.accessSecret, 'kstuppl-storage-signing');
/** Only formats browsers show safely are ever sent inline. */
const INLINE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const disposition = (fileName: string, inline = false) => `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;

// ─── Cloudflare R2 (S3-compatible, SigV4 presigned URLs) ───
class R2Storage implements StorageDriver {
  readonly name = 'r2' as const;
  private readonly client = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY!, service: 's3', region: 'auto' });
  private objectUrl(key: string) {
    return `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }
  private async presign(method: 'GET' | 'PUT', key: string, query: Record<string, string> = {}) {
    const url = new URL(this.objectUrl(key));
    url.searchParams.set('X-Amz-Expires', String(URL_TTL_SECONDS));
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const signed = await this.client.sign(new Request(url, { method }), { aws: { signQuery: true } });
    return signed.url;
  }
  async uploadTarget(key: string, contentType: string): Promise<UploadTarget> {
    return { method: 'PUT', url: await this.presign('PUT', key), headers: { 'Content-Type': contentType }, via: 'direct' };
  }
  async head(key: string) {
    const res = await this.client.fetch(this.objectUrl(key), { method: 'HEAD' });
    if (res.status === 404) return null;
    if (!res.ok) throw new AppError(502, 'INTEGRATION_FAILED', `Object storage responded with ${res.status}`);
    return { sizeBytes: Number(res.headers.get('content-length') ?? 0), contentType: res.headers.get('content-type') };
  }
  async readStart(key: string, bytes: number) {
    const res = await this.client.fetch(this.objectUrl(key), { headers: { Range: `bytes=0-${bytes - 1}` } });
    if (!res.ok) throw new AppError(502, 'INTEGRATION_FAILED', `Object storage responded with ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  downloadUrl(key: string, fileName: string, contentType: string, inline = false) {
    return this.presign('GET', key, { 'response-content-disposition': disposition(fileName, inline && INLINE_TYPES.has(contentType)), 'response-content-type': contentType });
  }
  async put(key: string, body: Buffer, contentType: string) {
    const res = await this.client.fetch(this.objectUrl(key), { method: 'PUT', body: new Uint8Array(body), headers: { 'Content-Type': contentType } });
    if (!res.ok) throw new AppError(502, 'INTEGRATION_FAILED', `Object storage upload failed (${res.status})`);
  }
  async remove(key: string) {
    const res = await this.client.fetch(this.objectUrl(key), { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new AppError(502, 'INTEGRATION_FAILED', `Object storage delete failed (${res.status})`);
  }
}

// ─── Local disk (development only; refused in production by env validation) ───
interface LocalGrant {
  key: string;
  op: 'put' | 'get';
  exp: number;
  ct: string;
  max?: number;
  fn?: string;
  /** Show in the browser instead of downloading. */
  il?: boolean;
}

export function signLocalGrant(grant: LocalGrant) {
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
  return `${payload}.${hmac(signingSecret, payload)}`;
}

export function readLocalGrant(token: string, op: LocalGrant['op']): LocalGrant {
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, hmac(signingSecret, payload))) throw new AppError(403, 'FORBIDDEN', 'Invalid file link');
  const grant = JSON.parse(Buffer.from(payload, 'base64url').toString()) as LocalGrant;
  if (grant.op !== op || grant.exp < Date.now()) throw new AppError(403, 'FORBIDDEN', 'This file link has expired');
  return grant;
}

class LocalStorage implements StorageDriver {
  readonly name = 'local' as const;
  private readonly root = resolve(env.LOCAL_STORAGE_DIR);
  path(key: string) {
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new AppError(400, 'VALIDATION_FAILED', 'Invalid storage key');
    return full;
  }
  private link(grant: LocalGrant) {
    return `${env.PUBLIC_API_BASE}/storage/local/${signLocalGrant(grant)}`;
  }
  async uploadTarget(key: string, contentType: string, maxBytes: number): Promise<UploadTarget> {
    const url = `storage/local/${signLocalGrant({ key, op: 'put', exp: Date.now() + URL_TTL_SECONDS * 1000, ct: contentType, max: maxBytes })}`;
    return { method: 'PUT', url, headers: { 'Content-Type': contentType }, via: 'api' };
  }
  async head(key: string) {
    try {
      const s = await stat(this.path(key));
      const meta = JSON.parse(await readFile(`${this.path(key)}.meta.json`, 'utf8').catch(() => '{}')) as { contentType?: string };
      return { sizeBytes: s.size, contentType: meta.contentType ?? null };
    } catch {
      return null;
    }
  }
  async readStart(key: string, bytes: number) {
    const data = await readFile(this.path(key));
    return data.subarray(0, bytes);
  }
  async downloadUrl(key: string, fileName: string, contentType: string, inline = false) {
    return this.link({ key, op: 'get', exp: Date.now() + URL_TTL_SECONDS * 1000, ct: contentType, fn: fileName, ...(inline && INLINE_TYPES.has(contentType) ? { il: true } : {}) });
  }
  async put(key: string, body: Buffer, contentType: string) {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    await writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
  }
  async read(key: string) {
    return readFile(this.path(key));
  }
  async remove(key: string) {
    await rm(this.path(key), { force: true });
    await rm(`${this.path(key)}.meta.json`, { force: true });
  }
}

class DisabledStorage implements StorageDriver {
  readonly name = 'disabled' as const;
  private fail(): never {
    throw unavailable('File storage is not configured. Set STORAGE_DRIVER=r2 and the R2 credentials.');
  }
  uploadTarget = async (): Promise<UploadTarget> => this.fail();
  head = async (): Promise<ObjectInfo | null> => this.fail();
  readStart = async (): Promise<Buffer> => this.fail();
  downloadUrl = async (): Promise<string> => this.fail();
  put = async (): Promise<void> => this.fail();
  remove = async (): Promise<void> => this.fail();
}

export const storage: StorageDriver =
  env.STORAGE_DRIVER === 'r2' ? new R2Storage() : env.STORAGE_DRIVER === 'local' ? new LocalStorage() : new DisabledStorage();
export const localStorageDriver = storage instanceof LocalStorage ? storage : null;
export { disposition as contentDisposition };
