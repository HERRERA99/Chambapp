// Packages the built extension for the web app's download button (public/downloads/):
// - chambapp-extension.zip: Chrome and Edge ("Cargar descomprimida").
// - chambapp-extension-firefox.xpi: Firefox. The copy signed by Mozilla for the current
//   version (`npm run ext:sign:firefox`), downloaded from the release "extension-firmadas"
//   and checked against extension/signed-xpi.json (see signed-store.mjs). Without it, an
//   unsigned build, which Firefox only accepts as a temporary add-on; strict builds
//   (CHAMBAPP_REQUIRE_SIGNED=1, Vercel production) fail instead.
// - extension.json: version and whether the Firefox file is signed (read by the tutorial).
// Usage: node extension/build.mjs && node extension/scripts/pack.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles, zipFiles } from './zip.mjs';
import { fetchSigned, strictSigning } from './signed-store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../dist');
const firefoxDist = resolve(here, '../dist-firefox');
const downloads = resolve(here, '../../public/downloads');

if (!existsSync(join(dist, 'manifest.json')) || !existsSync(join(firefoxDist, 'manifest.json'))) {
  console.error('Falta la compilación: ejecuta antes `node extension/build.mjs`.');
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
mkdirSync(downloads, { recursive: true });

const chrome = zipFiles(listFiles(dist), dist, 'chambapp-extension');
writeFileSync(join(downloads, 'chambapp-extension.zip'), chrome);

const xpi = join(downloads, 'chambapp-extension-firefox.xpi');
const signed = await fetchSigned(version);
const firefoxSigned = 'bytes' in signed;
if (firefoxSigned) writeFileSync(xpi, signed.bytes);
else if (strictSigning()) {
  console.error(
    `No hay copia firmada de la extensión ${version}: ${signed.error}. Fírmala con «npm run ext:sign:firefox» antes de publicar.`,
  );
  process.exit(1);
} else {
  console.warn(
    `Aviso: Firefox recibe la ${version} SIN FIRMAR (${signed.error}). Fírmala con «npm run ext:sign:firefox».`,
  );
  writeFileSync(xpi, zipFiles(listFiles(firefoxDist), firefoxDist));
}
const firefoxVersion = version;

const buildInfo = resolve(here, '../.build-info.json');
const { cloud = true } = existsSync(buildInfo) ? JSON.parse(readFileSync(buildInfo, 'utf8')) : {};
writeFileSync(
  join(downloads, 'extension.json'),
  `${JSON.stringify({ version, firefoxSigned, firefoxVersion, cloud }, null, 2)}\n`,
);
console.log(
  `Extensión ${version} empaquetada en ${relative(process.cwd(), downloads)}: zip (${Math.round(chrome.length / 1024)} KB) y xpi ${firefoxSigned ? `firmado (${firefoxVersion})` : 'SIN FIRMAR (solo complemento temporal)'}${cloud ? '' : ', solo local'}`,
);
