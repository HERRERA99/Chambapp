// Overlapping time entries (partes) and breaks (descansos). Pure: no React, no network.
//
// Rules:
// - A break always wins: any entry it touches is cut around it.
// - Two tasks: the longer interval yields. It is cut (split in two when the shorter one
//   falls in the middle) and the shorter one is embedded in the gap.
// - A running timer yields to anything placed over it: what came before stays as a
//   finished entry and the timer goes on after it, or stops where it starts when the
//   new interval reaches the present.
// - An entry already imputed in Odoo is never cut: the plan fails with a readable
//   reason instead.
//
// The result is a list of commands in a safe order: first the yielding entries shrink
// or disappear, then the new pieces are written, so no intermediate state overlaps.

export type Interval = { start: number; end: number };

export type PlannedEntry = {
  id: string;
  version: number;
  /** Null for an entry without task (see entryTask.ts). */
  tarea_id: string | null;
  /** Store of the entry: new pieces of an entry without task are written there too. */
  origen?: 'nube' | 'local';
  inicio_en: string;
  /** null while the timer is running. */
  fin_en: string | null;
  descripcion: string | null;
  imputado_en_odoo: boolean;
  /** Readable task title, for messages. */
  label?: string;
  /** Why the entry may not change right now (e.g. the extension is sending it). */
  locked?: string | null;
  /** Its task or project is archived: it may shrink but no new piece can be created. */
  archived?: boolean;
};

export type PlannedBreak = { id: string; inicio_en: string; fin_en: string };

export type OverlapStep =
  | { action: 'editar_parte'; payload: Record<string, string | number | boolean | null> }
  | { action: 'crear_parte'; payload: Record<string, string | number | boolean | null> }
  | { action: 'eliminar_parte'; payload: Record<string, string | number | boolean | null> };

export type AffectedResult =
  | 'recortado'
  | 'dividido'
  | 'eliminado'
  /** A running timer that stops where the new interval starts. */
  | 'detenido'
  /** A running timer that goes on after the new interval. */
  | 'continua';

export type OverlapPlan =
  | {
      ok: true;
      steps: OverlapStep[];
      /** Entries that are cut, split or removed (for the confirmation text). */
      affected: { id: string; label: string; result: AffectedResult }[];
      /** Pieces the draft ends up as (more than one when it yields). */
      pieces: Interval[];
      /** Something differs from saving the draft as typed (others cut, or the draft itself). */
      adjusted: boolean;
    }
  | { ok: false; reason: string };

const ms = (iso: string) => Date.parse(iso);
const iso = (value: number) => new Date(value).toISOString();

export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end;
}

/** `source` minus every interval in `cuts`, sorted; empty pieces are dropped. */
export function subtractIntervals(source: Interval, cuts: readonly Interval[]): Interval[] {
  let pieces: Interval[] = [source];
  for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
    const next: Interval[] = [];
    for (const piece of pieces) {
      if (!overlaps(piece, cut)) {
        next.push(piece);
        continue;
      }
      if (cut.start > piece.start) next.push({ start: piece.start, end: cut.start });
      if (cut.end < piece.end) next.push({ start: cut.end, end: piece.end });
    }
    pieces = next;
  }
  return pieces.filter((piece) => piece.end > piece.start);
}

function entryInterval(entry: PlannedEntry, now: number): Interval {
  return { start: ms(entry.inicio_en), end: entry.fin_en ? ms(entry.fin_en) : now };
}

function blocked(entry: PlannedEntry): string | null {
  if (entry.locked) return entry.locked;
  const name = entry.label ? `«${entry.label}»` : 'Un parte';
  if (entry.imputado_en_odoo)
    return `${name} ya está imputado en Odoo y no se puede dividir. Deshaz la imputación primero.`;
  return null;
}

function archivedReason(entry: PlannedEntry) {
  const name = entry.label ? `«${entry.label}»` : 'Un parte';
  return `${name} es de una tarea o proyecto archivado: no se puede dividir. Restáuralo primero.`;
}

/** Commands that leave `entry` as `pieces` (edit the first, create the rest, or delete). */
function reshape(entry: PlannedEntry, pieces: Interval[]) {
  const shrink: OverlapStep[] = [];
  const grow: OverlapStep[] = [];
  if (!pieces.length) {
    shrink.push({ action: 'eliminar_parte', payload: { id: entry.id, version: entry.version } });
    return { shrink, grow };
  }
  const first = pieces[0]!;
  const rest = pieces.slice(1);
  shrink.push({
    action: 'editar_parte',
    payload: {
      id: entry.id,
      version: entry.version,
      inicio_en: iso(first.start),
      fin_en: iso(first.end),
    },
  });
  for (const piece of rest)
    grow.push({
      action: 'crear_parte',
      payload: {
        tarea_id: entry.tarea_id,
        inicio_en: iso(piece.start),
        fin_en: iso(piece.end),
        descripcion: entry.descripcion,
        imputado_en_odoo: false,
        // Without a task to follow, the router needs the store of the original entry.
        ...(entry.tarea_id === null && entry.origen ? { destino: entry.origen } : {}),
      },
    });
  return { shrink, grow };
}

