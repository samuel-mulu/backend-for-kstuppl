import { useTranslations } from 'next-intl';

type CommonTranslator = (key: 'minutes' | 'hours' | 'hoursMinutes', values: Record<string, number>) => string;

/** Localised "1 h 20 min". Pass the `common` translator (from getTranslations in async server components). */
export function formatDuration(t: CommonTranslator, minutes: number) {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t('minutes', { count: m });
  return m ? t('hoursMinutes', { h, m }) : t('hours', { h });
}

/** The same formatter for client components and non-async server components. */
export function useDuration() {
  const t = useTranslations('common');
  return (minutes: number) => formatDuration(t, minutes);
}
