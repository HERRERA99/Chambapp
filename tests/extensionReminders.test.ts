import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test, { mock } from 'node:test';
import type { Reminder } from '../src/domain/reminders.ts';
import { DEFAULT_LOCAL_ORIGIN, LOCAL_USER_ID } from '../src/lib/localUser.ts';

const cloudOrigin = 'https://chambapp-test.supabase.co';
const workerRoot = new URL('../extension/src/', import.meta.url).href;
const cloudConfig = new URL('../extension/src/shared/cloud.ts', import.meta.url).href;
const emitterHeader = 'X-Chambapp-Emisor-Recordatorios';
const sessionKey = 'chambapp-extension-auth';
const settingsKey = 'chambapp_settings_v1';
const requests: { table: string; url: URL; oldEmitter: string | null }[] = [];
const notifications: string[] = [];
const stored = new Map<string, unknown>();
const sessionStored = new Map<string, unknown>();
const emitterResponses = new Set<string>();
let attendance: { id: string; inicio_en: string; fin_en: string | null }[] = [];

function storageArea(values: Map<string, unknown>) {
  return {
    get: async (key: string) => ({ [key]: values.get(key) }),
    set: async (update: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(update)) values.set(key, value);
    },
  };
}

const sessionStorage = storageArea(sessionStored);
const chromeMock = {
  storage: {
    local: storageArea(stored),
    session: sessionStorage as typeof sessionStorage | undefined,
  },
  notifications: {
    getPermissionLevel: (callback: (level: string) => void) => callback('granted'),
    create: async (id: string) => notifications.push(id),
  },
  tabs: { query: async () => [] },
  runtime: { getURL: (path: string) => path },
};
(globalThis as unknown as { chrome: unknown }).chrome = chromeMock;

mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const table = url.pathname.split('/').at(-1)!;
  requests.push({
    table,
    url,
    oldEmitter: new Headers(init?.headers).get('X-Chambapp-Recordatorios'),
  });
  const headers = emitterResponses.has(table) ? { [emitterHeader]: 'escritorio' } : undefined;
  const json = (body: unknown) => Response.json(body, { headers });
  if (table === 'chambapp_copia_estado')
    return json({ instalacion: 'installation', generacion: 'generation' });
  if (table === 'perfiles')
    return json({
      id: LOCAL_USER_ID,
      zona_horaria: 'UTC',
      preferencias: { recordatorios: { activos: true } },
    });
  if (table === 'fichajes_detalle') {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000);
    return json(attendance.slice(offset, offset + limit));
  }
  return json([]);
});

