import { DateTime } from 'luxon';
import type { WorkspaceData } from '../../domain/models.ts';
import type { ReminderInput } from '../../domain/reminders.ts';
import { mondayForDate } from '../../domain/time.ts';
import { buildWeekOverview } from '../week/weekOverview.model.ts';

/**
 * Snapshot of "now" for the reminder rules, from the whole workspace. Used by the web app
 * and by the extension (which loads the same rows from the database).
 * `entriesKnown: false` when the entries are kept in a browser the caller cannot read: the
 * rules that depend on them are then suppressed instead of firing on incomplete data.
 */
export function reminderInputFromWorkspace(
  data: WorkspaceData,
  now: string,
  entriesKnown = true,
): ReminderInput {
  const zone = data.profile.zona_horaria;
  const today = DateTime.fromISO(now, { zone }).toISODate()!;
  const overview = buildWeekOverview(data, mondayForDate(today), today, now);
  const day = overview.reportDays.find((item) => item.date === today);
  const summary = overview.days.find((item) => item.date === today);
  const openAttendance = data.fichajes
    .filter((record) => !record.eliminado_en && !record.fin_en)
    .sort((a, b) => b.inicio_en.localeCompare(a.inicio_en))[0];
  const runningTimer = data.entries
    .filter((entry) => !entry.fin_en)
    .sort((a, b) => b.inicio_en.localeCompare(a.inicio_en))[0];
  const unsent = overview.timesheetDays.reduce(
    (sum, sheetDay) =>
      sum +
      sheetDay.items.filter(({ entry }) => entry.fin_en !== null && !entry.imputado_en_odoo).length,
    0,
  );
  return {
    now,
    zone,
    targetSeconds: day?.targetSeconds ?? 0,
    workedSeconds: summary?.workedSeconds ?? day?.workedSeconds ?? 0,
    imputedSeconds: entriesKnown ? (summary?.imputedSeconds ?? 0) : null,
    openAttendanceSince: openAttendance?.inicio_en ?? null,
    runningTimerSince: entriesKnown ? (runningTimer?.inicio_en ?? null) : null,
    unsentWeekEntries: entriesKnown ? unsent : null,
  };
}
