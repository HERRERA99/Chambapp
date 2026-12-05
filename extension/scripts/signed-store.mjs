// Store of the Firefox builds signed by Mozilla. The .xpi files are not versioned in git:
// they live as assets of the public GitHub release "extension-firmadas"
// (chambapp-firefox-<version>.xpi), and extension/signed-xpi.json pins the SHA-256 of each
// one, so a build only ever ships the exact bytes Mozilla signed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const STORE_TAG = 'extension-firmadas';
export const STORE_REPOSITORY = 'HERRERA99/Chambapp';
export const HASHES_FILE = resolve(here, '../signed-xpi.json');
export const CACHE_DIR = resolve(here, '../.signed-cache');

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** Only plain X.Y.Z versions reach a file name or a URL. */
export function checkedVersion(version) {
  if (typeof version !== 'string' || !VERSION.test(version))
    throw new Error(`Versión de la extensión no válida: ${JSON.stringify(version)}`);
  return version;
}

export const signedName = (version) => `chambapp-firefox-${checkedVersion(version)}.xpi`;
export const storeUrl = (version) =>
  `https://github.com/${STORE_REPOSITORY}/releases/download/${STORE_TAG}/${signedName(version)}`;
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Versions → SHA-256 of their signed .xpi. */
export function readHashes() {
  return existsSync(HASHES_FILE) ? JSON.parse(readFileSync(HASHES_FILE, 'utf8')) : {};
}

export function writeHash(version, hash) {
  const hashes = { ...readHashes(), [version]: hash };
  const sorted = Object.fromEntries(
    Object.entries(hashes).sort(([a], [b]) =>
      a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }),
    ),
  );
  writeFileSync(HASHES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Strict builds (releases, production) refuse to ship an unsigned Firefox build. */
export function strictSigning(env = process.env) {
  return env.CHAMBAPP_REQUIRE_SIGNED === '1' || env.VERCEL_ENV === 'production';
}

/**
 * Signed .xpi of a version, verified against signed-xpi.json: from the local cache, or
 * downloaded from the store (and cached). Returns { bytes } or { error }.
 */
export async function fetchSigned(version, { fetchImpl = fetch } = {}) {
  checkedVersion(version);
  const expected = readHashes()[version];
  if (!expected) return { error: `signed-xpi.json no tiene el SHA-256 de la ${version}` };
  const cached = join(CACHE_DIR, signedName(version));
  // Read directly (no exists-then-read race); a missing or stale cache is just a miss.
  try {
    const bytes = readFileSync(cached);
    if (sha256(bytes) === expected) return { bytes };
  } catch {
    // Not cached yet.
  }
  let response;
  try {
    response = await fetchImpl(storeUrl(version), { redirect: 'follow' });
  } catch (error) {
    return { error: `no se pudo descargar ${storeUrl(version)}: ${error.message}` };
  }
  if (!response.ok) return { error: `${storeUrl(version)} respondió ${response.status}` };
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) {
    return { error: `el .xpi descargado no coincide (SHA-256 ${actual}, esperado ${expected})` };
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cached, bytes);
  return { bytes };
}
