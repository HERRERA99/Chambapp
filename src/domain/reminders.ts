import { DateTime } from 'luxon';

/**
 * Reminders (Plan 15, PR 3): pure rules shared by the web app and the browser extension.
 * Given a snapshot of the day and the user's settings, they return the reminders that are
 * due now. Each one has an id stable for the whole day (`<kind>:<date>`), so "done" and
 * "snooze" can be remembered per day in a ledger.
 */

export type ReminderKind = 'salida' | 'sin-imputar' | 'semana' | 'cronometro';
export const REMINDER_KINDS: readonly ReminderKind[] = [
  'salida',
  'sin-imputar',
  'semana',
  'cronometro',
];

export type ReminderSettings = {
  /** Master switch. */
  activos: boolean;
  salida: { activo: boolean; horasMaximas: number; margenMinutos: number };
  sinImputar: { activo: boolean; hora: string; umbralMinutos: number };
  semana: { activo: boolean; dia: number; hora: string };
  cronometro: { activo: boolean; horas: number };
};

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  activos: true,
  salida: { activo: true, horasMaximas: 9, margenMinutos: 30 },
  sinImputar: { activo: true, hora: '17:30', umbralMinutos: 30 },
  // ISO weekday: 5 = Friday.
  semana: { activo: true, dia: 5, hora: '14:00' },
  cronometro: { activo: true, horas: 4 },
};

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const numberIn = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
const time = (value: unknown, fallback: string) =>
  typeof value === 'string' && timePattern.test(value) ? value : fallback;
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

/** Settings stored in `perfiles.preferencias.recordatorios`; anything invalid falls back. */
export function readReminderSettings(preferences: { [key: string]: unknown } | undefined) {
  const raw = isRecord(preferences?.recordatorios) ? preferences.recordatorios : {};
  const d = DEFAULT_REMINDER_SETTINGS;
  const part = (key: string) => (isRecord(raw[key]) ? raw[key] : {});
  const salida = part('salida');
  const sinImputar = part('sinImputar');
  const semana = part('semana');
  const cronometro = part('cronometro');
  return {
    activos: flag(raw.activos, d.activos),
    salida: {
      activo: flag(salida.activo, d.salida.activo),
      horasMaximas: numberIn(salida.horasMaximas, 1, 24, d.salida.horasMaximas),
      margenMinutos: numberIn(salida.margenMinutos, 0, 240, d.salida.margenMinutos),
    },
    sinImputar: {
      activo: flag(sinImputar.activo, d.sinImputar.activo),
      hora: time(sinImputar.hora, d.sinImputar.hora),
      umbralMinutos: numberIn(sinImputar.umbralMinutos, 0, 480, d.sinImputar.umbralMinutos),
    },
    semana: {
      activo: flag(semana.activo, d.semana.activo),
      dia: Math.round(numberIn(semana.dia, 1, 7, d.semana.dia)),
      hora: time(semana.hora, d.semana.hora),
    },
    cronometro: {
      activo: flag(cronometro.activo, d.cronometro.activo),
      horas: numberIn(cronometro.horas, 1, 24, d.cronometro.horas),
    },
  } satisfies ReminderSettings;
}

/** What the rules need to know about "now". */
export type ReminderInput = {
  /** Current instant (ISO). */
  now: string;
  /** The user's time zone. */
  zone: string;
  /** Target of today in seconds; 0 on holidays, vacations and days off (no reminders). */
  targetSeconds: number;
  /** Attendance of today so far (open record included). */
  workedSeconds: number;
  /** Time logged in entries today. null when the entries are not available. */
  imputedSeconds: number | null;
  /** Start of the open attendance record, if any. */
  openAttendanceSince: string | null;
  /** Start of the running timer, if any. null also when the entries are not available. */
  runningTimerSince: string | null;
  /** Finished entries of this week not sent to Odoo. null when not available. */
  unsentWeekEntries: number | null;
};

export type Reminder = {
  /** Stable for the day: `<kind>:<YYYY-MM-DD>`. */
  id: string;
  kind: ReminderKind;
  date: string;
  title: string;
  body: string;
};

const hours = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
};

function atTime(day: DateTime, hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return day.set({ hour: h, minute: m, second: 0, millisecond: 0 });
}

