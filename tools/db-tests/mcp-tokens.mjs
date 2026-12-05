import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

// Plan 15: personal tokens of the cloud MCP server. Only the hash is stored, the owner
// alone lists and revokes them, and only service_role resolves a token to its user.
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

export async function verifyMcpTokens({ admin, client, expectError, ok }) {
  const userA = randomUUID();
  const userB = randomUUID();
  await admin.query('insert into auth.users values ($1,$2),($3,$4)', [
    userA,
    { nombre: 'MCP A' },
    userB,
    { nombre: 'MCP B' },
  ]);
  const ca = await client(userA);
  const cb = await client(userB);
  const anonymous = await client(null, 'anon');
  const service = await client(null, 'service_role');
  const create = async (c, name) =>
    (await c.query('select public.chambapp_crear_token_mcp($1) r', [name])).rows[0].r;
  const revoke = async (c, id) =>
    (await c.query('select public.chambapp_revocar_token_mcp($1) r', [id])).rows[0].r;
  const resolve = async (c, token) =>
    (await c.query('select public.chambapp_mcp_resolver_token($1) r', [sha256(token)])).rows[0].r;

  const created = await create(ca, '  VS Code del portátil  ');
  assert.match(created.token, /^chb_[0-9a-f]{64}$/);
  assert.equal(created.prefijo, created.token.slice(0, 12));
  assert.equal(created.nombre, 'VS Code del portátil');
  const stored = (await admin.query('select * from public.tokens_mcp where id = $1', [created.id]))
    .rows[0];
  assert.equal(stored.hash, sha256(created.token));
  assert.ok(!JSON.stringify(stored).includes(created.token), 'the token is never stored');
  const second = await create(ca, 'Otro');
  assert.notEqual(second.token, created.token);
  ok('a token is shown once, stored as SHA-256 with a visible prefix');

  const listed = (await ca.query('select id, nombre, prefijo, revocado_en from public.tokens_mcp'))
    .rows;
  assert.equal(listed.length, 2);
  assert.equal((await cb.query('select id from public.tokens_mcp')).rows.length, 0);
  await expectError(() => ca.query('select hash from public.tokens_mcp'), /permission denied/);
  await expectError(() => ca.query('select * from public.tokens_mcp'), /permission denied/);
  await expectError(
    () => ca.query("update public.tokens_mcp set nombre = 'x'"),
    /permission denied/,
  );
  await expectError(
    () =>
      ca.query(
        "insert into public.tokens_mcp(nombre, hash, prefijo) values ('x', repeat('a', 64), 'chb_aaaaaaaa')",
      ),
    /permission denied/,
  );
  await expectError(() => anonymous.query('select id from public.tokens_mcp'), /permission denied/);
  await expectError(() => create(anonymous, 'x'), /permission denied/);
  await expectError(() => create(ca, '   '), /NOMBRE_TOKEN_INVALIDO/);
  await expectError(() => create(ca, 'x'.repeat(61)), /NOMBRE_TOKEN_INVALIDO/);
  ok('only the owner lists tokens, never the hash; writes only through the RPCs');

  await expectError(() => resolve(ca, created.token), /permission denied/);
  await expectError(() => resolve(anonymous, created.token), /permission denied/);
  assert.equal(await resolve(service, created.token), userA);
  assert.equal(await resolve(service, `${created.token}x`), null);
  const used = (
    await admin.query('select ultimo_uso_en from public.tokens_mcp where id = $1', [created.id])
  ).rows[0].ultimo_uso_en;
  assert.ok(used instanceof Date);
  ok('only service_role resolves a token to its user, and the last use is recorded');

  await expectError(() => revoke(cb, created.id), /TOKEN_MCP_NO_DISPONIBLE/);
  const revoked = await revoke(ca, created.id);
  assert.equal(revoked.id, created.id);
  assert.equal(await resolve(service, created.token), null);
  await expectError(() => revoke(ca, created.id), /TOKEN_MCP_NO_DISPONIBLE/);
  assert.equal(await resolve(service, second.token), userA);
  ok('a revoked token stops resolving at once; another account cannot revoke it');

  for (let i = 0; i < 9; i++) await create(cb, `T${i}`);
  await create(cb, 'T9');
  await expectError(() => create(cb, 'T10'), /DEMASIADOS_TOKENS_MCP/);
  ok('at most 10 active tokens per account');
}
