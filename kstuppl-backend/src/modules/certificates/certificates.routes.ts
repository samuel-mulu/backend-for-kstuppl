import { z } from 'zod';
import { ApiRouter, idParams, pageQuery, searchText, uuid } from '../../common/http.js';
import { can } from '../../common/auth.js';
import { formLimiter } from '../../common/rate-limit.js';
import { contentDisposition } from '../../integrations/storage.js';
import * as certificates from './certificates.service.js';

const manage = { auth: 'user', permission: 'certificates.manage' } as const;

export const certificateRoutes = new ApiRouter('Certificates')
  .get('/me/certificates', { summary: 'My certificates', auth: 'user' }, ({ user }) => certificates.myCertificates(user.id))
  .post('/me/certificates', { summary: 'Claim the certificate for a completed course (idempotent)', auth: 'user', body: z.object({ courseId: uuid }), status: 200 }, ({ user, body }) => certificates.claimCertificate(user, body.courseId))
  .patch('/me/certificates/:id', { summary: 'Choose whether public verification shows my full name', auth: 'user', params: idParams, body: z.object({ showRecipientName: z.boolean() }) }, ({ user, params, body }) => certificates.setNameVisibility(user, params.id, body.showRecipientName))
  .get('/certificates/:id/pdf', { summary: 'Download a certificate PDF', auth: 'user', params: idParams, raw: true }, async ({ user, params, res }) => {
    const file = await certificates.certificatePdf(user, params.id, await can(user, 'certificates.manage'));
    if ('redirect' in file && file.redirect) {
      res.json({ data: { url: file.redirect } });
      return;
    }
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': contentDisposition(file.fileName), 'Cache-Control': 'private, no-store' });
    res.send(file.pdf);
  })
  .get('/certificates/verify/:code', { summary: 'Public certificate verification', auth: 'public', params: z.object({ code: z.string().trim().min(6).max(40) }), middleware: [formLimiter] }, ({ params }) => certificates.verifyCertificate(params.code))
  .get('/admin/certificates', { summary: 'Issued certificates', ...manage, query: pageQuery.extend({ search: searchText }) }, ({ query }) => certificates.adminCertificates(query))
  .post('/admin/certificates/:id/revoke', { summary: 'Revoke a certificate', ...manage, params: idParams, status: 200, body: z.object({ reason: z.string().trim().min(5).max(1000) }) }, ({ user, params, body }) => certificates.revokeCertificate(user, params.id, body.reason))
  .post('/admin/certificates/:id/reinstate', { summary: 'Reinstate a revoked certificate', ...manage, params: idParams, status: 200 }, ({ user, params }) => certificates.reinstateCertificate(user, params.id)).router;
