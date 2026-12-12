import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Entries without task: registered with a description, never imputed until a task is assigned.
export async function verifyEntriesWithoutTask({ admin, ca, cb, rpc, expectError, ok }) {
  const imp = async (connection, action, data = {}) =>
    (await connection.query('select public.chambapp_imputaciones($1,$2) r', [action, data])).rows[0]
      .r;
  const project = await rpc(ca, 'crear_proyecto', { nombre: 'Sin tarea todavía' });
  const task = await rpc(ca, 'crear_tarea', { proyecto_id: project.id, titulo: 'Llega después' });

  await expectError(
    () =>
      rpc(ca, 'crear_parte', {
        inicio_en: '2026-09-08T07:00:00Z',
        fin_en: '2026-09-08T07:30:00Z',
      }),
    /partes_sin_tarea_descripcion/,
  );
  await expectError(
    () =>
      rpc(ca, 'crear_parte', {
        inicio_en: '2026-09-08T07:00:00Z',
        fin_en: '2026-09-08T07:30:00Z',
        descripcion: '   ',
      }),
    /partes_sin_tarea_descripcion/,
  );
  let loose = await rpc(ca, 'crear_parte', {
    inicio_en: '2026-09-08T07:00:00Z',
    fin_en: '2026-09-08T07:30:00Z',
    descripcion: 'Reunión de arranque',
  });
  assert.equal(loose.tarea_id, null);
  const detail = (
    await ca.query(
      'select tarea_id, proyecto_id, odoo_id, duracion_real_segundos from public.partes_detalle where id=$1',
      [loose.id],
    )
  ).rows[0];
  assert.deepEqual(
    [detail.tarea_id, detail.proyecto_id, detail.odoo_id, Number(detail.duracion_real_segundos)],
    [null, null, null, 1800],
  );
  const day = (
    await ca.query('select segundos_reales from public.resumen_jornadas where jornada_id=$1', [
      loose.jornada_id,
    ])
  ).rows[0];
  assert.equal(Number(day.segundos_reales), 1800);
  assert.equal(
    (await cb.query('select * from public.partes_detalle where id=$1', [loose.id])).rows.length,
    0,
  );
  ok('an entry without task needs a description, has no project and counts in the day totals');

  await expectError(
    () => imp(ca, 'imputar_partes', { partes: [{ id: loose.id, version: loose.version }] }),
    /PARTE_SIN_TAREA/,
  );
  await expectError(
    () => rpc(ca, 'editar_parte', { id: loose.id, version: loose.version, imputado_en_odoo: true }),
    /PARTE_SIN_TAREA/,
  );
  await expectError(
    () =>
      rpc(ca, 'crear_parte', {
        inicio_en: '2026-09-08T08:00:00Z',
        fin_en: '2026-09-08T08:30:00Z',
        descripcion: 'Marcado sin tarea',
        imputado_en_odoo: true,
      }),
    /PARTE_SIN_TAREA/,
  );
  await expectError(
    () => rpc(ca, 'editar_parte', { id: loose.id, version: loose.version, descripcion: null }),
    /partes_sin_tarea_descripcion/,
  );
  ok('entries without task cannot be imputed (grouped or legacy mark) nor lose their description');

  loose = await rpc(ca, 'editar_parte', {
    id: loose.id,
    version: loose.version,
    tarea_id: task.id,
  });
  assert.equal(loose.tarea_id, task.id);
  const imputed = await imp(ca, 'imputar_partes', {
    partes: [{ id: loose.id, version: loose.version }],
  });
  assert.equal(imputed.tarea_id, task.id);
  loose = { ...loose, version: imputed.partes[0].version };
  await expectError(
    () => rpc(ca, 'editar_parte', { id: loose.id, version: loose.version, tarea_id: null }),
    /PARTE_SIN_TAREA/,
  );
  await expectError(
    () =>
      admin.query(
        'update public.partes_horas set tarea_id = null, imputacion_odoo_id = imputacion_odoo_id where id=$1',
        [loose.id],
      ),
    /PARTE_SIN_TAREA|partes_horas_imputado_con_tarea/,
  );
  const undone = await imp(ca, 'deshacer_imputacion', { id: imputed.id });
  loose = { ...loose, version: undone.partes[0].version };
  loose = await rpc(ca, 'editar_parte', { id: loose.id, version: loose.version, tarea_id: null });
  assert.equal(loose.tarea_id, null);
  ok('assigning a task later allows imputing; an imputed entry keeps its task');

  const archived = await rpc(ca, 'crear_tarea', { proyecto_id: project.id, titulo: 'Archivada' });
  await rpc(ca, 'editar_tarea', { id: archived.id, version: archived.version, archivado: true });
  await expectError(
    () => rpc(ca, 'editar_parte', { id: loose.id, version: loose.version, tarea_id: archived.id }),
    /TAREA_NO_DISPONIBLE/,
  );
  ok('an entry without task cannot be assigned to an archived task');

  const started = await rpc(ca, 'iniciar', {
    operacion_id: randomUUID(),
    descripcion: 'Cronómetro sin tarea',
  });
  assert.equal(started.ok, true);
  assert.equal(started.parte.tarea_id, null);
  const stopped = await rpc(ca, 'detener', {
    operacion_id: randomUUID(),
    parte_id: started.parte.id,
  });
  assert.equal(stopped.ok, true);
  assert.ok(stopped.parte.fin_en);
  await expectError(
    () => rpc(ca, 'iniciar', { operacion_id: randomUUID() }),
    /partes_sin_tarea_descripcion/,
  );
  await rpc(ca, 'eliminar_parte', { id: stopped.parte.id, version: stopped.parte.version });
  ok('the timer starts without task when it has a description');
}
