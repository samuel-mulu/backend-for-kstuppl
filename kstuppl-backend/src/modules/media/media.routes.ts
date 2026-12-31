import express from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { ApiRouter, idParams } from '../../common/http.js';
import { AppError, notFound } from '../../common/errors.js';
import { contentDisposition, localStorageDriver, readLocalGrant, storage } from '../../integrations/storage.js';
import * as media from './media.service.js';

const uploadBody = z.object({
  purpose: z.enum(['COURSE_THUMBNAIL', 'LESSON_RESOURCE', 'SUBMISSION_ATTACHMENT', 'CHAT_ATTACHMENT', 'LIBRARY_FILE']),
  fileName: z.string().trim().min(1).max(200),
  contentType: z.string().trim().max(150),
  sizeBytes: z.number().int().min(1),
});

const router = new ApiRouter('Media')
  .post('/media/uploads', { summary: 'Request an upload URL (Cloudflare R2 presigned PUT)', auth: 'user', body: uploadBody }, ({ user, body }) => media.createUpload(user, body))
  .post('/media/:id/complete', { summary: 'Confirm and validate an uploaded file', auth: 'user', params: idParams, status: 200 }, ({ user, params }) => media.completeUpload(user, params.id))
  .delete('/media/:id', { summary: 'Discard an unattached upload', auth: 'user', params: idParams }, async ({ user, params }) => {
    await media.discardUpload(user, params.id);
  })
  .get('/media/public/:id', { summary: 'Course cover image', auth: 'public', params: idParams, raw: true }, async ({ params, res }) => {
    const asset = await media.publicAsset(params.id);
    res.set('Cache-Control', 'public, max-age=300');
    if (localStorageDriver) {
      res.type(asset.contentType).send(await localStorageDriver.read(asset.storageKey));
      return;
    }
    res.redirect(302, await storage.downloadUrl(asset.storageKey, asset.fileName, asset.contentType));
  });

// Local development storage: signed upload and download endpoints that mirror R2 presigned URLs.
if (env.STORAGE_DRIVER === 'local') {
  router.router.put('/storage/local/:token', express.raw({ type: () => true, limit: `${Math.max(env.MAX_UPLOAD_MB, env.LIBRARY_MAX_MB)}mb` }), async (req, res) => {
    const grant = readLocalGrant(String(req.params.token), 'put');
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError(400, 'VALIDATION_FAILED', 'Empty upload');
    if (grant.max && body.length > grant.max) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File is too large');
    await localStorageDriver!.put(grant.key, body, grant.ct);
    res.sendStatus(200);
  });
  router.router.get('/storage/local/:token', async (req, res) => {
    const grant = readLocalGrant(String(req.params.token), 'get');
    const data = await localStorageDriver!.read(grant.key).catch(() => {
      throw notFound('File');
    });
    res.set({ 'Content-Type': grant.ct, 'Content-Disposition': contentDisposition(grant.fn ?? 'file', grant.il), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(data);
  });
}

export const mediaRoutes = router.router;