/**
 * A running timer yields to `cuts` (pieces of a new entry, or a break). For entries
 * the timer occupies everything from its start on (the database sees it as open), so
 * any cut after its start counts; a break only counts once it has begun.
 */
function yieldRunning(
  entry: PlannedEntry,
  cuts: readonly Interval[],
  now: number,
  kind: 'entry' | 'break',
): { shrink: OverlapStep[]; grow: OverlapStep[]; result: AffectedResult } | null {
  const start = ms(entry.inicio_en);
  const relevant = cuts.filter((cut) => cut.end > start && (kind === 'entry' || cut.start < now));
  if (!relevant.length) return null;
  const remaining = subtractIntervals({ start, end: Math.max(now, start) }, relevant);
  const lastEnd = Math.max(...relevant.map((cut) => cut.end));
  const finished = (piece: Interval): OverlapStep => ({
    action: 'crear_parte',
    payload: {
      tarea_id: entry.tarea_id,
      inicio_en: iso(piece.start),
      fin_en: iso(piece.end),
      descripcion: entry.descripcion,
      imputado_en_odoo: false,
    },
  });
  if (lastEnd < now) {
    // The timer goes on from the end of the last cut; what came before is kept.
    const before = remaining.filter((piece) => piece.end <= lastEnd);
    return {
      shrink: [
        {
          action: 'editar_parte',
          payload: { id: entry.id, version: entry.version, inicio_en: iso(lastEnd) },
        },
      ],
      grow: before.map(finished),
      result: 'continua',
    };
  }
  if (!remaining.length)
    return {
      shrink: [
        {
          action: 'eliminar_parte',
          payload: { id: entry.id, version: entry.version, descartar_activo: true },
        },
      ],
      grow: [],
      result: 'eliminado',
    };
  // The new interval reaches the present: the timer stops where it starts.
  const [first, ...rest] = remaining;
  return {
    shrink: [
      {
        action: 'editar_parte',
        payload: {
          id: entry.id,
          version: entry.version,
          inicio_en: iso(first!.start),
          fin_en: iso(first!.end),
        },
      },
    ],
    grow: rest.map(finished),
    result: 'detenido',
  };
}

function sameInterval(a: Interval, b: Interval) {
  return a.start === b.start && a.end === b.end;
}

/**
 * Plans how to save `draft` (a new entry, or `draft.id` being edited) among `entries`
 * and `breaks`. `draftPayload` carries the rest of the fields of the entry being saved.
 */
export function planEntry({
  draft,
  draftId = null,
  draftVersion = null,
  draftPayload,
  entries,
  breaks,
  now,
}: {
  draft: Interval;
  draftId?: string | null;
  draftVersion?: number | null;
  draftPayload: Record<string, string | number | boolean | null>;
  entries: readonly PlannedEntry[];
  breaks: readonly PlannedBreak[];
  now: number;
}): OverlapPlan {
  if (!(draft.end > draft.start))
    return { ok: false, reason: 'El fin debe ser posterior al inicio.' };
  const others = entries.filter((entry) => entry.id !== draftId);
  // A running timer is open-ended for the database: anything after its start touches it.
  const running = others.filter((entry) => !entry.fin_en && draft.end > ms(entry.inicio_en));
  const touched = others.filter(
    (entry) => entry.fin_en && overlaps(entryInterval(entry, now), draft),
  );
  const breakCuts = breaks
    .map((item) => ({ start: ms(item.inicio_en), end: ms(item.fin_en) }))
    .filter((item) => overlaps(item, draft));
  const draftLength = draft.end - draft.start;
  // Shorter (or running / imputed) entries win against the draft; longer ones yield.
  const winners: PlannedEntry[] = [];
  const losers: PlannedEntry[] = [];
  for (const entry of touched) {
    const interval = entryInterval(entry, now);
    const length = interval.end - interval.start;
    if (length >= draftLength && !blocked(entry)) losers.push(entry);
    else if (length >= draftLength) return { ok: false, reason: blocked(entry)! };
    else winners.push(entry);
  }
  const pieces = subtractIntervals(draft, [
    ...breakCuts,
    ...winners.map((entry) => entryInterval(entry, now)),
  ]);
  if (!pieces.length)
    return {
      ok: false,
      reason: 'Ese intervalo queda cubierto por completo por descansos u otros partes más cortos.',
    };
  const shrink: OverlapStep[] = [];
  const grow: OverlapStep[] = [];
  const affected: Extract<OverlapPlan, { ok: true }>['affected'] = [];
  for (const entry of running) {
    if (entry.locked) return { ok: false, reason: entry.locked };
    const steps = yieldRunning(entry, pieces, now, 'entry');
    if (!steps) continue;
    shrink.push(...steps.shrink);
    grow.push(...steps.grow);
    affected.push({ id: entry.id, label: entry.label ?? 'Parte', result: steps.result });
  }
  for (const entry of losers) {
    const interval = entryInterval(entry, now);
    const remaining = subtractIntervals(interval, pieces);
    if (remaining.length === 1 && sameInterval(remaining[0]!, interval)) continue;
    if (remaining.length > 1 && entry.archived) return { ok: false, reason: archivedReason(entry) };
    const steps = reshape(entry, remaining);
    shrink.push(...steps.shrink);
    grow.push(...steps.grow);
    affected.push({
      id: entry.id,
      label: entry.label ?? 'Parte',
      result: !remaining.length ? 'eliminado' : remaining.length > 1 ? 'dividido' : 'recortado',
    });
  }
  const first = pieces[0]!;
  const rest = pieces.slice(1);
  // Extra pieces are new entries: no id, version or zone confirmation of the original.
  const { confirmar_zona: _zone, ...newPayload } = draftPayload;
  void _zone;
  const own: OverlapStep =
    draftId !== null
      ? {
          action: 'editar_parte',
          payload: {
            ...draftPayload,
            id: draftId,
            version: draftVersion,
            inicio_en: iso(first.start),
            fin_en: iso(first.end),
          },
        }
      : {
          action: 'crear_parte',
          payload: { ...draftPayload, inicio_en: iso(first.start), fin_en: iso(first.end) },
        };
  const extra: OverlapStep[] = rest.map((piece) => ({
    action: 'crear_parte',
    payload: { ...newPayload, inicio_en: iso(piece.start), fin_en: iso(piece.end) },
  }));
  // Yielding entries shrink first; then the draft, the yielding remainders and the
  // draft's extra pieces. Each step only uses space freed by the previous ones.
  const adjusted = affected.length > 0 || pieces.length !== 1 || !sameInterval(first, draft);
  return { ok: true, steps: [...shrink, own, ...grow, ...extra], affected, pieces, adjusted };
}

