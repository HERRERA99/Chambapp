import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  RATE_LIMIT,
  allowRequest,
  cloudConfig,
  handleCloudMcp,
  signUserJwt,
  tokenHash,
} from '../tools/mcp/cloud.ts';
import type { CloudConfig } from '../tools/mcp/cloud.ts';
import { GENERATION_HEADER } from '../src/lib/localUser.ts';

const USER = '00000000-0000-4000-8000-0000000000aa';
const TOKEN = `chb_${'a1'.repeat(32)}`;
const secret = 'super-secret-jwt-token-with-at-least-32-characters';

const rpc = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://chambapp.test/api/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };

function decode(jwt: string) {
  const [header, payload, signature] = jwt.split('.');
  return {
    header: JSON.parse(Buffer.from(header!, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(payload!, 'base64url').toString()),
    signature,
  };
}

test('configuration: every secret is required', () => {
  const env = {
    VITE_SUPABASE_URL: 'https://x.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x',
    SUPABASE_JWT_SECRET: secret,
  };
  assert.deepEqual(cloudConfig(env), {
    supabaseUrl: 'https://x.supabase.co',
    publishableKey: 'sb_publishable_x',
    serviceRoleKey: 'sb_secret_x',
    jwtSecret: secret,
  });
  assert.equal(cloudConfig({ ...env, SUPABASE_JWT_SECRET: undefined }), null);
  assert.equal(cloudConfig({ ...env, SUPABASE_SERVICE_ROLE_KEY: undefined }), null);
});

test('user JWT: HS256, role authenticated, five minutes', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');
  const { header, payload } = decode(signUserJwt(USER, secret, now));
  assert.deepEqual(header, { alg: 'HS256', typ: 'JWT' });
  assert.equal(payload.sub, USER);
  assert.equal(payload.role, 'authenticated');
  assert.equal(payload.aud, 'authenticated');
  assert.equal(payload.exp - payload.iat, 300);
  assert.notEqual(signUserJwt(USER, secret, now), signUserJwt(USER, `${secret}x`, now));
});

test('rejections before touching Supabase', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    return new Response('null');
  }) as typeof fetch;
  const config: CloudConfig = {
    supabaseUrl: 'https://x.supabase.co',
    publishableKey: 'p',
    serviceRoleKey: 's',
    jwtSecret: secret,
  };
  const get = new Request('https://chambapp.test/api/mcp');
  assert.equal((await handleCloudMcp(get, config, fetcher)).status, 405);
  assert.equal(
    (await handleCloudMcp(rpc(listTools, { Origin: 'https://evil.test' }), config, fetcher)).status,
    403,
  );
  assert.equal((await handleCloudMcp(rpc(listTools), null, fetcher)).status, 503);
  const noToken = await handleCloudMcp(rpc(listTools, { Authorization: '' }), config, fetcher);
  assert.equal(noToken.status, 401);
  assert.match(noToken.headers.get('www-authenticate') ?? '', /Bearer/);
  assert.equal(
    (await handleCloudMcp(rpc(listTools, { Authorization: 'Bearer chb_x' }), config, fetcher))
      .status,
    401,
  );
  assert.equal(
    (await handleCloudMcp(rpc('x'.repeat(1024 * 1024 + 1)), config, fetcher)).status,
    413,
  );
  assert.equal((await handleCloudMcp(rpc('{nope'), config, fetcher)).status, 400);
  assert.equal(calls, 0);
  // Unknown or revoked token.
  assert.equal((await handleCloudMcp(rpc(listTools), config, fetcher)).status, 401);
  assert.equal(calls, 1);
});

test('rate limit per token and minute', () => {
  const key = tokenHash('rate-limit-test');
  const start = Date.parse('2026-12-04T10:00:00Z');
  for (let i = 0; i < RATE_LIMIT; i++) assert.ok(allowRequest(key, start + i));
  assert.equal(allowRequest(key, start + RATE_LIMIT), false);
  assert.ok(allowRequest(key, start + 60_000));
});

test('a valid token runs the tools as its user, against Supabase without generation', async () => {
  const seen: { path: string; headers: Record<string, string | string[] | undefined> }[] = [];
  const postgrest = createServer((req, res) => {
    seen.push({ path: req.url ?? '', headers: req.headers });
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    res.setHeader('Content-Type', 'application/json');
    if (path === '/rest/v1/rpc/chambapp_mcp_resolver_token') return res.end(JSON.stringify(USER));
    if (path === '/rest/v1/rpc/chambapp_operar')
      return res.end(JSON.stringify({ hora_servidor: '2026-12-04T10:00:00Z' }));
    if (path === '/rest/v1/perfiles')
      return res.end(
        JSON.stringify([
          {
            id: USER,
            nombre: 'Nube',
            zona_horaria: 'Europe/Madrid',
            intervalo_redondeo_minutos: 15,
            preferencias: {},
          },
        ]),
      );
    if (path === '/rest/v1/proyectos')
      return res.end(
        JSON.stringify([
          {
            id: '00000000-0000-4000-8000-0000000000bb',
            nombre: 'Proyecto nube',
            archivado_en: null,
            creado_en: '2026-12-01T10:00:00Z',
          },
        ]),
      );
    return res.end('[]');
  });
  await new Promise<void>((resolve) => postgrest.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  const config: CloudConfig = {
    supabaseUrl: url,
    publishableKey: 'sb_publishable_test',
    serviceRoleKey: 'sb_secret_test',
    jwtSecret: secret,
  };
  try {
    const list = await handleCloudMcp(rpc(listTools), config);
    assert.equal(list.status, 200);
    assert.equal(list.headers.get('cache-control'), 'no-store');
    const tools = ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools;
    assert.ok(tools.some((tool) => tool.name === 'listar_proyectos'));

    const call = await handleCloudMcp(
      rpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'listar_proyectos', arguments: {} },
      }),
      config,
    );
    const result = (
      (await call.json()) as { result: { content: { text: string }[]; isError?: boolean } }
    ).result;
    assert.ok(!result.isError, result.content[0]?.text);
    assert.match(result.content[0]!.text, /Proyecto nube/);

    const resolver = seen.filter((r) => r.path.includes('chambapp_mcp_resolver_token'));
    assert.equal(resolver.length, 2);
    // Secret keys travel only as apikey.
    assert.equal(resolver[0]!.headers.apikey, 'sb_secret_test');
    assert.equal(resolver[0]!.headers.authorization, undefined);
    const asUser = seen.filter((r) => !r.path.includes('chambapp_mcp_resolver_token'));
    assert.ok(asUser.length > 5);
    for (const request of asUser) {
      assert.equal(request.headers.apikey, 'sb_publishable_test');
      const jwt = String(request.headers.authorization).replace(/^Bearer /, '');
      assert.equal(decode(jwt).payload.sub, USER);
      assert.equal(request.headers[GENERATION_HEADER.toLowerCase()], undefined);
    }
  } finally {
    postgrest.close();
  }
});
