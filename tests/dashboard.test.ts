import assert from 'node:assert/strict';
import test from 'node:test';
import type { Attendance, TimeEntry, WorkspaceData } from '../src/domain/models.ts';
import {
  dashboardSummary,
  estimateExit,
  formatDashboardDayTitle,
  formatDashboardPercent,
  parseDashboardDate,
  shiftDashboardDate,
} from '../src/features/dashboard/dashboardSelectors.ts';

const monday = '2026-11-16';
const tuesday = '2026-11-17';
const wednesday = '2026-11-18';
const thursday = '2026-11-19';
const today = '2026-11-20';
const now = '2026-11-20T15:00:00Z';
const zone = 'Europe/Madrid';

function part(id: string, fecha: string, seconds: number, overrides: Partial<TimeEntry> = {}) {
  const start = `${fecha}T08:00:00Z`;
  return {
    id,
    tarea_id: 'task',
    proyecto_id: 'project',
    fecha,
    inicio_en: start,
    fin_en: new Date(Date.parse(start) + seconds * 1000).toISOString(),
    duracion_real_segundos: seconds,
    duracion_imputada_segundos: seconds,
    intervalo_redondeo_minutos: 0,
    imputado_en_odoo: false,
    imputacion_odoo_id: null,
    zona_horaria: zone,
    eliminado_en: null,
    ...overrides,
  } as TimeEntry;
}

function sessionFor(fecha: string, seconds: number): Attendance {
  const inicio_en = `${fecha}T08:00:00Z`;
  const fin_en = new Date(Date.parse(inicio_en) + seconds * 1000).toISOString();
  return { id: inicio_en, inicio_en, fin_en, eliminado_en: null } as Attendance;
}

/** The fields these tests check (the exit estimate, live time and target have their own). */
function core(today: Record<string, unknown>) {
  const rest = { ...today };
  delete rest.exit;
  delete rest.liveSeconds;
  delete rest.targetSeconds;
  delete rest.remainingSeconds;
  delete rest.extraSeconds;
  return rest;
}

function workspace(entries: TimeEntry[], fichajes: Attendance[]): WorkspaceData {
  return {
    profile: { zona_horaria: zone, preferencias: {} },
    tasks: [],
    projects: [],
    configurations: [],
    days: [],
    jornadas: [],
    entries,
    fichajes,
  } as unknown as WorkspaceData;
}

test('summarizes today via buildWeekOverview with no alerts when all is green and sent', () => {
  const data = workspace(
    [
      part('mon', monday, 9500, { imputado_en_odoo: true, imputacion_odoo_id: 'imp-1' }),
      part('fri', today, 7200, { imputado_en_odoo: true, imputacion_odoo_id: 'imp-2' }),
    ],
    [sessionFor(monday, 10_000), sessionFor(today, 7200)],
  );
  const summary = dashboardSummary(data, today, now);
  assert.deepEqual(core(summary.today), {
    workedSeconds: 7200,
    imputedSeconds: 7200,
    imputedPercent: 100,
    tone: 'success',
    provisional: false,
  });
  assert.deepEqual(summary.alerts, []);
  assert.equal(formatDashboardPercent(summary.today.imputedPercent), '100%');
  assert.equal(formatDashboardPercent(null), '—');
});

test('alerts on past non-green days with data and counts finished unsent Odoo parts', () => {
  const data = workspace(
    [
      // Monday: 95% (green) and sent -> no day alert, not counted as unsent
      part('mon', monday, 9500, { imputado_en_odoo: true, imputacion_odoo_id: 'imp-1' }),
      // Tuesday: 84% (danger) and unsent
      part('tue', tuesday, 8400),
      // Wednesday: 87.5% (warning) and unsent
      part('wed', wednesday, 8750),
      // Thursday: parts without attendance -> hasData with null percent (warning) and unsent
      part('thu', thursday, 1800),
      // Today: running timer must NOT count as unsent or trigger a past-day alert
      part('fri-running', today, 1800, { fin_en: null }),
      // Deleted entry must NOT count as unsent
      part('deleted', tuesday, 1800, { eliminado_en: now }),
    ],
    [
      sessionFor(monday, 10_000),
      sessionFor(tuesday, 10_000),
      sessionFor(wednesday, 10_000),
      sessionFor(today, 7200),
    ],
  );

  const summary = dashboardSummary(data, today, now);
  assert.equal(summary.today.workedSeconds, 7200);
  assert.equal(summary.today.imputedSeconds, 0);
  assert.equal(summary.today.tone, 'danger');
  // Several off days are grouped in one alert, coloured by the worst of them.
  assert.deepEqual(summary.alerts, [
    {
      id: 'days-off',
      kind: 'day',
      tone: 'danger',
      label: '3 días sin cuadrar: mar 17, mié 18, jue 19',
    },
    { id: 'odoo-unsent', kind: 'odoo', tone: 'warning', label: '3 partes sin enviar a Odoo' },
  ]);
});

