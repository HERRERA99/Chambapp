// Splitting one finished time entry (parte) in two. Pure: no React, no network.
//
// The first piece keeps the entry (id, task, description) and ends at the cut; the second
// one is a new entry from the cut to the original end, with its own task and description.
// The second piece may go without task (null): then it needs a description and is created
// in the same store as the entry, like any entry without task.
// Entries already sent to Odoo, still running or being sent are never split: Odoo would
// keep the whole entry while Chambapp shows two.
import { DateTime } from 'luxon';
import { localDateTimeToIso } from './time.ts';
import type { Interval, OverlapStep, PlannedEntry } from './overlap.ts';

export type SplitPlan =
  | { ok: true; steps: OverlapStep[]; first: Interval; second: Interval }
  | { ok: false; reason: string };

const iso = (value: number) => new Date(value).toISOString();

type Refusal = Extract<SplitPlan, { ok: false }>;

/** Why `entry` cannot be split at all (before choosing a cut), or null. */
export function splitBlocked(entry: PlannedEntry): Refusal | null {
  if (entry.locked) return { ok: false, reason: entry.locked };
  if (!entry.fin_en)
    return {
      ok: false,
      reason: 'El parte sigue en curso. Detén el cronómetro antes de dividirlo.',
    };
  if (entry.imputado_en_odoo)
    return {
      ok: false,
      reason:
        'Este parte ya está enviado a Odoo: si lo divides aquí, Odoo seguiría con el parte entero. Deshaz el envío primero.',
    };
  return null;
}

/**
 * Commands that split `entry` at `cut` (epoch ms): shrink the entry first, then create
 * the second piece, so no intermediate state overlaps.
 */
export function planSplit({
  entry,
  cut,
  second,
}: {
  entry: PlannedEntry;
  cut: number | null;
  /** `tarea_id` null: second piece without task; '' means no choice yet. */
  second: { tarea_id: string | null; descripcion: string | null; archived?: boolean };
}): SplitPlan {
  const blocked = splitBlocked(entry);
  if (blocked) return blocked;
  if (cut === null || !Number.isFinite(cut))
    return { ok: false, reason: 'Indica dónde cortar el parte.' };
  const start = Date.parse(entry.inicio_en);
  const end = Date.parse(entry.fin_en!);
  if (!(cut > start && cut < end))
    return {
      ok: false,
      reason: 'El corte tiene que quedar dentro del parte, después del inicio y antes del fin.',
    };
  if (second.tarea_id === '') return { ok: false, reason: 'Elige la tarea del segundo tramo.' };
  if (second.tarea_id === null && !second.descripcion?.trim())
    return {
      ok: false,
      reason: 'Describe el segundo tramo: un parte sin tarea necesita descripción.',
    };
  if (second.tarea_id !== null && second.archived)
    return {
      ok: false,
      reason: 'La tarea del segundo tramo está archivada. Elige otra o restáurala primero.',
    };
  return {
    ok: true,
    first: { start, end: cut },
    second: { start: cut, end },
    steps: [
      {
        action: 'editar_parte',
        payload: { id: entry.id, version: entry.version, fin_en: iso(cut) },
      },
      {
        action: 'crear_parte',
        payload: {
          tarea_id: second.tarea_id,
          inicio_en: iso(cut),
          // The exact original end (it may carry microseconds from the server).
          fin_en: entry.fin_en!,
          descripcion: second.descripcion,
          imputado_en_odoo: false,
          ...(second.tarea_id === null ? { destino: entry.origen ?? 'nube' } : {}),
        },
      },
    ],
  };
}

/**
 * Instant of a wall-clock `time` (HH:mm or HH:mm:ss, in `zone`) inside the entry. For an
 * entry that crosses midnight the end day is tried too. Returns the first candidate inside
 * the entry, else the one on the start day (so the plan explains it is outside); null
 * when the time is incomplete.
 */
export function cutFromClock(
  entry: { inicio_en: string; fin_en: string | null },
  time: string,
  zone: string,
): number | null {
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return null;
  const start = Date.parse(entry.inicio_en);
  const end = entry.fin_en ? Date.parse(entry.fin_en) : start;
  const days = [
    ...new Set([
      DateTime.fromMillis(start, { zone }).toISODate()!,
      DateTime.fromMillis(end, { zone }).toISODate()!,
    ]),
  ];
  const candidates = days.map((day) => Date.parse(localDateTimeToIso(day, time, zone)));
  return candidates.find((value) => value > start && value < end) ?? candidates[0]!;
}

/** Minutes typed as «90» or «1:30»; null when it is not a positive duration. */
export function parseSplitMinutes(text: string): number | null {
  const value = text.trim();
  const clock = value.match(/^(\d{1,4}):([0-5]\d)$/);
  const minutes = clock
    ? Number(clock[1]) * 60 + Number(clock[2])
    : /^\d{1,6}$/.test(value)
      ? Number(value)
      : null;
  return minutes && minutes > 0 ? minutes : null;
}

/** Cut that leaves the first piece `minutes` long. */
export function cutFromDuration(entry: { inicio_en: string }, minutes: number | null) {
  return minutes === null ? null : Date.parse(entry.inicio_en) + minutes * 60_000;
}
