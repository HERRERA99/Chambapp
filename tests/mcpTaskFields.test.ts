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

test('MCP returns, searches, resolves, sets and clears personal task aliases', async (t) => {
  const date = '2026-10-19';
  const taskRow: Record<string, unknown> = {
    id: 't1',
    titulo: '[T443212] Revisión OAuth2',
    alias: 'lo del login',
    proyecto_id: 'p',
    estado: 'en_curso',
    version: 3,
    descripcion: null,
    estimacion_minutos: null,
    odoo_id: 'T443212',
    odoo_url: null,
    archivado_en: null,
    eliminado_en: null,
    creado_en: `${date}T08:00:00Z`,
    actualizado_en: `${date}T08:00:00Z`,
  };
  const rpcCalls: { p_accion: string; p_datos: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown> = {
    perfiles: [{ zona_horaria: 'UTC', preferencias: {} }],
    proyectos: [{ id: 'p', nombre: 'Portal', archivado_en: null }],
    tareas: [taskRow],
    partes_detalle: [
      {
        id: 'e1',
        tarea_id: 't1',
        proyecto_id: 'p',
        fecha: date,
        inicio_en: `${date}T09:00:00Z`,
        fin_en: `${date}T10:00:00Z`,
        duracion_real_segundos: 3600,
        duracion_imputada_segundos: 3600,
        imputado_en_odoo: false,
        imputacion_odoo_id: null,
      },
    ],
    chambapp_copia_estado: { generacion: 'test' },
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const endpoint = new URL(url).pathname.split('/').at(-1)!;
    if (endpoint === 'chambapp_operar') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        p_accion: string;
        p_datos: Record<string, unknown>;
      };
      rpcCalls.push(body);
      if (body.p_accion === 'consultar_cronometro') {
        return Response.json({ hora_servidor: `${date}T12:00:00Z` });
      }
      if (body.p_accion === 'editar_tarea') {
        if ('alias' in body.p_datos) taskRow.alias = body.p_datos.alias;
        taskRow.version = Number(taskRow.version) + 1;
        return Response.json({ ...taskRow });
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
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const [{ text }] = result.content as { text: string }[];
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  }

  // Finds and returns alias on ver_tarea, buscar_tareas and listar_partes.
  const viewed = await call('ver_tarea', { tarea: 'lo del login' });
  assert.equal(viewed.id, 't1');
  assert.equal(viewed.alias, 'lo del login');
  assert.equal(viewed.ultimos_partes[0].tarea_alias, 'lo del login');

  const searched = await call('buscar_tareas', { texto: 'login' });
  assert.equal(searched.total, 1);
  assert.equal(searched.tareas[0].alias, 'lo del login');
  assert.deepEqual(searched.tareas[0].coincide_en, ['alias']);

  const entries = await call('listar_partes', { desde: date, hasta: date, tarea: 'lo del login' });
  assert.equal(entries.total, 1);
  assert.equal(entries.partes[0].tarea_alias, 'lo del login');

  // Updates alias via editar_tarea (trimming spaces).
  const updated = await call('editar_tarea', { tarea: 'lo del login', alias: '  login oauth  ' });
  assert.equal(updated.alias, 'login oauth');
  const editSet = rpcCalls.find((c) => c.p_accion === 'editar_tarea');
  assert.equal(editSet?.p_datos.alias, 'login oauth');

  // Clears alias with empty string or null.
  const cleared = await call('editar_tarea', { tarea: 'login oauth', alias: '' });
  assert.equal(cleared.alias, null);
  const editClear = rpcCalls.filter((c) => c.p_accion === 'editar_tarea').at(-1);
  assert.equal(editClear?.p_datos.alias, null);
});
