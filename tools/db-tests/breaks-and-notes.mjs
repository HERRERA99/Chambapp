import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

/** Plan 14: breaks, personal-matter hours and temporary task notes. */
export async function verifyBreaksAndNotes({ ca, cb, anonymous, noSession, rpc, expectError, ok }) {
  const breaks = async (client, action, data = {}) =>
    (await client.query('select public.chambapp_descansos($1,$2) r', [action, data])).rows[0].r;
  const notes = async (client, action, data = {}) =>
    (await client.query('select public.chambapp_notas_tarea($1,$2) r', [action, data])).rows[0].r;
  const calendar = async (client, action, data = {}) =>
    (await client.query('select public.chambapp_calendario($1,$2) r', [action, data])).rows[0].r;

  // Breaks: owner-only, idempotent by id, versioned, never overlapping.
  const lunch = {
    id: randomUUID(),
    inicio_en: '2026-03-02T12:00:00Z',
    fin_en: '2026-03-02T13:00:00Z',
    nota: ' Comida ',
  };
  let pause = await breaks(ca, 'guardar_descanso', lunch);
  assert.equal(pause.nota, 'Comida');
  assert.equal(pause.version, 1);
  assert.equal((await breaks(ca, 'guardar_descanso', lunch)).id, pause.id);
  await expectError(
    () => breaks(ca, 'guardar_descanso', { ...lunch, fin_en: '2026-03-02T14:00:00Z' }),
    /OPERACION_ID_REUTILIZADO|DESCANSOS_SOLAPADOS/,
  );
  await expectError(
    () =>
      breaks(ca, 'guardar_descanso', {
        id: randomUUID(),
        inicio_en: '2026-03-02T12:30:00Z',
        fin_en: '2026-03-02T12:45:00Z',
      }),
    /DESCANSOS_SOLAPADOS/,
  );
  await expectError(
    () =>
      breaks(ca, 'guardar_descanso', {
        id: randomUUID(),
        inicio_en: '2026-03-02T15:00:00Z',
        fin_en: '2026-03-02T14:00:00Z',
      }),
    /FECHA_INICIO_INVALIDA/,
  );
  await expectError(
    () =>
      breaks(ca, 'guardar_descanso', {
        id: randomUUID(),
        inicio_en: '2026-03-02T00:00:00Z',
        fin_en: '2026-03-03T01:00:00Z',
      }),
    /DESCANSO_DEMASIADO_LARGO/,
  );
  // Touching breaks are fine ([) ranges).
  await breaks(ca, 'guardar_descanso', {
    id: randomUUID(),
    inicio_en: '2026-03-02T13:00:00Z',
    fin_en: '2026-03-02T13:10:00Z',
  });
  pause = await breaks(ca, 'guardar_descanso', {
    ...lunch,
    version: pause.version,
    inicio_en: '2026-03-02T11:30:00Z',
    fin_en: '2026-03-02T12:30:00Z',
  });
  assert.equal(pause.version, 2);
  await expectError(
    () => breaks(ca, 'guardar_descanso', { ...lunch, version: 1 }),
    /CONFLICTO_VERSION/,
  );
  assert.equal((await cb.query('select * from public.descansos')).rows.length, 0);
  await expectError(
    () => breaks(cb, 'eliminar_descanso', { id: pause.id, version: pause.version }),
    /CONFLICTO_VERSION/,
  );
  await expectError(() => breaks(anonymous, 'guardar_descanso', lunch), /permission denied/);
  await expectError(() => breaks(noSession, 'guardar_descanso', lunch), /SESION_REQUERIDA/);
  await expectError(
    () =>
      ca.query(
        `insert into public.descansos(inicio_en,fin_en) values(now(), now() + interval '1 hour')`,
      ),
    /permission denied/,
  );
  await breaks(ca, 'eliminar_descanso', { id: pause.id, version: pause.version });
  assert.equal((await ca.query('select count(*)::int n from public.descansos')).rows[0].n, 1);
  ok('breaks are owner-only, idempotent, versioned and never overlap');

  // Personal-matter hours: one day with minutes, subtracted from that day's target.
  const personal = {
    id: randomUUID(),
    titulo: 'Médico',
    tipo: 'asuntos_propios',
    inicio: '2026-08-04',
    fin: '2026-08-04',
    minutos: 150,
  };
  const saved = await calendar(ca, 'guardar_ausencia', personal);
  assert.equal(saved.minutos, 150);
  assert.equal((await calendar(ca, 'guardar_ausencia', personal)).id, saved.id);
  await expectError(
    () => calendar(ca, 'guardar_ausencia', { ...personal, id: randomUUID(), minutos: 0 }),
    /check constraint/,
  );
  await expectError(
    () => calendar(ca, 'guardar_ausencia', { ...personal, id: randomUUID(), fin: '2026-08-05' }),
    /check constraint/,
  );
  const { minutos: _minutes, ...withoutMinutes } = personal;
  await expectError(
    () => calendar(ca, 'guardar_ausencia', { ...withoutMinutes, id: randomUUID() }),
    /MINUTOS_REQUERIDOS/,
  );
  const holiday = await calendar(ca, 'guardar_ausencia', {
    id: randomUUID(),
    titulo: 'Festivo',
    tipo: 'festivo',
    inicio: '2026-08-05',
    fin: '2026-08-05',
    minutos: 60,
  });
  assert.equal(holiday.minutos, null);
  // Weekly schedule of verifyCalendar (40 h, Monday to Friday, from 2026-07-06).
  await rpc(ca, 'generar_semana', { lunes: '2026-08-03' });
  const days = (
    await ca.query(
      `select fecha::text, minutos_objetivo from public.resumen_jornadas
       where fecha between '2026-08-03' and '2026-08-05' order by fecha`,
    )
  ).rows;
  assert.deepEqual(days, [
    { fecha: '2026-08-03', minutos_objetivo: 480 },
    { fecha: '2026-08-04', minutos_objetivo: 480 - 150 },
    { fecha: '2026-08-05', minutos_objetivo: 0 },
  ]);
  await calendar(ca, 'eliminar_ausencia', { id: saved.id, version: saved.version });
  await calendar(ca, 'eliminar_ausencia', { id: holiday.id, version: holiday.version });
  ok('personal-matter hours are one day with minutes and lower that day target');

  // Temporary task notes: plain text on the task, versioned like the task.
  const project = await rpc(ca, 'crear_proyecto', { nombre: 'Notas temporales' });
  const task = await rpc(ca, 'crear_tarea', { proyecto_id: project.id, titulo: 'Con notas' });
  assert.deepEqual(task.notas_temporales, []);
  const list = [
    { id: 'n1', texto: 'Rama feat/x', creado_en: '2026-03-02T10:00:00Z' },
    { id: 'n2', texto: 'Hecho', creado_en: '2026-03-02T11:00:00Z', hecha: true },
  ];
  const updated = await notes(ca, 'guardar_notas_tarea', {
    id: task.id,
    version: task.version,
    notas: list,
  });
  assert.deepEqual(updated.notas_temporales, list);
  assert.equal(updated.version, task.version + 1);
  await expectError(
    () => notes(ca, 'guardar_notas_tarea', { id: task.id, version: task.version, notas: [] }),
    /CONFLICTO_VERSION/,
  );
  await expectError(
    () => notes(cb, 'guardar_notas_tarea', { id: task.id, version: updated.version, notas: [] }),
    /TAREA_NO_DISPONIBLE/,
  );
  for (const bad of [
    [{ id: 'x', texto: '', creado_en: 'now' }],
    [{ id: 'x', texto: 'a'.repeat(4001), creado_en: 'now' }],
    [{ id: 'x', texto: 'ok', creado_en: 'now', hecha: 'sí' }],
    'texto',
  ])
    await expectError(
      () => notes(ca, 'guardar_notas_tarea', { id: task.id, version: updated.version, notas: bad }),
      /DATOS_INVALIDOS/,
    );
  await expectError(
    () => notes(anonymous, 'guardar_notas_tarea', { id: task.id, version: 1, notas: [] }),
    /permission denied/,
  );
  ok('temporary task notes are owner-only, validated and versioned with the task');
}