/** Plans the cuts a new break makes in the entries it touches (the break always wins). */
export function planBreak({
  pause,
  entries,
  now,
}: {
  pause: Interval;
  entries: readonly PlannedEntry[];
  now: number;
}): OverlapPlan {
  if (!(pause.end > pause.start))
    return { ok: false, reason: 'El fin debe ser posterior al inicio.' };
  const shrink: OverlapStep[] = [];
  const grow: OverlapStep[] = [];
  const affected: Extract<OverlapPlan, { ok: true }>['affected'] = [];
  for (const entry of entries) {
    if (!entry.fin_en) {
      // A running timer: it goes on after the break, or stops where the break starts.
      if (entry.locked && overlaps(entryInterval(entry, now), pause))
        return { ok: false, reason: entry.locked };
      const steps = yieldRunning(entry, [pause], now, 'break');
      if (!steps) continue;
      shrink.push(...steps.shrink);
      grow.push(...steps.grow);
      affected.push({ id: entry.id, label: entry.label ?? 'Parte', result: steps.result });
      continue;
    }
    const interval = entryInterval(entry, now);
    if (!overlaps(interval, pause)) continue;
    const reason = blocked(entry);
    if (reason) return { ok: false, reason };
    const remaining = subtractIntervals(interval, [pause]);
    if (remaining.length > 1 && entry.archived) return { ok: false, reason: archivedReason(entry) };
    const steps = reshape(entry, remaining);
    shrink.push(...steps.shrink);
    grow.push(...steps.grow);
    affected.push({
      id: entry.id,
      label: entry.label ?? 'Parte',
      result: !remaining.length ? 'eliminado' : remaining.length > 1 ? 'dividido' : 'recortado',
    });
  }
  return {
    ok: true,
    steps: [...shrink, ...grow],
    affected,
    pieces: [pause],
    adjusted: affected.length > 0,
  };
}

/** One readable line per affected entry, for the confirmation before saving. */
export function describeAffected(plan: Extract<OverlapPlan, { ok: true }>) {
  return plan.affected.map((item) =>
    item.result === 'dividido'
      ? `«${item.label}» se dividirá en dos`
      : item.result === 'eliminado'
        ? `«${item.label}» quedará cubierto y se eliminará`
        : item.result === 'detenido'
          ? `«${item.label}» detendrá su cronómetro donde empieza este tramo`
          : item.result === 'continua'
            ? `«${item.label}» seguirá con el cronómetro en marcha después de este tramo`
            : `«${item.label}» se recortará`,
  );
}

/**
 * A finished entry that crossed breaks (e.g. a timer left running over lunch) is cut
 * around them. No steps when it touches none.
 */
export function planAroundBreaks(entry: PlannedEntry, breaks: readonly PlannedBreak[]) {
  if (!entry.fin_en || entry.imputado_en_odoo) return [];
  const interval = { start: ms(entry.inicio_en), end: ms(entry.fin_en) };
  const cuts = breaks
    .map((item) => ({ start: ms(item.inicio_en), end: ms(item.fin_en) }))
    .filter((item) => overlaps(item, interval));
  if (!cuts.length) return [];
  const remaining = subtractIntervals(interval, cuts);
  if (remaining.length > 1 && entry.archived) return [];
  const steps = reshape(entry, remaining);
  return [...steps.shrink, ...steps.grow];
}
