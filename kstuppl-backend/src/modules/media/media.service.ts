import { randomUUID } from 'node:crypto';
import type { MediaPurpose } from '@prisma/client';
import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { type AuthUser, hasRole } from '../../common/auth.js';
import { AppError, badRequest, forbidden, invalidState, notFound } from '../../common/errors.js';
import { storage } from '../../integrations/storage.js';

const IMAGE = ['image/jpeg', 'image/png', 'image/webp'];
const DOCUMENTS = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'text/plain',
  'text/csv',
  ...IMAGE,
];
/** Library books may also be e-books. */
const BOOKS = [...DOCUMENTS, 'application/epub+zip'];

export const UPLOAD_RULES: Record<Exclude<MediaPurpose, 'CERTIFICATE_PDF'>, { types: string[]; maxBytes: number; roles?: ('INSTRUCTOR' | 'ADMIN' | 'SUPER_ADMIN')[] }> = {
  COURSE_THUMBNAIL: { types: IMAGE, maxBytes: 5 * 1024 * 1024, roles: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] },
  LESSON_RESOURCE: { types: DOCUMENTS, maxBytes: env.MAX_UPLOAD_MB * 1024 * 1024, roles: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] },
  SUBMISSION_ATTACHMENT: { types: DOCUMENTS, maxBytes: env.MAX_UPLOAD_MB * 1024 * 1024 },
  /** Photos and documents sent in a chat. Who may see one is checked by the chat, file by file. */
  CHAT_ATTACHMENT: { types: DOCUMENTS, maxBytes: Math.min(10, env.MAX_UPLOAD_MB) * 1024 * 1024 },
  /** Books and documents of the digital library. Who may open one is checked by the library. */
  LIBRARY_FILE: { types: BOOKS, maxBytes: env.LIBRARY_MAX_MB * 1024 * 1024, roles: ['INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN'] },
};

/** Magic numbers for binary formats; text formats are accepted when they contain no NUL bytes. */
function matchesType(start: Buffer, contentType: string) {
  const hex = start.subarray(0, 8).toString('hex');
  if (contentType === 'application/pdf') return start.subarray(0, 5).toString('latin1') === '%PDF-';
  if (contentType === 'image/png') return hex.startsWith('89504e470d0a1a0a');
  if (contentType === 'image/jpeg') return hex.startsWith('ffd8ff');
  if (contentType === 'image/webp') return start.subarray(0, 4).toString('latin1') === 'RIFF' && start.subarray(8, 12).toString('latin1') === 'WEBP';
  if (contentType === 'application/zip' || contentType === 'application/epub+zip' || contentType.includes('openxmlformats')) return hex.startsWith('504b0304');
  if (contentType.startsWith('text/')) return !start.includes(0);
  return false;
}

const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(-120) || 'file';

export function publicMediaUrl(assetId: string) {
  return `${env.PUBLIC_API_BASE}/media/public/${assetId}`;
}

export async function createUpload(user: AuthUser, input: { purpose: keyof typeof UPLOAD_RULES; fileName: string; contentType: string; sizeBytes: number }) {
  const rule = UPLOAD_RULES[input.purpose];
  if (rule.roles && !hasRole(user, ...rule.roles)) throw forbidden('You cannot upload this kind of file');
  if (!rule.types.includes(input.contentType)) throw badRequest('This file type is not supported');
  if (input.sizeBytes > rule.maxBytes) throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Files must be smaller than ${Math.floor(rule.maxBytes / 1024 / 1024)} MB`);
  const storageKey = `${input.purpose.toLowerCase()}/${user.id}/${randomUUID()}-${safeName(input.fileName)}`;
  const upload = await storage.uploadTarget(storageKey, input.contentType, rule.maxBytes);
  const asset = await db.mediaAsset.create({
    data: { ownerId: user.id, purpose: input.purpose, storageKey, fileName: input.fileName.slice(0, 200), contentType: input.contentType, sizeBytes: input.sizeBytes },
    select: { id: true, purpose: true, fileName: true, contentType: true, sizeBytes: true, status: true },
  });
  return { asset, upload };
}

/** Confirms an upload after the browser sent the bytes: verifies existence, size and real file type. */
export async function completeUpload(user: AuthUser, assetId: string) {
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.ownerId !== user.id) throw notFound('Upload');
  if (asset.status === 'READY') return asset;
  const info = await storage.head(asset.storageKey);
  if (!info) throw invalidState('The file has not finished uploading');
  const rule = UPLOAD_RULES[asset.purpose as keyof typeof UPLOAD_RULES];
  const start = await storage.readStart(asset.storageKey, 16);
  if (!rule || info.sizeBytes > rule.maxBytes || info.sizeBytes === 0 || !matchesType(start, asset.contentType)) {
    await storage.remove(asset.storageKey).catch(() => undefined);
    await db.mediaAsset.delete({ where: { id: asset.id } });
    throw badRequest('The uploaded file does not match its declared type or size');
  }
  return db.mediaAsset.update({ where: { id: assetId }, data: { status: 'READY', sizeBytes: info.sizeBytes, uploadedAt: new Date() } });
}

/** Removes an upload that is not attached to anything yet. */
export async function discardUpload(user: AuthUser, assetId: string) {
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId }, include: { resource: true, submissionFile: true, courseThumbnail: true, pathThumbnail: true, certificate: true, chatMessage: true, libraryItem: true } });
  if (!asset || asset.ownerId !== user.id) throw notFound('Upload');
  if (asset.resource || asset.submissionFile || asset.courseThumbnail || asset.pathThumbnail || asset.certificate || asset.chatMessage || asset.libraryItem) throw invalidState('This file is in use');
  await storage.remove(asset.storageKey).catch(() => undefined);
  await db.mediaAsset.delete({ where: { id: assetId } });
}

/** Cover images are public. Returns the storage location for a ready thumbnail. */
export async function publicAsset(assetId: string) {
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== 'READY' || asset.purpose !== 'COURSE_THUMBNAIL') throw notFound('Image');
  return asset;
}
