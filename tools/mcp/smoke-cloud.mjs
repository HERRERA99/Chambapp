// Smoke test of the cloud MCP server (dist-mcp/cloud.mjs, the bundle api/mcp.js serves)
// against a real local Supabase with every migration:
//   npx supabase start            (from the repository root; needs Docker)
//   node tools/mcp/build.mjs
//   node tools/mcp/smoke-cloud.mjs
// It reads the URL and keys from `npx supabase status -o json`, creates two throwaway
// users and checks tokens, RLS between accounts, the tools and revocation. It refuses
// any Supabase that is not on this PC.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const here = dirname(fileURLToPath(import.meta.url));
const { handleCloudMcp } = await import(pathToFileURL(join(here, '../../dist-mcp/cloud.mjs')).href);

const status = JSON.parse(
  execSync('npx supabase status -o json', {
    cwd: join(here, '../..'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const url = status.API_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
  console.error('Solo contra un Supabase local (npx supabase start).');
  process.exit(2);
}
const config = {
  supabaseUrl: url,
  publishableKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
  serviceRoleKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
  jwtSecret: status.JWT_SECRET,
};
assert.ok(config.publishableKey && config.serviceRoleKey && config.jwtSecret, 'claves locales');

let count = 0;
const ok = (label) => console.log(`OK ${++count}: ${label}`);

async function json(path, init = {}) {
  const response = await fetch(`${url}${path}`, init);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** A confirmed throwaway user and its session token. */
async function user(name) {
  const email = `mcp-${randomUUID()}@example.test`;
  const password = randomUUID();
  const admin = {
    apikey: status.SERVICE_ROLE_KEY,
    Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  };
  const created = await json('/auth/v1/admin/users', {
    method: 'POST',
    headers: admin,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { nombre: name } }),
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const session = await json('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(session.status, 200, JSON.stringify(session.body));
  return { id: created.body.id, jwt: session.body.access_token };
}

const asUser = (who) => ({
  apikey: config.publishableKey,
  Authorization: `Bearer ${who.jwt}`,
  'Content-Type': 'application/json',
});

async function createToken(who, name) {
  const result = await json('/rest/v1/rpc/chambapp_crear_token_mcp', {
    method: 'POST',
    headers: asUser(who),
    body: JSON.stringify({ p_nombre: name }),
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

async function connect(token) {
  const client = new Client({ name: 'chambapp-mcp-smoke-cloud', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('https://chambapp.test/api/mcp'), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: (input, init) => handleCloudMcp(new Request(input, init), config),
    }),
  );
  return client;
}

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  assert.ok(!result.isError, `${name}: ${text}`);
  return JSON.parse(text);
}

const a = await user('Nube A');
const b = await user('Nube B');
const tokenA = await createToken(a, 'Smoke A');
const tokenB = await createToken(b, 'Smoke B');
assert.match(tokenA.token, /^chb_[0-9a-f]{64}$/);
ok('two users with a personal token each');

// The lookup is not reachable with the public key nor as a user.
for (const headers of [{ apikey: config.publishableKey }, asUser(a)]) {
  const lookup = await json('/rest/v1/rpc/chambapp_mcp_resolver_token', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_hash: '0'.repeat(64) }),
  });
  assert.ok([401, 403, 404].includes(lookup.status), `lookup ${lookup.status}`);
}
const hashes = await json('/rest/v1/tokens_mcp?select=hash', { headers: asUser(a) });
assert.ok(hashes.status >= 400, 'the hash is not readable');
ok('the token lookup and the hashes are out of reach of anon and authenticated');

const clientA = await connect(tokenA.token);
const { tools } = await clientA.listTools();
assert.ok(tools.some((tool) => tool.name === 'cuadrar_dia'));
const state = await call(clientA, 'estado_actual');
assert.equal(state.usuario, 'Nube A');
ok(`${tools.length} tools; estado_actual as the token's user`);

const stamp = Date.now().toString(36);
const project = await call(clientA, 'crear_proyecto', { nombre: `Nube ${stamp}` });
const task = await call(clientA, 'crear_tarea', { proyecto: project.id, titulo: `Tarea ${stamp}` });
const yesterday = new Date(Date.parse(`${state.hoy.fecha}T12:00:00Z`) - 86_400_000)
  .toISOString()
  .slice(0, 10);
await call(clientA, 'crear_fichaje', { fecha: yesterday, entrada: '08:00', salida: '12:00' });
await call(clientA, 'crear_parte', {
  tarea: task.id,
  fecha: yesterday,
  inicio: '08:00',
  fin: '10:00',
  descripcion: 'Smoke',
});
const squared = await call(clientA, 'cuadrar_dia', { fecha: yesterday });
assert.equal(squared.huecos.length, 1);
assert.equal(squared.huecos[0].duracion, '2 h 00 min');
assert.equal(squared.huecos[0].tarea_sugerida.id, task.id);
const standup = await call(clientA, 'resumen_para_standup');
assert.match(standup.texto, /Smoke/);
const sending = await call(clientA, 'preparar_envio_semana', { fecha: yesterday });
assert.ok(sending.dias.some((day) => day.fecha === yesterday));
ok('writes through the command RPCs (no data generation) and the high-level tools');

const clientB = await connect(tokenB.token);
const projectsB = await call(clientB, 'listar_proyectos');
assert.ok(!projectsB.some((row) => row.id === project.id), 'RLS between accounts');
const foreign = await clientB.callTool({ name: 'ver_tarea', arguments: { tarea: task.id } });
assert.equal(foreign.isError, true);
ok("another account's token sees none of its data");

const revoked = await json('/rest/v1/rpc/chambapp_revocar_token_mcp', {
  method: 'POST',
  headers: asUser(a),
  body: JSON.stringify({ p_id: tokenA.id }),
});
assert.equal(revoked.status, 200);
const after = await handleCloudMcp(
  new Request('https://chambapp.test/api/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  }),
  config,
);
assert.equal(after.status, 401);
ok('a revoked token is refused at once');

await clientA.close();
await clientB.close();
console.log('Todo correcto.');
