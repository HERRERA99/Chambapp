import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type {
  Attendance,
  CalendarAbsence,
  Project,
  ScheduleDay,
  Task,
  TimeEntry,
  WeeklyConfiguration,
  Workday,
  WorkspaceData,
} from '../src/domain/models.ts';
import { createServer } from '../tools/mcp/tools.ts';
import { reviewWeek, topicTokens } from '../tools/mcp/insights.ts';

const zone = 'Europe/Madrid';
// Week: Mon 2026-12-07 .. Sun 2026-12-13 (CET = UTC+1)
const monday = '2026-12-07';
const fridayNow = '2026-12-11T17:00:00Z'; // 18:00 local on Friday

function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id,
    usuario_id: 'u1',
    nombre: 'Portal Clientes',
    cliente: 'ACME',
    descripcion: null,
    presupuesto_minutos: null,
    archivado_en: null,
    eliminado_en: null,
    creado_en: '2026-01-01T00:00:00Z',
    actualizado_en: '2026-01-01T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    usuario_id: 'u1',
    proyecto_id: 'p1',
    titulo: 'Corregir login con Google',
    descripcion: 'El botón de inicio de sesión falla en Safari móvil.',
    estado: 'en_curso',
    estimacion_minutos: null,
    odoo_id: 'T443212',
    odoo_url: 'https://erp.example.com/odoo/project/12/tasks/443212',
    archivado_en: null,
    eliminado_en: null,
    creado_en: '2026-11-01T09:00:00Z',
    actualizado_en: '2026-11-01T09:00:00Z',
    version: 1,
    ...overrides,
  };
}

function entry(
  id: string,
  fecha: string,
  startUtc: string,
  endUtc: string | null,
  overrides: Partial<TimeEntry> = {},
): TimeEntry {
  const seconds = endUtc ? (Date.parse(endUtc) - Date.parse(startUtc)) / 1000 : null;
  return {
    id,
    usuario_id: 'u1',
    tarea_id: 't1',
    proyecto_id: 'p1',
    jornada_id: `j-${fecha}`,
    fecha,
    zona_horaria: zone,
    inicio_en: startUtc,
    fin_en: endUtc,
    inicio_imputado_en: startUtc,
    fin_imputado_en: endUtc,
    duracion_real_segundos: seconds,
    duracion_imputada_segundos: seconds,
    intervalo_redondeo_minutos: 0,
    modo_redondeo: 'hacia_arriba',
    descripcion: 'Ajuste de sesión en Safari',
    imputado_en_odoo: false,
    imputacion_odoo_id: null,
    odoo_id: null,
    odoo_url: null,
    eliminado_en: null,
    creado_en: startUtc,
    actualizado_en: startUtc,
    version: 1,
    ...overrides,
  };
}

function attendance(
  id: string,
  fecha: string,
  startUtc: string,
  endUtc: string | null,
): Attendance {
  return {
    id,
    usuario_id: 'u1',
    jornada_id: `j-${fecha}`,
    fecha,
    zona_horaria: zone,
    inicio_en: startUtc,
    fin_en: endUtc,
    duracion_segundos: endUtc ? (Date.parse(endUtc) - Date.parse(startUtc)) / 1000 : null,
    eliminado_en: null,
    creado_en: startUtc,
    actualizado_en: startUtc,
    version: 1,
  };
}

function defaultSchedule(): { configurations: WeeklyConfiguration[]; days: ScheduleDay[] } {
  return {
    configurations: [
      {
        id: 'cfg1',
        usuario_id: 'u1',
        minutos_semanales: 2400,
        vigente_desde: '2026-01-05',
        creado_en: '2026-01-01T00:00:00Z',
      },
    ],
    days: [1, 2, 3, 4, 5].map((dia_semana) => ({
      configuracion_id: 'cfg1',
      dia_semana,
      minutos_objetivo: 480,
    })),
  };
}

