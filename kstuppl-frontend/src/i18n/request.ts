import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import en from '../../messages/en.json';
import { isLocale, LOCALE_COOKIE } from './config';

type Messages = Record<string, unknown>;

/** English is the complete base; other locales override the keys that have been translated. */
function merge(base: Messages, override: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(override)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge((base[k] as Messages) ?? {}, v as Messages) : v;
  }
  return out;
}

export default getRequestConfig(async () => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(value) ? value : 'en';
  const messages = locale === 'en' ? en : merge(en, (await import(`../../messages/${locale}.json`)).default as Messages);
  return { locale, messages, timeZone: 'Africa/Addis_Ababa' };
});
