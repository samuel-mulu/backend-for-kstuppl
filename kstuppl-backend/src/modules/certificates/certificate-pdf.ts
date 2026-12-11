import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

const require = createRequire(import.meta.url);
function fontPath(file: string) {
  try {
    const p = require.resolve(`@fontsource/noto-sans-ethiopic/files/${file}`);
    return existsSync(p) ? p : null;
  } catch {
    return null;
  }
}
const ETHIOPIC_REGULAR = fontPath('noto-sans-ethiopic-ethiopic-400-normal.woff');
const ETHIOPIC_BOLD = fontPath('noto-sans-ethiopic-ethiopic-700-normal.woff');
const hasEthiopic = (s: string) => /[ሀ-᎟ⶀ-⷟꬀-꬯]/.test(s);

const C = { evergreen: '#103D35', jade: '#0B7165', gold: '#D5AE63', paper: '#F7F7F2', ink: '#17251F', muted: '#53635B', border: '#DDE5DF' };

export interface CertificatePdfInput {
  recipientName: string;
  courseTitle: string;
  instructorName: string;
  issuerName: string;
  signatoryName: string;
  signatoryTitle: string;
  issuedAt: Date;
  verificationCode: string;
  verifyUrl: string;
}

export async function renderCertificatePdf(input: CertificatePdfInput): Promise<Buffer> {
  const qr = await QRCode.toBuffer(input.verifyUrl, { margin: 0, width: 220, color: { dark: C.evergreen, light: C.paper } });
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `Certificate — ${input.courseTitle}`, Author: input.issuerName, Subject: 'Certificate of completion' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  if (ETHIOPIC_REGULAR) doc.registerFont('Ethiopic', ETHIOPIC_REGULAR);
  if (ETHIOPIC_BOLD) doc.registerFont('EthiopicBold', ETHIOPIC_BOLD);
  const font = (text: string, latin: string, bold = false) => (hasEthiopic(text) && ETHIOPIC_REGULAR ? (bold && ETHIOPIC_BOLD ? 'EthiopicBold' : 'Ethiopic') : latin);

  const W = doc.page.width;
  const H = doc.page.height;
  doc.rect(0, 0, W, H).fill(C.paper);
  doc.rect(28, 28, W - 56, H - 56).lineWidth(1).stroke(C.evergreen);
  doc.rect(36, 36, W - 72, H - 72).lineWidth(0.5).stroke(C.border);
  doc.rect(36, 36, 8, H - 72).fill(C.evergreen);

  const left = 90;
  const width = W - left - 90;
  doc.fillColor(C.evergreen).font('Helvetica-Bold').fontSize(13).text('PERFECT KSTUPPL', left, 70, { characterSpacing: 3 });
  doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(`AN EDUCATION INITIATIVE BY ${input.issuerName.toUpperCase()}`, left, 88, { characterSpacing: 1.5 });
  doc.moveTo(left, 112).lineTo(left + 64, 112).lineWidth(2).stroke(C.gold);

  doc.fillColor(C.jade).font('Helvetica-Bold').fontSize(10).text('CERTIFICATE OF COMPLETION', left, 150, { characterSpacing: 2.5 });
  doc.fillColor(C.muted).font('Times-Italic').fontSize(15).text('This certifies that', left, 178);
  doc.fillColor(C.ink).font(font(input.recipientName, 'Times-Bold', true)).fontSize(40).text(input.recipientName, left, 202, { width });
  const afterName = doc.y + 10;
  doc.fillColor(C.muted).font('Times-Italic').fontSize(15).text('has successfully completed the course', left, afterName);
  doc.fillColor(C.evergreen).font(font(input.courseTitle, 'Helvetica-Bold', true)).fontSize(22).text(input.courseTitle, left, doc.y + 8, { width: width - 160 });
  doc.fillColor(C.muted).font(font(input.instructorName, 'Helvetica')).fontSize(11).text(`Taught by ${input.instructorName}`, left, doc.y + 8);

  const baseY = H - 150;
  const date = input.issuedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  doc.moveTo(left, baseY).lineTo(left + 190, baseY).lineWidth(0.75).stroke(C.ink);
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(11).text(date, left, baseY + 8);
  doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text('DATE OF ISSUE', left, baseY + 24, { characterSpacing: 1 });
  if (input.signatoryName) {
    const sx = left + 240;
    doc.moveTo(sx, baseY).lineTo(sx + 210, baseY).lineWidth(0.75).stroke(C.ink);
    doc.fillColor(C.ink).font(font(input.signatoryName, 'Helvetica-Bold', true)).fontSize(11).text(input.signatoryName, sx, baseY + 8);
    doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text((input.signatoryTitle || input.issuerName).toUpperCase(), sx, baseY + 24, { characterSpacing: 1 });
  }

  const qrSize = 92;
  const qx = W - 90 - qrSize;
  const qy = H - 90 - qrSize - 26;
  doc.image(qr, qx, qy, { width: qrSize });
  doc.fillColor(C.ink).font('Courier-Bold').fontSize(10).text(input.verificationCode, qx - 40, qy + qrSize + 8, { width: qrSize + 40, align: 'right' });
  doc.fillColor(C.muted).font('Helvetica').fontSize(7).text('Verify at the address encoded in the QR code', qx - 80, qy + qrSize + 22, { width: qrSize + 80, align: 'right' });

  doc.fillColor(C.muted).font('Helvetica').fontSize(7).text('This certificate confirms completion of a PERFECT KSTUPPL course. It is not an accredited academic qualification.', left, H - 62, { width: width - 140 });
  doc.end();
  return done;
}
