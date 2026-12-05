#!/usr/bin/env node
// Chambapp local stack for the Playwright end-to-end tests, built from this checkout.
//   node tools/e2e/stack.mjs up     build and start it, wait until it answers
//   node tools/e2e/stack.mjs down   stop it and delete ONLY its own volume
//
// It always uses its own compose project, port and volume, passed explicitly to every
// command, so it can never touch a real installation (port 47800, chambapp-local-data).
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const E2E_PORT = Number(process.env.CHAMBAPP_E2E_PORT ?? 47890);
export const E2E_VOLUME = process.env.CHAMBAPP_E2E_VOLUME ?? 'chambapp-e2e-data';
export const E2E_PROJECT = 'chambapp-e2e';
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

/** Refuses any configuration that could reach a real installation. */
export function assertSafe(port, volume) {
  if (!Number.isInteger(port) || port === 47800 || port < 1024 || port > 65535) {
    throw new Error(`Puerto ${port} no permitido para e2e (47800 es el de la instalación real).`);
  }
  if (!/^chambapp-e2e[a-z0-9-]*$/.test(volume)) {
    throw new Error(`El volumen «${volume}» no es de e2e: debe empezar por chambapp-e2e.`);
  }
}

function compose(...args) {
  assertSafe(E2E_PORT, E2E_VOLUME);
  const env = {
    ...process.env,
    CHAMBAPP_TAG: 'e2e',
    CHAMBAPP_IMAGE_PREFIX: 'chambapp-e2e',
    CHAMBAPP_PORT: String(E2E_PORT),
    CHAMBAPP_VOLUME: E2E_VOLUME,
    MSYS_NO_PATHCONV: '1',
  };
  execFileSync(
    'docker',
    [
      'compose',
      '-p',
      E2E_PROJECT,
      '-f',
      join(root, 'docker/docker-compose.yml'),
      '-f',
      join(root, 'docker/docker-compose.build.yml'),
      ...args,
    ],
    { env, stdio: 'inherit' },
  );
}

async function waitReady() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const response = await fetch(`${E2E_BASE_URL}/rest/v1/rpc/chambapp_copia_estado`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: E2E_BASE_URL },
        body: '{}',
      });
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 2000));
  }
  throw new Error(`Chambapp e2e no responde en ${E2E_BASE_URL}.`);
}

async function main(command) {
  if (command === 'up') {
    compose('up', '-d', '--build', '--wait');
    await waitReady();
    console.log(`Chambapp e2e lista en ${E2E_BASE_URL}`);
  } else if (command === 'down') {
    // -v removes the volumes of this project only: chambapp-e2e-*.
    compose('down', '-v', '--remove-orphans');
  } else {
    throw new Error('Uso: node tools/e2e/stack.mjs up|down');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
