// High-level, read-only views for the assistant: they propose, never write.
//   - gapsOfDay: attended time (clock-in records) with no entry and no break.
//   - standupDays: the last worked day before `date` and `date` itself, by task.
//   - reviewWeek: weekly close check ("cierra mi semana"), in weekReview.ts.
import type { TimeEntry, WorkspaceData } from '../../src/domain/models.ts';
export {
  BACKFILL_GRACE_DAYS,
  FUTURE_TOLERANCE_SECONDS,
  MAX_NORMAL_ENTRY_SECONDS,
  MIN_NORMAL_ENTRY_SECONDS,
  reviewWeek,
  topicTokens,
} from './weekReview.ts';
export type {
  DateAnomaly,
  DateAnomalyReason,
  DurationKind,
  EntryOverlap,
  OpenAttendanceNotice,
  TaskMismatch,
  TaskMismatchReason,
  UnderImputedDay,
  WeekReview,
} from './weekReview.ts';

export type Interval = { start: number; end: number };

/** Gaps shorter than this are noise (seconds lost when stopping and starting). */
export const MIN_GAP_SECONDS = 60;

const toInterval = (start: string, end: string | null, now: number): Interval | null => {
  const from = Date.parse(start);
  const to = end ? Date.parse(end) : now;
  return Number.isFinite(from) && Number.isFinite(to) && to > from
    ? { start: from, end: to }
    : null;
};

/** `base` minus every interval of `cut` (both lists in any order). */
export function subtract(base: readonly Interval[], cut: readonly Interval[]): Interval[] {
  const sortedCut = [...cut].sort((a, b) => a.start - b.start);
  const result: Interval[] = [];
  for (const piece of [...base].sort((a, b) => a.start - b.start)) {
    let cursor = piece.start;
    for (const hole of sortedCut) {
      if (hole.end <= cursor || hole.start >= piece.end) continue;
      if (hole.start > cursor) result.push({ start: cursor, end: hole.start });
      cursor = Math.max(cursor, hole.end);
      if (cursor >= piece.end) break;
    }
    if (cursor < piece.end) result.push({ start: cursor, end: piece.end });
  }
  return result;
}

const liveEntries = (data: WorkspaceData) => data.entries.filter((entry) => !entry.eliminado_en);

/**
 * Attended time of `date` (clock-in records of that workday, an open one up to `now`)
 * not covered by entries or breaks, with the task worked right before (or after) each
 * gap as a suggestion.
 */
export function gapsOfDay(data: WorkspaceData, date: string, now: number) {
  const attended = data.fichajes
    .filter((record) => record.fecha === date && !record.eliminado_en)
    .map((record) => toInterval(record.inicio_en, record.fin_en, now))
    .filter((interval): interval is Interval => !!interval);
  const entries = liveEntries(data)
    .map((entry) => ({ entry, interval: toInterval(entry.inicio_en, entry.fin_en, now) }))
    .filter((row): row is { entry: TimeEntry; interval: Interval } => !!row.interval);
  const breaks = data.breaks
    .map((item) => toInterval(item.inicio_en, item.fin_en, now))
    .filter((interval): interval is Interval => !!interval);
  const gaps = subtract(attended, [...entries.map((row) => row.interval), ...breaks]).filter(
    (gap) => gap.end - gap.start >= MIN_GAP_SECONDS * 1000,
  );
  const sameDay = entries
    .filter((row) => row.entry.fecha === date)
    .sort((a, b) => a.interval.start - b.interval.start);
  return gaps.map((gap) => {
    const before = [...sameDay].reverse().find((row) => row.interval.end <= gap.start);
    const after = sameDay.find((row) => row.interval.start >= gap.end);
    return { ...gap, suggestedTaskId: (before ?? after)?.entry.tarea_id ?? null };
  });
}

export type TaskDay = {
  /** Null groups the entries without task of that day. */
  taskId: string | null;
  seconds: number;
  descriptions: string[];
  running: boolean;
};

/** Time and descriptions per task on `date` (a running entry counts up to `now`). */
export function tasksOfDay(data: WorkspaceData, date: string, now: number): TaskDay[] {
  const byTask = new Map<string | null, TaskDay>();
  for (const entry of liveEntries(data).filter((row) => row.fecha === date)) {
    const interval = toInterval(entry.inicio_en, entry.fin_en, now);
    const current = byTask.get(entry.tarea_id) ?? {
      taskId: entry.tarea_id,
      seconds: 0,
      descriptions: [],
      running: false,
    };
    current.seconds += interval ? (interval.end - interval.start) / 1000 : 0;
    const description = entry.descripcion?.trim();
    if (description && !current.descriptions.includes(description))
      current.descriptions.push(description);
    current.running ||= !entry.fin_en;
    byTask.set(entry.tarea_id, current);
  }
  return [...byTask.values()].sort((a, b) => b.seconds - a.seconds);
}

/** The last day before `date` (at most 14 days back) with entries, or null. */
export function previousWorkedDay(data: WorkspaceData, date: string) {
  const dates = new Set(liveEntries(data).map((entry) => entry.fecha));
  const day = new Date(`${date}T12:00:00Z`);
  for (let i = 1; i <= 14; i++) {
    day.setUTCDate(day.getUTCDate() - 1);
    const candidate = day.toISOString().slice(0, 10);
    if (dates.has(candidate)) return candidate;
  }
  return null;
}
