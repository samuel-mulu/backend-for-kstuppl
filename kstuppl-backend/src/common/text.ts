import { z } from 'zod';
import { randomBytes } from 'node:crypto';

export function slugify(value: string) {
  const slug = value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'item';
}

/** Returns a slug that is not taken, appending a short random suffix when necessary. */
export async function uniqueSlug(base: string, taken: (slug: string) => Promise<boolean>) {
  const root = slugify(base);
  if (!(await taken(root))) return root;
  for (let i = 0; i < 5; i += 1) {
    const candidate = `${root.slice(0, 72)}-${randomBytes(3).toString('hex')}`;
    if (!(await taken(candidate))) return candidate;
  }
  throw new Error('Could not generate a unique slug');
}

export const slugSchema = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens').max(100);
export const nameSchema = (max = 120) => z.string().trim().min(2).max(max);
export const textSchema = (max = 10_000) => z.string().trim().max(max);

/** Formats integer minor units (santim) as an ETB amount string with two decimals, e.g. 49900 → "499.00". */
export const minorToDecimal = (minor: number) => (minor / 100).toFixed(2);
export const decimalToMinor = (value: string | number) => Math.round(Number(value) * 100);
