import type { Response } from 'express';
import { z } from 'zod';
import { toCsv } from '../modules/admin/analytics.service.js';
import { today } from './dates.js';

/** A form field that may be left empty; an empty text is stored as null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null));

export function sendCsv(res: Response, name: string, rows: Record<string, unknown>[]) {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${today()}.csv"`, 'Cache-Control': 'private, no-store' });
  res.send(`\uFEFF${toCsv(rows)}`); // the mark makes Excel read Amharic and Tigrinya names correctly
}

export function sendPdf(res: Response, { pdf, filename }: { pdf: Buffer; filename: string }) {
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
  res.send(pdf);
}
