// Dates for the interface in the current language. The formatters in src/domain are
// shared with the extension and the MCP server and stay in Spanish; in Spanish these
// wrappers return exactly their output.
import { DateTime } from 'luxon';
import i18next from 'i18next';
import { formatDate as formatSpanishDate } from '../domain/time';
import { formatDashboardDayTitle as spanishDayTitle } from '../features/dashboard/dashboardSelectors';
import { currentLocale } from './index';

const spanish = () => !i18next.isInitialized || i18next.language === 'es';
const capitalize = (text: string) =>
  text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

/** "lunes, 07 dic 2026" in the current language. */
export function formatDate(date: string, zone = 'Europe/Madrid') {
  if (spanish()) return formatSpanishDate(date, zone);
  return DateTime.fromISO(date, { zone })
    .setLocale(currentLocale())
    .toLocaleString({ weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' });
}

/** "Lunes 7 de diciembre" (with the year when it is not the current one). */
export function formatDashboardDayTitle(date: string, today: string) {
  if (spanish()) return spanishDayTitle(date, today);
  const parsed = DateTime.fromISO(date, { zone: 'UTC' }).setLocale(currentLocale());
  if (!parsed.isValid) return date;
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return capitalize(
    parsed.toLocaleString({
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      ...(sameYear ? {} : { year: 'numeric' }),
    }),
  );
}
