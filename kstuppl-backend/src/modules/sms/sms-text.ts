import type { SmsKind } from '@prisma/client';

export type TemplateKind = Exclude<SmsKind, 'MANUAL'>;

/** Starting texts; administrators edit them on the SMS page. Plain characters keep a message short and cheap. */
export const DEFAULT_SMS_TEMPLATES: Record<TemplateKind, string> = {
  WELCOME: 'Dear {name}, welcome to {office}! Your student ID is {studentNo}. Please keep it for payments and certificates. {officePhone}',
  PAYMENT: 'Dear {name}, we received {amount} ETB for {type}. Receipt {receipt}, {date}. Remaining balance: {balance} ETB. Thank you! {office}',
  DUE_SOON: 'Dear {name}, your payment of {amount} ETB for {program} is due on {dueDate}. Please pay on time. {office} {officePhone}',
  OVERDUE: 'Dear {name}, your payment of {amount} ETB for {program} was due on {dueDate}. Please pay as soon as possible or contact us. {office} {officePhone}',
  ACCOUNT_LINK: 'Dear {name}, your online account at {office} is ready. Set your password here: {link}',
};

/** Words in braces each text may use. */
export const SMS_PLACEHOLDERS: Record<SmsKind, string[]> = {
  WELCOME: ['name', 'studentNo', 'branch', 'office', 'officePhone'],
  PAYMENT: ['name', 'studentNo', 'amount', 'type', 'program', 'receipt', 'date', 'balance', 'branch', 'office', 'officePhone'],
  DUE_SOON: ['name', 'studentNo', 'amount', 'program', 'dueDate', 'balance', 'branch', 'office', 'officePhone'],
  OVERDUE: ['name', 'studentNo', 'amount', 'program', 'dueDate', 'balance', 'branch', 'office', 'officePhone'],
  ACCOUNT_LINK: ['name', 'studentNo', 'link', 'office', 'officePhone'],
  MANUAL: ['name', 'studentNo', 'branch', 'balance', 'office', 'officePhone'],
};

export const unknownPlaceholders = (kind: SmsKind, body: string) => [...body.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((name) => !SMS_PLACEHOLDERS[kind].includes(name));

/** Fills the placeholders and tidies spaces left by empty values. */
export const fillText = (body: string, values: Record<string, string | null | undefined>) =>
  body
    .replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
