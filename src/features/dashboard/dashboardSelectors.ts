import { DateTime } from 'luxon';
import type { WorkspaceData } from '../../domain/models.ts';
import { mondayForDate } from '../../domain/time.ts';
import { buildWeekOverview, imputationTone } from '../week/weekOverview.model.ts';
import { readImputationThresholds } from '../../domain/imputationThresholds.ts';

const percentFormat = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * When the workday is expected to end. Only an estimate: the day's target (Ajustes →
 * Jornada laboral, one per weekday) adjusted by the week's balance so far (hours clocked
 * beyond or short of the targets of the earlier days of the same week), minus what is
 * already clocked, counted from now.
 * - `estimated`: clocked in now; `at` is now plus what is left.
 * - `paused`: clocked out after some work; `at` assumes clocking in again right now.
 * - `not-started`: nothing clocked today; `at` assumes clocking in right now.
 * - `done`: the target is already reached; `at` is the actual or current exit.
 * - `past`: another day already over; `at` is its last clock-out.
 * - `none`: no target and nothing to show (a free day, a future day).
 */
export type DashboardExit = {
  kind: 'estimated' | 'paused' | 'not-started' | 'done' | 'past' | 'none';
  at: string | null;
  /** What to clock today: the day's target minus the week's balance (never negative). */
  targetSeconds: number;
  remainingSeconds: number;
  /** The day's own target, before the week's balance. */
  dayTargetSeconds: number;
  /** Clocked beyond (positive) or short of (negative) the earlier days' targets this week. */
  balanceSeconds: number;
};

export type DashboardToday = {
  workedSeconds: number;
  /** The day's workday target (0 when there is none). */
  targetSeconds: number;
  /** Still to clock to reach the target (0 once reached). */
  remainingSeconds: number;
  /** Clocked beyond the target. */
  extraSeconds: number;
  imputedSeconds: number;
  /** Running task time of the day, not yet consolidated into a part. */
  liveSeconds: number;
  /** Imputed (closed parts plus the running task) over clocked time. */
  imputedPercent: number | null;
  tone: 'success' | 'warning' | 'danger' | null;
  provisional: boolean;
  exit: DashboardExit;
};

type DashboardAlert = {
  id: string;
  kind: 'day' | 'odoo';
  tone: 'warning' | 'danger';
  label: string;
};

export function formatDashboardPercent(value: number | null) {
  return value === null ? '—' : `${percentFormat.format(value)}%`;
}

export function isValidIsoDate(value: string | null | undefined): value is string {
  if (!value || !isoDatePattern.test(value)) return false;
  const parsed = DateTime.fromISO(value, { zone: 'UTC' });
  return parsed.isValid && parsed.toISODate() === value;
}

export function parseDashboardDate(value: string | null | undefined, today: string): string {
  return isValidIsoDate(value) ? value : today;
}

export function shiftDashboardDate(date: string, days: number): string {
  return DateTime.fromISO(date, { zone: 'UTC' }).plus({ days }).toISODate()!;
}

export function formatDashboardDayTitle(date: string, today: string): string {
  const parsed = DateTime.fromISO(date, { zone: 'UTC' }).setLocale('es');
  if (!parsed.isValid) return date;
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  const formatted = parsed.toFormat(sameYear ? "cccc d 'de' LLLL" : "cccc d 'de' LLLL 'de' yyyy");
  return formatted[0]!.toLocaleUpperCase('es') + formatted.slice(1);
}

