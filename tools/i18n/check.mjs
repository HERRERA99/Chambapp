// Fails when a language does not have exactly the Spanish keys, a translation is empty
// or changes the {{placeholders}}, or es.json is out of date (run npm run i18n:extract).
//   npm run i18n:check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, placeholders, spanishKeys } from './catalog.mjs';

const LANGUAGES = ['es', 'en', 'ca', 'gl', 'eu', 'fr', 'zh'];
const errors = [];
const { keys, problems } = spanishKeys();
errors.push(...problems);
const expected = [...keys.keys()];

for (const language of LANGUAGES) {
  let catalog;
  try {
    catalog = JSON.parse(readFileSync(join(LOCALES, `${language}.json`), 'utf8'));
  } catch (error) {
    errors.push(`${language}.json: ${error.message}`);
    continue;
  }
  const missing = expected.filter((key) => !(key in catalog));
  const extra = Object.keys(catalog).filter((key) => !keys.has(key));
  if (missing.length)
    errors.push(
      `${language}.json: faltan ${missing.length} textos${language === 'es' ? ' (npm run i18n:extract)' : ''}: ${missing
        .slice(0, 5)
        .map((key) => JSON.stringify(key))
        .join(', ')}${missing.length > 5 ? '…' : ''}`,
    );
  if (extra.length)
    errors.push(
      `${language}.json: sobran ${extra.length} textos: ${extra
        .slice(0, 5)
        .map((key) => JSON.stringify(key))
        .join(', ')}${extra.length > 5 ? '…' : ''}`,
    );
  for (const [key, value] of Object.entries(catalog)) {
    if (!keys.has(key)) continue;
    if (typeof value !== 'string' || !value.trim())
      errors.push(`${language}.json: traducción vacía de ${JSON.stringify(key)}`);
    else if (placeholders(value).join() !== placeholders(key).join())
      errors.push(`${language}.json: ${JSON.stringify(key)} cambia los {{huecos}}`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log(`i18n: ${expected.length} textos en ${LANGUAGES.length} idiomas.`);