test('uses singular for one unsent Odoo part and handles an empty weekend day as today', () => {
  const sunday = '2026-11-22';
  const data = workspace([part('mon', monday, 9500)], [sessionFor(monday, 10_000)]);
  const summary = dashboardSummary(data, sunday, '2026-11-22T12:00:00Z');
  assert.deepEqual(core(summary.today), {
    workedSeconds: 0,
    imputedSeconds: 0,
    imputedPercent: null,
    tone: null,
    provisional: false,
  });
  assert.deepEqual(summary.alerts, [
    { id: 'odoo-unsent', kind: 'odoo', tone: 'warning', label: '1 parte sin enviar a Odoo' },
  ]);
});

test('uses selected past date for day summary and hides alerts outside today', () => {
  const previousWeekDay = '2026-11-10';
  const data = workspace(
    [
      part('prev', previousWeekDay, 8750),
      part('tue', tuesday, 8400),
      part('fri', today, 7200, { imputado_en_odoo: true, imputacion_odoo_id: 'imp-1' }),
    ],
    [sessionFor(previousWeekDay, 10_000), sessionFor(tuesday, 10_000), sessionFor(today, 7200)],
  );

  const sameWeekPast = dashboardSummary(data, today, now, tuesday);
  assert.deepEqual(core(sameWeekPast.today), {
    workedSeconds: 10_000,
    imputedSeconds: 8400,
    imputedPercent: 84,
    tone: 'danger',
    provisional: false,
  });
  assert.deepEqual(sameWeekPast.alerts, []);

  const otherWeekPast = dashboardSummary(data, today, now, previousWeekDay);
  assert.deepEqual(core(otherWeekPast.today), {
    workedSeconds: 10_000,
    imputedSeconds: 8750,
    imputedPercent: 87.5,
    tone: 'warning',
    provisional: false,
  });
  assert.deepEqual(otherWeekPast.alerts, []);

  const futureDay = dashboardSummary(data, today, now, '2026-11-21');
  assert.deepEqual(core(futureDay.today), {
    workedSeconds: 0,
    imputedSeconds: 0,
    imputedPercent: null,
    tone: null,
    provisional: false,
  });
  assert.deepEqual(futureDay.alerts, []);
});

test('falls back to today on invalid dates and formats or shifts valid dates', () => {
  assert.equal(parseDashboardDate(null, today), today);
  assert.equal(parseDashboardDate('', today), today);
  assert.equal(parseDashboardDate('ayer', today), today);
  assert.equal(parseDashboardDate('2026-02-30', today), today);
  assert.equal(parseDashboardDate('2026-11-17T08:00:00Z', today), today);
  assert.equal(parseDashboardDate(tuesday, today), tuesday);

  assert.equal(shiftDashboardDate(today, -1), thursday);
  assert.equal(shiftDashboardDate(today, 1), '2026-11-21');
  assert.equal(shiftDashboardDate('2026-11-30', 1), '2026-12-01');
  assert.equal(formatDashboardDayTitle(tuesday, today), 'Martes 17 de noviembre');
  assert.equal(formatDashboardDayTitle('2025-11-17', today), 'Lunes 17 de noviembre de 2025');

  const data = workspace(
    [part('tue', tuesday, 8400), part('fri', today, 7200)],
    [sessionFor(tuesday, 10_000), sessionFor(today, 7200)],
  );
  const invalidSummary = dashboardSummary(data, today, now, '2026-02-30');
  assert.deepEqual(core(invalidSummary.today), {
    workedSeconds: 7200,
    imputedSeconds: 7200,
    imputedPercent: 100,
    tone: 'success',
    provisional: false,
  });
  assert.equal(invalidSummary.alerts.length, 2);
});

test('the running task counts towards the day percentage', () => {
  const data = workspace([part('a', today, 3600)], [sessionFor(today, 4 * 3600)]);
  const closed = dashboardSummary(data, today, now, today).today;
  assert.equal(closed.imputedPercent, 25);
  const live = dashboardSummary(data, today, now, today, 1800).today;
  assert.equal(live.liveSeconds, 1800);
  assert.equal(live.imputedPercent, 37.5);
  assert.equal(live.imputedSeconds, 3600);
});

