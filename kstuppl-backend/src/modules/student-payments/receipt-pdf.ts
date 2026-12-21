import PDFDocument from 'pdfkit';
import { pdfFonts } from '../../common/pdf-fonts.js';

const C = { evergreen: '#103D35', paper: '#F7F7F2', ink: '#17251F', muted: '#53635B', border: '#DDE5DF', danger: '#A33A2B' };

export interface ReceiptInput {
  officeName: string;
  officePhone: string;
  branch: string;
  receiptNo: string;
  paidOn: string;
  amount: string;
  studentName: string;
  studentNo: string;
  rows: [label: string, value: string][];
  receivedBy: string;
  voided: { reason: string } | null;
}

/** A single A5 page that also prints clearly on a black-and-white printer. */
export async function renderReceiptPdf(input: ReceiptInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A5', margin: 0, info: { Title: `Receipt ${input.receiptNo}`, Author: input.officeName } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const font = pdfFonts(doc);
  const W = doc.page.width;
  const H = doc.page.height;
  const left = 34;
  const width = W - left * 2;

  doc.rect(0, 0, W, 6).fill(C.evergreen);
  doc.fillColor(C.evergreen).font(font(input.officeName, 'Helvetica-Bold', true)).fontSize(14).text(input.officeName, left, 30, { width });
  const contact = [input.branch, input.officePhone].filter(Boolean).join('  ·  ');
  doc.fillColor(C.muted).font(font(contact, 'Helvetica')).fontSize(9).text(contact, left, doc.y + 3, { width });

  let y = doc.y + 16;
  doc.moveTo(left, y).lineTo(W - left, y).lineWidth(0.75).stroke(C.border);
  y += 14;
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('PAYMENT RECEIPT', left, y, { characterSpacing: 1.5 });
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(13).text(input.receiptNo, left, y + 12);
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('DATE', left, y, { width, align: 'right' });
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(13).text(input.paidOn, left, y + 12, { width, align: 'right' });

  y += 44;
  doc.rect(left, y, width, 58).fill(C.paper);
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text('AMOUNT RECEIVED', left + 14, y + 12, { characterSpacing: 1.5 });
  doc.fillColor(C.evergreen).font('Helvetica-Bold').fontSize(20).text(`${input.amount} ETB`, left + 14, y + 26);
  y += 74;

  const rows: [string, string][] = [['Student', input.studentName], ['Student ID', input.studentNo], ...input.rows];
  for (const [name, value] of rows) {
    doc.fillColor(C.muted).font('Helvetica').fontSize(9).text(name, left, y, { width: 110 });
    doc.fillColor(C.ink).font(font(value, 'Helvetica-Bold', true)).fontSize(9.5).text(value, left + 115, y, { width: width - 115, height: 36, ellipsis: true });
    y = Math.max(doc.y, y + 12) + 5;
    doc.moveTo(left, y).lineTo(W - left, y).lineWidth(0.5).stroke(C.border);
    y += 8;
  }

  if (input.voided) {
    doc.save().rotate(-24, { origin: [W / 2, H / 2] });
    doc.fillColor(C.danger).opacity(0.22).font('Helvetica-Bold').fontSize(84).text('VOID', 0, H / 2 - 40, { width: W, align: 'center' });
    doc.restore().opacity(1);
    const reason = `This receipt was voided: ${input.voided.reason}`;
    doc.fillColor(C.danger).font(font(reason, 'Helvetica-Bold', true)).fontSize(9).text(reason, left, Math.min(y + 4, H - 120), { width, height: 34, ellipsis: true });
  }

  const foot = H - 74;
  doc.moveTo(left, foot).lineTo(left + 150, foot).lineWidth(0.75).stroke(C.ink);
  doc.fillColor(C.ink).font(font(input.receivedBy, 'Helvetica')).fontSize(9).text(input.receivedBy, left, foot + 6, { width: 170, height: 14, ellipsis: true });
  doc.fillColor(C.muted).font('Helvetica').fontSize(7.5).text('RECEIVED BY', left, foot + 20, { characterSpacing: 1 });
  doc.fillColor(C.muted).font('Helvetica').fontSize(7.5).text('Please keep this receipt.', left, foot + 20, { width, align: 'right' });
  doc.end();
  return done;
}