/** Reminders due at `input.now`, in a fixed order. */
export function dueReminders(input: ReminderInput, settings: ReminderSettings): Reminder[] {
  if (!settings.activos) return [];
  const now = DateTime.fromISO(input.now, { zone: input.zone });
  if (!now.isValid) return [];
  const date = now.toISODate()!;
  const reminders: Reminder[] = [];
  const add = (kind: ReminderKind, title: string, body: string) =>
    reminders.push({ id: `${kind}:${date}`, kind, date, title, body });
  const elapsed = (since: string | null) =>
    since ? Math.max(0, now.toMillis() - Date.parse(since)) / 1000 : 0;

  // Clock-out: an open attendance record that is too long, or past the target plus margin.
  if (settings.salida.activo && input.openAttendanceSince) {
    const open = elapsed(input.openAttendanceSince);
    const overTarget =
      input.targetSeconds > 0 &&
      input.workedSeconds >= input.targetSeconds + settings.salida.margenMinutos * 60;
    if (open >= settings.salida.horasMaximas * 3600 || overTarget)
      add(
        'salida',
        '¿Fichas la salida?',
        `Llevas ${hours(input.workedSeconds)} fichadas hoy y la jornada sigue abierta.`,
      );
  }

  // Everything else only on working days.
  if (input.targetSeconds <= 0) return reminders;

  if (
    settings.sinImputar.activo &&
    input.imputedSeconds !== null &&
    now >= atTime(now, settings.sinImputar.hora)
  ) {
    const missing = input.workedSeconds - input.imputedSeconds;
    if (missing > settings.sinImputar.umbralMinutos * 60)
      add(
        'sin-imputar',
        'Tienes tiempo sin imputar',
        `Hoy faltan ${hours(missing)} por registrar en partes.`,
      );
  }

  if (
    settings.semana.activo &&
    input.unsentWeekEntries !== null &&
    input.unsentWeekEntries > 0 &&
    now.weekday === settings.semana.dia &&
    now >= atTime(now, settings.semana.hora)
  ) {
    const count = input.unsentWeekEntries;
    add(
      'semana',
      'La semana está sin enviar',
      `${count} ${count === 1 ? 'parte' : 'partes'} de esta semana sin enviar a Odoo.`,
    );
  }

  if (
    settings.cronometro.activo &&
    input.runningTimerSince &&
    elapsed(input.runningTimerSince) >= settings.cronometro.horas * 3600
  )
    add(
      'cronometro',
      '¿Sigue en marcha el cronómetro?',
      `Lleva ${hours(elapsed(input.runningTimerSince))} contando.`,
    );

  return reminders;
}

// ------------------------------------------------------------------- ledger

/** Whose data a reminder belongs to: changes with the account, the backend or a restore. */
export type ReminderScope = { backend: string; account: string; generation: string | null };

export type LedgerState = { done?: true; snoozedUntil?: string };
export type ReminderLedger = Record<string, LedgerState>;

export const SNOOZE_MINUTES = 30;

export function ledgerKey(scope: ReminderScope, reminderId: string) {
  return [scope.backend, scope.account, scope.generation ?? '-', reminderId].join('|');
}

/** Whether a reminder must still be shown (not done, not snoozed until later). */
export function isPending(ledger: ReminderLedger, key: string, now: string) {
  const state = ledger[key];
  if (!state) return true;
  if (state.done) return false;
  return !state.snoozedUntil || Date.parse(state.snoozedUntil) <= Date.parse(now);
}

export function applyAction(
  ledger: ReminderLedger,
  key: string,
  action: 'done' | 'snooze',
  now: string,
): ReminderLedger {
  const state: LedgerState =
    action === 'done'
      ? { done: true }
      : { snoozedUntil: new Date(Date.parse(now) + SNOOZE_MINUTES * 60_000).toISOString() };
  return { ...ledger, [key]: state };
}

/** Drops entries of days older than a week (the date is the last part of the id). */
export function pruneLedger(ledger: ReminderLedger, today: string): ReminderLedger {
  const limit = DateTime.fromISO(today).minus({ days: 7 }).toISODate()!;
  return Object.fromEntries(
    Object.entries(ledger).filter(([key]) => (key.split(':').at(-1) ?? '') >= limit),
  );
}

export function isLedgerState(value: unknown): value is LedgerState {
  if (!isRecord(value)) return false;
  if (value.done !== undefined && value.done !== true) return false;
  if (value.snoozedUntil !== undefined && typeof value.snoozedUntil !== 'string') return false;
  return true;
}

export function parseLedger(value: unknown): ReminderLedger {
  if (!isRecord(value)) return {};
  const ledger: ReminderLedger = {};
  for (const [key, state] of Object.entries(value)) if (isLedgerState(state)) ledger[key] = state;
  return ledger;
}