function workspace(
  overrides: Partial<{
    projects: Project[];
    tasks: Task[];
    entries: TimeEntry[];
    fichajes: Attendance[];
    absences: CalendarAbsence[];
    jornadas: Workday[];
    configurations: WeeklyConfiguration[];
    days: ScheduleDay[];
    preferencias: WorkspaceData['profile']['preferencias'];
    serverTime: string;
  }> = {},
): WorkspaceData {
  const schedule = defaultSchedule();
  return {
    profile: {
      id: 'u1',
      nombre: 'Ana',
      zona_horaria: zone,
      intervalo_redondeo_minutos: 0,
      modo_redondeo: 'hacia_arriba',
      onboarding_completado: true,
      preferencias: overrides.preferencias ?? {},
      creado_en: '2026-01-01T00:00:00Z',
      actualizado_en: '2026-01-01T00:00:00Z',
      version: 1,
    },
    projects: overrides.projects ?? [project('p1')],
    tasks: overrides.tasks ?? [task('t1')],
    notes: [],
    entries: overrides.entries ?? [],
    configurations: overrides.configurations ?? schedule.configurations,
    days: overrides.days ?? schedule.days,
    jornadas: overrides.jornadas ?? [],
    fichajes: overrides.fichajes ?? [],
    absences: overrides.absences ?? [],
    breaks: [],
    serverTime: overrides.serverTime ?? fridayNow,
    receivedAt: Date.parse(overrides.serverTime ?? fridayNow),
  };
}

test('topicTokens normalizes accents, stems Spanish/English words and filters generic noise', () => {
  const tokens = topicTokens('Revisión y pruebas de migración de facturas en Safari').map(
    (t) => t.stem,
  );
  assert.ok(tokens.includes('migr'));
  assert.ok(tokens.includes('factur'));
  assert.ok(tokens.includes('safari'));
  assert.ok(!tokens.includes('revision'));
  assert.ok(!tokens.includes('prueb'));
});

test('clean week with >= 90 % imputation and matching descriptions is ready to close', () => {
  const weekdays = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
  const fichajes = weekdays.map((d, i) =>
    attendance(`f${i}`, d, `${d}T08:00:00Z`, `${d}T16:00:00Z`),
  );
  // 7h 12m = 25920 s = exact 90.0 % of 8h (28800 s)
  const entries = weekdays.map((d, i) =>
    entry(`e${i}`, d, `${d}T08:00:00Z`, `${d}T15:12:00Z`, {
      descripcion: 'Arreglo del botón de login en Safari',
    }),
  );
  const review = reviewWeek(workspace({ fichajes, entries }), monday, fridayNow);
  assert.equal(review.readyToClose, true);
  assert.deepEqual(review.alerts, []);
  assert.equal(review.underImputedDays.length, 0);
  assert.equal(review.taskMismatches.length, 0);
  assert.equal(review.dateAnomalies.length, 0);
  assert.equal(review.overlaps.length, 0);
  assert.equal(review.summary.reviewedEntries, 5);
  assert.ok(review.criteria.length >= 3);
});

