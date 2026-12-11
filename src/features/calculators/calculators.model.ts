import { DateTime } from 'luxon';
import { attendanceDays } from '../../domain/attendance.ts';
import type { Attendance } from '../../domain/models.ts';
import { tx } from '../../i18n/tx.ts';

const minutesPerDay = 24 * 60;

/** Empty and incomplete fields must stay invalid instead of silently becoming zero. */
export function parseDurationMinutes(hours: string, minutes: string): number | null {
  const hourText = hours.trim();
  const minuteText = minutes.trim();
  if (!/^\d+$/.test(hourText) || !/^\d+$/.test(minuteText)) return null;
  const hourValue = Number(hourText);
  const minuteValue = Number(minuteText);
  if (hourValue > 9999 || minuteValue > 59) return null;
  return hourValue * 60 + minuteValue;
}

export function parsePercentage(value: string): number | null {
  const text = value.trim();
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)) return null;
  const percentage = Number(text.replace(',', '.'));
  return Number.isFinite(percentage) && percentage <= 100 ? percentage : null;
}

/** Apply the percentage to exact seconds, then round only the final minute result. */
export function percentageMinutes(baseSeconds: number, percentage: number): number {
  if (
    !Number.isFinite(baseSeconds) ||
    baseSeconds < 0 ||
    baseSeconds > Number.MAX_SAFE_INTEGER ||
    !Number.isFinite(percentage) ||
    percentage < 0 ||
    percentage > 100
  )
    throw new Error(tx('Duración o porcentaje inválido.'));
  return Math.round((baseSeconds / 60) * (percentage / 100));
}

function clockMinutes(time: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

/** Earlier end times cross midnight; nextDay also permits explicit 24–48 hour spans. */
export function elapsedMinutes(start: string, end: string, nextDay = false): number | null {
  const startMinutes = clockMinutes(start);
  const endMinutes = clockMinutes(end);
  if (startMinutes === null || endMinutes === null) return null;
  const difference = endMinutes - startMinutes;
  return difference + (nextDay || difference < 0 ? minutesPerDay : 0);
}

export function formatMinutes(totalMinutes: number): string {
  if (!Number.isSafeInteger(totalMinutes) || totalMinutes < 0)
    throw new Error(tx('Duración inválida.'));
  return `${Math.floor(totalMinutes / 60)} h ${totalMinutes % 60} min`;
}

/** Count only the part of today's attendance that has happened by the supplied clock. */
export function todayWorkedSeconds(
  attendance: readonly Pick<Attendance, 'inicio_en' | 'fin_en' | 'eliminado_en'>[],
  zone: string,
  now: string,
): number {
  const instant = DateTime.fromISO(now, { zone });
  const date = instant.toISODate();
  if (!instant.isValid || !date) throw new Error(tx('Fecha o zona horaria inválida.'));
  const nowMs = instant.toMillis();
  const nowIso = instant.toUTC().toISO()!;
  const clippedAttendance = attendance.map((record) => {
    if (record.fin_en && Date.parse(record.fin_en) > nowMs) return { ...record, fin_en: nowIso };
    return record;
  });
  return attendanceDays(clippedAttendance, [date], zone, nowIso)[0]!.workedSeconds;
}

export const MAX_SUBTRACTIONS = 20;

/** Total minutes of every duration row; null if any row is invalid or there are none. */
export function sumDurations(rows: readonly { hours: string; minutes: string }[]): number | null {
  if (!rows.length || rows.length > MAX_SUBTRACTIONS) return null;
  let total = 0;
  for (const row of rows) {
    const minutes = parseDurationMinutes(row.hours, row.minutes);
    if (minutes === null) return null;
    total += minutes;
  }
  return total;
}

/** A duration minus the sum of others, in minutes; negative when they exceed it. */
export function remainingMinutes(baseMinutes: number, subtractedMinutes: number): number {
  return baseMinutes - subtractedMinutes;
}

/** Signed duration text: "-1 h 15 min" when negative. */
export function formatSignedMinutes(totalMinutes: number): string {
  return totalMinutes < 0 ? `-${formatMinutes(-totalMinutes)}` : formatMinutes(totalMinutes);
}

/** Biggest duration a text field accepts: 9999 h 59 min, like the hour and minute fields. */
const MAX_DURATION_MINUTES = 9999 * 60 + 59;

/**
 * Minutes of a duration typed the way people write it: «1:45», «1h45», «1 h 45 min»,
 * «1,75» or «1.75 h» (decimal hours), «105m», «45 min» or «2h». A bare number is hours.
 * Null when the text is not a duration (or is negative or too long).
 */
export function parseDurationText(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return null;
  let minutes: number | null = null;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{1,4}):([0-5]?\d)$/.exec(text)))
    minutes = Number(match[1]) * 60 + Number(match[2]);
  else if (
    (match = /^(\d{1,4}) ?h(?:oras?)? ?(?:(\d{1,2}) ?(?:m|min|mins|minutos?)?)?$/.exec(text))
  )
    minutes =
      match[2] !== undefined && Number(match[2]) > 59
        ? null
        : Number(match[1]) * 60 + Number(match[2] ?? 0);
  else if ((match = /^(\d{1,6}) ?(?:m|min|mins|minutos?)$/.exec(text))) minutes = Number(match[1]);
  else if ((match = /^(\d{0,4})[.,](\d{1,4}) ?(?:h|horas?)?$/.exec(text)) && match[0] !== '.')
    minutes = Math.round(Number(`${match[1] || '0'}.${match[2]}`) * 60);
  else if ((match = /^(\d{1,4})$/.exec(text))) minutes = Number(match[1]) * 60;
  return minutes !== null && minutes <= MAX_DURATION_MINUTES ? minutes : null;
}

/** «7:05» for 425 minutes: the short form people type back into a field. */
export function formatClockDuration(totalMinutes: number): string {
  const sign = totalMinutes < 0 ? '-' : '';
  const value = Math.abs(totalMinutes);
  return `${sign}${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

/** Hours with two decimals («7.08» for 425 minutes), as Odoo imputes them. */
export function decimalHours(totalMinutes: number): number {
  return Math.round((totalMinutes / 60) * 100) / 100;
}

/**
 * Split `totalMinutes` by percentages, in whole minutes that add up exactly to the
 * share of the total the percentages cover (largest remainder; earlier rows win ties).
 * Invalid percentages (null) get null.
 */
export function splitByPercentages(
  totalMinutes: number,
  percentages: readonly (number | null)[],
): (number | null)[] {
  const exact = percentages.map((percentage) =>
    percentage === null ? null : (totalMinutes * percentage) / 100,
  );
  const covered = exact.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const target = Math.round(covered);
  const floors = exact.map((value) => (value === null ? null : Math.floor(value)));
  let missing = target - floors.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const order = exact
    .map((value, index) => ({ index, rest: value === null ? -1 : value - Math.floor(value) }))
    .filter((item) => item.rest >= 0)
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  const result = [...floors];
  for (const item of order) {
    if (missing <= 0) break;
    result[item.index] = result[item.index]! + 1;
    missing--;
  }
  return result;
}
