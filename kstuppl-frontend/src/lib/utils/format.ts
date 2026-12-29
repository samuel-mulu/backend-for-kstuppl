import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Integer santim → "499.00 ETB". */
export function money(minor: number, opts: { free?: string } = {}) {
  if (minor === 0) return opts.free ?? 'Free';
  return `${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
}
export const etbToMinor = (value: string | number) => Math.round(Number(value) * 100);
export const minorToEtb = (minor: number) => (minor / 100).toFixed(2);

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const formatDate = (iso: string | Date | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const formatDateTime = (iso: string | Date | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');

export function relativeTime(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return formatDate(iso);
}

export function duration(minutes: number) {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const DIFFICULTY_LABEL = { BEGINNER: 'Beginner', INTERMEDIATE: 'Intermediate', ADVANCED: 'Advanced', ALL_LEVELS: 'All levels' } as const;
export const LESSON_TYPE_LABEL = { VIDEO: 'Video', ARTICLE: 'Reading', QUIZ: 'Quiz', ASSIGNMENT: 'Assignment' } as const;
export const COURSE_STATUS_LABEL = { DRAFT: 'Draft', PENDING_REVIEW: 'In review', PUBLISHED: 'Published', CHANGES_REQUIRED: 'Changes requested', ARCHIVED: 'Archived' } as const;

export const plural = (n: number, word: string, pluralWord = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`;

/** 251911223344 → 0911 223 344, the way people write their number. */
export function showPhone(phone: string | null | undefined) {
  if (!phone) return '';
  if (!/^251\d{9}$/.test(phone)) return `+${phone}`;
  const local = `0${phone.slice(3)}`;
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

/** How to reach an account: its email, or its phone number for learners who signed up without email. */
export const contactOf = (u: { email?: string | null; phone?: string | null } | null | undefined) => u?.email || showPhone(u?.phone);