test('estimates when the workday ends from the target and the clocked time', () => {
  const base = { date: today, today, now, targetSeconds: 8 * 3600 };
  const open = [{ end: null, provisional: true }];
  assert.deepEqual(estimateExit({ ...base, workedSeconds: 5 * 3600, attendance: open }), {
    kind: 'estimated',
    at: '2026-11-20T18:00:00.000Z',
    targetSeconds: 8 * 3600,
    remainingSeconds: 3 * 3600,
    dayTargetSeconds: 8 * 3600,
    balanceSeconds: 0,
  });
  const closedAt = '2026-11-20T13:00:00.000Z';
  const closed = [{ end: closedAt, provisional: false }];
  assert.equal(
    estimateExit({ ...base, workedSeconds: 5 * 3600, attendance: closed }).kind,
    'paused',
  );
  assert.equal(
    estimateExit({ ...base, workedSeconds: 9 * 3600, attendance: open }).at,
    '2026-11-20T14:00:00.000Z',
  );
  assert.equal(estimateExit({ ...base, workedSeconds: 9 * 3600, attendance: closed }).at, closedAt);
  assert.deepEqual(estimateExit({ ...base, workedSeconds: 0, attendance: [] }), {
    kind: 'not-started',
    at: '2026-11-20T23:00:00.000Z',
    targetSeconds: 8 * 3600,
    remainingSeconds: 8 * 3600,
    dayTargetSeconds: 8 * 3600,
    balanceSeconds: 0,
  });
  assert.equal(
    estimateExit({ ...base, targetSeconds: 0, workedSeconds: 0, attendance: [] }).kind,
    'none',
  );
  assert.deepEqual(
    estimateExit({ ...base, date: thursday, workedSeconds: 3600, attendance: closed }),
    {
      kind: 'past',
      at: closedAt,
      targetSeconds: 8 * 3600,
      remainingSeconds: 7 * 3600,
      dayTargetSeconds: 8 * 3600,
      balanceSeconds: 0,
    },
  );
});

test('the week balance moves the exit: extra hours end the day earlier, missing ones later', () => {
  const base = { date: today, today, now, targetSeconds: 8 * 3600 };
  const open = [{ end: null, provisional: true }];
  const ahead = estimateExit({
    ...base,
    workedSeconds: 5 * 3600,
    balanceSeconds: 2 * 3600,
    attendance: open,
  });
  assert.equal(ahead.targetSeconds, 6 * 3600);
  assert.equal(ahead.remainingSeconds, 3600);
  assert.equal(ahead.at, '2026-11-20T16:00:00.000Z');
  const behind = estimateExit({
    ...base,
    workedSeconds: 5 * 3600,
    balanceSeconds: -3600,
    attendance: open,
  });
  assert.equal(behind.targetSeconds, 9 * 3600);
  assert.equal(behind.at, '2026-11-20T19:00:00.000Z');
  // The week already covers the whole day.
  const covered = estimateExit({
    ...base,
    workedSeconds: 0,
    balanceSeconds: 9 * 3600,
    attendance: [],
  });
  assert.equal(covered.kind, 'done');
  assert.equal(covered.at, null);
  assert.equal(covered.targetSeconds, 0);
});

test('uses the weekday target from the schedule before the workday row exists', () => {
  const data = workspace([], [sessionFor(today, 2 * 3600)]);
  data.configurations = [
    {
      id: 'c',
      usuario_id: 'u',
      minutos_semanales: 2340,
      vigente_desde: '2026-01-05',
      creado_en: '',
    },
  ];
  data.days = [{ configuracion_id: 'c', dia_semana: 5, minutos_objetivo: 6 * 60 }];
  const day = dashboardSummary(data, today, now, today).today;
  assert.equal(day.exit.targetSeconds, 6 * 3600);
  assert.equal(day.exit.remainingSeconds, 4 * 3600);
  // The clocked card: clocked, still to clock and nothing extra yet.
  assert.equal(day.workedSeconds, 2 * 3600);
  assert.equal(day.targetSeconds, 6 * 3600);
  assert.equal(day.remainingSeconds, 4 * 3600);
  assert.equal(day.extraSeconds, 0);
  data.fichajes = [sessionFor(today, 7 * 3600)];
  const over = dashboardSummary(data, today, now, today).today;
  assert.equal(over.remainingSeconds, 0);
  assert.equal(over.extraSeconds, 3600);
  data.days = [{ configuracion_id: 'c', dia_semana: 5, minutos_objetivo: 0 }];
  const free = dashboardSummary(data, today, now, today).today;
  assert.equal(free.targetSeconds, 0);
  assert.equal(free.remainingSeconds, 0);
  assert.equal(free.extraSeconds, 0);
});

test('the summary carries the balance of the earlier days of the week into the exit', () => {
  const data = workspace([], [sessionFor(thursday, 10 * 3600), sessionFor(today, 2 * 3600)]);
  data.configurations = [
    {
      id: 'c',
      usuario_id: 'u',
      minutos_semanales: 2340,
      vigente_desde: '2026-01-05',
      creado_en: '',
    },
  ];
  data.days = [
    { configuracion_id: 'c', dia_semana: 4, minutos_objetivo: 8 * 60 },
    { configuracion_id: 'c', dia_semana: 5, minutos_objetivo: 6 * 60 },
  ];
  const day = dashboardSummary(data, today, now, today).today;
  // Thursday: 10 h over an 8 h target; Friday's 6 h become 4 h.
  assert.equal(day.exit.balanceSeconds, 2 * 3600);
  assert.equal(day.exit.dayTargetSeconds, 6 * 3600);
  assert.equal(day.exit.targetSeconds, 4 * 3600);
  assert.equal(day.exit.remainingSeconds, 2 * 3600);
  // The clocked card keeps the day's own target.
  assert.equal(day.targetSeconds, 6 * 3600);
});
