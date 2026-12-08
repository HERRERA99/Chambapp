import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { GENERATION_HEADER } from '../src/lib/localUser.ts';
import { cloudBackend, localBackend, withBackend } from '../tools/mcp/api.ts';
import type { Backend } from '../tools/mcp/api.ts';
import { createServer } from '../tools/mcp/tools.ts';

const start = '2026-01-05T09:00:00Z';
const end = '2026-01-05T12:00:00Z';

async function connect(t: TestContext, backend: Backend) {
  const server = createServer();
  const client = new Client({ name: 'generation-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(() => client.close());
  return async (name: string, args: Record<string, unknown>) => {
    const result = await withBackend(backend, () => client.callTool({ name, arguments: args }));
    return {
      isError: result.isError,
      text: (result.content as { text: string }[])[0]!.text,
    };
  };
}

function installPostgrest(
  t: TestContext,
  { restoreOnClock = 0, restoreOnWrite = false, cloud = false } = {},
) {
  let generation = 1;
  const events: string[] = [];
  const writes: { action: string; generation: string | null; payload: Record<string, unknown> }[] =
    [];

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const table = url.pathname.split('/').at(-1);
    if (table === 'chambapp_copia_estado') {
      events.push(`estado:${generation}`);
      return Response.json({ generacion: String(generation) });
    }
    if (table === 'perfiles') {
      events.push(`perfiles:${generation}`);
      return Response.json([{ zona_horaria: 'UTC' }]);
    }
    if (table === 'proyectos')
      return Response.json([
        { id: `proyecto-${generation}`, nombre: 'Proyecto', version: generation },
      ]);
    if (table === 'tareas') return Response.json([{ id: 'tarea', proyecto_id: 'proyecto-1' }]);
    if (table === 'partes_detalle')
      return Response.json([
        {
          id: 'parte',
          tarea_id: 'tarea',
          version: 1,
          inicio_en: start,
          fin_en: end,
          descripcion: null,
        },
      ]);
    if (init?.method !== 'POST') return Response.json([]);

    const body = JSON.parse(String(init.body)) as {
      p_accion: string;
      p_datos: Record<string, unknown>;
    };
    const header = new Headers(init.headers).get(GENERATION_HEADER);
    const clock = body.p_accion === 'consultar_cronometro';
    events.push(`${body.p_accion}:${header}`);
    if (!clock) writes.push({ action: body.p_accion, generation: header, payload: body.p_datos });
    if (!cloud && header !== String(generation))
      return Response.json({ code: 'PT409', message: 'GENERACION_CAMBIADA' }, { status: 409 });

    if (clock) {
      if (restoreOnClock > 0) {
        restoreOnClock--;
        generation++;
      }
      return Response.json({ hora_servidor: end });
    }
    if (restoreOnWrite) generation++;
    return Response.json({ ok: true });
  });
  return { events, writes };
}

test('a restore during the workspace read discards the old rows before any write', async (t) => {
  const { events, writes } = installPostgrest(t, { restoreOnClock: 1 });
  const call = await connect(t, localBackend());

  const result = await call('eliminar_proyecto', { proyecto: 'Proyecto' });

  assert.ok(!result.isError, result.text);
  assert.deepEqual(events, [
    'estado:1',
    'perfiles:1',
    'consultar_cronometro:1',
    'estado:2',
    'estado:2',
    'perfiles:2',
    'consultar_cronometro:2',
    'estado:2',
    'eliminar_proyecto:2',
  ]);
  assert.deepEqual(writes, [
    {
      action: 'eliminar_proyecto',
      generation: '2',
      payload: { id: 'proyecto-2', version: 2, confirmar_cascada: true },
    },
  ]);
});

test('three inconsistent snapshots stop the tool without writes', async (t) => {
  const { events, writes } = installPostgrest(t, { restoreOnClock: 3 });
  const call = await connect(t, localBackend());

  const result = await call('eliminar_proyecto', { proyecto: 'Proyecto' });

  assert.equal(result.isError, true);
  assert.match(result.text, /tres intentos.*instantánea/i);
  assert.equal(events.filter((event) => event.startsWith('estado:')).length, 6);
  assert.equal(events.filter((event) => event.startsWith('perfiles:')).length, 3);
  assert.deepEqual(writes, []);
});

test('a restore between steps leaves the second write bound to the old generation', async (t) => {
  const { events, writes } = installPostgrest(t, { restoreOnWrite: true });
  const call = await connect(t, localBackend());

  const result = await call('crear_descanso', {
    inicio: '2026-01-05T10:00:00Z',
    fin: '2026-01-05T11:00:00Z',
    confirmar: true,
  });

  assert.equal(result.isError, true);
  assert.match(result.text, /restaurado desde una copia/);
  assert.deepEqual(
    events.filter((event) => event.startsWith('estado:')),
    ['estado:1', 'estado:1'],
  );
  assert.deepEqual(
    writes.map(({ action, generation }) => [action, generation]),
    [
      ['editar_parte', '1'],
      ['crear_parte', '1'],
    ],
  );
});

test('cloud tools read and write without a data generation', async (t) => {
  const { events } = installPostgrest(t, { cloud: true });
  const call = await connect(t, cloudBackend('https://chambapp.test', 'test-key', 'test-jwt'));

  const result = await call('eliminar_proyecto', { proyecto: 'Proyecto' });

  assert.ok(!result.isError, result.text);
  assert.deepEqual(events, ['perfiles:1', 'consultar_cronometro:null', 'eliminar_proyecto:null']);
});
