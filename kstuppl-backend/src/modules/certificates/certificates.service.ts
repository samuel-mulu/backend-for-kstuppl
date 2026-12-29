import type { Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { audit } from '../../common/audit.js';
import { type AuthUser } from '../../common/auth.js';
import { AppError, invalidState, notFound } from '../../common/errors.js';
import { Page, paging } from '../../common/http.js';
import { humanCode } from '../../common/security.js';
import { storage } from '../../integrations/storage.js';
import { getSetting } from '../settings/settings.service.js';
import { completionStatus } from '../learning/progress.service.js';
import { notify } from '../engagement/notifications.service.js';
import { renderCertificatePdf } from './certificate-pdf.js';

export const verifyUrl = (code: string) => `${env.APP_ORIGIN}/verify/${code}`;

/** Issues the certificate for a completed enrollment exactly once (unique per enrollment and per code). */
export async function issueCertificate(enrollmentId: string) {
  const existing = await db.certificate.findUnique({ where: { enrollmentId } });
  if (existing) return existing;
  const enrollment = await db.enrollment.findUnique({ where: { id: enrollmentId }, include: { user: true, course: { include: { instructor: { select: { name: true } } } } } });
  if (!enrollment || enrollment.status !== 'ACTIVE') throw invalidState('An active enrollment is required');
  if (!enrollment.course.certificateEnabled) throw invalidState('This course does not award a certificate');
  const status = await completionStatus(enrollmentId);
  if (!status.complete) throw new AppError(409, 'INVALID_STATE', 'Complete all required lessons, quizzes and assignments first', status);

  let certificate;
  for (let attempt = 0; attempt < 5 && !certificate; attempt += 1) {
    try {
      certificate = await db.certificate.create({
        data: {
          enrollmentId,
          userId: enrollment.userId,
          courseId: enrollment.courseId,
          verificationCode: `KST-${humanCode(3, 4)}`,
          recipientName: enrollment.user.name,
          courseTitle: enrollment.course.title,
          instructorName: enrollment.course.instructor.name,
        },
      });
    } catch (err) {
      const target = (err as { code?: string; meta?: { target?: string[] } }).meta?.target ?? [];
      if ((err as { code?: string }).code !== 'P2002') throw err;
      if (target.includes('enrollmentId')) return db.certificate.findUniqueOrThrow({ where: { enrollmentId } });
    }
  }
  if (!certificate) throw new Error('Could not allocate a certificate code');
  await audit({ actorId: enrollment.userId, action: 'certificate.issue', entityType: 'Certificate', entityId: certificate.id });
  await storeCertificatePdf(certificate.id).catch((err: unknown) => logger.warn({ err }, 'Certificate PDF not stored; it will be generated on download'));
  await notify(enrollment.userId, { type: 'CERTIFICATE_ISSUED', title: `Certificate issued: ${enrollment.course.title}`, link: '/learning/certificates' });
  return certificate;
}

async function renderFor(certificateId: string) {
  const c = await db.certificate.findUniqueOrThrow({ where: { id: certificateId } });
  const [issuerName, signatoryName, signatoryTitle] = await Promise.all([getSetting('certificates.issuerName'), getSetting('certificates.signatoryName'), getSetting('certificates.signatoryTitle')]);
  const pdf = await renderCertificatePdf({ recipientName: c.recipientName, courseTitle: c.courseTitle, instructorName: c.instructorName, issuerName, signatoryName, signatoryTitle, issuedAt: c.issuedAt, verificationCode: c.verificationCode, verifyUrl: verifyUrl(c.verificationCode) });
  return { certificate: c, pdf };
}

/** Stores the generated PDF in object storage (Cloudflare R2) so it is produced once. */
async function storeCertificatePdf(certificateId: string) {
  if (storage.name === 'disabled') return;
  const { certificate, pdf } = await renderFor(certificateId);
  const key = `certificate_pdf/${certificate.userId}/${certificate.verificationCode}.pdf`;
  await storage.put(key, pdf, 'application/pdf');
  await db.$transaction(async (tx) => {
    const asset = await tx.mediaAsset.create({ data: { ownerId: certificate.userId, purpose: 'CERTIFICATE_PDF', storageKey: key, fileName: `${certificate.verificationCode}.pdf`, contentType: 'application/pdf', sizeBytes: pdf.length, status: 'READY', uploadedAt: new Date() } });
    await tx.certificate.update({ where: { id: certificateId }, data: { pdfAssetId: asset.id } });
  });
}

export async function claimCertificate(user: AuthUser, courseId: string) {
  const enrollment = await db.enrollment.findUnique({ where: { userId_courseId: { userId: user.id, courseId } } });
  if (!enrollment) throw notFound('Enrollment');
  return issueCertificate(enrollment.id);
}

export async function myCertificates(userId: string) {
  return db.certificate.findMany({
    where: { userId },
    orderBy: { issuedAt: 'desc' },
    select: { id: true, verificationCode: true, courseTitle: true, instructorName: true, recipientName: true, issuedAt: true, revokedAt: true, revokedReason: true, showRecipientName: true, course: { select: { slug: true } } },
  });
}

export async function setNameVisibility(user: AuthUser, certificateId: string, showRecipientName: boolean) {
  const updated = await db.certificate.updateMany({ where: { id: certificateId, userId: user.id }, data: { showRecipientName } });
  if (!updated.count) throw notFound('Certificate');
  return { id: certificateId, showRecipientName };
}

/** PDF bytes for the holder (or staff). Revoked certificates cannot be downloaded. */
export async function certificatePdf(user: AuthUser, certificateId: string, isStaff: boolean) {
  const c = await db.certificate.findUnique({ where: { id: certificateId }, include: { pdfAsset: true } });
  if (!c || (c.userId !== user.id && !isStaff)) throw notFound('Certificate');
  if (c.revokedAt) throw invalidState('This certificate has been revoked');
  if (c.pdfAsset && storage.name === 'r2') return { redirect: await storage.downloadUrl(c.pdfAsset.storageKey, c.pdfAsset.fileName, 'application/pdf'), fileName: c.pdfAsset.fileName };
  const { pdf } = await renderFor(certificateId);
  return { pdf, fileName: `${c.verificationCode}.pdf` };
}

/** Public verification: only the minimum needed to confirm authenticity, honouring the holder's name preference. */
export async function verifyCertificate(code: string) {
  const c = await db.certificate.findUnique({ where: { verificationCode: code.toUpperCase() }, include: { course: { select: { slug: true, status: true } } } });
  if (!c) return { valid: false as const, code };
  const initials = c.recipientName.split(/\s+/).map((p) => `${p[0] ?? ''}.`).join(' ');
  return {
    valid: !c.revokedAt,
    code: c.verificationCode,
    status: c.revokedAt ? ('REVOKED' as const) : ('VALID' as const),
    recipientName: c.showRecipientName ? c.recipientName : initials,
    courseTitle: c.courseTitle,
    courseSlug: c.course.status === 'PUBLISHED' ? c.course.slug : null,
    instructorName: c.instructorName,
    issuer: await getSetting('certificates.issuerName'),
    issuedAt: c.issuedAt,
    revokedAt: c.revokedAt,
  };
}

export async function adminCertificates(q: { page: number; limit: number; search?: string }) {
  const where: Prisma.CertificateWhereInput = q.search
    ? { OR: [{ verificationCode: { contains: q.search.toUpperCase() } }, { recipientName: { contains: q.search, mode: 'insensitive' } }, { courseTitle: { contains: q.search, mode: 'insensitive' } }] }
    : {};
  const [items, total] = await Promise.all([
    db.certificate.findMany({ where, orderBy: { issuedAt: 'desc' }, select: { id: true, verificationCode: true, recipientName: true, courseTitle: true, issuedAt: true, revokedAt: true, revokedReason: true, user: { select: { email: true, phone: true } } }, ...paging(q) }),
    db.certificate.count({ where }),
  ]);
  return new Page(items, total, q.page, q.limit);
}

export async function revokeCertificate(actor: AuthUser, certificateId: string, reason: string) {
  const updated = await db.certificate.updateMany({ where: { id: certificateId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason, revokedById: actor.id } });
  if (!updated.count) throw invalidState('This certificate is already revoked or does not exist');
  const c = await db.certificate.findUniqueOrThrow({ where: { id: certificateId } });
  await audit({ actorId: actor.id, action: 'certificate.revoke', entityType: 'Certificate', entityId: certificateId, metadata: { reason } });
  await notify(c.userId, { type: 'CERTIFICATE_REVOKED', title: `Your certificate for “${c.courseTitle}” was revoked`, body: reason, link: '/learning/certificates', email: true });
  return c;
}

export async function reinstateCertificate(actor: AuthUser, certificateId: string) {
  const updated = await db.certificate.updateMany({ where: { id: certificateId, revokedAt: { not: null } }, data: { revokedAt: null, revokedReason: null, revokedById: null } });
  if (!updated.count) throw invalidState('This certificate is not revoked');
  await audit({ actorId: actor.id, action: 'certificate.reinstate', entityType: 'Certificate', entityId: certificateId });
  return db.certificate.findUniqueOrThrow({ where: { id: certificateId } });
}
