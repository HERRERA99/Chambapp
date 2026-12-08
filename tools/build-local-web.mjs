#!/usr/bin/env node
// Construye el `dist/` de la edición local (app + extensión) en un solo sitio.
//
// Reproduce los dos pasos de build de docker/web/Dockerfile, con entornos separados:
//   1. Extensión (`npm run ext:pack:local`): con las variables de nube de la extensión
//      (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, CHAMBAPP_REQUIRE_SIGNED) y
//      VITE_EXTENSION_DEFAULT_BACKEND=local.
//   2. App (`npm run build:local`): con las variables de Supabase vacías, para que los
//      valores de la extensión no se cuelen en la app (la edición local no tiene nube).
// Después escribe `dist/BUILD-DIGEST.txt` con el SHA256 del árbol de `dist/`: la lista
// ordenada de rutas con el hash de cada fichero, y el hash de esa lista.
//
// Lo usan el Dockerfile de la imagen web y los instaladores de escritorio (PLAN-16).
// Sin shell: `execFileSync` con argumentos explícitos.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(raiz, 'dist');
const NOMBRE_DIGEST = 'BUILD-DIGEST.txt';

/** Comando y argumentos para ejecutar `npm run <script>` sin shell (también en Windows). */
function comandoNpm(script) {
  const viaNpm = process.env.npm_execpath;
  if (viaNpm && viaNpm.endsWith('.js')) {
    return [process.execPath, [viaNpm, 'run', script]];
  }
  if (process.platform === 'win32') {
    const cli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(cli)) return [process.execPath, [cli, 'run', script]];
    throw new Error(
      'No se encuentra npm-cli.js junto a node.exe; ejecuta este script con `npm exec` o `node`.',
    );
  }
  return ['npm', ['run', script]];
}

function npmRun(script, entorno) {
  const [comando, args] = comandoNpm(script);
  console.log(`\n> npm run ${script}`);
  execFileSync(comando, args, { cwd: raiz, env: entorno, stdio: 'inherit' });
}

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex');

/** Rutas relativas (con `/`) de todos los ficheros bajo `carpeta`, en orden de bytes. */
function listarFicheros(carpeta) {
  const rutas = [];
  const recorrer = (dir) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const completa = join(dir, entrada.name);
      if (entrada.isDirectory()) recorrer(completa);
      else if (entrada.isFile()) rutas.push(relative(carpeta, completa).split(sep).join('/'));
    }
  };
  recorrer(carpeta);
  return rutas
    .filter((r) => r !== NOMBRE_DIGEST)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

function escribirDigest() {
  const lineas = listarFicheros(dist).map(
    (ruta) => `${sha256(readFileSync(join(dist, ruta)))}  ${ruta}`,
  );
  const lista = lineas.map((l) => `${l}\n`).join('');
  const digest = sha256(lista);
  const cabecera =
    '# Digest del árbol de dist/ (SHA256 de la lista ordenada de abajo: "hash  ruta")\n' +
    `# ficheros: ${lineas.length}\n` +
    `tree-sha256: ${digest}\n\n`;
  writeFileSync(join(dist, NOMBRE_DIGEST), cabecera + lista);
  console.log(`\ndist/${NOMBRE_DIGEST}: tree-sha256 ${digest} (${lineas.length} ficheros)`);
}

const base = process.env;

// 1. Extensión: sus variables de nube (opcionales) y la firma de Firefox exigida en release.
npmRun('ext:pack:local', {
  ...base,
  VITE_SUPABASE_URL: base.VITE_SUPABASE_URL ?? '',
  VITE_SUPABASE_PUBLISHABLE_KEY: base.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  CHAMBAPP_REQUIRE_SIGNED: base.CHAMBAPP_REQUIRE_SIGNED ?? '',
  VITE_EXTENSION_DEFAULT_BACKEND: 'local',
});

// 2. App: los valores de la extensión no deben filtrarse (la edición local no tiene nube).
npmRun('build:local', { ...base, VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '' });

escribirDigest();
