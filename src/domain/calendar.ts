import { DateTime } from 'luxon';
import type { CalendarAbsence } from './models.ts';

export function absencesOn(absences: readonly CalendarAbsence[], date: string) {
  return absences.filter((absence) => absence.inicio <= date && absence.fin >= date);
}

export function validDateRange(start: string, end: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(start) &&
    /^\d{4}-\d{2}-\d{2}$/.test(end) &&
    DateTime.fromISO(start).isValid &&
    DateTime.fromISO(end).isValid &&
    start <= end
  );
}

/** Whole-day absences (holiday, vacation) cancel the day; personal hours only subtract. */
export function isWholeDayAbsence(absence: CalendarAbsence) {
  return absence.tipo !== 'asuntos_propios';
}

/**
 * Target of a day after its absences: 0 with a holiday or vacation; otherwise the base
 * target minus the personal-matter minutes taken that day (never below 0).
 */
export function dayTargetSeconds(baseSeconds: number, absences: readonly CalendarAbsence[]) {
  if (absences.some(isWholeDayAbsence)) return { targetSeconds: 0, personalSeconds: 0 };
  const personal = absences.reduce(
    (sum, absence) => sum + (absence.tipo === 'asuntos_propios' ? (absence.minutos ?? 0) * 60 : 0),
    0,
  );
  const personalSeconds = Math.min(personal, baseSeconds);
  return { targetSeconds: baseSeconds - personalSeconds, personalSeconds };
}

/** Personal-matter minutes taken in a calendar year. */
export function personalMinutesInYear(absences: readonly CalendarAbsence[], year: number) {
  const prefix = `${year}-`;
  return absences
    .filter((absence) => absence.tipo === 'asuntos_propios' && absence.inicio.startsWith(prefix))
    .reduce((sum, absence) => sum + (absence.minutos ?? 0), 0);
}

/** Yearly allowance of personal-matter minutes (profile preference); null when unset. */
export function readPersonalAllowance(preferences: { [key: string]: unknown } | undefined) {
  const value = preferences?.asuntos_propios_minutos_anuales;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** "1:30" or "1,5" or "1.5" hours → minutes; null when invalid. */
export function parseHours(value: string): number | null {
  const text = value.trim();
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  const minutes = clock
    ? Number(clock[1]) * 60 + Number(clock[2])
    : /^\d{1,2}([.,]\d{1,2})?$/.test(text)
      ? Math.round(Number(text.replace(',', '.')) * 60)
      : NaN;
  return Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : null;
}
