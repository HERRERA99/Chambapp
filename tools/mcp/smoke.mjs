// Smoke test of the MCP server against a running Chambapp local (Docker) installation.
//   CHAMBAPP_URL=http://127.0.0.1:47899 node tools/mcp/smoke.mjs          (stdio server)
//   CHAMBAPP_URL=http://127.0.0.1:47899 node tools/mcp/smoke.mjs --http   (its /mcp container)
// It creates and deletes data, so it refuses the default port of a real installation.
// Start a throwaway one first, e.g.:
//   CHAMBAPP_PORT=47899 CHAMBAPP_VOLUME=chambapp-mcp-test \
//     docker compose -p chambapp-mcp -f docker/docker-compose.yml up -d
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = process.env.CHAMBAPP_URL;
if (!url || new URL(url).port === '47800' || !new URL(url).port) {
  console.error('Indica CHAMBAPP_URL de una instalación de prueba (no la del puerto 47800).');
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const client = new Client({ name: 'chambapp-mcp-smoke', version: '1.0.0' });
const http = process.argv.includes('--http');
await client.connect(
  http
    ? new StreamableHTTPClientTransport(new URL('/mcp', url))
    : new StdioClientTransport({
        command: process.execPath,
        args: ['--experimental-strip-types', '--no-warnings', join(here, 'server.ts')],
        env: { ...process.env, CHAMBAPP_URL: url },
        stderr: 'inherit',
      }),
);
console.log(http ? `HTTP: ${new URL('/mcp', url)}` : 'stdio');

let count = 0;
const ok = (label) => console.log(`OK ${++count}: ${label}`);

async function call(name, args = {}, { fails = false } = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  if (fails) {
    assert.equal(result.isError, true, `${name} debía fallar y devolvió: ${text}`);
    return text;
  }
  assert.ok(!result.isError, `${name}: ${text}`);
  return JSON.parse(text);
}

const { tools } = await client.listTools();
assert.ok(tools.length >= 30, 'lista de herramientas');
assert.ok(!tools.some((tool) => /credencial|boveda|contrasen/.test(tool.name)), 'sin bóveda');
ok(`${tools.length} herramientas`);

const stamp = Date.now().toString(36);
const today = (await call('estado_actual')).hoy.fecha;
ok('estado_actual');

// Work week so the day has a target.
const monday = (await call('resumen_semana')).lunes;
await call('configurar_jornada_semanal', { vigente_desde: monday, horas_semanales: 40 }).catch(
  () => null,
);
ok('configurar_jornada_semanal');

const project = await call('crear_proyecto', { nombre: `MCP ${stamp}`, cliente: 'Pruebas' });
const task = await call('crear_tarea', { proyecto: project.nombre, titulo: `Tarea ${stamp}` });
const other = await call('crear_tarea', { proyecto: project.id, titulo: `Otra ${stamp}` });
ok('crear_proyecto y crear_tarea (por nombre y por id)');

const listed = await call('listar_tareas', { proyecto: project.nombre });
assert.equal(listed.length, 2);
ok('listar_tareas');

// Yesterday keeps the test independent of the current time.
const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000)
  .toISOString()
  .slice(0, 10);
await call('crear_fichaje', { fecha: yesterday, entrada: '08:00', salida: '16:00' });
const long = await call('crear_parte', {
  tarea: task.id,
  fecha: yesterday,
  inicio: '09:00',
  fin: '12:00',
  descripcion: 'largo',
});
assert.equal(long.guardado, true);
ok('crear_fichaje y crear_parte');

// A shorter entry in the middle splits the longer one: needs confirmation first.
const preview = await call('crear_parte', {
  tarea: other.id,
  fecha: yesterday,
  inicio: '10:00',
  fin: '10:30',
});
assert.equal(preview.guardado, false);
assert.match(preview.cambios.join(' '), /dividirá/);
const split = await call('crear_parte', {
  tarea: other.id,
  fecha: yesterday,
  inicio: '10:00',
  fin: '10:30',
  confirmar: true,
});
assert.equal(split.guardado, true);
let parts = (
  await call('listar_partes', { desde: yesterday, hasta: yesterday, proyecto: project.id })
).partes;
assert.equal(parts.length, 3);
ok('solape: vista previa, confirmación y división');

// A break wins over the entries it touches.
const pause = await call('crear_descanso', {
  fecha: yesterday,
  inicio: '11:00',
  fin: '11:30',
  confirmar: true,
});
assert.equal(pause.guardado, true);
const dayView = await call('resumen_dia', { fecha: yesterday });
assert.equal(dayView.descansos.length, 1);
assert.equal(dayView.fichado, '8 h 00 min');
assert.equal(dayView.tareas.length, 2);
ok(`resumen_dia (${dayView.imputado} imputado, ${dayView.porcentaje_imputado})`);

