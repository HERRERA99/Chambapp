import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../tools/mcp/tools.ts';
import { taskAnalyticAccount } from '../src/domain/odoo.ts';

test('MCP returns the same internal account on a task and its existing entries', async (t) => {
  const account = { cuenta_analitica: 'Interna', codigo_cuenta_analitica: 'INT-42' };
  const date = '2026-10-19';
  const rows: Record<string, unknown> = {
    perfiles: [{ zona_horaria: 'UTC', preferencias: {} }],
    proyectos: [{ id: 'p', nombre: 'Proyecto' }],
    tareas: [{ id: 't', titulo: 'Soporte', proyecto_id: 'p', estado: 'pendiente', ...account }],
    partes_detalle: [
      {
        id: 'e',
        tarea_id: 't',
        proyecto_id: 'p',
        fecha: date,
        inicio_en: date + 'T09:00:00Z',
        fin_en: date + 'T10:00:00Z',
        duracion_real_segundos: 3600,
        duracion_imputada_segundos: 3600,
      },
    ],
    chambapp_copia_estado: { generacion: 'test' },
    chambapp_operar: { hora_servidor: date + 'T12:00:00Z' },
  };
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(rows[new URL(url).pathname.split('/').at(-1)!] ?? []),
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  const server = createServer();
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  async function call(name: string, args: Record<string, string>) {
    const result = await client.callTool({ name, arguments: args });
    const [{ text }] = result.content as { text: string }[];
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  }
  const task = await call('ver_tarea', { tarea: 'Soporte' });
  const list = await call('listar_partes', { desde: date, hasta: date });
  for (const row of [task, task.ultimos_partes[0], list.partes[0]]) {
    assert.equal(row.cuenta_analitica, account.cuenta_analitica);
    assert.equal(row.codigo_cuenta_analitica, account.codigo_cuenta_analitica);
  }
});

test('taskAnalyticAccount preserves an account without a code', () => {
  assert.deepEqual(taskAnalyticAccount({ cuenta_analitica: 'Interno' }), {
    cuenta_analitica: 'Interno',
    codigo_cuenta_analitica: null,
  });
});

test('taskAnalyticAccount normalizes an unknown account to null fields', () => {
  assert.deepEqual(taskAnalyticAccount({}), {
    cuenta_analitica: null,
    codigo_cuenta_analitica: null,
  });
  assert.deepEqual(taskAnalyticAccount(undefined), {
    cuenta_analitica: null,
    codigo_cuenta_analitica: null,
  });
});
