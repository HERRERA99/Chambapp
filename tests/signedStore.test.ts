import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import test from 'node:test';
// @ts-expect-error -- plain ESM build script without type declarations
import * as store from '../extension/scripts/signed-store.mjs';

type Fetch = (
  url: string,
) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
const { CACHE_DIR, fetchSigned, readHashes, storeUrl, strictSigning } = store as {
  CACHE_DIR: string;
  fetchSigned: (
    version: string,
    options?: { fetchImpl?: Fetch },
  ) => Promise<{ bytes?: Uint8Array; error?: string }>;
  readHashes: () => Record<string, string>;
  storeUrl: (version: string) => string;
  strictSigning: (env: Record<string, string | undefined>) => boolean;
};

const response = (bytes: Uint8Array, status = 200) => ({
  ok: status === 200,
  status,
  arrayBuffer: async () =>
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
});

test('strict signing in releases and Vercel production only', () => {
  assert.equal(strictSigning({ CHAMBAPP_REQUIRE_SIGNED: '1' }), true);
  assert.equal(strictSigning({ VERCEL_ENV: 'production' }), true);
  assert.equal(strictSigning({ VERCEL_ENV: 'preview' }), false);
  assert.equal(strictSigning({}), false);
});

test('every pinned version is a SHA-256 and points to the public store', () => {
  const hashes = readHashes();
  assert.ok(hashes['0.8.0'], 'the current 0.8.0 build is pinned');
  for (const hash of Object.values(hashes)) assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(
    storeUrl('0.8.0'),
    'https://github.com/HERRERA99/Chambapp/releases/download/extension-firmadas/chambapp-firefox-0.8.0.xpi',
  );
});

test('a version without pinned hash is never downloaded', async () => {
  let called = false;
  const result = await fetchSigned('99.0.0', {
    fetchImpl: async () => {
      called = true;
      return response(new Uint8Array());
    },
  });
  assert.equal(called, false);
  assert.match(result.error ?? '', /no tiene el SHA-256/);
});

test('downloaded bytes that do not match the pinned hash are rejected', async () => {
  rmSync(CACHE_DIR, { recursive: true, force: true });
  const result = await fetchSigned('0.1.0', {
    fetchImpl: async () => response(new TextEncoder().encode('not the signed xpi')),
  });
  assert.equal(result.bytes, undefined);
  assert.match(result.error ?? '', /no coincide/);
});

test('a missing asset is reported, not shipped', async () => {
  rmSync(CACHE_DIR, { recursive: true, force: true });
  const result = await fetchSigned('0.1.0', {
    fetchImpl: async () => response(new Uint8Array(), 404),
  });
  assert.match(result.error ?? '', /404/);
});