parts = (await call('listar_partes', { desde: yesterday, hasta: yesterday, proyecto: project.id }))
  .partes;
const ids = parts.filter((part) => part.tarea_id === task.id).map((part) => part.id);
await call('marcar_imputado_odoo', { parte_ids: ids });
parts = (await call('listar_partes', { desde: yesterday, hasta: yesterday, odoo: 'imputado' }))
  .partes;
assert.equal(parts.length, ids.length);
await call('deshacer_imputacion_odoo', { parte_id: ids[0] });
ok('marcar_imputado_odoo y deshacer_imputacion_odoo');

await call('editar_parte', { parte_id: ids[0], descripcion: 'editado' });
await call('eliminar_parte', { parte_id: ids[0] });
ok('editar_parte y eliminar_parte');

// An entry without task: registered first, assigned later, never marked in Odoo before.
await call('crear_parte', { fecha: yesterday, inicio: '17:00', fin: '17:30' }, { fails: true });
const loose = await call('crear_parte', {
  fecha: yesterday,
  inicio: '17:00',
  fin: '17:30',
  descripcion: `Sin tarea ${stamp}`,
});
assert.equal(loose.sin_tarea, true);
const looseParts = (await call('buscar_partes', { sin_tarea: true, fecha: yesterday })).partes;
assert.equal(looseParts.length, 1);
await call('marcar_imputado_odoo', { parte_ids: [looseParts[0].id] }, { fails: true });
const assigned = await call('asignar_tarea', { tarea: task.id, parte_ids: [looseParts[0].id] });
assert.equal(assigned.asignados, 1);
assert.equal((await call('buscar_partes', { sin_tarea: true, fecha: yesterday })).partes.length, 0);
ok('partes sin tarea: crear_parte, buscar_partes y asignar_tarea');

// Timer.
const running = await call('iniciar_cronometro', { tarea: other.titulo });
assert.equal(running.iniciado, true);
assert.equal((await call('estado_actual')).cronometro.tarea, other.titulo);
await call('iniciar_cronometro', { tarea: task.id }, { fails: true });
const stopped = await call('detener_cronometro');
assert.equal(stopped.detenido, true);
ok('iniciar_cronometro y detener_cronometro');

// Temporary notes.
let detail = await call('nota_temporal', { tarea: task.id, accion: 'anadir', texto: 'revisar' });
const noteId = detail.notas_temporales[0].id;
detail = await call('nota_temporal', { tarea: task.id, accion: 'marcar_hecha', nota_id: noteId });
assert.equal(detail.notas_temporales[0].hecha, true);
await call('nota_temporal', { tarea: task.id, accion: 'borrar', nota_id: noteId });
ok('nota_temporal');

// Calendar.
const personal = await call('guardar_ausencia', {
  tipo: 'asuntos_propios',
  titulo: 'Médico',
  inicio: yesterday,
  horas: 1.5,
});
assert.ok(
  (await call('listar_calendario', { anio: Number(yesterday.slice(0, 4)) })).ausencias.length,
);
await call('eliminar_ausencia', { ausencia_id: personal.id });
ok('guardar_ausencia y eliminar_ausencia');

await call('editar_tarea', { tarea: task.id, estado: 'completada', odoo_id: 't123' });
await call('editar_proyecto', { proyecto: project.id, archivado: true });
await call('editar_proyecto', { proyecto: project.id, archivado: false });
ok('editar_tarea y editar_proyecto');

// High-level tools (read only).
const squared = await call('cuadrar_dia', { fecha: yesterday });
assert.equal(squared.fecha, yesterday);
assert.ok(Array.isArray(squared.huecos));
const reviewed = await call('revisar_semana', { fecha: yesterday });
assert.equal(typeof reviewed.lista_para_cerrar, 'boolean');
assert.ok(Array.isArray(reviewed.avisos));
const sending = await call('preparar_envio_semana', { fecha: yesterday });
assert.ok(Array.isArray(sending.dias) && Array.isArray(sending.tareas_sin_tarea_odoo));
const standup = await call('resumen_para_standup');
assert.equal(typeof standup.texto, 'string');
ok('cuadrar_dia, revisar_semana, preparar_envio_semana y resumen_para_standup');

// Clean up.
for (const item of dayView.descansos) await call('eliminar_descanso', { descanso_id: item.id });
for (const record of await call('listar_fichajes', { desde: yesterday, hasta: yesterday }))
  await call('eliminar_fichaje', { fichaje_id: record.id });
await call('eliminar_tarea', { tarea: other.id });
await call('eliminar_proyecto', { proyecto: project.id });
ok('eliminar_* (limpieza)');

await call('ver_ajustes');
await call('listar_proyectos');
ok('ver_ajustes y listar_proyectos');

await client.close();
console.log('Todo correcto.');