export function dashboardSummary(
  data: WorkspaceData,
  today: string,
  now = new Date().toISOString(),
  selectedDate: string = today,
  /** Seconds of the task running right now, if it belongs to the selected day. */
  liveSeconds = 0,
): {
  today: DashboardToday;
  alerts: DashboardAlert[];
} {
  const date = parseDashboardDate(selectedDate, today);
  const overview = buildWeekOverview(data, mondayForDate(date), today, now);
  const current = overview.days.find((day) => day.date === date);
  const report = overview.reportDays.find((day) => day.date === date);
  const workedSeconds = current?.workedSeconds ?? report?.workedSeconds ?? 0;
  const imputedSeconds = current?.imputedSeconds ?? 0;
  const live = Math.max(0, liveSeconds);
  const imputedPercent = workedSeconds > 0 ? ((imputedSeconds + live) * 100) / workedSeconds : null;
  // Before today's workday row exists, its target is the weekday's from the schedule.
  const targetOf = (day: (typeof overview.reportDays)[number] | undefined) =>
    day
      ? day.jornada
        ? day.targetSeconds
        : Math.max(0, day.plannedTargetSeconds - day.personalSeconds)
      : 0;
  const targetSeconds = targetOf(report);
  // Hours ahead or behind from the earlier days of the week move today's exit.
  const balanceSeconds = overview.reportDays
    .filter((day) => day.date < date && day.date < today)
    .reduce((sum, day) => sum + day.workedSeconds - targetOf(day), 0);
  const todaySummary: DashboardToday = {
    workedSeconds,
    targetSeconds,
    remainingSeconds: Math.max(0, targetSeconds - workedSeconds),
    extraSeconds: targetSeconds > 0 ? Math.max(0, workedSeconds - targetSeconds) : 0,
    imputedSeconds,
    liveSeconds: live,
    imputedPercent,
    tone: imputationTone(imputedPercent, readImputationThresholds(data.profile.preferencias)),
    provisional: current?.provisional ?? false,
    exit: estimateExit({
      date,
      today,
      now,
      targetSeconds,
      workedSeconds,
      balanceSeconds,
      attendance: current?.attendance ?? [],
    }),
  };

  if (date !== today) {
    return { today: todaySummary, alerts: [] };
  }

  const offDays = overview.days.filter(
    (day) => day.date < today && day.hasData && day.tone !== 'success',
  );
  // One line per day is noise once several days are off: group them in a single alert.
  const alerts: DashboardAlert[] =
    offDays.length > 1
      ? [
          {
            id: 'days-off',
            kind: 'day',
            tone: offDays.some((day) => day.tone === 'danger') ? 'danger' : 'warning',
            label: `${offDays.length} días sin cuadrar: ${offDays
              .map(
                (day) =>
                  `${day.name.slice(0, 3).toLocaleLowerCase('es')} ${Number(day.date.slice(-2))}`,
              )
              .join(', ')}`,
          },
        ]
      : offDays.map((day) => {
          const dayNumber = Number(day.date.slice(-2));
          const detail =
            day.imputedPercent === null
              ? 'sin fichajes'
              : `${percentFormat.format(day.imputedPercent)} % imputado`;
          return {
            id: `day-${day.date}`,
            kind: 'day' as const,
            tone: day.tone === 'danger' ? 'danger' : 'warning',
            label: `${day.name} ${dayNumber}: ${detail}`,
          };
        });

  const unsentOdooCount = overview.timesheetDays.reduce(
    (sum, day) =>
      sum +
      day.items.filter(({ entry }) => entry.fin_en !== null && !entry.imputado_en_odoo).length,
    0,
  );
  if (unsentOdooCount > 0) {
    alerts.push({
      id: 'odoo-unsent',
      kind: 'odoo',
      tone: 'warning',
      label: `${unsentOdooCount} ${unsentOdooCount === 1 ? 'parte' : 'partes'} sin enviar a Odoo`,
    });
  }

  return { today: todaySummary, alerts };
}

/** See {@link DashboardExit}. */
export function estimateExit({
  date,
  today,
  now,
  targetSeconds: dayTargetSeconds,
  workedSeconds,
  balanceSeconds = 0,
  attendance,
}: {
  date: string;
  today: string;
  now: string;
  /** The day's own target. */
  targetSeconds: number;
  workedSeconds: number;
  /** See {@link DashboardExit.balanceSeconds}. */
  balanceSeconds?: number;
  attendance: { end: string | null; provisional: boolean }[];
}): DashboardExit {
  const balance = Math.round(balanceSeconds);
  const targetSeconds =
    dayTargetSeconds > 0 ? Math.max(0, dayTargetSeconds - balance) : dayTargetSeconds;
  const remainingSeconds = Math.max(0, targetSeconds - workedSeconds);
  const base = { targetSeconds, remainingSeconds, dayTargetSeconds, balanceSeconds: balance };
  const nowMs = Date.parse(now);
  const after = (seconds: number) => new Date(nowMs + Math.round(seconds) * 1000).toISOString();
  const clockedIn = attendance.some((record) => record.provisional);
  const lastEnd = attendance.reduce<string | null>(
    (latest, record) => (record.end && (!latest || record.end > latest) ? record.end : latest),
    null,
  );
  if (date < today)
    return lastEnd ? { kind: 'past', at: lastEnd, ...base } : { kind: 'none', at: null, ...base };
  if (date > today || dayTargetSeconds <= 0) return { kind: 'none', at: null, ...base };
  // The week's extra hours already cover the whole day.
  if (!attendance.length)
    return targetSeconds > 0
      ? { kind: 'not-started', at: after(targetSeconds), ...base }
      : { kind: 'done', at: null, ...base };
  if (workedSeconds >= targetSeconds)
    return {
      kind: 'done',
      // Clocked in: when the target was reached; otherwise the last clock-out.
      at: clockedIn ? after(targetSeconds - workedSeconds) : lastEnd,
      ...base,
    };
  return { kind: clockedIn ? 'estimated' : 'paused', at: after(remainingSeconds), ...base };
}