test('detects archived, deleted, completed-before-entry, project mismatch and topic mismatches', () => {
  const projects = [
    project('p1', { nombre: 'Portal Clientes', cliente: 'ACME' }),
    project('p2', { nombre: 'Legado', cliente: null, archivado_en: '2026-11-20T00:00:00Z' }),
    project('p3', { nombre: 'Facturación', cliente: 'Contabilidad' }),
  ];
  const tasks = [
    task('t1', {
      titulo: 'Corregir login con Google',
      descripcion: 'Inicio de sesión en Safari móvil',
      odoo_id: 'T443212',
    }),
    task('t2', {
      proyecto_id: 'p3',
      titulo: 'Migrar base de datos de facturas',
      descripcion: 'Índices SQL de facturación anual',
      odoo_id: 'T551000',
    }),
    task('t-arch', {
      titulo: 'Tarea archivada',
      archivado_en: '2026-11-30T10:00:00Z',
    }),
    task('t-proj-arch', {
      proyecto_id: 'p2',
      titulo: 'Mantenimiento heredado',
    }),
    task('t-closed-old', {
      titulo: 'Cerrar trimestre anterior',
      estado: 'completada',
      actualizado_en: '2026-12-01T18:00:00Z',
    }),
    task('t-closed-after', {
      titulo: 'Despliegue de autenticación',
      estado: 'completada',
      // Completed AFTER Monday's entry -> must NOT be flagged
      actualizado_en: '2026-12-08T18:00:00Z',
    }),
    task('t-generic', {
      titulo: 'Soporte general',
      descripcion: null,
      odoo_id: null,
    }),
  ];

  const entries = [
    // Missing/deleted task
    entry('e-missing', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z', {
      tarea_id: 't-does-not-exist',
    }),
    // Archived task
    entry('e-arch', '2026-12-07', '2026-12-07T09:00:00Z', '2026-12-07T10:00:00Z', {
      tarea_id: 't-arch',
      descripcion: null,
    }),
    // Archived project
    entry('e-proj-arch', '2026-12-07', '2026-12-07T10:00:00Z', '2026-12-07T11:00:00Z', {
      tarea_id: 't-proj-arch',
      proyecto_id: 'p2',
      descripcion: null,
    }),
    // Entry logged AFTER task was completed
    entry('e-closed-old', '2026-12-07', '2026-12-07T11:00:00Z', '2026-12-07T12:00:00Z', {
      tarea_id: 't-closed-old',
      descripcion: 'Cierre de trimestre',
    }),
    // Entry logged BEFORE task was completed -> OK
    entry('e-closed-ok', '2026-12-07', '2026-12-07T12:00:00Z', '2026-12-07T13:00:00Z', {
      tarea_id: 't-closed-after',
      descripcion: 'Ajuste de autenticación',
    }),
    // Foreign Odoo ID mentioned in description
    entry('e-odoo', '2026-12-08', '2026-12-08T08:00:00Z', '2026-12-08T09:00:00Z', {
      tarea_id: 't1',
      descripcion: 'Script de T551000 para migración',
    }),
    // Description matches another active task much better (t2)
    entry('e-other-task', '2026-12-08', '2026-12-08T09:00:00Z', '2026-12-08T10:00:00Z', {
      tarea_id: 't1',
      descripcion: 'Script de migración de facturas y optimización de índices SQL',
    }),
    // Detailed off-topic description without another matching task
    entry('e-offtopic', '2026-12-08', '2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z', {
      tarea_id: 't1',
      descripcion: 'Preparar nóminas trimestrales y declaraciones fiscales',
    }),
    // Short/generic description on specific task -> must NOT false-positive
    entry('e-generic-desc', '2026-12-08', '2026-12-08T11:00:00Z', '2026-12-08T12:00:00Z', {
      tarea_id: 't1',
      descripcion: 'Revisión PR y pruebas locales',
    }),
    // Detailed description on a catch-all generic task -> must NOT false-positive
    entry('e-catchall', '2026-12-08', '2026-12-08T12:00:00Z', '2026-12-08T13:00:00Z', {
      tarea_id: 't-generic',
      descripcion: 'Configuración de certificados TLS en balanceador',
    }),
    // Project mismatch on entry row
    entry('e-proj-mismatch', '2026-12-08', '2026-12-08T13:00:00Z', '2026-12-08T14:00:00Z', {
      tarea_id: 't1',
      proyecto_id: 'p3',
      descripcion: 'Arreglo login Google',
    }),
  ];

  const review = reviewWeek(
    workspace({ projects, tasks, entries }),
    monday,
    '2026-12-08T17:00:00Z',
  );
  const byId = new Map(review.taskMismatches.map((m) => [m.entry.id, m]));

  assert.deepEqual(byId.get('e-missing')?.reasons, ['tarea_no_disponible']);
  assert.deepEqual(byId.get('e-arch')?.reasons, ['tarea_archivada']);
  assert.deepEqual(byId.get('e-proj-arch')?.reasons, ['proyecto_archivado']);
  assert.deepEqual(byId.get('e-closed-old')?.reasons, ['tarea_completada']);
  assert.equal(byId.get('e-closed-ok'), undefined);

  assert.deepEqual(byId.get('e-odoo')?.reasons, ['referencia_otra_tarea']);
  assert.equal(byId.get('e-odoo')?.suggestedTask?.id, 't2');

  assert.deepEqual(byId.get('e-other-task')?.reasons, ['descripcion_otra_tarea']);
  assert.equal(byId.get('e-other-task')?.suggestedTask?.id, 't2');

  assert.deepEqual(byId.get('e-offtopic')?.reasons, ['posible_desajuste_tema']);
  assert.equal(byId.get('e-generic-desc'), undefined);
  assert.equal(byId.get('e-catchall'), undefined);
  assert.deepEqual(byId.get('e-proj-mismatch')?.reasons, ['proyecto_distinto']);
});

