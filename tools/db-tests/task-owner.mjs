import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

/** Task owner and Odoo assignees; entries ending in the future; a timer ends them. */
export async function verifyTaskOwnerAndFutureEntries({ admin, client, rpc, expectError, ok }) {
  const user = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [user]);
  const c = await client(user);
  const project = await rpc(c, 'crear_proyecto', { nombre: 'Owner' });

  // Assignees are cleaned (spaces, empty names, repeats) and keep Odoo's order.
  const task = await rpc(c, 'crear_tarea', {
    proyecto_id: project.id,
    titulo: 'Task of someone else',
    responsable: '  Ana   García ',
    asignados: ['Ana García', ' Luis ', '', 'Ana García'],
  });
  assert.equal(task.responsable, 'Ana García');
  assert.deepEqual(task.asignados, ['Ana García', 'Luis']);
  const mine = await rpc(c, 'crear_tarea', { proyecto_id: project.id, titulo: 'Mine' });
  assert.equal(mine.responsable, null);
  assert.deepEqual(mine.asignados, []);

  // Editing only the owner still checks the version; other fields are untouched.
  const edited = await rpc(c, 'editar_tarea', {
    id: task.id,
    version: task.version,
    responsable: null,
  });
  assert.equal(edited.responsable, null);
  assert.deepEqual(edited.asignados, ['Ana García', 'Luis']);
  assert.equal(edited.titulo, task.titulo);
  assert.ok(edited.version > task.version);
  await expectError(
    () => rpc(c, 'editar_tarea', { id: task.id, version: task.version, responsable: 'X' }),
    /CONFLICTO_VERSION/,
  );
  await expectError(
    () => rpc(c, 'editar_tarea', { id: task.id, version: edited.version, asignados: 'Ana' }),
    /ASIGNADOS_INVALIDOS/,
  );
  await expectError(
    () => rpc(c, 'editar_tarea', { id: task.id, version: edited.version, responsable: 3 }),
    /RESPONSABLE_INVALIDO/,
  );
  await expectError(
    () =>
      rpc(c, 'editar_tarea', {
        id: task.id,
        version: edited.version,
        asignados: Array.from({ length: 21 }, (_, index) => `P${index}`),
      }),
    /ASIGNADOS_INVALIDOS/,
  );
  await expectError(
    () => c.query('update public.tareas set responsable = $1 where id = $2', ['x', task.id]),
    /permission denied/,
  );
  ok('tasks keep an owner (null: the user) and Odoo assignees, validated and versioned');

  // An entry may end in the future, never start in it.
  const now = Date.now();
  const iso = (offsetMinutes) => new Date(now + offsetMinutes * 60_000).toISOString();
  const meeting = await rpc(c, 'crear_parte', {
    tarea_id: task.id,
    inicio_en: iso(-30),
    fin_en: iso(60),
  });
  assert.equal(meeting.fin_en !== null, true);
  await expectError(
    () => rpc(c, 'crear_parte', { tarea_id: task.id, inicio_en: iso(70), fin_en: iso(90) }),
    /INTERVALO_REAL_FUTURO/,
  );
  // Starting a timer ends the entry typed in advance at the timer's start.
  const started = await rpc(c, 'iniciar', { operacion_id: randomUUID(), tarea_id: mine.id });
  assert.equal(started.ok, true);
  const trimmed = (
    await c.query('select fin_en from public.partes_horas where id = $1', [meeting.id])
  ).rows[0].fin_en;
  assert.ok(trimmed.getTime() <= Date.parse(started.parte.inicio_en));
  assert.ok(trimmed.getTime() > Date.parse(meeting.inicio_en));
  // A running timer can be moved to start later or stopped by editing it (the client
  // plans this when another entry or a break lands on it).
  const moved = await rpc(c, 'editar_parte', {
    id: started.parte.id,
    version: started.parte.version,
    inicio_en: iso(1),
  }).catch((error) => error);
  assert.match(String(moved.message ?? ''), /INTERVALO_REAL_FUTURO/);
  const stopped = await rpc(c, 'editar_parte', {
    id: started.parte.id,
    version: started.parte.version,
    fin_en: iso(0.1),
  });
  assert.notEqual(stopped.fin_en, null);
  ok('entries may end in the future and a new timer ends them where it starts');
}