// Match the worker's build-time import resolution and provide test-only cloud configuration.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(workerRoot) &&
      specifier.startsWith('.') &&
      !extname(specifier)
    )
      return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === cloudConfig)
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const cloudAvailable = true;
          export const cloudUrl = ${JSON.stringify(cloudOrigin)};
          export const cloudKey = 'sb_publishable_test';
          export const defaultBackend = 'local';
        `,
      };
    return nextLoad(url, context);
  },
});
const { forgetReminderData, remindersFromApp, remindersTick } =
  await import('../extension/src/background/reminders.ts');
const { db, resetLocalClient } = await import('../extension/src/background/supabase.ts');
hooks.deregister();

function reset() {
  resetLocalClient();
  forgetReminderData();
  requests.length = 0;
  notifications.length = 0;
  emitterResponses.clear();
  attendance = [];
  stored.clear();
  sessionStored.clear();
  chromeMock.storage.session = sessionStorage;
  stored.set(settingsKey, { backend: 'local', localOrigin: DEFAULT_LOCAL_ORIGIN });
}

const localScope = { backend: 'local', account: LOCAL_USER_ID, generation: 'generation' };

function tabReminder(): Reminder {
  const date = new Date().toISOString().slice(0, 10);
  return {
    id: `cronometro:${date}`,
    kind: 'cronometro',
    date,
    title: 'Cronómetro',
    body: 'En marcha',
  };
}

function startOverdueAttendance() {
  attendance = [
    { id: 'open', inicio_en: new Date(Date.now() - 11 * 3600_000).toISOString(), fin_en: null },
  ];
}

function notified() {
  return (stored.get('reminders') as { notified: Record<string, string> }).notified;
}

const orders = {
  tareas: 'creado_en.desc,id.asc',
  partes_detalle: 'inicio_en.desc,id.asc',
  configuraciones_semanales: 'vigente_desde.desc,id.asc',
  dias_configuracion_semanal: 'configuracion_id.asc,dia_semana.asc',
  jornadas: 'fecha.desc,id.asc',
  fichajes_detalle: 'inicio_en.desc,id.asc',
  ausencias: 'inicio.asc,id.asc',
  descansos: 'inicio_en.asc,id.asc',
};

test('reminders paginate at 500 in workspace order and use a row after the server cap', async () => {
  reset();
  const now = Date.now();
  const hoursAgo = (hours: number) => new Date(now - hours * 3600_000).toISOString();
  attendance = Array.from({ length: 1000 }, (_, index) => ({
    id: String(index).padStart(4, '0'),
    inicio_en: hoursAgo(10),
    fin_en: hoursAgo(9),
  }));
  attendance.push({ id: '1000', inicio_en: hoursAgo(11), fin_en: null });

  await remindersTick();

  for (const [table, order] of Object.entries(orders)) {
    const pages = requests.filter((request) => request.table === table);
    assert.deepEqual(
      pages.map(({ url }) => url.searchParams.get('offset')),
      table === 'fichajes_detalle' ? ['0', '500', '1000'] : ['0'],
      table,
    );
    for (const { url } of pages) {
      assert.equal(url.searchParams.get('order'), order, table);
      assert.equal(url.searchParams.get('limit'), '500', table);
    }
  }
  assert.ok(requests.every(({ oldEmitter }) => oldEmitter === null));
  assert.equal(notifications.length, 1);
  assert.match(notifications[0]!, /salida:/);
});

test('the desktop signal suppresses worker and tab reminders without marking them notified', async () => {
  reset();
  emitterResponses.add('chambapp_copia_estado');
  startOverdueAttendance();

  await remindersTick();
  assert.ok(requests.some(({ table }) => table === 'fichajes_detalle'));
  assert.deepEqual(notifications, []);
  assert.deepEqual(notified(), {});

  // Recreate the local client without another signal, as after a worker restart.
  emitterResponses.clear();
  resetLocalClient();
  assert.deepEqual(await remindersFromApp(localScope, [tabReminder()]), {});
  assert.deepEqual(notifications, []);
  assert.deepEqual(notified(), {});
});

test('a local response starts the lease and the periodic state RPC refreshes it for two minutes', async (t) => {
  reset();
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-08T18:00:00Z') });
  startOverdueAttendance();
  const reminder = tabReminder();

  emitterResponses.add('proyectos');
  assert.equal((await (await db()).from('proyectos').select('id')).error, null);
  emitterResponses.clear();
  await remindersTick();
  assert.deepEqual(await remindersFromApp(localScope, [reminder]), {});
  assert.deepEqual(notifications, []);
  assert.deepEqual(notified(), {});

  t.mock.timers.tick(60_000);
  emitterResponses.add('chambapp_copia_estado');
  await remindersTick();
  emitterResponses.clear();
  assert.equal(requests.filter(({ table }) => table === 'chambapp_copia_estado').length, 2);

  t.mock.timers.tick(119_999);
  await remindersTick();
  assert.deepEqual(notifications, []);
  assert.deepEqual(notified(), {});

  t.mock.timers.tick(1);
  await remindersTick();
  assert.deepEqual(await remindersFromApp(localScope, [reminder]), {});
  assert.equal(notifications.length, 2);
  assert.match(notifications[0]!, /salida:/);
  assert.match(notifications[1]!, /cronometro:/);
  assert.equal(Object.keys(notified()).length, 2);
});

test('cloud reminders ignore a live local signal and the header on cloud responses', async () => {
  reset();
  emitterResponses.add('proyectos');
  assert.equal((await (await db()).from('proyectos').select('id')).error, null);
  assert.equal(sessionStored.size, 1);
  const localEmitterState = new Map(sessionStored);

  stored.set(settingsKey, { backend: 'nube', localOrigin: DEFAULT_LOCAL_ORIGIN });
  stored.set(
    sessionKey,
    JSON.stringify({
      access_token: 'test-token',
      refresh_token: 'test-refresh-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: LOCAL_USER_ID },
    }),
  );
  resetLocalClient();
  emitterResponses.add('perfiles');
  startOverdueAttendance();

  await remindersTick();
  assert.deepEqual(
    await remindersFromApp({ ...localScope, backend: 'nube', generation: null }, [tabReminder()]),
    {},
  );
  assert.ok(requests.some(({ table, url }) => table === 'perfiles' && url.origin === cloudOrigin));
  assert.deepEqual(sessionStored, localEmitterState);
  assert.equal(notifications.length, 2);
  assert.equal(Object.keys(notified()).length, 2);
});

test('the desktop signal stays in worker memory when session storage is unavailable', async () => {
  reset();
  chromeMock.storage.session = undefined;
  emitterResponses.add('chambapp_copia_estado');

  assert.deepEqual(await remindersFromApp(localScope, [tabReminder()]), {});
  emitterResponses.clear();
  resetLocalClient();
  assert.deepEqual(await remindersFromApp(localScope, [tabReminder()]), {});
  assert.equal(sessionStored.size, 0);
  assert.deepEqual(notifications, []);
  assert.deepEqual(notified(), {});
});