test('detects weekend, holiday, future, out-of-week, anomalous duration, running timer and overlaps', () => {
  const absences: CalendarAbsence[] = [
    {
      id: 'abs1',
      usuario_id: 'u1',
      tipo: 'festivo',
      titulo: 'Inmaculada Concepción',
      inicio: '2026-12-08',
      fin: '2026-12-08',
      fuente: 'nager',
      ambito: 'ES',
      creado_en: '2026-01-01T00:00:00Z',
      actualizado_en: '2026-01-01T00:00:00Z',
      version: 1,
    },
  ];
  // Current time: Wednesday 2026-12-09 14:00 UTC (15:00 CET)
  const wedNow = '2026-12-09T14:00:00Z';

  const entries = [
    // Holiday entry (Tuesday Dec 8)
    entry('e-holiday', '2026-12-08', '2026-12-08T09:00:00Z', '2026-12-08T11:00:00Z'),
    // Weekend + future entry (Saturday Dec 12)
    entry('e-weekend-future', '2026-12-12', '2026-12-12T09:00:00Z', '2026-12-12T11:00:00Z'),
    // Future hour on today (16:00 UTC > 14:00 UTC)
    entry('e-future-today', '2026-12-09', '2026-12-09T15:00:00Z', '2026-12-09T16:00:00Z'),
    // Very short (< 1 min)
    entry('e-short', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T08:00:20Z'),
    // Very long (> 10 h)
    entry('e-long', '2026-12-07', '2026-12-07T08:30:00Z', '2026-12-07T20:00:00Z'),
    // Overlapping with e-long (09:00–10:30 overlaps 08:30–20:00)
    entry('e-overlap', '2026-12-07', '2026-12-07T09:00:00Z', '2026-12-07T10:30:00Z'),
    // Running timer
    entry('e-running', '2026-12-09', '2026-12-09T12:00:00Z', null),
    // Inconsistent date (fecha=2026-12-09, start falls on 2026-12-06 local)
    entry('e-mismatch-date', '2026-12-09', '2026-12-06T10:00:00Z', '2026-12-06T11:00:00Z'),
    // Outside-week typo: created this week, unimputed, fecha in next week
    entry('e-outside-next', '2026-12-18', '2026-12-18T09:00:00Z', '2026-12-18T10:00:00Z', {
      creado_en: '2026-12-09T10:00:00Z',
    }),
    // Outside-week typo: created this week, unimputed, fecha > 7 days earlier (wrong month)
    entry('e-outside-old', '2026-11-09', '2026-11-09T09:00:00Z', '2026-11-09T10:00:00Z', {
      creado_en: '2026-12-09T10:00:00Z',
    }),
    // Normal Monday backfill of last Friday -> must NOT be flagged
    entry('e-backfill-ok', '2026-12-04', '2026-12-04T09:00:00Z', '2026-12-04T11:00:00Z', {
      creado_en: '2026-12-07T08:15:00Z',
    }),
  ];

  const review = reviewWeek(workspace({ absences, entries }), monday, wedNow);
  const byId = new Map(review.dateAnomalies.map((a) => [a.entry.id, a]));

  assert.ok(byId.get('e-holiday')?.reasons.includes('festivo_o_vacaciones'));
  assert.ok(byId.get('e-weekend-future')?.reasons.includes('fin_de_semana'));
  assert.ok(byId.get('e-weekend-future')?.reasons.includes('fecha_futura'));
  assert.ok(byId.get('e-future-today')?.reasons.includes('fecha_futura'));
  assert.equal(byId.get('e-short')?.durationKind, 'muy_corta');
  assert.equal(byId.get('e-long')?.durationKind, 'muy_larga');
  assert.ok(byId.get('e-running')?.reasons.includes('en_curso'));
  assert.ok(byId.get('e-mismatch-date')?.reasons.includes('fuera_de_la_semana'));

  assert.equal(byId.get('e-outside-next')?.outsideWeek, true);
  assert.ok(byId.get('e-outside-next')?.reasons.includes('fuera_de_la_semana'));
  assert.ok(byId.get('e-outside-next')?.reasons.includes('fecha_futura'));
  assert.equal(byId.get('e-outside-old')?.outsideWeek, true);
  assert.ok(byId.get('e-outside-old')?.reasons.includes('fuera_de_la_semana'));
  assert.equal(byId.get('e-backfill-ok'), undefined);

  assert.equal(review.overlaps.length, 1);
  assert.equal(review.overlaps[0]!.overlapSeconds, 5400);
});

test('does not flag weekend entry when Saturday has a scheduled workday target', () => {
  const days: ScheduleDay[] = [1, 2, 3, 4, 5, 6].map((dia_semana) => ({
    configuracion_id: 'cfg1',
    dia_semana,
    minutos_objetivo: dia_semana === 6 ? 240 : 480,
  }));
  const entries = [entry('e-sat', '2026-12-12', '2026-12-12T08:00:00Z', '2026-12-12T12:00:00Z')];
  const review = reviewWeek(workspace({ days, entries }), monday, '2026-12-12T15:00:00Z');
  assert.equal(
    review.dateAnomalies.some((a) => a.reasons.includes('fin_de_semana')),
    false,
  );
});

test('flags workdays below 90 % against fichaje or target, respecting absences and future days', () => {
  const absences: CalendarAbsence[] = [
    {
      id: 'hol',
      usuario_id: 'u1',
      tipo: 'festivo',
      titulo: 'Festivo martes',
      inicio: '2026-12-08',
      fin: '2026-12-08',
      fuente: 'manual',
      ambito: null,
      creado_en: '2026-01-01T00:00:00Z',
      actualizado_en: '2026-01-01T00:00:00Z',
      version: 1,
    },
    {
      id: 'pers',
      usuario_id: 'u1',
      tipo: 'asuntos_propios',
      titulo: 'Médico',
      inicio: '2026-12-10',
      fin: '2026-12-10',
      minutos: 120, // reduces 8h target -> 6h
      fuente: 'manual',
      ambito: null,
      creado_en: '2026-01-01T00:00:00Z',
      actualizado_en: '2026-01-01T00:00:00Z',
      version: 1,
    },
  ];
  // Thursday evening: Friday Dec 11 is future -> must NOT be flagged
  const thuNow = '2026-12-10T18:00:00Z';

  // Monday Dec 7: 8h clocked, 6h imputed (75 % < 90 %) -> flagged against fichaje
  // Tuesday Dec 8: holiday -> skipped
  // Wednesday Dec 9: no fichaje, 8h target, 0h imputed (0 % < 90 %) -> flagged against objetivo
  // Thursday Dec 10: no fichaje, 6h net target (8h - 2h personal), 5h 30m imputed (91.7 % >= 90 %) -> OK
  // Friday Dec 11: future -> skipped
  const fichajes = [
    attendance('f-mon', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T16:00:00Z'),
  ];
  const entries = [
    entry('e-mon', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T14:00:00Z'),
    entry('e-thu', '2026-12-10', '2026-12-10T08:00:00Z', '2026-12-10T13:30:00Z'),
  ];

  const review = reviewWeek(workspace({ absences, fichajes, entries }), monday, thuNow);
  assert.deepEqual(
    review.underImputedDays.map((d) => ({
      date: d.date,
      ref: d.reference,
      pct: Math.round(d.percent),
    })),
    [
      { date: '2026-12-07', ref: 'fichaje', pct: 75 },
      { date: '2026-12-09', ref: 'objetivo', pct: 0 },
    ],
  );
  // Two under-imputed days must be grouped into ONE single alert
  const underAlerts = review.alerts.filter((alert) => alert.includes('por debajo del 90 %'));
  assert.equal(underAlerts.length, 1);
  assert.match(underAlerts[0]!, /^2 días laborables/);
});

test('groups repeated warnings of the same kind into one alert each', () => {
  const tasks = [
    task('t-arch-1', { titulo: 'Archivada A', archivado_en: '2026-11-01T00:00:00Z' }),
    task('t-arch-2', { titulo: 'Archivada B', archivado_en: '2026-11-01T00:00:00Z' }),
  ];
  const entries = [
    // 3 entries on archived tasks, 2 on weekend, 2 with bad duration (1 short + 1 long)
    entry('e1', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T08:00:15Z', {
      tarea_id: 't-arch-1',
    }),
    entry('e2', '2026-12-12', '2026-12-12T08:00:00Z', '2026-12-12T19:00:00Z', {
      tarea_id: 't-arch-1',
    }),
    entry('e3', '2026-12-13', '2026-12-13T09:00:00Z', '2026-12-13T10:00:00Z', {
      tarea_id: 't-arch-2',
    }),
  ];

  const review = reviewWeek(workspace({ tasks, entries }), monday, '2026-12-13T18:00:00Z');
  assert.equal(
    review.alerts.filter((a) => a.includes('archivados')).length,
    1,
    'archived task warnings grouped into one',
  );
  assert.equal(
    review.alerts.filter((a) => a.includes('fin de semana')).length,
    1,
    'weekend warnings grouped into one',
  );
  assert.equal(
    review.alerts.filter((a) => a.includes('duración anómala')).length,
    1,
    'duration warnings grouped into one',
  );
  assert.equal(
    review.alerts.filter((a) => a.includes('por debajo del 90 %')).length,
    1,
    'under-imputed days grouped into one',
  );
});

test('MCP tool revisar_semana is read-only and returns the weekly review report', async (t) => {
  const serverNow = '2026-12-11T17:00:00Z';
  const rows: Record<string, unknown> = {
    perfiles: [{ id: 'u1', nombre: 'Ana', zona_horaria: zone, preferencias: {} }],
    proyectos: [project('p1')],
    tareas: [task('t1'), task('t2', { titulo: 'Antigua', archivado_en: '2026-11-01T00:00:00Z' })],
    partes_detalle: [
      entry('e1', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T12:00:00Z', {
        tarea_id: 't2',
      }),
    ],
    configuraciones_semanales: defaultSchedule().configurations,
    dias_configuracion_semanal: defaultSchedule().days,
    jornadas: [],
    fichajes_detalle: [
      attendance('f1', '2026-12-07', '2026-12-07T08:00:00Z', '2026-12-07T16:00:00Z'),
    ],
    ausencias: [],
    descansos: [],
    chambapp_copia_estado: { generacion: 'test' },
    chambapp_operar: { hora_servidor: serverNow },
  };
  const writeActions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const endpoint = new URL(url).pathname.split('/').at(-1)!;
    if (init?.method === 'POST' && init.body) {
      const parsed = JSON.parse(String(init.body)) as { p_accion?: string };
      if (parsed.p_accion && parsed.p_accion !== 'consultar_cronometro') {
        writeActions.push(parsed.p_accion);
      }
    }
    return Response.json(rows[endpoint] ?? []);
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  const server = createServer();
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);

  const { tools } = await client.listTools();
  const meta = tools.find((item) => item.name === 'revisar_semana');
  assert.ok(meta, 'revisar_semana is registered');
  assert.equal(meta.annotations?.readOnlyHint, true);
  assert.equal(meta.annotations?.destructiveHint, false);

  const result = await client.callTool({ name: 'revisar_semana', arguments: {} });
  const text = (result.content as { text: string }[])[0]!.text;
  assert.ok(!result.isError, text);
  const report = JSON.parse(text);

  assert.equal(report.lunes, '2026-12-07');
  assert.equal(report.domingo, '2026-12-13');
  assert.equal(report.lista_para_cerrar, false);
  assert.equal(report.desajustes_tarea.length, 1);
  assert.deepEqual(report.desajustes_tarea[0].motivos, ['tarea_archivada']);
  assert.equal(report.dias_bajo_umbral.length, 5);
  assert.ok(Array.isArray(report.criterios) && report.criterios.length >= 3);
  assert.deepEqual(writeActions, [], 'revisar_semana must never write or mutate data');
});

test('entries without task are flagged with a suggested task, and the week is not ready', () => {
  const weekdays = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
  const fichajes = weekdays.map((d, i) =>
    attendance(`f${i}`, d, `${d}T08:00:00Z`, `${d}T16:00:00Z`),
  );
  const entries = weekdays.map((d, i) =>
    entry(`e${i}`, d, `${d}T08:00:00Z`, `${d}T15:12:00Z`, {
      descripcion: 'Arreglo del botón de login en Safari',
    }),
  );
  entries.push(
    entry('loose', '2026-12-09', '2026-12-09T15:12:00Z', '2026-12-09T15:40:00Z', {
      tarea_id: null,
      proyecto_id: null,
      descripcion: 'Login de Google en Safari móvil',
    }),
  );
  const review = reviewWeek(workspace({ fichajes, entries }), monday, fridayNow);
  const loose = review.taskMismatches.find((item) => item.entry.id === 'loose');
  assert.deepEqual(loose?.reasons, ['sin_tarea']);
  assert.equal(loose?.suggestedTask?.id, 't1');
  assert.ok(review.alerts.some((alert) => alert.includes('1 parte sin tarea')));
  assert.equal(review.readyToClose, false);
});
