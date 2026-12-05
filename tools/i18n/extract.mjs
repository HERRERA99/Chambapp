// Writes src/i18n/locales/es.json from the source (see catalog.mjs).
//   npm run i18n:extract
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, sortedObject, spanishKeys } from './catalog.mjs';

const { keys, problems } = spanishKeys();
for (const problem of problems) console.error(problem);
const catalog = sortedObject([...keys.keys()].map((key) => [key, key]));
writeFileSync(join(LOCALES, 'es.json'), `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`es.json: ${keys.size} textos.`);
if (problems.length) process.exit(1);
