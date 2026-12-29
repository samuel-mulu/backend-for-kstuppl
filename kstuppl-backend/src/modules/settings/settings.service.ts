import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { smsEnabled } from '../../integrations/sms.js';
import { audit } from '../../common/audit.js';
import { badRequest } from '../../common/errors.js';

/** Every configurable platform setting, its validation and its default value. */
export const SETTINGS = {
  'platform.supportEmail': { schema: z.string().trim().email().or(z.literal('')), default: '', public: true, label: 'Support email shown on the contact page' },
  'registration.minimumAge': { schema: z.number().int().min(13).max(21), default: 18, public: true, label: 'Minimum age for self-registration' },
  'registration.instructorApplicationsOpen': { schema: z.boolean(), default: true, public: true, label: 'Accept instructor applications' },
  'commerce.paymentsEnabled': { schema: z.boolean(), default: false, public: false, label: 'Accept online payments (requires Chapa credentials)' },
  'commerce.minCoursePriceMinor': { schema: z.number().int().min(100), default: 5_000, public: true, label: 'Minimum paid course price (santim)' },
  'commerce.maxCoursePriceMinor': { schema: z.number().int().min(100).max(100_000_000), default: 5_000_000, public: true, label: 'Maximum course price (santim)' },
  'commerce.refundWindowDays': { schema: z.number().int().min(0).max(60), default: 7, public: true, label: 'Days after purchase a refund may be requested' },
  'certificates.issuerName': { schema: z.string().trim().min(2).max(120), default: 'PERFECT HUB', public: true, label: 'Issuer printed on certificates' },
  'certificates.signatoryName': { schema: z.string().trim().max(120), default: '', public: false, label: 'Signatory name printed on certificates' },
  'certificates.signatoryTitle': { schema: z.string().trim().max(120), default: '', public: false, label: 'Signatory title printed on certificates' },
  'office.name': { schema: z.string().trim().min(2).max(120), default: 'Perfect Technology Innovation Hub', public: false, label: 'Organisation name on receipts and SMS' },
  'office.phone': { schema: z.string().trim().max(60), default: '', public: false, label: 'Office phone on receipts and SMS' },
  'office.studentNumberPrefix': { schema: z.string().trim().regex(/^[A-Z0-9]{2,10}$/, 'Use 2 to 10 capital letters or digits'), default: 'PTIH', public: false, label: 'First part of new student numbers (PTIH-SH-000123)' },
  'sms.autoReminders': { schema: z.boolean(), default: false, public: false, label: 'Send due-soon and overdue SMS reminders automatically every day' },
} as const;

export type SettingKey = keyof typeof SETTINGS;
type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;

let cache: { at: number; values: Map<string, unknown> } | undefined;

async function load() {
  if (cache && Date.now() - cache.at < 30_000) return cache.values;
  const rows = await db.platformSetting.findMany();
  cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
  return cache.values;
}

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const stored = (await load()).get(key);
  const parsed = SETTINGS[key].schema.safeParse(stored);
  return (parsed.success ? parsed.data : SETTINGS[key].default) as SettingValue<K>;
}

export async function allSettings() {
  const values = await load();
  return (Object.keys(SETTINGS) as SettingKey[]).map((key) => {
    const parsed = SETTINGS[key].schema.safeParse(values.get(key));
    return { key, label: SETTINGS[key].label, value: parsed.success ? parsed.data : SETTINGS[key].default, isDefault: !values.has(key) };
  });
}

export async function publicSettings() {
  const entries = await Promise.all(
    (Object.keys(SETTINGS) as SettingKey[]).filter((k) => SETTINGS[k].public).map(async (k) => [k, await getSetting(k)] as const),
  );
  return {
    ...Object.fromEntries(entries),
    currency: 'ETB',
    paymentsAvailable: (await getSetting('commerce.paymentsEnabled')) && env.paymentsConfigured,
    /** Sign-up and password reset by SMS code work only when the server can send text messages. */
    phoneSignIn: smsEnabled(),
  };
}

export async function updateSettings(actorId: string, changes: Record<string, unknown>) {
  const updates: { key: SettingKey; value: unknown }[] = [];
  for (const [key, value] of Object.entries(changes)) {
    if (!(key in SETTINGS)) throw badRequest(`Unknown setting ${key}`);
    const parsed = SETTINGS[key as SettingKey].schema.safeParse(value);
    if (!parsed.success) throw badRequest(`Invalid value for ${SETTINGS[key as SettingKey].label}`, parsed.error.issues);
    updates.push({ key: key as SettingKey, value: parsed.data });
  }
  const min = (changes['commerce.minCoursePriceMinor'] as number | undefined) ?? (await getSetting('commerce.minCoursePriceMinor'));
  const max = (changes['commerce.maxCoursePriceMinor'] as number | undefined) ?? (await getSetting('commerce.maxCoursePriceMinor'));
  if (min > max) throw badRequest('The minimum course price cannot exceed the maximum');

  await db.$transaction(async (tx) => {
    for (const u of updates) {
      const value = u.value as Prisma.InputJsonValue;
      await tx.platformSetting.upsert({ where: { key: u.key }, create: { key: u.key, value, updatedById: actorId }, update: { value, updatedById: actorId } });
    }
    await audit({ actorId, action: 'settings.update', entityType: 'PlatformSetting', metadata: Object.fromEntries(updates.map((u) => [u.key, u.value as Prisma.InputJsonValue])) }, tx);
  });
  cache = undefined;
  return allSettings();
}
